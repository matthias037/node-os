import "server-only";

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import {
  RACCORDS_DE_COMPTE,
  USAGES,
  type Fournisseur,
  type FournisseurDeCompte,
  type RaccordDeCompte,
  type UsageDeLiaison,
} from "@/lib/comptes-relies/fournisseurs";
import { withoutTenant } from "@/lib/db/tenant";

/**
 * Ce qui relie un retour du fournisseur à la personne qui est partie relier
 * son compte.
 *
 * L'état est une valeur aléatoire gardée en base, à usage unique, liée au
 * navigateur par un témoin. C'est lui qui dit, au retour — sur le domaine
 * racine, sans session — à quelle personne de quelle entreprise appartient le
 * code reçu.
 *
 * ── Le témoin, et pourquoi l'état ne suffit pas ────────────────────────────
 *
 * Un état voyage dans une adresse, et une adresse se transmet. Qui ouvre
 * « Relier » peut relever son état sans aller plus loin, puis faire ouvrir ce
 * même lien à un collègue : c'est le compte de CELUI-LÀ qui se rattacherait à
 * la session du premier, dont l'agenda NØDE OS s'écrirait alors chez l'autre.
 * PKCE n'y change rien — il lie le code au vérificateur, pas le consentement au
 * navigateur. D'où ce second secret, posé dans le navigateur, dont la base ne
 * garde que l'empreinte (même dessin que la facturation électronique,
 * `lib/facturation-electronique/temoin.ts`).
 */

/** Trente minutes : se connecter, passer la double vérification, lire l'écran d'accord. */
const DUREE_LIAISON_S = 1800;

/** De quel fournisseur est cet état de liaison — ou `null` si ce n'en est pas un. */
export function fournisseurDeLEtat(etat: string): FournisseurDeCompte | null {
  for (const [fournisseur, raccord] of Object.entries(RACCORDS_DE_COMPTE) as Array<[FournisseurDeCompte, RaccordDeCompte]>) {
    if (etat.startsWith(raccord.prefixe)) return fournisseur;
  }
  return null;
}

const aleatoire = (octets: number) => randomBytes(octets).toString("base64url");
const empreinte = (temoin: string) => createHash("sha256").update(temoin).digest("hex");

/**
 * La marque d'une liaison de compte PERSONNEL Microsoft (outlook.com,
 * hotmail), juste après le préfixe : « m365.p.… ».
 *
 * ── Pourquoi dans l'état, et pas dans une colonne ───────────────────────────
 *
 * Au retour, il faut savoir par quelle porte la personne est partie : c'est à
 * celle-là que le code s'échange, avec l'application qui l'a émis. L'état est
 * gardé en base et ne se retrouve qu'à l'identique : la marque ne peut donc ni
 * se poser ni s'ôter sans tomber sur un état inconnu. Et le hasard ne peut pas
 * la produire — la partie aléatoire est en base64url, qui n'a pas de point.
 */
const MARQUE_PERSONNELLE = "p.";

/** Cet état est-il celui d'une liaison de compte PERSONNEL Microsoft ? */
export function estUnEtatPersonnel(etat: string): boolean {
  return etat.startsWith(`${RACCORDS_DE_COMPTE.microsoft.prefixe}${MARQUE_PERSONNELLE}`);
}

export interface LiaisonOuverte {
  etat: string;
  /** Le condensé PKCE, à mettre dans l'adresse d'autorisation. */
  defi: string;
  /** À poser dans le navigateur : la base n'en garde que l'empreinte. */
  temoin: string;
}

/**
 * Chez qui, et pour quoi.
 */
export type DemandeDeLiaison =
  | {
      fournisseur: Fournisseur;
      /** Absent = l'agenda, le premier usage. */
      usage?: UsageDeLiaison;
      personnel?: false;
    }
  /**
   * Un compte PERSONNEL Microsoft (outlook.com, hotmail) : pour la messagerie,
   * et rien d'autre — c'est le type qui le dit, et le retour le refuserait.
   */
  | { fournisseur: "microsoft"; usage: "courrier" | "reception"; personnel: true };

export async function ouvrirLiaison(
  o: {
    tenantId: string;
    userId: string;
    site: string;
    portees: readonly string[];
  } & DemandeDeLiaison,
): Promise<LiaisonOuverte> {
  const marque = "personnel" in o && o.personnel ? MARQUE_PERSONNELLE : "";
  const etat = `${RACCORDS_DE_COMPTE[o.fournisseur].prefixe}${marque}${aleatoire(32)}`;
  const verificateur = aleatoire(48);
  const temoin = aleatoire(32);

  await withoutTenant(async (tx) => {
    await tx.query("DELETE FROM comptes_relies_etats WHERE expire_le < now()");
    // Un seul consentement en cours par personne et par fournisseur : en rouvrir un périme le précédent.
    await tx.query("DELETE FROM comptes_relies_etats WHERE user_id = $1 AND fournisseur = $2", [o.userId, o.fournisseur]);
    await tx.query(
      `INSERT INTO comptes_relies_etats
         (etat, fournisseur, tenant_id, user_id, frappe_site, verificateur, empreinte_navigateur, portees, expire_le, usage)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now() + make_interval(secs => $9), $10)`,
      [etat, o.fournisseur, o.tenantId, o.userId, o.site, verificateur, empreinte(temoin), [...o.portees], DUREE_LIAISON_S, o.usage ?? "agenda"],
    );
  });

  return { etat, defi: createHash("sha256").update(verificateur).digest("base64url"), temoin };
}

export interface LiaisonConsommee {
  tenantId: string;
  userId: string;
  site: string;
  verificateur: string;
  portees: string[];
  usage: UsageDeLiaison;
  /** Partie par la porte des comptes PERSONNELS Microsoft — lu sur l'état lui-même (`estUnEtatPersonnel`). */
  personnel: boolean;
}

export type IssueDeLiaison =
  | { ok: true; liaison: LiaisonConsommee }
  /** L'état n'est pas de nous, a déjà servi, ou a expiré. */
  | { ok: false; refus: "inconnu" }
  /**
   * L'état est bon, mais ce navigateur n'est pas celui qui est parti. `site`
   * permet de ramener la personne chez elle avec une explication — sans rien
   * lui accorder. `usage` dit sur quel écran, `personnel` avec quelles phrases.
   */
  | { ok: false; refus: "temoin"; site: string; usage: UsageDeLiaison; personnel: boolean };

/**
 * À USAGE UNIQUE : l'état est détruit en même temps qu'il est lu, que le témoin
 * soit bon ou non. Un état présenté avec un mauvais témoin ne resservira pas.
 *
 * ⚠️  Le fournisseur fait partie de la recherche : un état de liaison Google
 *     présenté au retour de Microsoft n'y est pas trouvé.
 */
export async function consommerLiaison(fournisseur: FournisseurDeCompte, etat: string, temoin: string | null): Promise<IssueDeLiaison> {
  if (!etat.startsWith(RACCORDS_DE_COMPTE[fournisseur].prefixe) || etat.length > 120) return { ok: false, refus: "inconnu" };
  const { rows } = await withoutTenant((tx) =>
    tx.query<{
      tenant_id: string;
      user_id: string;
      frappe_site: string;
      verificateur: string;
      empreinte_navigateur: string;
      portees: string[];
      usage: string;
    }>(
      `DELETE FROM comptes_relies_etats
        WHERE etat = $1 AND fournisseur = $2 AND expire_le > now()
        RETURNING tenant_id, user_id, frappe_site, verificateur, empreinte_navigateur, portees, usage`,
      [etat, fournisseur],
    ),
  );
  const l = rows[0];
  if (!l) return { ok: false, refus: "inconnu" };
  // Une valeur que ce code ne connaît pas retombe sur le premier usage : l'état
  // ne donne alors rien de plus que ce qu'il donnait avant qu'il y en ait deux.
  const usage: UsageDeLiaison = (USAGES as readonly string[]).includes(l.usage) ? (l.usage as UsageDeLiaison) : "agenda";
  const personnel = fournisseur === "microsoft" && estUnEtatPersonnel(etat);
  const attendu = Buffer.from(l.empreinte_navigateur, "utf8");
  const recu = Buffer.from(empreinte(temoin ?? ""), "utf8");
  if (!temoin || attendu.length !== recu.length || !timingSafeEqual(attendu, recu)) {
    return { ok: false, refus: "temoin", site: l.frappe_site, usage, personnel };
  }
  return {
    ok: true,
    liaison: { tenantId: l.tenant_id, userId: l.user_id, site: l.frappe_site, verificateur: l.verificateur, portees: l.portees, usage, personnel },
  };
}

// ── Le témoin ───────────────────────────────────────────────────────────────

function domaineParent(): string {
  return (process.env.TENANT_DOMAIN ?? "").trim().toLowerCase().split(":")[0];
}

function surHttps(): boolean {
  return (process.env.NODE_OS_PUBLIC_URL ?? "").trim().toLowerCase().startsWith("https://");
}

function cookie(fournisseur: FournisseurDeCompte, valeur: string, duree: number): string {
  const domaine = domaineParent();
  const raccord = RACCORDS_DE_COMPTE[fournisseur];
  return [
    `${raccord.temoin}=${valeur}`,
    // Le chemin le plus étroit possible : le témoin n'accompagne que le retour.
    `Path=${raccord.cheminRetour}`,
    `Max-Age=${duree}`,
    "HttpOnly",
    // « Lax » : le retour du fournisseur est une navigation de premier niveau,
    // il l'emporte ; une requête glissée dans une page tierce, non.
    "SameSite=Lax",
    // ⚠️  Posé sur le domaine PARENT : la liaison part du sous-domaine du client
    //     et revient sur le domaine racine. Sans cela le retour ne le verrait
    //     pas, et aucune liaison n'aboutirait.
    ...(domaine ? [`Domain=${domaine}`] : []),
    ...(surHttps() ? ["Secure"] : []),
  ].join("; ");
}

export const poserTemoin = (fournisseur: FournisseurDeCompte, valeur: string) => cookie(fournisseur, valeur, DUREE_LIAISON_S);
/** Le même cookie, vidé : le témoin ne sert qu'une fois. */
export const retirerTemoin = (fournisseur: FournisseurDeCompte) => cookie(fournisseur, "", 0);
