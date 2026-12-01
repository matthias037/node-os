/**
 * Les fournisseurs d'e-mail qu'on sait raccorder, et ceux qu'on ne sait pas.
 *
 * ── Pourquoi cette liste est ici, et non celle de Frappe ────────────────────
 *
 * `Email Account.service` propose GMail, Sendgrid, SparkPost, Yahoo, Outlook,
 * Yandex — et les hôtes correspondants sont remplis par le JAVASCRIPT du Desk,
 * `email_account.js`. Nous écrivons par l'API REST : ce script ne s'exécute
 * jamais, et un compte créé avec le seul `service` part sans serveur ni port.
 *
 * On porte donc nos propres réglages. L'occasion de les choisir pour le marché
 * réel — une PME française est chez OVH, Gandi, Ionos ou Infomaniak bien plus
 * souvent que chez Yandex.
 *
 * ── Ce qu'on ne propose PAS, et pourquoi c'est un service ───────────────────
 *
 * ⚠️  MICROSOFT (Outlook.com, Microsoft 365) est ABSENT de cette liste, alors
 *     que Frappe l'affiche. Microsoft a retiré l'authentification par mot de
 *     passe sur IMAP et POP : ces boîtes exigent OAuth 2.0, que notre raccord
 *     ne fait pas encore. Offrir la case reviendrait à promettre un échec —
 *     l'utilisateur saisirait son mot de passe, la connexion serait refusée, et
 *     il conclurait que le produit est cassé plutôt que non fini.
 *
 *     La bonne réponse est de le DIRE. `MESSAGERIE_NON_PRISE_EN_CHARGE` porte
 *     ce message, et l'écran le montre quand l'adresse saisie ressemble à une
 *     adresse Microsoft.
 *
 *     Depuis le 14/10/2026, ces boîtes se relient PAR LE COMPTE Microsoft, là
 *     où c'est ouvert (`OUTLOOK_A_RELIER`, `lib/microsoft365/oauth.ts`) — pas
 *     par cette liste, qui reste celle des boîtes à mot de passe.
 */

export interface Fournisseur {
  id: string;
  libelle: string;
  /** Serveur de réception, IMAP. */
  imap: string;
  imapPort: number;
  /** Serveur d'envoi, SMTP. */
  smtp: string;
  smtpPort: number;
  /** SMTP implicite en TLS (port 465) plutôt que STARTTLS (port 587). */
  smtpSsl: boolean;
  /** Domaines qui font reconnaître ce fournisseur depuis l'adresse saisie. */
  domaines: string[];
  /**
   * Ce que l'utilisateur doit préparer AVANT de saisir quoi que ce soit.
   * Vide quand le mot de passe de la boîte suffit.
   */
  avertissement?: string;
}

export const FOURNISSEURS: Fournisseur[] = [
  {
    id: "gmail",
    libelle: "Gmail / Google Workspace",
    imap: "imap.gmail.com",
    imapPort: 993,
    smtp: "smtp.gmail.com",
    smtpPort: 465,
    smtpSsl: true,
    domaines: ["gmail.com", "googlemail.com"],
    // Le point sur lequel tout le monde se casse les dents : le mot de passe
    // du compte Google est refusé depuis 2022. Il faut un mot de passe
    // d'application, qui exige la validation en deux étapes.
    avertissement:
      "Google refuse votre mot de passe habituel. Créez un « mot de passe d'application » sur myaccount.google.com/apppasswords — la validation en deux étapes doit être active sur le compte.",
  },
  {
    id: "ovh",
    libelle: "OVHcloud",
    imap: "ssl0.ovh.net",
    imapPort: 993,
    smtp: "ssl0.ovh.net",
    smtpPort: 465,
    smtpSsl: true,
    domaines: [],
  },
  {
    id: "gandi",
    libelle: "Gandi",
    imap: "mail.gandi.net",
    imapPort: 993,
    smtp: "mail.gandi.net",
    smtpPort: 465,
    smtpSsl: true,
    domaines: [],
  },
  {
    id: "ionos",
    libelle: "IONOS (1&1)",
    imap: "imap.ionos.fr",
    imapPort: 993,
    smtp: "smtp.ionos.fr",
    smtpPort: 465,
    smtpSsl: true,
    domaines: [],
  },
  {
    id: "infomaniak",
    libelle: "Infomaniak",
    imap: "mail.infomaniak.com",
    imapPort: 993,
    smtp: "mail.infomaniak.com",
    smtpPort: 465,
    smtpSsl: true,
    domaines: [],
  },
  // Ajouté le 12/10/2026 : le propriétaire, hébergé chez Hostinger, devait
  // connaître de tête le nom de ses serveurs — et un nom faux était refusé sans
  // que l'écran dise pourquoi. Les deux serveurs répondent depuis le nôtre
  // (relevé le même jour : accueil IMAP sur 993, ESMTP sur 465).
  {
    id: "hostinger",
    libelle: "Hostinger",
    imap: "imap.hostinger.com",
    imapPort: 993,
    smtp: "smtp.hostinger.com",
    smtpPort: 465,
    smtpSsl: true,
    domaines: [],
    avertissement:
      "Le mot de passe est celui de la boîte e-mail (dans hPanel : E-mails, puis la boîte), pas celui de votre compte Hostinger.",
  },
  {
    id: "autre",
    libelle: "Autre — je saisis les serveurs",
    imap: "",
    imapPort: 993,
    smtp: "",
    smtpPort: 465,
    smtpSsl: true,
    domaines: [],
  },
];

/** Domaines dont on sait que le raccordement par mot de passe échouera. */
const DOMAINES_MICROSOFT = [
  "outlook.com",
  "outlook.fr",
  "hotmail.com",
  "hotmail.fr",
  "live.com",
  "live.fr",
  "msn.com",
];

export const MESSAGERIE_NON_PRISE_EN_CHARGE =
  "Les boîtes personnelles de Microsoft (outlook.com, hotmail, live) n'acceptent plus de mot de passe, et NØDE Mail ne sait pas encore s'y connecter autrement. Un mot de passe sera refusé par Microsoft, pas par nous.";

/**
 * La même adresse, là où la boîte outlook.com se relie par le compte Microsoft
 * (`lib/mail/offre-microsoft.ts`, `outlook`). Dit AVANT le mot de passe, qui
 * serait refusé.
 */
export const OUTLOOK_A_RELIER =
  "Les boîtes outlook.com, hotmail et live n'acceptent plus de mot de passe : elles se relient par votre compte Microsoft, sans mot de passe à saisir ici. Bouton « Relier ma boîte Outlook.com », en haut de cet écran.";

/**
 * Une adresse d'ENTREPRISE hébergée chez Microsoft 365 — reconnue aux serveurs
 * saisis ou au MX du domaine (`lib/mail/hebergeur.ts`).
 *
 * Deux phrases, selon que l'envoi par Microsoft 365 est ouvert à l'espace ou
 * non. Dans les deux cas : dire AVANT que Microsoft refuse le mot de passe.
 */
export const MICROSOFT365_A_RELIER =
  "Cette adresse est hébergée chez Microsoft 365, qui n'accepte plus de mot de passe. Elle se relie par votre compte Microsoft : bouton « Relier ma boîte Microsoft 365 », en haut de cet écran. L'envoi fonctionne ainsi ; la lecture de vos messages reste dans Outlook.";

export const MICROSOFT365_PAS_ENCORE =
  "Cette adresse est hébergée chez Microsoft 365, qui n'accepte plus de mot de passe : il serait refusé par Microsoft, pas par nous. La liaison par compte Microsoft est écrite et pas encore ouverte : nous l'ouvrons dès qu'elle a tenu sur de vraies boîtes.";

/**
 * Le fournisseur reconnu à partir d'une adresse, ou `null`.
 *
 * Ne devine RIEN pour un domaine d'entreprise : `contact@menuiserie-durand.fr`
 * peut être hébergé chez n'importe qui, et poser `ssl0.ovh.net` au hasard
 * produirait un échec de connexion attribué au produit. On ne préremplit que
 * ce qu'on sait.
 */
export function fournisseurPour(adresse: string): Fournisseur | null {
  const domaine = adresse.split("@")[1]?.toLowerCase().trim();
  if (!domaine) return null;
  return FOURNISSEURS.find((f) => f.domaines.includes(domaine)) ?? null;
}

/** Vrai si cette adresse est une boîte Microsoft, qu'on ne sait pas raccorder. */
export function estMicrosoft(adresse: string): boolean {
  const domaine = adresse.split("@")[1]?.toLowerCase().trim();
  return !!domaine && DOMAINES_MICROSOFT.includes(domaine);
}
