import "server-only";

import { LOGO_CID } from "@/lib/mail/logo";

/**
 * Enveloppe commune à tous les e-mails de la plateforme.
 *
 * ── Pourquoi une enveloppe partagée ─────────────────────────────────────────
 *
 * Trois messages écrits séparément, ce sont trois en-têtes qui divergent au
 * premier changement de marque et trois pieds de page dont un seul reste à
 * jour. Le pied porte des mentions légales : celui qui n'est pas à jour est un
 * manquement, pas une inélégance.
 *
 * ── Ce qui gouverne la mise en forme ────────────────────────────────────────
 *
 * Les clients de messagerie ne sont pas des navigateurs. Outlook rend le HTML
 * avec le moteur de Word : ni flexbox, ni grid, ni feuille de style externe, ni
 * `border-radius` fiable. D'où :
 *
 *   • des tableaux imbriqués, seule mise en page portable ;
 *   • des styles EN LIGNE, seuls respectés partout ;
 *   • une largeur fixe de 560 px, sous le pli de tous les clients ;
 *   • aucune image distante — le logo voyage en pièce jointe « inline ».
 *
 * ── Le pied de page n'est pas décoratif ─────────────────────────────────────
 *
 * Un message transactionnel doit dire POURQUOI il a été reçu et par QUI il est
 * envoyé. C'est ce qui le distingue d'un envoi non sollicité, aux yeux du
 * destinataire comme des filtres anti-spam — et c'est ce que le RGPD attend
 * d'une communication portant sur des données personnelles.
 */

const LARGEUR = 560;

const POLICE =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** Palette reprise de l'application, en dur : un e-mail ne se re-thème pas. */
const COULEURS = {
  fond: "#f5f5f4",
  carte: "#ffffff",
  bordure: "#e7e5e4",
  encre: "#1c1917",
  encreDouce: "#57534e",
  encrePale: "#78716c",
  encreFaible: "#a8a29e",
  accent: "#be123c",
} as const;

export function echapperHtml(valeur: string): string {
  return valeur
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Identité de l'éditeur, affichée en pied de chaque message.
 *
 * ⚠️  Deux noms, deux rôles. `NODE_OS_EDITEUR_LEGAL` porte la DÉNOMINATION
 *     immatriculée — celle qui engage, publiée dans les mentions légales.
 *     `NODE_OS_LEGAL_ENSEIGNE` porte le nom commercial, celui sous lequel le
 *     destinataire nous connaît. C'est le second qui s'affiche ici ; voir le
 *     commentaire de `affichage`.
 *
 * ⚠️  Le lien vers la politique de confidentialité n'est affiché QUE s'il est
 *     renseigné. Un pied de page qui promet une politique et mène à une page
 *     inexistante est pire que pas de lien du tout — c'est une promesse
 *     vérifiable, et fausse.
 */
function identiteEditeur() {
  return {
    // ── Ce qui s'affiche au copyright : l'ENSEIGNE ─────────────────────────
    //
    // La dénomination immatriculée engage, et vit dans les mentions légales
    // (`config/legal.ts`). Le copyright d'un e-mail, lui, désigne le nom
    // sous lequel le destinataire nous connaît. Écrire une raison sociale qu'il
    // n'a jamais vue lui ferait douter de l'expéditeur — l'effet exactement
    // contraire à celui recherché.
    //
    // L'identification légale n'en souffre pas : elle est assurée par l'adresse
    // d'expédition et par le lien vers les mentions, tous deux dans ce pied.
    affichage: (
      process.env.NODE_OS_LEGAL_ENSEIGNE ||
      process.env.NODE_OS_EDITEUR_LEGAL ||
      "NØDE OS"
    ).trim(),
    confidentialite: (process.env.NODE_OS_URL_CONFIDENTIALITE ?? "").trim(),
    conditions: (process.env.NODE_OS_URL_CONDITIONS ?? "").trim(),
    anneeDebut: (process.env.NODE_OS_ANNEE_CREATION ?? "").trim(),
  };
}

/** « 2026 » ou « 2024–2026 » selon que l'année de création est connue. */
function periodeCopyright(anneeDebut: string, anneeCourante: number): string {
  const debut = Number(anneeDebut);
  if (!debut || debut >= anneeCourante) return String(anneeCourante);
  return `${debut}–${anneeCourante}`;
}

export interface Bouton {
  libelle: string;
  href: string;
}

export interface ContenuMail {
  /** Ligne d'accroche, en gras sous le logo. */
  titre: string;
  /** Paragraphes du corps. HTML déjà échappé par l'appelant. */
  paragraphes: string[];
  bouton?: Bouton;
  /** Bloc mis en avant — un code, une adresse. */
  encadre?: string;
  /** Précisions sous le bouton : validité, marche à suivre. */
  notes?: string[];
  /**
   * Raison de la réception, en pied. OBLIGATOIRE : c'est elle qui explique au
   * destinataire pourquoi ce message lui arrive, et ce qu'il se passe s'il
   * l'ignore.
   */
  raison: string;
}

/** Assemble le HTML complet d'un message. */
export function enveloppeHtml(contenu: ContenuMail): string {
  const editeur = identiteEditeur();
  const annee = new Date().getFullYear();

  const paragraphes = contenu.paragraphes
    .map(
      (p) =>
        `<p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:${COULEURS.encreDouce};">${p}</p>`,
    )
    .join("");

  const encadre = contenu.encadre
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px 0;"><tr>
        <td align="center" style="background:${COULEURS.fond};border:1px solid ${COULEURS.bordure};padding:18px 12px;">
          <span style="font-family:'SF Mono',Menlo,Consolas,monospace;font-size:30px;font-weight:700;letter-spacing:8px;color:${COULEURS.encre};">${contenu.encadre}</span>
        </td>
      </tr></table>`
    : "";

  // Le bouton est un tableau, pas un `<a>` stylé : Outlook ignore le
  // remplissage d'un lien en bloc et rendrait un simple texte souligné.
  const bouton = contenu.bouton
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 20px 0;"><tr>
        <td style="background:${COULEURS.accent};">
          <a href="${contenu.bouton.href}" style="display:inline-block;padding:13px 26px;font-family:${POLICE};font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;">${echapperHtml(contenu.bouton.libelle)}</a>
        </td>
      </tr></table>`
    : "";

  const notes = (contenu.notes ?? [])
    .map(
      (n) =>
        `<p style="margin:0 0 6px 0;font-size:13px;line-height:1.6;color:${COULEURS.encrePale};">${n}</p>`,
    )
    .join("");

  const liens: string[] = [];
  if (editeur.confidentialite) {
    liens.push(
      `<a href="${echapperHtml(editeur.confidentialite)}" style="color:${COULEURS.encrePale};text-decoration:underline;">Politique de confidentialité</a>`,
    );
  }
  if (editeur.conditions) {
    liens.push(
      `<a href="${echapperHtml(editeur.conditions)}" style="color:${COULEURS.encrePale};text-decoration:underline;">Conditions d'utilisation</a>`,
    );
  }
  const ligneLiens = liens.length
    ? `<p style="margin:0 0 8px 0;font-size:12px;line-height:1.6;color:${COULEURS.encrePale};">${liens.join(" &nbsp;·&nbsp; ")}</p>`
    : "";

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${echapperHtml(contenu.titre)}</title>
</head>
<body style="margin:0;padding:0;background:${COULEURS.fond};-webkit-font-smoothing:antialiased;">
<!-- Aperçu affiché dans la liste des messages, avant même l'ouverture.
     Sans lui, les clients y recopient le premier texte venu — ici le nom de la
     marque, répété pour chaque message et donc inutile. -->
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${echapperHtml(contenu.titre)}</div>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COULEURS.fond};padding:32px 12px;">
  <tr><td align="center">

    <table role="presentation" width="${LARGEUR}" cellpadding="0" cellspacing="0" style="width:100%;max-width:${LARGEUR}px;">

      <!-- En-tête : la marque, hors de la carte, comme une en-tête de papier -->
      <tr><td style="padding:0 4px 16px 4px;">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td style="padding-right:10px;vertical-align:middle;">
            <img src="cid:${LOGO_CID}" width="28" height="28" alt="NØDE OS" style="display:block;border:0;">
          </td>
          <td style="vertical-align:middle;font-family:${POLICE};font-size:16px;font-weight:600;letter-spacing:0.01em;color:${COULEURS.encre};">
            NØDE<span style="font-weight:400;color:${COULEURS.encreFaible};">/OS</span>
          </td>
        </tr></table>
      </td></tr>

      <!-- Carte -->
      <tr><td style="background:${COULEURS.carte};border:1px solid ${COULEURS.bordure};padding:28px;font-family:${POLICE};">
        <p style="margin:0 0 14px 0;font-size:17px;font-weight:600;line-height:1.4;color:${COULEURS.encre};">${echapperHtml(contenu.titre)}</p>
        ${paragraphes}
        ${encadre}
        ${bouton}
        ${notes}
      </td></tr>

      <!-- Pied -->
      <tr><td style="padding:18px 4px 0 4px;font-family:${POLICE};">
        <p style="margin:0 0 8px 0;font-size:12px;line-height:1.6;color:${COULEURS.encrePale};">${contenu.raison}</p>
        ${ligneLiens}
        <p style="margin:0;font-size:12px;line-height:1.6;color:${COULEURS.encreFaible};">© ${periodeCopyright(editeur.anneeDebut, annee)} ${echapperHtml(editeur.affichage)}</p>
      </td></tr>

    </table>
  </td></tr>
</table>
</body>
</html>`;
}

/**
 * Version texte, construite à partir du MÊME contenu.
 *
 * Elle n'est pas facultative : un message HTML sans alternative texte perd des
 * points chez tous les filtres anti-spam, et reste illisible dans les clients
 * en mode texte comme sur certaines montres connectées.
 */
export function enveloppeTexte(contenu: ContenuMail, sansBalises: string[]): string {
  const editeur = identiteEditeur();
  const annee = new Date().getFullYear();

  const lignes = [
    "NØDE OS",
    "",
    contenu.titre,
    "",
    ...sansBalises,
  ];

  if (contenu.encadre) lignes.push("", contenu.encadre);
  if (contenu.bouton) lignes.push("", contenu.bouton.libelle + " :", contenu.bouton.href);
  lignes.push("", "—", contenu.raison.replace(/<[^>]+>/g, ""));
  if (editeur.confidentialite) {
    lignes.push(`Politique de confidentialité : ${editeur.confidentialite}`);
  }
  if (editeur.conditions) {
    lignes.push(`Conditions d'utilisation : ${editeur.conditions}`);
  }
  lignes.push(`© ${periodeCopyright(editeur.anneeDebut, annee)} ${editeur.affichage}`);

  return lignes.join("\n");
}
