/**
 * Traduction des erreurs d'API en messages lisibles.
 *
 * ── Ce que ce module remplace ────────────────────────────────────────────────
 *
 * Les composants faisaient `if (!res.ok) throw new Error("Erreur serveur.")`.
 * Le backend renvoie pourtant des erreurs précises et actionnables — crédits
 * insuffisants avec le solde exact, forfait requis, délai avant réessai — toutes
 * réduites à la même phrase inutile. L'utilisateur ne pouvait rien en faire.
 *
 * ── Priorité au message du serveur ──────────────────────────────────────────
 *
 * Quand la réponse porte un `message`, c'est LUI qui est affiché : il est plus
 * précis que tout libellé générique (« 3 crédits disponibles, 5 nécessaires »).
 * Les libellés ci-dessous ne servent que de repli pour les codes qui n'en
 * fournissent pas.
 *
 * ── Une PHRASE dans `error` est un message ──────────────────────────────────
 *
 * ⚠️  Deux conventions vivent dans les routes : `{ error: "rate_limited" }` —
 *     un code, que la table ci-dessous traduit — et `{ error: "Le serveur
 *     indiqué est introuvable." }` — la raison, déjà écrite pour la personne.
 *     Ce module ne connaissait que la première : la phrase était cherchée dans
 *     la table des codes, n'y figurait pas, et l'écran affichait « La requête a
 *     été refusée (code 422) ».
 *
 *     Relevé le 12/10/2026 : le propriétaire ne parvenait pas à raccorder sa
 *     boîte, deux refus de suite, et l'écran ne lui disait pas que le nom du
 *     serveur était faux — la raison était dans la réponse, et jetée ici.
 *     Soixante-quatre routes écrivent ainsi leur raison ; vingt-huit écrans
 *     passent par ce module.
 */

import { motifLisible } from "@/lib/atelier/motif";

/** Réponses d'erreur normalisées des routes API. */
interface ApiErrorBody {
  error?: string;
  message?: string;
  balance?: number;
  required?: number;
  currentPlan?: string;
  feature?: string;
}

/** Repli par code d'erreur, quand le serveur ne fournit pas de `message`. */
const FALLBACK: Record<string, string> = {
  unauthorized: "Votre session a expiré. Reconnectez-vous pour continuer.",
  auth_unavailable:
    "Le service d'authentification est indisponible. Réessayez dans un instant.",
  auth_backend_unreachable:
    "Impossible de joindre le service d'authentification. Réessayez dans un instant.",
  database_unavailable: "Le service est temporairement indisponible.",
  tenant_not_provisioned:
    "Votre compte n'est pas encore rattaché à un espace de travail. Contactez votre responsable.",
  account_deactivated: "Votre compte a été désactivé. Contactez votre responsable.",
  forbidden_manager_only:
    "Cette action est réservée aux Dirigeants de votre entreprise.",
  insufficient_credits: "Le pool de crédits de votre entreprise est épuisé.",
  plan_upgrade_required: "Cette fonctionnalité nécessite un forfait supérieur.",
  rate_limited: "Trop de requêtes. Patientez quelques instants.",
  orchestrator_failed:
    "Le traitement n'a pas abouti. Vos crédits ont été recrédités.",
  seat_limit_reached:
    "Le nombre d'utilisateurs autorisés par votre forfait est atteint.",
  invalid_plan: "La configuration de votre forfait est incohérente. Contactez le support.",
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  /** Secondes avant réessai, si le serveur l'indique (`Retry-After`). */
  readonly retryAfter: number | undefined;
  /**
   * Le corps de la réponse, tel quel.
   *
   * ── Pourquoi il fallait le garder ─────────────────────────────────────────
   *
   * Certains refus portent de quoi AGIR, pas seulement de quoi lire. Le plafond
   * de sièges renvoie le forfait suivant et son tarif, pour que l'écran propose
   * la montée d'un bouton au lieu d'afficher un mur.
   *
   * ⚠️  Sans ce champ, ces données arrivaient au navigateur et étaient JETÉES
   *     par `toApiError` — le message s'affichait, la proposition jamais. Un
   *     défaut silencieux : rien n'échoue, la fonctionnalité n'existe
   *     simplement pas.
   *
   * `unknown` volontairement : chaque appelant sait ce qu'il attend et le
   * vérifie. Un type large ici inviterait à y mettre n'importe quoi.
   */
  readonly details: unknown;

  constructor(params: {
    message: string;
    status: number;
    code?: string;
    retryAfter?: number;
    details?: unknown;
  }) {
    super(params.message);
    this.name = "ApiError";
    this.status = params.status;
    this.code = params.code;
    this.retryAfter = params.retryAfter;
    this.details = params.details;
  }
}

/**
 * Transforme une réponse en échec en `ApiError` porteuse d'un message affichable.
 *
 * À n'appeler que lorsque `res.ok` est faux.
 */
export async function toApiError(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => null)) as ApiErrorBody | null;

  const code = body?.error;
  let message = body?.message ?? (code ? FALLBACK[code] : undefined);
  // La raison écrite en toutes lettres par la route : voir l'en-tête.
  //
  // ⚠️  Débarrassée de sa plomberie avant d'être montrée. La plupart de ces
  //     phrases sont écrites pour la personne ; quelques routes rendent le
  //     message d'une exception tel quel — « Frappe a répondu 417 —
  //     frappe.exceptions.ValidationError: … ». Tant que l'écran jetait tout,
  //     cela ne se voyait pas : le montrer brut nommerait la technologie sous
  //     le produit. `motifLisible` est ce que le fil des assistants applique déjà.
  if (!message && estUnePhrase(code)) message = motifLisible(code);

  // Le rate limit indique le délai dans l'en-tête : plus fiable que le corps.
  const retryAfterHeader = res.headers.get("Retry-After");
  const retryAfter = retryAfterHeader ? Number(retryAfterHeader) : undefined;

  if (!message && code === "rate_limited" && retryAfter) {
    message = `Trop de requêtes. Réessayez dans ${retryAfter} seconde(s).`;
  }

  if (!message) {
    // Dernier recours : ni message, ni code connu. On reste vague mais on garde
    // le statut, seule information exploitable pour un diagnostic.
    message =
      res.status >= 500
        ? "Le service a rencontré une erreur. Réessayez dans un instant."
        : `La requête a été refusée (code ${res.status}).`;
  }

  return new ApiError({
    message,
    status: res.status,
    code,
    retryAfter: Number.isFinite(retryAfter) ? retryAfter : undefined,
    // Le corps entier : c'est là que vivent les données actionnables d'un refus.
    details: body,
  });
}

/**
 * `error` porte-t-il une PHRASE plutôt qu'un code ?
 *
 * Un code est un identifiant d'un seul tenant — `seat_limit_reached`,
 * `hote_inconnu` (tous ceux des routes, relevés le 12/10/2026, s'écrivent
 * ainsi). Une raison écrite pour quelqu'un a des espaces.
 */
function estUnePhrase(valeur: unknown): valeur is string {
  return typeof valeur === "string" && /\s/.test(valeur.trim());
}

/** Message affichable, quelle que soit la nature de l'exception attrapée. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return "Une erreur inattendue s'est produite.";
}

/**
 * Nom de l'évènement signalant un changement de solde.
 *
 * Le widget de crédits vit dans la barre latérale et charge une seule fois au
 * montage. Sans ce signal, une consommation depuis un écran de la même page
 * (le studio de Gems, par exemple) laissait un solde périmé à l'écran.
 */
export const CREDITS_CHANGED_EVENT = "nodeos:credits-changed";

/** Signale un nouveau solde aux composants qui l'affichent. */
export function notifyCreditsChanged(balance: number): void {
  if (typeof window === "undefined" || !Number.isFinite(balance)) return;
  window.dispatchEvent(
    new CustomEvent(CREDITS_CHANGED_EVENT, { detail: { balance } }),
  );
}

/**
 * Demande aux compteurs de RELIRE le solde.
 *
 * Pour un appel qui a consommé sans connaître le solde final — l'assistant qui
 * répond depuis la plateforme d'agents, par exemple. Voir `useSoldeCredits`.
 */
export function rafraichirCredits(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(CREDITS_CHANGED_EVENT, { detail: {} }));
}
