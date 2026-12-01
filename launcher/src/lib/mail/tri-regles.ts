/**
 * Le tri automatique de la boîte de réception — les RÈGLES, et rien d'autre.
 *
 * ── Le défaut que ce fichier ferme ─────────────────────────────────────────
 *
 * Mesuré sur la première boîte réellement raccordée (21/09/2026) : 408 messages
 * reçus, TOUS dans une seule liste. Environ 85 % venaient de robots — GitHub,
 * LinkedIn, la banque, des lettres d'information — et noyaient la poignée de
 * messages écrits par des personnes. Gmail présente la même boîte en onglets ;
 * en IMAP, ces onglets n'existent pas : tout arrive dans INBOX, à plat.
 *
 * ── Pourquoi des règles, et pas un modèle de langage ───────────────────────
 *
 * Trier 400 messages par un modèle coûterait des crédits à chaque relève,
 * enverrait le courrier du client à un sous-traitant de plus, et rendrait un
 * résultat qu'on ne sait pas expliquer. Ici chaque classement porte sa RAISON,
 * se rejoue à l'identique, et se corrige d'une règle posée par la personne.
 *
 * ── La règle qui prime sur toutes les autres ───────────────────────────────
 *
 * ⚠️  DANS LE DOUTE, « PRINCIPALE ». Un message d'un client rangé par erreur
 *     dans « Promotions » est un message PERDU : personne ne va y chercher une
 *     commande. L'inverse — une publicité restée en tête de liste — n'est qu'un
 *     agacement. Toutes les asymétries de ce fichier penchent donc du même
 *     côté, et un correspondant CONNU (on lui a déjà écrit, ou il a une fiche)
 *     n'est jamais déclassé, quoi que dise son message.
 *
 * Ce fichier est PUR : ni réseau, ni base, ni `server-only`. Tout ce qui se
 * lit ailleurs (le lien de désinscription, la fiche du correspondant, la règle
 * de la personne) lui arrive en SIGNAUX. C'est ce qui le rend testable ligne à
 * ligne — voir `tests/mail-tri.test.mts`.
 */

export type CategorieMail =
  "principal" | "notifications" | "promotions" | "reseaux";

export const CATEGORIES: CategorieMail[] = [
  "principal",
  "notifications",
  "promotions",
  "reseaux",
];

export function estCategorie(v: unknown): v is CategorieMail {
  return typeof v === "string" && (CATEGORIES as string[]).includes(v);
}

/** Ce que l'écran affiche. L'ordre est celui des onglets. */
export const LIBELLES_CATEGORIES: Record<
  CategorieMail,
  { libelle: string; detail: string }
> = {
  principal: {
    libelle: "Principale",
    detail:
      "Les personnes qui vous écrivent, et tout ce qu'on ne sait pas classer",
  },
  notifications: {
    libelle: "Notifications",
    detail:
      "Confirmations, factures en ligne, alertes de sécurité, outils de travail",
  },
  promotions: {
    libelle: "Promotions",
    detail: "Lettres d'information et messages commerciaux",
  },
  reseaux: {
    libelle: "Réseaux",
    detail: "LinkedIn, Facebook, Instagram et les autres réseaux sociaux",
  },
};

/**
 * L'étiquette Frappe qui porte chaque catégorie.
 *
 * ⚠️  CES CHAÎNES SONT ÉCRITES DANS LA BASE DE CHAQUE CLIENT. Les renommer
 *     rendrait d'un coup tous les messages « non classés » — donc tous en
 *     Principale, et la passe de fond les reclasserait un par un en leur
 *     laissant l'ancienne étiquette. Elles ne se renomment pas.
 *
 *     Le préfixe est long exprès : le filtre « pas encore classé » est un
 *     `NOT LIKE '%nodeos-tri-%'`, et un préfixe court (« tri- ») attraperait
 *     l'étiquette qu'un utilisateur poserait lui-même dans Frappe.
 */
export const PREFIXE_ETIQUETTE = "nodeos-tri-";

export const ETIQUETTES: Record<CategorieMail, string> = {
  principal: `${PREFIXE_ETIQUETTE}principal`,
  notifications: `${PREFIXE_ETIQUETTE}notifications`,
  promotions: `${PREFIXE_ETIQUETTE}promotions`,
  reseaux: `${PREFIXE_ETIQUETTE}reseaux`,
};

/**
 * La catégorie portée par une colonne `_user_tags` (« ,a,b,c »), s'il y en a une.
 *
 * ⚠️  Deux étiquettes sur un message (une pose à la main pendant qu'une passe
 *     lisait) : c'est l'onglet QUE LA LISTE AFFICHE qui doit gagner, et la liste
 *     filtre « Principale » par NÉGATION des trois autres. Un message étiqueté
 *     `principal` ET `promotions` s'affiche donc dans Promotions, et nulle part
 *     ailleurs. La première version rendait « principal » ici : l'écran disait
 *     « rangé dans Principale » d'un message qu'on ne trouvait qu'en Promotions.
 */
export function categorieDesEtiquettes(
  etiquettes: string | null | undefined,
): CategorieMail | null {
  const posees = new Set(
    (etiquettes ?? "").split(",").map((e) => e.trim().toLowerCase()),
  );
  for (const c of ["notifications", "promotions", "reseaux"] as const)
    if (posees.has(ETIQUETTES[c])) return c;
  return posees.has(ETIQUETTES.principal) ? "principal" : null;
}

/** Les étiquettes de tri EFFECTIVEMENT posées sur un message — toutes, pas la gagnante. */
export function etiquettesPosees(
  etiquettes: string | null | undefined,
): CategorieMail[] {
  const posees = new Set(
    (etiquettes ?? "").split(",").map((e) => e.trim().toLowerCase()),
  );
  return CATEGORIES.filter((c) => posees.has(ETIQUETTES[c]));
}

// ─────────────────────────────────────────────────────────────────────────────
// Les signaux
// ─────────────────────────────────────────────────────────────────────────────

export interface SignauxMessage {
  /** L'adresse de l'expéditeur, telle que Frappe l'a relevée. */
  expediteur: string;
  objet?: string | null;
  /** Le corps contient un lien ou une mention de désinscription. Lu chez Frappe par un `LIKE`. */
  aLienDesinscription: boolean;
  /** On lui a déjà écrit, ou il a une fiche (prospect, client, fournisseur). */
  correspondantConnu: boolean;
  /** La règle que la personne a posée pour cet expéditeur dans cette boîte. */
  regle?: CategorieMail | null;
  /**
   * Les domaines des boîtes de l'entreprise elle-même (`atelier-dupont.fr`).
   * Un collègue n'est pas un expéditeur à classer. Les messageries grand public
   * en sont exclues : « même domaine que moi » ne veut rien dire chez Gmail.
   */
  domainesMaison?: string[];
}

export interface Classement {
  categorie: CategorieMail;
  /** Le serveur de messagerie du client l'a lui-même marqué comme pourriel. */
  indesirable: boolean;
  /** Pourquoi — en clair, pour le journal et pour le test. */
  raison: string;
  /**
   * Ce classement serait-il RENVERSÉ si l'expéditeur était un correspondant
   * connu ? La passe de fond n'interroge le CRM que pour ceux-là : demander
   * « no-reply@… a-t-il une fiche client ? » quatre cents fois ne sert à rien.
   */
  aVerifier: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Les listes
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Les parties d'adresse qui annoncent un robot.
 *
 * ⚠️  Reprend la liste de `lib/mail/expediteur.ts` (et de l'app CRM, en Python)
 *     plutôt que de l'importer : ce fichier-là porte `server-only`, et celui-ci
 *     doit rester pur. La liste est courte et stable ; le test vérifie que tout
 *     ce que l'une tient pour un robot, l'autre aussi.
 *
 * ⚠️  ABSENTS EXPRÈS : `info`, `contact`, `support`, `facturation`, `compta`,
 *     `commercial`. Dans une PME française ce sont des boîtes PARTAGÉES, tenues
 *     par des personnes — et la facture d'un fournisseur envoyée depuis
 *     `facturation@` est exactement le message qu'il ne faut pas déclasser.
 */
export const ROBOTS = [
  "no-reply",
  "noreply",
  "no_reply",
  "donotreply",
  "do-not-reply",
  "do_not_reply",
  "ne-pas-repondre",
  "nepasrepondre",
  "mailer-daemon",
  "postmaster",
  "bounce",
  "bounces",
  "notification",
  "notifications",
  "newsletter",
  "mailing",
  "automated",
  "noresponse",
  "alert",
  "alerte",
];

/** Mots qui, à eux seuls, annoncent un envoi commercial. */
const MARKETING_FORT =
  /^(newsletters?|news|promos?|promotions?|offres?|offers?|deals?|marketing|mkt|e?mailings?|campaigns?|campagnes?|edm|publicite|pub)$/;

/**
 * Mots qui ne l'annoncent qu'AVEC un lien de désinscription.
 *
 * `hello@`, `team@` sont l'adresse d'une jeune entreprise autant que celle de
 * son outil d'e-mailing ; `info.` et `email.` sont des sous-domaines d'envoi
 * autant que de vrais serveurs. Seuls, ils ne prouvent rien.
 */
const MARKETING_FAIBLE =
  /^(e|em|email|emails|info|infos|crm|announce|annonces?|actu|hello|bonjour|team|equipe|welcome|updates?|digest|community|notify)$/;

/** Réseaux sociaux : domaine exact, ou n'importe lequel de ses sous-domaines. */
const RESEAUX_SOCIAUX = [
  "linkedin.com",
  "facebookmail.com",
  "facebook.com",
  "instagram.com",
  "threads.net",
  "tiktok.com",
  "twitter.com",
  "x.com",
  "pinterest.com",
  "pinterest.fr",
  "snapchat.com",
  "youtube.com",
  "discord.com",
  "discordapp.com",
  "reddit.com",
  "redditmail.com",
  "twitch.tv",
  "whatsapp.com",
  "telegram.org",
  "bsky.app",
  "mastodon.social",
  "quora.com",
  "meetup.com",
  "viadeo.com",
  "nextdoor.fr",
  "nextdoor.com",
  "strava.com",
  "tumblr.com",
];

/**
 * Les messageries grand public : on n'y envoie pas de publipostage.
 *
 * Aucun outil d'e-mailing n'expédie depuis `@gmail.com` ou `@orange.fr` — ces
 * domaines interdisent l'envoi en nombre par leur politique DMARC. Une adresse
 * qui s'y trouve, et qui n'a rien d'un robot, est celle d'une PERSONNE : un
 * artisan, un particulier, un parent. Elle reste en Principale même si son
 * message cite une lettre d'information et en traîne le lien de désinscription
 * — c'est exactement ce qui est arrivé à une réponse « Re: » du premier client.
 *
 * Domaine EXACT, jamais un suffixe : `mail.orange.fr` n'est pas `orange.fr`.
 */
const MESSAGERIES_PERSONNELLES = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "outlook.fr",
  "hotmail.com",
  "hotmail.fr",
  "live.com",
  "live.fr",
  "msn.com",
  "yahoo.com",
  "yahoo.fr",
  "ymail.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "orange.fr",
  "wanadoo.fr",
  "free.fr",
  "sfr.fr",
  "neuf.fr",
  "laposte.net",
  "bbox.fr",
  "numericable.fr",
  "aol.com",
  "gmx.fr",
  "gmx.com",
  "proton.me",
  "protonmail.com",
  "pm.me",
  "tutanota.com",
]);

/**
 * Les administrations : ce qu'elles écrivent à une entreprise se LIT.
 *
 * ⚠️  Elles expédient presque toutes depuis un robot et un sous-domaine d'envoi
 *     (`nepasrepondre@emailing.caf.fr`, `urssaf@info.urssaf.fr`) : les règles
 *     générales en feraient de la publicité. Or « Déclarez maintenant vos
 *     ressources trimestrielles » ou « Votre dossier nécessite un complément
 *     d'information » portent une échéance, parfois une pénalité. Elles restent
 *     en Principale ; seules leurs lettres d'information — lien de
 *     désinscription, objet sans rien de personnel — descendent en Notifications.
 */
const ADMINISTRATIONS = [
  "gouv.fr",
  "urssaf.fr",
  "ameli.fr",
  "caf.fr",
  "msa.fr",
  "francetravail.fr",
  "pole-emploi.fr",
  "net-entreprises.fr",
  "service-public.fr",
  "inpi.fr",
  "infogreffe.fr",
  "banque-france.fr",
  "cnil.fr",
  "lassuranceretraite.fr",
  "agirc-arrco.fr",
];

/**
 * Outils de travail dont les messages sont des NOTIFICATIONS, même quand ils
 * portent un lien « se désabonner » — ce qui est le cas de presque tous.
 *
 * Sans cette liste, une notification GitHub (« quelqu'un a commenté votre
 * demande ») part en Promotions : robot + lien de désinscription + objet sans
 * mot-clé. C'était 56 messages sur 408 dans la boîte mesurée.
 */
const OUTILS_DE_TRAVAIL = [
  "github.com",
  "gitlab.com",
  "bitbucket.org",
  "atlassian.com",
  "atlassian.net",
  "slack.com",
  "notion.so",
  "trello.com",
  "asana.com",
  "linear.app",
  "sentry.io",
  "vercel.com",
  "netlify.com",
  "stripe.com",
  "paypal.com",
  "paypal.fr",
  "qonto.com",
  "docusign.net",
  "docusign.com",
  "yousign.com",
  "calendly.com",
  "zoom.us",
  "doctolib.fr",
  "laposte.fr",
  "chronopost.fr",
  "colissimo.fr",
];

/**
 * Un objet de message TRANSACTIONNEL : il répond à un geste de la personne.
 *
 * C'est ce qui départage, chez un même expéditeur automatique, « votre facture
 * de septembre » (à garder sous la main) de « −30 % ce week-end ».
 *
 * ⚠️  La première version cherchait de simples mots — « commande », « code »,
 *     « paiement ». Jugée sur une vraie boîte, elle tenait pour transactionnels
 *     « Dernière chance ! −40 % sur votre prochaine commande », « Solutions de
 *     paiement en ligne et meilleurs CRM » et « Use Kimi in Claude Code ». Un
 *     mot ne suffit pas : il faut qu'il soit À LA PERSONNE (« votre facture »),
 *     ou que la tournure ne serve qu'à cela (« code de vérification »).
 */
const CHOSE_A_SOI =
  "(?:commande|order|facture|invoice|re[çc]u|receipt|devis|paiement|payment|r[ée]servation|booking|reservation|rendez-vous|rdv|billet|e-billet|ticket|colis|livraison|delivery|course|trajet|trip|compte|account|abonnement|subscription|contrat|dossier|demande|request|relev[ée]|statement|virement|pr[ée]l[èe]vement|remboursement|refund|inscription|mot de passe|password|code|d[ée]claration|[ée]ch[ée]ance|avis d|attestation|ressources)";

const OBJET_A_SOI = new RegExp(
  `\\b(?:votre|vos|your|mon|ma|mes|my)\\s+(?:nouveau |nouvelle |nouvel |new |derni[èe]re? |last )?${CHOSE_A_SOI}`,
  "i",
);

const OBJET_DE_SERVICE =
  /(?:^\s*(?:facture|invoice|re[çc]u|receipt|relev[ée]|avoir|devis)\b|\bfacture\s+(?:n[°o]|du|de|disponible|#|[A-Z]?-?\d)|nouvelle facture|\binvoice\s+(?:#|n|for|from|[A-Z]{2,}-?\d)|\breceipt\b|\b(?:paiement|payment)\s+(?:re[çc]u|received|confirm|accept)|relev[ée] de compte|\bconfirmation d|(?:order|booking) confirmation|\bconfirm[ée]e?\b|code de (?:v[ée]rification|validation|s[ée]curit[ée]|confirmation)|verification code|security code|alerte de s[ée]curit[ée]|security alert|nouvelle connexion|new sign-?in|new login|mot de passe|password|r[ée]initialis|\bexp[ée]di[ée]e?\b|\bshipped\b|a [ée]t[ée] livr|en cours de livraison|out for delivery|\bd[ée]clar(?:ez|er|ation)\b|\brappel\s*:|\breminder\s*:|[ée]ch[ée]ance)/i;

/**
 * Un objet qui VEND : il l'emporte sur toute tournure transactionnelle qu'il
 * contiendrait.
 *
 * ⚠️  Un pourcentage n'est un indice de vente QUE précédé d'un signe moins ou
 *     suivi d'« offert »/« off »/« de réduction » : « Facture n° 118 – TVA 20 % »
 *     partait en Promotions. Et « free » n'y est plus : « Votre facture Free Pro
 *     est disponible » est une facture.
 */
const OBJET_PROMOTIONNEL =
  /(?:-\s?\d+\s?%|\d+\s?%\s*(?:off\b|offert|de r[ée]duction|de remise)|-\s?\d+\s?€|\boffert|\boffres?\b|\bpromo|\bsoldes?\b|\bremise|r[ée]duction|\bgratuit|\bsale\b|\bdiscount|\bdeals?\b|derni[èe]re chance|last (?:call|chance)|profitez|exclusi|bons? plans?|black friday|cyber monday|code promo|ventes? priv[ée]e|\bsave\b|jusqu'[àa]\s?-)/i;

/**
 * Un objet qui vend SANS ambiguïté — le second indice d'un envoi en nombre.
 *
 * ⚠️  Plus étroit qu'`OBJET_PROMOTIONNEL`, exprès : « offre », « remise »,
 *     « gratuit », « réduction » reviennent sans cesse dans le courrier d'une
 *     PME (« Une question sur votre offre », « demande de remise », « devis
 *     gratuit »). Comme second indice, ils auraient envoyé une personne en
 *     Promotions — c'est ce que le test de l'audit a attrapé.
 */
const OBJET_QUI_VEND =
  /(?:-\s?\d+\s?%|\d+\s?%\s*(?:off\b|offert|de r[ée]duction|de remise)|\boffert(?:e|s|es)?\b|\bpromo|\bsoldes?\b|black friday|cyber monday|code promo|derni[èe]re chance|last (?:call|chance)|\bsale\b|ventes? priv[ée]e|bons? plans?|profitez)/i;

export function estTransactionnel(objet: string | null | undefined): boolean {
  const o = objet ?? "";
  if (OBJET_PROMOTIONNEL.test(o)) return false;
  return OBJET_A_SOI.test(o) || OBJET_DE_SERVICE.test(o);
}

/**
 * Une conversation en cours : « Re: », « TR: », « Fwd: ».
 *
 * Un envoi en nombre n'en porte pas ; une personne qui répond, toujours.
 */
const OBJET_DE_CONVERSATION = /^\s*(?:re|r[ée]p|tr|fw|fwd|wg|aw)\s*:/i;

/**
 * Ce qu'une passerelle de messagerie colle devant l'objet : « [EXTERNE] RE: … »,
 * « EXT: Re: … ». Sans l'ôter, la réponse d'un client passait pour un envoi en
 * nombre — relevé par l'audit du 23/09/2026.
 */
const PREFIXES_PASSERELLE =
  /^\s*(?:\[[^\]]{1,24}\]\s*|(?:ext|externe|external)\s*:\s*)+/i;

export function estConversation(objet: string | null | undefined): boolean {
  return OBJET_DE_CONVERSATION.test(
    (objet ?? "").replace(PREFIXES_PASSERELLE, ""),
  );
}

/**
 * Un objet MARQUÉ par le serveur de messagerie du client : « [SPAM] … »,
 * « ***SPAM*** … ». C'est ce que posent SpamAssassin et la plupart des
 * hébergeurs français quand ils doutent sans oser supprimer.
 *
 * ⚠️  Le délimiteur est OBLIGATOIRE. Sans lui, « Spam sur notre formulaire de
 *     contact » — un client qui signale un problème — partirait aux
 *     indésirables. C'est le seul signal de pourriel qu'on s'autorise : tout
 *     autre (mots suspects, majuscules, liens) est une devinette, et une
 *     devinette fausse fait disparaître un vrai message.
 */
const OBJET_MARQUE_POURRIEL =
  /^\s*(?:\[\s*(?:\*+\s*)?(?:spam|suspected spam|pourriel|junk)\b[^\]]{0,12}\]|\*{2,}\s*(?:spam|suspected spam|pourriel|junk)\s*\*{2,}|\{\s*spam\b[^}]{0,12}\})/i;

// ─────────────────────────────────────────────────────────────────────────────
// La lecture d'une adresse
// ─────────────────────────────────────────────────────────────────────────────

export interface AdresseLue {
  locale: string;
  domaine: string;
  /** Les morceaux de la partie locale : « newsletter.fr » → newsletter, fr. */
  motsLocaux: string[];
  /** Les sous-domaines d'envoi : « hello@announce.deliveroo.com » → announce. */
  sousDomaines: string[];
}

/**
 * ⚠️  Les « sous-domaines » sont tout ce qui précède les DEUX derniers libellés.
 *     C'est faux pour `co.uk` ou `com.au` (trois libellés utiles), et c'est
 *     sans conséquence ici : au pire `co` est lu comme un sous-domaine, et
 *     `co` n'est dans aucune liste.
 */
export function lireAdresse(
  adresse: string | null | undefined,
): AdresseLue | null {
  // Frappe stocke une adresse nue et en minuscules ; si un jour un nom affiché
  // arrivait (« Alerte Martin <a@b.fr> »), c'est l'adresse entre chevrons qui
  // compte — pas le mot « alerte » du nom.
  const brut = adresse ?? "";
  const chevrons = brut.match(/<([^>]+)>/);
  const a = (chevrons ? chevrons[1] : brut).trim().toLowerCase();
  const arobase = a.lastIndexOf("@");
  if (arobase <= 0 || arobase === a.length - 1) return null;
  const locale = a.slice(0, arobase);
  const domaine = a.slice(arobase + 1).replace(/[>\s]+$/, "");
  const libelles = domaine.split(".").filter(Boolean);
  if (libelles.length < 2) return null;
  return {
    locale,
    domaine,
    motsLocaux: locale.split(/[.\-_+]+/).filter(Boolean),
    sousDomaines: libelles.slice(0, -2),
  };
}

function estDans(domaine: string, liste: string[]): boolean {
  return liste.some((d) => domaine === d || domaine.endsWith(`.${d}`));
}

/**
 * Un robot, à en juger par l'adresse seule.
 *
 * ⚠️  Sur la partie locale, `includes` : « noreply-accounts », « messages-
 *     noreply » et « info-noreply » sont le même robot. Sur les sous-domaines,
 *     l'ÉGALITÉ : « noreply.github.com » en est un, mais le domaine
 *     « noreply-conseil.example » est une entreprise, et ses salariés des gens.
 */
export function estRobot(a: AdresseLue): boolean {
  return (
    ROBOTS.some((motif) => a.locale.includes(motif)) ||
    a.sousDomaines.some((s) => ROBOTS.includes(s))
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Le classement
// ─────────────────────────────────────────────────────────────────────────────

export function classer(s: SignauxMessage): Classement {
  // 1. La personne a tranché pour cet expéditeur : plus rien ne se discute, pas
  //    même le marquage « pourriel » de son hébergeur.
  if (s.regle) {
    return {
      categorie: s.regle,
      indesirable: false,
      raison: "règle de la personne",
      aVerifier: false,
    };
  }

  const a = lireAdresse(s.expediteur);
  // Une adresse illisible n'est pas un indice de publicité : c'est une inconnue.
  if (!a)
    return {
      categorie: "principal",
      indesirable: false,
      raison: "adresse illisible",
      aVerifier: false,
    };

  // 2. Quelqu'un qu'on connaît n'est jamais déclassé — ni marqué indésirable :
  //    un client dont l'hébergeur doute reste un client.
  if (s.correspondantConnu) {
    return {
      categorie: "principal",
      indesirable: false,
      raison: "correspondant connu",
      aVerifier: false,
    };
  }

  const robot = estRobot(a);

  // 3. L'hébergeur du client a marqué l'objet. La catégorie reste « principal » :
  //    si la personne le sort des indésirables, c'est là qu'il doit reparaître.
  //    Pour un expéditeur qui pourrait être une personne, la passe vérifie
  //    d'abord qu'on ne le connaît pas.
  if (OBJET_MARQUE_POURRIEL.test(s.objet ?? "")) {
    return {
      categorie: "principal",
      indesirable: true,
      raison: "objet marqué par l'hébergeur",
      aVerifier: !robot,
    };
  }

  // 4. Une PERSONNE, à des signes qui ne trompent pas — avant tout le reste,
  //    parce que c'est le seul classement dont l'erreur coûte cher.
  if (!robot) {
    if (MESSAGERIES_PERSONNELLES.has(a.domaine)) {
      return {
        categorie: "principal",
        indesirable: false,
        raison: "messagerie personnelle",
        aVerifier: false,
      };
    }
    if (
      (s.domainesMaison ?? []).some(
        (d) => d === a.domaine && !MESSAGERIES_PERSONNELLES.has(d),
      )
    ) {
      return {
        categorie: "principal",
        indesirable: false,
        raison: "même organisation",
        aVerifier: false,
      };
    }
    if (estConversation(s.objet)) {
      return {
        categorie: "principal",
        indesirable: false,
        raison: "conversation en cours",
        aVerifier: false,
      };
    }
  }

  const desinscription = s.aLienDesinscription;
  const transactionnel = estTransactionnel(s.objet);

  if (estDans(a.domaine, ADMINISTRATIONS)) {
    return desinscription && !transactionnel
      ? {
          categorie: "notifications",
          indesirable: false,
          raison: `lettre d'information d'une administration (${a.domaine})`,
          aVerifier: !robot,
        }
      : {
          categorie: "principal",
          indesirable: false,
          raison: `administration (${a.domaine})`,
          aVerifier: false,
        };
  }

  // Une personne chez un réseau ou un outil (« julie@stripe.com ») : rare, mais
  // elle existe, et la passe doit pouvoir la reconnaître comme correspondant.
  if (estDans(a.domaine, RESEAUX_SOCIAUX)) {
    return {
      categorie: "reseaux",
      indesirable: false,
      raison: `réseau social (${a.domaine})`,
      aVerifier: !robot,
    };
  }
  if (estDans(a.domaine, OUTILS_DE_TRAVAIL)) {
    if (!robot && !desinscription) {
      return {
        categorie: "principal",
        indesirable: false,
        raison: `personne chez un outil de travail (${a.domaine})`,
        aVerifier: false,
      };
    }
    return {
      categorie: "notifications",
      indesirable: false,
      raison: `outil de travail (${a.domaine})`,
      aVerifier: !robot,
    };
  }

  const mots = [...a.motsLocaux, ...a.sousDomaines];
  const fort = mots.some((m) => MARKETING_FORT.test(m));
  const faible = mots.some((m) => MARKETING_FAIBLE.test(m));

  // ── Ce qui fait un ENVOI EN NOMBRE ─────────────────────────────────────
  //
  // ⚠️  Un lien de désinscription SEUL ne suffit plus, et un mot d'adresse SEUL
  //     non plus. La première version en faisait chacun une preuve : une
  //     commerciale dont la signature porte « pour ne plus recevoir nos
  //     communications… » partait en Promotions, comme « marketing@imprimerie »
  //     qui passait une commande. Il faut deux indices — ou un robot.
  //
  //     Un objet qui VEND compte pour un second indice : une personne qui écrit
  //     avec un pied de page RGPD n'intitule pas son message « 60 % offerts
  //     sur vos courses ». Mesuré sur la vraie boîte le 23/09/2026 : sans lui,
  //     27 lettres d'information envoyées depuis `contact@`/`support@`
  //     remontaient en Principale.
  const envoiEnNombre =
    robot ||
    (desinscription &&
      (fort ||
        faible ||
        a.sousDomaines.length > 0 ||
        OBJET_QUI_VEND.test(s.objet ?? ""))) ||
    (fort && a.sousDomaines.length > 0);

  if (!envoiEnNombre) {
    return {
      categorie: "principal",
      indesirable: false,
      raison:
        desinscription || fort
          ? "un seul indice d'envoi en nombre : une personne, peut-être"
          : "aucun indice d'envoi automatique",
      aVerifier: false,
    };
  }

  // 5. L'adresse annonce elle-même un envoi commercial. Seule exception : un
  //    objet transactionnel SANS lien de désinscription — « news@ » qui confirme
  //    une commande reste une confirmation.
  if (fort && !(transactionnel && !desinscription)) {
    return {
      categorie: "promotions",
      indesirable: false,
      raison: "adresse d'envoi commercial",
      aVerifier: !robot,
    };
  }
  // 6. Un lien de désinscription sans objet transactionnel : envoi en nombre.
  if (desinscription && !transactionnel) {
    return {
      categorie: "promotions",
      indesirable: false,
      raison: "lien de désinscription",
      aVerifier: !robot,
    };
  }
  // 7. Un robot, ou un envoi en nombre dont l'objet répond à un geste.
  return {
    categorie: "notifications",
    indesirable: false,
    raison: robot
      ? "expéditeur automatique"
      : "envoi en nombre, objet transactionnel",
    aVerifier: !robot,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Ce que la passe demande à Frappe
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Les motifs `LIKE` d'un lien de désinscription, cherchés dans le corps.
 *
 * ⚠️  Des RACINES, pas des mots : « sinscri » attrape désinscrire, desinscrire
 *     et `d&eacute;sinscrire` (le HTML d'un message sur trois encode ses
 *     accents) ; « sabonn » attrape désabonner sous ses trois graphies sans
 *     attraper « s'abonner », qui porte une apostrophe. La collation de
 *     MariaDB ignore la casse : « Unsubscribe » et « UNSUBSCRIBE » suivent.
 *
 *     Le corps n'est JAMAIS rapatrié pour être lu ici : cent corps HTML pèsent
 *     plusieurs mégaoctets. On demande à la base lesquels contiennent le motif,
 *     et elle ne rend que des identifiants.
 */
export const MOTIFS_DESINSCRIPTION = [
  "%nsubscri%",
  "%sinscri%",
  "%sabonn%",
  "%ne plus recevoir%",
  "%opt-out%",
];

/** Les adresses d'une liste de destinataires « Nom <a@b.fr>, c@d.fr ». */
export function adressesDe(liste: string | null | undefined): string[] {
  return [
    ...(liste ?? "")
      .toLowerCase()
      .matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g),
  ].map((m) => m[0]);
}
