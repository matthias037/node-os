"use client";

import { useSoldeCredits } from "@/lib/use-solde-credits";

/**
 * Compteur de crédits IA, en tête de la barre latérale de l'ERP.
 *
 * ── Pourquoi il existe ──────────────────────────────────────────────────────
 *
 * L'assistant consomme des crédits à chaque sollicitation. Sans compteur
 * visible, le client ne découvre son solde qu'au moment où il tombe à zéro — et
 * l'agent cesse alors de répondre sans qu'il comprenne pourquoi.
 *
 * ── Les mêmes règles que dans le CRM ────────────────────────────────────────
 *
 * Reprises de `CreditsBadge.vue`, à l'identique :
 *
 *   • pas d'interrogation en boucle : le solde suit les consommations annoncées
 *     et se relit au retour sur l'onglet (`useSoldeCredits`) ;
 *   • seuil d'alerte à 15 % — assez tôt pour réagir, assez tard pour ne pas
 *     crier en permanence ;
 *   • séparateur de milliers : « 9 976 » se lit d'un coup d'œil, « 9976 » non.
 *
 * ⚠️  Si la facturation est injoignable, le compteur DISPARAÎT au lieu
 *     d'afficher zéro. Un « 0 crédit » ferait croire à un compte épuisé et
 *     découragerait l'usage, alors que seul le service de facturation est
 *     momentanément muet.
 */

const SEUIL_ALERTE = 0.15;

export function CompteurCredits() {
  // ⚠️  Il ne lisait qu'au montage et n'écoutait rien : après une question à
  //     l'assistant, le solde affiché restait celui de l'ouverture de la page.
  //     Le crochet commun applique les soldes annoncés et relit au retour.
  const solde = useSoldeCredits();

  if (!solde) return null;

  const proportion = solde.included
    ? Math.max(0, Math.min(1, solde.balance / solde.included))
    : 0;
  const bas = Boolean(solde.included) && proportion < SEUIL_ALERTE;
  const nombre = (v: number) => new Intl.NumberFormat("fr-FR").format(v);

  return (
    <div className="px-3 pb-2">
      <div className="rounded-lg bg-surface-2 px-2.5 py-2">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[13px] font-medium text-ink">
            {nombre(solde.balance)}{" "}
            <span className="font-normal text-ink-muted">crédits IA</span>
          </span>
          {solde.planName ? (
            <span className="text-[11px] text-ink-muted">{solde.planName}</span>
          ) : null}
        </div>

        <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-surface-hover">
          <div
            className={`h-full rounded-full transition-[width] duration-500 ${
              bas ? "bg-[var(--color-danger)]" : "bg-[var(--color-ok)]"
            }`}
            style={{ width: `${proportion * 100}%` }}
          />
        </div>

        <p
          className={`mt-1.5 text-[11px] ${bas ? "text-[var(--color-danger)]" : "text-ink-muted"}`}
        >
          {bas ? "Bientôt épuisés" : `sur ${nombre(solde.included)} ce mois-ci`}
        </p>
      </div>
    </div>
  );
}
