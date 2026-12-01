import "server-only";

import { listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { consumeRateLimit } from "@/lib/rate-limit";
import { positionsDe } from "@/lib/crm/positions";
import { situer } from "@/lib/crm/geocodage";
import { codePostalDe, type AdresseDePiste, type PositionDAdresse } from "@/lib/crm/position";
import { DESCRIPTION_DES_FILTRES, FiltreIllisibleError, nomsDeChamps, normaliserFiltres } from "@/lib/atelier/filtres";
import { ecranRetire } from "@/lib/atelier/comme-l-ecran";
import { CHERCHEUR_DE_CONTACTS } from "@/lib/atelier/provenance";
import { ADRESSES_CHERCHEES_PAR_TOUR, champDuType, conseilDesAdressesManquantes } from "@/lib/atelier/outils/documents";
import { champRefuse } from "@/lib/atelier/outils/champs";
import {
  enregistrerOutil,
  outilsPour,
  peutLire,
  refusDeLecture,
  OutilRefuseError,
  type Outil,
  type ResultatOutil,
} from "@/lib/atelier/registre";

/**
 * Les pistes SITUÉES dans un lieu, ou autour — comme sur la carte du CRM.
 *
 * ── Pourquoi un outil, et pas un filtre ────────────────────────────────────
 *
 * Sa demande du 14/10/2026 : « toutes mes pistes dont l'adresse est à Bayeux,
 * un mail pour chacune ». L'assistant a cherché « Bayeux » dans les NOMS, et
 * trouvé une piste ; filtrer la ville en aurait trouvé treize ; et la carte, qui
 * place chaque piste à son adresse, en montre davantage — BAYEUX-BOISERIES-TEST
 * est à Saint-Vigor-le-Grand, une commune collée à Bayeux, que ni le nom ni la
 * ville ne rattachent. « Faudrait qu'il ait accès à la carte pour pouvoir
 * rechercher ça », a-t-il dit : c'est cet outil.
 *
 * ── Ce qu'il lit ───────────────────────────────────────────────────────────
 *
 * Les pistes, AVEC LES DROITS DE LA PERSONNE, et leur position telle que la
 * carte la connaît (`positions_adresses`, migration 074) — le même calcul, la
 * même base, la même bride vers le service de l'IGN : une adresse jamais vue
 * sur la carte y est demandée par notre serveur, ni plus ni moins que si la
 * personne avait ouvert la carte.
 */

export const RAYON_PAR_DEFAUT_KM = 5;
export const RAYON_MAX_KM = 100;
/** Toutes les pistes d'une petite entreprise ; au-delà, la carte elle-même en montre moins. */
const PISTES_LUES_MAX = 2000;
const LIGNES_RENDUES_MAX = 100;
/** Comment un assistant écrit à des pistes : à plusieurs d'un coup s'il le peut, sinon une à une. */
export const OUTILS_D_ECRITURE = ["ecrire_aux_contacts", "envoyer_email"] as const;

/** Les champs du LIEU d'une piste : c'est la carte qui situe — un filtre sur eux ne fait qu'écarter. */
const CHAMPS_DU_LIEU = new Set(["nodeos_adresse", "nodeos_code_postal", "nodeos_ville"]);

/** Ce qu'une piste porte d'utile ici — son nom, de quoi la joindre, et son adresse. */
export const CHAMPS_DE_LA_PISTE = [
  "name", "organization", "lead_name", "email", "mobile_no", "status", "nodeos_adresse", "nodeos_code_postal", "nodeos_ville",
] as const;

export interface Point {
  lat: number;
  lon: number;
}

/** La distance à vol d'oiseau entre deux points, en kilomètres. PUR. */
export function distanceKm(a: Point, b: Point): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** « 14400 Bayeux », « Bayeux », « 14400 » : ce que le service de l'IGN sait chercher. PUR. */
export function lieuEnAdresse(lieu: string): AdresseDePiste {
  const texte = lieu.trim();
  const cp = /\b\d{5}\b/.exec(texte)?.[0] ?? "";
  const ville = texte.replace(/\b\d{5}\b/, "").replace(/\s+/g, " ").trim();
  return { codePostal: codePostalDe(cp) ?? "", ville };
}

/**
 * Ce que dit l'outil quand des pistes du rayon n'ont pas d'adresse e-mail. PUR.
 *
 * ⚠️  Banc du 14/10/2026 : à « recherche les adresses mail manquantes des
 *     pistes de Bayeux », il a cherché DEUX entreprises par recherche sur le web
 *     — les résultats se mêlent, et l'adresse de l'une peut finir chez l'autre.
 *     Puis « Voulez-vous commencer par les trois premières ? » : « propose la
 *     suite » était lu comme « demande d'abord ». Et à « un mail pour chacune »,
 *     occupé à chercher les six adresses manquantes, il n'écrivait jamais à
 *     celle qui en avait une : écrire passe D'ABORD.
 */
export function conseilSansEmail(sansEmail: number, avecEmail: number, avecLeWeb: boolean, outilDEcriture: string | null): string {
  const ecrire =
    outilDEcriture && avecEmail > 0
      ? `Si la personne veut leur ÉCRIRE : écris D'ABORD, dans ce tour, ${avecEmail > 1 ? `aux ${avecEmail} qui ont` : "à celle qui a"} une ` +
        `adresse (« ${outilDEcriture} »${outilDEcriture === "envoyer_email" ? ", un message par piste" : ""}) — une carte lui demandera son accord ; ` +
        "si elle demande des BROUILLONS, « preparer_message » PAR piste, son adresse en destinataire — jamais un seul brouillon sans destinataire. "
      : "";
  const chercher = avecLeWeb
    ? `Pour les ${sansEmail} sans adresse — ou si elle cherche leurs adresses —, cherche-les dans ce MÊME tour, sans lui en ` +
      "demander la permission : « trouver_des_contacts » avec « entreprise » = le nom de la piste et « lieu » = sa ville — UNE " +
      `entreprise par appel, ${ADRESSES_CHERCHEES_PAR_TOUR} au plus —, puis dis combien il en reste et propose de continuer.`
    : `Les ${sansEmail} sans adresse : on ne peut pas leur écrire — dis-le, avec leur nom.`;
  return `${sansEmail} de ces pistes n'ont pas d'adresse e-mail. ${ecrire}${chercher} Si elle ne veut ni leur écrire ni leurs adresses, ne cherche rien.`;
}

/** Ce que dit l'outil quand rien n'est dans le rayon : la plus proche, et ce qu'il faut faire. PUR. */
export function rienDansLeRayon(lieu: string, rayonKm: number, plusProcheKm: number | null, situees: number): string {
  return plusProcheKm === null
    ? `Aucune piste n'est située sur la carte (${situees} en tout) : dis-le, sans conclure qu'il n'y a pas de pistes.`
    : `Aucune piste à moins de ${rayonKm} km de ${lieu} — la plus proche est à ${Math.round(plusProcheKm * 10) / 10} km ` +
        `(${situees} pistes situées en tout). Avant de conclure, relis tes filtres, ou propose d'élargir le rayon.`;
}

/**
 * Les filtres demandés, aux noms des champs d'une piste — SANS ceux du lieu. PUR.
 *
 * ⚠️  Banc du 14/10/2026 : « nodeos_adresse is set », ajouté de lui-même par
 *     le modèle, écartait toutes les pistes situées par leur seule commune —
 *     « aucune piste à Bayeux ». La carte situe chaque piste : un filtre sur
 *     son lieu n'apporte rien, et peut tout retirer.
 */
export function filtresDeLaCarte(brut: unknown): { filtres: unknown[][]; retires: number } {
  let filtres: unknown[][];
  try {
    filtres = (normaliserFiltres(brut) as unknown[][]).map(([c, o, v]) => [champDuType("CRM Lead", String(c)), o, v]);
  } catch (err) {
    if (err instanceof FiltreIllisibleError) throw new OutilRefuseError(err.message);
    throw err;
  }
  const gardes = filtres.filter(([c]) => !CHAMPS_DU_LIEU.has(String(c)));
  return { filtres: gardes, retires: filtres.length - gardes.length };
}

export interface PisteSituee {
  fiche: Record<string, unknown>;
  distance: number;
}

/**
 * Les pistes dans le rayon, des plus proches aux plus lointaines — et ce qui ne
 * se compte pas : sans adresse situable, ou pas encore situé. PUR.
 */
export function dansLeRayon(
  fiches: readonly Record<string, unknown>[],
  positions: readonly PositionDAdresse[],
  centre: Point,
  rayonKm: number,
): { dedans: PisteSituee[]; sansPosition: number; pasEncoreSituees: number } {
  const dedans: PisteSituee[] = [];
  let sansPosition = 0;
  let pasEncoreSituees = 0;
  fiches.forEach((fiche, i) => {
    const p = positions[i];
    if (!p || p.etat === "introuvable") {
      sansPosition += 1;
      return;
    }
    if (p.etat !== "trouvee") {
      pasEncoreSituees += 1;
      return;
    }
    const distance = distanceKm(centre, p);
    if (distance <= rayonKm) dedans.push({ fiche, distance });
  });
  dedans.sort((a, b) => a.distance - b.distance);
  return { dedans, sansPosition, pasEncoreSituees };
}

export interface LectureDeLaCarte {
  lieu: string;
  rayonKm: number;
  centre: Point;
  /** Les pistes lues — chacune à la même place que sa position. */
  fiches: readonly Record<string, unknown>[];
  positions: readonly PositionDAdresse[];
  /** Les filtres appliqués (`filtresDeLaCarte`), et combien ont été retirés. */
  filtres: readonly unknown[];
  filtresRetires: number;
  /** Les champs de plus demandés qui n'existent pas sur une piste. */
  champsIgnores: readonly string[];
  /** L'assistant peut-il chercher sur le web ? Le conseil en dépend. */
  avecLeWeb: boolean;
  /** L'outil par lequel cet assistant écrit à une piste, s'il en a un. */
  outilDEcriture: string | null;
}

/** Ce que l'outil rend au modèle. PUR — le banc d'essai compose avec elle. */
export function resultatDeLaCarte(l: LectureDeLaCarte): ResultatOutil {
  const { dedans, sansPosition, pasEncoreSituees } = dansLeRayon(l.fiches, l.positions, l.centre, l.rayonKm);
  const adressesManquantes = dedans.length > 0 ? conseilDesAdressesManquantes(l.filtres, l.avecLeWeb, dedans.length) : null;
  const sansEmail = dedans.filter((d) => !String(d.fiche.email ?? "").trim()).length;
  // Rien dans le rayon : la plus proche, pour ne pas conclure « aucune ».
  const situees = l.positions.filter((x): x is PositionDAdresse & Point => x.etat === "trouvee");
  const plusProche = situees.length ? Math.min(...situees.map((x) => distanceKm(l.centre, x))) : null;
  const rayon = l.rayonKm;
  return {
    donnee: {
      type_document: "CRM Lead",
      lieu: l.lieu,
      rayon_km: rayon,
      nombre: dedans.length,
      lignes: dedans.slice(0, LIGNES_RENDUES_MAX).map(({ fiche, distance }) => ({ ...fiche, distance_km: Math.round(distance * 10) / 10 })),
      ...(dedans.length > LIGNES_RENDUES_MAX ? { tronque: `Les ${LIGNES_RENDUES_MAX} plus proches sur ${dedans.length}.` } : {}),
      ...(sansPosition
        ? { sans_position: `${sansPosition} piste${sansPosition > 1 ? "s" : ""} sans adresse situable : elle${sansPosition > 1 ? "s ne sont pas comptées" : " n'est pas comptée"}.` }
        : {}),
      ...(pasEncoreSituees
        ? { pas_encore_situees: `${pasEncoreSituees} piste${pasEncoreSituees > 1 ? "s" : ""} pas encore située${pasEncoreSituees > 1 ? "s" : ""} : dis-le, et propose de relancer la recherche dans quelques minutes.` }
        : {}),
      ...(l.filtresRetires ? { filtres_retires: "Les filtres sur l'adresse sont retirés : la carte situe chaque piste, même par sa seule commune." } : {}),
      ...(l.champsIgnores.length ? { champs_ignores: `${l.champsIgnores.join(", ")} : pas des champs d'une piste, la liste est rendue sans.` } : {}),
      ...(dedans.length === 0 ? { constat: rienDansLeRayon(l.lieu, rayon, plusProche, situees.length) } : {}),
      ...(adressesManquantes
        ? { conseil: adressesManquantes }
        : sansEmail > 0
          ? { sans_email: sansEmail, conseil: conseilSansEmail(sansEmail, dedans.length - sansEmail, l.avecLeWeb, l.outilDEcriture) }
          : {}),
    },
    resume:
      `${dedans.length} piste${dedans.length > 1 ? "s" : ""} à moins de ${rayon} km de ${l.lieu}` +
      (pasEncoreSituees ? ` (${pasEncoreSituees} pas encore située${pasEncoreSituees > 1 ? "s" : ""})` : "") +
      ".",
  };
}

const AUTOUR: Outil = {
  nom: "pistes_autour_de",
  titre: "Chercher sur la carte",
  lecture: true,
  exige: "crm",
  origines: ["atelier", "crm", "mail", "growth"],
  description:
    "Les pistes SITUÉES dans un lieu ou autour, comme sur la carte du CRM : « mes pistes à Bayeux », « les entreprises " +
    "à Bayeux » (celles du CRM), « autour de " +
    "Caen, à 20 km ». Mesure la distance depuis l'ADRESSE de chaque piste — une piste de Saint-Vigor-le-Grand est à " +
    "2 km de Bayeux, même si sa fiche ne dit pas « Bayeux ». Rend chaque piste avec sa distance, des plus proches aux " +
    "plus lointaines. C'EST L'OUTIL pour un LIEU : ne cherche jamais le nom d'une ville dans les noms des fiches.",
  parametres: {
    type: "object",
    properties: {
      lieu: { type: "string", description: "Une commune, avec son code postal si on le connaît. Ex. « 14400 Bayeux »." },
      rayon_km: {
        type: "number",
        description: `En kilomètres : ${RAYON_PAR_DEFAUT_KM} pour « à Bayeux » (la ville et ses communes collées), 15 à 30 pour « autour de ». ${RAYON_MAX_KM} au plus.`,
      },
      filtres: { type: "object", description: `Facultatif, sur les pistes. ${DESCRIPTION_DES_FILTRES}` },
      champs: {
        type: "array",
        items: { type: "string" },
        description: "Facultatif : des champs de plus à rendre, ex. [\"industry\"]. Le nom, l'e-mail, le téléphone et l'adresse y sont déjà.",
      },
    },
    required: ["lieu"],
  },
  portee: () => "reversible",
  apercu: (p) => `Chercher sur la carte : les pistes à moins de ${Number(p.rayon_km) || RAYON_PAR_DEFAUT_KM} km de « ${String(p.lieu ?? "")} »`,

  async executer(p, ctx): Promise<ResultatOutil> {
    if (!peutLire("CRM Lead")) throw refusDeLecture("CRM Lead");
    if (ecranRetire("CRM Lead", ctx.ecransRetires)) {
      throw new OutilRefuseError("L'écran des pistes ne fait pas partie de ceux qui vous sont ouverts.");
    }
    const lieu = String(p.lieu ?? "").trim();
    if (lieu.length < 2) throw new OutilRefuseError("Donne un lieu : une commune, avec son code postal si tu le connais.");
    const rayon = Math.min(Math.max(Number(p.rayon_km) || RAYON_PAR_DEFAUT_KM, 0.5), RAYON_MAX_KM);
    const { filtres, retires } = filtresDeLaCarte(p.filtres);

    // ── Le centre : la commune nommée, par le même service que la carte ─────
    if (!(await consumeRateLimit("geocodage", ctx.tenantId)).allowed) {
      throw new OutilRefuseError("Le service de la carte est très sollicité : dis à la personne de réessayer dans quelques minutes.");
    }
    const centre = await situer(lieuEnAdresse(lieu)).catch(() => null);
    if (!centre) {
      throw new OutilRefuseError(`« ${lieu} » n'a pas été trouvé sur la carte : précise la commune, avec son code postal.`);
    }

    // ── Les pistes, avec les droits de la personne, et leur position ────────
    const supplementaires = nomsDeChamps(p.champs).map((c) => champDuType("CRM Lead", c));
    const lire = (champs: readonly string[]) =>
      listDocsOnTarget<Record<string, unknown>>(ctx.cible, "CRM Lead", {
        fields: [...new Set(champs)],
        filters: filtres,
        limit: PISTES_LUES_MAX,
      });
    // Un champ de plus qui n'existe pas (« nodeos_telephone », au banc) : la
    // lecture se refait sans les champs de plus, et le dit.
    let champsIgnores: string[] = [];
    const fiches = await lire([...CHAMPS_DE_LA_PISTE, ...supplementaires]).catch(async (err: unknown) => {
      const refuse = champRefuse(err);
      if (!refuse || !supplementaires.includes(refuse)) throw err;
      champsIgnores = supplementaires;
      return lire(CHAMPS_DE_LA_PISTE);
    });
    const adresses: AdresseDePiste[] = fiches.map((f) => ({ adresse: f.nodeos_adresse, codePostal: f.nodeos_code_postal, ville: f.nodeos_ville }));
    const { positions } = await positionsDe(ctx.tenantId, adresses, async () => (await consumeRateLimit("geocodage", ctx.tenantId)).allowed);

    const disponibles = outilsPour(ctx.origine, ctx.basesAutorisees).map((o) => o.nom);
    return resultatDeLaCarte({
      lieu,
      rayonKm: rayon,
      centre,
      fiches,
      positions,
      filtres,
      filtresRetires: retires,
      champsIgnores,
      avecLeWeb: disponibles.includes(CHERCHEUR_DE_CONTACTS),
      outilDEcriture: OUTILS_D_ECRITURE.find((n) => disponibles.includes(n)) ?? null,
    });
  },
};

enregistrerOutil(AUTOUR);
