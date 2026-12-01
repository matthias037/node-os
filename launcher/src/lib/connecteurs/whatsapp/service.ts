import "server-only";

import { espaceDe, noterResultat, signalerCanal } from "@/lib/connecteurs/depot";
import type { EnvoyerWhatsApp } from "@/lib/connecteurs/passe";
import {
  declarerModele,
  envoyerModele,
  envoyerTexte,
  GraphInjoignable,
  lireNumero,
  listerModeles,
  type ReponseGraph,
  type Transport,
} from "@/lib/connecteurs/whatsapp/api";
import {
  accepterInvitation,
  canauxDuDestinataire,
  couperCanalWhatsApp,
  envoyesCeMois,
  examinerInvitation,
  invitationParCode,
  journaliser,
  messageParWamid,
  noterEtat,
  noterRefusDInvitation,
  noterRemise,
} from "@/lib/connecteurs/whatsapp/depot";
import { destinataireDe, type Destinataire } from "@/lib/connecteurs/whatsapp/identite";
import type { MoyensDeReception } from "@/lib/connecteurs/whatsapp/reception";
import {
  etatDesReglages,
  nomDuModele,
  plafondMensuel,
  reglagesWhatsApp,
  whatsappOuvertA,
} from "@/lib/connecteurs/whatsapp/reglages";
import { empreinteDuCode, empreintesDuDestinataire } from "@/lib/connecteurs/whatsapp/sceau";
import { jugerEnvoi, jugerInjoignable, jugerLimite, type VerdictWhatsApp } from "@/lib/connecteurs/whatsapp/verdict";
import { consumeRateLimit, type RateLimitName } from "@/lib/rate-limit";

/**
 * WhatsApp, branché sur la vraie base et sur le vrai réseau.
 *
 * Toute la logique est ailleurs, dans des modules qui ne connaissent ni l'une
 * ni l'autre : `reception.ts` (ce qu'on fait d'un message reçu), `verdict.ts`
 * (ce que veut dire une réponse de Meta), et la passe des connecteurs
 * (`lib/connecteurs/passe.ts`). Ici, on les relie.
 *
 * Chaque fonction accepte un `transport` : c'est par lui qu'un essai rejoue
 * tout le parcours contre une vraie base, sans rien demander à Meta
 * (`scripts/essai-whatsapp.mts`).
 */

/** Appelle Meta, et rend un verdict quoi qu'il arrive. */
async function tenter(appel: () => Promise<ReponseGraph>): Promise<VerdictWhatsApp> {
  try {
    return jugerEnvoi(await appel());
  } catch (err) {
    return jugerInjoignable(err instanceof GraphInjoignable ? err.motif : "injoignable");
  }
}

/**
 * De quoi écrire sur un téléphone, pour UNE entreprise — ce que la passe et le
 * bouton « Envoyer un essai » reçoivent.
 *
 * ── Trois portes avant Meta ─────────────────────────────────────────────────
 *
 *   1. la fonction est-elle encore ouverte à cet espace ? Un réglage retiré
 *      doit arrêter les envois à la passe suivante, pas au prochain canal créé ;
 *   2. le plafond du mois est-il atteint ? Compté AVANT l'appel : c'est notre
 *      facture qu'il protège ;
 *   3. le destinataire se relit-il ? Sinon, le canal ne servira plus jamais.
 *
 * ⚠️  Le message accepté est inscrit au journal — c'est ce que compte le
 *     plafond. Si l'inscription échoue, on ne lève PAS : le message est parti,
 *     et une erreur ici le ferait renvoyer à la passe suivante, donc facturer
 *     deux fois. Le compteur du mois aura un message de retard ; c'est le
 *     moindre des deux défauts.
 */
export function envoyeurWhatsApp(tenantId: string, o: { transport?: Transport } = {}): EnvoyerWhatsApp {
  return async (canal, annonce, nature) => {
    const reglages = reglagesWhatsApp();
    if (!reglages || !whatsappOuvertA(tenantId)) {
      return jugerLimite("WhatsApp n'est plus proposé à votre espace : rien n'est parti.");
    }

    const plafond = plafondMensuel();
    if ((await envoyesCeMois(tenantId)) >= plafond) {
      return jugerLimite(
        `Le plafond de ${plafond} messages WhatsApp par mois est atteint pour votre espace : les envois reprennent le 1er du mois. Vos autres salons continuent de recevoir.`,
      );
    }

    const a = destinataireDe(canal.adresse);
    if (!a) {
      return {
        succes: false,
        detail: "Le destinataire enregistré n'est plus lisible : il lui faut une nouvelle invitation.",
        definitif: true,
        attendreS: null,
        origine: "destinataire",
        code: null,
      };
    }

    const verdict = await tenter(() => envoyerModele(reglages, { a, modele: nomDuModele(), annonce }, o.transport));
    if (verdict.succes && verdict.wamid) {
      try {
        await journaliser(tenantId, { canalId: canal.id, wamid: verdict.wamid, nature });
      } catch (err) {
        console.error("[whatsapp] message parti mais non inscrit au journal — le compteur du mois le manquera", err instanceof Error ? err.name : err);
      }
    }
    return verdict;
  };
}

/** Un texte libre, en réponse à quelqu'un qui vient de nous écrire. */
export async function repondre(a: Destinataire, texte: string, transport?: Transport): Promise<VerdictWhatsApp> {
  const reglages = reglagesWhatsApp();
  if (!reglages) return jugerLimite("WhatsApp n'est pas réglé sur ce serveur.");
  return tenter(() => envoyerTexte(reglages, { a, texte }, transport));
}

const FREINS = { code: "whatsappCode", reponse: "whatsappReponse", reponses: "whatsappReponses" } as const satisfies Record<string, RateLimitName>;

/** La réception, avec la vraie base et le vrai réseau. */
export function receptionReelle(o: { transport?: Transport } = {}): MoyensDeReception {
  return {
    ouvertA: (tenantId) => whatsappOuvertA(tenantId),
    nomDe: async (tenantId) => (await espaceDe(tenantId))?.nom ?? null,
    empreintesDuDestinataire,
    empreinteDuCode,
    invitationParCode,
    examiner: examinerInvitation,
    accepter: accepterInvitation,
    noterRefus: noterRefusDInvitation,
    canauxDe: canauxDuDestinataire,
    couper: couperCanalWhatsApp,
    repondre: (a, texte) => repondre(a, texte, o.transport),
    journaliser,
    frein: async (nom, cle) => (await consumeRateLimit(FREINS[nom], cle)).allowed,
    messageParWamid,
    noterEtat,
    noterRemise,
    noterEchec: (tenantId, canalId, detail) => noterResultat(tenantId, canalId, false, detail),
    signaler: signalerCanal,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Le numéro expéditeur
// ─────────────────────────────────────────────────────────────────────────────

/** Le numéro auquel la personne doit écrire, en chiffres. Relu chez Meta une fois par heure au plus. */
let numeroConnu: { pour: string; chiffres: string; luLe: number } | null = null;
const NUMERO_VALABLE_MS = 3600 * 1000;

/**
 * Le numéro WhatsApp de NØDE OS, en chiffres, indicatif compris.
 *
 * ── Lu chez Meta, pas réglé à la main ───────────────────────────────────────
 *
 * Le lien d'invitation ouvre une conversation avec CE numéro. Un réglage de
 * plus pourrait désigner un autre numéro que celui qui envoie — une faute de
 * frappe, et le code de la personne partirait chez un inconnu, sans que rien
 * ne le signale. On le demande donc à Meta, à partir de l'identifiant qui sert
 * déjà à envoyer : les deux ne peuvent pas diverger.
 *
 * @returns `null` si Meta ne répond pas — l'invitation n'est alors pas créée.
 */
export async function numeroExpediteur(o: { transport?: Transport; maintenant?: number } = {}): Promise<string | null> {
  const reglages = reglagesWhatsApp();
  if (!reglages) return null;
  const maintenant = o.maintenant ?? Date.now();
  if (numeroConnu && numeroConnu.pour === reglages.numeroId && maintenant - numeroConnu.luLe < NUMERO_VALABLE_MS) {
    return numeroConnu.chiffres;
  }
  try {
    const reponse = await lireNumero(reglages, [], o.transport);
    if (reponse.statut < 200 || reponse.statut >= 300) {
      console.error(`[whatsapp] numéro expéditeur illisible chez Meta (réponse ${reponse.statut})`);
      return null;
    }
    const lu = JSON.parse(reponse.corps) as { display_phone_number?: unknown };
    const chiffres = typeof lu.display_phone_number === "string" ? lu.display_phone_number.replace(/\D/g, "") : "";
    if (!/^\d{8,15}$/.test(chiffres)) return null;
    numeroConnu = { pour: reglages.numeroId, chiffres, luLe: maintenant };
    return chiffres;
  } catch (err) {
    console.error("[whatsapp] numéro expéditeur illisible chez Meta", err instanceof Error ? err.name : err);
    return null;
  }
}

/** Pour les essais : oublie le numéro relu. */
export function oublierLeNumero(): void {
  numeroConnu = null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Ce que l'écran en montre
// ─────────────────────────────────────────────────────────────────────────────

/** Ce que l'écran des connecteurs sait de WhatsApp, pour un Dirigeant. */
export interface EtatWhatsApp {
  /** Messages de notification partis ce mois-ci. */
  envoyes: number;
  /** Le plafond du mois. */
  plafond: number;
}

/** `null` : WhatsApp n'est pas proposé à cet espace — l'écran ne le montre pas. */
export async function etatWhatsApp(tenantId: string): Promise<EtatWhatsApp | null> {
  if (!whatsappOuvertA(tenantId)) return null;
  return { envoyes: await envoyesCeMois(tenantId), plafond: plafondMensuel() };
}

// ─────────────────────────────────────────────────────────────────────────────
// L'exploitant
// ─────────────────────────────────────────────────────────────────────────────

export interface Diagnostic {
  /** Les NOMS des réglages absents ou mal formés — jamais une valeur. */
  manquants: string[];
  malformes: string[];
  /** Ce que Meta dit de notre numéro, ou pourquoi on ne peut pas le lire. */
  numero: { affiche: string; nom: string; qualite: string; verification: string } | { erreur: string } | null;
  /** Le modèle attendu, et ce que Meta en dit. */
  modele: { nom: string; etat: string; categorie: string } | { nom: string; erreur: string } | null;
  plafond: number;
}

const texteDe = (v: unknown): string => (typeof v === "string" ? v.slice(0, 80) : "");

/** Ce que rend Meta quand il refuse : son code, et ses mots. */
function refusDe(r: ReponseGraph): string {
  try {
    const lu = JSON.parse(r.corps) as { error?: { code?: unknown; message?: unknown } };
    const code = typeof lu.error?.code === "number" ? ` code ${lu.error.code}` : "";
    return `réponse ${r.statut}${code}${typeof lu.error?.message === "string" ? ` : ${lu.error.message.slice(0, 160)}` : ""}`;
  } catch {
    return `réponse ${r.statut}`;
  }
}

/**
 * Où en est notre branchement chez Meta — pour l'exploitant (`./ops/whatsapp.sh`).
 *
 * ⚠️  Rien d'un client : le numéro est le nôtre, le modèle aussi. Cette fonction
 *     est servie par une route interne dont le jeton est partagé ; elle ne doit
 *     jamais rendre autre chose que l'état de NOTRE compte.
 */
export async function diagnostic(o: { transport?: Transport } = {}): Promise<Diagnostic> {
  const etat = etatDesReglages();
  const d: Diagnostic = { manquants: etat.manquants, malformes: etat.malformes, numero: null, modele: null, plafond: plafondMensuel() };
  const r = etat.reglages;
  if (!r) return d;

  try {
    const reponse = await lireNumero(r, [], o.transport);
    if (reponse.statut >= 200 && reponse.statut < 300) {
      const lu = JSON.parse(reponse.corps) as Record<string, unknown>;
      d.numero = {
        affiche: texteDe(lu.display_phone_number),
        nom: texteDe(lu.verified_name),
        qualite: texteDe(lu.quality_rating),
        verification: texteDe(lu.code_verification_status),
      };
    } else d.numero = { erreur: refusDe(reponse) };
  } catch (err) {
    d.numero = { erreur: err instanceof GraphInjoignable ? `Meta injoignable (${err.motif})` : "réponse illisible" };
  }

  const nom = nomDuModele();
  try {
    const reponse = await listerModeles(r, o.transport);
    if (reponse.statut >= 200 && reponse.statut < 300) {
      const lu = JSON.parse(reponse.corps) as { data?: Array<Record<string, unknown>> };
      const trouve = (Array.isArray(lu.data) ? lu.data : []).find((m) => m.name === nom);
      d.modele = trouve
        ? { nom, etat: texteDe(trouve.status), categorie: texteDe(trouve.category) }
        : { nom, erreur: "ce modèle n'est pas déclaré chez Meta" };
    } else d.modele = { nom, erreur: refusDe(reponse) };
  } catch (err) {
    d.modele = { nom, erreur: err instanceof GraphInjoignable ? `Meta injoignable (${err.motif})` : "réponse illisible" };
  }
  return d;
}

/**
 * Déclare le modèle de notification chez Meta. À faire une fois ; Meta le relit
 * ensuite, et c'est son état — « APPROVED » — qui ouvre les envois.
 *
 * Aucun paramètre ne vient de l'appelant : le nom est un réglage du serveur, le
 * texte est celui de `modele.ts`. La route interne qui sert cette fonction ne
 * peut donc rien faire déclarer d'autre.
 */
export async function declarer(o: { transport?: Transport } = {}): Promise<{ ok: boolean; nom: string; detail: string }> {
  const r = reglagesWhatsApp();
  const nom = nomDuModele();
  if (!r) return { ok: false, nom, detail: "WhatsApp n'est pas réglé sur ce serveur." };
  try {
    const reponse = await declarerModele(r, nom, o.transport);
    if (reponse.statut >= 200 && reponse.statut < 300) {
      const lu = JSON.parse(reponse.corps) as { status?: unknown; category?: unknown };
      return { ok: true, nom, detail: `état ${texteDe(lu.status) || "inconnu"}, catégorie ${texteDe(lu.category) || "inconnue"}` };
    }
    return { ok: false, nom, detail: refusDe(reponse) };
  } catch (err) {
    return { ok: false, nom, detail: err instanceof GraphInjoignable ? `Meta injoignable (${err.motif})` : "réponse illisible" };
  }
}
