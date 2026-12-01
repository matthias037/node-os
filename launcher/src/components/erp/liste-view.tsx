"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDonneesModifiees } from "@/lib/donnees-modifiees";
import { useRouter } from "next/navigation";
import { Columns3, FolderKanban, List, Plus, RefreshCw, TriangleAlert } from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/erp/button";
import { Section } from "@/components/erp/section";
import { StatusPill } from "@/components/erp/status-pill";
import { DataTable, type Column } from "@/components/erp/data-table";
import { SkeletonTable } from "@/components/erp/skeleton";
import { KanbanErp } from "@/components/erp/kanban-view";
import { formaterEuros } from "@/components/erp/line-items";
import { BandeauConformite } from "@/components/erp/bandeau-conformite";
import { ActionsGroupees } from "@/components/erp/actions-groupees";
import { EtiquetteImportance, PointImportance } from "@/components/erp/importance";
import {
  compter,
  estChampRefuse,
  listerDocuments,
  verifierPermission,
  FrappeError,
  type DocumentFrappe,
} from "@/lib/erp/api";
import { sansChampsMaison, useRessourceDuSite } from "@/lib/erp/champs-maison";
import { maPortee } from "@/lib/crm/ma-portee";
import { COULEURS_PISTE, libelleCouleur, teinteDe } from "@/config/crm-champs";
import { avisDePlafond, enNombre, lireParTranches, ordreStable } from "@/lib/erp/pages";
import {
  cleDeProjet,
  libelleDeProjet,
  libellesDeProjets,
  projetsALire,
  projetsPresents,
  rangDImportance,
} from "@/lib/erp/projets";
import { ongletSansFiltre, type ColonneErp } from "@/config/erp";
import { ressourceParSlug } from "@/config/ressources";
import { nomLivre, traduireTerme } from "@/lib/erp/lexique";
import type { DroitsListe } from "@/lib/erp/actions-groupees";
import { conserverExistants } from "@/lib/selection";

/**
 * Liste générique — l'écran servi pour les treize ressources de l'ERP.
 *
 * Ce qu'il fait de plus qu'une liste Frappe : des libellés français, des
 * montants en euros, un état vide qui propose le geste suivant, et des colonnes
 * qui se replient au lieu de forcer un défilement horizontal sur mobile.
 */

/**
 * Combien de fiches nommer par lecture, pour la colonne « Projet ». Les noms
 * voyagent dans l'adresse de la requête : un lot borné la garde courte.
 */
const LOT_DE_PROJETS = 100;

export function formaterDate(valeur: unknown): string {
  if (!valeur || typeof valeur !== "string") return "—";
  const date = new Date(valeur);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

/**
 * Rend l'état d'un document.
 *
 * Deux sources selon le doctype : un champ `status` textuel (factures, bons de
 * livraison) ou le seul `docstatus` numérique (écritures, mouvements de stock).
 * `StatusPill` ne connaît que des libellés, on traduit donc `docstatus` avant
 * de le lui passer.
 */
function rendreEtat(valeur: unknown, doctype: string): React.ReactNode {
  if (typeof valeur === "number") {
    const parNumero = ["Draft", "Submitted", "Cancelled"][valeur];
    return <StatusPill status={parNumero ?? "—"} doctype={doctype} />;
  }
  // Le type compte : « Open » est un devis envoyé, et une fiche de travail à
  // faire (`ETATS_PAR_DOCTYPE`).
  if (typeof valeur === "string" && valeur) return <StatusPill status={valeur} doctype={doctype} />;
  return <span className="text-ink-faint">—</span>;
}

function rendreCellule(colonne: ColonneErp, doc: DocumentFrappe, doctype: string): React.ReactNode {
  const valeur = doc[colonne.nom];

  switch (colonne.type) {
    case "montant":
      return (
        <span className="font-medium text-ink">
          {formaterEuros(typeof valeur === "number" ? valeur : 0)}
        </span>
      );
    case "date":
      return <span className="text-ink-muted">{formaterDate(valeur)}</span>;
    case "etat":
      return rendreEtat(valeur, doctype);
    case "booleen":
      // Un « Non » sur chaque ligne est du bruit : seul le cas vrai mérite
      // d'être signalé (un compte de regroupement, un article désactivé).
      return valeur ? (
        <span className="text-[13px] text-ink-muted">Oui</span>
      ) : (
        <span className="text-ink-faint">—</span>
      );
    case "terme":
      return valeur ? (
        <span className="text-ink">{traduireTerme(String(valeur), doctype)}</span>
      ) : (
        <span className="text-ink-faint">—</span>
      );
    case "nombre":
      return (
        <span className="tabular-nums text-ink">
          {typeof valeur === "number" ? valeur.toLocaleString("fr-FR") : "—"}
        </span>
      );
    default:
      return valeur ? (
        <span className="text-ink">{nomLivre(colonne.lien, String(valeur))}</span>
      ) : (
        <span className="text-ink-faint">—</span>
      );
  }
}

/** Valeur servant au tri et à la recherche. */
function valeurBrute(colonne: ColonneErp, doc: DocumentFrappe, doctype: string): string | number {
  const valeur = doc[colonne.nom];
  if (typeof valeur === "number") return valeur;
  if (typeof valeur === "boolean") return valeur ? 1 : 0;
  if (!valeur) return "";
  // Le tri et la recherche portent sur le libellé AFFICHÉ : chercher
  // « charges » ne doit pas obliger à taper « Expense ».
  return colonne.type === "terme"
    ? traduireTerme(String(valeur), doctype)
    : nomLivre(colonne.lien, String(valeur));
}

export function ListeErp({ slug, ongletDemande }: { slug: string; ongletDemande?: string }) {
  const router = useRouter();
  // Le registre porte des icônes — des composants React — qui ne franchissent
  // pas la frontière serveur → client. La page ne transmet donc que le slug, et
  // la ressource est résolue ici. Elle existe forcément : la page serveur a
  // déjà répondu 404 pour un slug inconnu.
  //
  // ── Les champs maison (12/10/2026) ────────────────────────────────────────
  //
  // Une piste porte une couleur et une adresse que NØDE OS ajoute au doctype.
  // Un site qui ne les a pas ferait échouer toute la liste : on ne les demande
  // qu'une fois le site vérifié (`connu`), et si Frappe les refuse quand même
  // (`refuse`), la liste se relit sans eux — jamais d'écran vide pour cela.
  const duSite = useRessourceDuSite(ressourceParSlug(slug)!);
  const [refuse, setRefuse] = useState(false);
  const ressource = useMemo(
    () => (refuse ? sansChampsMaison(duSite.ressource) : duSite.ressource),
    [refuse, duSite.ressource],
  );
  const connu = duSite.connu;
  /** Le filtre par couleur, quand la ressource en porte une. Jamais envoyé au serveur : tout est déjà là. */
  const [couleur, setCouleur] = useState<string | null>(null);
  /** Le projet choisi au-dessus de la liste (sa clé), quand la ressource en a. Filtré ici, comme la couleur. */
  const [projetChoisi, setProjetChoisi] = useState<string | null>(null);
  /** Le nom lisible de chaque projet, lu chez la fiche (`lib/erp/projets.ts`). */
  const [libellesProjets, setLibellesProjets] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [documents, setDocuments] = useState<DocumentFrappe[] | null>(null);
  // ── Où en est la lecture (12/10/2026) ─────────────────────────────────────
  //
  // La liste est lue EN ENTIER, par tranches (`lib/erp/pages.ts`). « en-cours »
  // tant qu'il en reste à lire ; « plafonnee » quand elle dépasse le plafond —
  // l'écran l'écrit alors, avec le nombre total s'il a pu être compté.
  const [lecture, setLecture] = useState<"entiere" | "en-cours" | "plafonnee">("entiere");
  const [total, setTotal] = useState<number | null>(null);
  // Chaque lecture porte un numéro : une lecture dépassée (on a changé d'onglet
  // pendant qu'elle courait) s'arrête et n'écrit plus rien à l'écran.
  const tour = useRef(0);
  const [erreur, setErreur] = useState<string | null>(null);
  const [rechargement, setRechargement] = useState(false);

  // L'erreur n'est effacée qu'une fois le RÉSULTAT connu, pas au lancement.
  // Deux raisons : un `setState` synchrone en tête de fonction se propage dans
  // l'effet qui l'appelle et déclenche un rendu en cascade ; et surtout, vider
  // le message dès le clic sur « Réessayer » ferait clignoter l'écran — le
  // client verrait l'erreur disparaître, puis revenir.
  // Onglet d'état sélectionné. Toujours le premier du registre au montage —
  // « Tous » par convention : ouvrir une liste sur un sous-ensemble sans que le
  // client l'ait demandé lui fait croire que des documents ont disparu.
  //
  // Sauf quand le LIEN le demande (`?onglet=retard`, 26/10/2026) : une tuile
  // « 3 factures en retard » du tableau de bord ouvre la liste sur elles —
  // c'est le client qui l'a demandé en cliquant. Une clé inconnue est ignorée.
  const [ongletEtat, setOngletEtat] = useState(() =>
    ongletDemande && ressource.filtreEtat?.onglets.some((o) => o.cle === ongletDemande)
      ? ongletDemande
      : (ressource.filtreEtat?.onglets[0]?.cle ?? "tous"),
  );

  // ── Liste ou tableau ──────────────────────────────────────────────────────
  //
  // ⚠️  LA LISTE RESTE LA VUE PAR DÉFAUT, même là où le tableau existe. Une
  //     liste se cherche, se trie et se lit sur un téléphone ; un kanban, non.
  //     Ouvrir d'emblée sur le tableau imposerait à tous le point de vue d'un
  //     commercial qui suit une progression, alors que la plupart des passages
  //     sur cet écran cherchent UN document.
  //
  // ⚠️  Le choix n'est PAS mémorisé. Le faire demanderait de décider s'il vaut
  //     par ressource, par personne ou par appareil — et un écran qui s'ouvre
  //     dans un état qu'on ne se rappelle pas avoir choisi est plus déroutant
  //     qu'un écran toujours identique.
  const [vue, setVue] = useState<"liste" | "tableau">("liste");

  // ── La sélection multiple (16/09/2026) ────────────────────────────────────
  //
  // Les noms cochés. Vidée à chaque changement de ressource, d'onglet ou de
  // vue : une sélection invisible sur laquelle on agirait est le pire défaut
  // d'une action de masse. Après rechargement, ce qui n'existe plus se décoche.
  const [choisis, setChoisis] = useState<Set<string>>(() => new Set());

  // `progressif` : la première page s'affiche dès la première tranche, la suite
  // arrive derrière. Vrai au premier affichage seulement — une liste déjà à
  // l'écran qu'on actualise ne doit pas rétrécir à 500 lignes puis regrossir :
  // la page 7 où l'on se trouve disparaîtrait le temps de la relire.
  const lire = useCallback(async (progressif: boolean) => {
    const moi = (tour.current += 1);
    try {
      const filtreEtat = ressource.filtreEtat;
      const onglet = filtreEtat?.onglets.find((o) => o.cle === ongletEtat);
      const filtres =
        filtreEtat && onglet?.valeurs?.length
          ? { [filtreEtat.champ]: ["in", onglet.valeurs] }
          : undefined;

      // ⚠️  LES CHAMPS DU TABLEAU S'AJOUTENT À CEUX DES COLONNES. La liste ne
      //     demandait que ses propres colonnes ; une carte de kanban qui affiche
      //     « prochaine étape » aurait donc été muette, sans erreur et sans
      //     indice — il aurait fallu penser à déclarer le champ deux fois. On
      //     fait l'union ici, une bonne fois, plutôt que de compter sur la
      //     mémoire de qui ajoutera le prochain tableau.
      const k = ressource.kanban;
      const champs = [
        ...new Set([
          ...ressource.colonnes.map((c) => c.nom),
          ...(k
            ? [k.champ, k.titre, k.sousTitre, k.montant, k.echeance].filter(
                (x): x is string => Boolean(x),
              )
            : []),
          // Les gestes groupés décident sur ces deux-là : un document validé
          // s'annule avant de se supprimer, une fiche désactivée se réactive.
          ...(ressource.soumettable ? ["docstatus"] : []),
          ...(ressource.champDesactivation ? [ressource.champDesactivation] : []),
          ...(ressource.champCouleur ? [ressource.champCouleur] : []),
          ...(ressource.importance ? [ressource.importance.champ] : []),
          ...(ressource.projet ? [ressource.projet.champType, ressource.projet.champNom] : []),
        ]),
      ];

      // ⚠️  UN ORDRE TOTAL. Lue par tranches, une liste triée sur la seule
      //     date servirait deux fois un document et jamais son voisin de même
      //     date : le nom départage.
      const ordre = ordreStable(ressource.triDefaut, ressource.sensDefaut ?? "desc");
      const resultat = await lireParTranches(
        (depart, limite) =>
          listerDocuments(ressource.doctype, { champs, filtres, ordre, limite, depart }),
        {
          surTranche: (lus) => {
            if (moi !== tour.current) return false;
            if (progressif) {
              setDocuments(lus);
              setLecture("en-cours");
            }
          },
        },
      );
      if (!resultat || moi !== tour.current) return;

      setDocuments(resultat.documents);
      setLecture(resultat.complet ? "entiere" : "plafonnee");
      setChoisis((c) => conserverExistants(c, resultat.documents.map((d) => d.name)));
      setErreur(null);
      setTotal(null);
      // Le total ne se compte que s'il manque quelque chose : c'est lui qui
      // permet d'écrire « sur 12 340 ».
      if (!resultat.complet) {
        const compte = await compter(ressource.doctype, filtres ?? {});
        if (moi === tour.current) setTotal(compte);
      }
    } catch (e) {
      if (moi !== tour.current) return;
      // Frappe ne connaît pas un champ maison : on relit sans eux. Changer la
      // ressource relance la lecture — rien d'autre à faire ici.
      if ((ressource.champsMaison?.length ?? 0) > 0 && estChampRefuse(e)) {
        setRefuse(true);
        return;
      }
      setErreur(
        e instanceof FrappeError ? e.message : "Impossible de charger cette liste.",
      );
      // Rien plutôt qu'un morceau : une liste lue à moitié a l'air complète.
      setDocuments([]);
      setLecture("entiere");
    }
  }, [ressource, ongletEtat]);

  // Actualiser, après un geste ou sur demande : sans rien faire clignoter.
  const charger = useCallback(() => lire(false), [lire]);

  // Changement de ressource : on repasse en chargement PENDANT le rendu plutôt
  // que dans un effet. C'est le motif que React recommande pour réagir à un
  // changement de props (« adjusting state when props change ») ; un
  // `setState` synchrone dans un effet déclencherait un rendu en cascade, et
  // l'ancienne liste resterait visible le temps d'une frame — on verrait donc
  // les factures sous le titre « Articles ».
  const [slugAffiche, setSlugAffiche] = useState(slug);
  if (slugAffiche !== slug) {
    setSlugAffiche(slug);
    setDocuments(null);
    setChoisis(new Set());
    setCouleur(null);
    setProjetChoisi(null);
    setLibellesProjets(new Map());
    setRefuse(false);
    // Les clés d'onglet ne sont pas partagées entre ressources : garder
    // « perdus » en passant des devis aux factures produirait un filtre sur un
    // état que le doctype ne connaît pas, donc une liste vide inexplicable.
    setOngletEtat(ressource.filtreEtat?.onglets[0]?.cle ?? "tous");
  }

  // Chargement au montage et à chaque changement de ressource ou d'onglet.
  //
  // Tous les `setState` de `lire` sont APRÈS un `await` — donc dans une
  // microtâche, jamais dans le corps synchrone de l'effet. Interroger une API
  // distante au montage est précisément l'usage que la documentation de React
  // réserve aux effets (« synchroniser avec un système externe »).
  //
  // `connu` : pas avant de savoir si le site porte les champs maison — sinon la
  // liste se lirait deux fois, sans puis avec.
  useEffect(() => {
    if (!connu) return;
    void lire(true);
  }, [lire, connu]);

  // L'assistant vient d'écrire : la liste relit ce qu'elle affiche.
  useDonneesModifiees(charger);

  // ── Le nom des projets (16/10/2026) ───────────────────────────────────────
  //
  // Une relance ne connaît de son affaire que « CRM-DEAL-2026-00001 ». On lit,
  // pour chaque type de fiche, le champ qui la nomme — une lecture par type, et
  // seulement quand l'ENSEMBLE des fiches à nommer change : une liste qu'on
  // actualise ne relit pas des noms qu'elle a déjà. Une fiche illisible pour ce
  // compte garde son nom brut, sans erreur à l'écran.
  const projet = ressource.projet;
  const aNommer = useMemo(
    () => (projet && documents ? [...projetsALire(documents, projet)] : []),
    [projet, documents],
  );
  const signatureANommer = JSON.stringify(aNommer);
  useEffect(() => {
    if (!projet) return;
    const lots = JSON.parse(signatureANommer) as [string, string[]][];
    if (lots.length === 0) return;
    let vivant = true;
    void Promise.all(
      lots.map(async ([type, noms]) => {
        const fiches: DocumentFrappe[] = [];
        for (let i = 0; i < noms.length; i += LOT_DE_PROJETS) {
          const lot = noms.slice(i, i + LOT_DE_PROJETS);
          try {
            fiches.push(
              ...(await listerDocuments(type, {
                champs: [...(projet.titres[type] ?? [])],
                filtres: { name: ["in", lot] },
                limite: lot.length,
              })),
            );
          } catch {
            // Illisible pour ce compte (un Commercial et l'affaire d'un autre) :
            // le nom brut reste affiché.
          }
        }
        return { type, fiches };
      }),
    ).then((lus) => {
      if (vivant) setLibellesProjets(libellesDeProjets(lus, projet));
    });
    return () => {
      vivant = false;
    };
  }, [projet, signatureANommer]);

  const champCouleur = ressource.champCouleur;
  const importance = ressource.importance;
  const colonnesDuRegistre: Column<DocumentFrappe>[] = ressource.colonnes.map((c, index) => ({
    key: c.nom,
    header: c.libelle,
    secondary: c.secondaire,
    align: c.alignement,
    // La première colonne porte l'identifiant : elle ne doit jamais se couper.
    nowrap: index === 0,
    value: (doc) => valeurBrute(c, doc, ressource.doctype),
    // L'importance se trie de la plus haute à la plus basse, pas dans l'ordre
    // alphabétique de son mot — et dès le PREMIER clic : le rang est donc
    // compté à rebours, l'inconnue passant après « Basse ».
    sortValue: importance && c.nom === importance.champ ? (doc) => -rangDImportance(doc[c.nom], importance) : undefined,
    // La couleur de la fiche et son importance, devant son nom : une pastille
    // chacune, et rien quand elle n'en a pas — la colonne reste alignée par la
    // place qu'on lui garde.
    //
    // Au téléphone, la colonne « Projet » est repliée : le projet se lit sous le
    // nom, dans la même cellule — trois lignes de « Sm / Manche / Numérique »
    // poussaient l'échéance hors de l'écran.
    cell:
      index === 0 && (champCouleur || importance || projet)
        ? (doc) => {
            const sousLeNom = projet ? libelleDeProjet(doc, projet, libellesProjets) : null;
            return (
              <span className="inline-flex items-center gap-2">
                {champCouleur ? <Pastille valeur={doc[champCouleur]} /> : null}
                {importance ? <PointImportance valeur={doc[importance.champ]} importance={importance} /> : null}
                <span className="min-w-0">
                  {rendreCellule(c, doc, ressource.doctype)}
                  {sousLeNom ? <span className="block text-xs text-ink-muted lg:hidden">{sousLeNom}</span> : null}
                </span>
              </span>
            );
          }
        : importance && c.nom === importance.champ
          ? (doc) => <EtiquetteImportance valeur={doc[c.nom]} importance={importance} />
          : (doc) => rendreCellule(c, doc, ressource.doctype),
  }));
  // La colonne « Projet » vient juste après le nom : c'est elle qu'on lit en
  // second, et c'est sur elle qu'on trie pour réunir les relances d'une affaire.
  // Masquée sous 1024 px, où le projet passe sous le nom et où les boutons de
  // projet, au-dessus de la liste, font le tri.
  const colonnes: Column<DocumentFrappe>[] = projet
    ? [
        colonnesDuRegistre[0],
        {
          key: "__projet",
          header: "Projet",
          secondary: true,
          value: (doc) => libelleDeProjet(doc, projet, libellesProjets) ?? "",
          cell: (doc) => {
            const libelle = libelleDeProjet(doc, projet, libellesProjets);
            return libelle ? <span className="text-ink">{libelle}</span> : <span className="text-ink-faint">—</span>;
          },
        },
        ...colonnesDuRegistre.slice(1),
      ]
    : colonnesDuRegistre;

  // Le filtre par couleur porte sur ce qui est déjà chargé — toute la liste.
  const colorees = champCouleur && documents ? documents.some((d) => teinteDe(d[champCouleur])) : false;
  const parCouleur =
    champCouleur && couleur && documents ? documents.filter((d) => d[champCouleur] === couleur) : documents;

  // Le filtre par projet, de même. Un projet choisi qui n'a plus de document
  // sous cet onglet (ses relances sont toutes faites) ne filtre plus rien : une
  // liste vidée par un bouton qu'on ne voit plus serait inexplicable.
  const projets = useMemo(
    () => (projet && documents ? projetsPresents(documents, projet, libellesProjets) : []),
    [projet, documents, libellesProjets],
  );
  const projetActif = projetChoisi && projets.some((p) => p.cle === projetChoisi) ? projetChoisi : null;
  const affiches =
    projet && projetActif && parCouleur
      ? parCouleur.filter((d) => cleDeProjet(d, projet) === projetActif)
      : parCouleur;

  // Le droit de CRÉER se demande à Frappe : un Dirigeant n'a pas
  // nécessairement celui de créer un fournisseur, et le bouton ne doit pas
  // promettre ce que le serveur refusera.
  const [autoriseCreer, setAutoriseCreer] = useState(false);
  // Les gestes groupés aussi : on ne propose pas « Supprimer » à qui ne peut
  // pas supprimer. Frappe reste juge document par document.
  const [droits, setDroits] = useState<DroitsListe>({
    ecrire: false,
    supprimer: false,
    valider: false,
    annuler: false,
  });
  useEffect(() => {
    let annule = false;
    const d = ressource.doctype;
    Promise.all([
      verifierPermission(d, "create"),
      verifierPermission(d, "write"),
      verifierPermission(d, "delete"),
      ressource.soumettable ? verifierPermission(d, "submit") : Promise.resolve(false),
      ressource.soumettable ? verifierPermission(d, "cancel") : Promise.resolve(false),
    ]).then(([creer, ecrire, supprimer, valider, annuler]) => {
      if (annule) return;
      setAutoriseCreer(creer);
      setDroits({ ecrire, supprimer, valider, annuler });
    });
    return () => {
      annule = true;
    };
  }, [ressource.doctype, ressource.soumettable]);

  const peutCreer = ressource.champs.length > 0 && autoriseCreer;

  // ── Une liste vide pour qui ne voit que les siennes (12/10/2026) ──────────
  //
  // Le CRM ne montre à un Commercial que les pistes dont il est le commercial.
  // « Aucune piste : créez la première » lui laissait croire que l'entreprise
  // n'en avait aucune — son Dirigeant en avait 455. La question n'est posée au
  // serveur que devant une liste VIDE, et seulement là où le registre prévoit
  // un autre message.
  const aucun = documents !== null && documents.length === 0;
  const aUnMessageRestreint = Boolean(ressource.videRestreint);
  const [restreint, setRestreint] = useState(false);
  useEffect(() => {
    if (!aucun || !aUnMessageRestreint) return;
    let vivant = true;
    void maPortee().then((moi) => {
      if (vivant && moi?.portee === "les-siennes") setRestreint(true);
    });
    return () => {
      vivant = false;
    };
  }, [aucun, aUnMessageRestreint]);
  const vide = (restreint && ressource.videRestreint) || ressource.vide;

  // L'onglet courant, s'il restreint réellement la liste. `undefined` sous
  // « Tous » — l'état vide reprend alors son message d'accueil.
  const ongletFiltrant = ressource.filtreEtat?.onglets.find(
    (o) => o.cle === ongletEtat && (o.valeurs?.length ?? 0) > 0,
  );

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <PageHeader
        title={ressource.libelle}
        description={ressource.description}
        action={
          peutCreer ? (
            <Button
              variant="primary"
              icon={Plus}
              // Le repère des visites guidées « un geste par logiciel » : le
              // même pour toutes les listes, puisque c'est le même bouton.
              visite="liste-nouveau"
              onClick={() => router.push(`/${ressource.base}/${ressource.slug}/nouveau`)}
            >
              {ressource.nouveauLibelle}
            </Button>
          ) : undefined
        }
      />

      <BandeauConformite conformite={ressource.conformite} />

      {erreur ? (
        <div className="animate-rise flex items-start gap-2.5 rounded-xl border border-line bg-[var(--color-danger-soft)] px-4 py-3">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--color-danger)]" />
          <div className="min-w-0 flex-1">
            <p className="text-[13px] text-ink">{erreur}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setRechargement(true);
              void charger().finally(() => setRechargement(false));
            }}
            className="shrink-0 text-[13px] font-medium text-[var(--color-danger)] underline-offset-2 hover:underline"
          >
            {rechargement ? "Chargement…" : "Réessayer"}
          </button>
        </div>
      ) : null}

      <Section
        delay={1}
        flush
        action={
          documents ? (
            <div className="flex items-center gap-1.5">
              {ressource.kanban ? (
                <div
                  role="group"
                  aria-label="Affichage"
                  className="flex rounded-lg border border-line p-0.5"
                >
                  <BoutonVue
                    actif={vue === "liste"}
                    onClick={() => setVue("liste")}
                    icone={List}
                    libelle="Liste"
                  />
                  <BoutonVue
                    actif={vue === "tableau"}
                    onClick={() => {
                      setVue("tableau");
                      setChoisis(new Set());
                    }}
                    icone={Columns3}
                    libelle="Tableau"
                  />
                </div>
              ) : null}
              <Button
                variant="ghost"
                icon={RefreshCw}
                onClick={() => {
                  setRechargement(true);
                  void charger().finally(() => setRechargement(false));
                }}
              >
                {rechargement ? "Actualisation…" : "Actualiser"}
              </Button>
            </div>
          ) : undefined
        }
        title={
          documents
            ? lecture === "en-cours"
              ? `${enNombre(documents.length)} documents lus, la suite arrive…`
              : `${enNombre(documents.length)} ${documents.length > 1 ? "documents" : "document"}`
            : undefined
        }
        // Le plafond atteint doit se DIRE, et dire vrai. L'ancien message
        // renvoyait vers la recherche — qui ne cherchait que dans ce qui était
        // affiché. Celui-ci écrit ce qui est chargé, sur combien, et ce que la
        // recherche couvre.
        description={
          documents && lecture === "plafonnee" ? avisDePlafond(documents.length, total) : undefined
        }
      >
        {ressource.filtreEtat ? (
          <div
            role="tablist"
            aria-label="Filtrer par état"
            className="flex flex-wrap gap-1.5 border-b border-line px-4 pb-3 sm:px-5"
          >
            {ressource.filtreEtat.onglets.map((onglet) => {
              const actif = onglet.cle === ongletEtat;
              return (
                <button
                  key={onglet.cle}
                  type="button"
                  role="tab"
                  aria-selected={actif}
                  data-visite={`liste-onglet-${onglet.cle}`}
                  onClick={() => {
                    if (actif) return;
                    setOngletEtat(onglet.cle);
                    // Le squelette plutôt que l'ancienne liste : sans lui, les
                    // devis « Tous » restaient affichés sous l'onglet
                    // « Perdus » le temps de l'aller-retour.
                    setDocuments(null);
                    setChoisis(new Set());
                  }}
                  className={`rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors ${
                    actif
                      ? "bg-accent text-white"
                      : "text-ink-muted hover:bg-surface-2 hover:text-ink"
                  }`}
                >
                  {onglet.libelle}
                </button>
              );
            })}
          </div>
        ) : null}

        {projet && documents && projets.length > 1 ? (
          <div
            role="group"
            aria-label="Filtrer par projet"
            className="flex flex-wrap items-center gap-1.5 border-b border-line px-4 py-2.5 sm:px-5"
          >
            <FolderKanban className="mr-0.5 size-4 shrink-0 text-ink-faint" aria-hidden />
            <BoutonProjet actif={!projetActif} onClick={() => setProjetChoisi(null)} libelle="Tous les projets" />
            {projets.map((p) => (
              <BoutonProjet
                key={p.cle}
                actif={projetActif === p.cle}
                onClick={() => setProjetChoisi(projetActif === p.cle ? null : p.cle)}
                libelle={p.libelle}
                nombre={p.nombre}
              />
            ))}
          </div>
        ) : null}

        {champCouleur && documents && affiches && (colorees || couleur) ? (
          <div
            role="group"
            aria-label="Filtrer par couleur"
            className="flex flex-wrap items-center gap-1.5 border-b border-line px-4 py-2.5 sm:px-5"
          >
            {COULEURS_PISTE.map((c) => {
              const active = couleur === c.valeur;
              return (
                <button
                  key={c.valeur}
                  type="button"
                  aria-pressed={active}
                  aria-label={`Ne montrer que : ${c.libelle}`}
                  title={c.libelle}
                  onClick={() => setCouleur(active ? null : c.valeur)}
                  className={`grid size-8 place-items-center rounded-full border transition-colors ${
                    active ? "border-ink bg-surface-2" : "border-transparent hover:bg-surface-2"
                  }`}
                >
                  <span className="size-3.5 rounded-full" style={{ backgroundColor: c.teinte }} />
                </button>
              );
            })}
            {couleur ? (
              <>
                <button
                  type="button"
                  onClick={() => setCouleur(null)}
                  className="ml-1 text-[13px] font-medium text-accent underline-offset-2 hover:underline"
                >
                  Toutes
                </button>
                <span role="status" className="ml-auto text-[13px] tabular-nums text-ink-muted">
                  {enNombre((parCouleur ?? documents).length)} sur {enNombre(documents.length)}
                </span>
              </>
            ) : null}
          </div>
        ) : null}

        {documents !== null && !(vue === "tableau" && ressource.kanban) ? (
          <ActionsGroupees
            ressource={ressource}
            documents={documents}
            choisis={choisis}
            droits={droits}
            onChoisis={setChoisis}
            onTermine={() => void charger()}
          />
        ) : null}

        {documents === null ? (
          <SkeletonTable rows={6} />
        ) : vue === "tableau" && ressource.kanban ? (
          <KanbanErp
            ressource={ressource}
            documents={affiches ?? documents}
            projetDe={projet ? (doc) => libelleDeProjet(doc, projet, libellesProjets) : undefined}
            // Après un déplacement, on relit : Frappe a pu changer autre chose
            // que l'état — une date de clôture, un propriétaire — et le tableau
            // doit montrer ce qui est en base, pas ce qu'on a envoyé.
            onChange={() => void charger()}
          />
        ) : (
          // Le repère de l'accompagnement : « ouvrez une fiche de la liste ».
          // Seulement s'il y a une fiche à ouvrir : sur une liste vide, le
          // guide doit dire ce qui manque, pas montrer un tableau sans ligne.
          <div data-visite={(affiches ?? documents).length > 0 ? "liste-lignes" : undefined}>
          <DataTable
            columns={colonnes}
            rows={affiches ?? documents}
            selection={{
              choisis,
              onChange: setChoisis,
              libelle: (doc) => `Sélectionner ${doc.name}`,
            }}
            searchPlaceholder={`Rechercher dans ${ressource.libelle.toLowerCase()}…`}
            onRowClick={(doc) =>
              router.push(`/${ressource.base}/${ressource.slug}/${encodeURIComponent(doc.name)}`)
            }
            empty={{
              icon: ressource.icone,
              // Sous un onglet filtrant, « Créez votre premier devis » est faux :
              // le client en a peut-être vingt, dont aucun perdu.
              title: ongletFiltrant ? (ongletFiltrant.vide?.titre ?? "Aucun résultat") : vide.titre,
              // « Revenez à … » nomme l'onglet qui montre TOUT, pas le premier :
              // la liste des fiches de travail s'ouvre sur « À faire ».
              description: ongletFiltrant
                ? (ongletFiltrant.vide?.description ??
                  `Aucun document dans l'état « ${ongletFiltrant.libelle} ». Revenez à « ${ongletSansFiltre(ressource.filtreEtat)?.libelle ?? "Tous"} » pour voir l'ensemble.`)
                : vide.description,
              action: peutCreer && !ongletFiltrant ? (
                <Button
                  variant="primary"
                  icon={Plus}
                  visite="liste-nouveau"
                  onClick={() => router.push(`/${ressource.base}/${ressource.slug}/nouveau`)}
                >
                  {ressource.nouveauLibelle}
                </Button>
              ) : undefined,
            }}
          />
          </div>
        )}
      </Section>
    </div>
  );
}

/**
 * La pastille de couleur d'une fiche. Sans couleur, la place est gardée : les
 * noms d'une colonne restent alignés, colorés ou non.
 */
export function Pastille({ valeur }: { valeur: unknown }) {
  const teinte = teinteDe(valeur);
  return (
    <span
      role={teinte ? "img" : undefined}
      aria-label={teinte ? `Couleur : ${libelleCouleur(valeur)}` : undefined}
      aria-hidden={teinte ? undefined : true}
      className="size-2.5 shrink-0 rounded-full"
      style={teinte ? { backgroundColor: teinte } : undefined}
    />
  );
}

/** Un projet au-dessus de la liste : son nom, et combien de documents s'y rattachent. */
function BoutonProjet({
  actif,
  onClick,
  libelle,
  nombre,
}: {
  actif: boolean;
  onClick: () => void;
  libelle: string;
  nombre?: number;
}) {
  return (
    <button
      type="button"
      aria-pressed={actif}
      onClick={onClick}
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors ${
        actif
          ? "border-accent bg-accent text-white"
          : "border-line text-ink-muted hover:border-line-strong hover:text-ink"
      }`}
    >
      <span className="truncate">{libelle}</span>
      {nombre !== undefined ? (
        <span className={`tabular-nums text-xs ${actif ? "text-white/80" : "text-ink-faint"}`}>{nombre}</span>
      ) : null}
    </button>
  );
}

/** Un bouton du sélecteur d'affichage. */
function BoutonVue({
  actif,
  onClick,
  icone: Icone,
  libelle,
}: {
  actif: boolean;
  onClick: () => void;
  icone: React.ComponentType<{ className?: string }>;
  libelle: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={actif}
      title={libelle}
      className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors ${
        actif ? "bg-accent-soft text-accent-strong" : "text-ink-muted hover:bg-surface-2"
      }`}
    >
      <Icone className="size-4" />
      <span className="hidden sm:inline">{libelle}</span>
    </button>
  );
}
