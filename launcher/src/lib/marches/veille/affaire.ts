import { prochaineEtape } from "@/lib/marches/affichage";
import { ACTIONS, cleDeLaRelance, echeancesDuPlan, type CleDEtape } from "@/lib/marches/etapes";
import type { Echeance, Suite } from "@/lib/marches/suites";

/**
 * Ce que la veille change à une AFFAIRE du CRM quand l'acheteur rectifie l'avis
 * qu'elle suit — et la note qu'elle y laisse.
 *
 * Demandé par le propriétaire le 12/10/2026 : « qu'une affaire suive les
 * rectificatifs ». Son choix : elle se met à jour SEULE — l'échéance et les
 * relances pas encore faites sont recalées, une note dit ce qui a changé.
 *
 * ── Ce qui bouge ────────────────────────────────────────────────────────────
 *
 *   • l'ÉCHÉANCE de l'affaire et sa prochaine étape — si ce sont encore celles
 *     que « Suivre » avait posées ;
 *   • les RELANCES datées d'après la date limite — questions, pièces, offre,
 *     dépôt, résultat — et pas encore faites :
 *       – une relance restée où le plan l'avait mise prend sa place dans le
 *         NOUVEAU plan (douze jours avant, six, trois, la veille) ;
 *       – une relance que quelqu'un a déplacée garde son écart : elle est
 *         décalée d'autant de jours que la date limite.
 *
 * ── Ce qui ne bouge pas ─────────────────────────────────────────────────────
 *
 * ⚠️  Une affaire gagnée ou perdue. Une relance faite ou annulée. Les premières
 *     étapes (dossier, décision, visite), datées du jour du suivi et non de la
 *     date limite. Une échéance que quelqu'un a changée à la main.
 *
 * ⚠️  Jamais avant aujourd'hui, jamais après la veille de la nouvelle date :
 *     une date limite AVANCÉE (vu : du 2 décembre au 2 novembre) resserre les
 *     rappels au lieu de les envoyer dans le passé.
 *
 * ⚠️  Quand seul l'HORAIRE change (même jour), aucune relance ne change de
 *     date : seul le détail du dépôt dit la nouvelle heure.
 *
 * ⚠️  REJOUABLE. Une passe peut s'arrêter en route (Frappe refuse à la
 *     troisième relance) et reprendre deux heures plus tard : ce qui est déjà à
 *     sa place n'est pas réécrit, et ce qui a été déplacé à la main n'est pas
 *     décalé une seconde fois (`dejaEntame`).
 *
 * ⚠️  La note ne recopie RIEN du texte de l'acheteur : un numéro d'avis, des
 *     dates, un lien vers le BOAMP. Le texte d'un rectificatif porte des noms.
 *
 * ⚠️  PUR : éprouvé par les essais et, par la vraie API, contre un vrai Frappe.
 */

export interface AffaireDuCrm {
  name: string;
  status?: unknown;
  expected_closure_date?: unknown;
  next_step?: unknown;
}

export interface RelanceDuCrm {
  name: string;
  title?: unknown;
  status?: unknown;
  due_date?: unknown;
  description?: unknown;
}

export interface RelanceRecalee {
  name: string;
  cle: CleDEtape;
  /** Le jour où elle était, et celui où elle va (« AAAA-MM-JJ »). */
  de: string;
  a: string;
  /** Le détail de la relance, quand il doit dire la nouvelle date (le dépôt). */
  description?: string;
}

export interface Recalage {
  /** Les champs de l'affaire à écrire ; vide : rien à y changer. */
  affaire: Record<string, unknown>;
  relances: RelanceRecalee[];
}

/** Les étapes datées d'après la date limite : elles seules bougent avec elle. */
const ANCREES: readonly CleDEtape[] = ["questions", "pieces", "offre", "depot", "resultat"];
const CLOSES = new Set(["Won", "Lost"]);
const FAITES = new Set(["Done", "Canceled"]);

const JOUR_MS = 86_400_000;
const midi = (jour: string): number => Date.parse(`${jour}T12:00:00Z`);
const plus = (jour: string, n: number): string => new Date(midi(jour) + n * JOUR_MS).toISOString().slice(0, 10);
const jourDe = (v: unknown): string => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) && !Number.isNaN(midi(v.slice(0, 10))) ? v.slice(0, 10) : "");
const jjmmaaaa = (jour: string): string => jour.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1");
const enClair = (e: Echeance): string => `${jjmmaaaa(e.jour)}${e.heure ? ` à ${e.heure}` : ""}`;

const ENTITES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const echapper = (t: string): string => t.replace(/[&<>"']/g, (c) => ENTITES[c]);

/** L'affaire est-elle close ? Une affaire gagnée ou perdue ne se recale pas. */
export const affaireClose = (affaire: AffaireDuCrm): boolean => CLOSES.has(String(affaire.status ?? ""));

const RECTIFIEE = /^<p>Date limite rectifiée :[^<]*<\/p>/;

/** Le détail de la relance de dépôt, la nouvelle date en tête — une seule fois, même après trois rectificatifs. */
function detailDuDepot(ancien: unknown, nouveau: Echeance, parution: string): string {
  const reste = typeof ancien === "string" ? ancien.replace(RECTIFIEE, "") : "";
  return `<p>Date limite rectifiée : ${echapper(enClair(nouveau))}${nouveau.heure ? " (heure écrite dans l'avis)" : " — l'heure exacte est sur l'avis officiel"}, d'après l'avis rectificatif du ${jjmmaaaa(parution)}.</p>${reste}`;
}

/**
 * Ce qu'il faut écrire dans le CRM pour que l'affaire suive la nouvelle date.
 *
 * `anciens` : les jours que la date limite d'avant a pu donner à l'affaire (la
 * même date se lit à Paris ou telle qu'écrite, selon le formulaire). `jourDuSuivi` :
 * le jour où l'équipe a suivi le marché — c'est de lui que le premier plan partait.
 */
export function recalage(p: { affaire: AffaireDuCrm; relances: readonly RelanceDuCrm[]; anciens: readonly string[]; nouveau: Echeance; parution: string; jourDuSuivi: string; aujourdHui: string }): Recalage {
  if (affaireClose(p.affaire)) return { affaire: {}, relances: [] };
  const { nouveau, aujourdHui } = p;

  const echeance = jourDe(p.affaire.expected_closure_date);
  // Posée par « Suivre » et laissée telle quelle — ou jamais posée : elle suit. Changée à la main : on n'y touche pas.
  const intacte = echeance === "" || p.anciens.includes(echeance);
  const ancien = intacte && echeance ? echeance : (p.anciens[0] ?? null);

  const affaire: Record<string, unknown> = {};
  if (intacte && echeance !== nouveau.jour) affaire.expected_closure_date = nouveau.jour;
  const etape = prochaineEtape({ jourLimite: nouveau.jour });
  if (typeof p.affaire.next_step === "string" && p.affaire.next_step.startsWith("Répondre à l'appel d'offres") && p.affaire.next_step !== etape) affaire.next_step = etape;

  const visite = p.relances.some((r) => cleDeLaRelance(r.title) === "visite");
  const avant = ancien ? echeancesDuPlan({ aujourdHui: p.jourDuSuivi, limite: ancien, visite }) : {};
  const apres = echeancesDuPlan({ aujourdHui, limite: nouveau.jour, visite: false });
  const decalage = ancien ? Math.round((midi(nouveau.jour) - midi(ancien)) / JOUR_MS) : 0;
  // Le JOUR ne change pas (l'heure seule a bougé) : aucune relance ne change de date. Le nouveau plan part d'AUJOURD'HUI,
  // il repousserait une relance en retard — or elle doit le rester : rien n'a été accordé de plus.
  const memeJour = ancien !== null && ancien === nouveau.jour;
  // La veille de la nouvelle date — absente quand celle-ci est déjà passée : il n'y a alors plus rien à préparer.
  const veille = apres.depot ?? null;

  const ancrees = p.relances.flatMap((r) => {
    const cle = cleDeLaRelance(r.title);
    const de = jourDe(r.due_date);
    return !cle || !ANCREES.includes(cle) || !de || FAITES.has(String(r.status ?? "")) ? [] : [{ r, cle, de }];
  });
  // Quelqu'un est déjà passé par là : l'échéance de l'affaire est DÉJÀ la nouvelle, ou une relance est déjà à sa place du
  // nouveau plan. Une passe arrêtée en route (Frappe a refusé à mi-chemin) — ou l'équipe, qui a reporté elle-même.
  // Ce qui a été déplacé à la main n'est alors plus décalé : on ne sait pas si c'est déjà fait, et décaler deux fois
  // (vu en essai : les pièces renvoyées à la veille du dépôt) est pire que ne pas décaler.
  const dejaEntame = (echeance === nouveau.jour && ancien !== nouveau.jour) || ancrees.some(({ cle, de }) => apres[cle] === de && avant[cle] !== de);

  const relances: RelanceRecalee[] = [];
  for (const { r, cle, de } of ancrees) {
    let a: string | undefined;
    if (memeJour) {
      // Le jour ne change pas : rien à déplacer. (Une relance DÉJÀ à sa place du nouveau plan ne l'est pas non plus :
      // elle n'est pas « restée où le plan l'avait mise », et `dejaEntame` interdit de la décaler.)
      a = undefined;
    } else if (avant[cle] === de) {
      // Restée où le plan l'avait mise : sa place dans le nouveau plan.
      a = apres[cle];
    } else if (decalage !== 0 && !dejaEntame) {
      // Déplacée à la main : elle garde son écart à la date limite.
      const decalee = plus(de, decalage);
      a = cle === "resultat" ? decalee : veille ? (decalee < aujourdHui ? aujourdHui : decalee > veille ? veille : decalee) : undefined;
    }
    const description = cle === "depot" ? detailDuDepot(r.description, nouveau, p.parution) : undefined;
    if (a && a !== de) relances.push({ name: r.name, cle, de, a, ...(description ? { description } : {}) });
    // Le dépôt dit la date limite dans son détail : il est corrigé même si la relance ne change pas de jour (l'heure seule a changé).
    else if (description && description !== r.description) relances.push({ name: r.name, cle, de, a: de, description });
  }
  return { affaire, relances };
}

/* ──────────────────────────────── La note ──────────────────────────────── */

export interface NoteDeSuite {
  titre: string;
  contenu: string;
}

/**
 * La note laissée sur l'affaire pour une suite de son avis.
 *
 * ⚠️  Son TITRE porte le numéro de la suite : c'est à lui que la veille
 *     reconnaît qu'elle l'a déjà posée (`passe.ts`). Deux passes sur le même
 *     rectificatif ne font pas deux notes.
 */
export function noteDeLaSuite(p: { suite: Suite; avant?: string | null; apres?: Echeance | null; recalage?: Recalage | null; /** Un avis de la consultation paru APRÈS la date limite. */ rouverte?: boolean }): NoteDeSuite {
  const { suite } = p;
  const paru = `le ${jjmmaaaa(suite.parution)} (avis n° ${suite.id})`;
  const lien = /^https:\/\/www\.boamp\.fr\//.test(suite.url) ? `<p><a href="${echapper(suite.url)}" target="_blank" rel="noopener noreferrer">Voir cet avis au BOAMP</a></p>` : "";
  const corps = (lignes: readonly string[]): string => lignes.filter(Boolean).map((l) => `<p>${echapper(l)}</p>`).join("") + lien;

  if (suite.genre === "annulation") {
    return { titre: `Avis annulé (n° ${suite.id})`, contenu: corps([`L'acheteur a publié un avis d'annulation ${paru}.`, "Les relances de l'affaire sont laissées telles quelles : à vous de les clore."]) };
  }
  if (suite.genre === "resultat") {
    return { titre: `Résultat publié (n° ${suite.id})`, contenu: corps([`L'acheteur a publié le résultat de ce marché ${paru}.`]) };
  }
  if (p.rouverte) {
    // Rouverte, ou relancée autrement (un lot infructueux) : on dit la date, on ne décide pas à la place de l'équipe.
    return {
      titre: `Nouvel avis de la consultation (n° ${suite.id})`,
      contenu: corps([
        `L'acheteur a publié un nouvel avis pour cette consultation ${paru}, après la date limite : elle a pu être rouverte ou relancée.`,
        suite.echeance ? `Date limite de ce nouvel avis : ${enClair(suite.echeance)}.` : "",
        "Rien n'a été déplacé dans l'affaire : à vous de voir si vous y répondez.",
      ]),
    };
  }
  if (!p.apres) {
    return {
      titre: `Avis rectifié (n° ${suite.id}) — à lire`,
      contenu: corps([
        `L'acheteur a publié un avis rectificatif ${paru}.`,
        // Une date lue et inchangée se dit ; une date illisible aussi — ce n'est pas la même nouvelle.
        suite.echeance ? "La date limite de réponse ne change pas. Ouvrez l'avis pour voir ce qui change." : "Aucune nouvelle date limite n'y a été lue avec certitude : rien n'a été déplacé dans l'affaire. Ouvrez l'avis pour voir ce qui change.",
      ]),
    };
  }
  const deplacees = (p.recalage?.relances ?? []).filter((r) => r.a !== r.de);
  return {
    titre: `Avis rectifié (n° ${suite.id}) — date limite : ${enClair(p.apres)}`,
    contenu: corps([
      `L'acheteur a publié un avis rectificatif ${paru}.`,
      `Date limite de réponse : ${p.avant ? `${jjmmaaaa(p.avant)} → ` : ""}${enClair(p.apres)}${p.apres.heure ? "" : " — l'heure exacte est sur l'avis officiel"}.`,
      p.recalage && "expected_closure_date" in p.recalage.affaire ? "L'échéance de l'affaire a suivi." : "",
      deplacees.length > 0 ? `Relances recalées : ${deplacees.map((r) => `${ACTIONS[r.cle]} (${jjmmaaaa(r.de)} → ${jjmmaaaa(r.a)})`).join(" ; ")}.` : "",
    ]),
  };
}
