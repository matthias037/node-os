import "server-only";

import { randomBytes } from "node:crypto";
import { withoutTenant } from "@/lib/db/tenant";

/**
 * La liste de diffusion de l'éditeur.
 *
 * ── Pourquoi elle ne vit pas sous la RLS ────────────────────────────────────
 *
 * Toutes les autres tables du produit appartiennent à une entreprise cliente et
 * portent `tenant_id`. Celle-ci n'appartient à personne d'autre qu'à l'éditeur :
 * ce sont des prospects, des visiteurs du site public, des gens qui n'ont pas de
 * compte. Y coller une politique par tenant n'aurait aucun sens — il n'y a pas
 * de tenant à comparer.
 *
 * La contrepartie est que TOUT accès passe par `requireSuperAdmin`, sauf les
 * deux gestes publics : s'inscrire, et se désinscrire.
 *
 * ── Le jeton est la seule clé de la désinscription ──────────────────────────
 *
 * ⚠️  Un lien de désinscription doit fonctionner SANS compte et SANS mot de
 *     passe. C'est une obligation, pas une commodité : le retrait du
 *     consentement doit être aussi simple que son recueil.
 *
 *     Le jeton ne donne accès à rien d'autre. Il ne permet pas de lire
 *     l'adresse, ni de savoir si elle est inscrite — seulement de la
 *     désinscrire. Un jeton inconnu répond exactement comme un jeton valide.
 */

export interface Abonne {
  id: string;
  email: string;
  consentementLe: string;
  source: string;
  desinscritLe: string | null;
}

export interface EtatListe {
  actifs: number;
  desinscrits: number;
  dernierAjout: string | null;
}

/** Jeton de désinscription : 43 caractères, imprévisible. */
function nouveauJeton(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Inscrit une adresse, ou réactive une désinscription.
 *
 * ── Ce que cette fonction ne dit JAMAIS à l'appelant ────────────────────────
 *
 * ⚠️  Elle rend `true` dans tous les cas de succès, sans distinguer « nouvelle
 *     inscription » de « déjà inscrit ». Répondre différemment ferait de ce
 *     formulaire public un ORACLE : n'importe qui pourrait vérifier si une
 *     adresse donnée figure dans notre liste, ce qui est en soi une divulgation.
 *
 * ── Une réinscription remet le compteur de consentement à zéro ──────────────
 *
 * Quelqu'un qui s'était désinscrit puis revient donne un consentement NEUF. La
 * date, la source et l'adresse IP sont donc réécrites : c'est ce nouveau
 * consentement qu'il faudrait produire en cas de contestation, pas l'ancien.
 * Le jeton, lui, est régénéré — l'ancien lien de désinscription a pu être
 * transféré, archivé ou indexé.
 */
export async function inscrire(params: {
  email: string;
  source: string;
  ip: string | null;
}): Promise<boolean> {
  const email = params.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) return false;

  await withoutTenant(async (tx) => {
    await tx.query(
      `INSERT INTO newsletter_abonnes (email, jeton, source, consentement_ip)
       VALUES ($1, $2, $3, $4::inet)
       ON CONFLICT (LOWER(email)) DO UPDATE
         SET desinscrit_le   = NULL,
             consentement_le = now(),
             source          = EXCLUDED.source,
             consentement_ip = EXCLUDED.consentement_ip,
             jeton           = EXCLUDED.jeton`,
      [email, nouveauJeton(), params.source.slice(0, 40), params.ip],
    );
  });
  return true;
}

/**
 * Désinscrit par jeton. Rend `true` même pour un jeton inconnu.
 *
 * ⚠️  L'indifférenciation est délibérée. Un jeton inconnu qui répondrait
 *     « introuvable » permettrait de tester des jetons ; et surtout, la personne
 *     qui clique sur un lien périmé doit voir « c'est fait », pas une erreur qui
 *     lui laisse croire qu'elle recevra encore des messages.
 *
 * La ligne n'est PAS supprimée, elle est datée. Supprimer ferait perdre la
 * preuve de l'opposition, et un ré-import du même fichier réinscrirait la
 * personne sans que rien ne l'en empêche.
 */
export async function desinscrire(jeton: string): Promise<boolean> {
  if (!jeton || jeton.length > 64) return true;
  await withoutTenant(async (tx) => {
    await tx.query(
      `UPDATE newsletter_abonnes
          SET desinscrit_le = now()
        WHERE jeton = $1 AND desinscrit_le IS NULL`,
      [jeton],
    );
  });
  return true;
}

/** Compteurs de la liste, pour l'écran d'exploitation. */
export async function etatListe(): Promise<EtatListe> {
  return withoutTenant(async (tx) => {
    const { rows } = await tx.query<{
      actifs: string;
      desinscrits: string;
      dernier: Date | null;
    }>(
      `SELECT count(*) FILTER (WHERE desinscrit_le IS NULL)     AS actifs,
              count(*) FILTER (WHERE desinscrit_le IS NOT NULL) AS desinscrits,
              max(created_at) FILTER (WHERE desinscrit_le IS NULL) AS dernier
         FROM newsletter_abonnes`,
    );
    const l = rows[0];
    return {
      actifs: Number(l?.actifs ?? 0),
      desinscrits: Number(l?.desinscrits ?? 0),
      dernierAjout: l?.dernier ? l.dernier.toISOString() : null,
    };
  });
}

/** Ce qu'une campagne a déjà touché, et ce qu'il lui reste. */
export interface AvancementCampagne {
  campagne: string;
  restants: number;
  envoyes: number;
  echecs: number;
}

export async function avancement(
  campagne: string,
  /**
   * Public de la campagne. Sans lui, « restants » comptait toute la table.
   *
   * ⚠️  L'écran s'en sert pour décider s'il rappelle la route. Un « restants »
   *     calculé sur une population plus large que celle qu'on sert ne descend
   *     jamais à zéro : l'écran rappelle indéfiniment, et chaque appel est
   *     facturé en envoi SMTP pour ne servir personne.
   */
  adresses?: string[],
): Promise<AvancementCampagne> {
  return withoutTenant(async (tx) => {
    const { rows } = await tx.query<{
      restants: string;
      envoyes: string;
      echecs: string;
    }>(
      `SELECT
         (SELECT count(*) FROM newsletter_abonnes a
           WHERE a.desinscrit_le IS NULL
             -- Sans public fourni ($2 nul), on retombe sur toute la table :
             -- l'ancien comportement. Le passer est la regle ; ne pas le passer
             -- reste possible pour une simple relecture d'avancement.
             AND ($2::text[] IS NULL OR lower(a.email) = ANY($2::text[]))
             AND NOT EXISTS (SELECT 1 FROM newsletter_envois e
                              WHERE e.campagne = $1 AND e.abonne_id = a.id)) AS restants,
         (SELECT count(*) FROM newsletter_envois WHERE campagne = $1 AND echec IS NULL) AS envoyes,
         (SELECT count(*) FROM newsletter_envois WHERE campagne = $1 AND echec IS NOT NULL) AS echecs`,
      [campagne, adresses ?? null],
    );
    const l = rows[0];
    return {
      campagne,
      restants: Number(l?.restants ?? 0),
      envoyes: Number(l?.envoyes ?? 0),
      echecs: Number(l?.echecs ?? 0),
    };
  });
}

/**
 * Le prochain lot à servir, et sa réservation.
 *
 * ── Pourquoi la réservation précède l'envoi ─────────────────────────────────
 *
 * ⚠️  `INSERT … ON CONFLICT DO NOTHING` avant d'expédier : c'est ce qui rend
 *     l'envoi REPRENABLE et non répétable. Un envoi SMTP prend une à deux
 *     secondes par message ; cinquante destinataires occupent la requête une
 *     minute et demie, et l'onglet peut se fermer, le proxy couper, le
 *     conteneur redémarrer.
 *
 *     En réservant d'abord, une reprise ne reprend QUE ce qui n'a pas été
 *     servi. En réservant après, une coupure au mauvais moment réexpédierait à
 *     tous ceux du lot en cours — le défaut le plus visible et le moins
 *     pardonné d'une liste de diffusion.
 *
 *     Le prix : un message perdu si le processus meurt entre la réservation et
 *     l'expédition. Sur une lettre d'information, c'est le bon compromis.
 */
export async function reserverLot(
  campagne: string,
  taille: number,
  /**
   * Adresses du public visé, déjà matérialisées et purgées des opposés.
   *
   * ⚠️  OBLIGATOIRE. Sans restriction, un envoi destiné aux seuls Dirigeants
   *     partirait à toute la table — inscrits du site public compris. Et comme
   *     `newsletter_envois` marque chaque destinataire servi, l'erreur ne serait
   *     pas rattrapable : ceux qui ont reçu à tort ne peuvent pas « ne plus
   *     avoir reçu ».
   *
   *     Voir `materialiser` dans `public-cible.ts`, qui produit cette liste.
   */
  adresses: string[],
): Promise<{ id: string; email: string; jeton: string }[]> {
  // Une liste vide ne doit PAS être interprétée comme « pas de filtre ». C'est
  // l'exacte confusion qui ferait tout partir à tout le monde.
  if (adresses.length === 0) return [];

  return withoutTenant(async (tx) => {
    const { rows } = await tx.query<{ id: string; email: string; jeton: string }>(
      `WITH candidats AS (
         SELECT a.id, a.email, a.jeton
           FROM newsletter_abonnes a
          WHERE a.desinscrit_le IS NULL
            AND lower(a.email) = ANY($3::text[])
            AND NOT EXISTS (SELECT 1 FROM newsletter_envois e
                             WHERE e.campagne = $1 AND e.abonne_id = a.id)
          ORDER BY a.created_at
          LIMIT $2
       ), reserves AS (
         INSERT INTO newsletter_envois (campagne, abonne_id)
         SELECT $1, id FROM candidats
         ON CONFLICT (campagne, abonne_id) DO NOTHING
         RETURNING abonne_id
       )
       SELECT c.id, c.email, c.jeton
         FROM candidats c JOIN reserves r ON r.abonne_id = c.id`,
      [campagne, taille, adresses],
    );
    return rows;
  });
}

/** Consigne un échec d'expédition sur une réservation déjà posée. */
export async function marquerEchec(
  campagne: string,
  abonneId: string,
  motif: string,
): Promise<void> {
  await withoutTenant(async (tx) => {
    await tx.query(
      `UPDATE newsletter_envois SET echec = $3
        WHERE campagne = $1 AND abonne_id = $2`,
      [campagne, abonneId, motif.slice(0, 300)],
    );
  });
}
