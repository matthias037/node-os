/**
 * Mentions légales de facturation de NØDE OS.
 *
 * ── Régime fiscal de l'éditeur ──────────────────────────────────────────────
 *
 * NØDE OS est édité par un auto-entrepreneur en FRANCHISE EN BASE DE TVA
 * (article 293 B du Code général des impôts). Conséquences directes, et elles
 * touchent le code :
 *
 *   • aucune TVA n'est collectée : `STRIPE_AUTOMATIC_TAX` doit rester à 0.
 *     Ce n'est PAS un réglage provisoire en attendant mieux — l'activer
 *     ajouterait 20 % que l'éditeur n'a pas le droit de facturer ;
 *   • les prix affichés ne sont ni « HT » ni « TTC » : ils sont simplement le
 *     prix. Écrire « 29 € HT » laissait croire au client qu'une taxe viendrait
 *     s'ajouter, ce qui est faux et commercialement trompeur ;
 *   • la mention ci-dessous est OBLIGATOIRE sur chaque facture. Son absence est
 *     un manquement formel, et elle explique au client pourquoi aucune TVA
 *     n'apparaît — ce qui lui importe s'il est lui-même assujetti, puisqu'il ne
 *     pourra rien déduire.
 *
 * ── Le jour où le seuil sera franchi ────────────────────────────────────────
 *
 * La franchise cesse au-delà d'un plafond de chiffre d'affaires, révisé
 * régulièrement par les lois de finances — à vérifier auprès du service des
 * impôts, et non ici. Ce jour-là, et seulement ce jour-là :
 *
 *   1. passer `STRIPE_AUTOMATIC_TAX=1` (le code est déjà prêt, cf. `taxOptions`) ;
 *   2. retirer cette mention des factures ;
 *   3. décider si les tarifs deviennent HT (le client paie 20 % de plus) ou
 *      restent TTC (la marge absorbe la taxe). C'est une décision commerciale,
 *      pas technique.
 */

/** Mention imposée par l'article 293 B du CGI. */
export const MENTION_FRANCHISE_TVA = "TVA non applicable, art. 293 B du CGI";

// ═══════════════════════════════════════════════════════════════════════════
// Identité de l'éditeur, pour les pages légales
// ═══════════════════════════════════════════════════════════════════════════
//
// ── Pourquoi tout vient de l'environnement ─────────────────────────────────
//
// Les mentions légales engagent l'éditeur. Aucune valeur n'est inventée ni
// codée en dur : elles relèvent de son état civil, elles changent, et une
// mention fausse est une infraction, pas une coquille. Ce qui n'est pas
// renseigné n'est pas affiché — la page le signale, plutôt que d'imprimer un
// exemple.
//
// ⚠️  L'éditeur est un AUTO-ENTREPRENEUR EN FRANCHISE DE TVA (cf. la mention
//     ci-dessus). Il n'a donc ni capital social, ni numéro de TVA
//     intracommunautaire à publier, et ses prix ne sont ni HT ni TTC. C'est
//     pourquoi `OBLIGATOIRES` ne les exige pas.

export interface IdentiteEditeur {
  /** Dénomination sous laquelle l'activité est immatriculée. */
  denomination: string;
  /** Nom commercial sous lequel le service est connu du public. */
  enseigne: string;
  formeJuridique: string;
  /**
   * La PERSONNE derrière l'entreprise.
   *
   * ⚠️  Pour une entreprise individuelle, la loi identifie la personne physique,
   *     pas seulement le nom commercial : nom, prénom et domicile professionnel.
   *     Une fiche qui ne montrerait que « NODE-TECH » serait incomplète.
   */
  responsable: string;
  siteWeb: string;
  /** Capital social, libellé complet : « 1 000 € ». */
  capital: string;
  siret: string;
  /** « 900 123 456 R.C.S. Lille Métropole ». */
  rcs: string;
  tvaIntracom: string;
  adresse: string;
  email: string;
  telephone: string;
  /** Personne physique responsable du contenu publié. */
  directeurPublication: string;
  /** Contact pour l'exercice des droits RGPD. À défaut, `email`. */
  contactRgpd: string;
}

function env(nom: string): string {
  return (process.env[nom] ?? "").trim();
}

/**
 * La localité d'une adresse (« 14400 Bayeux »), sans la rue.
 *
 * Décision de l'éditeur (20/10/2026) : la rue est son adresse personnelle. Elle
 * ne s'affiche QUE dans les mentions légales, où la loi l'exige ; partout
 * ailleurs (données structurées de l'accueil, `/llms.txt`), la ville suffit.
 * Format attendu : « rue, code postal ville, pays » — l'avant-dernier morceau.
 * `""` quand l'adresse est vide ou n'a pas de virgule.
 */
export function localiteDe(adresse: string | null | undefined): string {
  const morceaux = (adresse ?? "").split(",").map((m) => m.trim()).filter(Boolean);
  if (morceaux.length < 2) return "";
  return morceaux.length >= 3 ? morceaux[morceaux.length - 2] : morceaux[morceaux.length - 1];
}

export function identiteEditeur(): IdentiteEditeur {
  const email = env("NODE_OS_LEGAL_EMAIL");
  return {
    denomination: env("NODE_OS_EDITEUR_LEGAL"),
    enseigne: env("NODE_OS_LEGAL_ENSEIGNE"),
    formeJuridique: env("NODE_OS_LEGAL_FORME"),
    responsable: env("NODE_OS_LEGAL_RESPONSABLE"),
    siteWeb: env("NODE_OS_LEGAL_SITE"),
    capital: env("NODE_OS_LEGAL_CAPITAL"),
    siret: env("NODE_OS_LEGAL_SIRET"),
    rcs: env("NODE_OS_LEGAL_RCS"),
    tvaIntracom: env("NODE_OS_LEGAL_TVA"),
    adresse: env("NODE_OS_LEGAL_ADRESSE"),
    email,
    telephone: env("NODE_OS_LEGAL_TELEPHONE"),
    directeurPublication: env("NODE_OS_LEGAL_DIRECTEUR"),
    contactRgpd: env("NODE_OS_LEGAL_CONTACT_RGPD") || email,
  };
}

/**
 * Ce que la loi impose (LCEN art. 6-III) POUR CE STATUT, et qui manque encore.
 *
 * ⚠️  La liste est celle d'une ENTREPRISE INDIVIDUELLE. Capital social, forme
 *     juridique au sens des sociétés et TVA intracommunautaire n'y figurent pas :
 *     un auto-entrepreneur en franchise n'en a pas, et les réclamer ferait
 *     afficher un avertissement perpétuel pour des mentions inapplicables.
 *     Ces champs restent disponibles — ils s'affichent s'ils sont renseignés —
 *     pour le jour où l'activité passerait en société.
 */
const OBLIGATOIRES: Array<{ cle: keyof IdentiteEditeur; libelle: string; variable: string }> = [
  { cle: "denomination", libelle: "Nom de l'éditeur", variable: "NODE_OS_EDITEUR_LEGAL" },
  // Exigé pour une personne physique : l'entreprise individuelle n'a pas
  // d'existence distincte de celle qui l'exerce.
  { cle: "responsable", libelle: "Nom de l'entrepreneur", variable: "NODE_OS_LEGAL_RESPONSABLE" },
  { cle: "adresse", libelle: "Adresse", variable: "NODE_OS_LEGAL_ADRESSE" },
  { cle: "siret", libelle: "SIRET", variable: "NODE_OS_LEGAL_SIRET" },
  { cle: "email", libelle: "Adresse de contact", variable: "NODE_OS_LEGAL_EMAIL" },
  { cle: "telephone", libelle: "Téléphone", variable: "NODE_OS_LEGAL_TELEPHONE" },
  {
    cle: "directeurPublication",
    libelle: "Directeur de la publication",
    variable: "NODE_OS_LEGAL_DIRECTEUR",
  },
];

export function champsManquants(): Array<{ libelle: string; variable: string }> {
  const id = identiteEditeur();
  return OBLIGATOIRES.filter((c) => !id[c.cle]).map((c) => ({
    libelle: c.libelle,
    variable: c.variable,
  }));
}

/**
 * Hébergeur. Vérifié au RIPE le 1er septembre 2026 : le serveur est en FRANCE,
 * ce qui compte — aucune donnée client ne quitte l'Union européenne du fait de
 * l'hébergement.
 */
export const HEBERGEUR = {
  denomination: env("NODE_OS_LEGAL_HEBERGEUR") || "Hostinger International Ltd.",
  adresse:
    env("NODE_OS_LEGAL_HEBERGEUR_ADRESSE") ||
    "Švitrigailos str. 34, LT-03230 Vilnius, Lituanie",
  site: env("NODE_OS_LEGAL_HEBERGEUR_SITE") || "https://www.hostinger.fr",
  paysServeurs: env("NODE_OS_LEGAL_HEBERGEUR_PAYS") || "France",
} as const;

/** Date de dernière révision des textes, affichée en tête de chaque page. */
export const DERNIERE_MISE_A_JOUR = "23 octobre 2026";

/** Les douze mois, pour relire la date ci-dessus sans la recopier. */
const MOIS_FR = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
] as const;

/**
 * `DERNIERE_MISE_A_JOUR`, en date exploitable par une machine.
 *
 * ── Pourquoi ne pas tenir deux constantes ───────────────────────────────────
 *
 * Le plan du site doit dire aux moteurs QUAND chaque page a changé
 * (`lastmod`). Les pages légales le savent déjà : c'est la date qu'elles
 * affichent, et un test force à l'avancer à chaque publication. Une seconde
 * constante au format ISO aurait dérivé de la première au premier oubli — ici,
 * la date affichée EST la date envoyée aux moteurs.
 *
 * Rend `null` si la phrase n'est pas reconnue : un plan de site sans date vaut
 * mieux qu'un plan de site qui en invente une.
 */
export function dateDeMiseAJourLegale(): Date | null {
  const m = /^(\d{1,2})(?:er)? ([a-zûé]+) (\d{4})$/.exec(DERNIERE_MISE_A_JOUR.trim());
  if (!m) return null;
  const mois = MOIS_FR.indexOf(m[2] as (typeof MOIS_FR)[number]);
  if (mois < 0) return null;
  const d = new Date(Date.UTC(Number(m[3]), mois, Number(m[1])));
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Sous-traitants au sens de l'article 28 du RGPD.
 *
 * ⚠️  Cette liste doit refléter la RÉALITÉ du logiciel, pas une intention. Elle
 *     est opposable : un client peut s'y fier pour son propre registre de
 *     traitements. Tout nouveau service tiers qui voit passer une donnée client
 *     s'ajoute ici AVANT d'être branché.
 */
export interface SousTraitant {
  nom: string;
  role: string;
  donnees: string;
  pays: string;
  /** Vrai si des données peuvent sortir de l'Union européenne. */
  horsUe: boolean;
  garantie?: string;
}

export const SOUS_TRAITANTS: SousTraitant[] = [
  {
    nom: "Hostinger International Ltd.",
    role: "Hébergement du serveur et de la base de données, et acheminement des e-mails de service (invitation, mot de passe oublié, facturation)",
    donnees:
      "L'ensemble des données du compte et des logiciels de gestion ; pour les e-mails de service, l'adresse du destinataire et le contenu du message",
    pays: "Serveurs en France (société lituanienne)",
    horsUe: false,
  },
  {
    nom: "Stripe Payments Europe, Ltd.",
    role: "Encaissement des abonnements",
    donnees: "Nom, adresse e-mail, coordonnées de facturation",
    pays: "Irlande",
    horsUe: true,
    garantie:
      "Clauses contractuelles types de la Commission européenne. NØDE OS ne reçoit ni ne stocke aucun numéro de carte : il est saisi directement chez Stripe.",
  },
  {
    nom: "Mistral AI",
    role: "Traitement des requêtes adressées aux assistants, et transcription des réunions enregistrées",
    donnees:
      "Le contenu des demandes formulées à un assistant, les documents que vous lui soumettez, et l'enregistrement audio des réunions que vous faites transcrire dans Sessions",
    pays: "France",
    horsUe: false,
    garantie:
      "Ces contenus ne servent à entraîner aucun modèle. Un enregistrement n'est transmis qu'après le consentement des participants, que le logiciel exige avant de démarrer.",
  },
  {
    // ⚠️  Inscrit le 15/10/2026, AVANT d'allumer le secours (`RECHERCHE_MISTRAL`).
    //     Il n'est atteint QUE lorsque les quatre moteurs de notre moteur libre
    //     refusent de répondre : en régime normal, rien ne lui parvient.
    //     Mesuré le 15/10 : les `favicon` des références rendues par le
    //     connecteur de Mistral pointent sur `imgs.search.brave.com` — c'est
    //     ainsi qu'on sait que Brave exécute la recherche.
    // 16/10/2026 : interrogé aussi EN DIRECT (`lib/web/recherche-brave.ts`), dès
    // que `BRAVE_SEARCH_API_KEY` est posée — c'est alors lui, et non Mistral,
    // qui reçoit la requête.
    nom: "Brave Software, Inc. (Brave Search)",
    role: "Exécute la recherche sur le web en dernier recours, directement ou lorsqu'elle est confiée à Mistral AI",
    donnees: "Les mots de la recherche, et rien d'autre",
    pays: "États-Unis",
    horsUe: true,
    garantie:
      "Clauses contractuelles types. La requête part de notre serveur, directement ou par Mistral AI : ni votre compte, ni votre navigateur, ni l'adresse IP de votre poste ne l'accompagnent.",
  },
  {
    nom: "Google Ireland Ltd.",
    role: "Mesure d'audience du site public si vous y consentez, connexion par compte Google lorsqu'elle est proposée, et recherche sur le web — interrogé par le moteur de recherche de NØDE OS, pour l'assistant de conversation, les études MarketSeek et les assistants qui cherchent des contacts",
    donnees:
      "Adresse e-mail et nom pour la connexion ; données de navigation pour la mesure ; les mots d'une recherche sur le web, et eux seuls, envoyés par notre serveur",
    pays: "Irlande, avec transferts vers les États-Unis",
    horsUe: true,
    garantie:
      "Data Privacy Framework et clauses contractuelles types. La mesure d'audience n'est activée qu'après votre consentement explicite, et peut être retirée à tout moment. Une recherche sur le web ne transmet ni compte, ni cookie, ni l'adresse IP de votre poste.",
  },
  // ── Recherche sur le web (relevé du 17/09/2026, revu le 14/10/2026) ───────
  //
  // Depuis le 14/10/2026, `lib/web-search.ts` passe par le moteur de recherche
  // LIBRE que NØDE OS héberge (SearXNG, `searxng/settings.yml`), qui interroge
  // quatre moteurs : Google, Bing, DuckDuckGo et Yahoo. Quand il ne répond pas,
  // DuckDuckGo et Yahoo sont interrogés directement. Pour l'assistant de
  // conversation, MarketSeek et les assistants qui cherchent des contacts sur le
  // web (Atelier, CRM, Marketing, Messagerie). La requête part de NOTRE serveur :
  // un moteur ne voit ni le navigateur, ni l'adresse IP, ni le compte de la
  // personne. Mais il voit les MOTS — et quelqu'un qui demande « que sait-on de
  // la société Dupont à Caen » y met un nom. D'où leur place ici.
  //
  // Depuis le 15/10/2026, un DERNIER secours existe quand ces quatre moteurs
  // refusent tous : le connecteur de Mistral (`lib/web/recherche-mistral.ts`),
  // qui exécute la recherche via Brave Search — inscrit juste au-dessus. Il est
  // éteint tant que `RECHERCHE_MISTRAL=1` n'est pas posé sur le serveur.
  //
  // ⚠️  Un moteur ajouté à `searxng/settings.yml` est un destinataire de plus :
  //     il entre ici, et dans la phrase de la politique de confidentialité.
  {
    // ⚠️  Inscrite le 17/09/2026, AVANT le premier raccordement d'un client.
    //     Rien ne lui parvient d'office : il faut qu'un Dirigeant relie son
    //     entreprise depuis Paramètres → Facturation électronique, et qu'il y
    //     consente sur l'écran de la plateforme elle-même.
    nom: "SUPER G SAS (service SUPER PDP)",
    role: "Plateforme agréée de facturation électronique : acheminement des factures émises, réception des factures des fournisseurs, suivi de leurs statuts. Uniquement pour les entreprises qui y ont relié leur espace",
    donnees:
      "Le contenu des factures transmises (identité et adresse du vendeur et de l'acheteur, SIREN, lignes, montants, TVA) et, pour relier le compte, l'adresse e-mail du Dirigeant et le SIREN de l'entreprise. Aucune donnée ne lui parvient tant que l'entreprise n'a pas relié son compte",
    pays: "France",
    horsUe: false,
    garantie:
      "Plateforme immatriculée par l'administration fiscale et certifiée ISO 27001. L'entreprise y détient son propre compte et peut retirer l'autorisation à tout moment depuis ses paramètres.",
  },
  {
    // ⚠️  Inscrite le 08/10/2026, AVANT le premier message. Rien ne lui parvient
    //     d'office : il faut que la fonction soit ouverte à l'espace
    //     (`WHATSAPP_ESPACES`), que le Dirigeant crée une invitation, et que la
    //     personne s'inscrive elle-même depuis son téléphone.
    //
    //     C'est NOTRE sous-traitant, pas un service que le client branche : les
    //     messages partent du numéro WhatsApp Business de NØDE OS, sous le
    //     contrat que NØDE OS a passé. Le nom de la société est celui que
    //     désignent les conditions de WhatsApp Business pour une entreprise
    //     européenne (relues le 08/10/2026) ; elles disent aussi que ses propres
    //     sous-traitants peuvent être aux États-Unis.
    nom: "WhatsApp Ireland Limited (groupe Meta)",
    role: "Acheminement, sur WhatsApp, des notifications que le Dirigeant fait adresser aux membres de son équipe qui s'y sont inscrits. Uniquement dans les espaces où cette fonction est ouverte",
    donnees:
      "Le numéro de téléphone de la personne inscrite, et le contenu de chaque notification : le nom de l'entreprise, la nature de l'événement, le nom du client ou de la piste, un montant, un lien. Ni adresse e-mail ni téléphone d'un client. Aucune donnée ne lui parvient tant que personne ne s'est inscrit",
    pays: "Irlande, avec des sous-traitants aux États-Unis",
    horsUe: true,
    garantie:
      "Conditions de traitement des données de WhatsApp Business, et leur avenant sur les transferts. Chaque personne s'inscrit elle-même, et se retire en répondant STOP : son numéro est alors effacé de NØDE OS.",
  },
  {
    // ⚠️  Inscrit le 12/10/2026, AVANT la mise en ligne de la carte du CRM.
    //
    //     Service public de l'État, interrogé sans compte, sans clé et sans
    //     contrat : ce sont ses conditions générales d'utilisation
    //     (cartes.gouv.fr/cgu) qui tiennent lieu de cadre. Relevé le même jour
    //     sur le service lui-même : ni les images de carte ni les réponses de
    //     géocodage ne déposent de cookie.
    //
    //     DEUX flux, qui ne partent pas du même endroit — et la page doit dire
    //     les deux : l'adresse d'une piste part de NOTRE serveur ; le fond de
    //     carte est chargé par le NAVIGATEUR de la personne, dont l'IGN voit
    //     donc l'adresse IP. « Le fond de carte », et non « les images » : depuis
    //     le 12/10/2026 ce sont des tracés, des polices et des pictogrammes —
    //     des images seulement sur un poste qui ne sait pas les dessiner.
    nom: "Institut national de l'information géographique et forestière (IGN) — Géoplateforme",
    role: "Carte du CRM : le fond de carte, et le placement des pistes à leur adresse. Uniquement quand quelqu'un ouvre la carte",
    donnees:
      "Pour placer une piste : son adresse postale (rue, code postal, ville), envoyée par notre serveur — sans le nom de la piste, sans celui de votre entreprise, sans votre adresse IP. Pour le fond de carte : votre navigateur le charge directement chez l'IGN, qui voit donc votre adresse IP et la zone que vous regardez",
    pays: "France",
    horsUe: false,
    garantie:
      "Établissement public de l'État ; service ouvert, sans compte ni cookie. NØDE OS ne garde d'une adresse placée que deux coordonnées et une empreinte — jamais l'adresse elle-même hors de votre CRM.",
  },
  {
    nom: "Duck Duck Go, Inc.",
    role: "Recherche sur le web — interrogé par le moteur de recherche de NØDE OS, et directement quand il ne répond pas — pour l'assistant de conversation, les études MarketSeek et les assistants qui cherchent des contacts (Atelier, CRM, Marketing, Messagerie)",
    donnees:
      "Les mots de la recherche, et eux seuls. Aucun identifiant de compte, aucun cookie, aucune adresse IP de votre poste : la requête part de notre serveur",
    pays: "États-Unis",
    horsUe: true,
    garantie:
      "Aucune donnée de compte n'est transmise. Évitez de faire chercher le nom d'une personne si vous ne souhaitez pas qu'il sorte de l'Union européenne.",
  },
  {
    nom: "Yahoo EMEA Limited",
    // ⚠️  PAS « en secours » : le moteur de NØDE OS l'interroge à CHAQUE
    //     recherche ; il ne l'est directement que quand ce moteur ne répond pas.
    role: "Recherche sur le web — interrogé par le moteur de recherche de NØDE OS, et directement quand il ne répond pas — pour l'assistant de conversation, les études MarketSeek et les assistants qui cherchent des contacts",
    donnees: "Les mots de la recherche, dans les mêmes conditions",
    pays: "Irlande, avec transferts vers les États-Unis",
    horsUe: true,
    garantie: "Clauses contractuelles types. Aucune donnée de compte n'est transmise.",
  },
  {
    nom: "Microsoft Ireland Operations Limited (Bing)",
    role: "Recherche sur le web, interrogé par le moteur de recherche de NØDE OS, pour l'assistant de conversation, les études MarketSeek et les assistants qui cherchent des contacts",
    donnees: "Les mots de la recherche, dans les mêmes conditions",
    pays: "Irlande, avec transferts vers les États-Unis",
    horsUe: true,
    garantie:
      "Microsoft est inscrit au Data Privacy Framework. Aucune donnée de compte n'est transmise. Évitez de faire chercher le nom d'une personne si vous ne souhaitez pas qu'il sorte de l'Union européenne.",
  },
];

/**
 * Services que le CLIENT branche lui-même.
 *
 * ⚠️  Ce ne sont PAS nos sous-traitants : nous ne les avons pas choisis, et
 *     aucune donnée ne leur parvient tant que le client ne les a pas connectés.
 *     Ils agissent alors sur SON instruction, avec le compte qu'IL détient chez
 *     eux. Les mêler à la liste ci-dessus ferait croire qu'ils reçoivent des
 *     données d'office ; les taire laisserait un client découvrir seul que ses
 *     messages transitent par un tiers. D'où une liste à part.
 *
 * Ne figurent ici que les connecteurs qui existent dans le produit (cf. la
 * mémoire des connecteurs) — y compris ceux qui ne sont encore ouverts qu'à
 * quelques espaces : une page opposable doit dire ce qui arrive à une donnée
 * AVANT que le premier client s'en serve. Google Drive et OneDrive
 * (depuis le 08/10/2026) n'y figurent que pour ce qui existe — le rangement
 * des devis et des factures, écrit le 07/10/2026 et fermé par défaut.
 * L'affichage des rendez-vous (écrit le même jour, fermé par défaut lui aussi)
 * y figure à part de l'agenda : c'est le seul connecteur qui LIT chez la
 * personne de façon répétée, et elle doit le lire ici avant de le demander.
 */
export const SERVICES_CONNECTES: Array<{ nom: string; usage: string }> = [
  {
    nom: "Votre fournisseur de messagerie (IMAP et SMTP)",
    usage:
      "Relève et envoi des e-mails depuis les boîtes que vous rattachez. Les messages de prospection du Growth Engine partent aussi par VOTRE boîte, jamais par la nôtre.",
  },
  {
    nom: "Votre agenda (Google Agenda, Outlook, Calendrier d'Apple ou autre)",
    usage:
      "Il relit le lien d'abonnement que vous lui donnez et y trouve vos échéances — intitulé, date, lien vers la fiche. Il les conserve selon ses propres règles. Le motif d'un congé ne lui est jamais transmis.",
  },
  {
    nom: "Microsoft Teams, Slack, Discord ou Google Chat",
    usage:
      "Envoi d'un message dans le salon ou le canal que le Dirigeant désigne : la nature de l'événement, le nom du client ou de la piste, un montant, un lien. Ni adresse e-mail, ni téléphone.",
  },
  {
    nom: "Votre compte Microsoft 365 (agenda Outlook) ou votre compte Google (Google Agenda)",
    usage:
      "Si vous le reliez : NØDE OS écrit vos échéances — intitulé, date, lien vers la fiche — dans un calendrier à part de votre agenda, et garde pour cela, chiffré, le jeton d'accès que Microsoft ou Google lui remet. Pour cela, il ne lit ni vos rendez-vous ni votre courrier ; chez Google, l'autorisation demandée ne couvre même que l'agenda qu'il a créé. Le motif d'un congé n'y est jamais écrit. Délier le compte détruit le jeton aussitôt, et le fait révoquer chez Google.",
  },
  {
    nom: "Votre compte Google ou Microsoft 365 (affichage de vos rendez-vous)",
    usage:
      "Si vous le demandez : NØDE OS lit, à chaque ouverture de votre accueil, l'intitulé, l'heure et le lieu de vos rendez-vous d'aujourd'hui et de demain dans votre agenda principal, et vous les affiche — à vous seul. Il n'en enregistre aucun, n'en transmet aucun à un assistant, et ne lit ni leur texte, ni leurs participants, ni leurs pièces jointes. Il garde pour cela, chiffré, le jeton d'accès que Google ou Microsoft lui remet, et la date de la dernière lecture. Retirer votre demande arrête la lecture aussitôt ; si votre compte ne servait qu'à cela, il est délié et son jeton détruit.",
  },
  {
    nom: "Votre boîte Microsoft 365 (envoi d'e-mails)",
    usage:
      "Si vous la reliez : NØDE OS remet à Microsoft, pour qu'il les envoie depuis votre adresse, les messages que vous lui demandez d'envoyer — destinataires, objet, texte, pièces jointes — et garde pour cela, chiffré, le jeton d'accès que Microsoft lui remet. Pour cela, il ne lit pas votre boîte : ni les messages reçus, ni vos contacts. Les messages envoyés figurent dans vos « Éléments envoyés », chez Microsoft, selon ses propres règles.",
  },
  {
    nom: "Votre boîte Microsoft 365 (réception de vos messages)",
    usage:
      "Si vous le demandez : NØDE OS lit votre boîte de réception chez Microsoft, toutes les cinq minutes, et copie dans sa messagerie — sur l'espace de votre entreprise — les messages reçus : expéditeur, destinataires, objet, texte, pièces jointes jusqu'à 10 Mo. Il n'y modifie, n'y déplace et n'y supprime rien, et ne lit ni vos autres dossiers ni vos contacts. Les messages copiés ne sont affichés qu'à vous, sauf la réponse à un devis ou à une facture envoyés depuis NØDE OS, qui figure aussi sur la fiche du document. Arrêter la réception cesse la lecture aussitôt ; les messages déjà copiés restent dans votre espace, comme ceux de toute boîte rattachée.",
  },
  {
    nom: "Votre compte Google ou Microsoft 365 (import de vos contacts)",
    usage:
      "Si vous le demandez : NØDE OS lit une fois votre carnet de contacts — le nom, l'organisation, la fonction, une adresse e-mail et un téléphone de chacun — et vous le présente, pour que vous cochiez ceux qui deviennent des pistes de votre CRM. Il ne conserve aucun jeton d'accès et n'écrit rien dans votre compte. Le carnet relu n'est visible que de vous ; il est effacé dès que vous avez fini, et au plus tard au bout de vingt-quatre heures.",
  },
  {
    nom: "Votre Google Drive ou votre OneDrive (rangement de vos documents)",
    usage:
      "Si le Dirigeant le met en place : NØDE OS dépose, dans un dossier du stockage qu'il a relié, le PDF des devis et des factures de vente validés — avec ce qu'ils contiennent, coordonnées de vos clients comprises — et garde pour cela, chiffré, le jeton d'accès que Google ou Microsoft lui remet. Il ne voit que ce dossier, n'y lit rien, n'y modifie rien et n'en supprime rien. Les fichiers déposés sont chez Google ou Microsoft, dans le compte du Dirigeant, selon leurs propres règles : arrêter le rangement n'en retire aucun. Chez Dropbox, dont le compte ne sert qu'à cela, retirer le rangement délie le compte : le jeton est détruit et l'accès révoqué.",
  },
  {
    nom: "Votre Google Drive ou votre OneDrive (lecture de vos dossiers par votre assistant)",
    usage:
      "Si vous le demandez : NØDE OS garde, chiffré, le jeton d'accès que Google ou Microsoft lui remet — une autorisation de lecture qui couvre tout votre stockage — et ne s'en sert que dans les dossiers que vous avez cochés. Quand vous le demandez à votre assistant, il y cherche des fichiers et en lit le contenu : le texte lu est transmis au modèle d'intelligence artificielle qui vous répond (un PDF lui est transmis tel quel, pour être lu) et reste dans votre conversation, jusqu'à sa suppression. Rien n'est écrit, modifié ni supprimé dans votre stockage, et aucun fichier n'est copié ailleurs que dans cette conversation. La liste de vos dossiers ouverts n'est visible que de vous. Refermer un dossier cesse toute lecture aussitôt ; tout refermer délie le compte s'il ne servait qu'à cela.",
  },
  {
    nom: "Votre outil d'automatisation (Zapier, Make, n8n ou autre)",
    usage:
      "Envoi, à l'adresse que le Dirigeant indique, des champs de la fiche concernée par l'événement — coordonnées de la piste ou du client comprises.",
  },
];

/**
 * Le pied de chaque facture de NØDE OS (18/10/2026).
 *
 * Une facture d'entrepreneur individuel porte la PERSONNE et la mention « EI »,
 * le SIRET, la mention de franchise, et — entre professionnels, ce que sont
 * nos clients — les pénalités de retard et l'indemnité de 40 € (art. L441-10
 * du Code de commerce). Le même texte est posé dans Stripe comme pied par
 * défaut (factures d'abonnement) ; les recharges de crédits le passent
 * elles-mêmes, ce qui REMPLACE le pied par défaut : d'où cette fonction, pour
 * qu'il n'y en ait qu'un.
 *
 * Ce qui n'est pas renseigné n'est pas imprimé : jamais d'exemple ni de
 * valeur inventée (voir `identiteEditeur`).
 */
export function piedDeFacture(id: IdentiteEditeur = identiteEditeur()): string {
  const siret = id.siret.replace(/\s/g, "");
  const siretLisible = /^\d{14}$/.test(siret)
    ? `${siret.slice(0, 3)} ${siret.slice(3, 6)} ${siret.slice(6, 9)} ${siret.slice(9)}`
    : siret;
  const identite = [
    id.responsable ? `${id.responsable}, entrepreneur individuel (EI)` : "",
    id.denomination,
    id.adresse.replace(/,\s*France$/i, ""),
    siretLisible ? `SIRET ${siretLisible}` : "",
  ].filter(Boolean);
  return [
    identite.length > 0 ? identite.join(" · ") : "",
    MENTION_FRANCHISE_TVA,
    "En cas de retard de paiement : pénalités au taux de trois fois le taux d'intérêt légal et indemnité forfaitaire de 40 € pour frais de recouvrement (art. L441-10 du Code de commerce). Pas d'escompte pour paiement anticipé.",
  ]
    .filter(Boolean)
    .join("\n");
}
