import "server-only";

import { createHash, randomInt } from "node:crypto";
import { withoutTenant } from "@/lib/db/tenant";

/**
 * Vérification de l'adresse à l'inscription.
 *
 * ── Un code, pas un lien ────────────────────────────────────────────────────
 *
 * Le tunnel d'inscription se déroule en huit étapes. Un lien de confirmation
 * ouvrirait un nouvel onglet et abandonnerait tout ce qui a été saisi — secteur,
 * effectif, modules, collaborateurs. Un code à six chiffres se recopie SANS
 * quitter la page : le tunnel continue là où il en était.
 *
 * ── Ce que le code prouve, et quand ─────────────────────────────────────────
 *
 * Il prouve que la personne accède à la boîte. La preuve est ensuite conservée
 * en base (`verifie_le`) et consommée par `/api/auth/register` : le client ne
 * transporte aucun jeton, et ne peut donc pas en forger un.
 *
 * ⚠️  La preuve a une durée de vie (`FENETRE_PREUVE_MINUTES`). Sans elle, une
 *     adresse vérifiée une fois resterait indéfiniment inscriptible — y compris
 *     des mois plus tard, par quelqu'un d'autre sur la même machine.
 */

/** Durée pendant laquelle une adresse vérifiée reste inscriptible. */
const FENETRE_PREUVE_MINUTES = 60;

/** Au-delà, on ne compare plus : le code est brûlé. */
const ESSAIS_MAX = 5;

function empreinte(code: string): string {
  return createHash("sha256").update(code, "utf8").digest("hex");
}

/**
 * Code à six chiffres, tiré avec `randomInt` et non `Math.random`.
 *
 * `Math.random` n'est pas cryptographique : sa suite est prédictible à partir
 * de quelques tirages. Sur un code qui garde la porte d'un espace client, la
 * distinction n'est pas théorique.
 */
function engendrerCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export interface CodeEmis {
  code: string;
  expireLe: Date;
}

/**
 * Crée (ou remplace) le code d'une adresse.
 *
 * Remplace, plutôt que d'ajouter : « je n'ai rien reçu, renvoyez-moi le code »
 * est le geste le plus fréquent, et laisser deux codes valides doublerait la
 * surface d'attaque à chaque renvoi. Le compteur d'essais repart à zéro — sans
 * quoi un renvoi ne servirait à rien après cinq erreurs de frappe.
 */
export async function emettreCode(email: string): Promise<CodeEmis> {
  const normalise = email.trim().toLowerCase();
  const code = engendrerCode();

  const { rows } = await withoutTenant((tx) =>
    tx.query<{ expire_le: Date }>(
      `INSERT INTO email_verifications (email, code_hash)
       VALUES ($1, $2)
       ON CONFLICT (email) DO UPDATE
         SET code_hash = EXCLUDED.code_hash,
             essais = 0,
             verifie_le = NULL,
             expire_le = now() + interval '15 minutes',
             created_at = now()
       RETURNING expire_le`,
      [normalise, empreinte(code)],
    ),
  );

  return { code, expireLe: rows[0].expire_le };
}

/**
 * Marque une adresse comme vérifiée SANS code, parce qu'un fournisseur d'identité
 * vient de la prouver.
 *
 * ── Le trou que cette fonction ferme ────────────────────────────────────────
 *
 * Le retour de Google redirige vers `/register?email=…&via=google`, et l'écran
 * affiche « Adresse vérifiée par Google », en lecture seule. Mais l'adresse
 * voyage DANS L'URL : quiconque ouvrait `/register?via=google&email=victime@x.fr`
 * obtenait le même badge et la même inscription. La vérification était
 * décorative.
 *
 * En déposant la preuve CÔTÉ SERVEUR, au moment où Google confirme
 * `verified_email`, l'URL redevient un simple confort d'affichage : c'est la
 * ligne en base que `/api/auth/register` exige, et elle ne se forge pas.
 *
 * ── Elle EFFACE le code qui attendait (11/10/2026) ──────────────────────────
 *
 * `code_hash` vide est ce qui dit « prouvée par un fournisseur », et c'est ce
 * qui dispense de composer un mot de passe (`natureDeLaPreuve`). Quelqu'un qui
 * a d'abord demandé un code, puis choisi « Continuer avec Google », gardait
 * l'empreinte de ce code : sa preuve passait pour celle d'un code, et l'écran
 * — qui ne lui montre plus de champ — se voyait réclamer un mot de passe.
 * Un code encore valide n'a de toute façon plus rien à ouvrir.
 */
export async function marquerVerifieeParFournisseur(email: string): Promise<void> {
  const normalise = email.trim().toLowerCase();
  await withoutTenant((tx) =>
    tx.query(
      `INSERT INTO email_verifications (email, code_hash, verifie_le, expire_le)
       VALUES ($1, '', now(), now() + interval '15 minutes')
       ON CONFLICT (email) DO UPDATE
         SET code_hash = '',
             verifie_le = now(),
             essais = 0,
             expire_le = now() + interval '15 minutes'`,
      [normalise],
    ),
  );
}

export type ResultatVerification =
  | { ok: true }
  | { ok: false; motif: "inconnu" | "expire" | "trop_essais" | "code_faux" };

/**
 * Compare le code saisi et marque l'adresse comme vérifiée.
 *
 * Le compteur d'essais est incrémenté AVANT la comparaison, dans la même
 * requête que la lecture : deux tentatives simultanées ne peuvent pas partager
 * le même essai.
 */
export async function verifierCode(
  email: string,
  code: string,
): Promise<ResultatVerification> {
  const normalise = email.trim().toLowerCase();
  const saisi = code.replace(/\D/g, "");

  return withoutTenant(async (tx) => {
    const { rows } = await tx.query<{
      code_hash: string;
      essais: number;
      expire: boolean;
    }>(
      `UPDATE email_verifications
          SET essais = essais + 1
        WHERE email = $1
        RETURNING code_hash, essais, (expire_le <= now()) AS expire`,
      [normalise],
    );

    const ligne = rows[0];
    if (!ligne) return { ok: false, motif: "inconnu" };
    if (ligne.expire) return { ok: false, motif: "expire" };
    if (ligne.essais > ESSAIS_MAX) return { ok: false, motif: "trop_essais" };

    // `code_hash` vide = preuve déposée par un fournisseur d'identité, sans
    // code. Aucune saisie ne doit pouvoir y correspondre : `empreinte()` rend
    // toujours 64 caractères, mais on refuse explicitement plutôt que de
    // compter sur cette propriété.
    if (!ligne.code_hash || ligne.code_hash !== empreinte(saisi)) {
      return { ok: false, motif: "code_faux" };
    }

    await tx.query(
      "UPDATE email_verifications SET verifie_le = now() WHERE email = $1",
      [normalise],
    );
    return { ok: true };
  });
}

/**
 * D'où vient la preuve d'une adresse.
 *
 *   • `code`        la personne a recopié le code reçu par e-mail ;
 *   • `fournisseur` Google ou Microsoft a confirmé l'adresse (`code_hash` vide).
 *
 * La différence décide d'UNE chose : qui entre par son fournisseur n'a pas de
 * mot de passe à composer — il se connectera comme il s'est inscrit.
 */
export type NaturePreuve = "code" | "fournisseur";

/**
 * L'adresse est-elle prouvée, et par quoi ? Ne consomme RIEN.
 *
 * Sert à `/api/auth/register` AVANT les contrôles du mot de passe : il faut
 * savoir s'il en faut un pour savoir s'il manque. La preuve elle-même reste à
 * consommer, juste avant de provisionner — c'est `consommerPreuve` qui fait
 * foi, et elle redit la nature de ce qu'elle a réellement pris.
 */
export async function natureDeLaPreuve(email: string): Promise<NaturePreuve | null> {
  const normalise = email.trim().toLowerCase();
  const { rows } = await withoutTenant((tx) =>
    tx.query<{ fournisseur: boolean }>(
      `SELECT (code_hash = '') AS fournisseur
         FROM email_verifications
        WHERE email = $1
          AND verifie_le IS NOT NULL
          AND verifie_le > now() - ($2 || ' minutes')::interval`,
      [normalise, String(FENETRE_PREUVE_MINUTES)],
    ),
  );
  if (rows.length === 0) return null;
  return rows[0].fournisseur ? "fournisseur" : "code";
}

/**
 * L'adresse a-t-elle été prouvée récemment ? Consomme la preuve, et dit
 * laquelle c'était (`null` : aucune).
 *
 * Appelé par `/api/auth/register` juste avant de provisionner. Le `DELETE …
 * RETURNING` rend l'opération atomique : deux inscriptions simultanées sur la
 * même adresse, une seule passe.
 */
export async function consommerPreuve(email: string): Promise<NaturePreuve | null> {
  const normalise = email.trim().toLowerCase();
  const { rows } = await withoutTenant((tx) =>
    tx.query<{ fournisseur: boolean }>(
      `DELETE FROM email_verifications
        WHERE email = $1
          AND verifie_le IS NOT NULL
          AND verifie_le > now() - ($2 || ' minutes')::interval
        RETURNING (code_hash = '') AS fournisseur`,
      [normalise, String(FENETRE_PREUVE_MINUTES)],
    ),
  );
  if (rows.length === 0) return null;
  return rows[0].fournisseur ? "fournisseur" : "code";
}

/** Purge les lignes périmées. Appelée par le worker de fond. */
export async function purgerVerifications(): Promise<number> {
  const { rowCount } = await withoutTenant((tx) =>
    tx.query("DELETE FROM email_verifications WHERE expire_le < now() - interval '1 day'"),
  );
  return rowCount ?? 0;
}
