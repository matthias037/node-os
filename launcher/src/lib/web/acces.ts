import "server-only";

import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";

import { adressePublique, ipInterdite } from "@/lib/web/adresses";

/**
 * Aller lire une page du web, sans devenir le messager de qui que ce soit.
 *
 * ── Pourquoi pas `fetch` ───────────────────────────────────────────────────
 *
 * `fetch` suit les redirections tout seul et résout les noms tout seul : on ne
 * peut vérifier l'adresse finale qu'APRÈS que la requête y est partie, et on ne
 * voit jamais l'adresse IP à laquelle il s'est connecté. Or les deux attaques
 * qui comptent passent par là :
 *
 *   • la REDIRECTION — une page publique qui renvoie vers `http://172.18.0.4/…` ;
 *   • le NOM PUBLIC QUI RÉSOUT EN PRIVÉ — le propriétaire d'un domaine écrit ce
 *     qu'il veut dans son DNS.
 *
 * Ici, chaque saut est validé AVANT d'être suivi, et l'adresse IP est vérifiée
 * dans la fonction de résolution que la connexion utilise elle-même : ce qui
 * est contrôlé est ce à quoi l'on se connecte, pas une résolution faite à côté.
 *
 * ⚠️  Aucun cookie, aucun en-tête d'authentification, jamais : le serveur lit le
 *     web comme un inconnu.
 */

export type MotifIllisible = "adresse" | "reseau" | "statut" | "type" | "taille" | "delai";

export class PageIllisibleError extends Error {
  readonly motif: MotifIllisible;
  constructor(motif: MotifIllisible, message: string) {
    super(message);
    this.name = "PageIllisibleError";
    this.motif = motif;
  }
}

export interface PageBrute {
  /** L'adresse FINALE, après redirections. */
  adresse: string;
  statut: number;
  type: string;
  corps: string;
}

const DELAI_MS = 9_000;
const TAILLE_MAX = 1_500_000;
const SAUTS_MAX = 4;

/** La résolution de nom utilisée PAR la connexion : une adresse interne la fait échouer. */
const resolutionSure: net.LookupFunction = (hote, options, rappel) => {
  dns.lookup(hote, { ...(options as dns.LookupOptions), all: true }, (err, adresses) => {
    if (err) return rappel(err, "", 0);
    const liste = adresses as dns.LookupAddress[];
    if (liste.length === 0 || liste.some((a) => ipInterdite(a.address))) {
      return rappel(
        Object.assign(new Error("Cette adresse mène à l'intérieur du réseau : elle n'est pas lue."), { code: "EADRESSEINTERNE" }),
        "",
        0,
      );
    }
    // La connexion demande une adresse, ou toutes : on rend la forme attendue.
    if ((options as dns.LookupOptions).all) {
      (rappel as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, liste);
    } else {
      rappel(null, liste[0].address, liste[0].family);
    }
  });
};

interface Saut {
  statut: number;
  entetes: http.IncomingHttpHeaders;
  corps: Buffer;
}

function unSaut(u: URL, echeance: number, tailleMax: number): Promise<Saut> {
  return new Promise((resolve, reject) => {
    const reste = echeance - Date.now();
    if (reste <= 0) return reject(new PageIllisibleError("delai", "La page n'a pas répondu à temps."));

    const client = u.protocol === "https:" ? https : http;
    const requete = client.request(
      u,
      {
        method: "GET",
        lookup: resolutionSure,
        headers: {
          // Un robot qui se nomme : le site sait qui le lit, et peut le refuser.
          "User-Agent": "Mozilla/5.0 (compatible; NODE-OS/1.0; +https://node-os.fr)",
          Accept: "text/html,application/xhtml+xml;q=0.9,text/plain;q=0.8,*/*;q=0.1",
          "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.6",
          "Accept-Encoding": "gzip, deflate, br",
        },
      },
      (reponse) => {
        const statut = reponse.statusCode ?? 0;
        // Une redirection : on ne lit pas son corps, on rend la main.
        if (statut >= 300 && statut < 400) {
          reponse.resume();
          return resolve({ statut, entetes: reponse.headers, corps: Buffer.alloc(0) });
        }

        const codage = String(reponse.headers["content-encoding"] ?? "").toLowerCase();
        const flux =
          codage === "gzip" || codage === "x-gzip"
            ? reponse.pipe(zlib.createGunzip())
            : codage === "deflate"
              ? reponse.pipe(zlib.createInflate())
              : codage === "br"
                ? reponse.pipe(zlib.createBrotliDecompress())
                : reponse;

        const morceaux: Buffer[] = [];
        let taille = 0;
        // ⚠️  La taille est comptée APRÈS décompression : quelques kilo-octets
        //     compressés peuvent en cacher des giga.
        flux.on("data", (m: Buffer) => {
          taille += m.length;
          if (taille > tailleMax) {
            requete.destroy();
            reject(new PageIllisibleError("taille", "Cette page est trop volumineuse pour être lue."));
            return;
          }
          morceaux.push(m);
        });
        flux.on("end", () => resolve({ statut, entetes: reponse.headers, corps: Buffer.concat(morceaux) }));
        flux.on("error", () => reject(new PageIllisibleError("reseau", "La page n'a pas pu être lue jusqu'au bout.")));
      },
    );

    requete.setTimeout(reste, () => {
      requete.destroy();
      reject(new PageIllisibleError("delai", "La page n'a pas répondu à temps."));
    });
    requete.on("error", (err: NodeJS.ErrnoException) => {
      reject(
        err.code === "EADRESSEINTERNE"
          ? new PageIllisibleError("adresse", err.message)
          : new PageIllisibleError("reseau", "Le site n'a pas pu être joint."),
      );
    });
    requete.end();
  });
}

/** Le jeu de caractères annoncé par l'en-tête, sinon par la page elle-même. */
function jeuDeCaracteres(type: string, corps: Buffer): string {
  const annonce = type.match(/charset=["']?([\w-]+)/i)?.[1];
  if (annonce) return annonce;
  const debut = corps.subarray(0, 2048).toString("latin1");
  return debut.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ?? "utf-8";
}

function decoder(corps: Buffer, jeu: string): string {
  try {
    return new TextDecoder(jeu.toLowerCase()).decode(corps);
  } catch {
    // Un jeu de caractères inconnu : l'UTF-8 lit au moins l'ASCII.
    return new TextDecoder("utf-8").decode(corps);
  }
}

/**
 * Télécharge une page publique. Lève `PageIllisibleError`, qui dit pourquoi.
 *
 * ⚠️  Ne rend QUE du texte (HTML ou texte brut) : un PDF, une image ou une
 *     archive ne sont pas des pages.
 */
export async function telecharger(
  url: string,
  o: { delaiMs?: number; tailleMax?: number } = {},
): Promise<PageBrute> {
  const depart = adressePublique(url);
  if (!depart) throw new PageIllisibleError("adresse", "Cette adresse n'est pas celle d'un site public.");
  let u: URL = depart;

  const echeance = Date.now() + (o.delaiMs ?? DELAI_MS);
  const tailleMax = o.tailleMax ?? TAILLE_MAX;

  for (let saut = 0; saut <= SAUTS_MAX; saut++) {
    // Une adresse IP écrite en clair ne passe pas par la résolution : on la vérifie ici.
    if (net.isIP(u.hostname.replace(/^\[|\]$/g, "")) && ipInterdite(u.hostname)) {
      throw new PageIllisibleError("adresse", "Cette adresse mène à l'intérieur du réseau : elle n'est pas lue.");
    }

    const r = await unSaut(u, echeance, tailleMax);

    if (r.statut >= 300 && r.statut < 400) {
      const vers = String(r.entetes.location ?? "");
      // ⚠️  Chaque saut est validé AVANT d'être suivi : une page publique peut
      //     renvoyer vers une adresse interne.
      let suivante: URL | null = null;
      try {
        suivante = vers ? adressePublique(new URL(vers, u).toString()) : null;
      } catch {
        // Une redirection illisible n'est pas suivie.
      }
      if (!suivante) {
        throw new PageIllisibleError("adresse", "Cette page renvoie vers une adresse qui n'est pas lue.");
      }
      u = suivante;
      continue;
    }

    if (r.statut < 200 || r.statut >= 300) {
      throw new PageIllisibleError("statut", `Le site a répondu ${r.statut} : la page n'est pas disponible.`);
    }
    const type = String(r.entetes["content-type"] ?? "");
    if (!/text\/html|application\/xhtml|text\/plain/i.test(type)) {
      throw new PageIllisibleError("type", "Ce n'est pas une page de texte (un fichier, une image ou un PDF).");
    }
    return { adresse: u.toString(), statut: r.statut, type, corps: decoder(r.corps, jeuDeCaracteres(type, r.corps)) };
  }
  throw new PageIllisibleError("adresse", "Cette page renvoie trop de fois ailleurs.");
}
