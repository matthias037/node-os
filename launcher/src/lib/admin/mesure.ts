import "server-only";

import { withTenant, withoutTenant } from "@/lib/db/tenant";
import { isAdminDbConfigured, withAdminRead } from "@/lib/db/admin";
import { AUTRE, PROVENANCES_PAR_JOUR, estUnRobot, libelleDeSource, sourceRecevable } from "@/lib/audience/source";

/**
 * Mesure du produit : où l'on perd les visiteurs, et ce qui sert vraiment.
 *
 * ── Ce que ces chiffres servent à décider ───────────────────────────────────
 *
 * Le tunnel d'inscription fait huit étapes. Sans mesure, on ignore laquelle
 * coûte des clients — et on optimise au hasard, généralement la première, qui
 * est rarement la coupable.
 *
 * L'usage des écrans répond à une autre question, plus dérangeante : quels
 * modules sont vendus et jamais ouverts. C'est ce qui dit s'il faut les
 * améliorer, les retirer du forfait, ou cesser de les vendre.
 *
 * ── Ce qui n'est PAS mesuré, et pourquoi ────────────────────────────────────
 *
 * Aucun identifiant d'utilisateur, nulle part. Les vues sont agrégées à
 * l'écriture par (tenant, jour, écran) : il n'y a rien à anonymiser plus tard,
 * l'information n'a jamais existé. Les salariés de nos clients ne sont pas nos
 * sujets d'étude.
 */

// ── Étapes du tunnel ────────────────────────────────────────────────────────
//
// ⚠️  CETTE LISTE DOIT SUIVRE `components/auth/inscription.tsx`, ET RIEN D'AUTRE.
//     C'est le SEUL composant qui rapporte une étape, via `noterEtape` :
//
//         const NUMERO: Record<Ecran, number> = { adresse: 0, code: 1, espace: 2 }
//         …
//         noterEtape(NUMERO.espace + 1, true)   // 3 = abouti
//
// ── Le défaut corrigé le 10/09/2026 ─────────────────────────────────────────
//
// Elle décrivait encore l'ANCIEN onboarding en huit écrans — « Découverte
// (dépôt de fichiers) », « Choix du forfait », « Taille de l'équipe »… — et
// citait en commentaire `onboarding-qcm-wizard.tsx`, un fichier supprimé depuis
// la refonte de l'inscription. Le tableau de bord racontait donc un parcours
// qui n'existe plus, avec deux conséquences :
//
//   • les libellés MENTAIENT. En production, 17 visiteurs se sont arrêtés à
//     l'étape 0 — l'écran de saisie de l'ADRESSE — et l'écran d'exploitation
//     les attribuait à un dépôt de fichiers qui n'est plus proposé nulle part.
//     C'est la pire erreur possible ici : cette page existe pour désigner
//     l'écran à corriger, et elle en désignait un qui n'existe pas.
//
//   • les étapes 4 à 7 étaient INATTEIGNABLES. Personne ne rapporte au-delà
//     de 3 : quatre lignes restaient à zéro, donnant l'impression d'un tunnel
//     abandonné en masse à mi-parcours.
//
// L'étape 3 n'est pas un écran : c'est l'aboutissement, déjà compté par
// `aboutis`. Elle n'a donc pas sa place dans cette liste — le dernier écran est
// comparé aux inscriptions abouties, ce que fait déjà le calcul plus bas.
//
// ── Le libellé de l'étape 0 (11/10/2026) ────────────────────────────────────
//
// Elle s'appelait « Adresse e-mail », et l'écran affichait « 39, −74 % » : lu
// comme « 29 personnes sur 39 abandonnent à la saisie de leur adresse ». Or
// elle est notée à l'OUVERTURE de la page. Elle porte désormais le nom de ce
// qu'elle compte ; ce qui a été réellement tenté se lit dans `adresse_envoyee`
// et `fournisseur_tente` (migration 071).
export const ETAPES_INSCRIPTION = [
  { numero: 0, libelle: "Page d'inscription ouverte" },
  { numero: 1, libelle: "Code de vérification" },
  { numero: 2, libelle: "Création de l'espace" },
] as const;

/**
 * Le premier jour ENTIER où la mesure distingue « a regardé » de « a essayé »,
 * compte les refus, et ne compte plus ni nos propres visites ni les robots.
 * Avant, l'écran le dit : les chiffres plus anciens mélangent tout.
 *
 * ⚠️  Le lendemain de la mise en ligne, pas son jour : livrée le 11/10/2026 au
 *     soir, la règle n'a rien changé aux visites de la journée. Dire « fiable
 *     depuis le 11 » aurait retiré l'avertissement d'une période qui le mérite.
 */
export const MESURE_FIABLE_DEPUIS = "2026-10-12";

/** Les motifs de refus, dits comme l'écran d'exploitation les affiche. */
export const LIBELLES_REFUS: Record<string, string> = {
  adresse_invalide: "Adresse mal écrite",
  adresse_deja_utilisee: "Adresse déjà rattachée à un espace",
  envoi_impossible: "Le code n'a pas pu être envoyé",
  trop_de_demandes: "Trop de demandes (bride)",
  code_faux: "Code incorrect",
  code_expire: "Code expiré",
  trop_d_essais: "Trop d'essais sur un code",
  code_inconnu: "Aucun code en attente",
  champs_manquants: "Nom ou entreprise manquant",
  mot_de_passe_requis: "Mot de passe non saisi",
  mot_de_passe_faible: "Mot de passe trop faible",
  adresse_non_verifiee: "Adresse non vérifiée (preuve absente ou expirée)",
  erreur_technique: "Erreur de notre côté",
  annule: "Annulé sur l'écran du fournisseur",
  compte_personnel: "Compte Microsoft personnel refusé",
  adresse_non_confirmee: "Adresse non confirmée par le fournisseur",
  retour_invalide: "Retour du fournisseur invalide ou expiré",
  fournisseur_indisponible: "Fournisseur indisponible",
};

export type EtapeDeRefus = "adresse" | "code" | "espace" | "fournisseur";

export interface EtapeFunnel {
  numero: number;
  libelle: string;
  /** Visiteurs ayant ATTEINT cette étape. */
  atteint: number;
  /** Part des visiteurs partis d'ici, en points de pourcentage. */
  abandonPct: number;
}

/** Un chemin d'inscription, écran après écran : combien y sont arrivés. */
export interface Chemin {
  /** Ont engagé ce chemin : adresse envoyée, ou bouton du fournisseur cliqué. */
  engages: number;
  /** Marches intermédiaires, dans l'ordre. */
  marches: { libelle: string; atteint: number }[];
  aboutis: number;
}

export interface MesureProduit {
  funnel: {
    /** Fenêtre observée, en jours. */
    fenetreJours: number;
    /** Toutes les ouvertures de la page d'inscription. */
    visiteurs: number;
    /** Celles où quelque chose a été TENTÉ : une adresse envoyée, ou un fournisseur choisi. */
    essais: number;
    aboutis: number;
    /** Inscriptions rapportées aux ouvertures. */
    tauxConversionPct: number;
    /** Inscriptions rapportées à ceux qui ont essayé — le chiffre qui juge le formulaire. */
    tauxDesEssaisPct: number;
    parEmail: Chemin;
    parFournisseur: Chemin;
    /** Les refus rencontrés, du plus fréquent au plus rare. */
    refus: { etape: EtapeDeRefus; motif: string; libelle: string; n: number }[];
    /** D'où viennent les visites, et ce qu'elles deviennent. */
    sources: { source: string; libelle: string; visites: number; ouvertures: number; inscriptions: number }[];
    /** La fenêtre remonte-t-elle avant le jour où la mesure est devenue fiable ? */
    avantFiabilite: boolean;
    fiableDepuis: string;
    etapes: EtapeFunnel[];
    parPlan: { plan: string; visiteurs: number; aboutis: number }[];
  };
  ecrans: {
    fenetreJours: number;
    /** Les plus consultés, toutes entreprises confondues. */
    top: { application: string; ecran: string; vues: number; entreprises: number }[];
    /** Applications ouvertes par aucune entreprise sur la période. */
    jamaisOuvertes: string[];
  };
}

/** Applications vendues. Sert à repérer celles que personne n'ouvre. */
const APPLICATIONS = ["erp", "rh", "gantt", "sessions", "crm", "marketseek", "growth", "os"] as const;

export async function chargerMesureProduit(
  fenetreJours = 30,
  // Donnée par les essais seulement : sans elle, la borne ne se vérifierait
  // qu'un jour sur deux, selon la date à laquelle on la rejoue.
  fiableDepuis: string = MESURE_FIABLE_DEPUIS,
): Promise<MesureProduit> {
  if (!isAdminDbConfigured()) {
    throw new Error("DATABASE_URL_ADMIN absent : la mesure lit toutes les entreprises.");
  }

  // `withAdminRead` : rôle de lecture globale, en BYPASSRLS. La mesure porte
  // par nature sur TOUTES les entreprises — c'est le seul chemin du produit
  // qui en a le droit, avec le tableau de bord d'exploitation.
  return withAdminRead(async (tx) => {

  // ── Tunnel ───────────────────────────────────────────────────────────────
  //
  // UNE lecture pour tout l'entonnoir : chaque compte est un `FILTER` sur les
  // mêmes lignes, donc ils sont cohérents entre eux par construction.
  const { rows: comptes } = await tx.query<Record<string, string>>(
    `SELECT count(*)::text                                                            AS visiteurs,
            count(*) FILTER (WHERE abouti)::text                                      AS aboutis,
            count(*) FILTER (WHERE adresse_envoyee OR fournisseur_tente IS NOT NULL
                                OR via IS NOT NULL OR etape_max >= 1)::text           AS essais,
            -- Le chemin de l'adresse : ceux qui n'ont PAS pris un fournisseur.
            count(*) FILTER (WHERE via IS NULL AND (adresse_envoyee OR etape_max >= 1))::text AS email_envoyees,
            count(*) FILTER (WHERE via IS NULL AND etape_max >= 1)::text               AS email_code,
            count(*) FILTER (WHERE via IS NULL AND etape_max >= 2)::text               AS email_valide,
            count(*) FILTER (WHERE via IS NULL AND abouti)::text                       AS email_aboutis,
            -- Le chemin du fournisseur : le bouton, puis le retour (\`via\`).
            count(*) FILTER (WHERE fournisseur_tente IS NOT NULL OR via IS NOT NULL)::text AS four_cliques,
            count(*) FILTER (WHERE via IS NOT NULL)::text                              AS four_revenus,
            count(*) FILTER (WHERE via IS NOT NULL AND abouti)::text                   AS four_aboutis,
            -- Atteint, écran par écran (cumulatif) : gardé pour mémoire.
            count(*) FILTER (WHERE etape_max >= 1)::text                               AS etape_1,
            count(*) FILTER (WHERE etape_max >= 2)::text                               AS etape_2
       FROM parcours_inscription
      WHERE created_at > now() - ($1 || ' days')::interval`,
    [String(fenetreJours)],
  );
  const c = (cle: string) => Number(comptes[0]?.[cle] ?? 0) || 0;

  const { rows: parPlan } = await tx.query<{
    plan: string | null;
    visiteurs: string;
    aboutis: string;
  }>(
    `SELECT plan_choisi AS plan,
            count(*)::text AS visiteurs,
            count(*) FILTER (WHERE abouti)::text AS aboutis
       FROM parcours_inscription
      WHERE created_at > now() - ($1 || ' days')::interval
        AND plan_choisi IS NOT NULL
      GROUP BY plan_choisi
      ORDER BY count(*) DESC`,
    [String(fenetreJours)],
  );

  // ── Les refus, du plus fréquent au plus rare ─────────────────────────────
  const { rows: refusRows } = await tx.query<{ etape: EtapeDeRefus; motif: string; n: string }>(
    `SELECT etape, motif, sum(n)::text AS n
       FROM inscription_refus
      WHERE jour > current_date - $1::integer
      GROUP BY etape, motif
      ORDER BY sum(n) DESC, etape, motif
      LIMIT 30`,
    [fenetreJours],
  );

  // ── D'où l'on vient, et ce que cela devient ──────────────────────────────
  //
  // Deux tables, une par question : les visites ARRIVÉES sur le site (un
  // compteur par jour), et les ouvertures de l'inscription (une ligne par
  // visite, qui porte la provenance de son arrivée).
  const { rows: sourceRows } = await tx.query<{ source: string; visites: string; ouvertures: string; inscriptions: string }>(
    `WITH arrivees AS (
       SELECT source, sum(visites) AS visites
         FROM audience_sources
        WHERE jour > current_date - $1::integer
        GROUP BY source
     ), parcours AS (
       SELECT source, count(*) AS ouvertures, count(*) FILTER (WHERE abouti) AS inscriptions
         FROM parcours_inscription
        WHERE created_at > now() - ($1 || ' days')::interval AND source IS NOT NULL
        GROUP BY source
     )
     SELECT coalesce(a.source, p.source)        AS source,
            coalesce(a.visites, 0)::text        AS visites,
            coalesce(p.ouvertures, 0)::text     AS ouvertures,
            coalesce(p.inscriptions, 0)::text   AS inscriptions
       FROM arrivees a FULL JOIN parcours p ON p.source = a.source
      ORDER BY coalesce(a.visites, 0) DESC, coalesce(p.ouvertures, 0) DESC, 1
      LIMIT 25`,
    [fenetreJours],
  );

  const { rows: bornes } = await tx.query<{ avant: boolean }>(
    `SELECT (current_date - $1::integer) < $2::date AS avant`,
    [fenetreJours, fiableDepuis],
  );

  const visiteurs = c("visiteurs");
  const aboutis = c("aboutis");
  const essais = c("essais");

  // `atteint` est CUMULATIF : qui atteint l'étape 2 est passé par la 1 — ou l'a
  // SAUTÉE en revenant d'un fournisseur. C'est pourquoi l'écran lit désormais
  // les deux chemins séparément ; ces trois lignes restent pour mémoire.
  const atteints = [visiteurs, c("etape_1"), c("etape_2")];
  const etapes: EtapeFunnel[] = ETAPES_INSCRIPTION.map((e, i) => {
    const ici = atteints[i] ?? 0;
    const suivant = atteints[i + 1] ?? aboutis;
    return {
      numero: e.numero,
      libelle: e.libelle,
      atteint: ici,
      abandonPct: ici > 0 ? Math.round(((ici - suivant) / ici) * 100) : 0,
    };
  });

  // ── Écrans ───────────────────────────────────────────────────────────────
  const { rows: top } = await tx.query<{
    application: string;
    ecran: string;
    vues: string;
    entreprises: string;
  }>(
    `SELECT application, ecran,
            sum(vues)::text AS vues,
            count(DISTINCT tenant_id)::text AS entreprises
       FROM vues_ecrans
      WHERE jour > current_date - $1::integer
      GROUP BY application, ecran
      ORDER BY sum(vues) DESC
      LIMIT 20`,
    [fenetreJours],
  );

  const { rows: appsVues } = await tx.query<{ application: string }>(
    `SELECT DISTINCT application FROM vues_ecrans
      WHERE jour > current_date - $1::integer`,
    [fenetreJours],
  );
  const ouvertes = new Set(appsVues.map((a) => a.application));

  return {
    funnel: {
      fenetreJours,
      visiteurs,
      essais,
      aboutis,
      tauxConversionPct: visiteurs > 0 ? Math.round((aboutis / visiteurs) * 100) : 0,
      tauxDesEssaisPct: essais > 0 ? Math.round((aboutis / essais) * 100) : 0,
      parEmail: {
        engages: c("email_envoyees"),
        marches: [
          { libelle: "Code envoyé", atteint: c("email_code") },
          { libelle: "Code validé", atteint: c("email_valide") },
        ],
        aboutis: c("email_aboutis"),
      },
      parFournisseur: {
        engages: c("four_cliques"),
        marches: [{ libelle: "Revenus du fournisseur", atteint: c("four_revenus") }],
        aboutis: c("four_aboutis"),
      },
      refus: refusRows.map((r) => ({
        etape: r.etape,
        motif: r.motif,
        libelle: LIBELLES_REFUS[r.motif] ?? r.motif,
        n: Number(r.n),
      })),
      sources: sourceRows.map((s) => ({
        source: s.source,
        libelle: libelleDeSource(s.source),
        visites: Number(s.visites),
        ouvertures: Number(s.ouvertures),
        inscriptions: Number(s.inscriptions),
      })),
      avantFiabilite: bornes[0]?.avant === true,
      fiableDepuis,
      etapes,
      parPlan: parPlan.map((p) => ({
        plan: p.plan ?? "—",
        visiteurs: Number(p.visiteurs),
        aboutis: Number(p.aboutis),
      })),
    },
    ecrans: {
      fenetreJours,
      top: top.map((t) => ({
        application: t.application,
        ecran: t.ecran,
        vues: Number(t.vues),
        entreprises: Number(t.entreprises),
      })),
      jamaisOuvertes: APPLICATIONS.filter((a) => !ouvertes.has(a)),
    },
    };
  });
}

// ── Écriture ────────────────────────────────────────────────────────────────

/**
 * Enregistre l'avancement d'une inscription.
 *
 * `etape_max` ne recule jamais : `GREATEST` garde le plus loin atteint. Sans
 * cela, un visiteur qui revient corriger son adresse à l'étape 2 serait compté
 * comme abandonnant là — et le tunnel accuserait l'étape la plus consultée au
 * lieu de la plus bloquante.
 */
export async function noterEtapeInscription(params: {
  jeton: string;
  etape: number;
  plan?: string | null;
  via?: string | null;
  abouti?: boolean;
  /** La personne a cliqué « Continuer » avec une adresse. */
  adresseEnvoyee?: boolean;
  /** Elle a cliqué le bouton d'un fournisseur. */
  fournisseur?: "google" | "microsoft" | null;
  /** D'où venait sa visite — déjà rangée par `sourceDeLaVisite`. */
  source?: string | null;
}): Promise<void> {
  await withoutTenant((tx) =>
    tx.query(
      `INSERT INTO parcours_inscription (jeton, etape_max, plan_choisi, via, abouti, adresse_envoyee, fournisseur_tente, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (jeton) DO UPDATE
         SET etape_max   = GREATEST(parcours_inscription.etape_max, EXCLUDED.etape_max),
             plan_choisi = COALESCE(EXCLUDED.plan_choisi, parcours_inscription.plan_choisi),
             via         = COALESCE(EXCLUDED.via, parcours_inscription.via),
             abouti      = parcours_inscription.abouti OR EXCLUDED.abouti,
             -- Ce qui a été tenté ne se « détente » pas : un appel suivant, qui
             -- ne le redit pas, ne doit pas l'effacer.
             adresse_envoyee   = parcours_inscription.adresse_envoyee OR EXCLUDED.adresse_envoyee,
             fournisseur_tente = COALESCE(parcours_inscription.fournisseur_tente, EXCLUDED.fournisseur_tente),
             -- La PREMIÈRE provenance reste : c'est elle qui a amené la personne.
             source      = COALESCE(parcours_inscription.source, EXCLUDED.source),
             updated_at  = now()`,
      [
        params.jeton,
        Math.max(0, Math.min(Math.floor(params.etape), 99)),
        params.plan ?? null,
        params.via ?? null,
        params.abouti ?? false,
        params.adresseEnvoyee ?? false,
        params.fournisseur ?? null,
        sourceRecevable(params.source) ? params.source : null,
      ],
    ),
  );
}

/**
 * Compte un refus rencontré pendant l'inscription.
 *
 * ── Un compteur, jamais un journal ──────────────────────────────────────────
 *
 * (jour, écran, motif) → un de plus. Ni l'adresse saisie, ni le jeton de
 * l'onglet : savoir que « adresse déjà utilisée » tombe souvent désigne quoi
 * corriger, savoir À QUI ne servirait à rien de bon.
 *
 * ── Ne lève JAMAIS ──────────────────────────────────────────────────────────
 *
 * Elle est appelée sur le chemin d'un refus que la personne attend : une
 * statistique perdue ne doit ni le retarder, ni le transformer en erreur.
 *
 * @param requete  quand elle est connue : nos propres visites (en-tête posé
 *                 par l'écran quand ce navigateur est marqué « interne ») et
 *                 les robots ne sont pas comptés.
 */
export async function noterRefusInscription(etape: EtapeDeRefus, motif: string, requete?: Request): Promise<void> {
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(motif)) return;
  if (requete) {
    if (requete.headers.get("x-nodeos-interne") === "1") return;
    if (estUnRobot(requete.headers.get("user-agent"))) return;
  }
  try {
    await withoutTenant((tx) =>
      tx.query(
        `INSERT INTO inscription_refus (jour, etape, motif, n)
         VALUES (current_date, $1, $2, 1)
         ON CONFLICT (jour, etape, motif) DO UPDATE SET n = inscription_refus.n + 1`,
        [etape, motif],
      ),
    );
  } catch (err) {
    console.error("[mesure] refus non compté.", err);
  }
}

/**
 * Le motif d'un refus de fournisseur, ramené à ce que l'écran d'exploitation
 * compte. `google_etat_invalide` et `microsoft_reponse_invalide` sont le même
 * fait pour qui cherche où l'inscription bloque : un retour qui n'a pas tenu.
 */
export function motifDeRefusFournisseur(motif: string): string {
  if (/_email_non_verifie$/.test(motif)) return "adresse_non_confirmee";
  if (/_compte_personnel$/.test(motif)) return "compte_personnel";
  if (/_indisponible$/.test(motif)) return "fournisseur_indisponible";
  return "retour_invalide";
}

/**
 * Compte une visite ARRIVÉE sur le site public par sa provenance.
 *
 * Le nombre de provenances distinctes par jour est borné ICI, dans la même
 * requête : au-delà, la visite est comptée sous « autre ». Sans cette borne, un
 * script qui inventerait un site d'origine par appel ferait grossir la table
 * sans limite.
 *
 * Ne lève jamais : même règle que le comptage des pages.
 */
export async function noterSourceDeVisite(source: string): Promise<void> {
  if (!sourceRecevable(source)) return;
  try {
    await withoutTenant((tx) =>
      tx.query(
        `INSERT INTO audience_sources (jour, source, visites)
         SELECT current_date,
                CASE
                  WHEN EXISTS (SELECT 1 FROM audience_sources WHERE jour = current_date AND source = $1) THEN $1
                  WHEN (SELECT count(*) FROM audience_sources WHERE jour = current_date) < $2 THEN $1
                  ELSE $3
                END,
                1
         ON CONFLICT (jour, source) DO UPDATE SET visites = audience_sources.visites + 1`,
        [source, PROVENANCES_PAR_JOUR, AUTRE],
      ),
    );
  } catch (err) {
    console.error("[mesure] provenance non comptée.", err);
  }
}

/**
 * Incrémente le compteur de vues d'un écran.
 *
 * Agrégé à l'écriture : une ligne par (tenant, jour, écran). Un journal
 * d'événements aurait grossi sans limite et aurait permis, lui, de reconstituer
 * les allées et venues de chaque salarié.
 */
export async function noterVueEcran(params: {
  tenantId: string;
  application: string;
  ecran: string;
}): Promise<void> {
  await withTenant(params.tenantId, (tx) =>
    tx.query(
      `INSERT INTO vues_ecrans (tenant_id, jour, application, ecran, vues)
       VALUES ($1, current_date, $2, $3, 1)
       ON CONFLICT (tenant_id, jour, application, ecran)
         DO UPDATE SET vues = vues_ecrans.vues + 1`,
      [params.tenantId, params.application.slice(0, 32), params.ecran.slice(0, 64)],
    ),
  );
}
