import "server-only";

import {
  callMethodOnTarget,
  listDocsOnTarget,
  FrappeWriteError,
} from "@/lib/frappe-sync/frappe-writer";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";
import { CompteMailError, traduireErreurFrappe } from "@/lib/mail/comptes";
import { corpsHtml, echapper, signatureHtml } from "@/lib/mail/signature";
import type { BoiteExpeditrice } from "@/lib/mail/depot";
import { assurerEnvoiDesDocuments } from "@/lib/mail/droit-ecriture";
import { expedierParMicrosoft } from "@/lib/mail/envoi-microsoft";
import { marquerPistesContactees } from "@/lib/crm/contactee";

/**
 * L'envoi d'un message — le seul endroit du produit où un e-mail part.
 *
 * ── Pourquoi côté SERVEUR, alors que tout l'ERP parle à Frappe côté navigateur ─
 *
 * Trois raisons, et chacune suffirait :
 *
 *   1. L'EXPÉDITEUR. `find_outgoing` de Frappe essaie l'adresse, puis le
 *      doctype, puis LE COMPTE PAR DÉFAUT. Répondre depuis une adresse sans
 *      compte sortant fait donc partir le message depuis la boîte générale de
 *      l'entreprise — et le range dans la boîte de réception de son titulaire.
 *      Sans erreur. Notre registre des droits d'envoi vit dans PostgreSQL : le
 *      navigateur ne peut pas le consulter.
 *
 *   2. LA SIGNATURE. Composée côté client, elle deviendrait éditable par
 *      l'appelant : un POST forgé enverrait un message signé du bloc d'une
 *      autre boîte. Le Desk de Frappe se le permet — ses boîtes n'ont aucun
 *      modèle d'accès. Les nôtres en ont un, et il ne vaut que s'il tient.
 *
 *   3. LES PIÈCES JOINTES D'UN TRANSFERT. `add_attachments` ne vérifie AUCUNE
 *      permission sur les `File` qu'on lui nomme et enregistre en
 *      `ignore_permissions`. Un identifiant de fichier accepté depuis le
 *      navigateur laisserait n'importe quel salarié se faire envoyer par e-mail
 *      un bulletin de paie ou un contrat dont il connaîtrait le nom de document.
 */

/** Ce qu'un envoi demande. */
export interface DemandeEnvoi {
  /** Destinataires, tels que saisis. Éclatés et validés ici. */
  destinataires: string;
  copie?: string;
  objet: string;
  /** Corps en TEXTE BRUT. Le HTML est composé ici, jamais reçu. */
  message: string;
  copieAExpediteur?: boolean;
  /** Document ERP/CRM auquel rattacher le message, et dont joindre le PDF. */
  document?: { doctype: string; nom: string; joindrePdf: boolean } | null;
  /** Message auquel celui-ci répond, pour l'enchaînement du fil. */
  repondA?: string | null;
  /** Noms de `File` déjà téléversés par l'appelant. */
  piecesJointes?: string[];
  /**
   * Date d'expédition différée, au format `AAAA-MM-JJ HH:MM:SS`.
   *
   * ⚠️  DEUX PIÈGES, et chacun suffit à rendre la programmation décorative.
   *
   *     1. `now: 1` ANNULE `send_after`. Vérifié dans le source : le chemin
   *        immédiat appelle `q.send()`, dont la garde `can_send_now()` ne
   *        regarde jamais `send_after` — ce filtre n'existe que dans le vidage
   *        planifié. Poser les deux fait partir le message tout de suite,
   *        pendant que l'écran annonce une programmation.
   *
   *     2. Un `send_after` ENTIER est lu comme un NOMBRE DE JOURS, pas comme un
   *        horodatage. Passer `Date.now()/1000` programmerait l'envoi dans plus
   *        de quatre millions de jours — sans erreur.
   *
   *     D'où une CHAÎNE de date, et `now` retiré dès que ce champ est présent.
   */
  envoyerLe?: string | null;
  /**
   * Citation du message d'origine, EN HTML DÉJÀ COMPOSÉ par `citation()`.
   *
   * ⚠️  Champ distinct de `message`, qui est du texte brut par contrat. Les
   *     mélanger produirait une chaîne où coexistent du texte non échappé et du
   *     HTML de confiance, sans marqueur pour les distinguer — la forme exacte
   *     de défaut que la relecture suivante ne voit pas.
   */
  citationHtml?: string;
}

/** Ce que l'envoi a réellement produit. */
export interface ResultatEnvoi {
  communication: string;
  /** Ce que la file d'envoi de Frappe dit du message. */
  etat: "envoye" | "programme" | "en_attente" | "echec" | "inconnu";
  /** Pour un envoi programmé : quand il partira. */
  programmePour?: string | null;
  detail: string | null;
  /** Nombre de fichiers réellement attachés, PDF généré compris. */
  piecesJointes: number;
}

const MAX_DESTINATAIRES = 25;

/**
 * Éclate et valide une liste d'adresses.
 *
 * ⚠️  `split_emails` de Frappe éclate sur la virgule ET sur le retour à la
 *     ligne, et `recipients` est un champ de type `Code`, donc exclu de son
 *     filtre anti-injection. Une chaîne collée depuis un e-mail —
 *     « Jean <j@x.fr>\nPaul <p@y.fr> » — devient DEUX destinataires, tous deux
 *     valides, sans un mot à l'écran. Le réflexe « je passe la chaîne telle
 *     quelle, Frappe validera » ajoute un destinataire que personne n'a vu.
 *
 * On éclate donc nous-mêmes, on rend les adresses NUES, et l'appelant peut les
 * montrer avant d'envoyer.
 */
export function adresses(brut: string): string[] {
  const sortie: string[] = [];
  const vues = new Set<string>();
  for (const morceau of brut.split(/[,;\n\r]+/)) {
    const t = morceau.trim();
    if (!t) continue;
    // « Jean Dupont <jean@x.fr> » → « jean@x.fr ». Frappe normalise de toute
    // façon `sender` à l'adresse nue ; on fait pareil pour les destinataires,
    // afin que ce qu'on affiche soit ce qui partira.
    const entre = t.match(/<([^>]+)>/);
    const a = (entre ? entre[1] : t).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a) || a.length > 254) continue;
    if (vues.has(a)) continue;
    vues.add(a);
    sortie.push(a);
    if (sortie.length >= MAX_DESTINATAIRES) break;
  }
  return sortie;
}

/**
 * Normalise un objet d'e-mail.
 *
 * ⚠️  TOUTES les frontières de ligne, pas seulement `\r\n`. Notre nettoyage
 *     précédent était plus étroit que le `sanitize_email_header` de Frappe, qui
 *     coupe sur `str.splitlines` : `\v`, `\f`, les séparateurs `\x1c`-`\x1e`,
 *     `\x85` et les séparateurs Unicode passaient. Frappe les retirerait de
 *     l'EN-TÊTE, mais l'objet aurait été stocké tel quel dans
 *     `Communication.subject` et réaffiché — un objet qui se casse en deux
 *     lignes dans nos listes, sans cause visible.
 */
export function objetPropre(v: string): string {
  return v
    .replace(/[\r\n\v\f\u001c\u001d\u001e\u0085\u2028\u2029]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 200);
}

/** Préfixe de réponse ou de transfert, sans empilement. */
export function objetDeReponse(objet: string, forme: "reponse" | "transfert"): string {
  const prefixe = forme === "reponse" ? "Re : " : "Tr : ";
  // On retire les préfixes déjà présents, français et anglais, éventuellement
  // répétés — « Re: Re: RE : Tr: » est ce que produisent quelques allers-retours
  // entre deux messageries de langues différentes.
  const nu = objet.replace(/^\s*((re|ré|tr|fw|fwd)\s*(\[\d+\])?\s*:\s*)+/i, "");
  return objetPropre(prefixe + nu);
}

/**
 * La citation du message d'origine.
 *
 * ⚠️  On cite du TEXTE, jamais le HTML d'origine. La convention de Frappe
 *     réinsère le résultat de `html2text` sans échappement : un
 *     `&lt;img src=x onerror=…&gt;` du message d'origine y REDEVIENT une
 *     balise. Chez Frappe, `sanitize_html` rattrape à l'enregistrement ; chez
 *     nous, la citation passerait d'abord par l'écran de rédaction.
 */
export function citation(params: {
  auteur: string;
  date: string;
  texte: string;
}): string {
  const entete = `Le ${params.date}, ${params.auteur} a écrit :`;
  const lignes = params.texte
    .split("\n")
    .slice(0, 200)
    .map((l) => `<div>${echapper(l) || "&nbsp;"}</div>`)
    .join("");
  return (
    `<div style="margin-top:16px;color:#666;font-size:13px">${echapper(entete)}</div>` +
    `<blockquote style="margin:8px 0 0;padding-left:12px;border-left:2px solid #ddd;color:#666;font-size:13px">${lignes}</blockquote>`
  );
}

/**
 * Expédie, puis VÉRIFIE que le message est réellement parti.
 *
 * ── Pourquoi la vérification n'est pas un luxe ──────────────────────────────
 *
 * ⚠️  Un site dont `mute_emails` vaut 1 répond 200 sans rien envoyer :
 *     `EmailQueue.send()` sort sans exception, la ligne reste « Not Sent », et
 *     `email_account` demeure NULL sur la Communication — donc le message
 *     n'apparaît dans aucune boîte, pas même celle de son auteur. Aucun réglage
 *     lisible par l'API ne permet de le savoir à l'avance : on ne peut le
 *     constater qu'APRÈS, sur la ligne de file.
 *
 * ⚠️  Et `add_attachments` ignore EN SILENCE toute forme qu'il ne reconnaît pas
 *     (`else: continue`). Envoyer `[{file_url: …}]` — le réflexe quand on a la
 *     réponse du téléversement sous la main — fait partir le devis SANS son
 *     annexe, en HTTP 200. Recompter les fichiers attachés est le seul contrôle
 *     qui distingue un envoi complet d'un envoi amputé.
 */
export async function expedier(
  tenantId: string,
  boite: BoiteExpeditrice,
  d: DemandeEnvoi,
): Promise<ResultatEnvoi> {
  const resultat = await expedierSansSuite(tenantId, boite, d);
  // Parti : les pistes « Nouvelle » à qui il est adressé deviennent
  // « Contactée » (21/10/2026). Pas pour un envoi programmé, qui n'est pas
  // encore parti ; jamais bloquant (`lib/crm/contactee`).
  if (!d.envoyerLe) {
    const visees = [...adresses(d.destinataires), ...(d.copie ? adresses(d.copie) : [])];
    const piste = d.document?.doctype === "CRM Lead" ? d.document.nom : undefined;
    await marquerPistesContactees(await resolveTenantTarget(tenantId), visees, piste);
  }
  return resultat;
}

async function expedierSansSuite(
  tenantId: string,
  boite: BoiteExpeditrice,
  d: DemandeEnvoi,
): Promise<ResultatEnvoi> {
  const target = await resolveTenantTarget(tenantId);

  const destinataires = adresses(d.destinataires);
  if (destinataires.length === 0) {
    throw new CompteMailError("Aucun destinataire valide.");
  }
  const copies = d.copie ? adresses(d.copie) : [];

  const signature = signatureHtml({
    membre: boite.signatureExpediteur,
    boite: boite.signatureBoite,
  });
  const objet = objetPropre(d.objet);
  const contenu = corpsHtml(d.message, (d.citationHtml ?? "") + signature);

  // ── Le compte de service doit pouvoir envoyer CE type de document ─────────
  //
  // Frappe l'exige sur le document lui-même, et il ne l'a pas d'origine pour
  // les devis : le bouton « Envoyer le devis par e-mail » était refusé pour
  // tout le monde (mesuré le 07/10/2026 — voir `droit-ecriture.ts`). Vaut pour
  // les deux chemins : Frappe pour l'envoyer, Microsoft 365 pour en lire le PDF.
  if (d.document) await assurerEnvoiDesDocuments(target, d.document.doctype);

  // ── Une boîte Microsoft 365 ne part pas par Frappe ────────────────────────
  //
  // Microsoft a retiré les mots de passe de ses boîtes : le SMTP de Frappe n'y
  // entre plus. Le message part par l'API de Microsoft, avec le jeton du
  // titulaire, et s'enregistre chez Frappe comme les autres. C'est ICI que tout
  // envoi passe — écran, devis, Autopilot, Growth : un seul aiguillage suffit.
  if (boite.transport === "microsoft") {
    // Frappe sait retenir un message jusqu'à une heure dite ; Microsoft aussi,
    // mais pas par l'autorisation que nous demandons. Le dire, plutôt que
    // d'envoyer tout de suite un message que la personne voulait différer.
    if (d.envoyerLe) {
      throw new CompteMailError(
        "L'envoi programmé n'existe pas encore pour une boîte Microsoft 365. Envoyez maintenant, ou choisissez une autre boîte.",
      );
    }
    try {
      return await expedierParMicrosoft(tenantId, boite, {
        destinataires,
        copies,
        objet,
        html: contenu,
        document: d.document ?? null,
        repondA: d.repondA ?? null,
        piecesJointes: d.piecesJointes ?? [],
        copieAExpediteur: d.copieAExpediteur === true,
      });
    } catch (err) {
      if (err instanceof FrappeWriteError) throw new CompteMailError(traduireErreurFrappe(err.message));
      throw err;
    }
  }

  const args: Record<string, unknown> = {
    recipients: destinataires.join(", "),
    subject: objet,
    content: contenu,
    // ⚠️  `sender` EXPLICITE. Sans lui, `_make` retombe sur
    //     `get_formatted_email(frappe.session.user)` — c'est-à-dire le COMPTE
    //     DE SERVICE du tenant, dont l'adresse technique serait visible par le
    //     client. Le chemin navigateur n'avait pas ce problème ; le chemin
    //     serveur l'a, et il est silencieux.
    sender: boite.adresse,
    // ⚠️  `send_email: 1` MÊME POUR UN DIFFÉRÉ. C'est lui qui fait poser
    //     `email_account` sur la Communication — sans quoi le message serait
    //     invisible dans nos listes, qui filtrent sur ce champ, tout en étant
    //     marqué « envoyé » pour tout lecteur de Frappe. Un message que
    //     personne ne voit et que tout le monde croit parti.
    send_email: 1,
  };

  if (d.envoyerLe) {
    // Différé : la file s'en charge au moment dit. `now` est ABSENT, pas à
    // zéro — voir le commentaire de `envoyerLe`.
    args.send_after = d.envoyerLe;
  } else {
    // Immédiat : `now` remet le message au serveur SMTP dans cette requête,
    // donc l'erreur de configuration remonte à l'écran pendant que le client
    // regarde, au lieu d'apparaître dans un journal des minutes plus tard.
    args.now = 1;
  }

  if (copies.length) args.cc = copies.join(", ");
  if (d.copieAExpediteur) args.send_me_a_copy = 1;

  if (d.document) {
    args.doctype = d.document.doctype;
    args.name = d.document.nom;
    if (d.document.joindrePdf) {
      args.print_format = "Standard";
      args.print_letterhead = 1;
    }
  }

  // Le chaînage du fil. Frappe ne pose l'en-tête `In-Reply-To` que si la
  // Communication parente porte un `message_id` : un parent créé autrement que
  // par la relève IMAP ou par `email.make` n'en a pas. Le champ est alors bien
  // enregistré chez nous — le fil paraît correct dans notre écran — et le
  // message part sans en-tête de chaînage. Le fil se voit chez nous, pas chez
  // le client. On le pose quand même : c'est ce qui alimente notre propre vue.
  if (d.repondA) args.in_reply_to = d.repondA;

  // ⚠️  Des NOMS de documents `File`, seule forme que `add_attachments`
  //     reconnaît. `[{file_url}]` et `[{name}]` sont avalés en silence.
  if (d.piecesJointes?.length) args.attachments = d.piecesJointes;

  let communication: string;
  try {
    const reponse = await callMethodOnTarget<{ name?: string }>(
      target,
      "frappe.core.doctype.communication.email.make",
      args,
      { attendTiers: true },
    );
    communication = reponse?.name ?? "";
  } catch (err) {
    if (err instanceof FrappeWriteError) throw new CompteMailError(traduireErreurFrappe(err.message));
    throw err;
  }

  if (!communication) {
    return { communication: "", etat: "inconnu", detail: null, piecesJointes: 0 };
  }

  const [etat, piecesJointes] = await Promise.all([
    etatDeLEnvoi(tenantId, communication),
    compterPiecesJointes(tenantId, communication),
  ]);

  return { communication, ...etat, piecesJointes };
}

/**
 * Ce que la file d'envoi dit du message qu'on vient de créer.
 *
 * C'est la seule façon de distinguer « parti » de « accepté puis avalé ». Un
 * échec ici n'annule rien : le message peut être parti quand même, et prétendre
 * l'inverse ferait renvoyer un doublon.
 */
async function etatDeLEnvoi(
  tenantId: string,
  communication: string,
): Promise<{
  etat: ResultatEnvoi["etat"];
  detail: string | null;
  programmePour?: string | null;
}> {
  try {
    const target = await resolveTenantTarget(tenantId);
    const lignes = await listDocsOnTarget<{
      status: string;
      error: string | null;
      send_after: string | null;
    }>(
      target,
      "Email Queue",
      {
        // ⚠️  `send_after` fait partie des champs demandés, sinon la branche
        //     « programmé » ci-dessous ne peut pas être écrite : un différé
        //     reste « Not Sent » jusqu'à l'heure dite et serait classé « en
        //     attente », c'est-à-dire présenté comme un incident.
        fields: ["status", "error", "send_after"],
        filters: [["communication", "=", communication]],
        limit: 5,
      },
    );
    if (lignes.length === 0) return { etat: "inconnu", detail: null };

    if (lignes.some((l) => l.status === "Error")) {
      const l = lignes.find((l) => l.status === "Error");
      return { etat: "echec", detail: (l?.error ?? "").slice(0, 300) || null };
    }
    if (lignes.every((l) => l.status === "Sent")) return { etat: "envoye", detail: null };

    // Programmé : la ligne attend son heure, ce n'est pas un incident.
    const differe = lignes.find((l) => l.status === "Not Sent" && l.send_after);
    if (differe) {
      return { etat: "programme", detail: null, programmePour: differe.send_after };
    }

    return { etat: "en_attente", detail: null };
  } catch {
    return { etat: "inconnu", detail: null };
  }
}

/** Combien de fichiers sont RÉELLEMENT attachés au message envoyé. */
async function compterPiecesJointes(tenantId: string, communication: string): Promise<number> {
  try {
    const target = await resolveTenantTarget(tenantId);
    const lignes = await listDocsOnTarget<{ name: string }>(target, "File", {
      fields: ["name"],
      filters: [
        ["attached_to_doctype", "=", "Communication"],
        ["attached_to_name", "=", communication],
      ],
      limit: 50,
    });
    return lignes.length;
  } catch {
    return 0;
  }
}
