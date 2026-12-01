import "server-only";

import type { FeatureId, PlanId } from "@/config/plans";
import type { EnTetesExecution } from "@/lib/autopilot/identite";

/**
 * Le catalogue des actions d'une automatisation.
 *
 * ── Pourquoi un registre en code, et pas une contrainte en base ────────────
 *
 * ⚠️  `frappe_sync_queue.operation` est un `CHECK` SQL, et SIX migrations l'ont
 *     réécrit (001, 006, 009, 012, 015, 023) — la dernière avertissant que la
 *     liste SQL et le type TypeScript « doivent évoluer ENSEMBLE ». Un point
 *     d'extension qui exige une migration par action n'en est pas un.
 *
 *     `autopilot_taches.action` est donc un `varchar` libre, validé ici. Une
 *     action inconnue est refusée à l'enregistrement, pas par la base.
 *
 * ── Le prix est décidé par le registre, jamais par l'action ────────────────
 *
 * Même raison que pour le registre des agents : laisser chaque action fixer son
 * coût garantit qu'ils divergeront, et qu'un client paiera différemment selon
 * la porte par laquelle il entre.
 */

/** Ce qu'une exécution reçoit pour travailler. */
export interface ContexteExecution {
  tenantId: string;
  tenantNom: string;
  /** Celui dont l'action emprunte les droits. */
  createur: { userId: string; email: string; nomComplet: string };
  /**
   * En-têtes authentifiant Frappe AU NOM DU CRÉATEUR.
   *
   * ⚠️  C'est le seul chemin d'écriture autorisé depuis une action. Retomber sur
   *     `frappe-writer` — le compte de service — donnerait à la tâche les droits
   *     de `System Manager`, c'est-à-dire tout ce que ce module existe pour
   *     empêcher.
   */
  frappe: EnTetesExecution;
  /** Base d'URL de Frappe, pour composer les appels. */
  frappeUrl: string;
  parametres: Record<string, unknown>;
  /**
   * Identifiant de CETTE exécution.
   *
   * Sert de clé d'idempotence à un handler qui en aurait besoin pour ses propres
   * effets — un identifiant de message, une référence de document.
   */
  executionId: string;
  /** Ajoute une ligne au résumé que le client lira dans l'historique. */
  journal: (ligne: string) => void;
  /**
   * Ce qu'il reste du plafond quotidien de la tâche.
   *
   * Une action qui facture elle-même s'y BORNE : le plafond n'était relu qu'à
   * l'exécution suivante, donc dépassé de tout ce qu'un travail consomme.
   */
  creditsRestantsJour: number;
  /** Le forfait de l'entreprise, au moment de l'exécution. */
  plan: PlanId;
}

/**
 * Une action qui a échoué APRÈS avoir consommé.
 *
 * ⚠️  Une exception ordinaire perdait ce chiffre : le moteur inscrivait
 *     `action.coutCredits` — zéro, pour une action qui facture elle-même. Les
 *     tours déjà débités n'apparaissaient donc ni dans l'historique, ni dans le
 *     plafond quotidien (relevé le 30/09/2026). Trois échecs par nuit à huit
 *     crédits chacun restaient invisibles.
 */
export class EchecFactureError extends Error {
  readonly creditsConsommes: number;
  constructor(message: string, creditsConsommes: number) {
    super(message);
    this.name = "EchecFactureError";
    this.creditsConsommes = creditsConsommes;
  }
}

/**
 * Le travail s'est arrêté faute de crédits.
 *
 * Distincte d'un échec : la tâche est mise en PAUSE. Une automatisation qui
 * retombe chaque nuit sur un solde vide est un défaut que le client découvre
 * bien trop tard.
 */
export class CreditsEpuisesError extends EchecFactureError {
  constructor(creditsConsommes: number) {
    super("Crédits insuffisants : le travail s'est arrêté en cours de route.", creditsConsommes);
    this.name = "CreditsEpuisesError";
  }
}

export interface ResultatAction {
  /** Une phrase, en français, dite au client dans l'historique. */
  resume: string;
  /**
   * Crédits réellement consommés, quand l'action facture elle-même.
   *
   * ⚠️  EXISTE POUR LE PLAFOND QUOTIDIEN. Une action à coût fixe déclare
   *     `coutCredits` et le moteur débite avant de travailler. Mais une action
   *     qui fait tourner un agent ne connaît son coût qu'à la fin — la boucle
   *     facture par tour, et un tour de plus est un crédit de plus.
   *
   *     Sans ce champ, l'exécution serait enregistrée à 0 crédit : le plafond
   *     quotidien, qui somme `credits_debites`, ne verrait JAMAIS rien et ne se
   *     déclencherait jamais. C'est précisément le garde-fou qu'il ne faut pas
   *     rendre décoratif.
   */
  creditsConsommes?: number;
}

/**
 * Ce qu'un message ressemblera, avant qu'il ne parte.
 *
 * ⚠️  UN APERÇU N'ENVOIE RIEN ET N'ÉCRIT RIEN. Il lit les données du jour et
 *     compose le message — c'est tout. Le contrat compte : un aperçu qui aurait
 *     le moindre effet de bord serait déclenché à chaque ouverture d'un écran.
 */
export interface ApercuMessage {
  /** L'adresse d'où le message partira, telle que le destinataire la verra. */
  expediteur: string;
  destinataires: string[];
  objet: string;
  /** Le corps en texte brut. La mise en forme est ajoutée à l'envoi. */
  corps: string;
  /**
   * Ce que l'aperçu ne peut pas montrer, dit franchement.
   *
   * Une consigne rejouée par l'agent produit sa réponse À L'EXÉCUTION : la
   * montrer maintenant demanderait de faire tourner l'agent, donc de facturer
   * des crédits pour un aperçu. On annonce la forme, pas le contenu.
   */
  reserve?: string;
}

export interface ChampParametre {
  cle: string;
  libelle: string;
  /**
   * ⚠️  `boite_envoi` porte l'IDENTIFIANT d'une boîte, pas une adresse. Le
   *     droit d'écrire depuis une adresse vit dans PostgreSQL, et il est relu à
   *     chaque exécution : accepter une adresse en clair reviendrait à laisser
   *     désigner celle d'un collègue.
   */
  type: "texte" | "texte_long" | "destinataires" | "nombre" | "boite_envoi";
  requis: boolean;
  aide?: string;
  /** Bornes d'un champ `nombre`. Vérifiées ici, pas seulement à l'écran. */
  min?: number;
  max?: number;
}

export interface ActionHandler {
  cle: string;
  libelle: string;
  /** Ce que l'action fait, dit au client avant qu'il ne la choisisse. */
  description: string;
  /** Fonctionnalité de forfait exigée. Hors forfait, l'action n'est pas proposée. */
  featureRequise: FeatureId;
  /**
   * Coût en crédits, par exécution. Décidé ici.
   *
   * ⚠️  `0` signifie « cette action facture elle-même », pas « gratuite ». Le
   *     moteur ne débite alors rien d'avance et lit `creditsConsommes` à la
   *     fin. Débiter en plus ferait payer deux fois le même travail.
   */
  coutCredits: number;
  /**
   * Vrai pour une action qui ne consomme RIEN — ni d'avance, ni en travaillant.
   *
   * `coutCredits: 0` seul veut dire « facture elle-même » : l'écran annonce
   * alors un crédit par étape. Une action qui ne fait que des lectures doit
   * pouvoir dire qu'elle est gratuite, sans quoi on la croirait payante.
   */
  gratuite?: boolean;
  parametres: ChampParametre[];
  executer(ctx: ContexteExecution): Promise<ResultatAction>;
  /**
   * Le message tel qu'il partira — sans l'envoyer.
   *
   * ⚠️  Facultatif : une action qui n'écrit à personne n'en a pas. Une action
   *     qui envoie un message DOIT en avoir un. Un client ne devrait jamais
   *     découvrir le texte d'une relance automatique en le recevant de la part
   *     d'un de SES clients.
   */
  apercu?(ctx: ContexteExecution): Promise<ApercuMessage>;
}

export class ParametresInvalidesError extends Error {
  constructor(motif: string) {
    super(motif);
    this.name = "ParametresInvalidesError";
  }
}

const REGISTRE = new Map<string, ActionHandler>();

export function enregistrerAction(h: ActionHandler): void {
  REGISTRE.set(h.cle, h);
}

export function actionParCle(cle: string): ActionHandler | undefined {
  return REGISTRE.get(cle);
}

export function toutesLesActions(): ActionHandler[] {
  return [...REGISTRE.values()];
}

/**
 * Valide les paramètres AVANT l'enregistrement de la tâche.
 *
 * ⚠️  À la création, pas à l'exécution. Une tâche dont les paramètres sont
 *     mauvais échouerait chaque nuit pendant des semaines, et le client ne le
 *     découvrirait qu'en ouvrant l'historique — s'il l'ouvre. Un refus immédiat,
 *     devant la personne qui vient de saisir, est infiniment moins coûteux.
 */
export function validerParametres(
  h: ActionHandler,
  fournis: Record<string, unknown>,
): Record<string, unknown> {
  const propres: Record<string, unknown> = {};

  for (const champ of h.parametres) {
    const v = fournis[champ.cle];
    const vide = v === undefined || v === null || (typeof v === "string" && !v.trim());

    if (vide) {
      if (champ.requis) {
        throw new ParametresInvalidesError(`« ${champ.libelle} » est obligatoire.`);
      }
      continue;
    }

    if (champ.type === "destinataires") {
      const liste = Array.isArray(v) ? v : String(v).split(/[,;\s]+/);
      const adresses = liste
        .map((x) => String(x).trim().toLowerCase())
        .filter(Boolean)
        .filter((x, i, t) => t.indexOf(x) === i);

      const mauvaise = adresses.find((a) => !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(a));
      if (mauvaise) {
        throw new ParametresInvalidesError(`« ${mauvaise} » n'est pas une adresse valide.`);
      }
      if (adresses.length === 0 && champ.requis) {
        throw new ParametresInvalidesError(`« ${champ.libelle} » est obligatoire.`);
      }
      // Borné : une automatisation n'est pas une liste de diffusion, et un envoi
      // nocturne vers cent adresses ferait classer notre domaine en indésirable.
      if (adresses.length > 10) {
        throw new ParametresInvalidesError(
          "Dix destinataires au maximum. Au-delà, passez par la lettre d'information.",
        );
      }
      propres[champ.cle] = adresses;
      continue;
    }

    if (champ.type === "boite_envoi") {
      // ⚠️  Forme SEULEMENT : le droit d'écrire depuis cette boîte est vérifié à
      //     l'exécution, avec l'identité du créateur (`boiteDeLaTache`). Le
      //     contrôler ici aussi le figerait au jour de la création — or une
      //     boîte peut être retirée à quelqu'un ensuite.
      const id = String(v).trim();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        throw new ParametresInvalidesError(
          `« ${champ.libelle} » : choisissez une boîte dans la liste.`,
        );
      }
      propres[champ.cle] = id;
      continue;
    }

    if (champ.type === "nombre") {
      // ⚠️  Le contrôle vit ICI, pas seulement dans le `<input type="number">`.
      //     Une tâche peut être créée par un appel direct, et une valeur
      //     aberrante — « trente », 0, 100000 — ne se découvrirait alors qu'à la
      //     première exécution nocturne, sous forme d'échec inexpliqué.
      const n = Number.parseInt(String(v).trim(), 10);
      if (!Number.isFinite(n)) {
        throw new ParametresInvalidesError(`« ${champ.libelle} » doit être un nombre.`);
      }
      const min = champ.min ?? 0;
      const max = champ.max ?? 1_000_000;
      if (n < min || n > max) {
        throw new ParametresInvalidesError(
          `« ${champ.libelle} » doit être compris entre ${min} et ${max}.`,
        );
      }
      propres[champ.cle] = n;
      continue;
    }

    propres[champ.cle] = String(v).trim().slice(0, champ.type === "texte_long" ? 4000 : 200);
  }

  return propres;
}
