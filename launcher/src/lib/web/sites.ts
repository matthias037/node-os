/**
 * Quel SITE une adresse désigne-t-elle — et ce site se lit-il ?
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE LA PREMIÈRE RECHERCHE RÉELLE A MONTRÉ (04/10/2026)
 * ════════════════════════════════════════════════════════════════════════════
 *
 * « Les journaux autour de Bayeux », rejoué sur le vrai web, sans modèle : huit
 * sites lus, et UN seul utile. Quatre étaient des annuaires qui refusent toute
 * lecture automatique (PagesJaunes, Cylex, AllBiz : 403), un cinquième renvoyait
 * vers sa page « abus ». Pendant ce temps, le site du journal lui-même — rendu
 * par la seconde requête — n'était jamais lu : les huit places étaient prises.
 *
 * Deux questions se posent donc avant de lire, et ce module y répond :
 *
 *   • DEUX ADRESSES SONT-ELLES LE MÊME SITE ? Par le domaine enregistrable — et
 *     pas par « les deux derniers mots » : avec cette règle, toutes les
 *     associations en `.asso.fr` n'en faisaient qu'une, et tous les artisans
 *     hébergés sur `wixsite.com` aussi ;
 *   • CE SITE VAUT-IL UNE LECTURE ? Un annuaire fermé ou un réseau social ne
 *     rend ni page ni adresse : le lire, c'est prendre la place d'un site qui en
 *     publie une.
 *
 * ⚠️  PUR : aucune lecture réseau ici.
 */

/**
 * Les suffixes sous lesquels chacun enregistre SON nom : le domaine d'un site y
 * tient en trois mots, pas en deux.
 */
const SUFFIXES_PUBLICS = new Set([
  // La France et ses voisins.
  "asso.fr", "com.fr", "gouv.fr", "nom.fr", "prd.fr", "presse.fr", "tm.fr",
  "co.uk", "org.uk", "ac.uk", "gov.uk", "com.be", "co.at", "com.es", "com.pt",
  // Les hébergeurs où chaque client a son sous-domaine : deux artisans sur
  // « wixsite.com » sont deux sites.
  "wixsite.com", "wordpress.com", "blogspot.com", "blogspot.fr", "e-monsite.com", "jimdofree.com",
  "jimdosite.com", "webnode.fr", "webnode.page", "business.site", "site.pro", "over-blog.com", "canalblog.com",
  "pagesperso-orange.fr", "free.fr", "github.io", "netlify.app", "vercel.app", "webflow.io", "square.site",
  "odoo.com", "mystrikingly.com", "weebly.com", "godaddysites.com", "sumupstore.com", "myshopify.com",
]);

/** Le domaine enregistrable d'un hôte : « www.redaction.actu.fr » → « actu.fr ». */
export function siteDeLHote(hote: string): string {
  const mots = hote.toLowerCase().replace(/\.$/, "").replace(/^www\./, "").split(".");
  if (mots.length <= 2) return mots.join(".");
  const deux = mots.slice(-2).join(".");
  return SUFFIXES_PUBLICS.has(deux) ? mots.slice(-3).join(".") : deux;
}

/** Le site d'une adresse — ou l'adresse elle-même si elle ne se lit pas. */
export function siteDe(url: string): string {
  try {
    return siteDeLHote(new URL(url).hostname);
  } catch {
    return url;
  }
}

/** Deux hôtes sont-ils le même site (au sous-domaine près) ? */
export function memeSite(a: string, b: string): boolean {
  return siteDeLHote(a) === siteDeLHote(b);
}

/**
 * Les sites qu'on ne lit pas pour y chercher des coordonnées.
 *
 * Trois familles, et une seule raison : aucune ne rend l'adresse de quelqu'un.
 *
 *   • les annuaires fermés — ils refusent la lecture automatique (403), ou
 *     cachent le téléphone derrière un bouton et ne publient aucune adresse ;
 *   • les réseaux sociaux — une page s'y lit après connexion ;
 *   • les moteurs et les registres — ils parlent d'une entreprise, pas pour elle.
 *
 * ⚠️  Volontairement COURTE, et faite de noms que tout le monde connaît. Un
 *     annuaire de métier (une fédération, un syndicat de presse) publie souvent
 *     les adresses de ses membres avec la page pour preuve : celui-là se lit.
 */
const SANS_COORDONNEES = new Set([
  // Annuaires généralistes.
  "pagesjaunes.fr", "cylex-locale.fr", "cylex.fr", "infobel.fr", "infobel.com", "allbiz.fr", "e-pro.fr",
  "kompass.com", "mappy.com", "118000.fr", "118712.fr", "yelp.fr", "yelp.com", "tripadvisor.fr", "tripadvisor.com",
  "hoodspot.fr", "justacote.com", "starofservice.com", "europages.fr",
  // Registres d'entreprises.
  "societe.com", "pappers.fr", "verif.com", "manageo.fr", "infogreffe.fr", "societeinfo.com", "data.gouv.fr",
  "bodacc.fr", "score3.fr", "b-reputation.com", "entreprises.lefigaro.fr",
  // Réseaux sociaux et plateformes.
  "facebook.com", "instagram.com", "linkedin.com", "x.com", "twitter.com", "youtube.com", "tiktok.com",
  "pinterest.fr", "pinterest.com", "threads.net", "whatsapp.com", "snapchat.com",
  // Moteurs, encyclopédies, places de marché.
  "google.com", "google.fr", "bing.com", "yahoo.com", "duckduckgo.com", "wikipedia.org", "amazon.fr", "leboncoin.fr",
  "indeed.com", "indeed.fr", "welcometothejungle.com",
]);

/** Vrai si ce site ne rendra aucune coordonnée : un annuaire fermé, un réseau social, un registre. */
export function sansCoordonnees(url: string): boolean {
  let hote: string;
  try {
    hote = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return true;
  }
  // « entreprises.lefigaro.fr » est un registre ; « lefigaro.fr » est un journal.
  return SANS_COORDONNEES.has(hote) || SANS_COORDONNEES.has(siteDeLHote(hote));
}

/** Les lettres et les chiffres d'un texte, sans accents ni casse ni espaces. */
function compact(texte: string): string {
  return texte.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Les petits mots qu'un nom de domaine omet : « La Gazette du Bessin » → gazette-bessin. */
const PETITS_MOTS = /(?:^|[\s'’-])(?:le|la|les|l|de|du|des|d|et|en|au|aux|a)(?=$|[\s'’-])/giu;

/**
 * Ce site est-il CELUI de ce nom — et non une page qu'un tiers lui consacre ?
 *
 * Le nom de domaine d'une maison reprend presque toujours son nom :
 * « ouest-france.fr », « lamanchelibre.fr », « gazette-bessin.fr ». Un annuaire
 * qui parle d'elle porte le sien : « kelest.fr », « mairie.biz ».
 *
 * ⚠️  Un OUI est fiable ; un NON ne prouve rien — « mm-bois.fr » est bien le site
 *     de la Menuiserie Martin. On ne s'en sert donc que pour PRÉFÉRER un site,
 *     jamais pour en écarter un.
 */
export function estChezLui(nom: string, url: string): boolean {
  const etiquette = compact(siteDe(url).split(".")[0]);
  if (etiquette.length < 5) return false;
  const entier = compact(nom);
  const sansPetitsMots = compact(nom.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(PETITS_MOTS, " "));
  return (
    entier.includes(etiquette) ||
    sansPetitsMots.includes(etiquette) ||
    (sansPetitsMots.length >= 5 && etiquette.includes(sansPetitsMots))
  );
}

/**
 * Le titre d'une fiche d'annuaire : « …, Tél, Adresse, Horaires », « … (avis,
 * adresse et horaires) », « … | 02 31 51 65 60 | Bayeux ».
 *
 * Deux mots de fiche dans un titre, ou un numéro de téléphone : personne ne
 * titre ainsi sa propre page.
 */
export function titreDAnnuaire(titre: string): boolean {
  const mots = titre.match(/\b(?:adresse|horaires?|t(?:é|e)l(?:(?:é|e)phone)?|avis|itin(?:é|e)raire|plan d['’]acc(?:è|e)s|num(?:é|e)ro)\b/gi) ?? [];
  if (new Set(mots.map((m) => m.toLowerCase().slice(0, 4))).size >= 2) return true;
  return /(?:(?:\+|00)33[\s.-]?[1-9]|0[1-9])(?:[\s.-]?\d{2}){4}/.test(titre);
}
