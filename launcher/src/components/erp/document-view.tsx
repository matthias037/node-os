"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { useDonneesModifiees } from "@/lib/donnees-modifiees";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Ban,
  ArrowRightLeft,
  Check,
  EyeOff,
  Eye,
  Mail,
  Pencil,
  Trash2,
  TriangleAlert,
} from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/erp/button";
import { Section, SectionLabel } from "@/components/erp/section";
import { StatusPill } from "@/components/erp/status-pill";
import { SkeletonLine } from "@/components/erp/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { formaterEuros } from "@/components/erp/line-items";
import { formaterDate } from "@/components/erp/liste-view";
import {
  annulerDocument,
  convertirDocument,
  documentsLies,
  lireDocument,
  preparerEcritures,
  soumettreDocument,
  supprimerDocument,
  supprimerRattaches,
  mettreAJourDocument,
  verifierPermission,
  FrappeError,
  type DocumentFrappe,
} from "@/lib/erp/api";
import { heureLisible, nomLivre, traduireTerme } from "@/lib/erp/lexique";
import { classerRattaches, decompteRattaches, type DocumentLie } from "@/lib/erp/liens";
import { segmentsDeNote } from "@/lib/texte-note";
import { libelleSansSuffixe, type ChampErp, type GesteErp } from "@/config/erp";
import { ressourceParSlug } from "@/config/ressources";
import { useRessourceDuSite } from "@/lib/erp/champs-maison";
import { useMetier } from "@/lib/metier/contexte";
import { noterRecent } from "@/components/erp/recherche";
import { EnvoiEmailDialogue } from "@/components/erp/envoi-email";
import { EchangesDocument } from "@/components/erp/echanges-document";
import { PanneauDocuments } from "@/components/erp/documents";
import { BandeauConformite } from "@/components/erp/bandeau-conformite";

/**
 * Fiche d'un document ERP.
 *
 * ── Consultation, et les deux gestes qui comptent ───────────────────────────
 *
 * Valider et annuler. Ce sont les seules transitions qu'une PME effectue au
 * quotidien, et les seules qu'ERPNext protège par des contrôles qu'on ne
 * réécrira pas : un brouillon devient définitif, un document validé s'annule
 * mais ne se modifie plus.
 *
 * La modification d'un brouillon n'est PAS offerte ici. Ce serait un troisième
 * formulaire à maintenir, et le besoin réel — corriger une erreur de saisie —
 * se traite en supprimant le brouillon et en le recréant. On préfère ne pas
 * proposer qu'offrir une modification partielle qui laisserait des documents à
 * moitié cohérents.
 */

function estVide(valeur: unknown): boolean {
  return valeur === null || valeur === undefined || valeur === "" || valeur === 0;
}

/**
 * Pied de totaux d'un document commercial.
 *
 * Les trois montants viennent d'ERPNext (`net_total`, `total_taxes_and_charges`,
 * `grand_total`) et ne sont JAMAIS recalculés ici : lui seul connaît les
 * arrondis, les remises de pied et les taxes multiples. Un total recalculé côté
 * écran finirait par différer de celui du PDF, et c'est le PDF qui engage.
 *
 * Ne s'affiche que si le document porte réellement un total HT — les documents
 * sans valorisation (bon de livraison, mouvement de stock) n'ont pas de pied.
 */
function TotauxDocument({ doc }: { doc: Record<string, unknown> }) {
  const ht = doc.net_total;
  if (typeof ht !== "number") return null;

  const tva = typeof doc.total_taxes_and_charges === "number"
    ? doc.total_taxes_and_charges
    : 0;
  const ttc = typeof doc.grand_total === "number" ? doc.grand_total : ht + tva;

  const lignes: { libelle: string; montant: number; fort?: boolean }[] = [
    { libelle: "Total HT", montant: ht },
    { libelle: "TVA", montant: tva },
    { libelle: "Total TTC", montant: ttc, fort: true },
  ];

  return (
    <div className="flex justify-end border-t border-line pt-3">
      <dl className="w-full max-w-xs space-y-1.5">
        {lignes.map((l) => (
          <div
            key={l.libelle}
            className={`flex items-baseline justify-between gap-4 ${
              l.fort ? "border-t border-line pt-1.5" : ""
            }`}
          >
            <dt
              className={
                l.fort
                  ? "text-[13px] font-semibold text-ink"
                  : "text-[13px] text-ink-muted"
              }
            >
              {l.libelle}
            </dt>
            <dd
              className={`tabular-nums ${
                l.fort
                  ? "text-[15px] font-semibold text-ink"
                  : "text-[13px] text-ink"
              }`}
            >
              {formaterEuros(l.montant)}
            </dd>
          </div>
        ))}
        {/* Une TVA nulle sur un document français est presque toujours une
            erreur de saisie. On ne la corrige pas d'autorité — l'export et la
            franchise en base sont légitimes — mais on la dit. */}
        {tva === 0 && ht > 0 ? (
          <p className="pt-1 text-[12px] text-ink-muted">
            Aucune TVA sur ce document. Vérifiez le régime choisi s&apos;il ne
            s&apos;agit pas d&apos;un export ou d&apos;une franchise en base.
          </p>
        ) : null}
      </dl>
    </div>
  );
}

/**
 * Ce qu'un logiciel peut greffer sur la fiche générique.
 *
 * ── Pourquoi des fonctions, et pas des éléments ─────────────────────────────
 *
 * Les greffons ont besoin du document lu ET du moyen de le relire après avoir
 * écrit — convertir une piste, changer un état, ajouter un interlocuteur. Un
 * élément passé tout fait ne les aurait pas. `executer` est LE MÊME mécanisme
 * que les boutons natifs : même attente, même bandeau d'erreur, même relecture.
 */
export interface ContexteFiche {
  doc: DocumentFrappe;
  recharger: () => Promise<void>;
  executer: (nom: string, operation: () => Promise<void>) => Promise<void>;
  /** L'action en cours, s'il y en a une — pour désactiver ce qui doit l'être. */
  action: string | null;
}

export function DocumentErp({
  slug,
  nom,
  entete,
  actions,
  apres,
  sansGestes,
}: {
  slug: string;
  nom: string;
  /** À la place de la pastille d'état — un changeur d'état, par exemple. */
  entete?: (ctx: ContexteFiche) => React.ReactNode;
  /** En tête de la rangée de boutons, avant « Modifier ». */
  actions?: (ctx: ContexteFiche) => React.ReactNode;
  /** Sous la carte principale — ce qui se rattache à la fiche. */
  apres?: (ctx: ContexteFiche) => React.ReactNode;
  /**
   * Les gestes génériques à ne PAS offrir dans l'état où se trouve ce document.
   *
   * `RessourceErp.gestesRetires` vaut pour tous les documents d'un écran. Ici,
   * c'est le document lu qui décide : un ordre de fabrication dont une fiche de
   * travail est terminée ne s'annule plus (ERPNext le refuse), et le bouton qui
   * le proposerait encore serait un bouton qui échoue à tous les coups.
   */
  sansGestes?: (ctx: ContexteFiche) => readonly GesteErp[];
}) {
  const router = useRouter();
  // Voir `ListeErp` : seul le slug traverse la frontière serveur → client.
  // Sans les champs maison tant que le site ne les a pas (adresse, couleur
  // d'une piste) : la fiche se lit de toute façon en entier, ils s'y ajoutent
  // dès qu'on sait.
  const { ressource } = useRessourceDuSite(ressourceParSlug(slug)!);
  // Les écrans que l'ERP ne propose pas à cette personne : voir les conversions.
  const { retires } = useMetier();
  const horsMenu = new Set(retires);
  const [doc, setDoc] = useState<DocumentFrappe | null>(null);
  // L'origine de l'erreur change ce qu'il faut afficher : un document
  // introuvable ne doit pas laisser tourner un squelette, et le conseil de
  // désactivation n'a de sens qu'après un refus de SUPPRESSION.
  const [erreur, setErreur] = useState<{
    message: string;
    origine: "chargement" | "suppression" | "action";
  } | null>(null);
  const [action, setAction] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState(false);
  // Ce qui est rattaché à la fiche, lu à la demande de suppression — CRM
  // seulement (voir `lib/erp/liens`). `null` : lecture en cours.
  const [rattaches, setRattaches] = useState<{
    subordonnes: DocumentLie[];
    bloquants: DocumentLie[];
  } | null>(null);
  const [envoiOuvert, setEnvoiOuvert] = useState(false);
  // Confirmation d'envoi : un bandeau discret, pas une alerte. Sans lui, le
  // client ne sait pas si le message est parti et renvoie une seconde fois.
  const [envoye, setEnvoye] = useState<string | null>(null);
  // `null` = pas encore connu : on n'affiche aucun bouton d'écriture tant que
  // la réponse n'est pas là, plutôt que d'en montrer un qui disparaîtrait.
  const [droits, setDroits] = useState<{ ecrire: boolean; supprimer: boolean } | null>(
    null,
  );

  useEffect(() => {
    let annule = false;
    Promise.all([
      verifierPermission(ressource.doctype, "write", nom),
      verifierPermission(ressource.doctype, "delete", nom),
    ]).then(([ecrire, supprimer]) => {
      if (!annule) setDroits({ ecrire, supprimer });
    });
    return () => {
      annule = true;
    };
  }, [ressource.doctype, nom]);

  // Voir `ListeErp` : l'erreur n'est effacée qu'au résultat.
  const charger = useCallback(async () => {
    try {
      setDoc(await lireDocument(ressource.doctype, nom));
      setErreur(null);
    } catch (e) {
      setErreur({
        message: e instanceof FrappeError ? e.message : "Document introuvable.",
        origine: "chargement",
      });
    }
  }, [ressource.doctype, nom]);

  // L'assistant vient d'écrire : la fiche relit ce qu'elle affiche.
  useDonneesModifiees(charger);

  // Voir `ListeErp` : réinitialisation pendant le rendu, pas dans un effet.
  const cle = `${slug}/${nom}`;
  const [cleAffichee, setCleAffichee] = useState(cle);
  if (cleAffichee !== cle) {
    setCleAffichee(cle);
    setDoc(null);
  }

  // Même faux positif que dans `ListeErp` : les `setState` de `charger` sont
  // tous après un `await`.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void charger();
  }, [charger]);

  // Le document ouvert rejoint les récents : la recherche (Ctrl+K) et le
  // tableau de bord les proposent pour y revenir d'un clic (26/10/2026).
  useEffect(() => {
    if (!doc || doc.name !== nom || ressource.base !== "erp") return;
    const nomLisible = ressource.champTitre ? String(doc[ressource.champTitre] ?? "").trim() : "";
    const tiers = String(doc.customer_name ?? doc.supplier_name ?? doc.item_name ?? "").trim();
    noterRecent({
      href: `/erp/${slug}/${encodeURIComponent(nom)}`,
      titre: nomLisible || (tiers ? `${nom} · ${tiers}` : nom),
      genre: ressource.libelleSingulier,
      slug,
    });
  }, [doc, nom, slug, ressource.base, ressource.champTitre, ressource.libelleSingulier]);

  /**
   * Ouvre la confirmation de suppression.
   *
   * ⚠️  Dans le CRM, Frappe refuse d'effacer une fiche qu'une note, une relance
   *     ou un appel référence — les douze pistes importées le 15/09/2026, avec
   *     leur note, ne se supprimaient pas. On lit donc ce qui s'y rattache AVANT
   *     de confirmer : les notes, relances et appels partent avec la fiche, et
   *     la confirmation le dit ; une affaire, elle, bloque — et elle est nommée.
   */
  async function demanderSuppression() {
    setConfirmation(true);
    void preparerEcritures();
    if (ressource.base !== "crm") return;
    setRattaches(null);
    try {
      setRattaches(classerRattaches(await documentsLies(ressource.doctype, nom)));
    } catch {
      // Lecture impossible : on laisse tenter. Frappe refusera s'il le faut,
      // et son refus nomme le document qui bloque.
      setRattaches({ subordonnes: [], bloquants: [] });
    }
  }

  async function executer(nomAction: string, operation: () => Promise<void>) {
    setAction(nomAction);
    setErreur(null);
    try {
      await operation();
      // Après une suppression, l'opération a déjà navigué ailleurs : relire le
      // document produirait un 404 et un message d'erreur sur une page qu'on
      // est en train de quitter.
      if (nomAction !== "supprimer") await charger();
    } catch (e) {
      setErreur({
        message: e instanceof FrappeError ? e.message : "L'action a échoué.",
        origine: nomAction === "supprimer" ? "suppression" : "action",
      });
      setConfirmation(false);
    } finally {
      setAction(null);
    }
  }

  const docstatus = typeof doc?.docstatus === "number" ? doc.docstatus : 0;
  const etat =
    typeof doc?.status === "string" && doc.status
      ? doc.status
      : ["Draft", "Submitted", "Cancelled"][docstatus];

  // Les lignes arrivent dans le document complet, sous le nom du champ table.
  const lignes = (
    ressource.lignes && Array.isArray(doc?.[ressource.lignes.champ])
      ? (doc[ressource.lignes.champ] as Record<string, unknown>[])
      : []
  ).filter(Boolean);

  // Les gestes que CETTE ressource ne confie pas à la fiche générique : faits
  // « à la générique », ils laissent une fabrication dans une impasse (voir
  // `RessourceErp.gestesRetires`). Sa propre fiche en propose la version qui
  // dit ce qu'elle fait.
  // Ce que les greffons reçoivent : le document lu, et de quoi agir dessus.
  const contexte: ContexteFiche | null = doc
    ? { doc, recharger: charger, executer, action }
    : null;
  const gestesDeLEtat: readonly GesteErp[] = sansGestes && contexte ? sansGestes(contexte) : [];
  const retire = (geste: GesteErp) =>
    Boolean(ressource.gestesRetires?.includes(geste)) || gestesDeLEtat.includes(geste);

  // Un document VALIDÉ ne se modifie pas : ERPNext le refuse, et proposer le
  // bouton reviendrait à promettre une action qui échouera. Il faut l'annuler
  // d'abord — ce que le bouton voisin permet.
  const peutModifier =
    ressource.champs.length > 0 && docstatus === 0 && Boolean(droits?.ecrire) && !retire("modifier");
  // Ni supprimé tant qu'il est VALIDÉ (17/10/2026) : le bouton s'offrait sur
  // une facture validée, que Frappe refuse de supprimer — et qu'une facture ne
  // doit jamais l'être. Annulé, il redevient supprimable si le rôle le permet.
  const peutSupprimer = Boolean(droits?.supprimer) && docstatus !== 1 && !retire("supprimer");
  const desactive = Boolean(
    ressource.champDesactivation && doc?.[ressource.champDesactivation],
  );

  const champsAffiches: ChampErp[] = [
    ...ressource.champs,
    ...(ressource.champsOptionnels ?? []),
    // Ce qu'ERPNext CALCULE — le coût horaire d'un poste, le coût de revient
    // d'une nomenclature. Montré ici, jamais dans le formulaire.
    ...(ressource.champsCalcules ?? []),
  ];

  // La fiche se nomme par ce qu'elle EST — « FABREX », pas
  // « CRM-LEAD-2026-00005 ». L'identifiant reste lisible sous le titre.
  const titreDoc = ressource.champTitre && doc ? String(doc[ressource.champTitre] ?? "").trim() : "";
  const titre = titreDoc || nom;
  const singulier = ressource.libelleSingulier.replace(/^./, (c) => c.toUpperCase());
  return (
    <div className="mx-auto max-w-[1000px] space-y-6">
      <PageHeader
        title={titre}
        description={titre !== nom ? `${singulier} · ${nom}` : singulier}
        action={
          <Button
            variant="ghost"
            icon={ArrowLeft}
            onClick={() => router.push(`/${ressource.base}/${ressource.slug}`)}
          >
            Retour à la liste
          </Button>
        }
      />

      <BandeauConformite conformite={ressource.conformite} />

      {envoye ? (
        <div className="animate-rise flex items-start gap-2.5 rounded-xl border border-line bg-[var(--color-ok)]/10 px-4 py-3">
          <Check className="mt-0.5 size-4 shrink-0 text-[var(--color-ok)]" />
          <p className="text-[13px] text-ink">
            Document envoyé à <span className="font-medium">{envoye}</span>, PDF
            joint.
          </p>
        </div>
      ) : null}

      {erreur ? (
        <div className="animate-rise flex items-start gap-2.5 rounded-xl border border-line bg-[var(--color-danger-soft)] px-4 py-3">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--color-danger)]" />
          <div className="min-w-0 space-y-1">
            <p className="text-[13px] text-ink">{erreur.message}</p>
            {/* Le refus dit ce qui bloque ; il ne dit pas quoi faire. Sur une
                fiche désactivable, l'issue existe et se trouve juste
                au-dessus — encore faut-il la nommer. */}
            {erreur.origine === "suppression" &&
            ressource.champDesactivation &&
            !desactive ? (
              <p className="text-xs text-ink-muted">
                Vous pouvez la désactiver au lieu de la supprimer : elle
                disparaîtra des listes de choix, sans rien changer à
                l&apos;historique.
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Document illisible : on n'affiche PAS de carte. Le premier jet
          laissait le squelette tourner indéfiniment sous le message d'erreur —
          l'écran promettait un contenu qui n'arriverait jamais. */}
      {doc === null && erreur?.origine === "chargement" ? (
        <Section delay={1}>
          <EmptyState
            icon={TriangleAlert}
            title="Document introuvable"
            description="Il a peut-être été supprimé, ou son identifiant a changé."
            action={
              <Button
                variant="secondary"
                icon={ArrowLeft}
                onClick={() => router.push(`/${ressource.base}/${ressource.slug}`)}
              >
                Retour à la liste
              </Button>
            }
          />
        </Section>
      ) : (
      <Section delay={1}>
        {doc === null ? (
          <div className="space-y-4">
            <SkeletonLine w="w-32" />
            <SkeletonLine w="w-2/3" />
            <SkeletonLine w="w-1/2" />
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {/* Une fiche sans cycle de validation — client, article,
                    entrepôt — n'a pas d'état. Le `docstatus` y vaut 0, ce qui
                    affichait « Brouillon » sur un article parfaitement
                    enregistré : un état inventé, et inquiétant. */}
                {entete && contexte ? (
                  entete(contexte)
                ) : ressource.soumettable || typeof doc.status === "string" ? (
                  <StatusPill status={etat} doctype={ressource.doctype} />
                ) : null}
                {typeof doc.grand_total === "number" && doc.grand_total > 0 ? (
                  <span className="text-xl font-semibold tabular-nums text-ink">
                    {formaterEuros(doc.grand_total)}
                  </span>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-2">
                {actions && contexte ? actions(contexte) : null}

                {/* Le mot du métier quand la ressource en a un : valider un
                    ordre de fabrication, c'est le LANCER. */}
                {ressource.soumettable && docstatus === 0 && !retire("valider") ? (
                  <Button
                    variant="primary"
                    icon={Check}
                    disabled={action !== null}
                    // Le repère de l'accompagnement : « Valider », sur tout document.
                    visite="document-valider"
                    onClick={() =>
                      executer("valider", () =>
                        soumettreDocument(ressource.doctype, nom),
                      )
                    }
                  >
                    {action === "valider"
                      ? (ressource.motValider?.enCours ?? "Validation…")
                      : (ressource.motValider?.libelle ?? "Valider")}
                  </Button>
                ) : null}

                {/* ── Conversions déclarées par le registre ────────────────
                    Le geste n'est offert que sur un document VALIDÉ : ERPNext
                    refuse de convertir un brouillon, et proposer le bouton
                    avant produirait une erreur technique là où le client
                    attendait un résultat.

                    ⚠️  La méthode appelée vient du registre, jamais d'une
                        saisie — cf. `ConversionErp` dans `config/erp.ts`. */}
                {(ressource.conversions ?? [])
                  .filter((c) => !c.exigeValide || docstatus === 1)
                  // Pas de suite vers un écran que l'ERP ne propose pas ici : un
                  // cabinet dont le métier n'affiche pas les commandes convertit
                  // son devis en facture, pas en commande — et un salarié à qui
                  // un écran est retiré n'est plus conduit sur une page refusée.
                  .filter((c) => !horsMenu.has(`${ressource.base}/${c.cible}`))
                  .map((conv) => (
                    <Button
                      key={conv.methode}
                      variant="primary"
                      icon={ArrowRightLeft}
                      disabled={action !== null}
                      visite={`convertir-${conv.cible}`}
                      onClick={() =>
                        executer(conv.methode, async () => {
                          const cree = await convertirDocument(conv.methode, nom, conv.complement?.(doc));
                          // On emmène le client SUR le document créé : le laisser
                          // sur le devis lui ferait croire que rien ne s'est
                          // passé, et il recommencerait.
                          router.push(`/${ressource.base}/${conv.cible}/${cree.name}`);
                        })
                      }
                    >
                      {action === conv.methode ? "Conversion…" : conv.libelle}
                    </Button>
                  ))}

                {/* Envoi au tiers. Sur un document validé seulement : un
                    brouillon peut encore changer, et le PDF déjà parti chez le
                    client ne correspondrait plus à rien. */}
                {ressource.envoiEmail &&
                (!ressource.envoiEmail.exigeValide || docstatus === 1) ? (
                  <Button
                    variant="secondary"
                    icon={Mail}
                    disabled={action !== null}
                    onClick={() => setEnvoiOuvert(true)}
                  >
                    {ressource.envoiEmail.libelle}
                  </Button>
                ) : null}

                {ressource.soumettable && docstatus === 1 && !retire("annuler") ? (
                  <Button
                    variant="danger"
                    icon={Ban}
                    disabled={action !== null}
                    onClick={() =>
                      executer("annuler", () => annulerDocument(ressource.doctype, nom))
                    }
                  >
                    {action === "annuler" ? "Annulation…" : "Annuler le document"}
                  </Button>
                ) : null}

                {/* « Vue détaillée » renvoyait vers le Desk de Frappe. Retiré :
                    un client qui clique dessus quitte NØDE OS pour l'interface
                    anglaise qu'on remplace justement — il n'a pas à savoir
                    qu'elle existe.
                    Ce sont donc « Modifier » et « Supprimer » qui doivent
                    couvrir le besoin ici, faute de quoi une faute de frappe
                    devient définitive. */}
                {peutModifier ? (
                  <Button
                    variant="secondary"
                    icon={Pencil}
                    disabled={action !== null}
                    onClick={() =>
                      router.push(
                        `/${ressource.base}/${ressource.slug}/${encodeURIComponent(nom)}/modifier`,
                      )
                    }
                  >
                    Modifier
                  </Button>
                ) : null}

                {/* Désactiver : le geste que le client cherche vraiment quand
                    la suppression est impossible. Vingt comptes du plan
                    comptable sont référencés par la société et ne pourront
                    JAMAIS être supprimés — sans ce bouton, la fiche était une
                    impasse. */}
                {ressource.champDesactivation && droits?.ecrire ? (
                  <Button
                    variant="secondary"
                    icon={desactive ? Eye : EyeOff}
                    disabled={action !== null}
                    onClick={() =>
                      executer("desactiver", () =>
                        mettreAJourDocument(ressource.doctype, nom, {
                          [ressource.champDesactivation!]: desactive ? 0 : 1,
                        }).then(() => undefined),
                      )
                    }
                  >
                    {action === "desactiver"
                      ? "Enregistrement…"
                      : desactive
                        ? "Réactiver"
                        : "Désactiver"}
                  </Button>
                ) : null}

                {!peutSupprimer ? null : confirmation ? (
                  (() => {
                    const lecture = ressource.base === "crm" && rattaches === null;
                    const bloquants = rattaches?.bloquants ?? [];
                    const subordonnes = rattaches?.subordonnes ?? [];
                    return (
                      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--color-danger)] bg-[var(--color-danger-soft)] px-3 py-1.5">
                        <span className="text-[13px] text-ink">
                          {lecture ? (
                            "Vérification de ce qui s'y rattache…"
                          ) : bloquants.length > 0 ? (
                            <>
                              Impossible de supprimer : {decompteRattaches(bloquants)}{" "}
                              {bloquants.length > 1 ? "s'y rattachent" : "s'y rattache"} (
                              {bloquants.map((d) => d.titre).join(", ")}). Supprimez-les
                              d&apos;abord, ou retirez-en le lien.
                            </>
                          ) : (
                            <>
                              Supprimer définitivement&nbsp;?
                              {subordonnes.length > 0
                                ? ` Ce qui s'y rattache sera supprimé avec : ${decompteRattaches(subordonnes)}.`
                                : ""}
                            </>
                          )}
                        </span>
                        <Button
                          variant="ghost"
                          onClick={() => setConfirmation(false)}
                          disabled={action !== null}
                        >
                          {bloquants.length > 0 ? "Fermer" : "Non"}
                        </Button>
                        {bloquants.length > 0 ? null : (
                          <Button
                            variant="danger"
                            disabled={action !== null || lecture}
                            onClick={() =>
                              executer("supprimer", async () => {
                                await supprimerRattaches(subordonnes);
                                await supprimerDocument(ressource.doctype, nom);
                                router.push(`/${ressource.base}/${ressource.slug}`);
                              })
                            }
                          >
                            {action === "supprimer" ? "Suppression…" : "Oui, supprimer"}
                          </Button>
                        )}
                      </div>
                    );
                  })()
                ) : (
                  <Button
                    variant="danger"
                    icon={Trash2}
                    disabled={action !== null}
                    onClick={() => void demanderSuppression()}
                  >
                    Supprimer
                  </Button>
                )}
              </div>
            </div>

            {desactive ? (
              <p className="rounded-xl bg-surface-2 px-4 py-2.5 text-[13px] text-ink-muted">
                Cette fiche est désactivée : elle n&apos;apparaît plus dans les
                listes de choix, mais tout l&apos;historique qui s&apos;y
                rattache est conservé.
              </p>
            ) : null}

            <div className="grid gap-x-8 gap-y-4 border-t border-line pt-5 sm:grid-cols-2">
              {champsAffiches.map((champ) => {
                const valeur = doc[champ.nom];
                if (estVide(valeur)) return null;

                let affichage: string;
                if (champ.type === "date") affichage = formaterDate(valeur);
                else if (champ.type === "montant")
                  affichage = formaterEuros(Number(valeur) || 0);
                else if (champ.type === "case") affichage = valeur ? "Oui" : "Non";
                else if (champ.type === "liste") {
                  // Une valeur hors de la liste — un mouvement de stock né d'une
                  // fabrication — passe par le lexique : jamais l'anglais d'ERPNext.
                  affichage =
                    champ.choix?.find((c) => c.valeur === valeur)?.libelle ??
                    traduireTerme(String(valeur));
                } else if (champ.sansSuffixeSociete) {
                  affichage = libelleSansSuffixe(nomLivre(champ.lien, String(valeur)));
                } else if (champ.type === "lien") affichage = nomLivre(champ.lien, String(valeur));
                else affichage = String(valeur);

                // Un texte long (note, description) : ses retours à la ligne
                // comptent, et il vient souvent de Frappe en HTML — ramené à du
                // texte et à des liens, jamais injecté (voir `lib/texte-note`).
                if (champ.type === "zone") {
                  return (
                    <div key={champ.nom} className="space-y-0.5 sm:col-span-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                        {champ.libelle}
                      </p>
                      <p className="whitespace-pre-line break-words text-[13px] leading-relaxed text-ink">
                        {segmentsDeNote(String(valeur)).map((s, i) =>
                          s.type === "lien" ? (
                            <a
                              key={i}
                              href={s.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[var(--color-accent-strong)] underline underline-offset-2 hover:text-accent"
                            >
                              {s.texte}
                            </a>
                          ) : (
                            <Fragment key={i}>{s.valeur}</Fragment>
                          ),
                        )}
                      </p>
                    </div>
                  );
                }

                return (
                  <div key={champ.nom} className="space-y-0.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                      {champ.libelle}
                    </p>
                    <p className="text-[13px] text-ink">{affichage}</p>
                  </div>
                );
              })}
            </div>

            {ressource.lignes && lignes.length > 0 ? (
              <div className="space-y-3 border-t border-line pt-5">
                <SectionLabel>{ressource.lignes.libelle}</SectionLabel>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-[13px]">
                    <thead>
                      <tr className="border-b border-line">
                        {ressource.lignes.colonnes.map((c) => (
                          <th
                            key={c.nom}
                            scope="col"
                            className={`whitespace-nowrap px-2 py-2 text-[11px] font-semibold uppercase tracking-wider text-ink-faint ${
                              c.type === "nombre" || c.type === "montant"
                                ? "text-right"
                                : "text-left"
                            }`}
                          >
                            {c.libelle}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {lignes.map((ligne, index) => (
                        <tr
                          key={String(ligne.name ?? index)}
                          className="border-b border-line last:border-0"
                        >
                          {ressource.lignes!.colonnes.map((c) => {
                            const v = ligne[c.nom];
                            const numerique =
                              c.type === "nombre" || c.type === "montant";
                            return (
                              <td
                                key={c.nom}
                                className={`px-2 py-2.5 text-ink ${
                                  numerique ? "text-right tabular-nums" : ""
                                }`}
                              >
                                {c.type === "montant"
                                  ? formaterEuros(Number(v) || 0)
                                  : c.type === "case"
                                    ? Number(v) === 1
                                      ? "Oui"
                                      : "—"
                                  : c.type === "nombre" && v !== null && v !== undefined && v !== ""
                                    ? // « 0,3 » et non « 0.3 » : une quantité se lit à la française.
                                      Number(v).toLocaleString("fr-FR", { maximumFractionDigits: 3 })
                                  : v
                                    ? c.type === "lien"
                                      ? nomLivre(c.lien, String(v))
                                      : heureLisible(String(v))
                                    : "—"}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Pied de totaux — les montants d'ERPNext, pas les nôtres.
                    Une facture sans « Total TTC » lisible oblige le client à
                    rouvrir le Desk pour savoir ce qu'il facture ; et sans la
                    ligne de TVA, rien ne signale qu'un document est parti à
                    0 %, ce qui fut le cas de tous les devis créés avant que
                    les modèles de taxe soient provisionnés. */}
                <TotauxDocument doc={doc} />
              </div>
            ) : null}
          </div>
        )}
      </Section>
      )}

      {apres && contexte ? apres(contexte) : null}

      {/* La correspondance du document, sous ses lignes. Elle n'apparaît que
          s'il y en a : une section « Échanges » vide sur chaque devis jamais
          envoyé serait du bruit sur toutes les fiches. */}
      {/* Les documents de la fiche — joints ou créés depuis un modèle (16/10/2026).
          Sur toutes les fiches de l'ERP : un plan se joint à une pièce comme
          un bon de commande du client à sa commande. */}
      {doc && ressource.base === "erp" && !ressource.sansDocuments ? (
        <PanneauDocuments doctype={ressource.doctype} doc={doc} />
      ) : null}

      {doc ? <EchangesDocument doctype={ressource.doctype} nom={doc.name} /> : null}

      {envoiOuvert && doc && ressource.envoiEmail ? (
        <EnvoiEmailDialogue
          config={ressource.envoiEmail}
          doc={doc}
          doctype={ressource.doctype}
          onFerme={() => setEnvoiOuvert(false)}
          onEnvoye={() => {
            setEnvoiOuvert(false);
            setEnvoye(String(doc[ressource.envoiEmail!.champTiers] ?? "votre client"));
            // Le document est relu : ERPNext y accroche la communication, et le
            // statut d'un devis peut changer à l'envoi.
            void charger();
          }}
        />
      ) : null}
    </div>
  );
}
