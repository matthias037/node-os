import "server-only";

import { listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { consumeRateLimit } from "@/lib/rate-limit";
import { situer } from "@/lib/crm/geocodage";
import { entreprisesPresDe } from "@/lib/registre/registre";
import {
  cleDEntreprise,
  dansLEffectif,
  dejaDansLeCrm,
  entreprisesDeLaReponse,
  SECTIONS_NAF,
  sirensDesNotes,
  type EntrepriseDuRegistre,
} from "@/lib/registre/autour";
import { ecranRetire } from "@/lib/atelier/comme-l-ecran";
import { CHERCHEUR_DE_CONTACTS, ENTREPRISES_AUTOUR } from "@/lib/atelier/provenance";
import { distanceKm, lieuEnAdresse } from "@/lib/atelier/outils/carte";
import {
  enregistrerOutil,
  outilsPour,
  peutLire,
  refusDeLecture,
  OutilRefuseError,
  type ContexteOutil,
  type Outil,
  type ResultatOutil,
} from "@/lib/atelier/registre";

/**
 * Les entreprises du registre officiel autour d'un lieu — sans celles que le
 * CRM connaît déjà. De quoi trouver de NOUVEAUX prospects.
 *
 * ── Pourquoi ───────────────────────────────────────────────────────────────
 *
 * Sa demande du 14/10/2026 : « tu peux chercher les mails de toutes les
 * entreprises autour de Bayeux qui ne sont pas encore rentrées dans le CRM ».
 * L'assistant n'avait que « pistes_autour_de » — les pistes DÉJÀ là — et le web,
 * qui se fermait. Le registre de l'État les connaît toutes, par position
 * (`lib/registre/autour.ts`).
 *
 * ── Ce qui sort de chez nous ────────────────────────────────────────────────
 *
 * Vers le service de l'IGN : le nom de la commune (comme la carte). Vers le
 * registre : sa position, un rayon, des codes d'activité. Rien de la personne.
 */

const RAYON_PAR_DEFAUT_KM = 5;
const RAYON_MAX_KM = 20;
/** Au-delà, la lecture prendrait trop longtemps : on le dit, et l'on resserre. */
const PAGES_MAX = 20;
const RENDUES_PAR_DEFAUT = 30;
const RENDUES_MAX = 100;
/** Le registre refuse au-delà de 7 demandes par seconde : une page toutes les 200 ms. */
const ESPACE_ENTRE_PAGES_MS = 200;

const REGISTRE_MUET =
  "Le registre des entreprises ne répond pas pour le moment. Ce n'est PAS « aucune entreprise » : personne n'a " +
  "cherché. Dis-le à la personne, et de réessayer dans quelques minutes ; ne cite aucune entreprise de mémoire.";

function listeDe(v: unknown): string[] {
  const brut = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,;]/) : [];
  return brut.map((x) => String(x ?? "").trim()).filter(Boolean);
}

/** Ce que le CRM connaît déjà : les noms de ses pistes et de son carnet, les SIREN de leurs notes. */
async function ceQueLeCrmConnait(ctx: ContexteOutil): Promise<{ cles: Set<string>; sirens: Set<string>; relu: boolean }> {
  let relu = true;
  const lire = (doctype: string, champs: string[], filtres?: unknown[][]) =>
    listDocsOnTarget<Record<string, unknown>>(ctx.cible, doctype, { fields: champs, ...(filtres ? { filters: filtres } : {}), limit: 5000 });
  const [pistes, carnet, notes] = await Promise.all([
    lire("CRM Lead", ["organization", "lead_name"]).catch(() => {
      relu = false;
      return [] as Record<string, unknown>[];
    }),
    lire("CRM Organization", ["organization_name"]).catch(() => [] as Record<string, unknown>[]),
    lire("FCRM Note", ["content"], [["reference_doctype", "=", "CRM Lead"]]).catch(() => [] as Record<string, unknown>[]),
  ]);
  const cles = new Set<string>();
  for (const f of pistes) for (const n of [f.organization, f.lead_name]) if (typeof n === "string") cles.add(cleDEntreprise(n));
  for (const f of carnet) if (typeof f.organization_name === "string") cles.add(cleDEntreprise(f.organization_name));
  cles.delete("");
  return { cles, sirens: sirensDesNotes(notes.map((n) => String(n.content ?? ""))), relu };
}

/**
 * La personne veut-elle des entreprises qu'elle N'A PAS encore ? PUR.
 *
 * « nouvelles », « pas encore dans le CRM », « qui n'y sont pas », « des
 * prospects », « au registre » — ou un « oui » à la question qui le proposait
 * (`consigneDuTour` la porte).
 */
const NOUVELLES_ENTREPRISES =
  /nouve(?:au|aux|lle|lles)\b|pas\s+(?:encore\s+)?(?:dans|rentr|inscrit|enregistr|ajout|au\s+crm)|ne\s+(?:sont|figurent)\s+pas|n['’]y\s+(?:sont|figurent)\s+pas|hors\s+(?:du|de\s+mon|de\s+notre)\s+crm|que\s+(?:je\s+n['’]ai|nous\s+n['’]avons)\s+pas|(?<!mes\s|nos\s)prospects?\b|prospect(?:er|ion)|registre|insee|\bsiren\b|d['’]autres\s+entreprises/i;

export function veutDeNouvellesEntreprises(consigne: string): boolean {
  return NOUVELLES_ENTREPRISES.test(consigne);
}

/**
 * Le registre, demandé pour SES pistes : renvoyé vers la carte du CRM. PUR.
 *
 * ⚠️  Le banc du 14/10/2026, sur sa vraie demande — « cherche les entreprises à
 *     bayeux et 5 km alentours, trouve leurs mail, met les à jour sur le CRM… » :
 *     le petit modèle choisit l'outil dont le NOM répète la demande
 *     (« entreprises »), même quand sa description dit le contraire — deux
 *     passages sur deux. Il a créé deux pistes au lieu de compléter les siennes.
 *     Ici, le code tranche : des entreprises du rayon sont DÉJÀ des pistes, et la
 *     demande ne parle pas d'en trouver de nouvelles — ce sont les siennes.
 */
export function refusVersLesPistes(dejaDansLeCrm: number, consigne: string): string | null {
  if (dejaDansLeCrm === 0 || veutDeNouvellesEntreprises(consigne)) return null;
  return (
    `${dejaDansLeCrm} entreprise${dejaDansLeCrm > 1 ? "s" : ""} de ce rayon ${dejaDansLeCrm > 1 ? "sont" : "est"} déjà ` +
    `${dejaDansLeCrm > 1 ? "des pistes" : "une piste"} du CRM, et la demande ne parle ni de « nouvelles » entreprises ni ` +
    "de celles « pas encore dans le CRM » : elle parle de SES pistes. Appelle « pistes_autour_de », même lieu, même " +
    "rayon. Si elle veut AUSSI celles qui n'y sont pas encore, propose-le-lui une fois son travail fait."
  );
}

const AUTOUR: Outil = {
  nom: ENTREPRISES_AUTOUR,
  titre: "Chercher au registre des entreprises",
  lecture: true,
  exige: "crm",
  origines: ["atelier", "crm", "mail", "growth"],
  description:
    // ⚠️  Le banc d'essai du 14/10/2026, sur sa vraie demande — « cherche les
    //     entreprises à bayeux …, trouve leurs mail, met les à jour sur le CRM » :
    //     l'exemple « les entreprises du bâtiment autour de Bayeux » l'a envoyé au
    //     registre, et il a créé une piste au lieu de compléter les siennes. Sans
    //     « nouveaux », « pas encore dans le CRM », ce sont SES pistes.
    "Les ENTREPRISES du registre officiel (Insee) autour d'un lieu, SANS celles déjà dans le CRM. SEULEMENT quand la " +
    "personne veut des entreprises qu'elle N'A PAS encore : « de nouveaux prospects », « les entreprises qui ne sont pas " +
    "encore dans le CRM », « des ateliers de 3 à 30 salariés à 10 km de Caen que je n'ai pas ». Rend leur nom, SIREN, " +
    "activité, effectif, adresse et distance — ni e-mail ni téléphone : le registre n'en a pas. « Les entreprises à " +
    "Bayeux », « mes pistes de Bayeux », « mets-les à jour dans le CRM » parlent de SES pistes, déjà dans le CRM : c'est " +
    "« pistes_autour_de ».",
  parametres: {
    type: "object",
    properties: {
      lieu: { type: "string", description: "Une commune, avec son code postal si on le connaît. Ex. « 14400 Bayeux »." },
      rayon_km: {
        type: "number",
        description: `En kilomètres : ${RAYON_PAR_DEFAUT_KM} pour « à Bayeux » (la ville et ses communes collées), 10 à 20 pour « autour de ». ${RAYON_MAX_KM} au plus.`,
      },
      secteurs: {
        type: "array",
        items: { type: "string", enum: Object.keys(SECTIONS_NAF) },
        description: `Facultatif : les sections d'activité. ${Object.entries(SECTIONS_NAF)
          .map(([k, v]) => `${k} = ${v}`)
          .join(" ; ")}.`,
      },
      activites: {
        type: "array",
        items: { type: "string" },
        description:
          "Facultatif, plus précis : des codes d'activité (NAF), ex. « 25.62A » et « 25.62B » (décolletage, mécanique industrielle : l'usinage), « 43.22A » (plomberie), « 43.32A » (menuiserie).",
      },
      effectif_min: { type: "number", description: "Facultatif : le nombre de salariés au moins (« de 3 à 30 salariés » → 3)." },
      effectif_max: { type: "number", description: "Facultatif : le nombre de salariés au plus (« de 3 à 30 salariés » → 30)." },
      combien: { type: "number", description: `Combien d'entreprises rendre : ${RENDUES_PAR_DEFAUT} par défaut, ${RENDUES_MAX} au plus.` },
    },
    required: ["lieu"],
  },
  portee: () => "reversible",
  apercu: (p) =>
    `Chercher au registre : les entreprises à moins de ${Number(p.rayon_km) || RAYON_PAR_DEFAUT_KM} km de « ${String(p.lieu ?? "")} », hors du CRM`,

  async executer(p, ctx): Promise<ResultatOutil> {
    if (!peutLire("CRM Lead")) throw refusDeLecture("CRM Lead");
    if (ecranRetire("CRM Lead", ctx.ecransRetires)) {
      throw new OutilRefuseError("L'écran des pistes ne fait pas partie de ceux qui vous sont ouverts.");
    }
    const lieu = String(p.lieu ?? "").trim();
    if (lieu.length < 2) throw new OutilRefuseError("Donne un lieu : une commune, avec son code postal si tu le connais.");
    const rayon = Math.min(Math.max(Number(p.rayon_km) || RAYON_PAR_DEFAUT_KM, 0.5), RAYON_MAX_KM);
    const sections = listeDe(p.secteurs).map((s) => s.toUpperCase()).filter((s) => s in SECTIONS_NAF);
    const activites = listeDe(p.activites).map((a) => a.toUpperCase()).filter((a) => /^\d{2}\.\d{2}[A-Z]$/.test(a));
    const min = Math.max(Number(p.effectif_min) || 0, 0);
    const max = Number(p.effectif_max) > 0 ? Number(p.effectif_max) : Number.POSITIVE_INFINITY;
    const combien = Math.min(Math.max(Number(p.combien) || RENDUES_PAR_DEFAUT, 1), RENDUES_MAX);

    // ── Le centre : la commune nommée, par le même service que la carte ─────
    if (!(await consumeRateLimit("geocodage", ctx.tenantId)).allowed) {
      throw new OutilRefuseError("Le service de la carte est très sollicité : dis à la personne de réessayer dans quelques minutes.");
    }
    const centre = await situer(lieuEnAdresse(lieu)).catch(() => null);
    if (!centre) throw new OutilRefuseError(`« ${lieu} » n'a pas été trouvé sur la carte : précise la commune, avec son code postal.`);

    // ── Le registre, page par page ─────────────────────────────────────────
    //
    // TOUT le rayon (jusqu'à PAGES_MAX pages), puis le tri par distance : s'arrêter
    // au nombre demandé ne rendrait pas les plus proches. 412 entreprises du
    // bâtiment à 5 km de Bayeux : 17 pages, 6 secondes (mesuré le 14/10/2026).
    const crm = await ceQueLeCrmConnait(ctx);
    const lues: EntrepriseDuRegistre[] = [];
    let total = 0;
    let pages = 1;
    for (let page = 1; page <= Math.min(pages, PAGES_MAX); page++) {
      if (page > 1) await new Promise((r) => setTimeout(r, ESPACE_ENTRE_PAGES_MS));
      const r = await entreprisesPresDe(centre, rayon, { sections, activites }, page);
      if (!r) {
        if (page === 1) throw new OutilRefuseError(REGISTRE_MUET);
        break;
      }
      total = r.total;
      pages = r.pages;
      lues.push(...entreprisesDeLaReponse(r.resultats));
    }
    const versLesPistes = refusVersLesPistes(lues.filter((e) => dejaDansLeCrm(e, crm.cles, crm.sirens)).length, ctx.consigne);
    if (versLesPistes) throw new OutilRefuseError(versLesPistes);
    return resultatDesEntreprises({
      lieu,
      rayonKm: rayon,
      centre,
      sections,
      activites,
      min,
      max,
      combien,
      lues,
      total,
      crm,
      disponibles: outilsPour(ctx.origine, ctx.basesAutorisees).map((o) => o.nom),
    });
  },
};

export interface LectureDuRegistre {
  lieu: string;
  rayonKm: number;
  centre: { lat: number; lon: number };
  sections: readonly string[];
  activites: readonly string[];
  min: number;
  max: number;
  combien: number;
  /** Les entreprises lues, page après page — et combien le registre en compte dans le rayon. */
  lues: readonly EntrepriseDuRegistre[];
  total: number;
  crm: { cles: ReadonlySet<string>; sirens: ReadonlySet<string>; relu: boolean };
  /** Les outils de cet assistant : le conseil n'en nomme pas d'autres. */
  disponibles: readonly string[];
}

/** Ce que l'outil rend au modèle : hors du CRM, dans l'effectif, des plus proches aux plus lointaines. PUR. */
export function resultatDesEntreprises(l: LectureDuRegistre): ResultatOutil {
  let dansLeCrm = 0;
  let horsEffectif = 0;
  const retenues: (EntrepriseDuRegistre & { distance_km: number | null })[] = [];
  for (const e of l.lues) {
    if (dejaDansLeCrm(e, l.crm.cles, l.crm.sirens)) dansLeCrm += 1;
    else if (!dansLEffectif(e.tranche, l.min, l.max)) horsEffectif += 1;
    else {
      const distance = e.latitude !== null && e.longitude !== null ? distanceKm(l.centre, { lat: e.latitude, lon: e.longitude }) : null;
      retenues.push({ ...e, distance_km: distance === null ? null : Math.round(distance * 10) / 10 });
    }
  }
  retenues.sort((a, b) => (a.distance_km ?? Number.POSITIVE_INFINITY) - (b.distance_km ?? Number.POSITIVE_INFINITY));
  const rendues = retenues.slice(0, l.combien);
  const autres = retenues.length - rendues.length;

  const conseil =
    "Ces entreprises ne sont PAS dans le CRM. Le registre ne donne ni e-mail ni téléphone. " +
    (l.disponibles.includes(CHERCHEUR_DE_CONTACTS)
      ? "Pour leurs adresses : « trouver_des_contacts » avec « entreprise » = son nom TEL QU'IL EST ÉCRIT ICI et « lieu » " +
        "= sa ville — UNE entreprise par appel, trois au plus dans ce tour —, puis dis combien il en reste et propose de continuer. "
      : "") +
    (l.disponibles.includes("creer_des_pistes")
      ? "Pour les AJOUTER au CRM : « creer_des_pistes » avec leurs noms — leur adresse est reprise du registre, ne la recopie pas."
      : "");

  return {
    donnee: {
      lieu: l.lieu,
      rayon_km: l.rayonKm,
      ...(l.sections.length ? { secteurs: l.sections.map((s) => `${s} : ${SECTIONS_NAF[s] ?? s}`) } : {}),
      ...(l.activites.length ? { activites: l.activites } : {}),
      ...(l.min > 0 || Number.isFinite(l.max) ? { effectif: `${l.min} à ${Number.isFinite(l.max) ? l.max : "…"} salariés` } : {}),
      entreprises_dans_le_rayon: l.total,
      lues: l.lues.length,
      deja_dans_le_crm: dansLeCrm,
      ...(horsEffectif ? { hors_effectif: horsEffectif } : {}),
      nombre: rendues.length,
      // Ce que la personne et le modèle lisent — ni coordonnées, ni code de tranche.
      entreprises: rendues.map((e) => ({
        nom: e.nom,
        siren: e.siren,
        ...(e.sigle ? { sigle: e.sigle } : {}),
        ...(e.enseignes.length ? { enseignes: e.enseignes } : {}),
        activite: e.activite,
        code_activite: e.code_activite,
        ...(e.effectif ? { effectif: e.effectif } : {}),
        adresse: e.adresse,
        code_postal: e.code_postal,
        ville: e.ville,
        distance_km: e.distance_km,
      })),
      ...(autres > 0
        ? { autres_hors_du_crm: `${autres} autre${autres > 1 ? "s" : ""}, plus loin : demande-en davantage (« combien », ${RENDUES_MAX} au plus).` }
        : {}),
      ...(l.lues.length < l.total
        ? { reste: `${l.lues.length} lues sur ${l.total} : le rayon en compte davantage. Resserre (secteur, effectif, rayon) pour les voir.` }
        : {}),
      ...(l.crm.relu ? {} : { crm_non_relu: "Le CRM n'a pas pu être relu : certaines de ces entreprises y sont peut-être déjà. Dis-le." }),
      conseil,
    },
    resume:
      `${rendues.length} entreprise${rendues.length > 1 ? "s" : ""} hors du CRM à moins de ${l.rayonKm} km de ${l.lieu}` +
      (dansLeCrm ? ` (${dansLeCrm} déjà dans le CRM, écartée${dansLeCrm > 1 ? "s" : ""})` : "") +
      ".",
  };
}

enregistrerOutil(AUTOUR);
