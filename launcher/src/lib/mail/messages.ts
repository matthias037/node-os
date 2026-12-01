import "server-only";

import { cache } from "react";
import { callMethodOnTarget, listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";
import { boitesExpeditrices, boitesRelevees } from "@/lib/mail/depot";
import type { AccesMail } from "@/lib/mail/visibilite";
import { ETIQUETTES, type CategorieMail } from "@/lib/mail/tri-regles";
import { MOTIF_TOUT_DOSSIER, estEtiquetteDeDossier } from "@/lib/mail/dossiers-regles";
import { concerne, rechercheParAdresses } from "@/lib/mail/echanges";

/**
 * Les messages, lus chez Frappe et filtrés par les boîtes de l'appelant.
 *
 * ── Pourquoi le filtre est posé sur `email_account` ─────────────────────────
 *
 * ⚠️  Un commentaire précédent affirmait ici que `Communication` était ouvert en
 *     lecture à tous. C'EST L'INVERSE, et s'y fier mène à l'erreur opposée.
 *     Vérifié : les rôles déclarés sont System Manager, Inbox User, et « All »
 *     avec `if_owner` seulement ; aucun `Custom DocPerm` sur nos sites. Frappe
 *     pose en outre `get_permission_query_conditions_for_communication`, qui
 *     restreint la liste aux comptes e-mail de l'utilisateur pour quiconque
 *     n'est ni System Manager ni Super Email User.
 *
 *     Interroger ce doctype avec le `sid` du salarié, comme le fait
 *     `lib/erp/api.ts` partout ailleurs, ne fuiterait donc rien : cela ne
 *     rendrait RIEN DU TOUT. Et le défaut serait invisible en recette, où tous
 *     les comptes portent System Manager : le Dirigeant verrait tout, ses
 *     salariés une page vide, et la différence passerait pour un bug
 *     d'affichage intermittent.
 *
 * La lecture passe donc par le compte de service, et le droit est décidé ICI, à
 * partir de `mail_boites` — le seul endroit qui sache qui relève quelle boîte,
 * ce que Frappe ne modélise pas.
 *
 * ⚠️  Le filtre ne doit JAMAIS venir de la requête. Si la liste des comptes
 *     autorisés est vide, on renvoie une liste vide — on n'omet pas le filtre,
 *     ce qui rendrait tout. C'est la faute classique du « filtre optionnel »,
 *     et elle est ici explicitée pour qu'aucune optimisation ne la réintroduise.
 */

/**
 * ── POURQUOI IL N'Y A PAS D'ÉTAT « LU » ─────────────────────────────────────
 *
 * ⚠️  Il y en avait un, et c'était une DONNÉE FAUSSE affichée à l'écran :
 *     `MessageResume.lu` lisait `Communication.seen === 1`, et ce champ ne vaut
 *     JAMAIS 1 pour un message relevé.
 *
 *     La cause est un défaut de Frappe, vérifié dans son source et sur nos
 *     données : la relève IMAP écrit dans ce champ de type `Check` les CHAÎNES
 *     « SEEN » ou « UNSEEN », et `cint("SEEN")` comme `cint("UNSEEN")` valent 0.
 *     Mesuré sur les 95 messages du premier client : `SUM(seen) = 0`. Tous les
 *     messages s'affichaient donc en gras, éternellement non lus.
 *
 *     Le second mécanisme, `_seen`, ne sauve rien : `reset_seen()` s'exécute au
 *     début de CHAQUE sauvegarde et remplace la liste par le seul auteur de
 *     l'écriture — un `on_update` d'ERPNext efface l'état de lecture de toute
 *     l'équipe. Et la relève y inscrit déjà tout le monde à l'arrivée, y compris
 *     pour un message non lu, parce que la chaîne « UNSEEN » est vraie en Python.
 *
 * Un état de lecture honnête demande donc d'écrire nous-mêmes, et de décider ce
 * que « lu » veut dire quand trois personnes relèvent la même boîte. Tant que ce
 * n'est pas fait, il n'y a pas d'état de lecture — plutôt qu'un gras qui ne
 * signifie rien et un compteur qui afficherait « 95 » sur une boîte dépouillée.
 */
export interface MessageResume {
  id: string;
  objet: string;
  expediteur: string;
  expediteurNom: string | null;
  destinataires: string | null;
  date: string;
  recu: boolean;
  piecesJointes: boolean;
  boite: string;
  /** Fiche ou document auquel Frappe a rattaché ce message. */
  lienDoctype: string | null;
  lienNom: string | null;
  /**
   * Le destinataire a-t-il SIGNALÉ une ouverture ?
   *
   * ⚠️  Surtout PAS `lu` : ce champ-là existe déjà et vaut `Communication.seen`,
   *     c'est-à-dire « lu par NOUS ». Les confondre produirait un écran qui
   *     annonce « votre client a lu » parce qu'un collègue a ouvert le message
   *     dans notre propre boîte.
   */
  ouvertureSignalee: boolean;
  ouvertureSignaleeLe: string | null;
  /**
   * L'entrée du message chez Frappe (`creation`), heure murale du site. C'est
   * elle, et non la date d'envoi, qui dit s'il est NOUVEAU pour la personne
   * (`lib/mail/lecture-calcul.ts`) : un message retardé en route est nouveau
   * le jour où il arrive.
   */
  entreLe: string | null;
}

export interface MessageComplet extends MessageResume {
  contenuHtml: string;
  /** Texte brut, quand le message n'avait pas de partie HTML. */
  texteBrut: string | null;
  copie: string | null;
  /** Message auquel celui-ci répond, pour remonter le fil. */
  repondA: string | null;
}

const CHAMPS_LISTE = [
  "name",
  "subject",
  "sender",
  "sender_full_name",
  "recipients",
  "communication_date",
  "sent_or_received",
  "has_attachment",
  "email_account",
  "reference_doctype",
  "reference_name",
  "read_by_recipient",
  "read_by_recipient_on",
  "creation",
];

interface LigneCommunication {
  name: string;
  subject: string | null;
  sender: string | null;
  sender_full_name: string | null;
  recipients: string | null;
  cc?: string | null;
  content?: string | null;
  communication_date: string;
  sent_or_received: "Sent" | "Received";
  has_attachment: 0 | 1;
  email_account: string | null;
  reference_doctype: string | null;
  reference_name: string | null;
  read_by_recipient: 0 | 1;
  read_by_recipient_on: string | null;
  text_content?: string | null;
  in_reply_to?: string | null;
  creation?: string | null;
}

function versResume(l: LigneCommunication): MessageResume {
  return {
    id: l.name,
    objet: l.subject?.trim() || "(sans objet)",
    expediteur: l.sender ?? "",
    expediteurNom: l.sender_full_name ?? null,
    destinataires: l.recipients ?? null,
    date: l.communication_date,
    recu: l.sent_or_received === "Received",
    piecesJointes: l.has_attachment === 1,
    boite: l.email_account ?? "",
    lienDoctype: l.reference_doctype ?? null,
    lienNom: l.reference_name ?? null,
    ouvertureSignalee: l.read_by_recipient === 1,
    ouvertureSignaleeLe: l.read_by_recipient_on ?? null,
    entreLe: l.creation ?? null,
  };
}

/**
 * Les comptes Frappe dont l'appelant peut voir les messages.
 *
 * ⚠️  L'UNION de ce qu'il relève ET de ce depuis quoi il expédie, et non la
 *     seule relève. `boitesRelevees` filtre sur `entrant` ; une boîte d'envoi
 *     seule — une adresse `ne-pas-repondre@`, ou une boîte dont on a décoché la
 *     réception — n'y figure pas. Ses messages ENVOYÉS n'apparaîtraient alors
 *     dans aucune liste, pas même celle de leur auteur, qui croirait que rien
 *     n'est parti.
 */
export async function comptesAutorises(
  tenantId: string,
  acces: AccesMail,
): Promise<string[]> {
  // ⚠️  On passe des PRIMITIVES au cache, jamais l'objet `acces`. `cache()`
  //     compare ses arguments par identité : `{ userId, isManager }` est
  //     reconstruit à chaque appelant, donc l'objet serait toujours neuf et le
  //     cache ne servirait JAMAIS — sans qu'aucun test ne le montre, puisque le
  //     résultat resterait juste. Trois chaînes se comparent par valeur.
  return comptesAutorisesMemo(tenantId, acces.userId, acces.isManager);
}

/**
 * La même chose, mémorisée LE TEMPS D'UNE REQUÊTE HTTP.
 *
 * ── Ce que cela économise, mesuré sur `/mail` ──────────────────────────────
 *
 * Un affichage de la messagerie appelle `comptesAutorises` trois fois — la
 * liste, le décompte de pagination, et le message ouvert. Chacune faisait DEUX
 * requêtes PostgreSQL (les boîtes relevées, les boîtes expéditrices), chacune
 * dans son propre `withTenant` : six allers-retours, dont quatre rendaient
 * exactement le même résultat, sur le chemin de rendu, pendant que
 * l'utilisateur attend.
 *
 * ⚠️  La portée de `cache()` est la REQUÊTE, jamais le processus. C'est ce qui
 *     rend la mémorisation sûre ici : les droits d'accès aux boîtes changent
 *     quand le Dirigeant modifie un membre, et un cache qui survivrait à la
 *     requête laisserait quelqu'un lire une boîte dont on vient de le retirer.
 *     Ne jamais remplacer ceci par une Map de module.
 */
const comptesAutorisesMemo = cache(
  async (tenantId: string, userId: string, isManager: boolean): Promise<string[]> => {
    const acces: AccesMail = { userId, isManager };
    const [relevees, expeditrices] = await Promise.all([
      boitesRelevees(tenantId, acces),
      boitesExpeditrices(tenantId, acces),
    ]);
    const noms = new Set<string>();
    for (const b of [...relevees, ...expeditrices]) {
      if (b.compteFrappe) noms.add(b.compteFrappe);
    }
    return [...noms];
  },
);

/**
 * Les derniers messages des boîtes de l'appelant.
 *
 * @param boiteFrappe Restreint à une boîte, si elle fait partie des siennes.
 */
export async function derniersMessages(
  tenantId: string,
  acces: AccesMail,
  options: {
    limite?: number;
    decalage?: number;
    boiteFrappe?: string | null;
    /** Recherche libre : objet, expéditeur ou destinataires. */
    recherche?: string | null;
    vue?: VueMail;
    /** Onglet de la boîte de réception. `null` = tous les messages reçus. */
    categorie?: CategorieMail | null;
    /** Messages suivis, pour la vue du même nom. Lus dans PostgreSQL. */
    idsSuivis?: string[] | null;
    /** L'étiquette du dossier, pour la vue « dossier ». Voir `Portee`. */
    etiquetteDossier?: string | null;
    /** Du jour… au jour (AAAA-MM-JJ), bornes incluses. Voir `Portee`. */
    depuis?: string | null;
    jusqua?: string | null;
  } = {},
): Promise<MessageResume[]> {
  const autorises = await comptesAutorises(tenantId, acces);
  if (autorises.length === 0) return [];

  // ⚠️  Une boîte demandée qui n'est pas dans la liste ne réduit pas le filtre :
  //     elle rend une liste VIDE. Retomber sur « toutes mes boîtes » ferait
  //     d'un paramètre invalide un élargissement silencieux.
  const comptes = options.boiteFrappe
    ? autorises.filter((n) => n === options.boiteFrappe)
    : autorises;
  if (comptes.length === 0) return [];

  const target = await resolveTenantTarget(tenantId);
  const lignes = await listDocsOnTarget<LigneCommunication>(target, "Communication", {
    fields: CHAMPS_LISTE,
    filters: filtresListe({
      comptes,
      vue: options.vue ?? "reception",
      categorie: options.categorie,
      recherche: options.recherche,
      idsSuivis: options.idsSuivis,
      etiquetteDossier: options.etiquetteDossier,
      depuis: options.depuis,
      jusqua: options.jusqua,
    }),
    orFilters: rechercheListe({
      comptes,
      vue: options.vue ?? "reception",
      recherche: options.recherche,
    }),
    // ⚠️  LE TRI EST DEMANDÉ À FRAPPE, et il ne l'était pas.
    //
    //     Un commentaire affirmait ici que Frappe triait par `modified` et
    //     qu'il fallait retrier en mémoire. C'est faux dans les deux moitiés :
    //     `frappe.client.get_list` — seul chemin de l'API REST — passe
    //     `order_by=None`, et AUCUN tri n'est appliqué. Une limite de 60 sans
    //     tri ne rend donc pas les 60 messages les plus récents, mais 60 lignes
    //     arbitraires. Retrier ces 60-là en mémoire donnait un résultat
    //     parfaitement ordonné et parfaitement faux — le message reçu ce matin
    //     pouvait tout simplement ne pas être dans le lot.
    orderBy: "communication_date desc",
    limit: options.limite ?? 60,
    offset: options.decalage,
  });

  return lignes.map(versResume);
}

/** Les vues du rail. Aucune ne ment sur ce qu'elle contient. */
export type VueMail =
  | "reception"
  | "suivis"
  | "envoyes"
  | "corbeille"
  | "indesirables"
  /** Un dossier créé par l'entreprise (18/10/2026) — lequel : `?dossier=`. */
  | "dossier";

export const VUES: VueMail[] = [
  "reception",
  "suivis",
  "envoyes",
  "corbeille",
  "indesirables",
  "dossier",
];

export function estVue(v: unknown): v is VueMail {
  return typeof v === "string" && (VUES as string[]).includes(v);
}

/**
 * Filtres communs à la liste ET au décompte.
 *
 * ⚠️  LES DEUX DOIVENT PARTAGER CETTE FONCTION. Un filtre ajouté d'un seul côté
 *     produit l'incohérence la plus visible qui soit : « 94 messages » écrit
 *     au-dessus de douze lignes.
 *
 * ── Pourquoi le motif n'est PAS échappé ─────────────────────────────────────
 *
 * ⚠️  Il l'était, et c'est ce qui cassait la recherche. Frappe double lui-même
 *     les antislashs d'une valeur `LIKE` (`DatabaseQuery.prepare_filter_condition`,
 *     vérifié sur l'instance le 23/09/2026) : notre `\_` devenait « un antislash
 *     littéral, puis le joker `_` ». Chercher « 100% », ou une adresse en
 *     `jean_dupont@`, ne rendait RIEN — et rien ne le signalait.
 *
 *     Sans échappement, un `%` ou un `_` tapé par la personne agit en joker :
 *     un résultat un peu plus large, jamais une injection — Frappe paramètre la
 *     requête. Entre « trop large » et « vide », on choisit « trop large ».
 */
function motifRecherche(recherche?: string | null): string | null {
  const q = (recherche ?? "").trim().slice(0, 120);
  if (!q) return null;
  return `%${q}%`;
}

export interface Portee {
  comptes: string[];
  vue: VueMail;
  /**
   * L'onglet de la boîte de réception — ignoré dans toute autre vue.
   *
   * ⚠️  Ce n'est PAS un cloisonnement : c'est un rangement. Il réduit ce qu'on
   *     montre parmi ce que la personne a DÉJÀ le droit de voir, et n'ouvre
   *     jamais rien — le filtre par comptes autorisés reste posé au-dessus.
   */
  categorie?: CategorieMail | null;
  recherche?: string | null;
  /**
   * Les messages suivis par l'appelant — seulement pour la vue « suivis ».
   *
   * ⚠️  Ils viennent de PostgreSQL, pas de Frappe : le suivi est un marque-page
   *     personnel, que Frappe ne connaît pas. Voir `lib/mail/marquage.ts`.
   */
  idsSuivis?: string[] | null;
  /**
   * L'étiquette du dossier ouvert — seulement pour la vue « dossier ».
   *
   * ⚠️  Absente ou mal formée, la vue est VIDE (`name in []`), jamais toute la
   *     boîte : un dossier introuvable ne doit pas ouvrir sur tout le courrier.
   */
  etiquetteDossier?: string | null;
  /**
   * La période : du jour… au jour, au format AAAA-MM-JJ, bornes INCLUSES.
   *
   * Demandée par l'assistant (« résume mes messages d'aujourd'hui ») : faute de
   * pouvoir filtrer par jour, il cherchait la date dans l'OBJET des messages,
   * ne trouvait rien, et concluait qu'aucun message n'était arrivé. L'écran,
   * lui, ne s'en sert pas — il trie par date et pagine.
   *
   * Une valeur qui n'a pas la forme d'une date est IGNORÉE, jamais transmise :
   * ce filtre réduit ce qu'on montre, il ne doit pas pouvoir faire échouer la
   * lecture.
   */
  depuis?: string | null;
  jusqua?: string | null;
}

const JOUR = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Les filtres combinés en ET : ce qui CLOISONNE.
 *
 * ⚠️  Le filtre par comptes autorisés vit ICI et nulle part ailleurs. Le
 *     déplacer dans les `or_filters` en ferait une alternative parmi d'autres —
 *     Frappe assemble `AND(filters) AND OR(or_filters)` — et une recherche
 *     rendrait les messages de toute l'entreprise. C'est le seul endroit du
 *     module où une simplification apparente ouvrirait tout.
 */
export function filtresListe(p: Portee): unknown[] {
  const base: unknown[] = [
    ["communication_type", "=", "Communication"],
    ["communication_medium", "=", "Email"],
    ["email_account", "in", p.comptes],
  ];

  // ── Les quatre vues ────────────────────────────────────────────────────
  //
  // ⚠️  « Corbeille » et « Indésirables » ne sont PAS les dossiers du serveur
  //     du client : `documentFrappe` ne relève qu'INBOX, et aucun dossier
  //     distant n'arrive jamais. Ce sont les messages que NØDE OS y a mis. Les
  //     libellés du rail le disent, parce qu'un utilisateur qui vide sa
  //     corbeille ici et la retrouve pleine dans Gmail conclurait que le
  //     logiciel ne fait pas ce qu'il annonce.
  if (p.vue === "suivis") {
    // ⚠️  Le filtre par comptes autorisés reste posé au-dessus : un message
    //     suivi dans une boîte à laquelle on a perdu l'accès NE DOIT PAS
    //     réapparaître par cette porte. Le suivi est un marque-page, jamais un
    //     droit de lecture.
    //
    //     Une liste vide donne `["name", "in", []]`, que Frappe traduit par
    //     « aucun » — c'est le comportement voulu, et il faut s'en assurer :
    //     omettre le filtre quand la liste est vide rendrait TOUTE la boîte.
    base.push(["name", "in", p.idsSuivis ?? []]);
  } else if (p.vue === "dossier") {
    if (estEtiquetteDeDossier(p.etiquetteDossier)) {
      base.push(["_user_tags", "like", `%${p.etiquetteDossier}%`]);
      base.push(["email_status", "not in", ["Trash", "Spam"]]);
    } else {
      base.push(["name", "in", []]);
    }
  } else if (p.vue === "envoyes") {
    base.push(["sent_or_received", "=", "Sent"]);
  } else if (p.vue === "corbeille") {
    base.push(["email_status", "=", "Trash"]);
  } else if (p.vue === "indesirables") {
    base.push(["email_status", "=", "Spam"]);
  } else {
    base.push(["sent_or_received", "=", "Received"]);
    // `not in` plutôt que `= Open` : le champ est vide sur les messages
    // relevés avant que nous ne posions quoi que ce soit, et `= Open` les
    // ferait tous disparaître de la boîte de réception.
    base.push(["email_status", "not in", ["Trash", "Spam"]]);
    // ── Rangé dans un dossier, il quitte la réception (18/10/2026) ────────
    //
    // Comme pour les onglets, Frappe enveloppe ce `not like` d'un
    // `ifnull(…, '')` : un message jamais étiqueté reste en réception.
    base.push(["_user_tags", "not like", MOTIF_TOUT_DOSSIER]);

    // ── Les onglets de la réception ──────────────────────────────────────
    //
    // ⚠️  « Principale » est la NÉGATION des trois autres, et non l'étiquette
    //     `principal`. Un message que la passe de tri n'a pas encore vu n'a
    //     aucune étiquette : avec un `LIKE`, il ne paraîtrait dans AUCUN
    //     onglet tant qu'il n'est pas classé — du courrier invisible. Avec un
    //     `NOT LIKE`, il est en Principale d'office. Frappe enveloppe ces
    //     `not like` d'un `ifnull(…, '')` : la colonne est vide sur tout
    //     message jamais étiqueté, et `NULL NOT LIKE` ne rend rien en SQL.
    if (p.categorie === "principal") {
      for (const c of ["notifications", "promotions", "reseaux"] as const) {
        base.push(["_user_tags", "not like", `%${ETIQUETTES[c]}%`]);
      }
    } else if (p.categorie) {
      base.push(["_user_tags", "like", `%${ETIQUETTES[p.categorie]}%`]);
    }
  }

  // ── La période ─────────────────────────────────────────────────────────
  //
  // `communication_date` est une date ET une heure, dans le fuseau du site : la
  // journée va donc de 00:00:00 à 23:59:59.
  if (p.depuis && JOUR.test(p.depuis)) base.push(["communication_date", ">=", `${p.depuis} 00:00:00`]);
  if (p.jusqua && JOUR.test(p.jusqua)) base.push(["communication_date", "<=", `${p.jusqua} 23:59:59`]);

  return base;
}

/**
 * Les filtres combinés en OU : ce qui CHERCHE.
 *
 * ⚠️  Un commentaire de ce fichier affirmait qu'une recherche « objet OU
 *     expéditeur » n'était pas exprimable, `/api/resource` n'exposant pas
 *     `or_filters`. C'ÉTAIT FAUX, et vérifié à l'exécution : `api/v1.py`
 *     transmet tout le `form_dict` à `frappe.client.get_list`, dont la
 *     signature accepte `or_filters`. La recherche portait donc sur l'objet
 *     seul pour une limitation qui n'existe pas.
 */
function rechercheListe(p: Portee): unknown[] | undefined {
  const motif = motifRecherche(p.recherche);
  if (!motif) return undefined;
  return [
    ["subject", "like", motif],
    ["sender", "like", motif],
    ["recipients", "like", motif],
  ];
}

/**
 * Combien de messages au total, pour la pagination.
 *
 * Requête séparée : `/api/resource` ne rend pas de total avec la page. Sans ce
 * décompte, l'écran ne peut ni dire « 94 messages » ni savoir s'il existe une
 * page suivante — il afficherait un bouton « suivant » sur la dernière page.
 */
export async function compterMessages(
  tenantId: string,
  acces: AccesMail,
  options: {
    boiteFrappe?: string | null;
    recherche?: string | null;
    vue?: VueMail;
    categorie?: CategorieMail | null;
    idsSuivis?: string[] | null;
    etiquetteDossier?: string | null;
  } = {},
): Promise<number> {
  const autorises = await comptesAutorises(tenantId, acces);
  if (autorises.length === 0) return 0;
  const comptes = options.boiteFrappe
    ? autorises.filter((n) => n === options.boiteFrappe)
    : autorises;
  if (comptes.length === 0) return 0;

  try {
    const target = await resolveTenantTarget(tenantId);
    const total = await callMethodOnTarget<number>(target, "frappe.client.get_count", {
      doctype: "Communication",
      filters: filtresListe({
        comptes,
        vue: options.vue ?? "reception",
        categorie: options.categorie,
        recherche: options.recherche,
        idsSuivis: options.idsSuivis,
        etiquetteDossier: options.etiquetteDossier,
      }),
      // ⚠️  LES MÊMES `or_filters` QUE LA LISTE. Les omettre ici ferait compter
      //     toute la boîte pendant que la liste n'en montre que les résultats :
      //     « 94 messages » au-dessus de douze lignes.
      or_filters: rechercheListe({
        comptes,
        vue: options.vue ?? "reception",
        recherche: options.recherche,
      }),
    });
    return Number(total) || 0;
  } catch {
    // Un décompte indisponible ne doit pas vider la liste : l'écran s'en passe
    // et masque simplement la pagination.
    return 0;
  }
}

/** Un message, si l'appelant relève la boîte qui l'a reçu. */
export async function lireMessage(
  tenantId: string,
  acces: AccesMail,
  id: string,
): Promise<MessageComplet | null> {
  const autorises = await comptesAutorises(tenantId, acces);
  if (autorises.length === 0) return null;

  const target = await resolveTenantTarget(tenantId);
  // Le contrôle est dans le FILTRE, pas dans un test après lecture : un
  // `GET /api/resource/Communication/<id>` puis une comparaison en TypeScript
  // aurait déjà chargé le contenu avant de décider, et un `return` oublié
  // suffirait à le rendre.
  const lignes = await listDocsOnTarget<LigneCommunication>(target, "Communication", {
    // `text_content` en repli : `get_content()` ne remplit `content` que pour
    // la partie text/html d'un message. Un e-mail en texte brut — encore
    // fréquent en B2B, et systématique pour les notifications automatiques —
    // s'affichait « pas de contenu textuel » et n'offrait rien à citer.
    fields: [...CHAMPS_LISTE, "content", "text_content", "cc", "in_reply_to"],
    filters: [
      ["name", "=", id],
      ["email_account", "in", autorises],
    ],
    limit: 1,
  });

  const l = lignes[0];
  if (!l) return null;
  return {
    ...versResume(l),
    contenuHtml: l.content ?? "",
    texteBrut: l.text_content ?? null,
    copie: l.cc ?? null,
    repondA: l.in_reply_to ?? null,
  };
}

// Déplacé, sans changement, pour que le panneau de lecture se dessine aussi hors du serveur.
export { lienDuMessage } from "@/lib/mail/lien-du-message";

/**
 * Les échanges rattachés à un document ERP ou CRM.
 *
 * ── Deux mécanismes de rattachement, disjoints ──────────────────────────────
 *
 * Frappe en a deux, et n'en lire qu'un donne une fiche qui paraît vide alors
 * que le rattachement a bien eu lieu :
 *
 *   • `reference_doctype` / `reference_name` porte LE FIL DU DOCUMENT : le devis
 *     qu'on a envoyé, et — quand la boîte porte l'adressage direct — la réponse
 *     du client, que Frappe raccroche par l'en-tête `In-Reply-To` ;
 *   • la table enfant `Communication Link` (`timeline_links`) porte LA
 *     CORRESPONDANCE AVEC LE TIERS, rattachée via le Contact.
 *
 * ⚠️  Cette lecture n'est PAS filtrée par les boîtes de l'appelant, et c'est
 *     délibéré : le droit vient ici du DOCUMENT. Quelqu'un qui peut ouvrir un
 *     devis peut voir la correspondance de ce devis, même si elle est passée par
 *     une boîte qu'il ne relève pas — sinon un commercial ne verrait jamais la
 *     réponse arrivée sur `contact@`. C'est à l'appelant d'avoir établi le droit
 *     de lire le document AVANT d'appeler, et la route le fait.
 */
export async function messagesDuDocument(
  tenantId: string,
  doctype: string,
  nom: string,
  limite = 30,
): Promise<MessageResume[]> {
  const target = await resolveTenantTarget(tenantId);

  const commun = {
    fields: CHAMPS_LISTE,
    orderBy: "communication_date desc",
    limit: limite,
  };

  const [parReference, parLien] = await Promise.all([
    listDocsOnTarget<LigneCommunication>(target, "Communication", {
      ...commun,
      filters: [
        ["communication_medium", "=", "Email"],
        ["reference_doctype", "=", doctype],
        ["reference_name", "=", nom],
      ],
    }),
    listDocsOnTarget<LigneCommunication>(target, "Communication", {
      ...commun,
      // Filtre sur table enfant : Frappe l'accepte tel quel sur /api/resource.
      filters: [
        ["communication_medium", "=", "Email"],
        ["Communication Link", "link_doctype", "=", doctype],
        ["Communication Link", "link_name", "=", nom],
      ],
    }).catch(() => [] as LigneCommunication[]),
  ]);

  // Dédoublonnage par nom : un message peut légitimement porter les deux
  // rattachements, et l'afficher deux fois ferait douter de la fiche entière.
  const vus = new Map<string, LigneCommunication>();
  for (const l of [...parReference, ...parLien]) vus.set(l.name, l);

  return [...vus.values()]
    .map(versResume)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, limite);
}

/**
 * Les messages reçus d'une de ces adresses ou envoyés à l'une d'elles — dans
 * les SEULES boîtes que l'appelant peut lire (`comptesAutorises`).
 *
 * C'est la seconde source des échanges d'une fiche (`lib/mail/echanges.ts`) :
 * `messagesDuDocument` lit au droit du document ce que Frappe a rattaché ;
 * celle-ci lit au droit de la boîte ce qui ne l'est pas.
 *
 * ⚠️  Le filtre par comptes est en ET : une adresse ne peut jamais ouvrir une
 *     boîte. Sans compte autorisé, aucune lecture.
 */
export async function messagesDesAdresses(
  tenantId: string,
  acces: AccesMail,
  adresses: readonly string[],
  limite = 30,
): Promise<MessageResume[]> {
  if (adresses.length === 0) return [];
  const comptes = await comptesAutorises(tenantId, acces);
  if (comptes.length === 0) return [];

  const { filters, orFilters } = rechercheParAdresses(comptes, adresses);
  const target = await resolveTenantTarget(tenantId);
  const lignes = await listDocsOnTarget<LigneCommunication>(target, "Communication", {
    fields: [...CHAMPS_LISTE, "cc"],
    filters,
    orFilters,
    orderBy: "communication_date desc",
    // Un peu plus que demandé : le motif `LIKE` est large, `concerne` en retire.
    limit: limite * 2,
  });
  return lignes
    .filter((l) => concerne(l, adresses))
    .slice(0, limite)
    .map(versResume);
}
