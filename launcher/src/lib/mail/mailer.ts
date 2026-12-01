import "server-only";

import nodemailer, { type Transporter } from "nodemailer";

import {
  adresseDeReponse,
  adresseNue,
  boitesDEnvoi,
  etatDesFamilles,
  expeditionDeLaFamille,
  identifiantsSmtp,
  type Expedition,
  type FamilleDEnvoi,
} from "@/lib/mail/familles";
import { LOGO_CID, LOGO_NODEOS_BASE64 } from "@/lib/mail/logo";

/**
 * Envoi d'e-mails DE LA PLATEFORME.
 *
 * ── Deux expéditeurs, et il ne faut pas les confondre ───────────────────────
 *
 * NØDE OS envoie deux familles de messages, et elles ne partent pas du même
 * endroit :
 *
 *   1. Les messages de la PLATEFORME — invitation à rejoindre un espace,
 *      réinitialisation de mot de passe. Le destinataire n'a pas encore de
 *      compte, et le client n'a souvent branché aucune messagerie. Ils partent
 *      donc d'ici, depuis l'adresse de NØDE OS. C'est ce module.
 *
 *   2. Les documents COMMERCIAUX — devis, factures. Ils partent de l'adresse du
 *      client, par son propre serveur, via Frappe (cf. `POST /api/mail/envoi`
 *      dans `lib/erp/api.ts`). Les expédier d'ici mettrait notre domaine sur ses
 *      factures, enverrait les réponses chez nous, et les ferait classer en
 *      indésirables.
 *
 * ── Non configuré : on le DIT, on n'échoue pas en silence ───────────────────
 *
 * Sans transport déclaré, `mailPret()` rend `false` et l'appelant retombe sur
 * le comportement d'avant — afficher le lien à copier. C'est ce qui permet à
 * une instance sans e-mail de rester utilisable, à condition que l'écran cesse
 * de promettre un envoi qui n'aura pas lieu.
 *
 * ── Une boîte par famille de messages (12/10/2026) ──────────────────────────
 *
 * Chaque message dit sa FAMILLE (`notifications`, `facturation`,
 * `nouveautes`) ; une famille qui a sa boîte en part, et s'y authentifie pour
 * elle-même. Sans boîte à elle, elle part de `MAIL_FROM`, comme avant. Les
 * règles sont dans `lib/mail/familles.ts`, sans rien d'autre : ce fichier-ci
 * ne fait que les appliquer au transport.
 */

export type TransportMail = "smtp" | "resend";

export interface MessageMail {
  /**
   * La famille du message : elle décide de la boîte d'où il part. Absente, il
   * part de la boîte par défaut.
   */
  famille?: FamilleDEnvoi;
  destinataire: string;
  objet: string;
  html: string;
  /** Version texte. Un message sans elle perd des points chez les filtres. */
  texte: string;
  /**
   * Joindre le logo de la marque en pièce « inline », référencée par
   * `<img src="cid:logo-nodeos">`.
   *
   * ⚠️  SMTP uniquement. L'API de Resend n'expose pas de `Content-ID` : le
   *     logo y serait attaché comme une pièce jointe ordinaire, visible en bas
   *     du message et absente de l'en-tête. On préfère l'omettre — le gabarit
   *     reste lisible sans lui, le nom de la marque étant aussi en texte.
   */
  avecLogo?: boolean;
  /**
   * En-têtes supplémentaires.
   *
   * ── Pourquoi ils existent : `List-Unsubscribe` ──────────────────────────
   *
   * ⚠️  Sur un message de prospection, Gmail et Outlook n'affichent leur bouton
   *     natif « Se désabonner » que si le message porte `List-Unsubscribe` ET
   *     `List-Unsubscribe-Post`. Sans eux, la seule sortie offerte au
   *     destinataire est le bouton « Spam ».
   *
   *     Et une plainte pour spam n'abîme pas que la lettre d'information : elle
   *     dégrade la réputation de TOUT le domaine, donc les invitations et les
   *     réinitialisations de mot de passe de tous nos clients, qui partent de la
   *     même adresse.
   */
  enTetes?: Record<string, string>;
  /**
   * Où va la réponse, à la place de `MAIL_REPLY_TO` — le formulaire de
   * node-tech.eu y met l'adresse du visiteur (22/10/2026). ⚠️ Une adresse
   * VALIDÉE seulement : elle part dans un en-tête.
   */
  repondreA?: string;
}

interface ConfigMail {
  transport: TransportMail;
  expediteur: string;
  /** SMTP uniquement. */
  smtp?: { host: string; port: number; secure: boolean; user?: string; pass?: string };
  /** Resend uniquement. */
  cleApi?: string;
}

function lireConfig(): ConfigMail | null {
  const expediteur = (process.env.MAIL_FROM ?? "").trim();
  const transport = (process.env.MAIL_TRANSPORT ?? "").trim().toLowerCase();
  if (!expediteur || !transport) return null;

  if (transport === "resend") {
    const cleApi = (process.env.RESEND_API_KEY ?? "").trim();
    return cleApi ? { transport: "resend", expediteur, cleApi } : null;
  }

  if (transport === "smtp") {
    const host = (process.env.SMTP_HOST ?? "").trim();
    if (!host) return null;
    // 465 = TLS implicite ; 587 et 25 = STARTTLS, négocié par nodemailer.
    // Se tromper ici produit un délai d'attente muet, pas une erreur claire.
    const port = Number(process.env.SMTP_PORT ?? 587) || 587;
    const secureDeclare = (process.env.SMTP_SECURE ?? "").trim();
    const secure = secureDeclare ? secureDeclare === "1" : port === 465;
    const user = (process.env.SMTP_USER ?? "").trim() || undefined;
    const pass = (process.env.SMTP_PASSWORD ?? "").trim() || undefined;
    return { transport: "smtp", expediteur, smtp: { host, port, secure, user, pass } };
  }

  return null;
}

/** Vrai si un transport est configuré. À interroger AVANT de promettre un envoi. */
export function mailPret(): boolean {
  return lireConfig() !== null;
}

/**
 * État de la configuration d'e-mail, sans rien envoyer.
 *
 * Sert au bilan de santé : une erreur de configuration doit se voir AVANT
 * qu'une invitation soit perdue, pas après.
 */
export function diagnosticMail(): { ok: boolean; detail: string } {
  const config = lireConfig();
  if (!config) {
    return {
      ok: false,
      detail:
        "aucun transport — les invitations ne sont pas envoyées, le lien est affiché à la place",
    };
  }

  if (config.transport === "smtp") {
    const smtp = config.smtp!;
    // ── Le piège des hébergeurs de messagerie ────────────────────────────────
    //
    // Hostinger, OVH, Gmail : un serveur SMTP authentifié n'accepte d'expédier
    // QUE depuis la boîte qui s'est authentifiée. Un `MAIL_FROM` différent de
    // `SMTP_USER` produit un refus au moment de l'envoi — donc une invitation
    // perdue, des jours après la mise en service, sans que rien n'ait alerté.
    if (smtp.user && adresseNue(config.expediteur) !== smtp.user.toLowerCase()) {
      return {
        ok: false,
        detail: `MAIL_FROM (${adresseNue(config.expediteur)}) diffère de SMTP_USER (${smtp.user}) — la plupart des serveurs refuseront l'envoi`,
      };
    }
    const base = smtp.user
      ? `SMTP ${smtp.host}:${smtp.port} en tant que ${smtp.user}`
      : `SMTP ${smtp.host}:${smtp.port}, sans authentification`;
    return avecLesFamilles(base);
  }

  return avecLesFamilles(`Resend, expéditeur ${adresseNue(config.expediteur)}`);
}

/**
 * Complète le diagnostic par les familles qui ont leur boîte — et le rend
 * FAUX si le réglage d'une famille est illisible : elle part alors de la boîte
 * par défaut, ce que personne n'a voulu, et rien d'autre ne le dirait.
 */
function avecLesFamilles(base: string): { ok: boolean; detail: string } {
  const familles = etatDesFamilles(process.env);
  const probleme = familles.find((f) => f.probleme);
  if (probleme) return { ok: false, detail: probleme.probleme! };
  const propres = familles.filter((f) => f.propre);
  if (propres.length === 0) return { ok: true, detail: base };
  return {
    ok: true,
    detail: `${base} ; ${propres.map((f) => `${f.libelle.toLowerCase()} : ${f.adresse}`).join(", ")}`,
  };
}

/**
 * Ouvre une connexion au serveur et s'authentifie, SANS envoyer de message.
 *
 * C'est la seule façon de distinguer « mot de passe refusé » de « le message
 * est parti mais n'arrive pas ». Resend n'expose pas d'équivalent : on se
 * contente alors du diagnostic statique.
 */
export async function verifierTransport(): Promise<{
  ok: boolean;
  detail: string;
  /** Une ligne par boîte d'envoi : celle par défaut, puis celle de chaque famille qui a la sienne. */
  boites?: { adresse: string; ok: boolean; detail: string }[];
}> {
  const config = lireConfig();
  if (!config) return diagnosticMail();
  if (config.transport !== "smtp") return diagnosticMail();

  // ── CHAQUE boîte, pas seulement la première ───────────────────────────────
  //
  // ⚠️  Une boîte de famille dont le mot de passe est refusé ne gêne pas les
  //     autres : sans cet essai boîte par boîte, la panne ne se verrait qu'au
  //     premier message perdu de SA famille — un reçu, une relance d'impayé.
  //     L'une après l'autre : trois authentifications simultanées depuis la
  //     même adresse ressemblent à une attaque pour l'hébergeur.
  const boites: { adresse: string; ok: boolean; detail: string }[] = [];
  for (const boite of boitesDEnvoi(process.env)) {
    const expedition = expeditionDeLaFamille(process.env, boite.famille)!;
    try {
      await transporteurSmtp(config, expedition, boite.famille).verify();
      boites.push({ adresse: boite.adresse, ok: true, detail: "connexion et authentification acceptées" });
    } catch (err) {
      boites.push({
        adresse: boite.adresse,
        ok: false,
        detail: err instanceof Error ? err.message : "connexion refusée",
      });
    }
  }

  const refusee = boites.find((b) => !b.ok);
  if (refusee) {
    return { ok: false, detail: `${refusee.adresse} : ${refusee.detail}`, boites };
  }
  return {
    ok: true,
    detail:
      boites.length > 1
        ? `connexion et authentification acceptées par ${config.smtp!.host} pour ${boites.length} boîtes`
        : `connexion et authentification acceptées par ${config.smtp!.host}`,
    boites,
  };
}

// Un transport SMTP tient un pool de connexions : le recréer à chaque message
// rouvrirait une session TLS par invitation. Un transport PAR BOÎTE : chacune
// s'authentifie pour elle-même, et une session ouverte au nom du support ne
// peut pas expédier pour la facturation.
const transporteurs = new Map<string, Transporter>();

function transporteurSmtp(config: ConfigMail, expedition: Expedition, famille?: FamilleDEnvoi): Transporter {
  const smtp = config.smtp!;
  const { user, pass } = identifiantsSmtp(process.env, expedition, famille);
  const cle = user ?? "";
  const connu = transporteurs.get(cle);
  if (connu) return connu;
  const neuf = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: user ? { user, pass } : undefined,
    pool: true,
    maxConnections: 3,
  });
  transporteurs.set(cle, neuf);
  return neuf;
}

async function envoyerParResend(
  config: ConfigMail,
  message: MessageMail,
  expedition: Expedition,
  reponseA: string | null,
): Promise<void> {
  const reponse = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.cleApi}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: expedition.expediteur,
      to: [message.destinataire],
      subject: message.objet,
      html: message.html,
      text: message.texte,
      ...(reponseA ? { reply_to: reponseA } : {}),
      ...(message.enTetes ? { headers: message.enTetes } : {}),
    }),
    cache: "no-store",
  });

  if (!reponse.ok) {
    // Le corps de Resend porte la cause réelle (domaine non vérifié, clé
    // révoquée). Le perdre obligerait à deviner.
    const corps = await reponse.text().catch(() => "");
    throw new Error(`Resend a refusé l'envoi (${reponse.status}) : ${corps.slice(0, 300)}`);
  }
}

/**
 * Envoie un message. Lève si le transport refuse.
 *
 * ⚠️  Ne jamais appeler sans avoir vérifié `mailPret()` : une instance non
 *     configurée doit proposer le lien à copier, pas afficher une erreur
 *     technique au client.
 */
export async function envoyerEmail(message: MessageMail): Promise<void> {
  const config = lireConfig();
  if (!config) {
    throw new Error("Aucun transport d'e-mail configuré (MAIL_TRANSPORT).");
  }

  // La boîte de la famille, ou celle par défaut. `lireConfig` a déjà exigé
  // `MAIL_FROM` : l'expédition existe.
  const expedition = expeditionDeLaFamille(process.env, message.famille)!;

  // ── Où va la réponse ──────────────────────────────────────────────────────
  //
  // Les boîtes d'envoi ne sont lues par personne. `MAIL_REPLY_TO`, s'il est
  // réglé, mène la réponse d'un client là où quelqu'un la lira — sauf quand le
  // message part déjà de cette adresse : l'en-tête ne dirait rien de plus.
  const reponse = message.repondreA ?? adresseDeReponse(process.env);
  const reponseA = reponse && adresseNue(reponse) !== expedition.adresse ? reponse : null;

  if (config.transport === "resend") {
    await envoyerParResend(config, message, expedition, reponseA);
    return;
  }

  await transporteurSmtp(config, expedition, message.famille).sendMail({
    from: expedition.expediteur,
    ...(reponseA ? { replyTo: reponseA } : {}),
    to: message.destinataire,
    subject: message.objet,
    html: message.html,
    text: message.texte,
    headers: message.enTetes,
    // `cid` fait de cette pièce une image INTÉGRÉE : elle s'affiche dans le
    // corps et n'apparaît pas dans la liste des pièces jointes.
    attachments: message.avecLogo
      ? [
          {
            filename: "nodeos.png",
            content: Buffer.from(LOGO_NODEOS_BASE64, "base64"),
            contentType: "image/png",
            cid: LOGO_CID,
          },
        ]
      : undefined,
  });
}
