import "server-only";

import { withTenant } from "@/lib/db/tenant";
import { TOUTES_RESSOURCES, cheminsMasquesParConformite } from "@/config/ressources";
import { ecransCachesPourLEntreprise } from "@/lib/metier/depot";

/**
 * Accès aux écrans, page par page.
 *
 * ── Ce que ce module fait, et ce qu'il ne fait PAS ──────────────────────────
 *
 * Il fait : retirer des écrans de la navigation et du rendu, pour qu'un salarié
 * ne voie que ce qui le concerne. C'est de l'ordre dans l'outil quotidien.
 *
 * Il ne fait PAS : protéger une donnée. Nos écrans interrogent Frappe DEPUIS LE
 * NAVIGATEUR ; masquer une page empêche d'y aller, pas d'appeler l'API. Un
 * salarié qui connaît l'adresse d'un document le lira si ses rôles Frappe l'y
 * autorisent.
 *
 * ⚠️  Ne jamais présenter ces réglages au client comme une sécurité. Pour
 *     interdire réellement une donnée, c'est le RÔLE FRAPPE qu'il faut
 *     resserrer — ce module ne s'y substitue pas.
 *
 * ── Liste de refus, pas d'autorisations ────────────────────────────────────
 *
 * On enregistre ce que le Dirigeant RETIRE. Une liste d'autorisations rendrait
 * invisible, chez tous les clients, toute page ajoutée au produit — jusqu'à ce
 * que chacun re-coche ses cases. Voir la migration 018 pour le raisonnement.
 */

export interface PageRefusee {
  base: string;
  slug: string;
}

/** Écrans retirés à un utilisateur. Ensemble vide = il voit tout ce que son rôle donne. */
export async function pagesRefusees(
  tenantId: string,
  userId: string,
): Promise<Set<string>> {
  const lignes = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<PageRefusee>(
      `SELECT base, slug FROM user_page_access WHERE user_id = $1`,
      [userId],
    );
    return rows;
  });
  return new Set(lignes.map((l) => `${l.base}/${l.slug}`));
}

/** Vrai si l'écran est accessible à cet utilisateur. */
export function pageAutorisee(
  refusees: Set<string>,
  base: string,
  slug: string,
): boolean {
  return !refusees.has(`${base}/${slug}`);
}

/**
 * Remplace l'ensemble des refus d'un utilisateur.
 *
 * Remplacement complet plutôt qu'ajout/retrait unitaire : l'écran de réglages
 * envoie l'état des cases telles qu'elles sont à l'écran. Un protocole
 * incrémental désynchroniserait la base de l'affichage dès qu'une case serait
 * cochée deux fois de suite.
 */
export async function remplacerRefus(
  tenantId: string,
  userId: string,
  refus: PageRefusee[],
  parUserId: string,
): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(`DELETE FROM user_page_access WHERE user_id = $1`, [userId]);
    if (refus.length === 0) return;

    // Insertion groupée : une requête, quel que soit le nombre d'écrans.
    const valeurs: unknown[] = [];
    const morceaux: string[] = [];
    refus.forEach((r, i) => {
      const d = i * 5;
      morceaux.push(`($${d + 1}, $${d + 2}, $${d + 3}, $${d + 4}, $${d + 5})`);
      valeurs.push(tenantId, userId, r.base, r.slug, parUserId);
    });

    await tx.query(
      `INSERT INTO user_page_access (tenant_id, user_id, base, slug, refuse_par)
       VALUES ${morceaux.join(", ")}
       ON CONFLICT (user_id, base, slug) DO NOTHING`,
      valeurs,
    );
  });
}

/** Refus de TOUS les membres du tenant, pour l'écran de réglages. */
export async function refusParUtilisateur(
  tenantId: string,
): Promise<Record<string, string[]>> {
  const lignes = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ user_id: string; base: string; slug: string }>(
      `SELECT user_id, base, slug FROM user_page_access`,
    );
    return rows;
  });

  const parUtilisateur: Record<string, string[]> = {};
  for (const l of lignes) {
    (parUtilisateur[l.user_id] ??= []).push(`${l.base}/${l.slug}`);
  }
  return parUtilisateur;
}

/** Écran tel que l'interface de réglages le montre. */
export interface EcranReglable {
  cle: string;
  base: string;
  libelle: string;
  pole: string;
}

export interface MembreAcces {
  id: string;
  email: string;
  nom: string;
  dirigeant: boolean;
  refus: string[];
}

export interface ApercuAcces {
  membres: MembreAcces[];
  ecrans: EcranReglable[];
}

/**
 * État complet des accès du tenant, pour l'écran de réglages.
 *
 * Vit ici plutôt que dans la route : la page des réglages le rend côté SERVEUR
 * (l'écran s'affiche complet, sans clignotement ni `setState` au montage — que
 * le compilateur React refuse), et la route le resert après chaque
 * enregistrement. Deux appelants, un seul calcul.
 */
export async function apercuAcces(tenantId: string): Promise<ApercuAcces> {
  const [membres, refus, caches] = await Promise.all([
    withTenant(tenantId, async (tx) => {
      const { rows } = await tx.query<{
        id: string;
        email: string;
        full_name: string;
        role: string;
      }>(
        `SELECT id, email, full_name, role
           FROM users
          WHERE deactivated_at IS NULL
          ORDER BY role DESC, full_name ASC`,
      );
      return rows;
    }),
    refusParUtilisateur(tenantId),
    // Ce que le MÉTIER de l'entreprise n'affiche à personne n'a pas à être
    // coché salarié par salarié : la case promettrait un écran absent du menu.
    ecransCachesPourLEntreprise(tenantId),
  ]);
  const horsMetier = new Set(caches);

  return {
    membres: membres.map((m) => ({
      id: m.id,
      email: m.email,
      nom: m.full_name,
      dirigeant: m.role === "manager",
      refus: refus[m.id] ?? [],
    })),
    ecrans: TOUTES_RESSOURCES.filter((r) => !horsMetier.has(`${r.base}/${r.slug}`)).map((r) => ({
      cle: `${r.base}/${r.slug}`,
      base: r.base,
      libelle: r.libelle,
      pole: r.pole,
    })),
  };
}

/**
 * Écrans qu'il faut retirer à cette personne, toutes causes confondues.
 *
 * ── Pourquoi une seule fonction pour les quatre gabarits ────────────────────
 *
 * Trois causes se cumulent, et elles n'ont pas la même portée :
 *
 *   • ce que le Dirigeant a retiré à ce salarié — lu en base, et il n'est
 *     jamais restreint par lui-même, d'où la requête évitée pour lui ;
 *   • ce que le MÉTIER de l'entreprise n'affiche pas (`lib/metier`) — qui vaut
 *     pour toute l'entreprise, Dirigeant compris : un cabinet de conseil n'a
 *     pas plus besoin des ordres de fabrication dans son menu que ses salariés.
 *     Lui seul peut le changer, dans « Votre métier » ;
 *   • ce que l'exploitant masque par RÉSERVE RÉGLEMENTAIRE — qui vaut pour
 *     tout le monde, Dirigeant compris. Ce n'est pas une question de droits
 *     mais de ce que le produit accepte de mettre entre les mains d'un client.
 *
 * ⚠️  Seule la première ferme l'ADRESSE d'un écran (`[ressource]/layout.tsx`).
 *     Un écran hors métier reste joignable par un lien : il n'est plus
 *     proposé, il n'est pas interdit — la fiche d'un bon de livraison ouvert
 *     depuis une facture doit continuer de s'ouvrir.
 *
 * Le calcul était recopié dans chaque gabarit, et il avait déjà divergé : ceux
 * de l'ERP et du RH joignaient le masquage réglementaire, ceux des Projets et
 * des Sessions IA l'oubliaient. Sans conséquence tant que la seule ressource
 * concernée est un écran RH — mais l'écart se retournerait au premier écran de
 * projet portant une réserve.
 *
 * ⚠️  Frontière de COHÉRENCE, jamais de sécurité : elle règle ce que l'interface
 *     propose, pas ce que la base autorise.
 */
export async function ecransRetiresPour(session: {
  tenantId: string;
  userId: string;
  isManager: boolean;
} | null): Promise<string[]> {
  const [personne, metier] = await Promise.all([
    session && !session.isManager ? pagesRefusees(session.tenantId, session.userId) : new Set<string>(),
    session ? ecransCachesPourLEntreprise(session.tenantId) : [],
  ]);
  // Sans doublon : un écran retiré à un salarié ET hors métier n'est qu'un écran.
  return [...new Set([...personne, ...metier, ...cheminsMasquesParConformite()])];
}
