import "server-only";

import { randomBytes } from "node:crypto";

import { withTenant, withoutTenant } from "@/lib/db/tenant";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";
import { frappeBaseUrl } from "@/lib/frappe-base-url";

/**
 * Passage d'identité : de l'adresse principale au sous-domaine du client.
 *
 * ── Le trajet complet ───────────────────────────────────────────────────────
 *
 *   1. Google revient sur `app.node-os.fr` avec un e-mail VÉRIFIÉ ;
 *   2. on retrouve le tenant de cet e-mail (`user_directory`, hors RLS) ;
 *   3. on demande au module `nodeos_sso` d'ouvrir une session sur le site du
 *      client — appel serveur à serveur, avec la clé de service DE CE SITE ;
 *   4. on range le `sid` obtenu derrière un ticket à usage unique ;
 *   5. on redirige le navigateur vers `client.node-os.fr/api/auth/google/finish`,
 *      qui échange le ticket contre le cookie.
 *
 * L'étape 4 existe parce qu'un `sid` dans une URL fuiterait par l'historique,
 * l'en-tête `Referer` et les journaux du proxy. Voir la migration 020.
 */

/** Durée de vie d'un ticket. Doit rester alignée sur la migration 020. */
const TICKET_TTL_S = 60;

export interface IdentiteResolue {
  tenantId: string;
  frappeSite: string;
  tenantName: string;
  userId: string;
}

/**
 * Tenant d'un e-mail, ou `null` s'il n'a pas de compte.
 *
 * Lecture HORS RLS : à ce stade aucun tenant n'est établi — c'est justement ce
 * qu'on cherche. `user_directory` ne contient que des identifiants, jamais de
 * donnée métier (cf. migration 003).
 */
export async function identitePour(email: string): Promise<IdentiteResolue | null> {
  const normalise = email.trim().toLowerCase();
  if (!normalise) return null;

  // ── ⚠️  DEUX REQUÊTES, ET C'EST OBLIGATOIRE ──────────────────────────────
  //
  // `tenants` porte la sécurité par ligne FORCÉE : `id = app_current_tenant()`.
  // Une seule requête qui joindrait `tenants` sans contexte de tenant ne rend
  // AUCUNE ligne — pas une erreur, zéro ligne. C'est ce que faisait ce code :
  // toute connexion par compte Google finissait en « compte inconnu », pour
  // tout le monde, alors que l'annuaire contenait bien l'adresse. Mesuré en
  // production le 7 septembre 2026 avec le rôle `nodeos_app`.
  //
  // L'annuaire, lui, n'a pas de RLS : c'est sa raison d'être, retrouver un
  // tenant à partir d'une adresse. On le lit d'abord, puis on ouvre le
  // contexte du tenant trouvé pour lire le reste — le même enchaînement que la
  // connexion par mot de passe (`api/auth/login`), qui fonctionne depuis
  // toujours.
  //
  // ⚠️  NE PAS « corriger » en passant par le rôle d'exploitation : la RLS
  //     n'est pas l'obstacle ici, elle est respectée par cet enchaînement.
  const annuaire = await withoutTenant((tx) =>
    tx.query<{ tenant_id: string; user_id: string }>(
      `SELECT tenant_id, user_id FROM user_directory WHERE lower(email) = $1 LIMIT 1`,
      [normalise],
    ),
  );

  const inscrit = annuaire.rows[0];
  if (!inscrit) return null;

  const espace = await withTenant(inscrit.tenant_id, (tx) =>
    tx.query<{ frappe_site: string | null; tenant_name: string }>(
      `SELECT frappe_site, name AS tenant_name FROM tenants WHERE id = $1`,
      [inscrit.tenant_id],
    ),
  );

  const t = espace.rows[0];
  // Sans site, il n'y a nulle part où ouvrir la session : l'espace est encore
  // en cours de création.
  if (!t || !t.frappe_site) return null;

  return {
    tenantId: inscrit.tenant_id,
    frappeSite: t.frappe_site,
    tenantName: t.tenant_name,
    userId: inscrit.user_id,
  };
}

export class SsoError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "SsoError";
    this.code = code;
  }
}

/**
 * Demande au site du client d'ouvrir une session pour cet e-mail.
 *
 * ⚠️  C'est le seul appel du produit qui ouvre une session sans mot de passe.
 *     Il n'est légitime que parce que l'e-mail a été vérifié par Google JUSTE
 *     AVANT, dans le même trajet. Ne jamais l'appeler depuis un chemin où
 *     l'e-mail viendrait d'une requête.
 */
export async function ouvrirSessionFrappe(
  identite: IdentiteResolue,
  email: string,
): Promise<{ sid: string; fullName: string | null }> {
  const base = frappeBaseUrl();
  if (!base) throw new SsoError("frappe_absent", "Frappe injoignable.");

  const cible = await resolveTenantTarget(identite.tenantId);
  if (!cible.apiKey || !cible.apiSecret) {
    throw new SsoError(
      "cle_absente",
      `Aucune clé de service pour ${identite.frappeSite}.`,
    );
  }

  const reponse = await fetch(`${base}/api/method/nodeos_sso.api.ouvrir_session`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `token ${cible.apiKey}:${cible.apiSecret}`,
      // Indispensable : c'est cet en-tête qui désigne le site, l'appel partant
      // du conteneur et non d'un sous-domaine.
      "X-Frappe-Site-Name": identite.frappeSite,
    },
    body: JSON.stringify({ email }),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });

  const corps = (await reponse.json().catch(() => null)) as {
    message?: { ok?: boolean; sid?: string; full_name?: string; error?: string };
  } | null;

  const m = corps?.message;
  if (!reponse.ok || !m?.ok || !m.sid) {
    throw new SsoError(
      m?.error ?? "session_refusee",
      `Ouverture de session refusée (${reponse.status}).`,
    );
  }

  return { sid: m.sid, fullName: m.full_name ?? null };
}

/** Range un `sid` derrière un ticket à usage unique et renvoie le ticket. */
export async function creerTicket(params: {
  tenantId: string;
  frappeSite: string;
  sid: string;
  email: string;
}): Promise<string> {
  const ticket = randomBytes(32).toString("base64url");

  await withoutTenant((tx) =>
    tx.query(
      `INSERT INTO sso_tickets (ticket, tenant_id, frappe_site, sid, email, expire_le)
       VALUES ($1, $2, $3, $4, $5, now() + ($6 || ' seconds')::interval)`,
      [
        ticket,
        params.tenantId,
        params.frappeSite,
        params.sid,
        params.email,
        String(TICKET_TTL_S),
      ],
    ),
  );

  return ticket;
}

/**
 * Échange un ticket contre son `sid`, et le détruit.
 *
 * La suppression fait partie de la MÊME requête que la lecture (`DELETE …
 * RETURNING`) : deux requêtes laisseraient une fenêtre où un ticket rejoué
 * ouvrirait deux sessions.
 */
export async function consommerTicket(
  ticket: string,
): Promise<{ sid: string; frappeSite: string; email: string } | null> {
  if (!ticket) return null;

  const lignes = await withoutTenant((tx) =>
    tx.query<{ sid: string; frappe_site: string; email: string }>(
      `DELETE FROM sso_tickets
        WHERE ticket = $1 AND expire_le > now()
        RETURNING sid, frappe_site, email`,
      [ticket],
    ),
  );

  const l = lignes.rows[0];
  return l ? { sid: l.sid, frappeSite: l.frappe_site, email: l.email } : null;
}

/**
 * Purge des tickets périmés.
 *
 * Appelée à chaque création plutôt que par une tâche de fond : le volume est
 * minuscule (un ticket par connexion, durée de vie d'une minute), et une tâche
 * planifiée de plus serait un service à surveiller pour rien.
 */
export async function purgerTickets(): Promise<void> {
  await withoutTenant((tx) =>
    tx.query(`DELETE FROM sso_tickets WHERE expire_le < now() - interval '5 minutes'`),
  );
}
