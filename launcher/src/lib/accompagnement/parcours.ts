/**
 * L'accompagnement : où en est la personne, et ce que fait chaque bouton. PUR.
 *
 * ── Trois sources, une seule réponse ──────────────────────────────────────
 *
 * Une étape est FAITE si l'on CONSTATE qu'elle l'est dans les données de
 * l'entreprise (un premier client existe : l'étape « vos clients » est faite,
 * quel que soit le chemin pris pour le créer), ou si la personne l'a déclarée
 * faite à la main — pour ce qui ne se constate pas. Elle est PASSÉE si la
 * personne l'a sautée. Sinon, elle reste À FAIRE.
 *
 * Ce module ne lit rien : ni la base, ni Frappe, ni l'écran. Les constats lui
 * sont donnés ; il rend l'état et l'étape à montrer. C'est ce qui permet de
 * rejouer chaque règle dans un test.
 */

export type EtatFenetre = "ouvert" | "pause" | "termine";

export type StatutEtape = "faite" | "passee" | "a-faire";

/** Ce qui est enregistré pour la personne (table `accompagnement`). */
export interface Avancee {
  etat: EtatFenetre;
  /** L'étape à l'écran ; `null` : la première qui reste à faire. */
  etape: string | null;
  /** Déclarées faites à la main (« C'est fait »). */
  faites: string[];
  /** Sautées (« Passer cette étape »). */
  passees: string[];
}

export const AVANCEE_NEUVE: Avancee = { etat: "ouvert", etape: null, faites: [], passees: [] };

export type ActionAccompagnement =
  /** Aller à une étape — « Suivant », « Précédent », un clic au sommaire. */
  | { type: "aller"; etape: string }
  /** Replier la fenêtre en pastille. Rien n'est perdu. */
  | { type: "pause" }
  /** La déplier de nouveau, là où elle était. */
  | { type: "reprendre" }
  /** « C'est fait » : pour ce que le logiciel ne peut pas constater seul. */
  | { type: "fait"; etape: string }
  /** Revenir sur un « C'est fait » ou un « Passer ». */
  | { type: "defaire"; etape: string }
  | { type: "passer"; etape: string }
  /** « Je n'en ai plus besoin » — ou la dernière étape franchie. */
  | { type: "terminer" }
  /** Tout reprendre du début : les étapes cochées ou passées à la main sont oubliées. */
  | { type: "recommencer" };

/** Le statut d'une étape, d'après ses trois sources. */
export function statutDe(
  id: string,
  avancee: Pick<Avancee, "faites" | "passees">,
  constatees: ReadonlySet<string>,
): StatutEtape {
  if (constatees.has(id) || avancee.faites.includes(id)) return "faite";
  if (avancee.passees.includes(id)) return "passee";
  return "a-faire";
}

/**
 * L'étape à montrer.
 *
 * Celle où la personne s'était arrêtée, si elle existe encore dans son forfait ;
 * sinon la première qui reste à faire ; sinon la dernière du parcours.
 *
 * ⚠️  On ne saute PAS d'office une étape constatée faite sur laquelle la
 *     personne s'était arrêtée : elle vient peut-être de créer son premier
 *     client, et l'écran doit le lui dire (« Fait : 1 client ») avant qu'elle
 *     clique « Suivant ».
 */
export function etapeAMontrer(
  ids: readonly string[],
  avancee: Pick<Avancee, "etape" | "faites" | "passees">,
  constatees: ReadonlySet<string>,
): string | null {
  if (ids.length === 0) return null;
  if (avancee.etape && ids.includes(avancee.etape)) return avancee.etape;
  return ids.find((id) => statutDe(id, avancee, constatees) === "a-faire") ?? ids[ids.length - 1];
}

/** La suivante qui reste à faire, après `depuis` ; à défaut, la suivante tout court. */
export function etapeSuivante(
  ids: readonly string[],
  depuis: string,
  avancee: Pick<Avancee, "faites" | "passees">,
  constatees: ReadonlySet<string>,
): string | null {
  const i = ids.indexOf(depuis);
  const apres = ids.slice(i + 1);
  return apres.find((id) => statutDe(id, avancee, constatees) === "a-faire") ?? apres[0] ?? null;
}

export function progression(
  ids: readonly string[],
  avancee: Pick<Avancee, "faites" | "passees">,
  constatees: ReadonlySet<string>,
): { faites: number; passees: number; total: number } {
  let faites = 0;
  let passees = 0;
  for (const id of ids) {
    const s = statutDe(id, avancee, constatees);
    if (s === "faite") faites++;
    else if (s === "passee") passees++;
  }
  return { faites, passees, total: ids.length };
}

/** Lit une action venue du navigateur. `null` : rien de reconnaissable. */
export function actionDe(v: unknown): ActionAccompagnement | null {
  if (!v || typeof v !== "object") return null;
  const { type, etape } = v as { type?: unknown; etape?: unknown };
  switch (type) {
    case "pause":
    case "reprendre":
    case "terminer":
    case "recommencer":
      return { type };
    case "aller":
    case "fait":
    case "defaire":
    case "passer":
      return typeof etape === "string" && etape.length > 0 && etape.length <= 40 ? { type, etape } : null;
    default:
      return null;
  }
}

/**
 * Applique une action. Rend la NOUVELLE avancée, ou `null` si l'action désigne
 * une étape que le parcours de cette personne ne connaît pas — le nom vient du
 * navigateur, il n'est pas cru sur parole.
 */
export function appliquer(
  avancee: Avancee,
  action: ActionAccompagnement,
  ids: readonly string[],
  /** Les étapes qui se lisent seulement : quittées, elles comptent comme faites. */
  lectures: ReadonlySet<string> = new Set(),
): Avancee | null {
  const sans = (liste: string[], id: string) => liste.filter((x) => x !== id);
  const avec = (liste: string[], id: string) => (liste.includes(id) ? liste : [...liste, id]);

  if ("etape" in action && !ids.includes(action.etape)) return null;

  switch (action.type) {
    case "aller": {
      const quittee = avancee.etape;
      const lue = quittee && quittee !== action.etape && lectures.has(quittee);
      return { ...avancee, etat: "ouvert", etape: action.etape, ...(lue ? { faites: avec(avancee.faites, quittee) } : {}) };
    }
    case "pause":
      return { ...avancee, etat: "pause" };
    case "reprendre":
      return { ...avancee, etat: "ouvert" };
    case "terminer":
      return { ...avancee, etat: "termine" };
    case "recommencer":
      return { ...AVANCEE_NEUVE };
    case "fait":
      return { ...avancee, faites: avec(avancee.faites, action.etape), passees: sans(avancee.passees, action.etape) };
    case "passer":
      return { ...avancee, passees: avec(avancee.passees, action.etape), faites: sans(avancee.faites, action.etape) };
    case "defaire":
      return { ...avancee, faites: sans(avancee.faites, action.etape), passees: sans(avancee.passees, action.etape) };
  }
}
