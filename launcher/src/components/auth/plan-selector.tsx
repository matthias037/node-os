"use client";

import { Check, Minus, Star } from "lucide-react";
import { planOf, prixPremierSiegeCents, tranchesAffichees, type PlanId } from "@/config/plans";
import { eurosDe, grilleEnPhrase } from "@/lib/billing/grille";

/**
 * Sélecteur de forfait — première étape du tunnel d'inscription.
 *
 * ── Pourquoi les chiffres ne sont pas écrits ici ─────────────────────────────
 *
 * Crédits, sièges et prix sont lus dans `config/plans.ts`, qui est la source de
 * vérité côté serveur. Les recopier dans cette carte créerait deux versions de la
 * grille tarifaire, qui divergeraient au premier ajustement — et un écran qui
 * annonce 3 000 crédits pendant que le serveur en accorde 2 000 est pire qu'un
 * écran laid.
 *
 * Seul le discours commercial (accroche, points forts, limites) est propre à ce
 * fichier : il n'a pas d'équivalent côté serveur.
 *
 * ── Le forfait Enterprise n'apparaît pas ─────────────────────────────────────
 *
 * Il est établi sur devis, donc non souscriptible en autonomie. Le proposer dans
 * un tunnel qui débouche sur un paiement mènerait à une impasse — la route
 * `/api/stripe/checkout` le refuse explicitement.
 */

interface PlanPresentation {
  id: PlanId;
  tagline: string;
  /** Mis en avant : carte accentuée et badge. */
  featured?: boolean;
  badge?: string;
  /** Ce que le forfait apporte, formulé côté bénéfice. */
  strengths: string[];
  /**
   * Ce qu'il ne couvre PAS.
   *
   * Affiché volontairement, et pas seulement pour l'honnêteté : les limites du
   * Freemium sont l'argument le plus efficace en faveur du Starter, et connaître
   * le plafond d'un forfait évite la déception qui suit la souscription.
   */
  limits: string[];
}

const PRESENTATION: PlanPresentation[] = [
  {
    id: "freemium",
    tagline: "Pour découvrir NØDE OS, sans carte bancaire.",
    strengths: [
      "CRM commercial complet",
      "Conversation IA illimitée en nombre de sujets",
      "Aucun engagement, aucune expiration",
    ],
    limits: [
      "2 utilisateurs maximum",
      "Pas d'ERP, ni facturation, ni gestion des stocks",
      "Pas de RH, de planning Gantt ni de messagerie IA",
      "200 crédits par mois, soit environ 200 questions simples",
    ],
  },
  {
    id: "starter",
    tagline: "La suite de gestion complète, pour une équipe qui travaille vraiment.",
    featured: true,
    badge: "Le plus choisi",
    strengths: [
      "Tout le Freemium, sans ses plafonds",
      "ERP, facturation, stocks et comptabilité",
      "RH & paie, planning Gantt, messagerie IA",
      "Sessions IA : vos réunions transcrites et résumées",
      "15× plus de crédits et 3× plus d'utilisateurs que le Freemium",
    ],
    limits: [
      "Outils de prospection et de veille non inclus",
      "Mode Max Effort (raisonnement profond) réservé au Pro Business",
    ],
  },
  {
    id: "pro_business",
    tagline: "Pour les équipes qui veulent l'IA en première ligne.",
    strengths: [
      "Tout le Starter",
      "MarketSeek : études de marché multi-sources",
      "Autopilot : veilles et rapports planifiés",
      "Growth Engine : prospection et stratégie commerciale",
      "Mode Max Effort pour les analyses complexes",
    ],
    limits: [
      "Coût par utilisateur plus élevé",
      "Les outils avancés prennent tout leur sens au-delà de 10 personnes",
    ],
  },
];

/**
 * Prix affiché. La tarification est AU SIÈGE, et DÉGRESSIVE depuis le
 * 29/09/2026 : on montre le prix de la première personne, puis la suite de la
 * grille — un seul montant ferait croire que chaque personne coûte autant.
 */
function priceLabel(plan: PlanId): { amount: string; unit: string | null; suite: string | null } {
  const cents = prixPremierSiegeCents(plan);
  if (cents === null) return { amount: "Sur devis", unit: null, suite: null };
  if (cents === 0) return { amount: "Gratuit", unit: null, suite: null };

  const tranches = tranchesAffichees(plan);
  const suite = tranches.length > 1 ? `puis ${grilleEnPhrase(tranches.slice(1))}` : null;
  return { amount: eurosDe(cents), unit: "par mois pour la 1re personne", suite };
}

function PlanCard({
  presentation,
  selected,
  onSelect,
}: {
  presentation: PlanPresentation;
  selected: boolean;
  onSelect: () => void;
}) {
  const definition = planOf(presentation.id);
  const price = priceLabel(presentation.id);
  const featured = Boolean(presentation.featured);

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={[
        "relative flex h-full cursor-pointer flex-col rounded-2xl border text-left transition-all",
        selected
          ? "border-accent ring-2 ring-accent/40 shadow-[0_8px_24px_rgba(16,24,40,0.10)]"
          : featured
            ? "border-accent/40 shadow-[0_4px_16px_rgba(16,24,40,0.06)] hover:border-accent/70"
            : "border-line hover:border-line-strong",
        featured ? "bg-surface" : "bg-surface",
      ].join(" ")}
    >
      {presentation.badge ? (
        <span className="absolute -top-3 right-5 inline-flex items-center gap-1 rounded-full border border-accent/30 bg-accent px-2.5 py-1 text-[11px] font-semibold text-accent-ink shadow-sm">
          <Star className="size-3 fill-current" />
          {presentation.badge}
        </span>
      ) : null}

      {/* ── En-tête : nom, accroche, prix ─────────────────────────────────── */}
      <div
        className={`space-y-1.5 rounded-t-2xl px-5 pb-3 pt-4 ${
          featured ? "bg-accent/[0.04]" : ""
        }`}
      >
        <div className="space-y-1">
          <h4 className="text-base font-bold tracking-tight text-ink">
            {definition.labelFr}
          </h4>
          <p className="line-clamp-2 text-[11px] leading-snug text-ink-muted">
            {presentation.tagline}
          </p>
        </div>

        {/* Montant sur sa propre ligne, unité dessous. Juxtaposés, « 29 € » se
            coupait entre le chiffre et le symbole à la largeur d'une carte. */}
        <div>
          <div className="whitespace-nowrap text-xl font-extrabold tracking-tight text-ink">
            {price.amount}
          </div>
          {price.unit ? (
            <div className="mt-0.5 text-[11px] font-medium text-ink-muted">
              {price.unit}
            </div>
          ) : null}
          {price.suite ? (
            <div className="mt-0.5 text-[11px] leading-snug text-ink-faint">{price.suite}</div>
          ) : null}
        </div>

        {/* Chiffres tirés de la définition serveur : impossible qu'ils divergent. */}
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] font-medium text-ink-muted">
          <span>
            <strong className="text-ink">
              {new Intl.NumberFormat("fr-FR").format(definition.monthlyCredits)}
            </strong>{" "}
            crédits IA / mois
          </span>
          <span>
            jusqu&apos;à <strong className="text-ink">{definition.maxSeats}</strong>{" "}
            utilisateurs
          </span>
        </div>
      </div>

      <div className="border-t border-line" />

      {/* ── Points forts ──────────────────────────────────────────────────── */}
      <div className="flex-1 space-y-2.5 px-5 py-3">
        <ul className="space-y-2.5">
          {presentation.strengths.map((item) => (
            <li key={item} className="flex items-start gap-2.5">
              <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" />
              <span className="text-xs leading-snug text-ink">{item}</span>
            </li>
          ))}
        </ul>

        {/* ── Limites ─────────────────────────────────────────────────────────
            Annoncées franchement. Les découvrir après paiement coûte bien plus
            cher, en confiance, que de les lire avant. */}
        {presentation.limits.length > 0 ? (
            /* ── Repliées, mais TOUJOURS LÀ ───────────────────────────────
               Dépliées, les trois cartes dépassaient l'écran de 700 px : le
               visiteur devait faire défiler pour comparer, ce qui est
               exactement ce qu'on lui demande de faire à cet instant.

               `<details>` plutôt qu'un état React : le repli marche sans
               JavaScript, le contenu reste dans le document — donc trouvable
               par la recherche du navigateur — et le libellé annonce ce qu'on y
               trouve. Les supprimer eût été malhonnête ; les imposer rendait la
               comparaison impossible. */
            <details className="group rounded-xl bg-surface-2 px-3.5 py-2.5">
              <summary className="cursor-pointer list-none text-[11px] font-semibold uppercase tracking-wide text-ink-faint marker:content-none">
              Ce forfait ne couvre pas
                <span className="ml-1 font-normal normal-case tracking-normal group-open:hidden">
                  ({presentation.limits.length}) — voir
                </span>
              </summary>
            <ul className="space-y-2">
              {presentation.limits.map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <Minus className="mt-0.5 size-3.5 shrink-0 text-ink-faint" />
                  <span className="text-[13px] leading-relaxed text-ink-muted">
                    {item}
                  </span>
                </li>
              ))}
            </ul>
            </details>
        ) : null}
      </div>

      {/* ── Pied : état de sélection ──────────────────────────────────────── */}
      <div className="px-5 pb-4">
        <span
          className={[
            "flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-colors",
            selected
              ? "bg-accent text-accent-ink"
              : featured
                ? "border border-accent/40 bg-accent/5 text-accent"
                : "border border-line bg-surface text-ink",
          ].join(" ")}
        >
          {selected ? (
            <>
              <Check className="size-4" />
              Forfait sélectionné
            </>
          ) : (
            `Choisir ${definition.labelFr}`
          )}
        </span>
      </div>
    </button>
  );
}

export function PlanSelector({
  value,
  onChange,
}: {
  value: PlanId;
  onChange: (plan: PlanId) => void;
}) {
  return (
    <div className="space-y-6">
      <div className="space-y-1.5 text-center">
        <h3 className="text-xl font-bold tracking-tight text-ink">
          Un forfait qui grandit avec vous
        </h3>
        <p className="mx-auto max-w-lg text-xs leading-relaxed text-ink-muted">
          Il détermine les logiciels dont vous disposerez. Vous pourrez en changer à
          tout moment — vos données et votre configuration sont conservées.
        </p>
      </div>

      {/* `items-stretch` : les cartes gardent la même hauteur malgré des listes
          de longueurs différentes, sinon la comparaison devient pénible. */}
      <div className="grid items-stretch gap-5 md:grid-cols-3">
        {PRESENTATION.map((presentation) => (
          <PlanCard
            key={presentation.id}
            presentation={presentation}
            selected={value === presentation.id}
            onSelect={() => onChange(presentation.id)}
          />
        ))}
      </div>

      <p className="text-center text-[11px] leading-relaxed text-ink-faint">
        Besoin de plus de 20 utilisateurs, d&apos;une instance dédiée ou de vos
        propres clés API ? Le forfait Enterprise est établi sur devis —{" "}
        <a href="mailto:contact@nodeos.fr" className="font-medium text-ink-muted underline">
          écrivez-nous
        </a>
        .
      </p>
    </div>
  );
}
