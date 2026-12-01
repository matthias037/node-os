import "server-only";

import type { AnnonceWhatsApp } from "@/lib/connecteurs/messages";
import type { Destinataire } from "@/lib/connecteurs/whatsapp/identite";
import { composantsDuModele, definitionDuModele, MODELE } from "@/lib/connecteurs/whatsapp/modele";
import type { ReglagesWhatsApp } from "@/lib/connecteurs/whatsapp/reglages";

/**
 * Les appels à l'API de WhatsApp (« Cloud API » de Meta).
 *
 * ── Une seule adresse, écrite ici ───────────────────────────────────────────
 *
 * Tout part vers `graph.facebook.com`, et rien de ce qui compose l'adresse ne
 * vient d'un client : l'hôte et la version sont des constantes, les deux
 * identifiants sont des réglages du serveur contrôlés comme des chiffres
 * (`reglages.ts`). Il n'y a donc pas, ici, la garde des adresses de webhook
 * (`lib/connecteurs/envoi.ts`) : elle protège d'une adresse SAISIE, et aucune
 * ne l'est.
 *
 * ⚠️  Le jeton voyage dans un en-tête, jamais dans l'adresse : une adresse
 *     finit dans des journaux.
 *
 * ── Ce que ce module ne décide pas ──────────────────────────────────────────
 *
 * Il appelle et rend la réponse telle quelle. Ce qu'elle veut dire se lit dans
 * `verdict.ts` ; à qui l'on a le droit d'écrire, dans `service.ts`.
 *
 * Formes relevées dans la documentation de Meta le 08/10/2026 (« Send
 * messages », « Templates », « Phone numbers »).
 */

const HOTE = "https://graph.facebook.com";
/** La version de l'API, celle des exemples de la documentation relue. Meta en publie de nouvelles et finit par retirer les anciennes : à relever de temps en temps. */
export const VERSION = "v23.0";
const DELAI_MS = 10_000;
/** Ce qu'on lit d'une réponse, au plus : une réponse de Meta à un envoi tient en quelques centaines d'octets. */
const LECTURE_MAX = 200_000;

export interface ReponseGraph {
  statut: number;
  corps: string;
  /** Ce que demande l'en-tête `Retry-After`, en secondes. */
  attendreS: number | null;
}

/** De quoi appeler — le `fetch` du serveur, ou un double dans un essai. */
export type Transport = (
  url: string,
  init: { method: "GET" | "POST"; headers: Record<string, string>; body?: string; signal: AbortSignal; redirect: "manual" },
) => Promise<{ status: number; headers: { get(nom: string): string | null }; text(): Promise<string> }>;

/** Meta injoignable, ou trop lent : aucun statut à juger. */
export class GraphInjoignable extends Error {
  readonly motif: "delai" | "injoignable";

  constructor(motif: "delai" | "injoignable") {
    super(`graph.facebook.com : ${motif}`);
    this.motif = motif;
  }
}

async function appeler(
  r: ReglagesWhatsApp,
  methode: "GET" | "POST",
  chemin: string,
  corps: unknown,
  transport: Transport,
): Promise<ReponseGraph> {
  let reponse: Awaited<ReturnType<Transport>>;
  try {
    reponse = await transport(`${HOTE}/${VERSION}/${chemin}`, {
      method: methode,
      headers: {
        Authorization: `Bearer ${r.jeton}`,
        ...(corps === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
      signal: AbortSignal.timeout(DELAI_MS),
      // Meta ne renvoie pas ailleurs : une redirection n'est pas suivie, elle est rendue telle quelle.
      redirect: "manual",
    });
  } catch (err) {
    const nom = err instanceof Error ? err.name : "";
    throw new GraphInjoignable(nom === "TimeoutError" || nom === "AbortError" ? "delai" : "injoignable");
  }

  const attente = Number(reponse.headers.get("retry-after"));
  let texte = "";
  try {
    texte = (await reponse.text()).slice(0, LECTURE_MAX);
  } catch {
    // Un corps illisible : le statut reste, et c'est lui qui sera jugé.
  }
  return { statut: reponse.status, corps: texte, attendreS: Number.isFinite(attente) && attente > 0 ? attente : null };
}

/** `fetch`, tel que le serveur l'a. */
const reel: Transport = (url, init) => fetch(url, init);

/**
 * À qui : le numéro quand on l'a, sinon l'identifiant WhatsApp de la personne.
 *
 * ⚠️  Le numéro part avec son « + » et son indicatif, comme Meta le demande :
 *     c'est la seule forme qui ne laisse rien à deviner sur le pays.
 */
function adresse(a: Destinataire): Record<string, string> {
  return a.tel ? { to: `+${a.tel}` } : { recipient: a.id ?? "" };
}

/** Une notification, par le modèle déclaré chez Meta. C'est le seul message que Meta facture. */
export function envoyerModele(
  r: ReglagesWhatsApp,
  o: { a: Destinataire; modele: string; annonce: AnnonceWhatsApp },
  transport: Transport = reel,
): Promise<ReponseGraph> {
  return appeler(
    r,
    "POST",
    `${r.numeroId}/messages`,
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...adresse(o.a),
      type: "template",
      template: { name: o.modele, language: { code: MODELE.langue }, components: composantsDuModele(o.annonce) },
    },
    transport,
  );
}

/**
 * Un texte libre, en RÉPONSE à la personne : WhatsApp ne l'accepte que dans les
 * vingt-quatre heures qui suivent son dernier message.
 *
 * `preview_url: false` : aucun aperçu de page n'est fabriqué à partir d'un mot
 * du texte.
 */
export function envoyerTexte(
  r: ReglagesWhatsApp,
  o: { a: Destinataire; texte: string },
  transport: Transport = reel,
): Promise<ReponseGraph> {
  return appeler(
    r,
    "POST",
    `${r.numeroId}/messages`,
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...adresse(o.a),
      type: "text",
      text: { preview_url: false, body: o.texte.slice(0, 4000) },
    },
    transport,
  );
}

/**
 * Le numéro expéditeur, tel que Meta le connaît.
 *
 * Sans `champs`, Meta rend ses champs d'origine : le numéro affiché, le nom
 * vérifié, la note de qualité, l'état de vérification.
 */
export function lireNumero(r: ReglagesWhatsApp, champs: readonly string[] = [], transport: Transport = reel): Promise<ReponseGraph> {
  const suffixe = champs.length > 0 ? `?fields=${champs.map(encodeURIComponent).join(",")}` : "";
  return appeler(r, "GET", `${r.numeroId}${suffixe}`, undefined, transport);
}

/** Les modèles du compte, avec leur état de relecture. */
export function listerModeles(r: ReglagesWhatsApp, transport: Transport = reel): Promise<ReponseGraph> {
  return appeler(r, "GET", `${r.compteId}/message_templates?fields=name,status,category,language&limit=100`, undefined, transport);
}

/** Déclare le modèle de notification. À faire une fois, par l'exploitant ; Meta le relit ensuite. */
export function declarerModele(r: ReglagesWhatsApp, nom: string, transport: Transport = reel): Promise<ReponseGraph> {
  return appeler(r, "POST", `${r.compteId}/message_templates`, definitionDuModele(nom), transport);
}
