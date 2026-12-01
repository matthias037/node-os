"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, TriangleAlert } from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/erp/button";
import { Section, SectionLabel } from "@/components/erp/section";
import { Field, Input, Select, inputClasses } from "@/components/erp/field";
import { FormActions, FormFull, FormGrid, OptionalFields } from "@/components/erp/form-card";
import { LinkField } from "@/components/erp/link-field";
import { LignesDocument, nouvelleLigne, type LigneDocument } from "@/components/erp/lignes-document";
import { BandeauConformite } from "@/components/erp/bandeau-conformite";
import {
  chargerLignesTaxe,
  creerDocument,
  preparerDevisDepuisAffaire,
  listerDocuments,
  lireDocument,
  mettreAJourDocument,
  FrappeError,
} from "@/lib/erp/api";
import type { ChampErp, RessourceErp } from "@/config/erp";
import { ressourceParSlug } from "@/config/ressources";
import { ligneIncomplete, nomFige } from "@/lib/erp/saisie";
import { useRessourceDuSite } from "@/lib/erp/champs-maison";
import { champDuCommercial } from "@/lib/crm/commercial";
import { maPortee } from "@/lib/crm/ma-portee";
import { SkeletonTable } from "@/components/erp/skeleton";
import { identifiantLocal } from "@/lib/navigateur";
import { trierPrefill, reprisDUneFiche } from "@/lib/agents/prefill";

/**
 * Formulaire de création générique.
 *
 * ── Ce qu'il envoie, et ce qu'il laisse à ERPNext ───────────────────────────
 *
 * Il n'envoie que les champs déclarés dans le registre — deux à cinq par
 * document. Tout le reste (série, devise, taux de change, liste de prix,
 * comptes de contrepartie, société) est posé par `set_missing_values()` côté
 * serveur, à partir de la fiche du tiers et des valeurs par défaut.
 *
 * ⚠️  Ne jamais compléter ce payload « pour être sûr ». Une valeur envoyée
 *     prime sur celle qu'ERPNext aurait calculée : le premier écart entre les
 *     deux produit un document faux, et sans message d'erreur.
 */

function aujourdhui(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Valeurs initiales : les défauts du registre, la date du jour, et ce que
 * l'ADRESSE apporte.
 *
 * ── Le préremplissage par l'adresse (16/09/2026) ────────────────────────────
 *
 * Les fiches ouvrent le formulaire avec ce qu'elles savent : « Nouveau devis »
 * depuis un client passe `?party_name=…`, « Nouvelle demande de congé » depuis
 * un salarié passe `?employee=…`, « Saisir du temps » depuis une tâche passe
 * `?ligne.task=…`. Un paramètre ne remplit qu'un champ DÉCLARÉ du registre —
 * jamais un champ arbitraire — et seulement à la création.
 */
function valeursInitiales(
  ressource: RessourceErp,
  parametres?: URLSearchParams | null,
): Record<string, unknown> {
  const valeurs: Record<string, unknown> = {};
  for (const champ of [...ressource.champs, ...(ressource.champsOptionnels ?? [])]) {
    const apporte = parametres?.get(champ.nom);
    if (apporte !== null && apporte !== undefined && apporte !== "") {
      valeurs[champ.nom] = champ.type === "case" ? (apporte === "1" || apporte === "true" ? 1 : 0) : apporte;
    } else if (champ.defaut !== undefined) valeurs[champ.nom] = champ.defaut;
    else if (champ.type === "date" && champ.requis) valeurs[champ.nom] = aujourdhui();
    else valeurs[champ.nom] = champ.type === "case" ? 0 : "";
  }
  return valeurs;
}

/** La première ligne, préremplie par `ligne.<colonne>=` dans l'adresse. */
function premiereLigne(ressource: RessourceErp, parametres?: URLSearchParams | null): LigneDocument {
  const ligne = nouvelleLigne(ressource.lignes!.colonnes);
  for (const colonne of ressource.lignes!.colonnes) {
    const apporte = parametres?.get(`ligne.${colonne.nom}`);
    if (apporte) ligne[colonne.nom] = apporte;
  }
  return ligne;
}

export function FormulaireErp({ slug, nom }: { slug: string; nom?: string }) {
  // Voir `ListeErp` : seul le slug traverse, les icônes du registre ne sont pas
  // sérialisables.
  //
  // ── Les champs maison (12/10/2026) ────────────────────────────────────────
  //
  // Une piste porte une adresse et une couleur que NØDE OS ajoute au doctype.
  // Le formulaire ne se monte qu'une fois su si le site les a : monté avant, il
  // gagnerait des champs en cours de saisie — et, en modification, relirait la
  // fiche par-dessus ce qu'on vient de taper. Pour toute autre ressource la
  // réponse est immédiate, et rien ne change.
  const { ressource, connu } = useRessourceDuSite(ressourceParSlug(slug)!);
  if (!connu) {
    return (
      <div className="mx-auto max-w-3xl" aria-busy="true">
        <SkeletonTable rows={5} />
      </div>
    );
  }
  return <FormulaireDuSite ressource={ressource} nom={nom} />;
}

function FormulaireDuSite({ ressource, nom }: { ressource: RessourceErp; nom?: string }) {
  const router = useRouter();
  const parametres = useSearchParams();

  // `nom` présent = MODIFICATION. Le même formulaire sert les deux cas : deux
  // écrans distincts auraient divergé dès le premier champ ajouté, et le client
  // aurait rencontré deux mises en page pour une seule notion.
  const modification = Boolean(nom);

  const [valeurs, setValeurs] = useState<Record<string, unknown>>(() =>
    valeursInitiales(ressource, modification ? null : parametres),
  );
  const [lignes, setLignes] = useState<LigneDocument[]>(() =>
    ressource.lignes ? [premiereLigne(ressource, modification ? null : parametres)] : [],
  );
  const [erreurs, setErreurs] = useState<Record<string, string>>({});
  /**
   * Les valeurs telles que le document les portait à l'ouverture.
   *
   * Sert aux champs `serialiser` : en modification, une table enfant n'est
   * réécrite que si le champ qui la résume a CHANGÉ. Sinon, enregistrer un
   * interlocuteur pour corriger son nom effacerait sa seconde adresse.
   */
  const [valeursChargees, setValeursChargees] = useState<Record<string, unknown>>({});
  const [erreurServeur, setErreurServeur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [chargement, setChargement] = useState(modification);

  // Chargement du document à modifier : ses valeurs remplacent les défauts.
  const charger = useCallback(async () => {
    if (!nom) return;
    try {
      const doc = await lireDocument(ressource.doctype, nom);

      const valeursDoc: Record<string, unknown> = {};
      for (const champ of [...ressource.champs, ...(ressource.champsOptionnels ?? [])]) {
        const v = doc[champ.nom];
        valeursDoc[champ.nom] = v === null || v === undefined ? "" : v;
      }
      setValeurs(valeursDoc);
      setValeursChargees(valeursDoc);

      if (ressource.lignes) {
        const brutes = Array.isArray(doc[ressource.lignes.champ])
          ? (doc[ressource.lignes.champ] as Record<string, unknown>[])
          : [];
        setLignes(
          brutes.map((l) => {
            const ligne: LigneDocument = { _id: identifiantLocal() };
            for (const c of ressource.lignes!.colonnes) {
              ligne[c.nom] = l[c.nom] ?? "";
            }
            // `name` de la ligne existante : le renvoyer permet à Frappe de la
            // METTRE À JOUR au lieu d'en créer une nouvelle et d'effacer
            // l'ancienne — ce qui perdrait l'historique de stock rattaché.
            if (l.name) ligne.name = l.name;
            return ligne;
          }),
        );
      }
      setErreurServeur(null);
    } catch (e) {
      setErreurServeur(
        e instanceof FrappeError ? e.message : "Document introuvable.",
      );
    } finally {
      setChargement(false);
    }
  }, [nom, ressource]);

  useEffect(() => {
    // Même faux positif que dans `ListeErp` : les `setState` sont après `await`.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void charger();
  }, [charger]);

  // Le commercial d'une piste ou d'une affaire (12/10/2026).
  //
  // Celui qui crée en devient le commercial, sauf le Dirigeant : sans cela, un
  // Commercial perdait de vue ce qu'il venait de créer (`lib/crm/commercial.ts`).
  // `creerDocument` le pose de toute façon ; le montrer ICI, prérempli, c'est
  // le DIRE — et laisser désigner un collègue à la place.
  //
  // Création uniquement : rouvrir une piste « à répartir » ne doit pas la
  // confier à celui qui la rouvre.
  useEffect(() => {
    if (modification) return;
    const champ = champDuCommercial(ressource.doctype);
    const declare = [...ressource.champs, ...(ressource.champsOptionnels ?? [])].some(
      (c) => c.nom === champ,
    );
    if (!champ || !declare) return;

    let annule = false;
    void maPortee().then((moi) => {
      const createur = moi?.createur;
      if (annule || !createur) return;
      // Même règle que les défauts du serveur : un choix déjà fait prime.
      setValeurs((v) => (v[champ] ? v : { ...v, [champ]: createur }));
    });
    return () => {
      annule = true;
    };
  }, [modification, ressource]);

  // Défauts résolus auprès d'ERPNext — le modèle de TVA, aujourd'hui.
  //
  // Création uniquement : sur une MODIFICATION, écraser le choix du client par
  // le défaut de la société changerait la TVA d'un document existant à sa
  // simple réouverture.
  useEffect(() => {
    if (modification) return;
    const aResoudre = [...ressource.champs, ...(ressource.champsOptionnels ?? [])].filter(
      (c) => c.defautServeur,
    );
    if (aResoudre.length === 0) return;

    let annule = false;
    void (async () => {
      for (const champ of aResoudre) {
        const source = champ.defautServeur!;
        try {
          const trouves = await listerDocuments(source.doctype, {
            champs: ["name"],
            filtres: source.filtres,
            limite: 1,
          });
          const premier = trouves[0]?.name;
          if (!premier || annule) continue;
          // `poser` et non `setValeurs` brut : le client a pu remplir le champ
          // pendant l'aller-retour, et son choix prime sur le défaut.
          setValeurs((v) => (v[champ.nom] ? v : { ...v, [champ.nom]: premier }));
        } catch {
          // Un défaut introuvable laisse le champ vide, visible et modifiable.
          // Échouer ici empêcherait de créer le document.
        }
      }
    })();
    return () => {
      annule = true;
    };
  }, [modification, ressource]);

  // ── Préremplissage depuis une affaire du CRM ──────────────────────────────
  //
  // Le CRM renvoie ici avec `?affaire=CRM-DEAL-…`. On lui demande le client et
  // les lignes, et le devis créé garde `crm_deal` : c'est ce champ qui permet
  // au CRM de retrouver ses devis, et lui seul.
  //
  // Ne s'applique qu'à la création. Rejouer le préremplissage sur une
  // modification écraserait les lignes que le client vient de corriger.
  const affaire = parametres.get("affaire");
  const [prefillAffaire, setPrefillAffaire] = useState<string | null>(null);
  useEffect(() => {
    if (modification || !affaire || !ressource.lignes) return;

    let annule = false;
    void (async () => {
      try {
        const prefill = await preparerDevisDepuisAffaire(affaire);
        if (annule) return;
        setValeurs((v) => ({
          ...v,
          quotation_to: "Customer",
          party_name: prefill.customer,
          // Champ en lecture seule côté ERPNext, jamais affiché : il voyage
          // avec le document pour que le CRM sache d'où vient ce devis.
          crm_deal: prefill.crm_deal,
        }));
        if (prefill.items.length > 0) {
          setLignes(
            prefill.items.map((item) => ({
              ...nouvelleLigne(ressource.lignes!.colonnes),
              ...item,
            })),
          );
        }
        setPrefillAffaire(affaire);
      } catch (e) {
        // Le formulaire reste utilisable à la main : on explique ce qui a
        // échoué plutôt que de laisser un écran vide et inexplicable.
        setErreurServeur(
          e instanceof FrappeError
            ? `Reprise de l'affaire impossible : ${e.message}`
            : "Impossible de reprendre les informations de l'affaire.",
        );
      }
    })();
    return () => {
      annule = true;
    };
  }, [modification, affaire, ressource]);

  // ── Préremplissage générique, posé par un assistant ───────────────────────
  //
  // Les copilotes sérialisent les `defaults` d'une proposition en paramètres
  // d'URL. Jusqu'ici seul `affaire` était lu : tout le reste arrivait dans la
  // barre d'adresse et n'atteignait jamais le formulaire.
  //
  // Le tri est fait par `trierPrefill`, qui n'accepte QUE les champs déclarés
  // au registre — donc jamais ceux qu'ERPNext calcule, jamais la TVA, jamais
  // une table de lignes.
  //
  // ⚠️  À la CRÉATION seulement. Rejouer un préremplissage sur une modification
  //     écraserait ce que l'utilisateur vient de corriger.
  const [prefillPose, setPrefillPose] = useState<{
    champs: string[];
    ignores: { cle: string; motif: string }[];
  } | null>(null);

  useEffect(() => {
    if (modification) return;
    const { retenus, ignores, liens } = trierPrefill(ressource, parametres);
    if (Object.keys(retenus).length === 0 && ignores.length === 0) return;

    let annule = false;
    void (async () => {
      const ecartes = [...ignores];
      const valides: Record<string, string> = { ...retenus };

      // Un lien doit désigner un document QUI EXISTE. Un nom plausible mais
      // inventé (« Entrepôt principal ») passe tous les contrôles de forme et
      // n'échoue qu'à l'enregistrement — après que l'utilisateur a relu le
      // formulaire et l'a cru juste.
      for (const l of liens) {
        try {
          const trouves = await listerDocuments(l.doctype, {
            champs: ["name"],
            filtres: { name: l.valeur },
            limite: 1,
          });
          if (trouves.length === 0) {
            delete valides[l.cle];
            ecartes.push({ cle: l.cle, motif: "introuvable dans vos données" });
          }
        } catch {
          // ⚠️  On GARDE la valeur. Un échec ici peut être un refus de
          //     permission autant qu'une absence : les deux se ressemblent.
          //     L'écarter dirait « ce client n'existe pas » à quelqu'un qui n'a
          //     simplement pas le droit de lire la liste des clients.
        }
      }
      if (annule) return;
      setValeurs((v) => ({ ...v, ...valides }));
      setPrefillPose({ champs: Object.keys(valides), ignores: ecartes });
    })();
    return () => {
      annule = true;
    };
  }, [modification, ressource, parametres]);

  function poser(nom: string, valeur: unknown) {
    setValeurs((v) => ({ ...v, [nom]: valeur }));
    setErreurs((e) => {
      if (!e[nom]) return e;
      const suite = { ...e };
      delete suite[nom];
      return suite;
    });
  }

  /**
   * Contrôles faits ICI plutôt que laissés au serveur.
   *
   * Un refus d'ERPNext arrive en anglais, désigne un nom de champ technique et
   * ne dit pas lequel des dix champs affichés est en cause. Pour l'obligatoire
   * et l'équilibre d'une écriture — les deux erreurs les plus fréquentes — on
   * répond avant l'aller-retour, sous le bon champ.
   */
  function valider(): boolean {
    const trouvees: Record<string, string> = {};

    for (const champ of ressource.champs) {
      if (!champ.requis) continue;
      const valeur = valeurs[champ.nom];
      const vide =
        valeur === undefined ||
        valeur === null ||
        (typeof valeur === "string" && !valeur.trim());
      if (vide) trouvees[champ.nom] = `${champ.libelle} est obligatoire.`;
    }

    // Contrôles propres à un champ (un SIREN, par exemple) : sur la valeur
    // saisie seulement — l'obligation reste l'affaire de `requis`.
    for (const champ of [...ressource.champs, ...(ressource.champsOptionnels ?? [])]) {
      if (!champ.controler || trouvees[champ.nom]) continue;
      const valeur = valeurs[champ.nom];
      if (valeur === undefined || valeur === null || String(valeur).trim() === "") continue;
      const message = champ.controler(valeur, valeurs);
      if (message) trouvees[champ.nom] = message;
    }

    if (ressource.lignes) {
      const premiere = ressource.lignes.colonnes[0];
      const remplies = lignes.filter((l) => String(l[premiere.nom] ?? "").trim());
      if (remplies.length === 0) {
        trouvees._lignes = `Ajoutez au moins une ligne avec ${premiere.libelle.toLowerCase()}.`;
      } else {
        // Les colonnes obligatoires d'une ligne GARDÉE : dites ici, à la bonne
        // ligne, plutôt que par ERPNext bien plus tard (`ColonneLigne.requis`).
        const manque = ligneIncomplete(ressource.lignes.colonnes, remplies);
        if (manque) trouvees._lignes = manque;
      }
    }

    // Une écriture comptable doit s'équilibrer. ERPNext le refuserait aussi,
    // mais après un aller-retour et dans un message qui ne dit pas l'écart.
    if (ressource.doctype === "Journal Entry") {
      const debit = lignes.reduce(
        (s, l) => s + (Number(l.debit_in_account_currency) || 0),
        0,
      );
      const credit = lignes.reduce(
        (s, l) => s + (Number(l.credit_in_account_currency) || 0),
        0,
      );
      if (Math.abs(debit - credit) > 0.005) {
        const ecart = Math.abs(debit - credit).toLocaleString("fr-FR", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        });
        trouvees._lignes = `L'écriture n'est pas équilibrée : ${ecart} € d'écart entre débits et crédits.`;
      }
    }

    setErreurs(trouvees);
    return Object.keys(trouvees).length === 0;
  }

  async function enregistrer() {
    setErreurServeur(null);
    if (!valider()) return;

    setEnvoi(true);
    try {
      const donnees: Record<string, unknown> = {};
      const declarations = [...ressource.champs, ...(ressource.champsOptionnels ?? [])];
      for (const [champ, valeur] of Object.entries(valeurs)) {
        // Le NOM d'un document nommé à sa création (une opération) ne se
        // change pas en l'enregistrant : il n'est ni montré, ni renvoyé.
        if (nomFige(champ, modification)) continue;
        const vide = valeur === "" || valeur === null || valeur === undefined;
        // À la CRÉATION, un champ vide n'est pas envoyé : ERPNext doit pouvoir
        // appliquer sa propre valeur par défaut, et `""` l'écraserait.
        //
        // En MODIFICATION c'est l'inverse : un champ que le client a vidé doit
        // partir vide, sinon l'effacement est silencieusement ignoré et il
        // retrouve son ancienne valeur au rechargement.
        if (vide && !modification) continue;

        // Un champ `serialiser` ne part pas sous son nom : il devient ce que
        // sa fonction en fait (une table enfant, le plus souvent). Et jamais
        // inchangé — voir `valeursChargees`.
        const declaration = declarations.find((c) => c.nom === champ);
        if (declaration?.serialiser) {
          if (modification && valeursChargees[champ] === valeur) continue;
          Object.assign(donnees, declaration.serialiser(valeur));
          continue;
        }
        donnees[champ] = valeur;
      }

      if (ressource.lignes) {
        const premiere = ressource.lignes.colonnes[0];
        donnees[ressource.lignes.champ] = lignes
          .filter((l) => String(l[premiere.nom] ?? "").trim())
          .map((ligne) => {
            // `_id` est notre clé de rendu, pas un champ Frappe.
            const { _id: _ignore, ...reste } = ligne;
            void _ignore;
            return reste;
          });
      }

      // Recopie des lignes du modèle de taxes. Voir `chargerLignesTaxe` : sans
      // elle, la TVA reste nulle sans que rien ne le signale.
      const champTaxe = [
        ...ressource.champs,
        ...(ressource.champsOptionnels ?? []),
      ].find((c) => c.lignesTaxe);
      if (champTaxe) {
        const modele = String(donnees[champTaxe.nom] ?? "");
        // Modèle retiré en modification : la table des taxes est vidée avec
        // lui, sans quoi l'ancienne TVA resterait appliquée.
        donnees.taxes = modele
          ? await chargerLignesTaxe(champTaxe.lien ?? "", modele)
          : [];
      }

      const enregistre = nom
        ? await mettreAJourDocument(ressource.doctype, nom, donnees)
        : await creerDocument(ressource.doctype, donnees);
      router.push(
        `/${ressource.base}/${ressource.slug}/${encodeURIComponent(enregistre.name)}`,
      );
    } catch (e) {
      setErreurServeur(
        e instanceof FrappeError ? e.message : "L'enregistrement a échoué. Réessayez.",
      );
      setEnvoi(false);
    }
  }

  function rendreChamp(champ: ChampErp) {
    return (
      <Field
        key={champ.nom}
        label={champ.libelle}
        hint={champ.aide}
        error={erreurs[champ.nom]}
        required={champ.requis}
        visite={`champ-${champ.nom}`}
      >
        {({ id, invalid }) => {
          switch (champ.type) {
            case "lien": {
              // `lienDepuis` fait dépendre la cible d'un autre champ — le tiers
              // d'un paiement cherche parmi les clients ou les fournisseurs
              // selon le sens choisi.
              const cible = champ.lienDepuis
                ? String(valeurs[champ.lienDepuis] ?? champ.lien ?? "")
                : (champ.lien ?? "");
              return (
                <LinkField
                  id={id}
                  invalid={invalid}
                  doctype={cible}
                  filtres={champ.filtresLien}
                  sansSuffixe={champ.sansSuffixeSociete}
                  // Un lien à cible variable (« Client ou prospect ») ne crée
                  // que sur la cible pour laquelle la création est déclarée :
                  // un prospect n'a pas de `customer_name`.
                  creation={cible === (champ.lien ?? "") ? champ.creationRapide : undefined}
                  valeur={String(valeurs[champ.nom] ?? "")}
                  onChange={(v) => poser(champ.nom, v)}
                />
              );
            }
            case "liste":
              return (
                <Select
                  id={id}
                  invalid={invalid}
                  value={String(valeurs[champ.nom] ?? "")}
                  onChange={(e) => {
                    poser(champ.nom, e.target.value);
                    // Changer le type de tiers invalide le tiers déjà choisi :
                    // le garder enverrait un client dans un champ fournisseur.
                    if (champ.nom === "party_type") poser("party", "");
                  }}
                >
                  {/* ⚠️  Une liste FACULTATIVE doit pouvoir rester vide. Sans
                      cette ligne, le navigateur affichait le premier choix
                      alors que rien n'était retenu : « Effectif : 1 à 10 » à
                      l'écran, et rien d'enregistré. */}
                  {!champ.requis && champ.defaut === undefined && !champ.choix?.some((c) => c.valeur === "") ? (
                    <option value="">—</option>
                  ) : null}
                  {champ.choix?.map((c) => (
                    <option key={c.valeur} value={c.valeur}>
                      {c.libelle}
                    </option>
                  ))}
                </Select>
              );
            case "zone":
              return (
                <textarea
                  id={id}
                  rows={3}
                  value={String(valeurs[champ.nom] ?? "")}
                  onChange={(e) => poser(champ.nom, e.target.value)}
                  className={inputClasses(invalid)}
                />
              );
            case "case":
              return (
                <label className="flex items-center gap-2 pt-1">
                  <input
                    id={id}
                    type="checkbox"
                    checked={Boolean(valeurs[champ.nom])}
                    onChange={(e) => poser(champ.nom, e.target.checked ? 1 : 0)}
                    className="size-4 rounded border-line text-accent focus:ring-2 focus:ring-accent/20"
                  />
                  <span className="text-[13px] text-ink-muted">Oui</span>
                </label>
              );
            case "nombre":
            case "montant":
              return (
                <Input
                  id={id}
                  invalid={invalid}
                  type="number"
                  min={0}
                  step="any"
                  value={String(valeurs[champ.nom] ?? "")}
                  onChange={(e) => poser(champ.nom, Number(e.target.value) || 0)}
                />
              );
            case "date":
              return (
                <Input
                  id={id}
                  invalid={invalid}
                  type="date"
                  value={String(valeurs[champ.nom] ?? "")}
                  onChange={(e) => poser(champ.nom, e.target.value)}
                />
              );
            default:
              return (
                <Input
                  id={id}
                  invalid={invalid}
                  value={String(valeurs[champ.nom] ?? "")}
                  onChange={(e) => poser(champ.nom, e.target.value)}
                />
              );
          }
        }}
      </Field>
    );
  }

  return (
    <div className="mx-auto max-w-[900px] space-y-6">
      <PageHeader
        title={modification ? `Modifier ${nom}` : ressource.nouveauLibelle}
        // Le sous-titre dépend du cycle de vie du doctype. Le premier jet
        // annonçait « Client sera enregistrée en brouillon » : faux — une fiche
        // client n'a pas de brouillon — et mal accordé, parce qu'il collait un
        // libellé au hasard devant un participe figé au féminin.
        description={
          modification
            ? "Modifiez ce qui doit l'être. Les champs non affichés gardent leur valeur."
            : ressource.soumettable
              ? // Le verbe de la ressource quand elle en a un : un ordre de
                // fabrication se « lance », et le bouton de sa fiche le dit.
                `Les champs indispensables. Le document part en brouillon : vous pourrez le relire avant de le ${(ressource.motValider?.groupe ?? "Valider").toLowerCase()}.`
              : "Les champs indispensables. Le reste garde les valeurs par défaut."
        }
        action={
          <Button
            variant="ghost"
            icon={ArrowLeft}
            onClick={() =>
              router.push(
                nom
                  ? `/${ressource.base}/${ressource.slug}/${encodeURIComponent(nom)}`
                  : `/${ressource.base}/${ressource.slug}`,
              )
            }
          >
            {nom ? "Retour à la fiche" : "Retour à la liste"}
          </Button>
        }
      />

      <BandeauConformite conformite={ressource.conformite} />

      {erreurServeur ? (
        <div className="animate-rise flex items-start gap-2.5 rounded-xl border border-line bg-[var(--color-danger-soft)] px-4 py-3">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--color-danger)]" />
          <p className="text-[13px] text-ink">{erreurServeur}</p>
        </div>
      ) : null}

      {/* ── Ce que l'assistant a posé, et ce qu'il n'a pas pu poser ──────────

          Deux phrases indispensables.

          « Rien n'est enregistré » : l'utilisateur voit un formulaire rempli et
          peut croire le document créé. Il ne l'est pas, et ne le sera qu'après
          son propre clic sur Enregistrer.

          Ce qui a été ÉCARTÉ, et pourquoi : sans cette liste, une valeur
          inventée par le modèle disparaît en silence. L'utilisateur enregistre
          un document incomplet sans jamais savoir qu'on lui avait proposé
          autre chose. */}
      {prefillPose ? (
        <div className="animate-rise rounded-xl border border-line bg-surface-2 px-4 py-3">
          <p className="text-[13px] text-ink">
            {/* Qui a rempli : un bouton d'une fiche, ou un assistant. L'écran ne prête pas à node IA ce qu'il n'a pas fait. */}
            {prefillPose.champs.length > 0
              ? `${reprisDUneFiche(parametres) ? "Repris de la fiche :" : "node IA a prérempli"} ${prefillPose.champs.length} champ${
                  prefillPose.champs.length > 1 ? "s" : ""
                }. ${reprisDUneFiche(parametres) ? "Rien" : "Relisez-les : rien"} n'est enregistré tant que vous n'avez pas cliqué sur Enregistrer.`
              : reprisDUneFiche(parametres)
                ? "Aucun champ de cet écran n'a pu être repris de la fiche."
                : "node IA n'a pu préremplir aucun champ de cet écran."}
          </p>
          {prefillPose.ignores.length > 0 ? (
            <ul className="mt-1.5 space-y-0.5 text-xs text-ink-muted">
              {prefillPose.ignores.map((i) => (
                <li key={i.cle}>
                  « {i.cle} » non repris — {i.motif}.
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {/* Le client arrive du CRM : il doit voir que ce devis restera rattaché à
          son affaire, sinon le lien est invisible jusqu'à ce qu'il retourne
          dans le CRM se demander pourquoi rien n'apparaît. */}
      {prefillAffaire ? (
        <div className="animate-rise rounded-xl border border-line bg-surface-2 px-4 py-3">
          <p className="text-[13px] text-ink">
            Devis rattaché à l&apos;affaire{" "}
            <span className="font-medium">{prefillAffaire}</span>. Le client et
            les produits de l&apos;affaire ont été repris ; vous pouvez les
            ajuster avant d&apos;enregistrer.
          </p>
        </div>
      ) : null}

      <Section delay={1}>
        <div className="space-y-5">
          <FormGrid>
            {ressource.champs.filter((champ) => !nomFige(champ.nom, modification)).map((champ) =>
              champ.type === "zone" ? (
                <FormFull key={champ.nom}>{rendreChamp(champ)}</FormFull>
              ) : (
                rendreChamp(champ)
              ),
            )}
          </FormGrid>

          {ressource.lignes ? (
            <div className="space-y-3">
              <SectionLabel>{ressource.lignes.libelle}</SectionLabel>
              <LignesDocument
                config={ressource.lignes}
                lignes={lignes}
                onChange={(l) => {
                  setLignes(l);
                  setErreurs((e) => {
                    if (!e._lignes) return e;
                    const suite = { ...e };
                    delete suite._lignes;
                    return suite;
                  });
                }}
              />
              {erreurs._lignes ? (
                <p className="flex items-center gap-1 text-xs text-[var(--color-danger)]">
                  <TriangleAlert className="size-3.5 shrink-0" />
                  {erreurs._lignes}
                </p>
              ) : null}
            </div>
          ) : null}

          {ressource.champsOptionnels?.length ? (
            <OptionalFields
              // Ouvert d'office si l'assistant a posé une valeur là-dedans :
              // sinon le bandeau demande de relire l'invisible.
              ouvertParDefaut={(prefillPose?.champs ?? []).some((c) =>
                ressource.champsOptionnels?.some((o) => o.nom === c),
              )}
              erreurDedans={ressource.champsOptionnels.some((o) => Boolean(erreurs[o.nom]))}
            >
              <FormGrid>
                {ressource.champsOptionnels.map((champ) =>
                  champ.type === "zone" ? (
                    <FormFull key={champ.nom}>{rendreChamp(champ)}</FormFull>
                  ) : (
                    rendreChamp(champ)
                  ),
                )}
              </FormGrid>
            </OptionalFields>
          ) : null}

          <FormActions>
            <Button
              variant="ghost"
              onClick={() =>
                router.push(
                  nom
                    ? `/${ressource.base}/${ressource.slug}/${encodeURIComponent(nom)}`
                    : `/${ressource.base}/${ressource.slug}`,
                )
              }
              disabled={envoi}
            >
              Annuler
            </Button>
            <Button
              variant="primary"
              onClick={enregistrer}
              disabled={envoi || chargement}
              visite="formulaire-enregistrer"
            >
              {envoi ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </FormActions>
        </div>
      </Section>
    </div>
  );
}
