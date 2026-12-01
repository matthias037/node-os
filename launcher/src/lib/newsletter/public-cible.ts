import "server-only";

import { randomBytes } from "node:crypto";
import { withoutTenant } from "@/lib/db/tenant";
import { withAdminRead } from "@/lib/db/admin";

/**
 * À QUI la lettre d'information s'adresse.
 *
 * ── Le défaut que ce fichier corrige ───────────────────────────────────────
 *
 * `newsletter_abonnes` est une liste d'OPT-IN : elle se remplit par le
 * formulaire du site public. Personne ne s'y était inscrit, donc l'écran
 * d'administration annonçait « 0 inscrit » et l'envoi ne partait à personne —
 * alors que la plateforme compte dix comptes clients bien réels.
 *
 * Les deux populations ne se confondent pas :
 *
 *   • un INSCRIT est un prospect qui a demandé à recevoir nos nouvelles ;
 *   • un CLIENT paie pour le produit. Lui écrire au sujet du produit qu'il
 *     utilise relève de la relation de service, pas de la prospection.
 *
 * On garde donc les deux, et l'exploitant choisit — avec, en plus, la
 * distinction Dirigeants / salariés : une annonce de facturation ne concerne
 * que les premiers, une nouveauté d'écran plutôt les seconds.
 *
 * ── ⚠️  LA RÈGLE QUI NE SE NÉGOCIE PAS ─────────────────────────────────────
 *
 *     UNE DÉSINSCRIPTION NE SE DÉFAIT JAMAIS TOUTE SEULE.
 *
 *     `inscrire()` remet `desinscrit_le` à NULL — c'est correct pour quelqu'un
 *     qui REVIENT de lui-même sur le formulaire public, et ce serait une faute
 *     grave ici : à chaque campagne, la matérialisation du public réinscrirait
 *     tous les clients qui s'étaient opposés. C'est exactement le défaut que le
 *     commentaire de la migration 034 annonce comme « la faute classique des
 *     listes de diffusion, et elle est sanctionnée ».
 *
 *     `materialiser` n'écrit donc QUE les lignes absentes, et ne touche jamais à
 *     une ligne existante. `DO NOTHING`, jamais `DO UPDATE`.
 *
 * ── Pourquoi deux rôles de base de données ─────────────────────────────────
 *
 * LECTURE des clients : `withAdminRead` (`nodeos_admin`, BYPASSRLS mais SELECT
 * SEUL). C'est la seule façon de voir les comptes de TOUS les clients — la RLS
 * l'interdit par construction au rôle applicatif — et le fait qu'il ne puisse
 * pas écrire est une garantie, pas une gêne.
 *
 * ÉCRITURE des lignes de diffusion : `withoutTenant` (rôle applicatif).
 * `newsletter_abonnes` n'appartient à aucun client et vit hors RLS ; c'est donc
 * le bon chemin, et il évite d'accorder l'écriture globale à un troisième rôle.
 */

export type PublicCible = "inscrits" | "dirigeants" | "salaries" | "clients";

const PUBLICS = new Set<PublicCible>([
  "inscrits",
  "dirigeants",
  "salaries",
  "clients",
]);

export function estPublicCible(v: unknown): v is PublicCible {
  return typeof v === "string" && PUBLICS.has(v as PublicCible);
}

export const LIBELLES: Record<PublicCible, string> = {
  inscrits: "Inscrits à la lettre d'information",
  dirigeants: "Dirigeants des entreprises clientes",
  salaries: "Salariés des entreprises clientes",
  clients: "Tous les comptes clients",
};

/** Les rôles concernés par un public. Vide pour la liste d'opt-in. */
function rolesDu(pub: PublicCible): ("manager" | "employee")[] {
  switch (pub) {
    case "dirigeants":
      return ["manager"];
    case "salaries":
      return ["employee"];
    case "clients":
      return ["manager", "employee"];
    case "inscrits":
      return [];
  }
}

/**
 * Les adresses des comptes clients visés, tous clients confondus.
 *
 * ⚠️  Les comptes DÉSACTIVÉS sont exclus. Écrire à quelqu'un qui a été retiré de
 *     son équipe, au sujet d'un produit auquel il n'a plus accès, n'a aucun sens
 *     — et le lien qu'on lui enverrait le mènerait à un refus de connexion.
 */
async function adressesClients(
  roles: ("manager" | "employee")[],
): Promise<{ email: string; role: string }[]> {
  if (roles.length === 0) return [];

  return withAdminRead(async (tx) => {
    const { rows } = await tx.query<{ email: string; role: string }>(
      `SELECT DISTINCT lower(u.email) AS email, u.role
         FROM users u
         JOIN tenants t ON t.id = u.tenant_id
        WHERE u.deactivated_at IS NULL
          AND u.role = ANY($1::text[])
          -- ⚠️  Plus AUCUN espace n'est écarté par son nom.
          --
          -- Cette requête excluait 'Recette VPS' et 'test1' — les deux espaces
          -- de développement, supprimés le 13/10/2026. La liste était donc
          -- devenue morte, et elle était de toute façon fragile : un vrai
          -- client portant l'un de ces noms n'aurait jamais rien reçu, sans
          -- que rien ne le signale.
          --
          -- Ce qu'il faut savoir : tout espace interne encore en place est
          -- DANS le public « clients ». L'en écarter durablement demande une
          -- marque sur l'entreprise (une colonne), pas un nom écrit en dur.
        ORDER BY 1`,
      [roles],
    );
    return rows;
  });
}

/** Jeton de désinscription : 43 caractères, imprévisible. */
function nouveauJeton(): string {
  return randomBytes(32).toString("base64url");
}

export interface EtatPublic {
  pub: PublicCible;
  libelle: string;
  /** Destinataires réellement joignables : le public, moins les désinscrits. */
  joignables: number;
  /** Personnes du public s'étant opposées. Jamais recontactées. */
  desinscrits: number;
  /** Adresses du public encore absentes de la table de diffusion. */
  aInscrire: number;
}

/**
 * Combien de personnes ce public touche, et combien s'y sont opposées.
 *
 * Calculé SANS RIEN ÉCRIRE : l'exploitant doit pouvoir comparer les publics
 * avant de choisir, sans que le seul fait de regarder crée des lignes.
 */
export async function etatPublic(pub: PublicCible): Promise<EtatPublic> {
  const libelle = LIBELLES[pub];

  if (pub === "inscrits") {
    const l = await withoutTenant(async (tx) => {
      const { rows } = await tx.query<{ actifs: string; desinscrits: string }>(
        `SELECT count(*) FILTER (WHERE desinscrit_le IS NULL)     AS actifs,
                count(*) FILTER (WHERE desinscrit_le IS NOT NULL) AS desinscrits
           FROM newsletter_abonnes
          WHERE source <> 'client'`,
      );
      return rows[0];
    });
    return {
      pub,
      libelle,
      joignables: Number(l?.actifs ?? 0),
      desinscrits: Number(l?.desinscrits ?? 0),
      aInscrire: 0,
    };
  }

  const clients = await adressesClients(rolesDu(pub));
  const emails = clients.map((c) => c.email);
  if (emails.length === 0) {
    return { pub, libelle, joignables: 0, desinscrits: 0, aInscrire: 0 };
  }

  const connus = await withoutTenant(async (tx) => {
    const { rows } = await tx.query<{ email: string; desinscrit: boolean }>(
      `SELECT lower(email) AS email, (desinscrit_le IS NOT NULL) AS desinscrit
         FROM newsletter_abonnes
        WHERE lower(email) = ANY($1::text[])`,
      [emails],
    );
    return rows;
  });

  const opposes = new Set(connus.filter((c) => c.desinscrit).map((c) => c.email));
  const presents = new Set(connus.map((c) => c.email));

  // Les trois nombres sortent de la MÊME lecture : `adressesJoignables` ferait
  // une seconde requête pour redire ce que `connus` dit déjà.
  return {
    pub,
    libelle,
    joignables: emails.filter((e) => !opposes.has(e)).length,
    desinscrits: opposes.size,
    aInscrire: emails.filter((e) => !presents.has(e)).length,
  };
}

/**
 * Donne à chaque adresse du public une ligne de diffusion, si elle n'en a pas.
 *
 * Rend les adresses JOIGNABLES du public — désinscrits exclus.
 *
 * ── Pourquoi il faut une ligne, et pas seulement une adresse ───────────────
 *
 * Le jeton de désinscription vit dans cette ligne. Sans lui, le message partirait
 * sans lien de désinscription — ce qui n'est pas une option : c'est une
 * obligation, et c'est aussi la seule façon pour la personne de se faire
 * respecter sans nous écrire.
 *
 * ⚠️  `ON CONFLICT DO NOTHING`, et surtout PAS `DO UPDATE`. Voir l'en-tête du
 *     fichier : un `DO UPDATE` remettrait `desinscrit_le` à NULL et réinscrirait,
 *     à chaque campagne, tous ceux qui s'étaient opposés.
 */
export async function adressesJoignables(pub: PublicCible): Promise<string[]> {
  if (pub === "inscrits") {
    return withoutTenant(async (tx) => {
      const { rows } = await tx.query<{ email: string }>(
        `SELECT lower(email) AS email FROM newsletter_abonnes
          WHERE desinscrit_le IS NULL AND source <> 'client'`,
      );
      return rows.map((r) => r.email);
    });
  }

  const clients = await adressesClients(rolesDu(pub));
  if (clients.length === 0) return [];

  // Les opposés sont retirés ICI, en lecture. Une adresse encore absente de la
  // table de diffusion n'a jamais pu s'opposer : elle reste donc joignable.
  const opposes = await withoutTenant(async (tx) => {
    const { rows } = await tx.query<{ email: string }>(
      `SELECT lower(email) AS email FROM newsletter_abonnes
        WHERE lower(email) = ANY($1::text[]) AND desinscrit_le IS NOT NULL`,
      [clients.map((c) => c.email)],
    );
    return new Set(rows.map((r) => r.email));
  });

  return clients.map((c) => c.email).filter((e) => !opposes.has(e));
}

/**
 * Comme `adressesJoignables`, mais en CRÉANT les lignes manquantes.
 *
 * ⚠️  Celle-ci ÉCRIT. Elle n'a donc rien à faire sur un chemin de lecture — un
 *     GET qui crée des lignes de diffusion est une surprise pour qui l'appelle,
 *     et un écran d'administration se recharge souvent.
 *
 *     À n'appeler qu'au moment de l'envoi.
 */
export async function materialiser(pub: PublicCible): Promise<string[]> {
  if (pub === "inscrits") {
    return withoutTenant(async (tx) => {
      const { rows } = await tx.query<{ email: string }>(
        `SELECT lower(email) AS email FROM newsletter_abonnes
          WHERE desinscrit_le IS NULL AND source <> 'client'`,
      );
      return rows.map((r) => r.email);
    });
  }

  const clients = await adressesClients(rolesDu(pub));
  if (clients.length === 0) return [];

  return withoutTenant(async (tx) => {
    for (const c of clients) {
      await tx.query(
        `INSERT INTO newsletter_abonnes (email, jeton, source)
         VALUES ($1, $2, 'client')
         ON CONFLICT (LOWER(email)) DO NOTHING`,
        [c.email, nouveauJeton()],
      );
    }

    // Relu APRÈS l'insertion, et c'est ce qui filtre les opposés : une adresse
    // déjà désinscrite n'a pas été touchée par le `DO NOTHING`, elle garde donc
    // son `desinscrit_le` et disparaît d'elle-même de ce résultat.
    const { rows } = await tx.query<{ email: string }>(
      `SELECT lower(email) AS email FROM newsletter_abonnes
        WHERE lower(email) = ANY($1::text[]) AND desinscrit_le IS NULL`,
      [clients.map((c) => c.email)],
    );
    return rows.map((r) => r.email);
  });
}
