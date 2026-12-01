/**
 * Le texte d'une note, tel qu'on le lit sur la fiche.
 *
 * ── Pourquoi ce module ──────────────────────────────────────────────────────
 *
 * Le contenu d'une `FCRM Note` est, côté Frappe, un éditeur de texte riche :
 * les notes écrites par le copilote, par un import ou par l'interface de
 * Frappe CRM sont du HTML (`<p><strong>Adresse :</strong> …</p>`). La fiche
 * les affichait telles quelles : balises et entités en clair (« D&#x27;EMPLOI »),
 * et les notes tapées dans NØDE OS perdaient leurs retours à la ligne
 * (signalé par Matthias le 30/09/2026).
 *
 * On en tire donc des SEGMENTS — du texte, qui garde ses retours à la ligne, et
 * des liens — que la fiche rend avec React. Aucun HTML n'est jamais injecté :
 * une balise hostile (`<img onerror=…>`) disparaît, et seul un lien `http(s)`
 * devient cliquable.
 */

export type SegmentNote = { type: "texte"; valeur: string } | { type: "lien"; href: string; texte: string };

const ENTITES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** « &#x27; », « &amp; », « &nbsp; » → leurs caractères. */
function decoderEntites(v: string): string {
  return v.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (tout, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : tout;
    }
    return ENTITES[code.toLowerCase()] ?? tout;
  });
}

/** Un lien n'est gardé que s'il mène vers le web : jamais `javascript:` ni `data:`. */
function lienSur(href: string): string | null {
  const h = decoderEntites(href).trim();
  return /^https?:\/\/[^\s<>"']+$/i.test(h) ? h : null;
}

const URL_NUE = /(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])/gi;

/** Découpe un texte brut en texte et liens (les adresses web nues deviennent cliquables). */
function lierLesAdresses(texte: string): SegmentNote[] {
  const segments: SegmentNote[] = [];
  let depuis = 0;
  for (const m of texte.matchAll(URL_NUE)) {
    const debut = m.index ?? 0;
    if (debut > depuis) segments.push({ type: "texte", valeur: texte.slice(depuis, debut) });
    segments.push({ type: "lien", href: m[0], texte: m[0] });
    depuis = debut + m[0].length;
  }
  if (depuis < texte.length) segments.push({ type: "texte", valeur: texte.slice(depuis) });
  return segments;
}

const RESSEMBLE_A_DU_HTML = /<\/?(p|br|div|strong|b|em|i|u|a|ul|ol|li|span|h[1-6])\b[^>]*>/i;

/**
 * Les segments d'une note, prêts à rendre. Un texte sans balise reste tel quel
 * (retours à la ligne compris) ; du HTML est ramené à son texte et à ses liens.
 */
export function segmentsDeNote(valeur: string): SegmentNote[] {
  if (!RESSEMBLE_A_DU_HTML.test(valeur)) return lierLesAdresses(valeur.trim());

  // 1. Les liens d'abord, remplacés par un marqueur que le reste ne touche pas.
  const liens: { href: string | null; texte: string }[] = [];
  let html = valeur.replace(/<a\b[^>]*?href\s*=\s*("([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi, (_t, _g, h1, h2, contenu) => {
    liens.push({ href: lienSur(h1 ?? h2 ?? ""), texte: decoderEntites(String(contenu).replace(/<[^>]*>/g, "")).trim() });
    return `\u0000${liens.length - 1}\u0000`;
  });

  // 2. Les fins de bloc deviennent des retours à la ligne, le reste des balises disparaît.
  html = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "• ")
    .replace(/<[^>]*>/g, "");
  const texte = decoderEntites(html)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  // 3. On remet les liens à leur place ; un lien douteux ne garde que son texte.
  //    `split` avec un groupe capturant : les indices IMPAIRS sont les marqueurs
  //    (un texte qui ne serait que des chiffres, « 2024 », n'est pas un lien).
  const segments: SegmentNote[] = [];
  texte.split(/\u0000(\d+)\u0000/).forEach((morceau, i) => {
    if (i % 2 === 1) {
      const l = liens[Number(morceau)];
      if (l?.href) segments.push({ type: "lien", href: l.href, texte: l.texte || l.href });
      else if (l?.texte) segments.push({ type: "texte", valeur: l.texte });
    } else if (morceau) {
      segments.push(...lierLesAdresses(morceau));
    }
  });
  return segments;
}

/** Le même contenu en texte seul, pour un champ de saisie. */
export function texteDeNote(valeur: string): string {
  return segmentsDeNote(valeur)
    .map((s) => (s.type === "texte" ? s.valeur : s.texte === s.href ? s.href : `${s.texte} : ${s.href}`))
    .join("");
}
