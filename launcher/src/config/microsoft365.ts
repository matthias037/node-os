/**
 * Microsoft 365 : ce que NØDE OS fait dans le compte d'une personne, et ce
 * qu'il demande à Microsoft pour le faire.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LA RÈGLE : ON NE DEMANDE QUE CE DONT UNE FONCTION EN SERVICE A BESOIN
 * ════════════════════════════════════════════════════════════════════════════
 *
 * L'écran de Microsoft énumère à la personne — et à son administrateur — tout
 * ce que NØDE OS pourra faire. Chaque ligne de cet écran vient d'ici. Demander
 * « lire votre courrier » avant que la messagerie Outlook n'existe dans le
 * produit serait demander un accès dont rien ne se sert : c'est ce qui fait
 * refuser une application par un administrateur prudent, et il aurait raison.
 *
 * Une fonction ne figure donc dans la demande que si elle est EN SERVICE
 * (`enService`). En ajouter une plus tard demandera un nouvel accord : c'est le
 * prix d'un écran de consentement qui dit vrai.
 *
 * ── Pourquoi l'administrateur ───────────────────────────────────────────────
 *
 * Relevé dans la documentation de Microsoft le 06/10/2026 : par défaut, une
 * personne ne peut plus autoriser seule un logiciel tiers à toucher à son
 * agenda (`Calendars.ReadWrite` est sur la liste des autorisations réservées à
 * l'administrateur depuis novembre 2025), et aucune autorisation au-delà de la
 * simple connexion n'est ouverte aux personnes pour une application dont
 * l'éditeur n'est pas « vérifié » par Microsoft — ce qui est notre cas.
 * L'administrateur Microsoft 365 de l'entreprise doit donc approuver NØDE OS
 * une fois ; ensuite chacun relie son compte sans rien avoir à approuver.
 *
 * ⚠️  Ce module est lu par le navigateur ET par le serveur : aucune dépendance
 *     serveur, aucun secret.
 */

export type CapaciteId = "agenda" | "courrier" | "contacts" | "fichiers" | "rendezvous" | "reception" | "dossiers";

export interface Capacite {
  id: CapaciteId;
  nom: string;
  /** Ce que la personne y gagne — une phrase. */
  resume: string;
  /** Ce que NØDE OS fait dans son compte, et ce qu'il n'y fait pas. Montré AVANT de relier. */
  acces: string;
  /** Les autorisations Microsoft Graph, par leur nom court. */
  portees: readonly string[];
  enService: boolean;
  /**
   * Le réglage du serveur qui dit à quels espaces CETTE fonction est ouverte.
   * Un par fonction : l'agenda peut avoir fait ses preuves avant le courrier.
   */
  reglage:
    | "MICROSOFT365_ESPACES"
    | "MICROSOFT365_COURRIER_ESPACES"
    | "MICROSOFT365_CONTACTS_ESPACES"
    | "MICROSOFT365_FICHIERS_ESPACES"
    | "MICROSOFT365_RENDEZVOUS_ESPACES"
    | "MICROSOFT365_RECEPTION_ESPACES"
    | "MICROSOFT365_DOSSIERS_ESPACES";
  /**
   * Une autorisation demandée pour UN geste, et dont rien n'est gardé : ni de
   * quoi la renouveler, ni le jeton. Elle n'est donc jamais « déjà accordée »,
   * et ne se redemande pas d'office avec les autres.
   */
  ponctuelle?: boolean;
}

export const CAPACITES: readonly Capacite[] = [
  {
    id: "agenda",
    nom: "Vos échéances dans Outlook",
    resume: "Vos relances, vos tâches et vos congés dans votre agenda Outlook, tenus à jour toutes les cinq minutes.",
    acces:
      "NØDE OS crée un calendrier à part, nommé « NØDE OS », et n'écrit que dans celui-là. Pour tenir vos échéances à jour, il ne lit aucun de vos rendez-vous et ne touche à aucun autre calendrier. Microsoft, lui, accorde l'accès à l'agenda entier : c'est la seule autorisation qu'il propose.",
    portees: ["Calendars.ReadWrite"],
    enService: true,
    reglage: "MICROSOFT365_ESPACES",
  },
  {
    id: "courrier",
    nom: "Vos e-mails envoyés depuis votre boîte Microsoft 365",
    resume:
      "Vos devis, vos factures et vos relances partent de votre adresse Microsoft 365, et se retrouvent dans vos « Éléments envoyés » d'Outlook.",
    acces:
      "NØDE OS envoie, depuis votre adresse, les messages que vous lui demandez d'envoyer. Il ne lit pas votre boîte : ni les messages reçus, ni les brouillons, ni les contacts. Les réponses de vos clients arrivent dans Outlook, pas ici.",
    // `User.Read` : pour demander à Microsoft l'adresse RÉELLE de la boîte —
    // celle que verront les destinataires, et la seule depuis laquelle il
    // accepte d'envoyer. `Mail.Send` : envoyer. Rien qui lise le courrier.
    portees: ["User.Read", "Mail.Send"],
    enService: true,
    reglage: "MICROSOFT365_COURRIER_ESPACES",
  },
  {
    id: "contacts",
    nom: "Vos contacts Outlook, importés dans le CRM",
    resume: "Les contacts de votre carnet Outlook, relus par vous, puis ajoutés à vos pistes — ceux que vous cochez, et eux seuls.",
    acces:
      "NØDE OS lit votre carnet de contacts une seule fois, en lecture seule, et n'en garde aucun accès : il ne pourra pas le relire plus tard. Il n'y lit que le nom, l'organisation, la fonction, une adresse e-mail et un téléphone. Il n'écrit rien dans votre compte.",
    portees: ["Contacts.Read"],
    enService: true,
    reglage: "MICROSOFT365_CONTACTS_ESPACES",
    ponctuelle: true,
  },
  {
    id: "fichiers",
    nom: "Vos devis et vos factures rangés dans OneDrive",
    resume: "Le PDF de chaque devis et de chaque facture que vous validez, rangé tout seul dans un dossier de votre OneDrive.",
    acces:
      "NØDE OS dépose des fichiers dans UN dossier, le sien, que Microsoft crée pour lui dans votre OneDrive (« Apps », puis le nom de l'application). Il ne voit que ce dossier : ni vos autres dossiers, ni vos autres fichiers — c'est Microsoft qui l'y limite, pas seulement notre code.",
    // La plus petite autorisation de fichiers qui existe chez Microsoft : le
    // dossier de l'application, et lui seul (relevé dans la documentation de
    // Graph le 07/10/2026 — « App folder works across OneDrive for work or
    // school »). `Files.ReadWrite` ouvrirait tous les fichiers de la personne.
    portees: ["Files.ReadWrite.AppFolder"],
    enService: true,
    reglage: "MICROSOFT365_FICHIERS_ESPACES",
  },
  {
    id: "rendezvous",
    nom: "Vos rendez-vous Outlook, affichés dans NØDE OS",
    resume: "Vos rendez-vous d'aujourd'hui et de demain, lus dans votre agenda Outlook et affichés sur votre accueil.",
    acces:
      "NØDE OS lit, au moment où vous ouvrez l'accueil, l'intitulé, l'heure et le lieu de vos rendez-vous des deux jours qui viennent. Il n'en lit ni le texte ni les pièces jointes, n'y écrit rien, et n'en enregistre rien : ils sont affichés à vous seul.",
    // La plus petite autorisation de lecture d'agenda chez Microsoft : les
    // rendez-vous SANS leur texte, leurs pièces jointes ni leurs extensions
    // (relevé dans la documentation de Graph le 07/10/2026). Qui a déjà relié
    // son agenda a donné davantage (`Calendars.ReadWrite`) : pour lui, rien
    // n'est redemandé — voir `lectureDesRendezVousPermise`.
    portees: ["Calendars.ReadBasic"],
    enService: true,
    reglage: "MICROSOFT365_RENDEZVOUS_ESPACES",
  },
  {
    id: "reception",
    nom: "Vos e-mails reçus dans votre boîte Microsoft 365, lus dans NØDE OS",
    resume: "Les messages reçus dans votre boîte Microsoft 365, copiés dans la messagerie de NØDE OS toutes les cinq minutes.",
    acces:
      "NØDE OS lit votre boîte de réception — l'expéditeur, l'objet, le texte et les pièces jointes de chaque message — et en copie les messages dans sa messagerie, sur l'espace de votre entreprise, où ils ne sont affichés qu'à vous. Il ne modifie rien dans Outlook : un message lu, classé ou mis à la corbeille ici ne l'est pas là-bas. Microsoft, lui, accorde la lecture de la boîte entière : c'est la plus petite autorisation qui donne le texte d'un message.",
    // `Mail.Read` : lire les messages de la boîte, sans pouvoir ni les modifier,
    // ni les déplacer, ni les supprimer (relevé dans la documentation de Graph le
    // 08/10/2026). `Mail.ReadBasic` ne donnerait ni le texte ni les pièces
    // jointes ; `Mail.ReadWrite` permettrait de marquer « lu » dans Outlook — et
    // de tout y supprimer : on ne le demande pas.
    portees: ["Mail.Read"],
    enService: true,
    reglage: "MICROSOFT365_RECEPTION_ESPACES",
  },
  {
    id: "dossiers",
    nom: "Vos dossiers OneDrive, lus par votre assistant",
    resume: "Votre assistant cherche et lit dans les dossiers de votre OneDrive que vous cochez — et dans ceux-là seulement.",
    acces:
      "NØDE OS lit, quand vous le demandez à votre assistant, les fichiers des dossiers que vous avez cochés. Il n'y écrit rien, n'y déplace rien, n'y supprime rien, et n'en copie rien hors de votre conversation. Microsoft, lui, accorde la lecture de tout votre OneDrive : c'est NØDE OS qui s'en tient aux dossiers cochés.",
    // `Files.Read` : « lire les fichiers de l'utilisateur connecté » — la moins
    // large des autorisations que Graph indique pour lister un dossier, y
    // chercher et télécharger un fichier (relevé dans sa documentation le
    // 10/10/2026). `Files.Read.All` ouvrirait aussi tout ce que d'autres ont
    // partagé avec la personne ; `Files.ReadWrite.AppFolder`, celle du
    // rangement, ne montre que le dossier de l'application.
    portees: ["Files.Read"],
    enService: true,
    reglage: "MICROSOFT365_DOSSIERS_ESPACES",
  },
];

/** Le nom du calendrier que nous créons. Chez Microsoft, il sert aussi à le RETROUVER après une nouvelle liaison. */
export { NOM_DU_CALENDRIER } from "@/lib/comptes-relies/fournisseurs";

/**
 * Ce qu'il faut pour savoir QUI se relie et pour garder la liaison en vie.
 * `offline_access` est ce qui permet de renouveler le jeton sans redemander la
 * personne toutes les heures.
 */
export const PORTEES_DE_BASE: readonly string[] = ["openid", "profile", "email", "offline_access"];

const GRAPH = "https://graph.microsoft.com/";

/** Les autorisations Graph des fonctions en service, sans doublon. */
export function porteesGraph(capacites: readonly Capacite[] = CAPACITES): string[] {
  return [...new Set(capacites.filter((c) => c.enService).flatMap((c) => c.portees))];
}

const demande = (capacites: readonly Capacite[]) => [...PORTEES_DE_BASE, ...porteesGraph(capacites).map((p) => `${GRAPH}${p}`)];

/**
 * Ce qu'on demande en reliant un compte POUR UN USAGE, écrit comme Microsoft
 * l'attend : cet usage, et rien de plus.
 *
 * ⚠️  Qui relie son agenda ne se voit pas demander d'envoyer ses e-mails, et
 *     l'inverse : chaque fonction n'emporte que ses autorisations.
 *
 * `dejaAccordees` : ce que la personne a donné lors d'une liaison précédente.
 * Les fonctions qu'elle couvre sont REDEMANDÉES avec la nouvelle — sans quoi
 * relier sa boîte pourrait faire perdre son agenda, selon ce que Microsoft
 * choisit de remettre dans le nouveau jeton.
 */
export function porteesPour(
  usage: CapaciteId,
  dejaAccordees: readonly string[] = [],
  capacites: readonly Capacite[] = CAPACITES,
): string[] {
  // Une fonction ponctuelle ne passe jamais par la demande durable : elle y
  // gagnerait de quoi renouveler un accès qu'on a promis de ne pas garder.
  if (capacites.find((c) => c.id === usage)?.ponctuelle) return porteesPonctuelles(usage, capacites);
  // Une autorisation ponctuelle ne se redemande pas d'office : rien n'en est gardé.
  return demande(capacites.filter((c) => c.id === usage || (!c.ponctuelle && capaciteAccordee(dejaAccordees, c))));
}

/**
 * La demande d'une autorisation PONCTUELLE : la fonction, de quoi savoir qui se
 * présente — et surtout PAS `offline_access`. Sans lui, Microsoft ne remet
 * aucun jeton de renouvellement : l'accès s'éteint de lui-même au bout d'une
 * heure, quoi que nous fassions.
 */
export function porteesPonctuelles(usage: CapaciteId, capacites: readonly Capacite[] = CAPACITES): string[] {
  const voulues = capacites.filter((c) => c.id === usage && c.enService && c.ponctuelle);
  return [...PORTEES_DE_BASE.filter((p) => p !== "offline_access"), ...[...new Set(voulues.flatMap((c) => c.portees))].map((p) => `${GRAPH}${p}`)];
}

/** La demande de l'agenda — la première fonction, et celle d'avant qu'il y en ait deux. */
export function porteesDemandees(capacites: readonly Capacite[] = CAPACITES): string[] {
  return porteesPour("agenda", [], capacites);
}

/**
 * Ce que l'ADMINISTRATEUR d'une organisation approuve, une fois pour tous : les
 * fonctions données — celles qui sont ouvertes à l'entreprise qui le lui demande.
 */
export function porteesDApprobation(usages: readonly CapaciteId[], capacites: readonly Capacite[] = CAPACITES): string[] {
  return demande(capacites.filter((c) => usages.includes(c.id)));
}

/**
 * Le nom court d'une autorisation, en minuscules.
 *
 * Microsoft rend la liste accordée tantôt en nom court (`Calendars.ReadWrite`),
 * tantôt précédée de l'adresse de Graph, et sans garantie de casse. On compare
 * donc sur cette forme-ci, jamais sur le texte brut.
 */
export function nomCourt(portee: string): string {
  const p = portee.trim();
  return (p.toLowerCase().startsWith(GRAPH) ? p.slice(GRAPH.length) : p).toLowerCase();
}

/** Vrai si TOUTES les autorisations de la fonction ont été accordées. */
export function capaciteAccordee(accordees: readonly string[], capacite: Capacite): boolean {
  const eues = new Set(accordees.map(nomCourt));
  return capacite.portees.every((p) => eues.has(nomCourt(p)));
}

/**
 * Le compte relié peut-il LIRE les rendez-vous de la personne ?
 *
 * L'autorisation dédiée (`Calendars.ReadBasic`), ou l'une de celles qui la
 * contiennent : qui a relié son agenda a donné `Calendars.ReadWrite`, et n'a
 * pas à repasser chez Microsoft — ni son administrateur à approuver de nouveau.
 *
 * ⚠️  Ce n'est PAS `capaciteAccordee`, et il ne faut pas les fondre : celle-là
 *     dit ce qui a été demandé et accordé NOMMÉMENT, et sert à le redemander
 *     tel quel à la liaison suivante. La fondre ferait redemander
 *     `Calendars.ReadBasic` à quiconque a relié son agenda — une autorisation
 *     de plus, donc un nouvel accord de l'administrateur, pour rien.
 *
 * ⚠️  Pouvoir lire n'est pas lire : la personne doit l'avoir DEMANDÉ
 *     (`comptes_relies.rendezvous_lus_depuis`). Relier son agenda pour y écrire
 *     ses échéances n'a jamais voulu dire « lisez mes rendez-vous ».
 */
export function lectureDesRendezVousPermise(accordees: readonly string[]): boolean {
  const eues = new Set(accordees.map(nomCourt));
  return ["calendars.readbasic", "calendars.read", "calendars.readwrite"].some((p) => eues.has(p));
}

/**
 * Le compte relié peut-il LIRE les dossiers de la personne ?
 *
 * L'autorisation dédiée (`Files.Read`), ou l'une de celles qui la contiennent.
 *
 * ⚠️  Pas `Files.ReadWrite.AppFolder`, celle du rangement : elle ne montre que
 *     le dossier de l'application, où il n'y a rien d'autre que ce que NØDE OS
 *     y a déposé. La compter ici ferait proposer « un clic suffit » à un
 *     Dirigeant dont l'assistant ne pourrait ensuite ouvrir aucun dossier.
 *
 * ⚠️  Pouvoir lire n'est pas lire : rien n'est lu hors des dossiers que la
 *     personne a cochés (`dossiers_ouverts`).
 */
export function lectureDesDossiersPermise(accordees: readonly string[]): boolean {
  const eues = new Set(accordees.map(nomCourt));
  return ["files.read", "files.read.all", "files.readwrite", "files.readwrite.all"].some((p) => eues.has(p));
}

export function capaciteParId(id: string): Capacite | undefined {
  return CAPACITES.find((c) => c.id === id);
}

/**
 * Ce que la personne lit en revenant de chez Microsoft — une phrase par issue.
 *
 * ⚠️  « annule » et « accord_requis » disent tous deux quoi faire si Microsoft a
 *     demandé l'accord de l'administrateur, et ce n'est pas un doublon : quand
 *     la personne clique « revenir à l'application » sur l'écran « Approbation
 *     requise », Microsoft nous rend le même signal que si elle avait refermé
 *     la fenêtre. On ne sait pas lequel des deux s'est produit ; on dit donc ce
 *     qui est utile dans les deux cas.
 */
export const MESSAGES_DE_RETOUR: Record<string, { ton: "ok" | "erreur"; texte: string }> = {
  relie: {
    ton: "ok",
    texte: "Votre compte Microsoft 365 est relié. La première mise à jour de votre agenda Outlook est en cours.",
  },
  annule: {
    ton: "erreur",
    texte:
      "Vous êtes revenu sans relier votre compte. Si Microsoft a affiché « Approbation requise », c'est à l'administrateur de votre Microsoft 365 d'approuver NØDE OS : transmettez-lui le lien ci-dessous, puis recommencez.",
  },
  accord_requis: {
    ton: "erreur",
    texte:
      "Microsoft demande l'accord de l'administrateur de votre organisation avant de vous laisser relier votre compte. Transmettez-lui le lien ci-dessous ; une fois qu'il a approuvé, cliquez de nouveau sur « Relier ».",
  },
  navigateur: {
    ton: "erreur",
    texte: "La liaison doit se terminer dans le navigateur où elle a commencé. Recommencez depuis cette page.",
  },
  compte_personnel: {
    ton: "erreur",
    texte:
      "Ce compte Microsoft est un compte personnel (outlook.com, hotmail…) : seuls les comptes professionnels se relient. Pour un agenda personnel, le lien d'abonnement ci-dessous fonctionne.",
  },
  indisponible: {
    ton: "erreur",
    texte: "Microsoft n'a pas pu terminer la liaison pour l'instant. Réessayez dans quelques minutes.",
  },
  refuse: {
    ton: "erreur",
    texte: "Microsoft a refusé la liaison. Réessayez ; si cela se reproduit, écrivez-nous depuis le support.",
  },
  ferme: {
    ton: "erreur",
    texte: "La liaison Microsoft 365 n'est pas ouverte à votre espace.",
  },
};
