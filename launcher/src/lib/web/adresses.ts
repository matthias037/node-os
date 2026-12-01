/**
 * Quelles adresses le serveur a-t-il le droit d'aller lire ?
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LE SERVEUR VA CHERCHER UNE ADRESSE QU'IL N'A PAS CHOISIE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Un agent qui lit le web reçoit ses adresses d'un moteur de recherche, d'une
 * page, ou d'un modèle qui les recopie. Aucune de ces trois sources n'est à
 * nous. Or le launcher vit sur un réseau où se trouvent aussi la base de
 * données, les sites des clients et la plateforme d'agents — dont plusieurs
 * routes répondent sans authentification, parce qu'elles ne sont joignables que
 * de l'intérieur. Une page qui ferait lire `http://10.0.0.5/…` ferait donc du
 * launcher le messager d'un tiers auprès de ses propres services.
 *
 * Deux contrôles, et le second est celui qui compte :
 *
 *   1. le NOM — ni adresse locale, ni adresse IP privée écrite en clair, ni nom
 *      sans point (un nom de conteneur) ;
 *   2. l'ADRESSE RÉSOLUE — un nom parfaitement public peut désigner une adresse
 *      privée : il suffit que son propriétaire le décide dans son DNS. C'est
 *      donc l'adresse IP obtenue AU MOMENT DE LA CONNEXION qui est vérifiée
 *      (`acces.ts`), pas seulement la chaîne de caractères.
 *
 * ⚠️  PUR : importé par les tests, sans réseau.
 */

/** Une adresse IPv4 écrite en clair, décomposée — ou null. */
function octets(ip: string): number[] | null {
  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const o = m.slice(1).map(Number);
  return o.every((n) => n >= 0 && n <= 255) ? o : null;
}

function ipv4Interdite([a, b]: number[]): boolean {
  if (a === 0 || a === 10 || a === 127) return true; // « ce réseau », privé, bouclage
  if (a === 100 && b >= 64 && b <= 127) return true; // partagé entre opérateurs
  if (a === 169 && b === 254) return true; // lien local — dont les métadonnées des hébergeurs
  if (a === 172 && b >= 16 && b <= 31) return true; // privé — le réseau de Docker
  if (a === 192 && b === 168) return true; // privé
  if (a === 192 && b === 0) return true; // réservé
  if (a === 198 && (b === 18 || b === 19)) return true; // bancs d'essai
  return a >= 224; // multidiffusion, réservé, diffusion
}

/**
 * Vrai si cette adresse IP n'est pas une adresse publique d'Internet.
 *
 * ⚠️  Dans le doute, c'est OUI : une forme qu'on ne sait pas lire est refusée.
 */
export function ipInterdite(ip: string): boolean {
  const brut = ip.trim().toLowerCase().replace(/^\[|\]$/g, "");

  const v4 = octets(brut);
  if (v4) return ipv4Interdite(v4);

  if (!brut.includes(":")) return true; // ni IPv4 ni IPv6 : on ne sait pas ce que c'est

  // Une adresse IPv4 habillée en IPv6 (« ::ffff:10.0.0.5 ») reste une IPv4.
  const habillee = brut.match(/^(?:::ffff:|64:ff9b::)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (habillee) {
    const o = octets(habillee[1]);
    return o ? ipv4Interdite(o) : true;
  }
  // La même, écrite en hexadécimal (« ::ffff:a00:5 ») : refusée en bloc.
  if (brut.startsWith("::ffff:")) return true;

  if (brut === "::" || brut === "::1") return true; // indéfinie, bouclage
  const tete = brut.split(":")[0];
  if (/^f[cd]/.test(tete)) return true; // fc00::/7 — privé
  if (/^fe[89ab]/.test(tete)) return true; // fe80::/10 — lien local
  if (/^ff/.test(tete)) return true; // multidiffusion
  return false;
}

/** Vrai si le NOM d'hôte désigne visiblement autre chose qu'un site public. */
function hoteInterdit(hote: string): boolean {
  const h = hote.toLowerCase().replace(/\.$/, "");
  if (!h) return true;
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (octets(h) || h.includes(":") || h.startsWith("[")) return ipInterdite(h);
  // Un entier seul (« 2130706433 ») ou de l'hexadécimal (« 0x7f000001 ») : des
  // écritures d'adresses IP que certains analyseurs acceptent.
  if (/^(?:0x[0-9a-f]+|\d+)$/.test(h)) return true;
  // Un hôte sans point n'est pas un domaine public : c'est un nom de conteneur.
  return !h.includes(".");
}

/**
 * L'adresse, si le serveur a le droit d'aller la lire ; sinon null.
 *
 * `http` et `https` seulement, sans identifiants, sur le port habituel, vers un
 * nom d'hôte public.
 */
export function adressePublique(url: string): URL | null {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  // Un port inhabituel n'est pas un site : c'est un service.
  if (u.port && u.port !== "80" && u.port !== "443") return null;
  if (hoteInterdit(u.hostname)) return null;
  return u;
}
