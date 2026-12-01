import "server-only";

import {
  PAGES_LUES_PAR_SECTION,
  SECTIONS_ETUDE,
  SOURCES_PAR_SECTION,
} from "@/config/marketseek";
import { rechercheBrute } from "@/lib/web-search";
import { refundCredits } from "@/lib/credits/credits-service";
import { lirePage, adresseLisible } from "@/lib/marketseek/lecture";
import { pertinent, souches } from "@/lib/marketseek/pertinence";
import { analyserSection, planifier, synthetiser } from "@/lib/marketseek/analyse";
import {
  enregistrerPlan,
  enregistrerSection,
  enregistrerSynthese,
  etudesAAvancer,
  lireEtude,
  noterEchecEtape,
  prendreVerrou,
  rendreVerrou,
} from "@/lib/marketseek/depot";
import type { Etude, SourceEtude } from "@/lib/marketseek/types";

/**
 * Le moteur : une étape à la fois.
 *
 * ── Pourquoi une étape par appel ────────────────────────────────────────────
 *
 * Une étude, c'est un plan, six sections et une synthèse — huit étapes de
 * trente secondes à deux minutes chacune. Aucune requête HTTP ne les porte
 * toutes. `avancerEtude` en exécute UNE, sous verrou, et rend l'état : la page
 * du client rappelle tant qu'elle est ouverte, l'ordonnanceur rappelle sinon.
 * L'étude se termine donc dans l'heure, onglet ouvert ou non.
 *
 * ── ⚠️  CE QUI EST FACTURÉ, ET QUAND ───────────────────────────────────────
 *
 * Le prix est débité au lancement. Trois échecs consécutifs sur la même étape
 * mettent l'étude en échec ET la remboursent — ici, dans le même chemin que le
 * constat. Un échec passager (moteur de recherche muet, modèle saturé) n'est
 * pas facturé : il est simplement retenté au tour suivant.
 */

export interface EtatAvancement {
  statut: Etude["statut"] | "verrouillee" | "introuvable";
  etape: number;
  etapesTotal: number;
  message?: string;
}

/** Domaines dont les pages ne documentent jamais un marché. */
const DOMAINES_ECARTES = [
  "youtube.com", "facebook.com", "instagram.com", "tiktok.com", "pinterest.",
  "twitter.com", "x.com", "linkedin.com", "amazon.", "ebay.", "leboncoin.fr",
  "wikipedia.org/wiki/Special", "google.com", "bing.com", "duckduckgo.com",
];

function ecarte(url: string): boolean {
  const u = url.toLowerCase();
  return DOMAINES_ECARTES.some((d) => u.includes(d));
}

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Les sources d'une section : les requêtes du plan, dédoublonnées entre elles
 * et contre les sources déjà consultées par l'étude, puis les premières pages
 * lues en entier.
 *
 * ── ⚠️  UNE REQUÊTE À LA FOIS ──────────────────────────────────────────────
 *
 * Trois requêtes en parallèle sur deux moteurs, c'est six connexions dans la
 * même seconde depuis la même adresse : DuckDuckGo a répondu « anomalie » dès
 * la deuxième section de la première étude de recette, Yahoo a suivi. Une
 * requête après l'autre, espacées, et une seconde chance après un silence.
 */
export async function rechercherSources(params: {
  /**
   * L'entreprise dont l'étude est en cours — à qui imputer le dernier secours
   * de la recherche (le connecteur de Mistral, qui est un appel de modèle
   * payant). Sans elle, ce secours ne part pas : une dépense anonyme
   * n'apparaîtrait ni dans « qui consomme » ni dans le coût de l'IA.
   */
  tenantId: string;
  requetes: string[];
  sectionCle: string;
  depart: number;
  urlsConnues: Set<string>;
  /** Les souches du sujet (fortes) et du plan (faibles) : un résultat qui n'en porte aucune est écarté. */
  criteres: { fortes: string[]; faibles: string[] };
}): Promise<SourceEtude[]> {
  const resultats: Awaited<ReturnType<typeof rechercheBrute>>[] = [];
  for (const [i, q] of params.requetes.entries()) {
    if (i > 0) await pause(1_500);
    const imputation = { tenantId: params.tenantId, userId: null };
    let r = await rechercheBrute(q, imputation).catch(() => []);
    if (r.length === 0) {
      await pause(4_000);
      r = await rechercheBrute(q, imputation).catch(() => []);
    }
    resultats.push(r);
  }

  const candidats: Array<{ url: string; titre: string; extrait: string }> = [];
  const vus = new Set<string>();
  // Alternance des requêtes plutôt que concaténation : les trois angles du
  // plan sont représentés, pas seulement le premier.
  const max = Math.max(0, ...resultats.map((r) => r.length));
  for (let i = 0; i < max; i += 1) {
    for (const liste of resultats) {
      const r = liste[i];
      if (!r) continue;
      const cle = r.url.replace(/[#?].*$/, "").replace(/\/$/, "").toLowerCase();
      if (vus.has(cle) || params.urlsConnues.has(cle)) continue;
      if (ecarte(r.url) || !adresseLisible(r.url)) continue;
      // Hors sujet — « Les meilleurs acteurs » pour « acteurs fenêtres aluminium ».
      if (!pertinent(r, params.criteres)) continue;
      vus.add(cle);
      candidats.push({ url: r.url, titre: r.title, extrait: r.snippet });
      if (candidats.length >= SOURCES_PAR_SECTION) break;
    }
    if (candidats.length >= SOURCES_PAR_SECTION) break;
  }

  // Les premières pages, lues en entier — en parallèle, bornées par `lirePage`.
  const lectures = await Promise.all(
    candidats.slice(0, PAGES_LUES_PAR_SECTION).map((c) => lirePage(c.url)),
  );

  const maintenant = new Date().toISOString();
  return candidats.map((c, i) => {
    const texte = i < PAGES_LUES_PAR_SECTION ? lectures[i] : null;
    return {
      n: params.depart + i + 1,
      url: c.url,
      titre: (c.titre || new URL(c.url).hostname).slice(0, 200),
      extrait: (texte ?? c.extrait).slice(0, 2_400),
      section: params.sectionCle,
      lue: Boolean(texte),
      consulteeLe: maintenant,
    };
  });
}

/** Exécute UNE étape, sous verrou, et rend l'état. */
export async function avancerEtude(tenantId: string, id: string): Promise<EtatAvancement> {
  if (!(await prendreVerrou(tenantId, id))) {
    const e = await lireEtude(tenantId, id);
    if (!e) return { statut: "introuvable", etape: 0, etapesTotal: 0 };
    return {
      statut: e.statut === "en_cours" ? "verrouillee" : e.statut,
      etape: e.etape,
      etapesTotal: e.etapesTotal,
    };
  }

  let e: Etude | null = null;
  try {
    e = await lireEtude(tenantId, id);
    if (!e || e.statut !== "en_cours") {
      return { statut: e?.statut ?? "introuvable", etape: e?.etape ?? 0, etapesTotal: e?.etapesTotal ?? 0 };
    }

    const contexte = {
      tenantId,
      userId: e.userId,
      sujet: e.sujet,
      perimetre: e.perimetre,
      objectif: e.objectif,
    };

    if (e.etape === 0) {
      await enregistrerPlan(tenantId, id, await planifier(contexte));
    } else if (e.etape <= SECTIONS_ETUDE.length) {
      const section = SECTIONS_ETUDE[e.etape - 1];
      const requetes = e.plan?.sections.find((s) => s.cle === section.cle)?.requetes ?? [
        `${e.sujet} ${section.titre}`,
      ];
      const sources = await rechercherSources({
        tenantId,
        requetes,
        sectionCle: section.cle,
        depart: e.sources.length,
        urlsConnues: new Set(
          e.sources.map((s) => s.url.replace(/[#?].*$/, "").replace(/\/$/, "").toLowerCase()),
        ),
        criteres: {
          fortes: souches(e.sujet),
          faibles: souches([...(e.plan?.motsCles ?? []), e.perimetre, ...requetes].join(" ")),
        },
      });
      // Les sources des sections précédentes restent utilisables : une page
      // de prix trouvée pour « le marché » sert aussi à « prix et modèles ».
      const rapport = await analyserSection({ contexte, section, sources, anterieures: e.sources });
      if (!(await enregistrerSection(tenantId, id, rapport, sources, e.etape))) {
        console.warn(`[marketseek] section ${section.cle} de ${id} déjà enregistrée par un autre traitement`);
      }
    } else {
      await enregistrerSynthese(
        tenantId,
        id,
        await synthetiser({
          contexte,
          sections: e.sections,
          interne: e.interne,
          nbSourcesEtude: e.sources.length,
        }),
      );
    }

    const apres = await lireEtude(tenantId, id);
    return {
      statut: apres?.statut ?? "en_cours",
      etape: apres?.etape ?? e.etape + 1,
      etapesTotal: apres?.etapesTotal ?? e.etapesTotal,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Étape interrompue.";
    console.error(`[marketseek] étape ${e?.etape ?? "?"} de ${id} en échec`, err);
    const constat = await noterEchecEtape(tenantId, id, message);

    if (constat.definitif && constat.creditRef && constat.userId) {
      // ⚠️  Remboursé ICI, au moment du constat, et de façon idempotente : un
      //     second constat sur la même référence ne recrédite pas deux fois.
      try {
        await refundCredits({
          tenantId,
          userId: constat.userId,
          ref: constat.creditRef,
          reason: "marketseek_echec",
        });
      } catch (e2) {
        console.error(`[marketseek] remboursement impossible pour ${id}`, e2);
      }
    }

    return {
      statut: constat.definitif ? "echec" : "en_cours",
      etape: e?.etape ?? 0,
      etapesTotal: e?.etapesTotal ?? 0,
      message,
    };
  } finally {
    await rendreVerrou(tenantId, id).catch(() => {});
  }
}

/**
 * La passe de l'ordonnanceur : une étape pour chacune des études en attente.
 *
 * Bornée à quelques études par passe : chaque étape dure jusqu'à deux minutes,
 * et la passe tourne toutes les minutes. Les autres attendront le tour suivant
 * — l'ordre est celui de la plus ancienne mise à jour, donc personne ne
 * reste indéfiniment derrière.
 */
export interface BilanPasse {
  avancees: number;
  terminees: number;
  echecs: number;
  verrouillees: number;
}

export async function passeOrdonnanceur(): Promise<BilanPasse> {
  const bilan: BilanPasse = { avancees: 0, terminees: 0, echecs: 0, verrouillees: 0 };
  for (const { id, tenantId } of await etudesAAvancer(4)) {
    const etat = await avancerEtude(tenantId, id);
    if (etat.statut === "verrouillee") bilan.verrouillees += 1;
    else if (etat.statut === "terminee") { bilan.avancees += 1; bilan.terminees += 1; }
    else if (etat.statut === "echec") bilan.echecs += 1;
    else if (etat.statut === "en_cours") bilan.avancees += 1;
  }
  return bilan;
}

/**
 * Une seule passe à la fois dans ce processus.
 *
 * ── Pourquoi la passe ne répond pas à l'ordonnanceur ────────────────────────
 *
 * Quatre étapes de deux minutes, c'est huit minutes : aucune requête HTTP ne
 * doit durer cela — et l'ordonnanceur, qui enchaîne ses appels dans une même
 * boucle, ne poserait plus les occurrences d'Autopilot pendant ce temps. La
 * route répond donc aussitôt et la passe continue derrière elle ; l'appel
 * suivant, une minute plus tard, trouve la passe en cours et n'en lance pas
 * une seconde. Le verrou en base protège déjà chaque étude ; cette garde évite
 * seulement d'empiler des appels au modèle.
 */
let passeActive: Promise<BilanPasse> | null = null;

export function lancerPasse(): Promise<BilanPasse> | null {
  if (passeActive) return null;
  passeActive = passeOrdonnanceur().finally(() => {
    passeActive = null;
  });
  return passeActive;
}
