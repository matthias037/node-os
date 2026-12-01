import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { withTenant, withoutTenant } from "@/lib/db/tenant";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";
import { setFrappeUserPassword } from "@/lib/frappe-sync/frappe-writer";

/**
 * Réinitialisation de mot de passe.
 *
 * ── Où vit réellement le mot de passe ───────────────────────────────────────
 *
 * Pas ici. PostgreSQL porte les droits, Frappe porte l'identité : c'est lui qui
 * stocke l'empreinte du mot de passe et qui délivre les sessions. Réinitialiser
 * revient donc à écrire `new_password` sur le `User` Frappe du site du client.
 * Le launcher ne conserve à aucun moment le mot de passe.
 *
 * ── Ce que la table conserve, et ce qu'elle ne conserve pas ─────────────────
 *
 * Seulement l'empreinte SHA-256 du jeton. Le jeton en clair n'existe que dans
 * l'e-mail du destinataire. Une lecture de la base ne donne donc accès à aucun
 * compte — c'est la différence avec les invitations, dont le jeton ne vaut
 * qu'un siège vide.
 */

/** SHA-256 hexadécimal. Pas de sel : le jeton fait déjà 256 bits d'aléa. */
function empreinte(jeton: string): string {
  return createHash("sha256").update(jeton, "utf8").digest("hex");
}

export interface DemandeResolue {
  userId: string;
  tenantId: string;
  email: string;
  fullName: string;
  tenantName: string;
  /** Jeton EN CLAIR, à ne mettre que dans l'e-mail. */
  jeton: string;
  expireLe: Date;
}

/**
 * Crée un jeton pour l'adresse donnée, si un compte existe.
 *
 * Rend `null` quand l'adresse est inconnue — l'appelant doit alors répondre
 * EXACTEMENT comme en cas de succès. Une réponse différenciée transformerait
 * cette route en oracle : qui la sonde apprendrait quelles adresses ont un
 * compte chez nous, et pour quelle entreprise.
 */
export async function creerDemande(email: string): Promise<DemandeResolue | null> {
  const normalise = email.trim().toLowerCase();

  // `user_directory` est l'index d'amorçage e-mail → tenant. Il est hors RLS
  // précisément pour ce cas : personne n'est connecté ici.
  const annuaire = await withoutTenant((tx) =>
    tx.query<{ user_id: string; tenant_id: string }>(
      "SELECT user_id, tenant_id FROM user_directory WHERE email = $1",
      [normalise],
    ),
  );
  const trouve = annuaire.rows[0];
  if (!trouve) return null;

  const jeton = randomBytes(32).toString("base64url");

  return withTenant(trouve.tenant_id, async (tx) => {
    // Le compte peut avoir été désactivé depuis : on relit l'utilisateur plutôt
    // que de faire confiance à l'index.
    const utilisateur = await tx.query<{ full_name: string; email: string }>(
      "SELECT full_name, email FROM users WHERE id = $1",
      [trouve.user_id],
    );
    const u = utilisateur.rows[0];
    if (!u) return null;

    const societe = await tx.query<{ name: string; frappe_site: string | null }>(
      "SELECT name, frappe_site FROM tenants WHERE id = $1",
      [trouve.tenant_id],
    );

    // ── Espace pas encore provisionné : on n'émet pas de jeton ────────────────
    //
    // Le nouveau mot de passe est posé dans Frappe, sur le site du tenant. Sans
    // site, `resolveTenantTarget` refuse — mais bien plus loin, APRÈS que le
    // jeton a été consommé : la personne perdrait son lien contre une erreur
    // 500, et devrait tout recommencer.
    //
    // On rend `null`, exactement comme pour une adresse inconnue. L'appelant
    // répond donc la même chose dans les deux cas, et la propriété anti-oracle
    // décrite plus haut est préservée.
    if (!societe.rows[0]?.frappe_site) {
      console.warn(
        `[mot-de-passe] tenant ${trouve.tenant_id} sans site : demande ignorée.`,
      );
      return null;
    }

    // ── Un seul jeton valide à la fois ────────────────────────────────────────
    //
    // Les précédents sont supprimés. Sans cela, dix demandes successives
    // laisseraient dix clés du compte en circulation, chacune valable une
    // heure — et la personne qui clique sur le plus ancien e-mail réussirait.
    await tx.query("DELETE FROM password_resets WHERE user_id = $1", [trouve.user_id]);

    const insertion = await tx.query<{ expire_le: Date }>(
      `INSERT INTO password_resets (token_hash, user_id, tenant_id)
       VALUES ($1, $2, $3)
       RETURNING expire_le`,
      [empreinte(jeton), trouve.user_id, trouve.tenant_id],
    );

    return {
      userId: trouve.user_id,
      tenantId: trouve.tenant_id,
      email: u.email,
      fullName: u.full_name,
      tenantName: societe.rows[0]?.name ?? "votre espace",
      jeton,
      expireLe: insertion.rows[0].expire_le,
    };
  });
}

/** Jeton vérifié, sans être consommé. Sert à peupler l'écran de saisie. */
export interface JetonValide {
  userId: string;
  tenantId: string;
  email: string;
}

/**
 * Résout un jeton sans le consommer.
 *
 * Utilisé par l'écran de saisie pour dire tout de suite qu'un lien est périmé,
 * plutôt que d'attendre que la personne ait composé un mot de passe.
 */
export async function verifierJeton(jeton: string): Promise<JetonValide | null> {
  if (!jeton) return null;
  const { rows } = await withoutTenant((tx) =>
    tx.query<{ user_id: string; tenant_id: string }>(
      `SELECT user_id, tenant_id FROM password_resets
        WHERE token_hash = $1 AND expire_le > now()`,
      [empreinte(jeton)],
    ),
  );
  const ligne = rows[0];
  if (!ligne) return null;

  return withTenant(ligne.tenant_id, async (tx) => {
    const { rows: u } = await tx.query<{ email: string }>(
      "SELECT email FROM users WHERE id = $1",
      [ligne.user_id],
    );
    if (!u[0]) return null;
    return { userId: ligne.user_id, tenantId: ligne.tenant_id, email: u[0].email };
  });
}

export class JetonInvalideError extends Error {
  constructor() {
    super("Ce lien est expiré ou a déjà servi. Demandez-en un nouveau.");
    this.name = "JetonInvalideError";
  }
}

/**
 * Consomme le jeton et pose le nouveau mot de passe dans Frappe.
 *
 * ── L'ordre des opérations n'est pas indifférent ────────────────────────────
 *
 * Le jeton est consommé PAR UN `DELETE … RETURNING`, avant l'écriture chez
 * Frappe. C'est ce qui le rend réellement à usage unique : deux requêtes
 * simultanées portant le même jeton, une seule voit une ligne revenir — la
 * suppression et la lecture sont la même opération atomique.
 *
 * La contrepartie est assumée : si Frappe refuse ensuite, le jeton est perdu et
 * la personne doit en redemander un. C'est le bon sens du compromis — mieux
 * vaut une demande à refaire qu'un jeton rejouable.
 */
export async function appliquerNouveauMotDePasse(params: {
  jeton: string;
  motDePasse: string;
}): Promise<{ email: string; tenantId: string }> {
  const cible = await verifierJeton(params.jeton);
  if (!cible) throw new JetonInvalideError();

  const consomme = await withTenant(cible.tenantId, async (tx) => {
    const { rows } = await tx.query<{ user_id: string }>(
      `DELETE FROM password_resets
        WHERE token_hash = $1 AND expire_le > now()
        RETURNING user_id`,
      [empreinte(params.jeton)],
    );
    return rows[0] ?? null;
  });
  if (!consomme) throw new JetonInvalideError();

  const profil = await withTenant(cible.tenantId, async (tx) => {
    const { rows } = await tx.query<{ email: string }>(
      "SELECT email FROM users WHERE id = $1",
      [consomme.user_id],
    );
    return rows[0] ?? null;
  });
  if (!profil) throw new JetonInvalideError();

  // `setFrappeUserPassword` et non `upsertFrappeUser` : ce dernier supprime
  // `new_password` sur un compte existant, et réécrit `roles` — il poserait le
  // mot de passe nulle part tout en dépouillant l'utilisateur de ses accès.
  const target = await resolveTenantTarget(cible.tenantId);
  await setFrappeUserPassword(target, profil.email, params.motDePasse);

  return { email: profil.email, tenantId: cible.tenantId };
}
