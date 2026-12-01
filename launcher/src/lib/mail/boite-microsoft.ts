import "server-only";

import { CAPACITES, capaciteAccordee } from "@/config/microsoft365";
import { compteDe } from "@/lib/comptes-relies/depot";
import { ErreurDeFournisseur } from "@/lib/comptes-relies/erreurs";
import { withTenant } from "@/lib/db/tenant";
import { createDocOnTarget, listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { declarerBoite } from "@/lib/mail/depot";
import { adresseSure } from "@/lib/microsoft365/courrier";
import type { Graph } from "@/lib/microsoft365/graph";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";

/**
 * La boîte Microsoft 365 d'une personne, dans la messagerie.
 *
 * ── Ce qu'est cette boîte, et ce qu'elle n'est pas ─────────────────────────
 *
 * Une ligne de `mail_boites` dont le transport est `microsoft` : personnelle,
 * en envoi seul, et sans mot de passe nulle part. Ce qui lui permet d'envoyer
 * est le compte que son titulaire a relié (`comptes_relies`) — le même que pour
 * son agenda, avec une autorisation de plus.
 *
 * Chez Frappe, elle n'a qu'un POINT D'ANCRAGE : un compte de messagerie éteint
 * dans les deux sens, qui ne relève rien et n'envoie rien. Il n'existe que pour
 * que les messages envoyés aient une boîte à laquelle se rattacher — c'est ce
 * rattachement qui les fait figurer dans nos listes.
 *
 * ── L'adresse vient de Microsoft, pas de la personne ───────────────────────
 *
 * Microsoft n'envoie que depuis l'adresse de la boîte du compte. Celle que la
 * personne saisirait, ou même celle sous laquelle elle se connecte, peut en
 * être une autre : c'est Microsoft qu'on interroge.
 *
 * ── Une boîte outlook.com est une boîte comme une autre ────────────────────
 *
 * Reliée par un compte PERSONNEL (`lib/microsoft365/oauth.ts`), elle est la
 * même ligne, au même transport, et part par le même chemin : seule la façon
 * de lire son adresse change.
 */

const COURRIER = CAPACITES.find((c) => c.id === "courrier")!;

const lue = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");

/**
 * L'adresse RÉELLE de la boîte du compte, ou `null` s'il n'en a pas.
 *
 * ⚠️  Un compte PERSONNEL rend `mail` vide : son adresse outlook.com est son
 *     identifiant de connexion (`userPrincipalName`) — relevé dans la
 *     documentation et les réponses publiées, jamais sur un vrai compte. Ce
 *     repli ne vaut QUE pour lui : chez un compte professionnel, l'identifiant
 *     de connexion n'est pas une adresse d'où envoyer, et `mail` vide veut dire
 *     « pas de boîte ».
 *
 *     Si cet identifiant n'est pas l'adresse de sa boîte (un compte Microsoft
 *     ouvert avec une adresse Gmail), le premier envoi le dira : Exchange
 *     refuse un expéditeur qui n'est pas la boîte du compte (`ErrorSendAsDenied`,
 *     `lib/microsoft365/courrier.ts`). Que Outlook.com fasse de même est
 *     SUPPOSÉ — il tourne sur Exchange — et jamais vu.
 */
export async function adresseDeLaBoite(graph: Graph, personnel = false): Promise<string | null> {
  try {
    const moi = await graph.appeler<{ mail?: unknown; userPrincipalName?: unknown }>("GET", "/me?$select=mail,userPrincipalName");
    const adresse = lue(moi?.mail);
    if (adresse && adresseSure(adresse)) return adresse;
    if (!personnel) return null;
    const identifiant = lue(moi?.userPrincipalName);
    return identifiant && adresseSure(identifiant) ? identifiant : null;
  } catch (err) {
    // « Pas de boîte » est une réponse, pas une panne.
    if (err instanceof ErreurDeFournisseur && (err.nature === "boite" || err.nature === "absent")) return null;
    throw err;
  }
}

export type IssueDeBoite =
  /** La boîte est en place — créée à l'instant, ou déjà là pour cette personne. */
  | { issue: "reliee"; boiteId: string; adresse: string; neuve: boolean }
  /** Le compte n'a pas de boîte Exchange Online. */
  | { issue: "sans_boite" }
  /** Cette adresse est déjà une boîte de l'entreprise, à quelqu'un d'autre ou par un autre chemin. */
  | { issue: "adresse_prise"; adresse: string };

/** Ce dont la mise en place a besoin chez Frappe. Une interface, pour qu'un essai en tienne lieu. */
export interface AncrageFrappe {
  /** Les comptes de messagerie de Frappe à cette adresse. */
  comptesA(adresse: string): Promise<Array<{ name: string; enable_incoming: 0 | 1; enable_outgoing: 0 | 1 }>>;
  creer(adresse: string, nom: string): Promise<string>;
}

async function ancrageReel(tenantId: string): Promise<AncrageFrappe> {
  const target = await resolveTenantTarget(tenantId);
  return {
    comptesA: (adresse) =>
      listDocsOnTarget(target, "Email Account", {
        fields: ["name", "enable_incoming", "enable_outgoing"],
        filters: [["email_id", "=", adresse]],
        limit: 5,
      }),
    creer: (adresse, nom) =>
      createDocOnTarget(target, "Email Account", {
        doctype: "Email Account",
        email_id: adresse,
        email_account_name: nom,
        // Éteint dans les deux sens : Frappe ne s'en sert ni pour relever, ni
        // pour envoyer, et n'essaie donc aucune connexion en l'enregistrant.
        enable_incoming: 0,
        enable_outgoing: 0,
        create_lead_from_incoming_email: 0,
        send_unsubscribe_message: 0,
        track_email_status: 0,
      }),
  };
}

/**
 * Met en place la boîte Microsoft 365 de la personne qui vient de relier son compte.
 *
 * Sans effet si elle est déjà là. Ne prend JAMAIS une adresse déjà déclarée par
 * quelqu'un d'autre, ni un compte Frappe en service : relier son compte
 * Microsoft ne doit donner la main sur aucune boîte existante.
 */
export async function relierBoiteMicrosoft(o: {
  tenantId: string;
  userId: string;
  graph: Graph;
  ancrage?: AncrageFrappe;
  /** Un compte PERSONNEL (outlook.com) : son adresse se lit autrement (`adresseDeLaBoite`). */
  personnel?: boolean;
}): Promise<IssueDeBoite> {
  const adresse = await adresseDeLaBoite(o.graph, o.personnel);
  if (!adresse) return { issue: "sans_boite" };

  const existante = await withTenant(o.tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; transport: string; proprietaire: string | null }>(
      "SELECT id, transport, proprietaire FROM mail_boites WHERE LOWER(adresse) = $1",
      [adresse],
    );
    return rows[0] ?? null;
  });
  if (existante) {
    if (existante.transport !== "microsoft" || existante.proprietaire !== o.userId) return { issue: "adresse_prise", adresse };
    // Déjà la sienne : la liaison vient d'être refaite, la boîte repart. Son
    // point d'ancrage est remis s'il a disparu de Frappe — sans lui, aucun
    // message ne pourrait s'enregistrer, donc aucun ne partirait.
    const ancrage = o.ancrage ?? (await ancrageReel(o.tenantId));
    const restant = await ancrage.comptesA(adresse);
    const compteFrappe = restant[0]?.name ?? (await ancrage.creer(adresse, adresse));
    await withTenant(o.tenantId, (tx) =>
      tx.query(
        "UPDATE mail_boites SET compte_frappe = $2, etat = 'active', etat_detail = NULL, etat_le = now(), updated_at = now() WHERE id = $1",
        [existante.id, compteFrappe],
      ),
    );
    return { issue: "reliee", boiteId: existante.id, adresse, neuve: false };
  }

  const ancrage = o.ancrage ?? (await ancrageReel(o.tenantId));
  const chezFrappe = await ancrage.comptesA(adresse);
  // Un compte EN SERVICE à cette adresse est une vraie boîte, déclarée ou non : on n'y touche pas.
  if (chezFrappe.some((c) => c.enable_incoming === 1 || c.enable_outgoing === 1)) return { issue: "adresse_prise", adresse };
  const compteFrappe = chezFrappe[0]?.name ?? (await ancrage.creer(adresse, adresse));
  if (!compteFrappe) throw new Error("Le point d'ancrage de la boîte n'a pas pu être créé chez Frappe.");

  const boiteId = await declarerBoite(
    o.tenantId,
    { userId: o.userId, isManager: false },
    {
      adresse,
      libelle: adresse,
      portee: "personnelle",
      proprietaire: o.userId,
      entrant: false,
      sortant: true,
      creerProspect: false,
      adressageDirect: false,
      suiviOuverture: false,
      membres: [],
      transport: "microsoft",
    },
    compteFrappe,
  );
  return { issue: "reliee", boiteId, adresse, neuve: true };
}

/** La boîte Microsoft 365 dont cette personne est titulaire, s'il y en a une. */
export async function boiteMicrosoftDe(tenantId: string, userId: string): Promise<{ id: string; adresse: string } | null> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{ id: string; adresse: string }>(
      "SELECT id, adresse FROM mail_boites WHERE transport = 'microsoft' AND proprietaire = $1 ORDER BY created_at LIMIT 1",
      [userId],
    ),
  );
  return rows[0] ?? null;
}

/** Où en est la liaison qui fait vivre une boîte Microsoft 365 — sans rien dire du compte lui-même. */
export type EtatDeLiaison =
  /** Elle peut envoyer. */
  | "active"
  /** Le titulaire a délié son compte Microsoft. */
  | "absente"
  /** Microsoft ne reconnaît plus la liaison. */
  | "rompue"
  /** Le compte est relié, mais pas pour envoyer (agenda seul). */
  | "sans_envoi";

export async function etatDeLiaison(tenantId: string, proprietaire: string | null): Promise<EtatDeLiaison> {
  if (!proprietaire) return "absente";
  const compte = await compteDe(tenantId, proprietaire, "microsoft");
  if (!compte) return "absente";
  if (compte.rompue) return "rompue";
  return capaciteAccordee(compte.portees, COURRIER) ? "active" : "sans_envoi";
}
