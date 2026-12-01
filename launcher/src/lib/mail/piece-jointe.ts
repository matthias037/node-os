import "server-only";

import { fetchFileOnTarget, listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";
import type { AccesMail } from "@/lib/mail/visibilite";

/**
 * Les pièces jointes : les lister, et les servir sans ouvrir de brèche.
 *
 * ── Pourquoi le navigateur ne peut pas les demander à Frappe ────────────────
 *
 * Deux raisons opposées, et il faut les deux pour comprendre le dispositif.
 *
 *   1. LE SALARIÉ LÉGITIME EST REFUSÉ. `/private/files/...` passe par
 *      `download_private_file`, qui remonte à `File.has_permission`, qui délègue
 *      à `Communication.has_permission`. Or les rôles sur `Communication` sont
 *      étroits : System Manager, Inbox User, et « All » avec `if_owner`
 *      seulement. Vérifié en direct avec un profil réaliste de salarié NØDE OS
 *      (`Sales User`, `All`, `Desk User`) : `is_downloadable()` → `False`.
 *      Le titulaire d'une boîte partagée ne pourrait pas ouvrir la pièce jointe
 *      d'un message qu'il a le droit de lire chez nous.
 *
 *   2. ET POURTANT LES MÉTADONNÉES FUIENT. Les conditions de requête de Frappe
 *      sur `File` laissent passer tout fichier dont le doctype de rattachement
 *      figure parmi les doctypes lisibles. Vérifié : le même salarié obtient les
 *      NOMS des deux `File` alors que `get_list("Communication")` lui rend une
 *      liste vide. Il voit donc l'existence de fichiers dont les octets lui sont
 *      refusés.
 *
 * La lecture passe donc par le compte de service, et le droit est décidé ICI,
 * à partir de `mail_boites`. C'est l'un des rares endroits du produit où les
 * permissions de Frappe sont à la fois trop strictes et trop laxistes.
 */

export interface PieceJointe {
  /** Nom du document `File` chez Frappe. Le seul identifiant qu'on expose. */
  id: string;
  nom: string;
  taille: number;
  type: string | null;
}

/** Champs lus. `file_url` reste côté serveur : il n'a rien à faire au navigateur. */
const CHAMPS = ["name", "file_name", "file_size", "file_type", "file_url", "is_private"];

interface LigneFile {
  name: string;
  file_name: string | null;
  file_size: number | null;
  file_type: string | null;
  file_url: string | null;
  is_private: 0 | 1;
}

/**
 * Les pièces jointes d'un message.
 *
 * ⚠️  L'APPELANT DOIT AVOIR DÉJÀ ÉTABLI son droit de lire ce message. Cette
 *     fonction ne le revérifie pas : elle prend le nom d'une `Communication`
 *     déjà autorisée. La règle est la même que partout ailleurs dans le module
 *     — le contrôle se fait une fois, à un endroit nommé, et le reste s'y fie.
 */
export async function piecesJointesDe(
  tenantId: string,
  communication: string,
): Promise<PieceJointe[]> {
  return (await fichiersDuMessage(tenantId, communication)).pieces;
}

/**
 * Les pièces jointes d'un message, ET l'adresse locale de chacune.
 *
 * Les adresses ne servent qu'au serveur : reconnaître, dans le corps du
 * message, les images que Frappe y a rangées (`cid:` → `/private/files/…`),
 * pour les passer au relais (`lib/mail/images-relais.ts`). Elles ne partent
 * jamais au navigateur — `pieces` est ce que l'écran reçoit.
 *
 * ⚠️  Même condition que `piecesJointesDe` : l'appelant a DÉJÀ établi son
 *     droit de lire ce message.
 */
export async function fichiersDuMessage(
  tenantId: string,
  communication: string,
): Promise<{ pieces: PieceJointe[]; fichiers: { id: string; url: string }[] }> {
  const target = await resolveTenantTarget(tenantId);
  const lignes = await listDocsOnTarget<LigneFile>(target, "File", {
    fields: CHAMPS,
    filters: [
      ["attached_to_doctype", "=", "Communication"],
      ["attached_to_name", "=", communication],
    ],
    limit: 50,
  });
  const pieces = lignes.map((l) => ({
    id: l.name,
    // ⚠️  Le nom vient de `file_name`, jamais du basename de `file_url`. La
    //     déduplication par `content_hash` fait délibérément partager une même
    //     URL à plusieurs `File` : le basename peut être le nom de la pièce
    //     jointe de QUELQU'UN D'AUTRE. Mesuré en direct.
    nom: l.file_name?.trim() || "piece-jointe",
    taille: Number(l.file_size) || 0,
    type: l.file_type,
  }));
  const fichiers = lignes.flatMap((l) => (l.file_url ? [{ id: l.name, url: l.file_url }] : []));
  return { pieces, fichiers };
}

/** Un fichier prêt à être relayé au navigateur. */
export interface FluxPieceJointe {
  corps: ReadableStream<Uint8Array> | null;
  statut: number;
  nom: string;
  taille: number | null;
  etag: string | null;
  rangeReponse: string | null;
}

/**
 * Résout une pièce jointe et rend son flux, si l'appelant y a droit.
 *
 * Rend `null` quand le fichier n'existe pas, n'appartient pas à une
 * `Communication`, ou que le message n'est pas dans une boîte de l'appelant.
 * Un seul cas de sortie : l'écran ne distingue pas « inexistant » de « refusé ».
 */
export async function servirPieceJointe(params: {
  tenantId: string;
  acces: AccesMail;
  fileId: string;
  /** Comptes Frappe que l'appelant relève, calculés par `lib/mail/messages`. */
  comptesAutorises: string[];
  range?: string | null;
  ifNoneMatch?: string | null;
}): Promise<FluxPieceJointe | null> {
  if (params.comptesAutorises.length === 0) return null;

  const target = await resolveTenantTarget(params.tenantId);

  const fichiers = await listDocsOnTarget<LigneFile & { attached_to_name: string | null }>(
    target,
    "File",
    {
      fields: [...CHAMPS, "attached_to_name"],
      filters: [
        ["name", "=", params.fileId],
        ["attached_to_doctype", "=", "Communication"],
      ],
      limit: 1,
    },
  );
  const f = fichiers[0];
  if (!f?.file_url || !f.attached_to_name) return null;

  // ── Le droit se vérifie sur le MESSAGE, dans le filtre de la requête ──────
  //
  // ⚠️  Et non par une comparaison en TypeScript après lecture : un `return`
  //     oublié dans une branche future rendrait le fichier. Ici, un message
  //     hors des boîtes de l'appelant ne remonte simplement pas.
  const messages = await listDocsOnTarget<{ name: string }>(target, "Communication", {
    fields: ["name"],
    filters: [
      ["name", "=", f.attached_to_name],
      ["email_account", "in", params.comptesAutorises],
    ],
    limit: 1,
  });
  if (messages.length === 0) return null;

  const reponse = await fetchFileOnTarget(target, f.file_url, f.name, {
    range: params.range,
    ifNoneMatch: params.ifNoneMatch,
  });

  return {
    corps: reponse.body,
    statut: reponse.status,
    nom: f.file_name?.trim() || "piece-jointe",
    taille: Number(reponse.headers.get("content-length")) || null,
    etag: reponse.headers.get("etag"),
    rangeReponse: reponse.headers.get("content-range"),
  };
}

/**
 * Le nom de fichier, réduit à ce qui peut voyager dans un en-tête.
 *
 * ⚠️  Le nom vient de l'EXTÉRIEUR : c'est l'expéditeur d'un e-mail qui le
 *     choisit. Frappe le passe par `.decode("unicode-escape", "ignore")` et
 *     l'insère SANS GUILLEMETS dans son propre `Content-Disposition`. Le
 *     recopier tel quel exposerait à l'injection d'en-tête.
 *
 * Deux formes, comme le veut la RFC 6266 : une version ASCII entre guillemets
 * pour les clients anciens, et `filename*` en UTF-8 percent-encodé pour que les
 * accents survivent.
 */
export function dispositionPieceJointe(nom: string): string {
  const propre = nom
    .replace(/[\r\n\v\f\u0000-\u001f\u007f]/g, "")
    .replace(/["\\]/g, "_")
    .replace(/^\.+/, "_")
    .slice(0, 180)
    .trim();
  const sur = propre || "piece-jointe";
  const ascii = sur.replace(/[^\x20-\x7e]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(sur)}`;
}

/**
 * Ne retient que les fichiers que l'appelant vient RÉELLEMENT de téléverser.
 *
 * ── Le trou que cette fonction ferme ────────────────────────────────────────
 *
 * ⚠️  `add_attachments` (email.py:246-274) ne vérifie AUCUNE permission sur les
 *     `File` qu'on lui nomme : un `frappe.db.get_value` puis un
 *     `save(ignore_permissions=True)`. Le seul contrôle porte sur le document de
 *     référence, pas sur les fichiers.
 *
 *     Une route qui accepterait des noms de `File` depuis le navigateur
 *     laisserait donc n'importe quel salarié se faire envoyer par e-mail un
 *     bulletin de paie, un contrat ou une pièce comptable — il lui suffirait
 *     d'en connaître le nom de document, qui est une chaîne courte et devinable.
 *
 * Deux conditions cumulatives, et il faut les deux :
 *
 *   • `owner` = l'utilisateur Frappe de l'appelant. Il n'a téléversé que ses
 *     propres fichiers ;
 *   • `attached_to_doctype` VIDE. Notre téléversement n'attache à rien —
 *     délibérément, pour ne pas polluer la fiche du devis ni dépendre de son
 *     `max_attachments`. Un fichier déjà rattaché à un document est donc, par
 *     construction, un fichier qui vient d'ailleurs : la pièce comptable d'un
 *     collègue, ou une pièce jointe reçue dans une autre boîte.
 *
 * Ce qui est écarté est RENDU À L'APPELANT plutôt qu'ignoré : un envoi amputé
 * en silence est exactement ce que `expedier` recompte pour l'éviter.
 */
export async function piecesTeleverseesPar(
  tenantId: string,
  utilisateurFrappe: string,
  noms: string[],
): Promise<{ retenus: string[]; ecartes: string[] }> {
  if (noms.length === 0) return { retenus: [], ecartes: [] };

  const target = await resolveTenantTarget(tenantId);
  const lignes = await listDocsOnTarget<{ name: string }>(target, "File", {
    fields: ["name"],
    filters: [
      ["name", "in", noms],
      ["owner", "=", utilisateurFrappe],
      ["attached_to_doctype", "in", ["", null]],
    ],
    limit: noms.length,
  });

  const ok = new Set(lignes.map((l) => l.name));
  return {
    retenus: noms.filter((n) => ok.has(n)),
    ecartes: noms.filter((n) => !ok.has(n)),
  };
}
