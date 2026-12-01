import "server-only";

import { espaceEnEssai, espaceOuvert } from "@/lib/comptes-relies/ouverture";

/**
 * Les réglages de WhatsApp, et à qui il est ouvert.
 *
 * ── Un seul expéditeur : le numéro de NØDE OS ───────────────────────────────
 *
 * Tous les messages partent du numéro WhatsApp Business de NØDE OS, déclaré
 * chez Meta par l'exploitant. Une entreprise cliente n'a donc rien à créer chez
 * Meta, et ne paie rien : Meta nous facture chaque message, d'où le plafond.
 *
 * Écrire depuis le numéro du CLIENT (pour joindre ses propres clients) est une
 * autre affaire — Meta doit d'abord habiliter NØDE OS à gérer le compte
 * d'autres entreprises. Ce n'est pas ce module.
 *
 * ── Cinq réglages, et il les faut TOUS ──────────────────────────────────────
 *
 *   • `WHATSAPP_PHONE_NUMBER_ID`      le numéro qui envoie (son identifiant chez
 *                                     Meta, pas le numéro de téléphone) ;
 *   • `WHATSAPP_BUSINESS_ACCOUNT_ID`  le compte WhatsApp Business, qui porte le
 *                                     modèle de message ;
 *   • `WHATSAPP_ACCESS_TOKEN`         le jeton permanent d'un utilisateur système ;
 *   • `WHATSAPP_APP_SECRET`           le secret de l'application Meta : c'est lui
 *                                     qui signe ce que WhatsApp nous envoie ;
 *   • `WHATSAPP_VERIFY_TOKEN`         le mot convenu avec Meta au branchement de
 *                                     l'adresse de réception.
 *
 * Un seul qui manque, et la fonction n'existe pour personne : ni bouton, ni
 * envoi, et l'adresse de réception répond qu'elle n'existe pas. Envoyer sans
 * pouvoir recevoir serait pire que ne rien envoyer — un « STOP » ne nous
 * parviendrait jamais.
 *
 * ── Fermé par défaut ────────────────────────────────────────────────────────
 *
 * `WHATSAPP_ESPACES` suit la grammaire des autres liaisons
 * (`lib/comptes-relies/ouverture.ts`) : vide = personne, des identifiants
 * d'entreprise = elles, `*` = tous.
 */

export interface ReglagesWhatsApp {
  numeroId: string;
  compteId: string;
  jeton: string;
  secret: string;
  verification: string;
}

/**
 * La forme attendue de chaque réglage.
 *
 * ⚠️  Les deux identifiants sont des CHIFFRES, et rien d'autre : ils sont écrits
 *     dans le chemin de l'adresse appelée chez Meta. Un réglage mal recopié
 *     (« 1234/messages?… ») ne doit pas pouvoir changer ce qui est appelé.
 */
const FORMES = {
  WHATSAPP_PHONE_NUMBER_ID: /^\d{5,25}$/,
  WHATSAPP_BUSINESS_ACCOUNT_ID: /^\d{5,25}$/,
  WHATSAPP_ACCESS_TOKEN: /^[A-Za-z0-9_\-.|]{20,1000}$/,
  WHATSAPP_APP_SECRET: /^[A-Za-z0-9]{16,128}$/,
  WHATSAPP_VERIFY_TOKEN: /^[A-Za-z0-9_.\-]{16,128}$/,
} as const;

type Nom = keyof typeof FORMES;
type Environnement = Readonly<Record<string, string | undefined>>;

export interface EtatDesReglages {
  reglages: ReglagesWhatsApp | null;
  /** Les NOMS des réglages absents — jamais une valeur. */
  manquants: Nom[];
  /** Les NOMS des réglages présents mais d'une forme inattendue. */
  malformes: Nom[];
}

/** Ce qui est réglé, et ce qui ne l'est pas — pour le diagnostic de l'exploitant. */
export function etatDesReglages(env: Environnement = process.env): EtatDesReglages {
  const manquants: Nom[] = [];
  const malformes: Nom[] = [];
  const lu = {} as Record<Nom, string>;

  for (const nom of Object.keys(FORMES) as Nom[]) {
    const valeur = (env[nom] ?? "").trim();
    if (!valeur) manquants.push(nom);
    else if (!FORMES[nom].test(valeur)) malformes.push(nom);
    else lu[nom] = valeur;
  }

  if (manquants.length > 0 || malformes.length > 0) return { reglages: null, manquants, malformes };
  return {
    reglages: {
      numeroId: lu.WHATSAPP_PHONE_NUMBER_ID,
      compteId: lu.WHATSAPP_BUSINESS_ACCOUNT_ID,
      jeton: lu.WHATSAPP_ACCESS_TOKEN,
      secret: lu.WHATSAPP_APP_SECRET,
      verification: lu.WHATSAPP_VERIFY_TOKEN,
    },
    manquants,
    malformes,
  };
}

/** Les cinq réglages, ou `null` : il les faut tous. */
export function reglagesWhatsApp(env: Environnement = process.env): ReglagesWhatsApp | null {
  return etatDesReglages(env).reglages;
}

/** WhatsApp est-il proposé à cet espace ? Le réglage d'ouverture ET nos cinq réglages. */
export function whatsappOuvertA(tenantId: string, env: Environnement = process.env): boolean {
  return reglagesWhatsApp(env) !== null && espaceOuvert(tenantId, env.WHATSAPP_ESPACES);
}

/** L'espace éprouve-t-il encore la fonction — nommé dans le réglage, et non couvert par l'étoile ? */
export function whatsappEnEssai(tenantId: string, env: Environnement = process.env): boolean {
  return espaceEnEssai(tenantId, env.WHATSAPP_ESPACES);
}

/** Messages de notification par entreprise et par mois, quand rien n'est réglé. */
export const PLAFOND_PAR_DEFAUT = 300;

/**
 * Le plafond mensuel de messages de notification, par entreprise.
 *
 * ── Pourquoi un plafond ─────────────────────────────────────────────────────
 *
 * Meta facture chaque message parti par un modèle (environ trois centimes en
 * France à l'automne 2026), et c'est NØDE OS qui paie. Sans plafond, un import
 * mal réglé chez un client, ou un essai cliqué en boucle, se lirait sur notre
 * facture. Trois cents messages, c'est dix par jour — et au pire neuf euros.
 *
 * ⚠️  Un réglage illisible donne le plafond PAR DÉFAUT, pas « sans limite » :
 *     une faute de frappe ne doit pas ouvrir la caisse. Zéro est une valeur
 *     légitime — plus rien ne part.
 */
export function plafondMensuel(env: Environnement = process.env): number {
  const brut = (env.WHATSAPP_PLAFOND_MENSUEL ?? "").trim();
  if (!/^\d{1,6}$/.test(brut)) return PLAFOND_PAR_DEFAUT;
  return Number(brut);
}

/** Le modèle de message déclaré chez Meta, quand rien n'est réglé. */
export const MODELE_PAR_DEFAUT = "nodeos_evenement";

/**
 * Le nom du modèle de message à utiliser.
 *
 * Réglable (`WHATSAPP_MODELE`) parce que Meta relit chaque modèle, peut le
 * refuser, le suspendre ou changer sa catégorie : il faut pouvoir passer à un
 * second, déclaré sous un autre nom, sans attendre une livraison.
 */
export function nomDuModele(env: Environnement = process.env): string {
  const brut = (env.WHATSAPP_MODELE ?? "").trim();
  return /^[a-z0-9_]{1,128}$/.test(brut) ? brut : MODELE_PAR_DEFAUT;
}
