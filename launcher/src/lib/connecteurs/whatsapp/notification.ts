import { createHmac, timingSafeEqual } from "node:crypto";

import { lireDestinataire, type Destinataire } from "@/lib/connecteurs/whatsapp/identite";

/**
 * Ce que WhatsApp nous envoie : la preuve que c'est bien lui, puis ce qu'il dit.
 *
 * ── L'adresse de réception est PUBLIQUE ─────────────────────────────────────
 *
 * Meta appelle `/api/whatsapp/webhook` depuis Internet, sans session. N'importe
 * qui peut donc l'appeler aussi — et un faux message « code K7M2-9QXR, de la
 * part du 06… » inscrirait le téléphone de quelqu'un d'autre. Deux gardes :
 *
 *   1. la SIGNATURE. Chaque notification porte `X-Hub-Signature-256` : le
 *      HMAC-SHA256 du corps EXACT, calculé avec le secret de notre application
 *      Meta. Sans le secret, on ne la fabrique pas. Rien n'est lu d'un corps
 *      dont la signature ne vaut pas ;
 *   2. le NUMÉRO. Une notification nomme le numéro qu'elle concerne : tout ce
 *      qui ne parle pas du nôtre est ignoré.
 *
 * ⚠️  La signature se calcule sur les OCTETS reçus. Décoder le corps en texte
 *     puis le recoder peut en changer un seul — et la signature ne vaut plus.
 *
 * ── Ce qui est lu, et rien d'autre ──────────────────────────────────────────
 *
 * Deux choses nous intéressent : un MESSAGE qu'une personne nous écrit (un
 * code, un « STOP »), et l'ÉTAT d'un message que nous avons envoyé (remis, lu,
 * refusé). Tout le reste est ignoré sans erreur — Meta ajoute des champs et
 * des genres de notification sans prévenir.
 *
 * Formes relevées dans la documentation de Meta le 08/10/2026 (« Webhooks »,
 * « Messages webhook reference », « Status messages »).
 *
 * ⚠️  PUR : des octets et des en-têtes en entrée, des faits en sortie.
 */

/** La signature d'un corps vaut-elle ? Comparaison à temps constant. */
export function signatureValable(corps: Uint8Array, enTete: string | null, secret: string): boolean {
  if (!secret || !enTete || !enTete.startsWith("sha256=")) return false;
  const recue = enTete.slice("sha256=".length).trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(recue)) return false;
  const attendue = createHmac("sha256", secret).update(corps).digest("hex");
  return timingSafeEqual(Buffer.from(recue, "utf8"), Buffer.from(attendue, "utf8"));
}

/**
 * Le branchement de l'adresse : Meta l'appelle une fois avec le mot convenu, et
 * attend qu'on lui rende la valeur qu'il a jointe.
 *
 * @returns La valeur à rendre, ou `null` si la demande n'est pas la sienne.
 *
 * ⚠️  Ce qu'on rend vient de l'adresse appelée : on n'en rend que des chiffres
 *     et des lettres. Rendre telle quelle une valeur lue dans une adresse, c'est
 *     laisser quiconque faire afficher ce qu'il veut sous notre nom de domaine.
 */
export function defiDeBranchement(parametres: URLSearchParams, convenu: string): string | null {
  if (parametres.get("hub.mode") !== "subscribe") return null;
  const recu = parametres.get("hub.verify_token") ?? "";
  const a = Buffer.from(recu, "utf8");
  const b = Buffer.from(convenu, "utf8");
  if (!convenu || a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const defi = parametres.get("hub.challenge") ?? "";
  return /^[A-Za-z0-9_.-]{1,200}$/.test(defi) ? defi : null;
}

/** Un message qu'une personne nous a écrit. */
export interface MessageRecu {
  id: string;
  de: Destinataire;
  /** Ce qu'elle a écrit — ou le libellé du bouton touché. `null` : une image, un vocal, une réaction… */
  texte: string | null;
}

/**
 * ⚠️  Pas d'état « lu ». WhatsApp le rapporte quand la personne laisse voir ses
 *     accusés de lecture ; nous n'en avons aucun usage, et dire au Dirigeant à
 *     quelle heure un salarié a ouvert son téléphone serait une surveillance que
 *     personne n'a demandée. Un message lu est un message remis, rien de plus.
 */
export type EtatDeRemise = "envoye" | "remis" | "echec";

/** L'état d'un message que nous avons envoyé. */
export interface EtatRecu {
  wamid: string;
  etat: EtatDeRemise;
  /** Le code d'erreur de Meta, quand le message a été refusé. */
  codeErreur: number | null;
  /** La catégorie que Meta a retenue pour le facturer (« utility », « marketing », « service »…). */
  categorie: string | null;
  facturable: boolean | null;
}

export interface Notification {
  messages: MessageRecu[];
  etats: EtatRecu[];
}

const ETATS: Record<string, EtatDeRemise> = { sent: "envoye", delivered: "remis", read: "remis", failed: "echec" };

/** Meta annonce des lots de mille notifications au plus. */
const LOT_MAX = 1000;
const TEXTE_MAX = 2000;

const objet = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const liste = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const chaine = (v: unknown): string => (typeof v === "string" ? v : "");

/**
 * Ce que dit une notification, pour NOTRE numéro.
 *
 * @param numeroId L'identifiant de notre numéro expéditeur : tout ce qui en
 *                 concerne un autre est écarté.
 */
export function lireNotification(corps: unknown, numeroId: string): Notification {
  const lu: Notification = { messages: [], etats: [] };
  const racine = objet(corps);
  if (!racine || racine.object !== "whatsapp_business_account") return lu;

  for (const entree of liste(racine.entry)) {
    for (const changement of liste(objet(entree)?.changes)) {
      const c = objet(changement);
      const valeur = objet(c?.value);
      if (!valeur || c?.field !== "messages") continue;
      if (chaine(objet(valeur.metadata)?.phone_number_id) !== numeroId) continue;

      // Le contact joint au message : là où Meta range l'identifiant de la
      // personne quand le champ de l'expéditeur ne le porte pas.
      const contact = objet(liste(valeur.contacts)[0]);

      for (const brut of liste(valeur.messages)) {
        if (lu.messages.length >= LOT_MAX) break;
        const m = objet(brut);
        const id = chaine(m?.id);
        if (!m || !id || id.length > 200) continue;
        const de =
          lireDestinataire({ tel: m.from, id: m.from_user_id }) ??
          // Un seul message par notification porte un contact : au-delà, on ne
          // devine pas à qui il se rapporte.
          (liste(valeur.messages).length === 1 ? lireDestinataire({ tel: contact?.wa_id, id: contact?.user_id }) : null);
        if (!de) continue;

        const texte =
          m.type === "text" ? chaine(objet(m.text)?.body) : m.type === "button" ? chaine(objet(m.button)?.text) : "";
        lu.messages.push({ id, de, texte: texte ? texte.slice(0, TEXTE_MAX) : null });
      }

      for (const brut of liste(valeur.statuses)) {
        if (lu.etats.length >= LOT_MAX) break;
        const s = objet(brut);
        const wamid = chaine(s?.id);
        const etat = ETATS[chaine(s?.status)];
        if (!s || !wamid || wamid.length > 200 || !etat) continue;

        const erreur = objet(liste(s.errors)[0]);
        const prix = objet(s.pricing);
        lu.etats.push({
          wamid,
          etat,
          codeErreur: typeof erreur?.code === "number" && Number.isInteger(erreur.code) ? erreur.code : null,
          categorie: prix && typeof prix.category === "string" ? prix.category.slice(0, 24) : null,
          facturable: prix && typeof prix.billable === "boolean" ? prix.billable : null,
        });
      }
    }
  }
  return lu;
}
