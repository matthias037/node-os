import "server-only";

import { CANDIDATS_MAX, TERMES_MIN, lireCandidats, termesPropres, type Candidat } from "@/lib/registre/candidat";
import { lireFicheDuRegistre, type FicheDEntreprise } from "@/lib/registre/fiche";

/**
 * L'appel au registre des entreprises — le seul endroit du logiciel qui lui
 * parle.
 *
 * ── Ce qui sort de chez nous ────────────────────────────────────────────────
 *
 * Pour une fiche : neuf chiffres, un SIREN — identifiant PUBLIC d'entreprise.
 * Pour une recherche (« Compléter ») : le nom d'une entreprise du CRM, tel que
 * la personne l'a écrit ou corrigé, et un code postal. L'appel part de NOTRE
 * serveur, vers un service de l'État, sans clé : ni l'adresse de la personne,
 * ni son nom, ni l'entreprise pour laquelle elle travaille n'y arrivent.
 *
 * ── Ce qu'on ne demande pas ─────────────────────────────────────────────────
 *
 * ⚠️  `minimal=true` : la réponse du registre porte, par défaut, les ÉLUS d'une
 *     collectivité (leur nom, leur année de naissance) dans `complements`. On
 *     ne demande que le siège — et, pour « Compléter » seulement, les
 *     dirigeants et les comptes publiés. Ce qu'on n'a pas reçu ne peut pas
 *     fuir.
 *
 * ⚠️  Une panne du registre ne casse rien : `null`, et l'écran fait sans. Il
 *     refuse au-delà de 7 demandes par seconde par adresse, et de 30 pour tout
 *     un hébergeur : un refus n'est pas « aucune entreprise ».
 *
 * ⚠️  Rien n'est gardé : ni en base, ni en mémoire. C'est relu à la demande.
 */

const REGISTRE = "https://recherche-entreprises.api.gouv.fr/search";
const PRES_D_UN_POINT = "https://recherche-entreprises.api.gouv.fr/near_point";
/** Ce que le registre rend au plus par page. */
export const PAR_PAGE_AU_REGISTRE = 25;
const DELAI_MS = 8_000;

async function interroger(parametres: Record<string, string>): Promise<unknown[] | null> {
  try {
    const reponse = await fetch(`${REGISTRE}?${new URLSearchParams(parametres).toString()}`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(DELAI_MS),
      cache: "no-store",
    });
    if (!reponse.ok) return null;
    const corps = (await reponse.json()) as { results?: unknown };
    return Array.isArray(corps.results) ? corps.results : null;
  } catch {
    return null;
  }
}

/** Ce que le registre dit d'un SIREN (neuf chiffres), ou `null` s'il ne le connaît pas — ou ne répond pas. */
export async function ficheAuRegistre(siren: string): Promise<FicheDEntreprise | null> {
  if (!/^\d{9}$/.test(siren)) return null;
  const resultats = await interroger({ q: siren, per_page: "1", minimal: "true", include: "siege" });
  return resultats ? lireFicheDuRegistre(resultats, siren) : null;
}

/**
 * Les entreprises que le registre propose pour ce nom — ou ce SIREN —, parmi
 * celles qui ont un établissement dans ce code postal s'il est donné. `null` :
 * le registre n'a pas répondu (ce n'est pas « aucune entreprise »).
 */
export async function chercherDesEntreprises(q: string, codePostal = ""): Promise<Candidat[] | null> {
  const termes = termesPropres(q);
  if (termes.length < TERMES_MIN) return [];
  const resultats = await interroger({
    q: termes,
    per_page: String(CANDIDATS_MAX),
    minimal: "true",
    include: "siege,dirigeants,finances",
    ...(/^\d{5}$/.test(codePostal) ? { code_postal: codePostal } : {}),
  });
  return resultats ? lireCandidats(resultats) : null;
}

/**
 * Une page des entreprises qui ont un établissement à moins de `rayonKm` d'un
 * point — de ces sections d'activité (« F ») ou de ces codes (« 43.22A »), s'ils
 * sont donnés. `null` : le registre n'a pas répondu (ce n'est pas « aucune »).
 *
 * Ce qui sort de chez nous : la position d'une commune, un rayon, des codes
 * d'activité. Rien de la personne, rien de son entreprise.
 */
export async function entreprisesPresDe(
  centre: { lat: number; lon: number },
  rayonKm: number,
  filtres: { sections?: readonly string[]; activites?: readonly string[] },
  page: number,
): Promise<{ resultats: unknown[]; total: number; pages: number } | null> {
  const parametres = new URLSearchParams({
    lat: String(centre.lat),
    long: String(centre.lon),
    radius: String(rayonKm),
    page: String(page),
    per_page: String(PAR_PAGE_AU_REGISTRE),
    minimal: "true",
    include: "matching_etablissements,siege",
    ...(filtres.sections?.length ? { section_activite_principale: filtres.sections.join(",") } : {}),
    ...(filtres.activites?.length ? { activite_principale: filtres.activites.join(",") } : {}),
  });
  try {
    const reponse = await fetch(`${PRES_D_UN_POINT}?${parametres.toString()}`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(DELAI_MS),
      cache: "no-store",
    });
    if (!reponse.ok) return null;
    const corps = (await reponse.json()) as { results?: unknown; total_results?: unknown; total_pages?: unknown };
    if (!Array.isArray(corps.results)) return null;
    return {
      resultats: corps.results,
      total: typeof corps.total_results === "number" ? corps.total_results : corps.results.length,
      pages: typeof corps.total_pages === "number" ? corps.total_pages : 1,
    };
  } catch {
    return null;
  }
}
