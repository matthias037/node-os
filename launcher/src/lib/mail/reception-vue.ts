import { quand } from "@/lib/connecteurs/affichage";
import type { TonDeBranchement } from "@/lib/connecteurs/vue-densemble";
import type { EtatDeMaReception } from "@/lib/mail/reception-etat";

/**
 * Ce que la carte « Recevoir vos messages ici » montre, calculé à partir de ce
 * que le serveur a lu — jamais à partir de ce que la personne vient de cliquer.
 *
 * ── Une pastille n'est verte que sur une preuve ─────────────────────────────
 *
 * Même règle que les connecteurs : « En service » ne s'affiche que si une
 * relève a abouti. Une relève demandée qui n'a pas encore tourné, ou qui
 * échoue depuis un quart d'heure, ne porte pas la couleur du constat.
 *
 * ⚠️  Pur : ni réseau, ni base, ni horloge. C'est ce qui permet de l'éprouver
 *     état par état.
 */

export type MomentDeReception =
  /** Rien à montrer : la fonction n'est pas ouverte à l'espace, et rien n'est en place. */
  | "fermee"
  /** Ouverte, jamais demandée. */
  | "a_demander"
  /** Demandée ; la première relève n'a pas encore rendu son bilan. */
  | "premiere"
  /** Une relève a abouti, et la dernière aussi. */
  | "en_service"
  /** Les dernières relèves n'aboutissent pas. La boîte reste en service : rien n'est demandé à la personne. */
  | "en_difficulte"
  /** Arrêtée d'office : c'est à son titulaire d'agir. */
  | "arretee"
  /** En place, mais la fonction a été refermée pour l'espace : plus rien ne tourne. */
  | "suspendue";

/** À partir de combien de relèves manquées de suite on cesse de dire « en service ». Trois = un quart d'heure. */
export const ECHECS_AVANT_DE_LE_DIRE = 3;

export function momentDeReception(e: EtatDeMaReception): MomentDeReception {
  const r = e.releve;
  if (!r) return e.ouverte ? "a_demander" : "fermee";
  if (r.arretMotif) return "arretee";
  if (!e.ouverte) return "suspendue";
  if (!r.dernierePasseLe) return "premiere";
  if (r.echecsDeSuite >= ECHECS_AVANT_DE_LE_DIRE || !r.dernierSuccesLe) return "en_difficulte";
  return "en_service";
}

export const PASTILLES_DE_RECEPTION: Record<Exclude<MomentDeReception, "fermee">, { ton: TonDeBranchement; libelle: string }> = {
  a_demander: { ton: "neutre", libelle: "Pas en service" },
  premiere: { ton: "info", libelle: "Première relève" },
  en_service: { ton: "ok", libelle: "En service" },
  en_difficulte: { ton: "attention", libelle: "À vérifier" },
  arretee: { ton: "attention", libelle: "Arrêtée" },
  suspendue: { ton: "neutre", libelle: "Suspendue" },
};

const s = (n: number) => (n > 1 ? "s" : "");

/**
 * La preuve : ce que la dernière relève a fait, et quand. `null` tant qu'aucune
 * n'a tourné.
 *
 * ⚠️  Le détail est une phrase écrite par NOUS (`phraseDuBilan`, ou une phrase
 *     de `config/reception-microsoft.ts`) : jamais un texte de Microsoft, ni
 *     rien qui vienne d'un message.
 */
export function preuveDeReception(e: EtatDeMaReception): string | null {
  const r = e.releve;
  const date = quand(r?.dernierePasseLe);
  if (!r || !date) return null;
  // Un tiret, pas deux-points : le détail en porte parfois lui-même (« Microsoft n'a pas répondu… : un nouvel essai… »).
  return `Dernière relève ${date}${r.dernierDetail ? ` — ${r.dernierDetail}` : "."}`;
}

/** « 128 messages copiés depuis le 08/10/2026 à 09:12 » — `null` tant que rien n'a été copié. */
export function totalDeReception(e: EtatDeMaReception): string | null {
  const r = e.releve;
  const depuis = quand(r?.demandeLe);
  if (!r || r.copies <= 0 || !depuis) return null;
  return `${r.copies} message${s(r.copies)} copié${s(r.copies)} depuis ${depuis}.`;
}

/** Ce que la carte dit sous son titre, selon le moment. */
export const PHRASES_DE_RECEPTION: Record<Exclude<MomentDeReception, "fermee" | "arretee">, string> = {
  a_demander: "Pour l'instant, les réponses de vos clients arrivent dans Outlook, pas ici.",
  premiere: "La première relève est en cours : vos derniers messages arrivent.",
  en_service: "Vos messages reçus sont copiés ici toutes les cinq minutes.",
  en_difficulte: "Les dernières relèves n'ont pas abouti. Rien n'est perdu : elles reprennent où elles en étaient.",
  suspendue: "La réception est suspendue pour votre espace : plus rien n'est relevé. Les messages déjà copiés restent ici.",
};
