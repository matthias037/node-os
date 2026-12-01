/**
 * Consentement aux traceurs — le modèle, partagé serveur et navigateur.
 *
 * ── Les règles que ce fichier applique ──────────────────────────────────────
 *
 * 1. RIEN de non nécessaire ne se charge avant un choix. Pas de « consentement
 *    implicite » par la poursuite de la navigation : la CNIL l'a explicitement
 *    écarté.
 * 2. REFUSER doit être aussi simple qu'accepter. Deux boutons, même niveau,
 *    même poids visuel. Un « Tout accepter » vert face à un lien « paramétrer »
 *    gris est précisément ce qui a valu des sanctions.
 * 3. Aucune case pré-cochée pour ce qui exige un consentement.
 * 4. Le choix se RETIRE aussi facilement qu'il se donne — un lien permanent en
 *    pied de page, et une page dédiée.
 * 5. On conserve la PREUVE : version des catégories, date, et le détail du
 *    choix. Sans date ni version, un consentement ne prouve rien.
 *
 * ── Pourquoi un cookie et pas `localStorage` ────────────────────────────────
 *
 * Le serveur doit connaître le choix pour décider s'il injecte le script de
 * mesure. `localStorage` n'est pas envoyé au serveur : la page se rendrait sans
 * savoir, puis chargerait le script côté navigateur — c'est-à-dire un instant
 * de page où le tiers est déjà là. Le cookie évite ce trou.
 */

export const COOKIE_CONSENTEMENT = "nodeos_consentement";

/**
 * Version des CATÉGORIES, pas du texte. À incrémenter quand une finalité est
 * ajoutée ou change de nature : le choix passé ne vaut alors plus, et la
 * bannière doit se reposer. Corriger une faute d'orthographe ne la change pas.
 */
export const VERSION_CONSENTEMENT = 1;

/**
 * Six mois. La CNIL recommande de redemander à cette échéance plutôt que de
 * considérer un choix comme acquis indéfiniment.
 */
export const DUREE_CONSENTEMENT_JOURS = 182;

/** Les finalités soumises à choix. Les cookies nécessaires n'en sont pas. */
export type Finalite = "mesureInterne" | "mesureGoogle";

export interface Consentement {
  version: number;
  /** ISO 8601. Sert de preuve, et de point de départ des six mois. */
  date: string;
  choix: Record<Finalite, boolean>;
}

export interface DescriptionFinalite {
  cle: Finalite;
  titre: string;
  resume: string;
  detail: string;
  /**
   * Valeur par défaut AVANT tout choix.
   *
   * `mesureInterne` est à `true` : elle relève de l'exemption prévue par la
   * CNIL pour la mesure d'audience strictement interne — pas de tiers, pas de
   * recoupement entre sites, statistiques anonymes. L'exemption dispense du
   * consentement, PAS du droit de s'y opposer : elle reste désactivable.
   *
   * `mesureGoogle` est à `false`, sans exception : service tiers, transferts
   * hors Union européenne. Elle exige un acte positif.
   */
  defautAvantChoix: boolean;
  /** Vrai si la finalité ne peut pas être activée sans acte positif. */
  consentementRequis: boolean;
}

export const FINALITES: DescriptionFinalite[] = [
  {
    cle: "mesureInterne",
    titre: "Mesure d'audience interne",
    resume:
      "Compter les visites, savoir d'où elles arrivent, et à quelle étape de l'inscription les visiteurs s'arrêtent.",
    // ⚠️  Chaque phrase décrit ce que le code enregistre (`lib/admin/mesure`,
    //     `lib/audience/source`, `lib/audience/passages`, migrations 026, 071 et
    //     102). Un compteur de plus = une phrase de plus ICI, avant de l'écrire
    //     en base.
    detail:
      "Trois comptages, tous internes. Le premier compte les pages consultées, et combien de jours un même navigateur est revenu : un témoin ne garde que ce nombre et deux dates, la base que des totaux par jour, sans aucun identifiant de visiteur — il est impossible d'en extraire une personne, y compris pour nous. Le deuxième compte d'où les visites arrivent : le nom du site d'origine (« google », « linkedin », le domaine d'un annuaire) ou l'étiquette d'un lien que nous avons nous-mêmes diffusé — jamais la page d'où vous venez, ni les mots d'une recherche — là encore en totaux par jour. Le troisième retient jusqu'où vous êtes allé dans la création de compte, sous un identifiant aléatoire sans lien avec votre identité : l'écran atteint, si une adresse a été envoyée (pas laquelle) ou si un bouton Google ou Microsoft a été cliqué, et le site d'où vous étiez arrivé. Les refus rencontrés (« adresse déjà utilisée », « code incorrect »…) sont comptés par jour et par motif, sans rien qui les rattache à vous. Dans tous les cas : aucun nom, aucune adresse e-mail, aucune adresse IP conservés, rien de transmis à un tiers, et rien qui permette de vous suivre sur d'autres sites.",
    defautAvantChoix: true,
    consentementRequis: false,
  },
  {
    cle: "mesureGoogle",
    titre: "Mesure d'audience Google Analytics",
    resume: "Nombre de visites, pages consultées, provenance du trafic.",
    detail:
      "Google Analytics dépose des cookies permettant de compter les visites et d'analyser la navigation. L'adresse IP est tronquée avant enregistrement, et la publicité personnalisée est désactivée. Google étant une société américaine, des données peuvent être transférées hors de l'Union européenne. Ce traitement n'a lieu que si vous l'acceptez, et vous pouvez revenir sur ce choix à tout moment.",
    defautAvantChoix: false,
    consentementRequis: true,
  },
];

/** L'état appliqué tant qu'aucun choix n'a été exprimé. */
export function choixParDefaut(): Record<Finalite, boolean> {
  return FINALITES.reduce(
    (acc, f) => ({ ...acc, [f.cle]: f.defautAvantChoix }),
    {} as Record<Finalite, boolean>,
  );
}

/**
 * Lit un consentement depuis la valeur brute du cookie.
 *
 * Rend `null` — donc « aucun choix », donc la bannière s'affiche — dès que
 * quelque chose cloche : illisible, version dépassée, ou plus vieux que six
 * mois. Un doute se tranche TOUJOURS en faveur de redemander.
 */
export function lireConsentement(brut: string | undefined | null): Consentement | null {
  if (!brut) return null;
  try {
    const parse = JSON.parse(decodeURIComponent(brut)) as Partial<Consentement>;
    if (parse.version !== VERSION_CONSENTEMENT) return null;
    if (typeof parse.date !== "string") return null;

    const age = Date.now() - Date.parse(parse.date);
    if (!Number.isFinite(age) || age < 0) return null;
    if (age > DUREE_CONSENTEMENT_JOURS * 86_400_000) return null;

    const choix = choixParDefaut();
    for (const f of FINALITES) {
      const v = (parse.choix ?? {})[f.cle];
      // Une valeur absente ou non booléenne retombe sur le défaut, jamais sur
      // « activé » : un cookie tronqué ne doit pas valoir acceptation.
      choix[f.cle] = typeof v === "boolean" ? v : f.defautAvantChoix;
    }
    return { version: VERSION_CONSENTEMENT, date: parse.date, choix };
  } catch {
    return null;
  }
}

/** Sérialise pour le cookie. */
export function ecrireConsentement(choix: Record<Finalite, boolean>): string {
  const valeur: Consentement = {
    version: VERSION_CONSENTEMENT,
    date: new Date().toISOString(),
    choix,
  };
  return encodeURIComponent(JSON.stringify(valeur));
}

/** Cookies réellement posés, par finalité. Sert la page « Cookies ». */
export interface CookieDecrit {
  nom: string;
  emetteur: string;
  role: string;
  duree: string;
}

export const COOKIES_NECESSAIRES: CookieDecrit[] = [
  {
    nom: "sid",
    emetteur: "NØDE OS",
    role: "Maintient votre session ouverte. Sans lui, il faudrait se reconnecter à chaque page.",
    duree: "Durée de la session",
  },
  {
    nom: "user_id, full_name, system_user",
    emetteur: "NØDE OS",
    role: "Affichent votre nom et vos droits sans interroger le serveur à chaque écran.",
    duree: "Durée de la session",
  },
  {
    nom: "nodeos_csrf",
    emetteur: "NØDE OS",
    role: "Protège contre l'envoi de formulaires falsifiés depuis un autre site.",
    duree: "Durée de la session",
  },
  {
    nom: "nodeos_oauth_state",
    emetteur: "NØDE OS",
    role: "Sécurise la connexion par compte Google en vérifiant que le retour est bien le vôtre.",
    duree: "10 minutes",
  },
  {
    nom: "nodeos_onboarding",
    emetteur: "NØDE OS",
    role: "Conserve votre configuration en cours pendant la création du compte.",
    duree: "1 heure",
  },
  {
    // Le compte NØDE CAD : posé quand le code reçu par e-mail est recopié sur
    // /cad, envoyé aux seuls chemins /cad… (`lib/node-cad/compte`).
    nom: "nodeos_cad",
    emetteur: "NØDE OS",
    role: "Retient que votre adresse a été confirmée sur la page de NØDE CAD, pour ouvrir le téléchargement sans redemander de code.",
    duree: "1 an",
  },
  {
    // Posé quand votre adresse vient d'être prouvée (code recopié, ou retour
    // de Google ou de Microsoft) : `lib/auth/porteur-preuve`.
    nom: "nodeos_preuve",
    emetteur: "NØDE OS",
    role: "Atteste que c'est bien dans ce navigateur que votre adresse a été vérifiée, pour que personne d'autre ne puisse créer l'espace à votre place.",
    duree: "1 heure",
  },
  {
    nom: COOKIE_CONSENTEMENT,
    emetteur: "NØDE OS",
    role: "Retient précisément ce que vous avez accepté ou refusé sur cette page.",
    duree: `${DUREE_CONSENTEMENT_JOURS} jours`,
  },
];

export const COOKIES_PAR_FINALITE: Record<Finalite, CookieDecrit[]> = {
  mesureInterne: [
    {
      nom: "nodeos_vu",
      emetteur: "NØDE OS",
      role: "Porte une DATE, pas un identifiant : il indique « déjà compté aujourd'hui », afin qu'un visiteur qui lit cinq pages compte pour une visite et non cinq. Il ne permet de reconnaître personne, ni ici ni ailleurs.",
      duree: "24 heures",
    },
    {
      // Migration 102 (29/10/2026) : visiteurs différents et visiteurs qui
      // reviennent. Treize mois depuis le PREMIER passage, jamais prolongés.
      nom: "nodeos_passages",
      emetteur: "NØDE OS",
      role: "Porte un NOMBRE et deux dates, pas un identifiant : combien de jours ce navigateur est venu, le dernier et le premier. Il sert à distinguer les visiteurs différents des visites, et ceux qui reviennent. Des milliers de navigateurs portent la même valeur : il ne permet de reconnaître personne, ni ici ni ailleurs.",
      duree: "13 mois après la première visite, sans prolongation",
    },
    {
      // Gardé par l'ONGLET (`sessionStorage`), pas par un cookie : il disparaît
      // quand on le ferme. « 30 jours » figurait ici jusqu'au 11/10/2026 — la
      // durée de conservation des lignes en base, pas celle de ce traceur.
      nom: "nodeos_parcours",
      emetteur: "NØDE OS",
      role: "Identifiant aléatoire, sans lien avec votre identité, qui permet de compter les abandons par étape d'inscription.",
      duree: "Jusqu'à la fermeture de l'onglet",
    },
    {
      nom: "nodeos_source",
      emetteur: "NØDE OS",
      role: "Retient le nom du site d'où vous êtes arrivé, ou l'étiquette du lien suivi, pour savoir quel canal amène des inscriptions. Ni la page d'origine, ni une recherche.",
      duree: "Jusqu'à la fermeture de l'onglet",
    },
    {
      nom: "nodeos_interne",
      emetteur: "NØDE OS",
      role: "Posé sur les seuls appareils de l'éditeur : il retire nos propres visites de la mesure. Vous ne l'avez pas, sauf à ouvrir une page avec « ?interne=1 ».",
      duree: "Jusqu'à son retrait",
    },
  ],
  mesureGoogle: [
    {
      nom: "_ga",
      emetteur: "Google",
      role: "Distingue les visiteurs les uns des autres.",
      duree: "13 mois",
    },
    {
      nom: "_ga_<identifiant>",
      emetteur: "Google",
      role: "Conserve l'état de la session de mesure.",
      duree: "13 mois",
    },
  ],
};
