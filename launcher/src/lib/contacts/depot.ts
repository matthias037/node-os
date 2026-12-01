import "server-only";

import { withAdminRead } from "@/lib/db/admin";
import { withTenant } from "@/lib/db/tenant";
import type { ContactDeCarnet } from "@/lib/contacts/carnet";
import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";

/**
 * Le carnet d'une personne, en attente de sa relecture (migration 063).
 *
 * ── Trois règles que chaque requête tient ──────────────────────────────────
 *
 *   1. LA PERSONNE, et elle seule. Chaque requête filtre sur `user_id` : un
 *      carnet porte les contacts privés de quelqu'un, et le cloisonnement par
 *      entreprise ne protège pas d'un collègue ni du Dirigeant.
 *   2. JAMAIS UN CARNET EXPIRÉ. La lecture filtre sur l'échéance ; la purge est
 *      un ménage, pas une garde — un carnet périmé qui traînerait encore en base
 *      ne doit déjà plus pouvoir être servi.
 *   3. UN SEUL par personne et par fournisseur : relire son carnet remplace le
 *      précédent, il ne s'y ajoute pas.
 */

export interface Carnet {
  fournisseur: Fournisseur;
  /** L'adresse du compte dont vient le carnet. */
  compte: string;
  contacts: ContactDeCarnet[];
  nombre: number;
  tronque: boolean;
  creeLe: string;
  expireLe: string;
}

/** Ce que l'écran des connecteurs montre d'un carnet en attente : pas son contenu. */
export type CarnetEnAttente = Omit<Carnet, "contacts">;

interface Ligne {
  fournisseur: Fournisseur;
  compte: string;
  contacts: ContactDeCarnet[];
  nombre: number;
  tronque: boolean;
  cree_le: Date;
  expire_le: Date;
}

const enCarnet = (l: Ligne): Carnet => ({
  fournisseur: l.fournisseur,
  compte: l.compte,
  contacts: l.contacts,
  nombre: l.nombre,
  tronque: l.tronque,
  creeLe: l.cree_le.toISOString(),
  expireLe: l.expire_le.toISOString(),
});

/** Dépose le carnet qui vient d'être lu, à la place du précédent. Vingt-quatre heures, pas davantage. */
export async function deposerCarnet(o: {
  tenantId: string;
  userId: string;
  fournisseur: Fournisseur;
  compte: string;
  contacts: readonly ContactDeCarnet[];
  tronque: boolean;
}): Promise<void> {
  await withTenant(o.tenantId, async (tx) => {
    await tx.query("DELETE FROM contacts_imports WHERE expire_le < now()");
    await tx.query(
      `INSERT INTO contacts_imports (tenant_id, user_id, fournisseur, compte, contacts, nombre, tronque)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
       ON CONFLICT (user_id, fournisseur) DO UPDATE
         SET compte = EXCLUDED.compte, contacts = EXCLUDED.contacts, nombre = EXCLUDED.nombre,
             tronque = EXCLUDED.tronque, cree_le = now(), expire_le = now() + interval '24 hours'`,
      [o.tenantId, o.userId, o.fournisseur, o.compte.slice(0, 320), JSON.stringify(o.contacts), o.contacts.length, o.tronque],
    );
  });
}

/** Le carnet de la personne chez ce fournisseur, s'il attend encore. */
export async function carnetDe(tenantId: string, userId: string, fournisseur: Fournisseur): Promise<Carnet | null> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<Ligne>(
      `SELECT fournisseur, compte, contacts, nombre, tronque, cree_le, expire_le
         FROM contacts_imports
        WHERE user_id = $1 AND fournisseur = $2 AND expire_le > now()`,
      [userId, fournisseur],
    ),
  );
  return rows[0] ? enCarnet(rows[0]) : null;
}

/** Les carnets que la personne n'a pas encore relus — sans leur contenu. */
export async function carnetsEnAttente(tenantId: string, userId: string): Promise<CarnetEnAttente[]> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<Omit<Ligne, "contacts">>(
      `SELECT fournisseur, compte, nombre, tronque, cree_le, expire_le
         FROM contacts_imports
        WHERE user_id = $1 AND expire_le > now()
        ORDER BY cree_le DESC`,
      [userId],
    ),
  );
  return rows.map((l) => ({
    fournisseur: l.fournisseur,
    compte: l.compte,
    nombre: l.nombre,
    tronque: l.tronque,
    creeLe: l.cree_le.toISOString(),
    expireLe: l.expire_le.toISOString(),
  }));
}

/** La personne a fini, ou n'en veut plus : le carnet est retiré tout de suite. */
export async function retirerCarnet(tenantId: string, userId: string, fournisseur: Fournisseur): Promise<boolean> {
  const { rowCount } = await withTenant(tenantId, (tx) =>
    tx.query("DELETE FROM contacts_imports WHERE user_id = $1 AND fournisseur = $2", [userId, fournisseur]),
  );
  return (rowCount ?? 0) > 0;
}

/**
 * Retire les carnets expirés, en travers du parc. Rend combien.
 *
 * Les pages légales annoncent vingt-quatre heures : il faut un mécanisme qui
 * les tienne même si plus personne de l'entreprise n'ouvre l'écran. Le rôle
 * d'exploitation ne lit de cette table que de quoi savoir CHEZ QUI un carnet a
 * expiré ; le retrait se fait dans le cloisonnement de chaque entreprise.
 */
export async function purgerCarnetsExpires(): Promise<number> {
  const { rows } = await withAdminRead((tx) =>
    tx.query<{ tenant_id: string }>("SELECT DISTINCT tenant_id FROM contacts_imports WHERE expire_le < now()"),
  );
  let retires = 0;
  for (const { tenant_id } of rows) {
    const { rowCount } = await withTenant(tenant_id, (tx) => tx.query("DELETE FROM contacts_imports WHERE expire_le < now()"));
    retires += rowCount ?? 0;
  }
  return retires;
}
