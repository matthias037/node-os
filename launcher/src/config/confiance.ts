import { PARCOURS_IA } from "@/config/courses";

/**
 * Contenu de la page « Confiance et conformité » (`/confiance`).
 *
 * ── La même règle que la vitrine, en plus stricte ───────────────────────────
 *
 * Cette page parle de droit : RGPD, règlement européen sur l'intelligence
 * artificielle. Chaque phrase doit pouvoir être pointée dans le code, dans une
 * page légale du site, ou dans un réglage mesuré sur le serveur — et porter,
 * quand c'est possible, le lien vers la page qui l'atteste. Une affirmation
 * de conformité fausse est pire qu'une fonction absente : elle engage.
 *
 * Inventaire du 08/09/2026, où deux affirmations de la vitrine ont été
 * corrigées : le bouclier ne masque pas le SIRET (e-mails, téléphones, IBAN,
 * clés d'API — `lib/privacy/pii.ts`), et seules les réponses des agents métier
 * portent un marqueur « généré par IA » (`agents/base_agent.py`) — pas encore
 * celles de la conversation, des comptes rendus ni des études.
 */

// ═══════════════════════════════════════════════════════════════════════════
// Vos outils — les connecteurs, et leur état réel
// ═══════════════════════════════════════════════════════════════════════════

/**
 * ── « À l'essai », et pourquoi cet état existe ─────────────────────────────
 *
 * Entre « en service » et « en préparation », il manquait le mot pour ce qui
 * est LIVRÉ dans le produit mais que nous n'avons pas encore vu fonctionner
 * chez un client. Le dire « en service » serait répéter la faute de l'ancien
 * écran des connecteurs — sept cartes annoncées, aucune qui pouvait marcher ;
 * le dire « en préparation » serait faux dans l'autre sens, puisque le bouton
 * existe. Une entrée quitte cet état le jour où on l'a vue tourner pour de vrai.
 */
export type EtatConnecteur = "tourne" | "essai" | "bientot" | "absent";

export interface Connecteur {
  nom: string;
  etat: EtatConnecteur;
  texte: string;
}

export const CONNECTEURS: Connecteur[] = [
  {
    nom: "Votre messagerie",
    etat: "tourne",
    texte:
      "Gmail et Google Workspace (par mot de passe d'application), OVHcloud, Gandi, IONOS, Infomaniak, ou vos propres serveurs IMAP et SMTP. La connexion est testée chez votre hébergeur avant d'être enregistrée. Le mot de passe s'arrête chez Frappe, chiffré : il n'entre jamais dans notre base.",
  },
  {
    nom: "Connexion par compte Google ou Microsoft",
    etat: "tourne",
    texte:
      "Comptes professionnels. Aucun mot de passe confié : le fournisseur confirme votre identité, nous ouvrons la session. Microsoft n'accepte que les comptes d'entreprise, par choix — l'adresse d'un compte personnel n'y est pas garantie vérifiée.",
  },
  {
    nom: "Votre agenda",
    etat: "tourne",
    texte:
      "Vos relances, vos tâches et vos congés dans Google Agenda, Outlook ou le Calendrier d'Apple, par abonnement à un lien privé que chacun crée et peut renouveler. Dans un seul sens, de NØDE OS vers l'agenda, et au rythme où celui-ci relit le lien — parfois une fois par jour chez Google. Le motif d'un congé n'y est jamais écrit.",
  },
  {
    nom: "Slack, Discord, Google Chat",
    etat: "tourne",
    texte:
      "Un message dans le salon de votre choix quand une piste arrive, qu'une affaire est gagnée, qu'un paiement est reçu — dans les deux minutes. Un salon n'est enregistré que s'il a reçu son message d'essai, et il ne reçoit ni adresse e-mail ni téléphone. Seul le Dirigeant peut le relier.",
  },
  {
    nom: "Microsoft Teams",
    etat: "essai",
    texte:
      "Le même message, dans le canal Teams de votre choix. Microsoft accepte un envoi sans dire s'il l'a publié : un canal Teams n'est donc enregistré que si vous confirmez avoir vu arriver le message d'essai. Livré, et pas encore éprouvé chez un client — c'est pourquoi il est écrit « à l'essai ».",
  },
  {
    nom: "Zapier, Make, n8n",
    etat: "tourne",
    texte:
      "Les données de l'événement, envoyées et signées à l'adresse de votre outil d'automatisation : de là, un tableur, une comptabilité, un SMS. L'adresse est chiffrée chez nous, et l'envoi est retenté pendant une journée si votre outil ne répond pas.",
  },
  {
    nom: "Reprise de vos données",
    etat: "tourne",
    texte:
      "Un export Excel, CSV, PDF, SQL ou texte de vos clients, articles ou salariés : l'assistant propose les fiches, vous relisez, vous validez. Rien n'est écrit sans votre accord.",
  },
  {
    nom: "Votre Google Agenda, par votre compte Google",
    etat: "bientot",
    texte:
      "Vos échéances écrites dans un agenda à part de votre compte Google et tenues à jour toutes les cinq minutes, au lieu d'attendre que Google relise un lien. L'autorisation demandée ne couvre que l'agenda que NØDE OS crée lui-même : il ne peut pas lire les vôtres. Écrit, mais pas encore éprouvé sur un vrai compte, et Google doit encore valider l'application : il n'est donc pas ouvert. En attendant, l'abonnement d'agenda ci-dessus fonctionne avec Google Agenda.",
  },
  {
    nom: "Vos contacts Google ou Outlook, ajoutés à vos pistes",
    etat: "bientot",
    texte:
      "Une lecture unique de votre carnet, à votre demande : vous cochez les contacts qui deviennent des pistes ; les autres sont effacés dès que vous avez fini, au plus tard au bout de vingt-quatre heures, et NØDE OS ne garde aucun accès à votre compte. Écrit, mais pas encore éprouvé sur un vrai carnet : ce n'est donc pas ouvert. En attendant, vos contacts se reprennent par fichier.",
  },
  {
    nom: "Vos devis et vos factures, rangés dans Google Drive ou OneDrive",
    etat: "bientot",
    texte:
      "Le PDF de chaque devis et de chaque facture validés, déposé tout seul dans un dossier de votre Google Drive ou de votre OneDrive, à la demande du Dirigeant. NØDE OS n'y voit que ce dossier, et n'y fait que déposer : il ne lit, ne modifie et ne supprime aucun fichier. Écrit, mais pas encore éprouvé sur un vrai compte : ce n'est donc pas ouvert. En attendant, chaque document se télécharge en PDF depuis sa fiche.",
  },
  {
    nom: "Vos rendez-vous, affichés dans NØDE OS",
    etat: "bientot",
    texte:
      "Vos rendez-vous d'aujourd'hui et de demain, lus dans votre Google Agenda ou votre agenda Outlook et affichés sur votre accueil — à votre demande seulement, et à vous seul. Rien n'en est enregistré, un rendez-vous marqué « privé » s'affiche sans son intitulé, et aucun assistant n'y a accès. Écrit, mais pas encore éprouvé sur de vrais agendas, et Google doit encore valider l'application pour cette autorisation : ce n'est donc pas ouvert. La mise à jour de vos échéances, elle, ne lit aucun de vos rendez-vous.",
  },
  {
    nom: "Votre agenda Outlook, par votre compte Microsoft 365",
    etat: "bientot",
    texte:
      "Vos échéances écrites dans un calendrier à part de votre Outlook et tenues à jour toutes les cinq minutes, au lieu d'attendre qu'Outlook relise un lien. Écrit, mais pas encore éprouvé sur un vrai compte : il n'est donc pas ouvert. Microsoft exigera que l'administrateur de votre Microsoft 365 approuve NØDE OS une fois pour l'entreprise. En attendant, l'abonnement d'agenda ci-dessus fonctionne avec Outlook.",
  },
  {
    nom: "Messagerie Microsoft 365 et Outlook",
    etat: "bientot",
    texte:
      "Microsoft n'accepte plus de mot de passe pour ses boîtes : envoyer vos devis, vos factures et vos relances depuis votre adresse Microsoft 365 passe par votre compte Microsoft — et, si vous le demandez, vos messages reçus sont copiés dans NØDE OS, sans rien changer dans Outlook. C'est écrit, mais pas encore éprouvé sur une vraie boîte : ce n'est donc pas ouvert. L'un comme l'autre demandera l'accord de l'administrateur de votre Microsoft 365. D'ici là, le produit vous dit à la saisie qu'un mot de passe serait refusé, plutôt que de vous laisser essayer.",
  },
  {
    nom: "WhatsApp, pour prévenir votre équipe",
    etat: "bientot",
    texte:
      "Ce qui s'annonce dans vos salons arrive aussi sur le téléphone de qui le demande : une nouvelle piste, une affaire gagnée, un paiement reçu. Chacun s'inscrit lui-même, depuis son téléphone, et en sort en répondant STOP — son numéro est alors effacé. Écrit, mais pas encore éprouvé sur de vrais téléphones : nous l'ouvrons dès qu'il a tenu.",
  },
  {
    nom: "WhatsApp, pour écrire à vos clients",
    etat: "bientot",
    texte:
      "Qu'un message parte tout seul vers vos clients, depuis votre propre numéro, exige que Meta habilite NØDE OS à gérer le compte WhatsApp d'autres entreprises. Ce n'est pas fait. En attendant, le bouton « WhatsApp » d'une fiche ouvre la conversation : c'est vous qui écrivez.",
  },
  // ⚠️  Jusqu'au 10/10/2026 : « absent — aucun assistant ne lit vos dossiers,
  //     chez qui que ce soit ». La lecture s'écrit désormais (`lib/dossiers/`),
  //     pour Google Drive et OneDrive, dans les dossiers que la personne coche.
  //     Écrite, et fermée : ni « en service », ni « à l'essai ».
  {
    nom: "Vos dossiers, lus par votre assistant",
    etat: "bientot",
    texte:
      "Votre assistant cherche et lit dans les dossiers de votre Google Drive ou de votre OneDrive que vous cochez — dans ceux-là seulement, à votre demande, sans rien y écrire. Chacun ouvre les siens : le Dirigeant ne voit pas ceux d'un salarié. Google et Microsoft, eux, accordent la lecture de tout le stockage : c'est NØDE OS qui s'en tient aux dossiers cochés, et c'est dit avant de relier. Écrit, mais pas encore éprouvé sur un vrai compte, et Google doit encore valider l'application pour cette autorisation : ce n'est donc pas ouvert. En attendant, un assistant lit le fichier que vous joignez à la conversation.",
  },
  {
    nom: "Banque, boutique en ligne, caisse",
    etat: "absent",
    texte:
      "N'existent pas aujourd'hui. La reprise de l'existant se fait par fichiers, et l'export comptable au format FEC part chez votre expert-comptable.",
  },
];

// ═══════════════════════════════════════════════════════════════════════════
// Vos données — le RGPD, engagement par engagement
// ═══════════════════════════════════════════════════════════════════════════

export interface Preuve {
  href: string;
  libelle: string;
}

export interface Engagement {
  titre: string;
  texte: string;
  /** La page du site qui l'atteste. Sans lien, c'est du code : on le dit. */
  preuve?: Preuve;
}

export const RGPD: Engagement[] = [
  {
    titre: "Hébergé en France, une base par entreprise",
    texte:
      "Serveurs situés en France, chez Hostinger. Chaque entreprise cliente a sa propre base de données, isolée des autres par trois barrières indépendantes : son nom de domaine, sa base applicative, et un cloisonnement appliqué par le moteur de base de données lui-même.",
    preuve: { href: "/mentions-legales", libelle: "L'hébergeur, dans les mentions légales" },
  },
  {
    titre: "Nos sous-traitants sont nommés, avec leur pays",
    texte:
      "Hostinger (hébergement, serveurs en France), Stripe (encaissement, Irlande), Mistral AI (assistants, France), Google Ireland (connexion par compte Google, et mesure d'audience si vous y consentez). Leur rôle et les données qu'ils voient sont publics : vous pouvez les reporter tels quels dans votre registre de traitements.",
    preuve: { href: "/sous-traitants", libelle: "La liste des sous-traitants" },
  },
  {
    titre: "Ce qui est collecté, pourquoi, et combien de temps",
    texte:
      "Un tableau par donnée : finalité, base légale, durée. Le journal d'accès est gardé trente jours, vos conversations avec les assistants trente jours après leur dernier message — sauf si vous les épinglez —, les coordonnées de facturation dix ans parce que le code de commerce l'impose. L'usage des écrans est compté par entreprise et par jour — jamais par personne.",
    preuve: { href: "/politique-confidentialite", libelle: "Le tableau, dans la politique de confidentialité" },
  },
  {
    titre: "Rien n'est déposé sans votre accord",
    texte:
      "Le bandeau propose d'accepter ou de refuser, aussi simplement l'un que l'autre, et un lien « Gérer les cookies » reste en pied de chaque page pour changer d'avis. Le comptage de fréquentation maison n'enregistre aucun identifiant : il relève de l'exemption de consentement, et vous pouvez tout de même vous y opposer.",
    preuve: { href: "/cookies", libelle: "La page cookies" },
  },
  {
    titre: "Vos droits, sous un mois",
    texte:
      "Accès, rectification, effacement, limitation, opposition, portabilité. Pour les données de votre compte, un e-mail à l'éditeur suffit. Pour celles saisies dans les logiciels, c'est votre entreprise qui décide, et nous l'assistons. En cas de désaccord, la CNIL.",
    preuve: { href: "/politique-confidentialite", libelle: "Vos droits, et à qui écrire" },
  },
  {
    titre: "Vos données restent vôtres",
    texte:
      "Exportables à tout moment dans un format ouvert. À la fin d'un abonnement, rien n'est effacé : l'espace se met en pause et vos données y restent. Si vous fermez votre espace, l'accès est coupé aussitôt, et l'archive technique comme les sauvegardes sont détruites sous quatre-vingt-dix jours. Jamais vendues, jamais cédées à un annonceur, jamais utilisées pour entraîner un modèle.",
    preuve: { href: "/conditions-generales", libelle: "Données et fin de contrat, dans les conditions générales" },
  },
  {
    titre: "Les données personnelles sont masquées avant l'IA",
    texte:
      "Adresses e-mail, numéros de téléphone, IBAN et clés d'API sont remplacés par des jetons avant que la demande ne parte chez le fournisseur, puis restitués dans la réponse. En cas de doute, l'envoi est refusé plutôt que tenté. Les noms de personnes ne sont pas masqués, et l'audio d'une séance part tel quel : c'est pourquoi l'enregistrement exige le consentement.",
  },
  {
    titre: "Aucun enregistrement sans consentement",
    texte:
      "Une réunion, un entretien ou un audit ne s'enregistre qu'une fois la case cochée attestant que les participants ont été informés — elle bloque tant qu'elle ne l'est pas. Chaque séance tient un journal de ses accès, et le dirigeant règle, par type de séance, qui peut la lire.",
    preuve: { href: "/politique-confidentialite", libelle: "Intelligence artificielle, dans la politique" },
  },
  {
    titre: "Le pointage sans biométrie",
    texte:
      "La borne fonctionne par code de deux à six chiffres, jamais par empreinte ni par visage — le règlement type de la CNIL ne le permet pas dans ce cadre. Et la borne ne sait que pointer : aucun écran, aucune lecture de données depuis ce poste.",
  },
  {
    titre: "La prospection reste entre professionnels",
    texte:
      "Les séquences de relance n'écrivent qu'aux relations que vous avez déjà — pistes, affaires, devis, clients — depuis votre propre messagerie, avec un lien « ne plus recevoir » dans chaque message. Jamais de liste achetée. Notre lettre d'information demande un consentement distinct et se quitte en un clic, sans compte.",
    preuve: { href: "/newsletter/desinscription", libelle: "La désinscription, sans compte" },
  },
  {
    titre: "Sécurité",
    texte:
      "Échanges chiffrés par TLS, mots de passe hachés, secrets des connecteurs chiffrés au repos — et refusés si le chiffrement ne peut pas être garanti. Une seule session par compte. L'accès se règle écran par écran, personne par personne. Sauvegardes quotidiennes des deux bases, conservées quatorze jours, avec une procédure de restauration vérifiée.",
    preuve: { href: "/politique-confidentialite", libelle: "Sécurité, dans la politique" },
  },
  {
    titre: "En cas de violation de données",
    texte:
      "Si elle est susceptible d'engendrer un risque pour vos droits, la CNIL est notifiée dans les soixante-douze heures, et vous êtes informé sans délai lorsque le risque est élevé. Toute modification substantielle de la politique vous est notifiée trente jours avant, avec le droit de résilier sans frais.",
    preuve: { href: "/politique-confidentialite", libelle: "L'engagement, dans la politique" },
  },
];

// ═══════════════════════════════════════════════════════════════════════════
// L'intelligence artificielle — le règlement européen (AI Act), point par point
// ═══════════════════════════════════════════════════════════════════════════

export interface PointIaAct {
  /** La référence dans le règlement (UE) 2024/1689. */
  article: string;
  titre: string;
  texte: string;
}

export const IA_ACT: PointIaAct[] = [
  {
    article: "Article 4",
    titre: "Maîtrise de l'IA : vos équipes formées, dans le logiciel",
    texte: `Le règlement demande, depuis le 2 février 2025, que les personnes qui utilisent un système d'IA en aient une maîtrise suffisante. ${PARCOURS_IA.length} formations sont intégrées à NØDE OS, de la théorie à la pratique — ${PARCOURS_IA.map((c) => `« ${c.title} »`).join(", ")} —, chacune close par un examen. Elles s'adressent au dirigeant comme aux salariés.`,
  },
  {
    article: "Article 5",
    titre: "Aucune pratique interdite",
    texte:
      "Pas de reconnaissance des émotions au travail, pas de catégorisation biométrique, pas de notation des personnes. La borne de pointage fonctionne par code, sans empreinte ni visage. Ces pratiques sont interdites depuis le 2 février 2025 ; NØDE OS n'en contient aucune.",
  },
  {
    article: "Article 50",
    titre: "Transparence : on sait quand c'est l'IA",
    texte:
      "Chaque écran d'intelligence artificielle est nommé comme tel — Conversation IA, Sessions IA, l'assistant de chaque logiciel — et l'assistant se présente pour ce qu'il est. Les réponses des agents métier portent un marqueur lisible par machine (« ai_generated », avec le nom du système). Ce qui reste à faire, et nous le disons : porter ce même marqueur sur les sorties de la conversation, des comptes rendus et des études.",
  },
  {
    article: "Annexe III",
    titre: "Aucune décision sur une personne",
    texte:
      "Le règlement classe à haut risque l'IA qui décide d'un recrutement, évalue un salarié ou conditionne l'accès à un service essentiel. NØDE OS ne décide de rien : l'IA propose, vous confirmez. Elle n'évalue, ne note ni ne classe personne ; un compte rendu d'entretien cite ce qui a été dit, il ne juge pas. Si vous utilisiez ces outils pour de telles décisions, c'est votre usage qui deviendrait à haut risque — et le règlement vous en ferait le déployeur responsable.",
  },
  {
    article: "Article 14, par principe",
    titre: "Le contrôle humain, écrit dans le produit",
    texte:
      "Dans l'atelier, ce qui est réversible part seul ; ce qui ne l'est pas — un envoi, un document qui porte un montant — attend votre clic. Une automatisation s'exécute avec les droits de la personne qui l'a créée, jamais plus, avec un plafond de crédits par jour, et se met en pause en l'expliquant plutôt que d'échouer en silence. Les demandes destructrices sont interceptées avant d'atteindre le modèle.",
  },
  {
    article: "Article 12, par principe",
    titre: "Traçabilité",
    texte:
      "Le coût de chaque demande est affiché avant qu'elle parte, et la consommation est visible par personne. Chaque décision d'un compte rendu porte la citation exacte, vérifiée dans la transcription — une citation introuvable est dite introuvable. Chaque séance tient un journal de ses accès. Les assistants ont pour consigne de ne jamais produire un chiffre plausible : sans la donnée, ils disent qu'ils ne l'ont pas.",
  },
  {
    article: "Le modèle",
    titre: "Mistral AI, déclaré, en Europe",
    texte:
      "Vos demandes sont traitées par Mistral AI, société française inscrite dans notre registre de sous-traitants, sur des serveurs de l'Union européenne. Elles ne servent à entraîner aucun modèle. Les données personnelles y sont masquées avant l'envoi.",
  },
];

/** La réserve, affichée en clair : cette page décrit un logiciel, pas un avis juridique. */
export const IA_ACT_RESERVE =
  "Cette page décrit ce que fait le logiciel, pièce par pièce, et où le vérifier. Ce n'est pas un avis juridique : l'usage que vous faites de l'intelligence artificielle relève de vous, en tant que déployeur au sens du règlement. Le règlement (UE) 2024/1689 s'applique par étapes — pratiques interdites et maîtrise de l'IA depuis le 2 février 2025, modèles à usage général depuis le 2 août 2025, systèmes à haut risque de l'annexe III depuis le 2 août 2026.";
