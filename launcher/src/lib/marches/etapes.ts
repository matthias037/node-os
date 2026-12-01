import type { Annonce } from "@/lib/marches/annonce";
import type { Dossier } from "@/lib/marches/dossier";

/**
 * Les étapes d'une réponse à un marché public, datées à rebours de la date
 * limite.
 *
 * ── Pourquoi ────────────────────────────────────────────────────────────────
 *
 * « Suivre » ouvrait une affaire avec une échéance et une note : le jour de la
 * date limite s'affichait, et rien de ce qu'il faut faire avant. Le
 * propriétaire l'a demandé le 12/10/2026 : « que le CRM ait directement intégré
 * toutes les étapes qu'il faut ». Elles se créent donc dès « Suivre », dans les
 * relances de l'affaire (`CRM Task`), où elles se cochent une à une.
 *
 * ── Ce qu'une échéance veut dire ────────────────────────────────────────────
 *
 * Seule la DERNIÈRE vient de l'avis : la date limite de dépôt. Les autres sont
 * NOS rappels — douze jours avant pour les questions, six pour les pièces,
 * trois pour l'offre, la veille pour le dépôt — choisis avec le propriétaire.
 * Ce ne sont pas des délais légaux, et le détail de l'étape le dit là où cela
 * prête à confusion : la vraie date limite des questions est dans le règlement
 * de la consultation.
 *
 * ⚠️  PUR : calculé par le serveur pour l'aperçu, rejoué par les essais.
 */

export type CleDEtape = "dossier" | "decision" | "visite" | "questions" | "pieces" | "offre" | "depot" | "resultat";

export interface Etape {
  cle: CleDEtape;
  titre: string;
  /** Le jour où la relance tombe, « AAAA-MM-JJ ». */
  echeance: string;
  /** Ce qu'il y a à faire, en texte simple — tiré de l'avis. */
  detail: string;
  priorite: "Low" | "Medium" | "High";
}

const JOUR = 86_400_000;
const plus = (jour: string, n: number): string => new Date(Date.parse(`${jour}T12:00:00Z`) + n * JOUR).toISOString().slice(0, 10);
const plusTard = (a: string, b: string): string => (a > b ? a : b);
const plusTot = (a: string, b: string): string => (a < b ? a : b);
const estUnJour = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`));

/** « 2026-11-13 » → « 13/11/2026 ». */
const jourCourt = (jour: string): string => jour.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1");

/** Le titre d'une relance tient en 140 caractères chez Frappe : l'acheteur, qui la situe dans la liste, cède la place. */
function titre(action: string, acheteur: string): string {
  const nom = acheteur.trim();
  if (!nom) return action;
  const place = 140 - action.length - 3;
  return place < 12 ? action : `${action} — ${nom.length > place ? `${nom.slice(0, place - 1)}…` : nom}`;
}

/**
 * Ce que chaque relance demande — le début de son titre, avant le nom de
 * l'acheteur. C'est à lui que la veille reconnaît une étape parmi les relances
 * d'une affaire (`lib/marches/veille/affaire.ts`) : ne jamais le changer sans
 * penser aux relances déjà posées dans les CRM.
 */
export const ACTIONS: Record<CleDEtape, string> = {
  dossier: "Récupérer le dossier de consultation",
  decision: "Décider : on y va ?",
  visite: "Visite du site : s'inscrire et y aller",
  questions: "Poser nos questions à l'acheteur",
  pieces: "Réunir les pièces de la candidature",
  offre: "Mémoire technique et prix",
  depot: "Déposer l'offre sur la plateforme",
  resultat: "Résultat : demander les motifs en cas de rejet",
};

/** L'étape qu'une relance du CRM porte, d'après son titre — ou `null` si ce n'est pas une des nôtres. */
export function cleDeLaRelance(titreDeLaRelance: unknown): CleDEtape | null {
  if (typeof titreDeLaRelance !== "string") return null;
  const t = titreDeLaRelance.trim();
  return (Object.keys(ACTIONS) as CleDEtape[]).find((cle) => t === ACTIONS[cle] || t.startsWith(`${ACTIONS[cle]} — `)) ?? null;
}

/**
 * Le jour de chaque étape, d'après la date limite — sans rien d'autre : c'est
 * le CALENDRIER de la réponse, que « Suivre » pose et que la veille recale
 * quand l'acheteur rectifie son avis.
 *
 * `limite` passée : il ne reste que le résultat à attendre. `limite` absente :
 * trois semaines, de quoi poser un plan que la personne ajustera.
 */
export function echeancesDuPlan(p: { aujourdHui: string; limite: string | null; visite: boolean }): Partial<Record<CleDEtape, string>> {
  const { aujourdHui, limite } = p;
  const resultat = plus(limite ?? aujourdHui, 30);
  // Un marché déjà clos : il ne reste qu'à en attendre l'issue.
  if (limite && limite < aujourdHui) return { resultat };

  // Sans date limite écrite, trois semaines : de quoi poser un plan, que la personne ajustera.
  const fin = limite ?? plus(aujourdHui, 21);
  // La veille de la limite au plus tard — et jamais avant aujourd'hui.
  const avant = plusTard(plus(fin, -1), aujourdHui);
  const rappel = (jours: number, auPlusTot: number): string => plusTot(plusTard(plus(fin, -jours), plus(aujourdHui, auPlusTot)), avant);

  const jours: [CleDEtape, string][] = [
    ["dossier", plusTot(plus(aujourdHui, 1), avant)],
    ["decision", plusTot(plus(aujourdHui, 3), avant)],
    ...(p.visite ? ([["visite", plusTot(plus(aujourdHui, 3), avant)]] as [CleDEtape, string][]) : []),
    ["questions", rappel(12, 2)],
    ["pieces", rappel(6, 2)],
    ["offre", rappel(3, 2)],
    ["depot", avant],
  ];
  // Un délai court tasse les rappels : ils restent dans l'ordre, aucun ne passe avant le précédent.
  for (let i = 1; i < jours.length; i += 1) jours[i][1] = plusTard(jours[i][1], jours[i - 1][1]);
  return { ...Object.fromEntries(jours), resultat };
}

const liste = (lignes: readonly string[], max: number): string =>
  lignes.slice(0, max).map((l) => `• ${l}`).join("\n") + (lignes.length > max ? `\n• … et ${lignes.length - max} de plus, dans l'avis` : "");

export function etapesDeReponse(params: {
  dossier: Dossier;
  annonce: Pick<Annonce, "acheteur" | "jourLimite" | "heureLimite" | "url">;
  /** Le jour de Paris, « AAAA-MM-JJ ». */
  aujourdHui: string;
}): Etape[] {
  const { dossier, annonce, aujourdHui } = params;
  if (!estUnJour(aujourdHui)) return [];

  // Le jour limite écrit dans l'avis l'emporte sur celui de la liste.
  const limite = estUnJour(dossier.echeance?.jour) ? dossier.echeance.jour : estUnJour(annonce.jourLimite) ? annonce.jourLimite : null;
  const heure = dossier.echeance?.heure ?? annonce.heureLimite;
  const acheteur = dossier.acheteur.nom || annonce.acheteur;
  const ouTrouver = dossier.liens.documents || dossier.liens.profil || annonce.url;
  const ouDeposer = dossier.liens.depot || dossier.liens.documents || dossier.liens.profil || annonce.url;

  const jours = echeancesDuPlan({ aujourdHui, limite, visite: Boolean(dossier.visite) });
  const le = (cle: CleDEtape): string => jours[cle] ?? aujourdHui;

  const resultat: Etape = {
    cle: "resultat",
    titre: titre(ACTIONS.resultat, acheteur),
    echeance: le("resultat"),
    detail: "Si l'offre n'est pas retenue, demander par écrit à l'acheteur les motifs du rejet et le nom de l'entreprise retenue : c'est ce qui sert pour la prochaine réponse.",
    priorite: "Low",
  };
  // Un marché déjà clos : il ne reste qu'à en attendre l'issue.
  if (limite && limite < aujourdHui) return [resultat];

  const criteres = dossier.criteres.length > 0 ? dossier.criteres : (dossier.lots.find((l) => l.criteres.length > 0)?.criteres ?? []);
  const candidature = dossier.pieces.filter((p) => p.quand === "candidature").map((p) => p.libelle);
  const siRetenu = dossier.pieces.filter((p) => p.quand === "attribution").map((p) => p.libelle);
  const depotEnLigne = dossier.conditions.find((c) => /voie électronique/i.test(c));

  const etapes: Etape[] = [
    {
      cle: "dossier",
      titre: titre(ACTIONS.dossier, acheteur),
      echeance: le("dossier"),
      detail: `Télécharger le dossier de consultation : règlement, cahiers des charges, bordereau de prix.\n\nOù : ${ouTrouver}`,
      priorite: "Medium",
    },
    {
      cle: "decision",
      titre: titre(ACTIONS.decision, acheteur),
      echeance: le("decision"),
      detail: [
        "Lire le règlement de la consultation avant de s'engager.",
        [
          dossier.montant ? `Montant : ${dossier.montant}` : "",
          dossier.duree ? `Durée : ${dossier.duree}` : "",
          dossier.lots.length > 0 ? `Lots : ${dossier.lots.length}` : "",
          ...dossier.conditions.slice(0, 6),
        ]
          .filter(Boolean)
          .map((l) => `• ${l}`)
          .join("\n"),
      ]
        .filter(Boolean)
        .join("\n\n"),
      priorite: "High",
    },
  ];

  if (dossier.visite) {
    etapes.push({
      cle: "visite",
      titre: titre(ACTIONS.visite, acheteur),
      echeance: le("visite"),
      detail: `${dossier.visite}\n\nLa date et la façon de s'inscrire sont dans le règlement de la consultation : cette échéance-ci n'est qu'un rappel.`,
      priorite: "High",
    });
  }

  etapes.push(
    {
      cle: "questions",
      titre: titre(ACTIONS.questions, acheteur),
      echeance: le("questions"),
      detail: `Les questions se posent par écrit, le plus souvent sur la plateforme de l'acheteur.\n\nLe règlement de la consultation fixe la date limite pour les poser : cette échéance-ci n'est qu'un rappel.\n\nOù : ${ouTrouver}`,
      priorite: "Medium",
    },
    {
      cle: "pieces",
      titre: titre(ACTIONS.pieces, acheteur),
      echeance: le("pieces"),
      detail: [
        candidature.length > 0 ? `Ce que l'avis demande :\n${liste(candidature, 15)}` : "L'avis renvoie au règlement de la consultation : la liste des pièces y est.",
        siRetenu.length > 0 ? `Seulement si vous êtes retenu :\n${liste(siRetenu, 6)}` : "",
        "Le règlement de la consultation fait foi.",
      ]
        .filter(Boolean)
        .join("\n\n"),
      priorite: "Medium",
    },
    {
      cle: "offre",
      titre: titre(ACTIONS.offre, acheteur),
      echeance: le("offre"),
      detail:
        criteres.length > 0
          ? `Comment l'offre sera jugée${dossier.criteres.length === 0 && dossier.lots.length > 1 ? " (premier lot ; les autres sont dans le dossier)" : ""} :\n${liste(criteres.map((c) => `${c.nom}${c.poids ? ` — ${c.poids}` : ""}`), 10)}`
          : "L'avis n'écrit pas les critères de jugement : ils sont dans le règlement de la consultation.",
      priorite: "Medium",
    },
    {
      cle: "depot",
      titre: titre(ACTIONS.depot, acheteur),
      echeance: le("depot"),
      detail: [
        limite ? `Date limite : ${jourCourt(limite)}${heure ? ` à ${heure} (heure écrite dans l'avis)` : " — l'heure exacte est sur l'avis officiel"}.` : "L'avis n'écrit pas de date limite : la vérifier sur l'avis officiel.",
        depotEnLigne ?? "",
        `Où : ${ouDeposer}`,
        "Déposer la veille : le dernier jour, rien ne garantit que la plateforme réponde vite.",
      ]
        .filter(Boolean)
        .join("\n\n"),
      priorite: "High",
    },
    resultat,
  );

  return etapes;
}
