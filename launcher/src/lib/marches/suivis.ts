import "server-only";

import { withAdminRead } from "@/lib/db/admin";
import { withTenant } from "@/lib/db/tenant";
import { identifiantValide } from "@/lib/marches/annonce";
import { normaliserProfil, type ProfilMarches } from "@/lib/marches/profil";

/**
 * Ce qu'une entreprise a réglé et décidé (tables `marches_profils` et
 * `marches_suivis`, migrations 075 et 076).
 *
 * Aucune annonce n'est gardée : seulement son identifiant, ce que l'équipe en
 * a fait, le nom de l'affaire créée quand elle l'a suivie — et, depuis la
 * veille (076), les numéros des avis qui lui ont fait suite.
 */

export type EtatDeSuivi = "suivie" | "ecartee";

/** Ce qui est arrivé à un avis suivi : rectifié, annulé, attribué, relancé. */
export type MotifDeSuite = "rectifie" | "annule" | "resultat" | "relance";

export interface Suivi {
  etat: EtatDeSuivi;
  /** Le nom de l'affaire dans le CRM, pour une annonce suivie. */
  affaire: string | null;
  /** La dernière fois que la veille a vu l'avis bouger, et comment. Absent tant qu'il n'a pas bougé. */
  bouge?: { le: string; motif: MotifDeSuite };
}

/** Le profil que le Dirigeant a réglé, ou `null` s'il n'a rien réglé — le tri est alors déduit. */
export async function lireProfil(tenantId: string): Promise<ProfilMarches | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ descripteurs: number[]; departements: string[]; types: string[]; siege: string | null }>(
      `SELECT descripteurs, departements, types, siege FROM marches_profils WHERE tenant_id = $1`,
      [tenantId],
    );
    return rows[0] ? normaliserProfil(rows[0]) : null;
  });
}

/** Enregistre le profil réglé. Ce qui arrive est relu contre le référentiel avant d'être écrit. */
export async function enregistrerProfil(tenantId: string, brut: unknown): Promise<ProfilMarches> {
  const p = normaliserProfil(brut);
  await withTenant(tenantId, (tx) =>
    tx.query(
      `INSERT INTO marches_profils (tenant_id, descripteurs, departements, types, siege)
       VALUES ($1, $2::integer[], $3::text[], $4::text[], $5)
       ON CONFLICT (tenant_id) DO UPDATE
         SET descripteurs = EXCLUDED.descripteurs, departements = EXCLUDED.departements,
             types = EXCLUDED.types, siege = EXCLUDED.siege, modifie_le = now()`,
      [tenantId, p.descripteurs, p.departements, p.types, p.siege],
    ),
  );
  return p;
}

/** Retire le réglage : le tri redevient celui qu'on déduit. */
export async function oublierProfil(tenantId: string): Promise<void> {
  await withTenant(tenantId, (tx) => tx.query(`DELETE FROM marches_profils WHERE tenant_id = $1`, [tenantId]));
}

/** Tout ce que l'équipe a suivi ou écarté, par identifiant d'annonce. */
export async function lireSuivis(tenantId: string): Promise<Map<string, Suivi>> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ annonce: string; etat: EtatDeSuivi; affaire: string | null; bouge_le: Date | null; motif: MotifDeSuite | null }>(
      `SELECT annonce, etat, affaire, bouge_le, motif FROM marches_suivis WHERE tenant_id = $1`,
      [tenantId],
    );
    return new Map(rows.map((r) => [r.annonce, { etat: r.etat, affaire: r.affaire, ...(r.bouge_le && r.motif ? { bouge: { le: new Date(r.bouge_le).toISOString(), motif: r.motif } } : {}) }]));
  });
}

/**
 * Le marché dont une affaire est issue, ou `null` — pour que la fiche d'une
 * affaire mène à son dossier. Le nom de l'affaire vient de l'adresse de la
 * fiche : il est comparé, jamais interprété.
 */
export async function suiviDeLAffaire(tenantId: string, affaire: string): Promise<{ annonce: string; limite: string | null; bouge: Suivi["bouge"] | null } | null> {
  const nom = affaire.trim().slice(0, 140);
  if (!nom) return null;
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ annonce: string; limite: Date | null; bouge_le: Date | null; motif: MotifDeSuite | null }>(
      `SELECT annonce, limite, bouge_le, motif FROM marches_suivis WHERE tenant_id = $1 AND etat = 'suivie' AND affaire = $2 ORDER BY le DESC LIMIT 1`,
      [tenantId, nom],
    );
    const r = rows[0];
    return r ? { annonce: r.annonce, limite: r.limite ? new Date(r.limite).toISOString() : null, bouge: r.bouge_le && r.motif ? { le: new Date(r.bouge_le).toISOString(), motif: r.motif } : null } : null;
  });
}

export interface Decision {
  annonce: string;
  /** `null` : l'annonce redevient neutre. */
  etat: EtatDeSuivi | null;
  affaire?: string | null;
  limite?: string | null;
  /** Les suites déjà parues quand l'équipe suit le marché : la veille ne les lui annoncera pas (`suitesDejaLa`). */
  suites?: readonly string[];
}

/**
 * Pose, change ou retire la décision de l'équipe sur une annonce.
 *
 * ⚠️  Une annonce suivie ne redevient pas « écartée » par mégarde en perdant
 *     son affaire : le nom de l'affaire n'est gardé que pour l'état « suivie »,
 *     et c'est la base qui le refuse autrement (`marches_suivis_affaire`).
 */
export async function decider(tenantId: string, d: Decision): Promise<boolean> {
  if (!identifiantValide(d.annonce)) return false;
  const limite = d.limite && !Number.isNaN(Date.parse(d.limite)) ? new Date(d.limite).toISOString() : null;
  const affaire = d.etat === "suivie" && typeof d.affaire === "string" && d.affaire.trim() ? d.affaire.trim().slice(0, 140) : null;
  const suites = d.etat === "suivie" ? [...new Set((d.suites ?? []).filter(identifiantValide))].slice(-SUITES_GARDEES) : [];

  await withTenant(tenantId, async (tx) => {
    if (d.etat === null) {
      await tx.query(`DELETE FROM marches_suivis WHERE tenant_id = $1 AND annonce = $2`, [tenantId, d.annonce]);
      return;
    }
    await tx.query(
      `INSERT INTO marches_suivis (tenant_id, annonce, etat, affaire, limite, suites)
       VALUES ($1, $2, $3, $4, $5, $6::text[])
       ON CONFLICT (tenant_id, annonce) DO UPDATE
         SET etat = EXCLUDED.etat, affaire = EXCLUDED.affaire,
             limite = COALESCE(EXCLUDED.limite, marches_suivis.limite), le = now(),
             -- Ce que la veille a déjà retenu n'est pas oublié par un second « Suivre » qui n'a rien pu lire.
             suites = CASE WHEN cardinality(EXCLUDED.suites) > 0 THEN EXCLUDED.suites ELSE marches_suivis.suites END`,
      [tenantId, d.annonce, d.etat, affaire, limite, suites],
    );
  });
  return true;
}

/* ────────────────────────── La veille (migration 076) ────────────────────────── */

/** Soixante suites par avis : la borne de la base (`marches_suivis_suites`). Un avis en compte rarement plus de trois. */
const SUITES_GARDEES = 60;

/** Cent vingt jours après la date limite : le temps que le résultat paraisse. Au-delà, on ne regarde plus. */
export const JOURS_DE_VEILLE = 120;

/** Un avis suivi, tel que la veille le lit. */
export interface SuiviVeille {
  annonce: string;
  affaire: string;
  /** La date limite en vigueur (ISO), ou `null` quand l'avis n'en portait pas. */
  limite: string | null;
  /** Les numéros des suites dont on a déjà tenu compte. */
  suites: string[];
  /** Quand l'équipe l'a suivi (ISO). */
  le: string;
}

/**
 * Les entreprises qui suivent au moins un marché — la seule lecture en travers
 * de la veille. Deux colonnes, dont aucune ne dit quel marché ni pour qui.
 */
export async function espacesQuiSuivent(): Promise<string[]> {
  const { rows } = await withAdminRead((tx) => tx.query<{ tenant_id: string }>(`SELECT DISTINCT tenant_id FROM marches_suivis WHERE etat = 'suivie'`));
  return rows.map((r) => r.tenant_id);
}

/** Les avis suivis dont l'affaire existe et dont le marché n'est pas clos depuis trop longtemps. */
export async function suivisAVeiller(tenantId: string): Promise<SuiviVeille[]> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ annonce: string; affaire: string; limite: Date | null; suites: string[]; le: Date }>(
      `SELECT annonce, affaire, limite, suites, le FROM marches_suivis
        WHERE tenant_id = $1 AND etat = 'suivie' AND affaire IS NOT NULL
          AND COALESCE(limite, le) > now() - make_interval(days => $2)
        ORDER BY le DESC LIMIT 200`,
      [tenantId, JOURS_DE_VEILLE],
    );
    return rows.map((r) => ({ annonce: r.annonce, affaire: r.affaire, limite: r.limite ? new Date(r.limite).toISOString() : null, suites: r.suites ?? [], le: new Date(r.le).toISOString() }));
  });
}

/**
 * Ce que la veille retient d'une passe sur un avis suivi : les suites dont elle
 * a tenu compte, la date limite en vigueur si elle a changé, et — quand il y a
 * quelque chose à dire à l'équipe — ce qui a bougé.
 *
 * ⚠️  La ligne n'est touchée que si elle est TOUJOURS suivie : une annonce
 *     écartée entre-temps ne redevient pas « suivie » parce qu'elle a bougé.
 */
export async function noterLesSuites(tenantId: string, annonce: string, n: { suites: readonly string[]; limite?: string | null; motif?: MotifDeSuite | null }): Promise<void> {
  if (!identifiantValide(annonce)) return;
  const suites = [...new Set(n.suites.filter(identifiantValide))].slice(-SUITES_GARDEES);
  const limite = n.limite && !Number.isNaN(Date.parse(n.limite)) ? new Date(n.limite).toISOString() : null;
  await withTenant(tenantId, (tx) =>
    tx.query(
      `UPDATE marches_suivis
          SET suites = $3::text[],
              limite = COALESCE($4::timestamptz, limite),
              bouge_le = CASE WHEN $5::text IS NULL THEN bouge_le ELSE now() END,
              motif = COALESCE($5, motif)
        WHERE tenant_id = $1 AND annonce = $2 AND etat = 'suivie'`,
      [tenantId, annonce, suites, limite, n.motif ?? null],
    ),
  );
}

/* ───────────────────── Ce qu'une personne a déjà vu ───────────────────── */

/** Six cents numéros : deux listes pleines. Au-delà, les plus anciens sortent. */
const VUES_GARDEES = 600;
const parNumero = (a: string, b: string): number => b.localeCompare(a, "fr", { numeric: true });

export interface Vus {
  /** Les numéros des avis que la personne avait sous les yeux à sa dernière visite. */
  vues: Set<string>;
  /** L'heure de cette visite (ISO) ; `null` si elle n'est jamais venue. */
  vuLe: string | null;
}

export async function lireVus(tenantId: string, userId: string): Promise<Vus> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ vues: string[]; vu_le: Date }>(`SELECT vues, vu_le FROM marches_vus WHERE tenant_id = $1 AND user_id = $2`, [tenantId, userId]);
    return rows[0] ? { vues: new Set(rows[0].vues ?? []), vuLe: new Date(rows[0].vu_le).toISOString() } : { vues: new Set<string>(), vuLe: null };
  });
}

/**
 * La personne vient de voir ces avis : on s'en souvient, avec ceux d'avant —
 * un marché sorti de la liste puis revenu (repêché) n'est pas « nouveau ».
 */
export async function marquerVus(tenantId: string, userId: string, ids: readonly string[], deja: ReadonlySet<string> = new Set()): Promise<void> {
  const vues = [...new Set([...ids, ...deja].filter(identifiantValide))].sort(parNumero).slice(0, VUES_GARDEES);
  await withTenant(tenantId, (tx) =>
    tx.query(
      `INSERT INTO marches_vus (tenant_id, user_id, vues, vu_le) VALUES ($1, $2, $3::text[], now())
       ON CONFLICT (user_id) DO UPDATE SET vues = EXCLUDED.vues, vu_le = now()
         WHERE marches_vus.tenant_id = EXCLUDED.tenant_id`,
      [tenantId, userId, vues],
    ),
  );
}
