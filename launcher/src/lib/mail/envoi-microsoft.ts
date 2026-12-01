import "server-only";

import { CAPACITES, capaciteAccordee } from "@/config/microsoft365";
import { LiaisonInutilisable, jetonValide } from "@/lib/comptes-relies/depot";
import {
  createDocOnTarget,
  deleteDocOnTarget,
  fetchFileOnTarget,
  fetchPdfOnTarget,
  getDocOnTarget,
  updateDocOnTarget,
} from "@/lib/frappe-sync/frappe-writer";
import { CompteMailError } from "@/lib/mail/comptes";
import type { BoiteExpeditrice } from "@/lib/mail/depot";
import { assurerEcritureMessages } from "@/lib/mail/droit-ecriture";
import type { ResultatEnvoi } from "@/lib/mail/envoi";
import { enTexte } from "@/lib/mail/texte";
import {
  PIECES_MAX_OCTETS,
  composer,
  envoyer,
  identifiantDeMessage,
  issueDuRefus,
  type PieceAEnvoyer,
} from "@/lib/microsoft365/courrier";
import { clientGraph, type Graph } from "@/lib/microsoft365/graph";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";
import { tenantUrl } from "@/lib/tenancy/site-name";

/**
 * Un envoi depuis une boîte Microsoft 365 — ce que `expedier()` fait quand la
 * boîte ne part pas par Frappe.
 *
 * ── Ce que Frappe faisait tout seul, et que ce module refait ───────────────
 *
 * Pour une boîte ordinaire, `communication.email.make` crée le message chez
 * Frappe, rend le PDF du devis, joint les fichiers, puis remet le tout au
 * serveur SMTP. Ici Frappe n'envoie rien : le launcher va chercher le PDF et
 * les fichiers, compose le message, le remet à Microsoft, et ENREGISTRE le
 * message chez Frappe — pour qu'il figure sur la fiche du devis et dans
 * « Envoyés », comme tout autre.
 *
 * ── L'ordre, et pourquoi ───────────────────────────────────────────────────
 *
 *   1. le jeton, les pièces, leur taille — tout ce qui peut refuser est vérifié
 *      AVANT d'écrire quoi que ce soit ;
 *   2. le message est enregistré chez Frappe, marqué « en cours d'envoi » ;
 *   3. il est remis à Microsoft ;
 *   4. Microsoft l'accepte → marqué « envoyé » ; le refuse → l'enregistrement
 *      est retiré, et la personne lit pourquoi ; ne répond pas → il RESTE,
 *      marqué en cours, et la personne est prévenue qu'il est peut-être parti.
 *
 * Écrire avant d'envoyer, c'est accepter qu'une coupure laisse un message « en
 * cours » qui n'est jamais parti. L'inverse laisserait un message parti dont
 * rien ne garde la trace — celui-là, personne ne le retrouve.
 *
 * ⚠️  Écrit contre la documentation, éprouvé contre un double de Microsoft et
 *     un double de Frappe. Jamais vu partir d'une vraie boîte.
 */

/** Ce que `expedier()` a déjà calculé, et qui vaut pour les deux chemins. */
export interface EnvoiPrepare {
  destinataires: string[];
  copies: string[];
  objet: string;
  /** Le corps tel qu'il part : message, citation, signature. */
  html: string;
  document: { doctype: string; nom: string; joindrePdf: boolean } | null;
  /** Le message de Frappe auquel on répond. */
  repondA: string | null;
  /** Des NOMS de documents `File`, déjà contrôlés par l'appelant. */
  piecesJointes: string[];
  copieAExpediteur: boolean;
}

/** Ce dont l'envoi a besoin chez Frappe. Une interface, pour qu'un essai en tienne lieu. */
export interface FrappeDuCourrier {
  creer(doctype: string, valeurs: Record<string, unknown>): Promise<string>;
  maj(doctype: string, nom: string, valeurs: Record<string, unknown>): Promise<void>;
  supprimer(doctype: string, nom: string): Promise<void>;
  lire<T>(doctype: string, nom: string, champs: string[]): Promise<T | null>;
  fichier(url: string, nom: string): Promise<Buffer>;
  pdf(doctype: string, nom: string): Promise<Buffer>;
}

export interface MoyensMicrosoft {
  /** Le jeton du TITULAIRE de la boîte, et ce qu'il autorise. */
  jeton(userId: string): Promise<{ jeton: string; portees: readonly string[] }>;
  graph(jeton: string): Graph;
  frappe: FrappeDuCourrier;
  /** L'adresse publique d'un chemin du site de l'entreprise — pour le suivi d'ouverture. */
  lienDuSite(chemin: string): string | null;
}

const COURRIER = CAPACITES.find((c) => c.id === "courrier")!;

async function moyensReels(tenantId: string): Promise<MoyensMicrosoft> {
  const target = await resolveTenantTarget(tenantId);
  return {
    jeton: (userId) => jetonValide(tenantId, userId, "microsoft"),
    graph: (jeton) => clientGraph(jeton),
    frappe: {
      creer: (doctype, valeurs) => createDocOnTarget(target, doctype, valeurs),
      maj: async (doctype, nom, valeurs) => {
        // Frappe ne laisse personne modifier un message au niveau 0 d'origine :
        // le rôle du compte de service est posé une fois par site, puis mémorisé.
        await assurerEcritureMessages(target);
        await updateDocOnTarget(target, doctype, nom, valeurs);
      },
      supprimer: (doctype, nom) => deleteDocOnTarget(target, doctype, nom),
      lire: (doctype, nom, champs) => getDocOnTarget(target, doctype, nom, champs),
      fichier: async (url, nom) => Buffer.from(await (await fetchFileOnTarget(target, url, nom)).arrayBuffer()),
      pdf: (doctype, nom) => fetchPdfOnTarget(target, doctype, nom),
    },
    lienDuSite: (chemin) => (target.site ? tenantUrl(target.site, chemin) : null),
  };
}

// Le type d'une pièce, d'après son nom : Frappe ne le garde pas. Ce qui n'est
// pas ici part sous un type neutre, que toute messagerie propose d'enregistrer.
const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  txt: "text/plain",
  csv: "text/csv",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  zip: "application/zip",
};

export const typeDePiece = (nom: string): string => TYPES[nom.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

const mo = (octets: number) => (octets / 1_000_000).toFixed(1).replace(".", ",");

const tropLourd = (octets: number) =>
  new CompteMailError(
    `Les pièces jointes pèsent ${mo(octets)} Mo : par Microsoft 365, elles ne peuvent pas dépasser ${mo(PIECES_MAX_OCTETS)} Mo au total pour l'instant. Allégez-les, ou envoyez un lien de partage.`,
  );

interface FichierFrappe {
  name: string;
  file_url: string | null;
  file_name: string | null;
  file_size: number | null;
  is_private: 0 | 1;
}

export async function expedierParMicrosoft(
  tenantId: string,
  boite: BoiteExpeditrice,
  e: EnvoiPrepare,
  moyensDonnes?: MoyensMicrosoft,
): Promise<ResultatEnvoi> {
  if (!boite.proprietaire) {
    throw new CompteMailError("Cette boîte Microsoft 365 n'a pas de titulaire : elle ne peut pas envoyer.");
  }
  if (e.destinataires.length === 0) throw new CompteMailError("Aucun destinataire valide.");
  const moyens = moyensDonnes ?? (await moyensReels(tenantId));
  const { frappe } = moyens;

  // ── 1. Le jeton du titulaire ──────────────────────────────────────────────
  let jeton: string;
  try {
    const rendu = await moyens.jeton(boite.proprietaire);
    if (!capaciteAccordee(rendu.portees, COURRIER)) {
      throw new CompteMailError(
        `L'autorisation d'envoyer des e-mails n'a pas été donnée pour ${boite.adresse}. Son titulaire doit la relier de nouveau, depuis les réglages de la messagerie.`,
      );
    }
    jeton = rendu.jeton;
  } catch (err) {
    if (err instanceof LiaisonInutilisable) {
      throw new CompteMailError(
        err.nature === "absente"
          ? `La boîte ${boite.adresse} n'est plus reliée à un compte Microsoft 365. Son titulaire doit la relier de nouveau, depuis les réglages de la messagerie.`
          : err.message,
      );
    }
    throw err;
  }

  // ── 2. Les pièces : tout est lu AVANT d'écrire quoi que ce soit ───────────
  const pieces: PieceAEnvoyer[] = [];
  const fichiers: FichierFrappe[] = [];
  for (const nom of e.piecesJointes) {
    const f = await frappe.lire<FichierFrappe>("File", nom, ["name", "file_url", "file_name", "file_size", "is_private"]);
    if (!f?.file_url) throw new CompteMailError("Une pièce jointe est introuvable. Retirez-la, joignez-la de nouveau, puis renvoyez.");
    fichiers.push(f);
  }
  // La taille annoncée d'abord : inutile de télécharger ce qui sera refusé.
  const annonce = fichiers.reduce((somme, f) => somme + (f.file_size ?? 0), 0);
  if (annonce > PIECES_MAX_OCTETS) throw tropLourd(annonce);

  if (e.document?.joindrePdf) {
    pieces.push({
      nom: `${e.document.nom}.pdf`,
      type: "application/pdf",
      contenu: await frappe.pdf(e.document.doctype, e.document.nom),
    });
  }
  for (const f of fichiers) {
    const nom = f.file_name || f.file_url!.split("/").pop() || "piece-jointe";
    pieces.push({ nom, type: typeDePiece(nom), contenu: await frappe.fichier(f.file_url!, f.name) });
  }
  // Puis la taille RÉELLE : celle que Frappe annonce n'engage que lui.
  const reel = pieces.reduce((somme, p) => somme + p.contenu.length, 0);
  if (reel > PIECES_MAX_OCTETS) throw tropLourd(reel);

  // ── 3. Le fil : l'identifiant du message auquel on répond ─────────────────
  let enReponseA: string | null = null;
  if (e.repondA) {
    const parent = await frappe.lire<{ message_id: string | null }>("Communication", e.repondA, ["message_id"]).catch(() => null);
    enReponseA = parent?.message_id?.trim() || null;
  }

  const copies = [...e.copies];
  if (e.copieAExpediteur && !e.destinataires.includes(boite.adresse) && !copies.includes(boite.adresse)) copies.push(boite.adresse);
  const identifiant = identifiantDeMessage(boite.adresse);

  // ── 4. L'enregistrement chez Frappe, AVANT l'envoi ────────────────────────
  const communication = await frappe.creer("Communication", {
    communication_type: "Communication",
    communication_medium: "Email",
    sent_or_received: "Sent",
    subject: e.objet,
    content: e.html,
    sender: boite.adresse,
    recipients: e.destinataires.join(", "),
    ...(copies.length ? { cc: copies.join(", ") } : {}),
    // C'est ce rattachement qui fait figurer le message dans nos listes.
    email_account: boite.compteFrappe,
    ...(e.document ? { reference_doctype: e.document.doctype, reference_name: e.document.nom } : {}),
    ...(e.repondA ? { in_reply_to: e.repondA } : {}),
    message_id: identifiant,
    delivery_status: "Sending",
    has_attachment: pieces.length > 0 ? 1 : 0,
    seen: 1,
  });
  if (!communication) {
    throw new CompteMailError("Le message n'a pas pu être enregistré : il n'a pas été envoyé. Réessayez.");
  }

  // Le suivi d'ouverture, si le Dirigeant l'a allumé pour cette boîte : la même
  // image que Frappe pose lui-même, à la même adresse. Dans ce qui PART
  // seulement — pas dans ce qui est enregistré.
  const suivi = boite.suiviOuverture
    ? moyens.lienDuSite(`/api/method/frappe.core.doctype.communication.email.mark_email_as_seen?name=${encodeURIComponent(communication)}`)
    : null;
  const htmlEnvoye = suivi ? `${e.html}<img src="${suivi.replace(/"/g, "%22")}" alt="" width="1" height="1"/>` : e.html;

  // ── 5. La remise à Microsoft ──────────────────────────────────────────────
  try {
    const mime = await composer({
      de: boite.adresse,
      a: e.destinataires,
      cc: copies,
      objet: e.objet,
      html: htmlEnvoye,
      texte: enTexte(e.html, null),
      pieces,
      identifiant,
      enReponseA,
    });
    await envoyer(moyens.graph(jeton), mime);
  } catch (err) {
    const issue = issueDuRefus(err, boite.adresse);
    if (issue.issue === "inconnue") {
      // Peut-être parti : l'enregistrement reste, « en cours », et la personne
      // est prévenue. Le retirer effacerait la seule trace d'un message parti.
      console.error(`[courrier-microsoft] ${boite.id} : issue inconnue (${trace(err)})`);
      return { communication, etat: "inconnu", detail: issue.message, piecesJointes: e.piecesJointes.length };
    }
    // Rien n'est parti : l'enregistrement est retiré, pour que la fiche du
    // devis ne montre pas un envoi qui n'a pas eu lieu.
    await frappe.supprimer("Communication", communication).catch(async () => {
      await frappe.maj("Communication", communication, { delivery_status: "Error" }).catch(() => undefined);
    });
    if (issue.cause === "nous") console.error(`[courrier-microsoft] ${boite.id} : refus à regarder (${trace(err)})`);
    throw new CompteMailError(issue.message);
  }

  // ── 6. Parti : le dire chez Frappe, et y rattacher les pièces ─────────────
  // Rien ici ne peut plus défaire l'envoi : un échec est journalisé, pas levé.
  await frappe.maj("Communication", communication, { delivery_status: "Sent" }).catch((err) => {
    console.error(`[courrier-microsoft] ${boite.id} : message parti, état non mis à jour (${trace(err)})`);
  });
  for (const f of fichiers) {
    await frappe
      .creer("File", {
        file_url: f.file_url,
        file_name: f.file_name,
        is_private: f.is_private,
        attached_to_doctype: "Communication",
        attached_to_name: communication,
        folder: "Home/Attachments",
      })
      .catch((err) => {
        console.error(`[courrier-microsoft] ${boite.id} : pièce partie, non rattachée à l'historique (${trace(err)})`);
      });
  }

  return { communication, etat: "envoye", detail: null, piecesJointes: e.piecesJointes.length };
}

/** De quoi retrouver une cause dans un journal, sans jeton, sans adresse, sans texte de tiers. */
function trace(err: unknown): string {
  if (err && typeof err === "object" && "nature" in err && "statut" in err && "code" in err) {
    const e = err as { nature: unknown; statut: unknown; code: unknown };
    return `${String(e.nature)} ${String(e.statut)} ${String(e.code).slice(0, 60)}`;
  }
  return err instanceof Error ? err.name : "erreur";
}
