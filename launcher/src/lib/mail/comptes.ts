import "server-only";

import {
  createDocOnTarget,
  deleteDocOnTarget,
  getDocOnTarget,
  listDocsOnTarget,
  updateDocOnTarget,
  FrappeWriteError,
} from "@/lib/frappe-sync/frappe-writer";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";

/**
 * Le compte `Email Account` côté Frappe : ce que le launcher y écrit.
 *
 * ── Pourquoi Frappe et pas nous ─────────────────────────────────────────────
 *
 * Toute la chaîne d'e-mail du client vit déjà là : la relève IMAP toutes les
 * dix minutes, la file d'envoi, le rattachement d'un message reçu à la fiche
 * qu'il concerne, la création d'un prospect depuis un inconnu. Réimplémenter
 * un client IMAP dans le launcher produirait une seconde chaîne, désynchronisée
 * de celle que le CRM et l'ERP lisent — c'est-à-dire l'inverse de ce qu'on veut.
 *
 * Le launcher apporte les deux choses qui manquaient : un ÉCRAN pour déclarer
 * une boîte (le Desk est masqué à nos clients) et un modèle d'ACCÈS par
 * personne (Frappe n'en a aucun sur ce doctype).
 *
 * ── Le mot de passe ne fait que passer ──────────────────────────────────────
 *
 * ⚠️  Il n'est jamais écrit dans notre PostgreSQL, jamais journalisé, jamais
 *     renvoyé au navigateur. Il traverse cette fonction et s'arrête chez Frappe,
 *     qui le chiffre dans `__Auth` avec la clé du site.
 *
 * ── Enregistrer, c'est TESTER ───────────────────────────────────────────────
 *
 * `EmailAccount.validate()` ouvre réellement les connexions IMAP et SMTP avant
 * d'accepter le document. Un mot de passe faux, un port fermé, un hôte inconnu
 * remontent en erreur à l'enregistrement.
 *
 * C'est ce qui nous évite le pire des écrans : une pastille verte « connecté »
 * posée sur un booléen local. Ici, « connecté » veut dire que le serveur du
 * client a répondu. Le prix est un enregistrement lent (quelques secondes) et
 * des messages d'erreur venus de Frappe, qu'on traduit plus bas.
 */

/** Ce que l'écran envoie pour déclarer ou corriger une boîte. */
export interface CompteMail {
  adresse: string;
  libelle: string;
  imap: string;
  imapPort: number;
  smtp: string;
  smtpPort: number;
  smtpSsl: boolean;
  entrant: boolean;
  sortant: boolean;
  /** Cette boîte porte `enable_automatic_linking` — une seule par site. */
  adressageDirect: boolean;
  /** Pixel de suivi d'ouverture chez le destinataire. */
  suiviOuverture: boolean;
  /**
   * Identifiant de connexion, quand il diffère de l'adresse. Certains
   * hébergeurs mutualisés demandent `client12345.boite` et non l'adresse.
   */
  identifiant?: string | null;
  /** Absent = on ne touche pas au mot de passe déjà enregistré chez Frappe. */
  motDePasse?: string | null;
}

/** Ce que Frappe nous rend d'un compte, sans aucun secret. */
export interface EtatCompteFrappe {
  name: string;
  email_id: string;
  enable_incoming: 0 | 1;
  enable_outgoing: 0 | 1;
  default_outgoing: 0 | 1;
  awaiting_password: 0 | 1;
  no_failed: number;
}

const CHAMPS_ETAT = [
  "name",
  "email_id",
  "enable_incoming",
  "enable_outgoing",
  "default_outgoing",
  "awaiting_password",
  "no_failed",
];

/**
 * Le document envoyé à Frappe.
 *
 * ⚠️  `imap_folder` n'est pas décoratif : `validate()` REFUSE tout compte
 *     entrant en IMAP dont la table de dossiers est vide — « You need to set
 *     one IMAP folder ». Un compte créé sans elle échoue à l'enregistrement,
 *     avec un message que personne ne relie à la cause.
 *
 * ⚠️  `enable_automatic_linking` est le pont vers les autres logiciels, et il
 *     vaut 0 par défaut. C'est lui qui fait qu'une réponse à un devis se
 *     retrouve SUR le devis, et non dans une boîte de réception isolée. Sans
 *     lui, la messagerie serait un logiciel de plus au lieu d'un morceau du
 *     même système — exactement ce qu'on cherche à éviter.
 */
function documentFrappe(c: CompteMail, avecMotDePasse: boolean): Record<string, unknown> {
  const doc: Record<string, unknown> = {
    email_id: c.adresse,
    email_account_name: c.libelle,

    login_id_is_different: c.identifiant ? 1 : 0,
    login_id: c.identifiant || null,

    enable_incoming: c.entrant ? 1 : 0,
    use_imap: 1,
    email_server: c.imap,
    incoming_port: String(c.imapPort),
    use_ssl: 1,
    // « UNSEEN » ne relèverait que les messages non lus : une boîte déjà
    // consultée sur un téléphone n'entrerait jamais dans le CRM.
    email_sync_option: "ALL",
    // Combien de messages on remonte au premier passage. 100 suffit à donner
    // du contenu sans faire tourner la première relève pendant un quart d'heure.
    initial_sync_count: "100",
    imap_folder: c.entrant ? [{ folder_name: "INBOX" }] : [],

    enable_outgoing: c.sortant ? 1 : 0,
    smtp_server: c.smtp,
    smtp_port: String(c.smtpPort),
    use_tls: c.smtpSsl ? 0 : 1,
    use_ssl_for_outgoing: c.smtpSsl ? 1 : 0,

    // ── LE RATTACHEMENT AUTOMATIQUE, UNE SEULE BOÎTE PAR SITE ──────────────
    //
    // ⚠️  Ce drapeau était posé à 1 SUR CHAQUE COMPTE. Frappe ne l'autorise que
    //     sur un seul par site et refuse le second :
    //
    //       ValidationError: Automatic Linking can be activated only for one
    //                        Email Account.
    //
    //     Reproduit en direct. Le défaut est invisible tant qu'un client n'a
    //     qu'une boîte — c'est-à-dire pendant tout le développement — et casse
    //     la DEUXIÈME. Pire : le refus tombe à `on_update`, donc après que la
    //     connexion IMAP puis SMTP a été testée avec succès. L'utilisateur
    //     patiente, voit la connexion aboutir, puis reçoit une erreur qui ne
    //     parle ni de sa boîte ni de son mot de passe.
    //
    // Ce que le drapeau fait réellement : quand un message entrant cite dans
    // ses en-têtes le `message_id` d'un message que nous avons envoyé, Frappe
    // recopie sur lui le `reference_doctype`/`reference_name` du parent. C'est
    // ce qui ramène la réponse d'un client SUR le devis auquel il répond.
    enable_automatic_linking: c.adressageDirect ? 1 : 0,
    // Crée la fiche Contact d'un correspondant inconnu. Alimente le carnet
    // d'adresses partagé du CRM plutôt que la mémoire d'une seule personne.
    create_contact: 1,
    // ── LA CRÉATION AUTOMATIQUE DE PROSPECTS EST FORCÉE À ZÉRO ─────────────
    //
    // ⚠️  Ce n'est plus un réglage. Le drapeau faisait créer une fiche CRM dès
    //     qu'un inconnu écrivait ; mesuré sur la première boîte réellement
    //     raccordée : quarante-sept prospects en deux minutes — Deezer,
    //     Deliveroo, La Poste, des alertes de sécurité Google.
    //
    //     Le geste est désormais PROPOSÉ à la lecture du message, avec un
    //     bouton qui ouvre un formulaire prérempli que l'utilisateur valide.
    //     C'est la règle du produit — on propose, on n'exécute pas — et elle
    //     vaut d'autant plus ici que la donnée créée est visible par toute
    //     l'entreprise et se supprime une par une.
    //
    //     Écrit EXPLICITEMENT à 0 et non omis : le champ existe déjà sur les
    //     comptes créés avant ce changement, et ne pas l'écrire le laisserait
    //     à la valeur que le client y avait mise.
    create_lead_from_incoming_email: 0,

    // ⚠️  Frappe ajoute un lien de désinscription au bas de CHAQUE message
    //     quand ce drapeau est à 1 — sa valeur par défaut. Sur une réponse
    //     commerciale nominative, c'est incongru et cela fait passer un
    //     échange individuel pour du publipostage.
    send_unsubscribe_message: 0,

    // ── LE SUIVI D'OUVERTURE, ÉTEINT SAUF DEMANDE ──────────────────────────
    //
    // ⚠️  Le défaut de Frappe est 1 (vérifié :
    //     `frappe.new_doc("Email Account").track_email_status` → 1). NE PAS
    //     écrire ce champ revient donc à ACTIVER un traceur, pas à s'abstenir.
    //
    //     Aujourd'hui c'est sans effet, parce que l'URL du pixel est fausse sur
    //     nos sites. Mais le jour où l'on corrigera `get_url()` — un correctif
    //     qui ne parlera même pas de suivi — le traceur s'allumerait seul chez
    //     tous les clients. Deux changements sans rapport apparent dont la
    //     combinaison dépose un mouchard chez leurs correspondants.
    track_email_status: c.suiviOuverture ? 1 : 0,
  };

  // Absent = « ne change pas le mot de passe ». Envoyer une chaîne vide
  // l'effacerait, et la boîte tomberait en `awaiting_password` sans que
  // personne ait demandé quoi que ce soit.
  if (avecMotDePasse) doc.password = c.motDePasse;

  return doc;
}

/**
 * Traduit les refus de Frappe en cause réelle.
 *
 * Les messages d'origine sont anglais, souvent enrobés de HTML, et parfois
 * ramenés du serveur du client tels quels : « [AUTHENTICATIONFAILED]
 * Invalid credentials (Failure) » n'aide pas un dirigeant de PME.
 */
const TRADUCTIONS: { motif: RegExp; message: string }[] = [
  // Frappe le dit en anglais ou en français, selon la langue du site.
  {
    motif: /Automatic Linking can be activated only for one|liaison automatique ne peut être activée que pour un seul/i,
    message:
      "Une autre boîte ramène déjà les réponses sur les devis et les factures, et une seule peut le faire. Décochez « Ramener les réponses sur le devis ou la facture concernée » sur celle-ci, ou retirez-le d'abord de l'autre.",
  },
  {
    motif: /authenticationfailed|invalid credentials|authentication failed|login failed|535|534/i,
    message:
      "Identifiant ou mot de passe refusé par votre hébergeur. Sur Gmail, un mot de passe d'application est obligatoire — le mot de passe du compte est toujours refusé.",
  },
  {
    motif: /application-specific password|app password/i,
    message:
      "Google exige un mot de passe d'application. Créez-en un sur myaccount.google.com/apppasswords, après avoir activé la validation en deux étapes.",
  },
  {
    motif: /name or service not known|nodename nor servname|getaddrinfo|no address associated/i,
    message:
      "Le serveur indiqué est introuvable. Vérifiez son nom auprès de votre hébergeur (une faute de frappe suffit).",
  },
  {
    motif: /timed out|timeout|connection refused|network is unreachable/i,
    message:
      "Le serveur n'a pas répondu sur ce port. Vérifiez le port, et que votre hébergeur autorise l'accès IMAP/SMTP depuis l'extérieur.",
  },
  {
    motif: /certificate|ssl|tls/i,
    message:
      "La connexion chiffrée a échoué. Le port et le mode de chiffrement ne correspondent probablement pas (993 pour la réception, 465 ou 587 pour l'envoi).",
  },
  {
    motif: /imap folder/i,
    message: "Frappe a refusé le compte : aucun dossier IMAP déclaré. Signalez-le au support.",
  },
  {
    // ⚠️  Frappe NOMME le compte par son « nom affiché » : deux boîtes du même
    //     nom se refusent autant que deux fois la même adresse. Le message ne
    //     disait que l'adresse — faux quand c'est le nom qui est pris.
    motif: /already exists|duplicate|existe déjà/i,
    message:
      "Une boîte porte déjà ce nom affiché ou cette adresse dans votre espace. Donnez un autre nom à celle-ci, ou corrigez la boîte existante.",
  },
  // ── Ceux-là remontent de l'ENVOI, pas du raccordement ───────────────────
  //
  // Ils sont ici parce que c'est le seul traducteur du module. Chacun a été
  // reproduit en direct et renvoie sinon une trace Python complète au client.
  {
    motif: /pdfstreamerror|pypdf|stream has ended unexpectedly/i,
    message:
      "Une des pièces jointes est un PDF illisible ou abîmé. Ouvrez-la pour vérifier, puis réessayez.",
  },
  {
    motif: /unidentifiedimageerror|cannot identify image/i,
    message:
      "Un des fichiers porte une extension d'image mais n'en est pas une. Renommez-le avec sa vraie extension.",
  },
  {
    motif: /message.*too large|size limit|552|exceeds maximum/i,
    message:
      "Le message est trop lourd pour le serveur du destinataire. Réduisez les pièces jointes : la plupart des messageries refusent au-delà de 20 Mo.",
  },
  {
    motif: /attributeerror.*file_url|nonetype.*file_url/i,
    message:
      "Une pièce jointe n'est plus disponible. Retirez-la de la liste et ajoutez-la de nouveau.",
  },
  {
    motif: /automatic linking can be activated only for one/i,
    message:
      "Une seule boîte peut porter le rattachement automatique. Retirez-le de l'autre boîte avant de le poser ici.",
  },
];

/**
 * Traduction exportée : l'envoi remonte les mêmes erreurs par la même voie.
 *
 * Un module par erreur produirait deux tables qui divergent — et c'est la plus
 * pauvre des deux que verrait le client au pire moment.
 */
export function traduireErreurFrappe(brut: string): string {
  return traduire(brut);
}

function traduire(brut: string): string {
  const texte = brut.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

  // ⚠️  Nos PROPRES messages remontent par la même voie que ceux de Frappe.
  //     « Frappe n'a pas répondu en 45 s. » et « Frappe injoignable. » sont
  //     écrits en français par `frappe-writer` ; les passer dans les règles
  //     ci-dessous les ferait matcher au hasard — `/timeout/i` attrape le
  //     premier — et afficherait au client un conseil sur ses ports IMAP alors
  //     que c'est notre propre appel qui a expiré.
  if (/^Frappe (n'a pas répondu|injoignable)/i.test(texte)) {
    return "Votre serveur de messagerie n'a pas répondu à temps. Il est peut-être lent ou momentanément indisponible : réessayez dans quelques minutes.";
  }
  if (/^Identifiants d'API manquants/i.test(texte)) {
    return "La liaison entre NØDE OS et votre espace est incomplète. Signalez-le au support : ce n'est pas un problème de votre côté.";
  }

  for (const t of TRADUCTIONS) if (t.motif.test(texte)) return t.message;
  // Rien de reconnu : on rend le message d'origine tronqué plutôt qu'un
  // « une erreur est survenue » qui empêcherait tout diagnostic.
  return texte.slice(0, 240) || "Votre hébergeur a refusé la connexion, sans préciser pourquoi.";
}

/** Erreur portant un message déjà lisible par le client. */
export class CompteMailError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CompteMailError";
  }
}

function releverErreur(err: unknown): never {
  if (err instanceof FrappeWriteError) throw new CompteMailError(traduire(err.message));
  throw err;
}

/** Crée le compte chez Frappe et rend son nom. La connexion est testée. */
export async function creerCompteFrappe(tenantId: string, c: CompteMail): Promise<string> {
  const target = await resolveTenantTarget(tenantId);
  try {
    return await createDocOnTarget(target, "Email Account", {
      ...documentFrappe(c, true),
      doctype: "Email Account",
    });
  } catch (err) {
    releverErreur(err);
  }
}

/** Met à jour le compte. Le mot de passe n'est touché que s'il est fourni. */
export async function majCompteFrappe(
  tenantId: string,
  nomFrappe: string,
  c: CompteMail,
): Promise<void> {
  const target = await resolveTenantTarget(tenantId);
  try {
    await updateDocOnTarget(
      target,
      "Email Account",
      nomFrappe,
      documentFrappe(c, typeof c.motDePasse === "string" && c.motDePasse.length > 0),
    );
  } catch (err) {
    releverErreur(err);
  }
}

/** Supprime le compte chez Frappe. Un compte déjà absent n'est pas une erreur. */
export async function supprimerCompteFrappe(tenantId: string, nomFrappe: string): Promise<void> {
  const target = await resolveTenantTarget(tenantId);
  try {
    await deleteDocOnTarget(target, "Email Account", nomFrappe);
  } catch (err) {
    releverErreur(err);
  }
}

/**
 * État réel des comptes chez Frappe, indexé par nom de document.
 *
 * Sert à afficher la vérité plutôt que ce que notre base croit : une boîte dont
 * le mot de passe a expiré passe en `awaiting_password` du côté de Frappe, et
 * notre ligne, elle, continuerait d'afficher « active » indéfiniment.
 */
export async function etatComptesFrappe(
  tenantId: string,
): Promise<Map<string, EtatCompteFrappe>> {
  const target = await resolveTenantTarget(tenantId);
  const lignes = await listDocsOnTarget<EtatCompteFrappe>(target, "Email Account", {
    fields: CHAMPS_ETAT,
    limit: 100,
  });
  return new Map(lignes.map((l) => [l.name, l]));
}

/**
 * Confie À CE compte le rattachement des réponses (`enable_automatic_linking`),
 * et le retire des autres.
 *
 * ── Le défaut qu'elle ferme (14/10/2026) ────────────────────────────────────
 *
 * Frappe n'en tolère qu'UN par site, et refuse d'enregistrer le second :
 * « La liaison automatique ne peut être activée que pour un seul compte de
 * messagerie. » L'écran promettait de le DÉPLACER — « la cocher ici la retire
 * de celle qui la portait » — mais seule notre base le faisait. Chez Frappe,
 * l'ancien compte le gardait : un Dirigeant qui cochait la case en raccordant
 * sa deuxième boîte se la voyait refuser, après le test de connexion réussi
 * (relevé en production, sur l'espace du propriétaire).
 *
 * Même dessin que `definirBoiteParDefaut` : retirer des autres AVANT de poser.
 *
 * ⚠️  Chaque écriture fait retester sa connexion par Frappe : celle d'un autre
 *     compte peut échouer (mot de passe expiré). Si la pose échoue, ceux à qui
 *     on l'a retiré le retrouvent — au mieux : sans cela, plus aucune boîte ne
 *     ramènerait les réponses.
 */
export async function confierLeRattachement(tenantId: string, nomFrappe: string): Promise<void> {
  const target = await resolveTenantTarget(tenantId);
  const retires: string[] = [];
  try {
    const porteurs = await listDocsOnTarget<{ name: string }>(target, "Email Account", {
      fields: ["name"],
      filters: [["enable_automatic_linking", "=", 1]],
      limit: 50,
    });
    for (const p of porteurs) {
      if (p.name === nomFrappe) continue;
      await updateDocOnTarget(target, "Email Account", p.name, { enable_automatic_linking: 0 });
      retires.push(p.name);
    }
    await updateDocOnTarget(target, "Email Account", nomFrappe, { enable_automatic_linking: 1 });
  } catch (err) {
    for (const nom of retires) {
      await updateDocOnTarget(target, "Email Account", nom, { enable_automatic_linking: 1 }).catch(() => undefined);
    }
    releverErreur(err);
  }
}

/**
 * Désigne LA boîte d'envoi par défaut du site.
 *
 * ⚠️  Frappe n'en tolère qu'une : `there_must_be_only_one_default` lève une
 *     erreur si deux comptes portent `default_outgoing`. Il faut donc retirer
 *     le drapeau des autres AVANT de le poser, et pas seulement le poser.
 *
 * Elle sert de repli pour tout ce qui part sans expéditeur explicite — les
 * notifications de Frappe, un document envoyé par quelqu'un qui n'a aucune
 * boîte à lui. Sans elle, ces envois restent bloqués dans la file.
 */
export async function definirBoiteParDefaut(tenantId: string, nomFrappe: string): Promise<void> {
  const target = await resolveTenantTarget(tenantId);
  try {
    const existants = await listDocsOnTarget<{ name: string }>(target, "Email Account", {
      fields: ["name"],
      filters: [["default_outgoing", "=", 1]],
      limit: 50,
    });
    for (const e of existants) {
      if (e.name !== nomFrappe) {
        await updateDocOnTarget(target, "Email Account", e.name, { default_outgoing: 0 });
      }
    }
    await updateDocOnTarget(target, "Email Account", nomFrappe, { default_outgoing: 1 });
  } catch (err) {
    releverErreur(err);
  }
}

/**
 * L'ordonnanceur du site tourne-t-il ?
 *
 * ── La panne silencieuse que cette sonde existe pour attraper ───────────────
 *
 * `System Settings.enable_scheduler` valait 0 sur les QUATRE sites de la
 * machine de recette, sites clients compris — mesuré le 02/09/2026. Deux tâches
 * planifiées ne tournaient donc jamais :
 *
 *   • `email_account.pull`, la relève IMAP toutes les dix minutes ;
 *   • `email.queue.flush`, qui vide la file d'envoi.
 *
 * Rien n'entrait, rien ne sortait, et RIEN NE LE DISAIT. Une facture « envoyée »
 * créait bien sa ligne d'`Email Queue`, qui restait « Not Sent » indéfiniment.
 *
 * ⚠️  Le piège du diagnostic : le PROCESSUS `bench schedule` tourne, et
 *     `bench doctor` répond « Workers online ». Tout paraît sain. C'est le
 *     réglage du site qui est éteint, et lui seul décide.
 *
 * On le surveille donc depuis l'écran où le client configure ses boîtes : c'est
 * le seul endroit où quelqu'un a une raison de regarder. `null` = on n'a pas pu
 * savoir, ce qui n'est pas la même chose que « arrêté ».
 */
export interface SanteEnvoi {
  /** `null` = indéterminé, à ne pas confondre avec « arrêté ». */
  ordonnanceur: boolean | null;
}

/**
 * ── Et pourquoi la SOURDINE n'est pas sondée ici ────────────────────────────
 *
 * `mute_emails` est la seconde panne muette du site : `EmailQueue.send()` sort
 * alors sans rien faire et sans exception, la ligne reste « Not Sent », et le
 * message n'apparaît dans aucune boîte parce que `email_account` reste NULL.
 *
 * ⚠️  Il n'existe AUCUN moyen de le lire : le réglage vit dans
 *     `site_config.json`, et aucune méthode whitelistée ne l'expose.
 *
 *     La tentation est de le déduire du compte factice « Notifications » que
 *     `find_default_outgoing` renvoie dans cet état. C'est faux, et je l'ai cru
 *     un instant : `create_dummy` (email_account.py:379-380) construit un
 *     document EN MÉMOIRE avec `from_record`, jamais enregistré. Une requête
 *     sur `Email Account` ne le trouve donc jamais — la sonde aurait répondu
 *     « tout va bien » en toutes circonstances, ce qui est pire que pas de
 *     sonde du tout.
 *
 * La sourdine se constate donc par son EFFET, après un envoi réel : c'est le
 * rôle de `etatDeLEnvoi` dans `lib/mail/envoi.ts`, qui relit la ligne de file
 * du message qui vient de partir.
 */
export async function santeEnvoi(tenantId: string): Promise<SanteEnvoi> {
  try {
    const target = await resolveTenantTarget(tenantId);
    const d = await getDocOnTarget<{ enable_scheduler?: 0 | 1 }>(
      target,
      "System Settings",
      "System Settings",
      ["enable_scheduler"],
    );
    return {
      ordonnanceur:
        !d || d.enable_scheduler === undefined ? null : Number(d.enable_scheduler) === 1,
    };
  } catch {
    return { ordonnanceur: null };
  }
}
