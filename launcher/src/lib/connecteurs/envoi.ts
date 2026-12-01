import "server-only";

import dns from "node:dns";
import https from "node:https";
import { BlockList, isIP } from "node:net";

/**
 * L'envoi vers l'extérieur — le seul endroit d'où un connecteur écrit.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI PAS `fetch`
 * ════════════════════════════════════════════════════════════════════════════
 *
 * `fetch` résout le nom, se connecte, suit les redirections — sans qu'on puisse
 * regarder entre les étapes. Or l'adresse vient d'un client, et notre serveur
 * voit des machines qu'Internet ne voit pas : la base, Redis, Frappe, le
 * créateur de sites. Contrôler le NOM à la saisie ne suffit pas, parce qu'un
 * nom public peut désigner une adresse interne — et peut en changer entre le
 * contrôle et la connexion.
 *
 * Ici, le contrôle porte sur l'adresse IP AU MOMENT où la connexion s'ouvre :
 * la résolution passe par `resolutionGardee`, qui refuse dès qu'une des
 * adresses rendues n'est pas publique. Il n'y a pas d'écart entre « vérifiée »
 * et « utilisée » — c'est la même.
 *
 * Trois choses en découlent, toutes voulues :
 *
 *   • aucune redirection n'est suivie. Une réponse 3xx est un échec dit comme
 *     tel : sinon le contrôle ne vaudrait que pour le premier saut ;
 *   • https seulement, port 443 seulement ;
 *   • la réponse est lue sur 2 Ko au plus. On n'en attend qu'un « ok » — ce
 *     n'est pas un moyen de rapatrier un contenu.
 */

// ── Les adresses qu'on ne joint jamais ──────────────────────────────────────
const INTERDITES = new BlockList();
for (const [reseau, prefixe] of [
  ["0.0.0.0", 8], // « ce réseau »
  ["10.0.0.0", 8], // privé
  ["100.64.0.0", 10], // partagé entre opérateurs (CGNAT)
  ["127.0.0.0", 8], // la machine elle-même
  ["169.254.0.0", 16], // lien local — dont les métadonnées des hébergeurs
  ["172.16.0.0", 12], // privé — et les réseaux de Docker
  ["192.0.0.0", 24],
  ["192.0.2.0", 24], // documentation
  ["192.168.0.0", 16], // privé
  ["198.18.0.0", 15], // bancs d'essai
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multidiffusion
  ["240.0.0.0", 4], // réservé, diffusion comprise
] as const) {
  INTERDITES.addSubnet(reseau, prefixe, "ipv4");
}
for (const [reseau, prefixe] of [
  ["::", 128], // non spécifiée
  ["::1", 128], // la machine elle-même
  ["64:ff9b::", 96], // traduction vers IPv4 : atteindrait une adresse privée par détour
  ["100::", 64], // rejet
  ["2001::", 32], // Teredo
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4 : même détour
  ["fc00::", 7], // privé
  ["fe80::", 10], // lien local
  ["ff00::", 8], // multidiffusion
] as const) {
  INTERDITES.addSubnet(reseau, prefixe, "ipv6");
}

/** Vrai si cette adresse IP est joignable depuis Internet — donc pas chez nous. */
export function adressePublique(ip: string): boolean {
  const famille = isIP(ip);
  if (famille === 0) return false;
  // Une adresse IPv4 écrite en IPv6 (« ::ffff:10.0.0.1 ») est jugée comme
  // l'IPv4 qu'elle est : `BlockList` fait la conversion.
  return !INTERDITES.check(ip, famille === 6 ? "ipv6" : "ipv4");
}

export type MotifEnvoi = "adresse_interne" | "injoignable" | "delai" | "certificat" | "adresse";

/** L'envoi n'a pas eu lieu : il n'y a pas de réponse à lire. */
export class EnvoiImpossible extends Error {
  readonly motif: MotifEnvoi;
  constructor(motif: MotifEnvoi, message: string) {
    super(message);
    this.name = "EnvoiImpossible";
    this.motif = motif;
  }
}

type Resolveur = (
  hote: string,
  options: dns.LookupAllOptions,
  rappel: (err: NodeJS.ErrnoException | null, adresses: dns.LookupAddress[]) => void,
) => void;

/**
 * Une résolution de nom qui refuse les adresses internes.
 *
 * ⚠️  TOUTES les adresses rendues doivent être publiques, pas seulement la
 *     première : Node en essaie plusieurs à la suite (IPv6, puis IPv4), et un
 *     nom qui mêle une adresse publique et une adresse interne est précisément
 *     la forme que prend un contournement.
 */
export function resolutionGardee(resoudre: Resolveur = dns.lookup as Resolveur) {
  return (hote: string, options: unknown, rappel: (...args: unknown[]) => void) => {
    const demande = typeof options === "object" && options !== null ? (options as dns.LookupOptions) : {};
    resoudre(hote, { ...demande, all: true }, (err, adresses) => {
      if (err) return rappel(err);
      if (adresses.length === 0 || adresses.some((a) => !adressePublique(a.address))) {
        return rappel(
          Object.assign(new Error(`« ${hote} » désigne une adresse de réseau interne.`), { code: "ENODE_INTERNE" }),
        );
      }
      if (demande.all) rappel(null, adresses);
      else rappel(null, adresses[0].address, adresses[0].family);
    });
  };
}

export interface ReponseEnvoi {
  statut: number;
  /** Le début de la réponse, pour dire ce que le service a répondu. */
  corps: string;
  /** Ce que le service demande d'attendre avant de réessayer, en secondes. */
  attendreS: number | null;
}

const TAILLE_LUE = 2048;

/** Le transport, injecté par les tests pour viser un serveur local sans certificat. */
export interface Transport {
  requete: typeof https.request;
  resolution: ReturnType<typeof resolutionGardee>;
  /** Le seul protocole admis. */
  protocole: "https:" | "http:";
  /** Le port habituel du protocole : c'est le seul admis. */
  port: number;
}

const TRANSPORT_HTTPS: Transport = { requete: https.request, resolution: resolutionGardee(), protocole: "https:", port: 443 };

/**
 * Envoie un corps JSON à une adresse https, et rend la réponse — quelle qu'elle
 * soit. Seule l'impossibilité d'envoyer lève (`EnvoiImpossible`).
 */
export function poster(
  adresse: string,
  corps: string,
  enTetes: Record<string, string> = {},
  o: { delaiMs?: number; transport?: Transport } = {},
): Promise<ReponseEnvoi> {
  const transport = o.transport ?? TRANSPORT_HTTPS;
  const delaiMs = o.delaiMs ?? 8000;

  return new Promise((resolve, reject) => {
    let url: URL;
    try {
      url = new URL(adresse);
    } catch {
      reject(new EnvoiImpossible("adresse", "Adresse illisible."));
      return;
    }
    // Ce que la saisie a déjà refusé est refusé de nouveau ici : cette fonction
    // est la dernière porte avant le réseau, elle ne suppose rien de qui l'appelle.
    if (url.protocol !== transport.protocole) {
      reject(new EnvoiImpossible("adresse", "Protocole non admis."));
      return;
    }
    if (url.username || url.password) {
      reject(new EnvoiImpossible("adresse", "L'adresse porte un identifiant."));
      return;
    }
    // ⚠️  Un hôte écrit en chiffres ne passe JAMAIS par la résolution de nom :
    //     Node s'y connecte directement, et la garde ci-dessus ne serait pas
    //     consultée. Il est donc refusé ici, quoi qu'en ait dit la saisie.
    const hote = url.hostname.replace(/^\[|\]$/g, "");
    if (isIP(hote) !== 0) {
      reject(new EnvoiImpossible("adresse_interne", "L'adresse désigne une machine par ses chiffres."));
      return;
    }
    if (url.port && Number(url.port) !== transport.port) {
      reject(new EnvoiImpossible("adresse", "Port non admis."));
      return;
    }

    let fini = false;
    const terminer = (fn: () => void) => {
      if (fini) return;
      fini = true;
      clearTimeout(garde);
      fn();
    };

    const requete = transport.requete(
      url,
      {
        method: "POST",
        port: transport.port,
        // Une connexion par envoi : aucune connexion gardée ouverte vers l'outil
        // d'un client entre deux relèves.
        agent: false,
        lookup: transport.resolution as never,
        headers: {
          "Content-Type": "application/json; charset=UTF-8",
          "Content-Length": String(Buffer.byteLength(corps, "utf8")),
          "User-Agent": "NODE-OS-Connecteurs/1.0 (+https://node-os.fr)",
          ...enTetes,
        },
      },
      (reponse) => {
        const morceaux: Buffer[] = [];
        let lus = 0;
        reponse.on("data", (m: Buffer) => {
          if (lus < TAILLE_LUE) morceaux.push(m.subarray(0, TAILLE_LUE - lus));
          lus += m.length;
          // Le reste ne nous intéresse pas : on coupe plutôt que de télécharger.
          if (lus >= TAILLE_LUE) reponse.destroy();
        });
        const rendre = () =>
          terminer(() => {
            const attente = Number(reponse.headers["retry-after"]);
            resolve({
              statut: reponse.statusCode ?? 0,
              corps: Buffer.concat(morceaux).toString("utf8").trim(),
              attendreS: Number.isFinite(attente) && attente > 0 ? Math.ceil(attente) : null,
            });
          });
        reponse.on("end", rendre);
        reponse.on("close", rendre);
        reponse.on("error", rendre);
      },
    );

    // Un seul délai pour TOUT l'échange : la résolution, la connexion, l'envoi
    // et la réponse. Un service qui accepte la connexion puis ne dit plus rien
    // ne doit pas retenir la relève de tous les autres.
    const garde = setTimeout(() => {
      requete.destroy();
      terminer(() => reject(new EnvoiImpossible("delai", `Aucune réponse en ${Math.round(delaiMs / 1000)} secondes.`)));
    }, delaiMs);

    requete.on("error", (err: NodeJS.ErrnoException) => {
      terminer(() => {
        if (err.code === "ENODE_INTERNE") {
          reject(new EnvoiImpossible("adresse_interne", err.message));
        } else if (/CERT|SSL|TLS|self.signed|altnames/i.test(`${err.code ?? ""} ${err.message}`)) {
          reject(new EnvoiImpossible("certificat", "Le certificat de sécurité de ce service n'est pas valide."));
        } else {
          reject(new EnvoiImpossible("injoignable", "Le service n'a pas pu être joint."));
        }
      });
    });

    requete.end(corps);
  });
}
