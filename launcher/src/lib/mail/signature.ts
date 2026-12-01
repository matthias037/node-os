import "server-only";

/**
 * La signature : des champs, jamais du HTML.
 *
 * ── Pourquoi Frappe ne peut pas rendre ce service ───────────────────────────
 *
 * Deux champs existent chez lui, et aucun des deux ne part :
 *
 *   • `User.email_signature` est GLOBALE par personne. Pierre, qui écrit depuis
 *     `pierre@` et depuis `compta@`, ne peut pas signer autrement.
 *   • `Email Account.signature` n'est lue que sur le compte `default_outgoing`
 *     — jamais celle de la boîte qui envoie réellement.
 *
 * ⚠️  Et surtout : `email.make` force `add_signature=False` (email.py:107), donc
 *     `flags.skip_add_signature` est vrai et `before_save` n'appelle JAMAIS
 *     `set_signature_in_email_content`. Le piège est qu'on peut passer une
 *     journée à imiter le HTML de l'éditeur Quill que cette méthode exige — un
 *     `<div class="ql-editor read-mode">` sans lequel elle sort immédiatement —
 *     pour obtenir exactement le même résultat qu'aujourd'hui, sans une erreur,
 *     sans une ligne de journal.
 *
 *     Passer `add_signature: 1` dans le corps REST ne marche pas non plus : le
 *     paramètre n'est pas déclaré, il tombe dans `**kwargs`, déclenche un
 *     avertissement de dépréciation et est jeté. L'appel répond 200.
 *
 * C'est donc à NOUS de composer la signature, et c'est le seul endroit possible.
 *
 * ── Pourquoi des champs et pas un éditeur riche ─────────────────────────────
 *
 * ⚠️  Le réflexe serait d'accepter du HTML et de l'assainir. Mesuré sur notre
 *     instance : `sanitize_html` de Frappe retire les scripts mais laisse
 *     passer `<style>`, `@import url(…)`, `position:fixed;z-index:99999` et
 *     `<form action="https://evil.test">`. Une signature suffirait à recouvrir
 *     un écran d'un faux formulaire de connexion, sans une ligne de JavaScript.
 *     Et `frappe.db.set_value` contourne l'assainissement en entier.
 *
 *     Écrire notre propre désinfecteur nous ferait entrer dans une course
 *     d'armements dont nous n'avons aucun besoin métier : une signature de PME
 *     est une carte de visite.
 *
 * Tout ce qui sort d'ici passe par `echapper`. Une balise saisie par un client
 * devient du texte littéral : visible, inerte, et corrigeable par lui.
 */

/** Les champs d'une signature. Tous facultatifs, tous du texte simple. */
export interface Signature {
  nom?: string;
  fonction?: string;
  societe?: string;
  telephone?: string;
  mobile?: string;
  siteWeb?: string;
  adresse?: string;
  /** Ligne libre : mentions légales, RCS, capital, phrase environnementale. */
  mentions?: string;
  /** URL https d'un logo. Jamais un `data:` ni un téléversement. */
  logo?: string;
}

/** Plafond par champ, en CARACTÈRES et non en octets. */
const MAX_CHAMP = 200;
const MAX_MENTIONS = 600;

/**
 * Échappement HTML.
 *
 * ⚠️  Les cinq caractères, y compris l'apostrophe et le guillemet : la valeur
 *     peut finir dans un attribut (`href`, `src`), et n'échapper que `<` et `&`
 *     suffit à en sortir. On ne se fie pas au contexte d'insertion — le même
 *     texte voyage vers le corps du message ET vers un attribut.
 */
export function echapper(v: string): string {
  return v
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Ramène une valeur saisie à une ligne unique, bornée.
 *
 * ⚠️  TOUTES les frontières de ligne, pas seulement `\r\n`. Notre nettoyage
 *     d'objet d'e-mail était plus étroit que celui de Frappe, qui coupe sur
 *     `str.splitlines` : la tabulation verticale, le saut de page, les
 *     séparateurs de fichier/groupe/enregistrement, le retour ligne suivant
 *     (U+0085) et les séparateurs Unicode de ligne et de paragraphe passaient.
 *     Ils ne franchissent pas l'en-tête — Frappe les retire là — mais ils sont
 *     stockés tels quels et réaffichés : un objet qui se casse en deux dans nos
 *     listes, sans cause visible.
 */
function propre(v: unknown, max = MAX_CHAMP): string {
  if (typeof v !== "string") return "";
  return v
    .replace(/[\r\n\v\f\u001c\u001d\u001e\u0085\u2028\u2029]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, max);
}

/**
 * URL de logo acceptable.
 *
 * ⚠️  `https` exclusivement, et aucun `data:`. Un `data:` gonflerait le message
 *     de plusieurs centaines de kilo-octets à chaque envoi, et surtout il
 *     ferait de la signature un objet dont la taille échappe au plafond par
 *     champ. Un `http:` ferait afficher un avertissement de contenu mixte chez
 *     une partie des destinataires.
 */
function logoValide(v: unknown): string {
  if (typeof v !== "string" || !v) return "";
  try {
    const u = new URL(v);
    return u.protocol === "https:" ? u.toString().slice(0, 500) : "";
  } catch {
    return "";
  }
}

/** Normalise ce qui arrive du navigateur. Rien d'autre n'entre en base. */
export function lireSignature(brut: unknown): Signature | null {
  if (!brut || typeof brut !== "object") return null;
  const b = brut as Record<string, unknown>;
  const s: Signature = {
    nom: propre(b.nom),
    fonction: propre(b.fonction),
    societe: propre(b.societe),
    telephone: propre(b.telephone, 40),
    mobile: propre(b.mobile, 40),
    siteWeb: propre(b.siteWeb, 200),
    adresse: propre(b.adresse, 300),
    mentions: propre(b.mentions, MAX_MENTIONS),
    logo: logoValide(b.logo),
  };
  // Une signature entièrement vide vaut « pas de signature » : la stocker
  // ferait afficher un bloc vide au bas de chaque message.
  return Object.values(s).some((v) => v) ? s : null;
}

/** Une adresse de site, ramenée à une URL sûre et à un libellé lisible. */
function lienSite(v: string): { href: string; libelle: string } | null {
  if (!v) return null;
  const candidat = /^https?:\/\//i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(candidat);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return { href: u.toString(), libelle: u.host + (u.pathname === "/" ? "" : u.pathname) };
  } catch {
    return null;
  }
}

/**
 * Compose le bloc HTML d'une signature.
 *
 * Style EN LIGNE et tableau-free : les clients de messagerie ignorent les
 * feuilles de style, et beaucoup retirent purement et simplement un `<style>`.
 * Un bloc qui se dégrade proprement en texte vaut mieux qu'une mise en page qui
 * s'effondre chez la moitié des destinataires.
 */
function bloc(s: Signature): string {
  const l: string[] = [];

  const identite = [s.nom, s.fonction]
    .filter((v): v is string => Boolean(v))
    .map(echapper)
    .join(" — ");
  if (identite) l.push(`<strong>${identite}</strong>`);
  if (s.societe) l.push(echapper(s.societe));
  if (s.adresse) l.push(echapper(s.adresse));

  const tels = [
    s.telephone ? `Tél. ${echapper(s.telephone)}` : "",
    s.mobile ? `Mob. ${echapper(s.mobile)}` : "",
  ].filter(Boolean);
  if (tels.length) l.push(tels.join(" · "));

  const site = lienSite(s.siteWeb ?? "");
  if (site) {
    l.push(`<a href="${echapper(site.href)}" style="color:#1a5fb4">${echapper(site.libelle)}</a>`);
  }

  const corps = l.length
    ? `<div style="font-size:13px;line-height:1.5;color:#444">${l.join("<br>")}</div>`
    : "";

  const logo = s.logo
    ? `<div style="margin-bottom:8px"><img src="${echapper(s.logo)}" alt="" style="max-height:56px;max-width:220px;border:0"></div>`
    : "";

  const mentions = s.mentions
    ? `<div style="margin-top:8px;font-size:11px;line-height:1.4;color:#888">${echapper(s.mentions)}</div>`
    : "";

  return logo + corps + mentions;
}

/**
 * Le bloc complet à coller au bas d'un message : la personne, puis la boîte.
 *
 * L'ordre compte : le destinataire cherche d'abord à qui il répond, ensuite de
 * quelle maison. Une boîte partagée sans signature nominative parlerait d'une
 * seule voix pour trois personnes — c'est précisément ce que le second niveau
 * existe pour éviter.
 *
 * Le séparateur `-- ` suivi d'un saut de ligne est la convention historique des
 * signatures (RFC 3676 §4.3) : les clients qui la reconnaissent replient le
 * bloc au lieu de le citer dans chaque réponse.
 */
export function signatureHtml(params: {
  membre: Signature | null;
  boite: Signature | null;
}): string {
  const morceaux = [params.membre, params.boite]
    .filter((s): s is Signature => Boolean(s))
    .map(bloc)
    .filter(Boolean);
  if (morceaux.length === 0) return "";
  return (
    `<div style="margin-top:20px;padding-top:12px;border-top:1px solid #e3e3e3">` +
    `<div style="display:none">-- </div>` +
    morceaux.join(`<div style="height:10px"></div>`) +
    `</div>`
  );
}

/**
 * Compose le corps complet d'un message : texte saisi + signature.
 *
 * ⚠️  L'ÉCHAPPEMENT EST FAIT ICI, ET NULLE PART AILLEURS. Le corps précédent
 *     interpolait la saisie sans échapper (`<p>${ligne}</p>`) : un client qui
 *     écrivait « tarif < 500 € » envoyait un message tronqué, et une saisie
 *     hostile passait telle quelle dans le HTML du message.
 *
 *     Y concaténer la signature sans trancher d'abord cette question aurait
 *     produit une variable où coexistent du texte non échappé et du HTML de
 *     confiance, sans marqueur pour les distinguer — la forme exacte de défaut
 *     que la relecture suivante ne voit pas. D'où une seule fonction, dont le
 *     nom dit que le résultat est du HTML fini.
 */
export function corpsHtml(texte: string, signature: string): string {
  const paragraphes = texte
    .split("\n")
    .map((l) => `<p style="margin:0 0 10px">${l ? echapper(l) : "&nbsp;"}</p>`)
    .join("");
  return paragraphes + signature;
}
