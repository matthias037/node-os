import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { lookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { withTenant } from "@/lib/db/tenant";
import {
  adresseImageAcceptable,
  ipInterdite,
  lireJeton,
  lireJetonPiece,
  relayeur,
  reecrireImages,
  typeImage,
  type FichierDuMessage,
} from "@/lib/mail/images-relais";
import { comptesAutorises } from "@/lib/mail/messages";
import { servirPieceJointe } from "@/lib/mail/piece-jointe";

/**
 * Le côté serveur du relais d'images : la clé, la signature, le téléchargement.
 * La logique (adresses, réécriture, types) est dans `images-relais.ts`.
 */

/** Taille maximale d'une image relayée : au-delà, ce n'est plus un logo. */
const TAILLE_MAX = 5 * 1024 * 1024;
/** Délai total accordé à l'expéditeur pour répondre. */
const DELAI_MS = 8_000;
/** Redirections suivies au plus (chacune re-contrôlée). */
const REDIRECTIONS_MAX = 3;

function cle(): Buffer {
  const brut = process.env.LAUNCHER_ENCRYPTION_KEY ?? "";
  // Aucun repli sur une clé par défaut : une clé connue ferait du relais un
  // mandataire ouvert à quiconque lit le code.
  if (brut.length !== 32) throw new Error("LAUNCHER_ENCRYPTION_KEY doit faire 32 octets pour signer les images.");
  return Buffer.from(brut, "utf8");
}

/** 128 bits de HMAC-SHA256 suffisent à rendre une adresse infalsifiable. */
function signer(texte: string): string {
  return createHmac("sha256", cle()).update(texte).digest("hex").slice(0, 32);
}

function memeSignature(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Le HTML d'un message, ses images passées par le relais de `origine`.
 *
 * Sans clé (développement mal configuré), le HTML part INCHANGÉ : la CSP du
 * cadre bloque alors les images, comme avant. On ne casse pas la lecture.
 */
export function htmlAvecImagesRelayees(
  html: string,
  origine: string,
  /**
   * Qui lit, et les pièces jointes du message : ses images intégrées (logo de
   * signature) passent alors par le relais, sous un jeton qui nomme le lecteur.
   */
  pieces?: { tenantId: string; userId: string; fichiers: FichierDuMessage[] },
): string {
  try {
    cle();
  } catch {
    return html;
  }
  return reecrireImages(html, relayeur(origine, Date.now(), signer, pieces));
}

/** L'adresse que porte un jeton, si nous l'avons signée et qu'elle vit encore. */
export function adresseDuJeton(jeton: string): URL | null {
  return lireJeton(jeton, Date.now(), signer, memeSignature);
}

/**
 * La résolution DNS, refusée si UNE des adresses est interne.
 *
 * ⚠️  C'est ici, et pas avant la requête, que se joue la garde : l'adresse
 *     contrôlée est celle à laquelle le socket se connecte réellement. Un
 *     contrôle préalable suivi d'une seconde résolution laisserait passer le
 *     « DNS rebinding » (public au contrôle, 127.0.0.1 à la connexion).
 * ⚠️  Node ne passe PAS par `lookup` pour une IP littérale : celles-là sont
 *     jugées par `adresseImageAcceptable`.
 */
function lookupGarde(
  hote: string,
  options: { all?: boolean; family?: number },
  rappel: (err: NodeJS.ErrnoException | null, adresse: string | LookupAddress[], famille?: number) => void,
): void {
  lookup(hote, { ...options, all: true }, (err, adresses) => {
    if (err) return rappel(err, "");
    const liste = adresses as LookupAddress[];
    if (liste.length === 0 || liste.some((a) => ipInterdite(a.address))) {
      return rappel(Object.assign(new Error("adresse interne refusée"), { code: "EINTERDITE" }), "");
    }
    if (options.all) rappel(null, liste);
    else rappel(null, liste[0].address, liste[0].family);
  });
}

export type ImageRelayee = { type: string; octets: Buffer };

/** Une seule requête, sans suivre de redirection. */
function demander(url: URL, fin: number): Promise<{ statut: number; lieu?: string; octets?: Buffer }> {
  return new Promise((resoudre, rejeter) => {
    const client = url.protocol === "https:" ? https : http;
    const requete = client.get(
      url,
      {
        agent: false,
        lookup: lookupGarde as never,
        timeout: Math.max(1, fin - Date.now()),
        // Rien qui identifie le salarié : ni cookie, ni provenance, ni langue.
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; NodeOS-ImageProxy)",
          Accept: "image/avif,image/webp,image/png,image/jpeg,image/gif,image/*;q=0.8",
          "Accept-Encoding": "identity",
        },
      },
      (reponse) => {
        const statut = reponse.statusCode ?? 0;
        if (statut >= 300 && statut < 400) {
          reponse.resume();
          return resoudre({ statut, lieu: reponse.headers.location });
        }
        if (statut !== 200) {
          reponse.resume();
          return resoudre({ statut });
        }
        const annoncee = Number(reponse.headers["content-length"] ?? 0);
        if (annoncee > TAILLE_MAX) {
          reponse.destroy();
          return resoudre({ statut: 413 });
        }
        const morceaux: Buffer[] = [];
        let total = 0;
        reponse.on("data", (m: Buffer) => {
          total += m.length;
          if (total > TAILLE_MAX) {
            reponse.destroy();
            resoudre({ statut: 413 });
            return;
          }
          morceaux.push(m);
        });
        reponse.on("end", () => resoudre({ statut, octets: Buffer.concat(morceaux) }));
        reponse.on("error", rejeter);
      },
    );
    requete.on("timeout", () => requete.destroy(new Error("délai dépassé")));
    requete.on("error", rejeter);
  });
}

/**
 * Va chercher l'image chez l'expéditeur. `null` si elle n'est pas servable :
 * adresse interne, délai, trop lourde, ou pas une image reconnue.
 */
export async function telechargerImage(depart: URL): Promise<ImageRelayee | null> {
  const fin = Date.now() + DELAI_MS;
  let url = depart;
  for (let saut = 0; saut <= REDIRECTIONS_MAX; saut++) {
    let r;
    try {
      r = await demander(url, fin);
    } catch {
      return null;
    }
    if (r.lieu !== undefined) {
      // Chaque redirection est un nouvel aller : même contrôle que le premier.
      let suivante: URL | null = null;
      try {
        suivante = adresseImageAcceptable(new URL(r.lieu, url).href);
      } catch {
        suivante = null;
      }
      if (!suivante) return null;
      url = suivante;
      continue;
    }
    if (!r.octets) return null;
    const type = typeImage(r.octets);
    return type ? { type, octets: r.octets } : null;
  }
  return null;
}

// ── Images rangées dans le message ─────────────────────────────────────────

/**
 * Le rôle d'une personne, si son compte est toujours actif dans l'entreprise.
 *
 * ⚠️  Relu à CHAQUE demande, jamais pris dans le jeton : un salarié désactivé,
 *     ou rétrogradé, ne doit plus voir les images d'une boîte qu'il ne lit plus,
 *     même avec une adresse émise la veille.
 */
async function lecteurActif(tenantId: string, userId: string): Promise<{ isManager: boolean } | null> {
  const ligne = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ role: string; deactivated_at: Date | null }>(
      "SELECT role, deactivated_at FROM users WHERE id = $1",
      [userId],
    );
    return rows[0] ?? null;
  });
  if (!ligne || ligne.deactivated_at) return null;
  return { isManager: ligne.role === "manager" };
}

/** Lit un flux jusqu'à `TAILLE_MAX`, ou `null` au-delà. */
async function lireBorne(flux: ReadableStream<Uint8Array>): Promise<Buffer | null> {
  const lecteur = flux.getReader();
  const morceaux: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    total += value.length;
    if (total > TAILLE_MAX) {
      await lecteur.cancel();
      return null;
    }
    morceaux.push(value);
  }
  return Buffer.concat(morceaux);
}

/**
 * L'image intégrée que désigne un jeton de pièce, si son lecteur peut ENCORE
 * lire le message. `null` sinon — jeton faux ou expiré, compte désactivé,
 * message hors de ses boîtes, fichier absent, ou octets qui ne sont pas une
 * image reconnue (jamais de SVG : voir `typeImage`).
 *
 * Le droit est celui de `/api/mail/piece-jointe/…`, par la même fonction
 * (`servirPieceJointe`) : seule change la façon de savoir QUI demande — le
 * jeton signé, puisque le cadre du message ne transmet pas le cookie.
 */
export async function imageDePiece(jeton: string): Promise<ImageRelayee | null> {
  const ref = lireJetonPiece(jeton, Date.now(), signer, memeSignature);
  if (!ref) return null;
  try {
    const lecteur = await lecteurActif(ref.tenantId, ref.userId);
    if (!lecteur) return null;
    const acces = { userId: ref.userId, isManager: lecteur.isManager };
    const flux = await servirPieceJointe({
      tenantId: ref.tenantId,
      acces,
      fileId: ref.fileId,
      comptesAutorises: await comptesAutorises(ref.tenantId, acces),
    });
    if (!flux?.corps || flux.statut !== 200) return null;
    const octets = await lireBorne(flux.corps);
    if (!octets) return null;
    const type = typeImage(octets);
    return type ? { type, octets } : null;
  } catch {
    return null;
  }
}
