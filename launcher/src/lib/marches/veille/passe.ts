import { jourDeParis } from "@/lib/marches/annonce";
import { bilanDesSuites, type Echeance, type Suite } from "@/lib/marches/suites";
import type { MotifDeSuite, SuiviVeille } from "@/lib/marches/suivis";
import { affaireClose, noteDeLaSuite, recalage, type AffaireDuCrm, type NoteDeSuite, type RelanceDuCrm } from "@/lib/marches/veille/affaire";

/**
 * Une passe de la veille sur les marchés qu'une entreprise suit : ce qui leur
 * fait suite au BOAMP depuis la dernière fois, et ce qu'il faut en faire dans
 * son CRM.
 *
 * ── Ce qu'une suite déclenche ───────────────────────────────────────────────
 *
 *   • un rectificatif qui CHANGE la date limite : l'affaire et ses relances
 *     sont recalées (`affaire.ts`), une note le dit ;
 *   • une annulation, un résultat, un rectificatif qui ne change pas la date :
 *     une note, rien d'autre ;
 *   • un nouvel avis de la consultation paru APRÈS la date limite (rouverte ?
 *     relancée ?) : une note qui donne sa date, et RIEN n'est déplacé — c'est à
 *     l'équipe de dire si elle y répond (`bilanDesSuites`).
 *
 * ── D'où l'on part ──────────────────────────────────────────────────────────
 *
 * De la date limite GARDÉE (`marches_suivis.limite`) : elle porte déjà les
 * rectificatifs des passes précédentes. Seules les suites NOUVELLES sont donc
 * rejouées sur elle.
 *
 * ⚠️  Une affaire GAGNÉE ou PERDUE ne bouge plus et ne reçoit plus d'alerte —
 *     sauf le RÉSULTAT du marché : c'est la seule nouvelle qui compte encore
 *     (qui l'a emporté), et sa note s'y pose.
 *
 * ── Une fois, et une seule ──────────────────────────────────────────────────
 *
 * ⚠️  Les numéros des suites traitées sont retenus (`marches_suivis.suites`) :
 *     la passe suivante ne les revoit pas. Ils ne sont retenus qu'APRÈS les
 *     écritures : si Frappe refuse, la suite reste « à faire » et la passe
 *     d'après recommence — sans doublon, les dates se posant en valeur et la
 *     note se reconnaissant à son titre.
 *
 * ⚠️  Une suite déjà parue quand l'équipe a suivi le marché n'est pas une
 *     nouvelle : elle était dans le dossier au moment de cliquer « Suivre ».
 *     Le geste « Suivre » retient donc lui-même celles qu'il a sous les yeux
 *     (`suitesDejaLa`). Quand il n'a pas pu les lire, on se rabat sur le JOUR :
 *     une suite parue avant le jour du suivi est retenue sans un mot — sauf si
 *     elle donne une date limite que l'affaire n'a pas. Le BOAMP ne date ses
 *     avis qu'au jour : une suite parue le jour même est tenue pour nouvelle
 *     (mieux vaut une note de trop qu'une annulation passée sous silence).
 *
 * ⚠️  Une entreprise ne retarde pas les autres, un marché ne retarde pas les
 *     suivants : chaque échec est compté (`erreurs`), et le reste continue.
 *
 * ⚠️  Ce module ne connaît ni la base, ni Frappe, ni le réseau : tout lui est
 *     donné (`Atelier`). `service.ts` le branche ; les essais lui donnent du papier.
 */

/** Ce dont une passe a besoin, pour UNE entreprise. */
export interface Atelier {
  suivis(): Promise<SuiviVeille[]>;
  /** Les suites de ces avis, rattachées à chacun. Lève si le BOAMP ne répond pas : rien n'est alors conclu. */
  suites(ids: readonly string[]): Promise<Map<string, Suite[]>>;
  /** L'affaire, ou `null` si elle n'existe plus dans le CRM. */
  affaire(nom: string): Promise<AffaireDuCrm | null>;
  relances(affaire: string): Promise<RelanceDuCrm[]>;
  ecrireAffaire(nom: string, champs: Record<string, unknown>): Promise<void>;
  ecrireRelance(nom: string, champs: Record<string, unknown>): Promise<void>;
  noteExiste(affaire: string, titre: string): Promise<boolean>;
  creerNote(affaire: string, note: NoteDeSuite): Promise<void>;
  retenir(annonce: string, n: { suites: readonly string[]; limite?: string | null; motif?: MotifDeSuite | null }): Promise<void>;
}

export interface BilanDeVeille {
  /** Les marchés suivis regardés. */
  suivis: number;
  /** Ceux à qui une suite nouvelle est arrivée. */
  bouges: number;
  /** Ceux dont l'affaire ou les relances ont été recalées sur une nouvelle date limite. */
  recales: number;
  /** Ceux qu'on n'a pas pu traiter : ils le seront à la passe suivante. */
  erreurs: number;
}

const MOTIF: Record<Suite["genre"], MotifDeSuite> = { rectificatif: "rectifie", annulation: "annule", resultat: "resultat" };
/** Ce qui compte le plus, quand plusieurs suites arrivent ensemble : c'est ce que la pastille dira. */
const POIDS: Record<MotifDeSuite, number> = { annule: 4, resultat: 3, relance: 2, rectifie: 1 };

/** Les jours qu'une date limite gardée a pu donner à l'affaire : telle qu'écrite (avis nationaux), ou à Paris (avis européens). */
const joursDe = (limite: string | null): string[] => (limite && !Number.isNaN(Date.parse(limite)) ? [...new Set([new Date(limite).toISOString().slice(0, 10), jourDeParis(new Date(limite))])] : []);

/**
 * Le jour jusqu'auquel la consultation est tenue pour ouverte : la plus tardive des deux lectures de la date gardée.
 * Un avis republié ce jour-là la prolonge encore ; le lendemain, c'est une réouverture.
 */
const jourEnVigueur = (limite: string | null): string | null => joursDe(limite).sort().at(-1) ?? null;

/** La date limite a-t-elle vraiment changé ? À l'heure près quand le rectificatif en donne une ; au jour près sinon. */
export function aChange(nouveau: Echeance, instant: string | null, limite: string | null): boolean {
  if (!limite || Number.isNaN(Date.parse(limite))) return true;
  if (nouveau.heure && instant) return new Date(instant).toISOString() !== new Date(limite).toISOString();
  return !joursDe(limite).includes(nouveau.jour);
}

/**
 * Les suites à retenir AU MOMENT où l'équipe suit un marché : tout ce qui est
 * déjà paru, qu'elle avait donc sous les yeux.
 *
 * ⚠️  Rien, si la date limite qu'elle a suivie n'est pas celle que les
 *     rectificatifs laissent (un écran lu avant le rectificatif, ou sans ses
 *     corrections) : la veille doit alors passer, pour recaler l'affaire.
 */
export function suitesDejaLa(suites: readonly Suite[], limite: string | null): string[] {
  const bilan = bilanDesSuites(suites, jourEnVigueur(limite));
  if (bilan.echeance && aChange(bilan.echeance, bilan.instant, limite)) return [];
  return suites.map((s) => s.id);
}

async function poserLaNote(a: Atelier, affaire: string, note: NoteDeSuite): Promise<void> {
  if (!(await a.noteExiste(affaire, note.titre))) await a.creerNote(affaire, note);
}

async function veillerSurUnMarche(a: Atelier, suivi: SuiviVeille, toutes: readonly Suite[], maintenant: Date): Promise<"rien" | "bouge" | "recale"> {
  const connues = new Set(suivi.suites);
  const nouvelles = toutes.filter((s) => !connues.has(s.id));
  if (nouvelles.length === 0) return "rien";

  const numeros = [...connues, ...nouvelles.map((s) => s.id)];
  const affaire = await a.affaire(suivi.affaire);
  // L'affaire a été supprimée du CRM : il n'y a plus rien à tenir à jour. On retient, pour ne pas y revenir à chaque passe.
  if (!affaire) {
    await a.retenir(suivi.annonce, { suites: numeros });
    return "rien";
  }

  const bilan = bilanDesSuites(nouvelles, jourEnVigueur(suivi.limite));
  const rouvertes = new Set(bilan.relances.map((s) => s.id));
  const jourDuSuivi = jourDeParis(new Date(suivi.le));
  // Ce qui est paru depuis que l'équipe suit le marché : cela seul mérite un mot.
  const depuis = nouvelles.filter((s) => s.parution >= jourDuSuivi);
  let motif: MotifDeSuite | null = null;
  const dire = (m: MotifDeSuite): void => {
    if (motif === null || POIDS[m] > POIDS[motif]) motif = m;
  };

  const clos = affaireClose(affaire);
  // La date limite en vigueur n'est plus celle qu'on gardait…
  let dateChangee = false;
  // … et l'affaire a été recalée dessus.
  let recalee = false;
  const source = bilan.source;
  if (bilan.echeance && source && aChange(bilan.echeance, bilan.instant, suivi.limite)) {
    dateChangee = true;
    if (!clos) {
      const plan = recalage({ affaire, relances: await a.relances(suivi.affaire), anciens: joursDe(suivi.limite), nouveau: bilan.echeance, parution: source.parution, jourDuSuivi, aujourdHui: jourDeParis(maintenant) });
      if (Object.keys(plan.affaire).length > 0) await a.ecrireAffaire(affaire.name, plan.affaire);
      // L'une après l'autre : Frappe numérote ses versions, et des écritures de front se marchent dessus.
      for (const r of plan.relances) await a.ecrireRelance(r.name, { ...(r.a !== r.de ? { due_date: r.a } : {}), ...(r.description ? { description: r.description } : {}) });
      const avant = typeof affaire.expected_closure_date === "string" ? affaire.expected_closure_date.slice(0, 10) : (joursDe(suivi.limite)[0] ?? null);
      await poserLaNote(a, affaire.name, noteDeLaSuite({ suite: source, avant: avant === bilan.echeance.jour ? null : avant, apres: bilan.echeance, recalage: plan }));
      recalee = Object.keys(plan.affaire).length > 0 || plan.relances.length > 0;
      dire("rectifie");
    }
  }

  for (const s of depuis) {
    // Affaire gagnée ou perdue : seul le résultat du marché se dit encore.
    if (clos && s.genre !== "resultat") continue;
    const rouverte = rouvertes.has(s.id);
    // La date a changé : le rectificatif qui l'a dite a déjà sa note, et un autre, daté lui aussi mais plus ancien,
    // est dépassé — une note « la date ne change pas » y mentirait.
    if (dateChangee && s.genre === "rectificatif" && s.echeance && !rouverte) continue;
    dire(rouverte ? "relance" : MOTIF[s.genre]);
    await poserLaNote(a, affaire.name, noteDeLaSuite({ suite: s, apres: null, rouverte }));
  }

  await a.retenir(suivi.annonce, { suites: numeros, ...(dateChangee ? { limite: bilan.instant } : {}), motif });
  return recalee ? "recale" : motif ? "bouge" : "rien";
}

/** La passe d'une entreprise. Lève si le BOAMP ne répond pas : mieux vaut ne rien conclure que conclure à moitié. */
export async function veillerSurLEspace(a: Atelier, maintenant: Date): Promise<BilanDeVeille> {
  const suivis = await a.suivis();
  const bilan: BilanDeVeille = { suivis: suivis.length, bouges: 0, recales: 0, erreurs: 0 };
  if (suivis.length === 0) return bilan;

  // Les numéros déjà connus servent aussi de points de départ : le rectificatif d'un rectificatif désigne le précédent, pas l'avis d'origine.
  const parAvis = await a.suites([...new Set(suivis.flatMap((s) => [s.annonce, ...s.suites]))]);
  for (const suivi of suivis) {
    const toutes = [...new Map([suivi.annonce, ...suivi.suites].flatMap((id) => parAvis.get(id) ?? []).map((s) => [s.id, s])).values()].filter((s) => s.id !== suivi.annonce);
    try {
      const issue = await veillerSurUnMarche(a, suivi, toutes.sort((x, y) => (x.parution === y.parution ? x.id.localeCompare(y.id, "fr", { numeric: true }) : x.parution < y.parution ? -1 : 1)), maintenant);
      if (issue !== "rien") bilan.bouges += 1;
      if (issue === "recale") bilan.recales += 1;
    } catch (err) {
      bilan.erreurs += 1;
      console.error(`[marches-veille] avis ${suivi.annonce} : passe interrompue`, err instanceof Error ? err.message : err);
    }
  }
  return bilan;
}
