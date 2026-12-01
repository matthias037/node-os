/**
 * Définition des forfaits — SOURCE DE VÉRITÉ CÔTÉ SERVEUR.
 *
 * ── Ce que ce module remplace ────────────────────────────────────────────────
 *
 * Avant, le forfait et ses droits étaient décidés par le client : le `plan`
 * arrivait dans le corps de la requête d'inscription (ou dans `?plan=` de l'URL),
 * `userPlan` était envoyé par l'interface à l'API des rôles, et le hub des
 * applications affichait tout à tout le monde. Il suffisait d'un `curl` pour
 * s'attribuer Enterprise et 50 000 crédits.
 *
 * Désormais : le forfait d'un tenant est une colonne en base, écrite uniquement
 * par le webhook Stripe (ou par un `enterprise` posé à la main), et chaque
 * endpoint interroge CE module pour savoir ce qui est permis.
 *
 * ⚠️  Aucune valeur d'ici ne doit être recalculée depuis une entrée client.
 */

/**
 * Les forfaits.
 *
 * ── Depuis le 16/10/2026 ────────────────────────────────────────────────────
 *
 * Décision de Matthias : plus de forfait gratuit pour les NOUVEAUX clients.
 *
 *   • `en_attente` — un espace qui n'a pas (ou plus) d'abonnement. Il n'ouvre
 *     AUCUN logiciel, ne reçoit aucun crédit : c'est l'état d'un nouvel inscrit
 *     avant son premier paiement, et celui d'un client dont l'abonnement a
 *     pris fin. Les rôles Frappe suivent (aucun), le blocage tient donc aussi
 *     hors de nos écrans ;
 *   • `essentiel` — le socle payant : 24,90 € par mois POUR L'ENTREPRISE
 *     (10 € jusqu'au 18/10/2026), le premier mois à 1 € ;
 *   • `freemium` — n'est plus proposé. Il reste pour les entreprises inscrites
 *     avant le 16/10/2026, qui le gardent gratuitement (`gratuit_garanti`,
 *     migration 083) : « les entreprises déjà là ne changent pas ».
 */
export type PlanId = "en_attente" | "freemium" | "essentiel" | "starter" | "pro_business" | "enterprise";

/** Fonctionnalités soumises au forfait, telles que vérifiées côté serveur. */
export type FeatureId =
  | "conversation" // Conversation IA (tous forfaits)
  | "crm"
  | "mail"
  | "erp"
  | "rh"
  | "gantt"
  | "sessions"
  | "marketseek"
  | "autopilot"
  | "growth"
  | "discussions" // Salons d'équipe en temps réel (dès Starter)
  | "max_effort"
  | "documents" // Documents d'entreprise lus par les assistants (Pro Business)
  | "byok";

export interface PlanDefinition {
  id: PlanId;
  labelFr: string;
  /** Crédits attribués CHAQUE MOIS, quelle que soit la périodicité de paiement. */
  monthlyCredits: number;
  /** Sièges actifs maximum, Dirigeant inclus. */
  maxSeats: number;
  /**
   * Prix mensuels PAR TRANCHES de places, en centimes (voir `GRILLES`).
   * `null` = sur devis. Freemium : une tranche unique à 0.
   */
  tranches: readonly Tranche[] | null;
  features: readonly FeatureId[];
  /** Vendu au mois seulement : pas de prix annuel (Essentiel, dont le premier mois est à 1 €). */
  mensuelSeulement?: boolean;
}

/**
 * Périodicité de paiement.
 *
 * ⚠️  Elle ne change RIEN aux droits : mêmes logiciels, mêmes sièges, mêmes
 *     crédits mensuels. Elle ne change que le rythme de facturation et le prix.
 */
export type BillingInterval = "month" | "year";

export function isBillingInterval(value: unknown): value is BillingInterval {
  return value === "month" || value === "year";
}

/**
 * L'engagement annuel : DEUX MOIS OFFERTS.
 *
 * ── Pourquoi deux mois, et pas 10 % ni 30 % ─────────────────────────────────
 *
 * « Deux mois offerts » est la formule que toute PME française reconnaît sans
 * calculer : on paie dix mois, on en profite douze. Elle se dit en une phrase,
 * elle se vérifie de tête, et elle tombe sur des montants ronds — 350 € et
 * 690 € par siège et par an — là où un « −20 % » donnerait 278,40 € et
 * 662,40 €, deux nombres que personne ne retient.
 *
 * ── Pourquoi pas davantage ──────────────────────────────────────────────────
 *
 * Une remise plus forte sur un produit récent, sans historique de clients,
 * signale un prix de départ gonflé plutôt qu'un avantage. Et elle se paierait
 * sur la seule ressource qui manque à un éditeur qui démarre : la trésorerie
 * par client et par an.
 *
 * ⚠️  Ce nombre est la SOURCE : le prix annuel s'en déduit, l'affichage de la
 *     remise aussi, et `scripts/stripe-setup.mjs` refuse de tourner si le
 *     catalogue Stripe en diverge. Le changer ici change tout — y compris ce
 *     qu'un client paie. Les abonnements DÉJÀ souscrits gardent leur prix
 *     Stripe : la modification ne vaut que pour les suivants.
 */
export const MOIS_OFFERTS_ANNUEL = 2;
const MOIS_FACTURES_ANNUEL = 12 - MOIS_OFFERTS_ANNUEL;

// ═══════════════════════════════════════════════════════════════════════════
// Les prix dégressifs (29/09/2026)
// ═══════════════════════════════════════════════════════════════════════════
//
// Décision de Matthias : plus l'équipe est grande, moins chaque personne coûte ;
// une personne seule paie un peu plus qu'avant. Grille « équilibrée » retenue :
// une équipe de 3 paie exactement ce qu'elle payait avec le prix unique de 35 €
// (105 € par mois en Starter), une équipe de 20 paie 23 % de moins en Pro.
//
// ── Par TRANCHES, jamais par paliers ────────────────────────────────────────
//
// Par paliers (« volume » chez Stripe), TOUTES les places prendraient le prix du
// palier atteint : neuf personnes à 28 € font 252 €, dix à 24 € n'en feraient
// que 240. La facture BAISSERAIT en ajoutant quelqu'un, et le client le verrait.
// Par tranches (« graduated »), chaque place garde le prix de SA tranche : la 10ᵉ
// coûte 24 €, les neuf premières gardent le leur. La facture ne baisse jamais
// quand l'équipe grandit, et c'est Stripe qui calcule le total.
//
// ⚠️  Les plafonds de places ne bougent pas (décision du 29/09/2026) : le
//     Starter s'arrête à 7, sa tranche « 10ᵉ et au-delà » ne sert donc pas.
//     Elle reste déclarée : Stripe exige une dernière tranche sans limite, et
//     relever le plafond un jour ne demandera pas de nouveau prix Stripe.
//
// ⚠️  LU TEL QUEL par `scripts/stripe-setup.mjs`, entre les deux marques : du
//     JSON STRICT (guillemets doubles, aucun commentaire, aucun « _ » dans les
//     nombres). Montants MENSUELS, en centimes ; l'annuel s'en déduit.
//     Changer un montant change ce que paient les NOUVEAUX abonnés : les prix
//     Stripe sont immuables, les abonnements en cours gardent le leur.

/** Une tranche de places : chacune coûte `cents` par mois. */
export interface Tranche {
  /** Dernière place de la tranche, incluse ; `null` = sans limite. */
  jusqua: number | null;
  /** Prix mensuel de chaque place de la tranche, en centimes. */
  cents: number;
}

// ── La hausse du 16/10/2026 (décision de Matthias) ──────────────────────────
//
// Starter 39 → 49 € la première personne, Pro Business 79 → 99 €, les autres
// tranches dans la même proportion (+25 à +28 %), arrondies à l'euro. Une équipe de
// 3 en Starter passe de 105 à 133 € par mois. Les abonnements souscrits avant
// gardent leur prix Stripe (il n'y en avait aucun ce jour-là).
//
// ── La hausse du 18/10/2026 (décision de Matthias) ──────────────────────────
//
// « Met le essentiel à 24,90, le starter à 69,90 et le pro à 129,90 et garde les
// prix dégressifs. » Chaque tranche monte dans la proportion de la première
// (+43 % en Starter, +31 % en Pro), arrondie à 0,90 € : Starter 69,90 · 59,90 ·
// 49,90 · 42,90, Pro 129,90 · 107,90 · 89,90 · 77,90. Une équipe de 3 en Starter
// passe de 133 à 189,70 € par mois. Les abonnements déjà souscrits gardent leur
// prix Stripe.
//
// ── Essentiel : un prix POUR L'ENTREPRISE, écrit en tranches ─────────────────
//
// 24,90 € la première place, 0 € la seconde : l'entreprise paie 24,90 €, qu'elle
// soit une ou deux personnes. L'écrire en tranches plutôt qu'en prix fixe
// garde UNE seule mécanique — la caisse compare la grille, la quantité suit
// l'équipe, le calcul des totaux ne change pas.
export const GRILLES: Record<"essentiel" | "starter" | "pro_business", readonly Tranche[]> = /*GRILLE*/{
  "essentiel": [
    { "jusqua": 1, "cents": 2490 },
    { "jusqua": null, "cents": 0 }
  ],
  "starter": [
    { "jusqua": 1, "cents": 6990 },
    { "jusqua": 4, "cents": 5990 },
    { "jusqua": 9, "cents": 4990 },
    { "jusqua": null, "cents": 4290 }
  ],
  "pro_business": [
    { "jusqua": 1, "cents": 12990 },
    { "jusqua": 4, "cents": 10790 },
    { "jusqua": 9, "cents": 8990 },
    { "jusqua": null, "cents": 7790 }
  ]
}/*FIN-GRILLE*/;

/**
 * Le premier mois d'Essentiel : 1 €, au lieu de 24,90.
 *
 * Une remise Stripe (« coupon ») d'un montant fixe, valable UNE fois, posée à la
 * souscription d'une entreprise qui n'a jamais eu d'abonnement. Son montant se
 * DÉDUIT du prix : changer l'un sans l'autre ferait payer autre chose que ce
 * que la page annonce — `scripts/stripe-setup.mjs` crée la remise, la caisse
 * la relit et refuse au moindre écart.
 *
 * ⚠️  L'identifiant est celui de la remise chez Stripe : le changer en crée une
 *     autre, et la caisse refuse tant qu'elle n'existe pas. Une remise Stripe ne
 *     se modifie pas : le passage à 24,90 € (18/10/2026) en a créé une NOUVELLE
 *     (23,90 € de remise) — l'ancienne (9 €) reste chez Stripe, inutilisée.
 */
export const PREMIER_MOIS_ESSENTIEL_CENTS = 100;
export const REMISE_PREMIER_MOIS = {
  id: "nodeos_essentiel_premier_mois_2490",
  get remiseCents(): number {
    return GRILLES.essentiel[0].cents - PREMIER_MOIS_ESSENTIEL_CENTS;
  },
} as const;

/** Vrai si le forfait se paie en ligne (ni gratuit, ni sur devis). */
export function estPayant(plan: PlanId): boolean {
  const premier = prixDuSiegeCents(plan, 1);
  return premier !== null && premier > 0;
}

/** Prix mensuel de la place de rang `rang` (1 = la première), en centimes. `null` = sur devis. */
export function prixDuSiegeCents(plan: PlanId, rang: number): number | null {
  const tranches = PLANS[plan].tranches;
  if (tranches === null) return null;
  for (const t of tranches) {
    if (t.jusqua === null || rang <= t.jusqua) return t.cents;
  }
  return tranches[tranches.length - 1]?.cents ?? 0;
}

/** Total MENSUEL pour `sieges` places, en centimes. `null` = sur devis. */
export function prixMensuelCents(plan: PlanId, sieges: number): number | null {
  if (PLANS[plan].tranches === null) return null;
  let total = 0;
  for (let rang = 1; rang <= sieges; rang++) total += prixDuSiegeCents(plan, rang) ?? 0;
  return total;
}

/** Total pour une périodicité : l'année vaut dix mois (deux offerts). `null` = sur devis. */
export function prixPourPeriodiciteCents(
  plan: PlanId,
  sieges: number,
  interval: BillingInterval,
): number | null {
  const mensuel = prixMensuelCents(plan, sieges);
  if (mensuel === null) return null;
  // Essentiel n'a pas de prix annuel : `null`, jamais dix fois le mois.
  if (interval === "year" && PLANS[plan].mensuelSeulement) return null;
  return interval === "year" ? mensuel * MOIS_FACTURES_ANNUEL : mensuel;
}

/**
 * Les tranches telles que Stripe doit les porter pour une périodicité.
 * `null` pour le gratuit et le sur-devis : il n'y a rien à vendre en ligne.
 */
export function tranchesPourPeriodicite(plan: PlanId, interval: BillingInterval): Tranche[] | null {
  const tranches = PLANS[plan].tranches;
  if (tranches === null || !estPayant(plan)) return null;
  if (interval === "year" && PLANS[plan].mensuelSeulement) return null;
  return tranches.map((t) => ({
    jusqua: t.jusqua,
    cents: interval === "year" ? t.cents * MOIS_FACTURES_ANNUEL : t.cents,
  }));
}

/** Une tranche telle qu'on l'affiche : de la place `de` à la place `a`, bornée au plafond. */
export interface TrancheAffichee {
  de: number;
  a: number;
  cents: number;
}

/** Les tranches qu'un client peut atteindre, bornées au plafond de places du forfait. */
export function tranchesAffichees(plan: PlanId): TrancheAffichee[] {
  const def = PLANS[plan];
  if (def.tranches === null) return [];
  const out: TrancheAffichee[] = [];
  let de = 1;
  for (const t of def.tranches) {
    if (de > def.maxSeats) break;
    const a = Math.min(t.jusqua ?? def.maxSeats, def.maxSeats);
    out.push({ de, a, cents: t.cents });
    de = a + 1;
  }
  return out;
}

/** Le prix de la première place : le plus élevé. `null` = sur devis. */
export function prixPremierSiegeCents(plan: PlanId): number | null {
  return prixDuSiegeCents(plan, 1);
}

/** Le prix de la dernière place possible sous le plafond : le plus bas. `null` = sur devis. */
export function prixPlancherCents(plan: PlanId): number | null {
  return prixDuSiegeCents(plan, PLANS[plan].maxSeats);
}

/**
 * La remise annuelle en pourcentage, arrondie à l'entier.
 *
 * Calculée, jamais écrite : deux mois sur douze font 16,666…, et un « 17 % »
 * saisi à la main dériverait le jour où l'on changerait `MOIS_OFFERTS_ANNUEL`.
 */
export const REMISE_ANNUELLE_POURCENT = Math.round((MOIS_OFFERTS_ANNUEL / 12) * 100);

/** L'économie annuelle pour `sieges` places, en centimes (une place par défaut). */
export function economieAnnuelleCents(plan: PlanId, sieges = 1): number {
  const mensuel = prixMensuelCents(plan, sieges);
  if (mensuel === null || mensuel === 0 || PLANS[plan].mensuelSeulement) return 0;
  return mensuel * MOIS_OFFERTS_ANNUEL;
}

const FREEMIUM_FEATURES = ["conversation", "crm"] as const;

const STARTER_FEATURES = [
  ...FREEMIUM_FEATURES,
  // ── « mail » REMIS, le 02/09/2026 ────────────────────────────────────────
  //
  // Il avait été retiré parce que le module portait le badge « Bientôt » au
  // catalogue tout en étant vendu 29 €/siège/mois : un client payait pour un
  // écran d'attente. La règle posée alors — le badge et le forfait bougent
  // ENSEMBLE — est respectée ici : les deux changent dans le même lot.
  //
  // Ce qui a changé depuis : le module n'est plus une maquette. Six routes
  // d'API, un test de connexion réel chez l'hébergeur du client, un envoi
  // confirmé par la file d'expédition, les pièces jointes dans les deux sens.
  //
  // Depuis vérifié sur une vraie boîte Gmail raccordée : la relève IMAP fait
  // entrer les messages (99 relevés, `uidnext` qui avance), et un envoi libre
  // atteint la file d'expédition. Restent hors mesure les cas d'hébergeur
  // exotique — ce qui est vrai de tout connecteur IMAP.
  "mail",
  "erp",
  "rh",
  "gantt",
  "sessions",
  // NØDE Discussions : un outil d'ÉQUIPE. Le Freemium plafonne à deux
  // utilisateurs, et des salons à deux n'apprennent rien sur le produit. Ouvert
  // dès le Starter, comme la messagerie et les projets. Aucun crédit : rien n'y
  // part vers un modèle.
  "discussions",
] as const;

const PRO_FEATURES = [
  ...STARTER_FEATURES,
  "marketseek",
  "autopilot",
  "growth",
  "max_effort",
  // Documents d'entreprise (20/10/2026) : la base de connaissances annoncée
  // « prévue au forfait Pro Business ». Le forfait ne suffit pas à l'ouvrir :
  // il faut aussi `DOCUMENTS_ENTREPRISE_ESPACES` (`lib/documents-entreprise/`).
  "documents",
] as const;

const ENTERPRISE_FEATURES = [...PRO_FEATURES, "byok"] as const;

/**
 * L'ordre dans lequel les forfaits se présentent, du plus petit au plus grand.
 *
 * Il vivait en double : une constante locale de la page de vente. Un second
 * lecteur est arrivé (`/llms.txt`, le fichier de faits destiné aux modèles),
 * et deux listes d'ordre finissent toujours par diverger — celle-ci est la
 * seule.
 */
//
// Depuis le 16/10/2026, Essentiel ouvre la liste : le Freemium n'est plus proposé.
export const ORDRE_FORFAITS: readonly PlanId[] = ["essentiel", "starter", "pro_business", "enterprise"];

export const PLANS: Record<PlanId, PlanDefinition> = {
  // Aucun logiciel, aucun crédit. Deux places, comme Essentiel : un client dont
  // l'abonnement prend fin ne perd pas un collaborateur de plus que nécessaire.
  en_attente: {
    id: "en_attente",
    labelFr: "Sans forfait",
    monthlyCredits: 0,
    maxSeats: 2,
    tranches: [{ jusqua: null, cents: 0 }],
    features: [],
  },
  // N'est plus proposé (16/10/2026) : gardé, gratuit, par les entreprises
  // inscrites avant. 200 crédits à l'ouverture, jamais renouvelés.
  freemium: {
    id: "freemium",
    labelFr: "Freemium",
    monthlyCredits: 200,
    maxSeats: 2,
    tranches: [{ jusqua: null, cents: 0 }],
    features: FREEMIUM_FEATURES,
  },
  // Le contenu du Freemium, payant : 800 crédits CHAQUE mois (200 jusqu'au
  // 19/10/2026, relevés à sa demande ; aucun espace n'était encore à Essentiel).
  essentiel: {
    id: "essentiel",
    labelFr: "Essentiel",
    monthlyCredits: 800,
    maxSeats: 2,
    tranches: GRILLES.essentiel,
    features: FREEMIUM_FEATURES,
    mensuelSeulement: true,
  },
  // ── Starter : prix dégressifs depuis le 29/09/2026 ──────────────────────
  //
  // 29 € par siège jusqu'au 18/09/2026, puis 35 € (la facture électronique est
  // comprise, sans coût par facture : c'est l'éditeur qui règle la plateforme
  // agréée), puis la grille par tranches de `GRILLES`.
  //
  // ⚠️  Un prix Stripe est IMMUABLE : tout changement passe par
  //     `scripts/stripe-setup.mjs`, qui en crée de nouveaux, puis par les
  //     variables `STRIPE_PRICE_*` du serveur. D'ici là, la caisse du forfait se
  //     ferme d'elle-même (`api/stripe/checkout`, `price_mismatch`).
  starter: {
    id: "starter",
    labelFr: "Starter",
    monthlyCredits: 3_000,
    maxSeats: 7,
    tranches: GRILLES.starter,
    features: STARTER_FEATURES,
  },
  pro_business: {
    id: "pro_business",
    labelFr: "Pro Business",
    monthlyCredits: 10_000,
    maxSeats: 20,
    tranches: GRILLES.pro_business,
    features: PRO_FEATURES,
  },
  enterprise: {
    id: "enterprise",
    labelFr: "Enterprise",
    monthlyCredits: 50_000,
    // Pas d'« illimité » codé en dur : un plafond très haut reste un plafond,
    // et évite qu'un bug d'invitation crée des milliers de sièges facturables.
    maxSeats: 500,
    tranches: null,
    features: ENTERPRISE_FEATURES,
  },
};

const PLAN_IDS = Object.keys(PLANS) as PlanId[];

/** Valide une valeur d'origine externe (corps de requête, URL, webhook). */
export function isPlanId(value: unknown): value is PlanId {
  return typeof value === "string" && (PLAN_IDS as string[]).includes(value);
}

/**
 * Les forfaits qu'un nouveau client peut choisir (16/10/2026), dans l'ordre de
 * la page publique. Ni `freemium` (plus proposé), ni `en_attente` (un état, pas
 * une offre).
 */
export const PLANS_PROPOSES = ["essentiel", "starter", "pro_business", "enterprise"] as const;
export type PlanPropose = (typeof PLANS_PROPOSES)[number];

export function estPropose(plan: unknown): plan is PlanPropose {
  return typeof plan === "string" && (PLANS_PROPOSES as readonly string[]).includes(plan);
}

/**
 * Où retombe une entreprise dont l'abonnement prend fin : en Freemium si elle
 * l'avait gratuitement avant le 16/10/2026 (`gratuit_garanti`), sinon sans
 * forfait. Sans cette distinction, résilier un Essentiel payant donnerait le
 * Freemium gratuit pour toujours.
 */
export function forfaitApresAbonnement(gratuitGaranti: boolean): PlanId {
  return gratuitGaranti ? "freemium" : "en_attente";
}

export function planOf(plan: PlanId): PlanDefinition {
  return PLANS[plan];
}

/** Le seul point de décision « ce tenant a-t-il droit à cette fonctionnalité ». */
export function planAllows(plan: PlanId, feature: FeatureId): boolean {
  return PLANS[plan].features.includes(feature);
}

/**
 * Hiérarchie des forfaits, pour la comparaison `min_plan` du catalogue de rôles.
 *
 * ⚠️  `freemium` vaut 0. Toute comparaison doit utiliser `??` et non `||` : avec
 *     `||`, le 0 étant falsy, un tenant Freemium était traité comme Starter —
 *     c'était le contournement du garde-fou min_plan relevé à l'audit.
 */
const PLAN_RANK: Record<PlanId, number> = {
  // Sous tout le reste : aucun rôle du catalogue (`min_plan`) ne lui revient.
  en_attente: -1,
  freemium: 0,
  essentiel: 0,
  starter: 1,
  pro_business: 2,
  enterprise: 3,
};

export function planRank(plan: PlanId): number {
  return PLAN_RANK[plan] ?? 0;
}

/** Vrai si `plan` atteint au moins le niveau `required`. */
export function planMeets(plan: PlanId, required: PlanId): boolean {
  return planRank(plan) >= planRank(required);
}

/** Correspondance fonctionnalité → clé d'application du hub. */
export const FEATURE_BY_APP_ID: Record<string, FeatureId> = {
  mail: "mail",
  crm: "crm",
  erp: "erp",
  rh: "rh",
  gantt: "gantt",
  conversation: "conversation",
  sessions: "sessions",
  marketseek: "marketseek",
  autopilot: "autopilot",
  growth: "growth",
  discussions: "discussions",
};
