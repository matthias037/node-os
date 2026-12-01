"use client";

import { useState, type CSSProperties } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import {
  MOIS_OFFERTS_ANNUEL,
  PLANS,
  REMISE_ANNUELLE_POURCENT,
  economieAnnuelleCents,
  estPayant,
  prixPourPeriodiciteCents,
  tranchesAffichees,
  type BillingInterval,
  type PlanId,
} from "@/config/plans";
import {
  OFFRE_ESSENTIEL,
  eurosDe,
  forfaitConseille,
  lignesDeGrille,
  placesMaxEnLigne,
  prixDEntreprise,
  repartition,
} from "@/lib/billing/grille";
import { useValeurAnimee } from "@/lib/use-valeur-animee";
import { Comparateur } from "@/components/vitrine/comparateur";

/**
 * Les cartes de forfait, le curseur « Combien êtes-vous ? » et le choix
 * mensuel / annuel.
 *
 * ── Ce que ce composant ne décide pas ───────────────────────────────────────
 *
 * Aucun montant n'est écrit ici. Chaque prix est CALCULÉ par les fonctions de
 * `config/plans` — les mêmes que celles de la facturation, de l'exploitation et
 * des tests — pour la taille d'équipe choisie. Un montant écrit dans ce fichier
 * deviendrait faux au premier changement de tarif, et la page annoncerait un
 * prix que Stripe ne facture pas.
 *
 * ── Le curseur (29/09/2026) ─────────────────────────────────────────────────
 *
 * Demande de Matthias : « une barre qui glisse en fonction du nombre
 * d'utilisateurs, et le prix qui change en fonction ». Avec des prix
 * dégressifs, le prix d'UNE personne ne dit plus ce que paie une équipe : le
 * curseur la fait choisir, et chaque carte montre son total, le prix moyen par
 * personne et les tranches utilisées (« 3 × 33 € »). Le forfait conseillé suit
 * la taille : un forfait trop petit le dit au lieu d'afficher un prix qu'on ne
 * pourrait pas souscrire.
 *
 * Au repos, une personne : la carte montre 39 €, le prix que le héros annonce.
 *
 * ── Le mensuel reste le premier onglet ──────────────────────────────────────
 *
 * L'annuel est mis en avant par sa pastille, pas par la sélection par défaut :
 * un visiteur doit voir d'abord le prix qu'il a en tête — 39 € par mois — puis
 * découvrir qu'il peut le baisser. L'ordre inverse fait lire « 390 € » à
 * quelqu'un qui cherchait « 39 € », et le prix paraît dix fois trop cher
 * pendant la seconde où il comprend.
 */

export interface CarteForfait {
  id: PlanId;
  label: string;
  pour: string;
  credits: string;
  creditsQuand: string;
  sieges: string;
  inclus: string[];
  href: string;
  cta: string;
}

const personnes = (n: number) => `${n} personne${n > 1 ? "s" : ""}`;

/** La place du bouton du curseur, de 0 à 1 : la même formule pour la piste et les repères. */
const LARGEUR_BOUTON_REM = 1.5;
const aLaPosition = (fraction: number) =>
  `calc(${LARGEUR_BOUTON_REM / 2}rem + ${fraction} * (100% - ${LARGEUR_BOUTON_REM}rem))`;

export function Tarifs({ forfaits }: { forfaits: CarteForfait[] }) {
  const [periode, setPeriode] = useState<BillingInterval>("month");
  const [equipe, setEquipe] = useState(1);
  const conseille = forfaitConseille(equipe);
  // La hauteur réservée aux tranches : celle de la plus longue grille, en lignes.
  const lignesMax = Math.max(0, ...forfaits.filter((f) => estPayant(f.id)).map((f) => tranchesAffichees(f.id).length));

  return (
    <>
      <CurseurEquipe valeur={equipe} onChange={setEquipe} />

      <div className="mt-8 flex justify-center">
        <div
          role="tablist"
          aria-label="Périodicité de paiement"
          className="inline-flex rounded-full border border-line bg-canvas p-1"
        >
          {(
            [
              ["month", "Au mois"],
              ["year", "À l'année"],
            ] as Array<[BillingInterval, string]>
          ).map(([valeur, libelle]) => {
            const actif = periode === valeur;
            return (
              <button
                key={valeur}
                type="button"
                role="tab"
                aria-selected={actif}
                onClick={() => setPeriode(valeur)}
                className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13.5px] font-medium transition-colors ${
                  actif ? "bg-[var(--color-ink)] text-white" : "text-ink-muted hover:text-ink"
                }`}
              >
                {libelle}
                {valeur === "year" ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      actif ? "bg-white/15 text-white" : "bg-accent-soft text-[var(--color-accent-strong)]"
                    }`}
                  >
                    −{REMISE_ANNUELLE_POURCENT} %
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      <p className="mt-3 text-center text-[13px] text-ink-muted">
        {periode === "year"
          ? `${MOIS_OFFERTS_ANNUEL} mois offerts : vous en payez ${12 - MOIS_OFFERTS_ANNUEL}, vous en profitez 12. Mêmes logiciels, mêmes sièges, et les mêmes crédits chaque mois.`
          : "Sans engagement, résiliable à tout moment."}
      </p>

      <div className="mt-10 grid gap-5 lg:grid-cols-4">
        {forfaits.map((f) => (
          <Carte
            key={f.id}
            f={f}
            equipe={equipe}
            periode={periode}
            vedette={f.id === conseille}
            lignesMax={lignesMax}
          />
        ))}
      </div>

      {/* Le comparateur suit le même curseur : une seule taille d'équipe sur la page. */}
      <Comparateur equipe={equipe} />
    </>
  );
}

/**
 * « Combien êtes-vous ? » — de 1 au plafond du plus grand forfait en ligne, puis
 * une dernière position, « plus de 20 », qui mène à l'Enterprise.
 *
 * Le champ natif porte le clavier, le doigt et les lecteurs d'écran ; il est
 * transparent (`.curseur-equipe`, dans `globals.css`) et la piste est dessinée
 * dessous, avec la MÊME formule de position que les repères — sans quoi le
 * remplissage et le bouton se décalent vers les bords.
 */
function CurseurEquipe({ valeur, onChange }: { valeur: number; onChange: (n: number) => void }) {
  const max = placesMaxEnLigne();
  const auDela = valeur > max;
  const fraction = (v: number) => (v - 1) / max;
  const reperes = [1, ...Array.from({ length: Math.floor((max - 1) / 5) }, (_, i) => (i + 1) * 5)];

  return (
    <div className="mx-auto mt-12 max-w-xl">
      <div className="flex items-baseline justify-between gap-4">
        <label htmlFor="taille-equipe" className="text-[15px] font-medium text-ink">
          Combien êtes-vous ?
        </label>
        <output htmlFor="taille-equipe" className="text-[14px] text-ink-muted">
          {auDela ? "Plus de " : null}
          <span className="text-2xl font-semibold tabular-nums tracking-tight text-ink">{auDela ? max : valeur}</span>
          {auDela || valeur > 1 ? " personnes" : " personne"}
        </output>
      </div>

      <div className="relative mt-2 h-11">
        <div aria-hidden className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-line-strong" />
        <div
          aria-hidden
          className="absolute left-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-accent"
          style={{ width: aLaPosition(fraction(valeur)) }}
        />
        <input
          id="taille-equipe"
          type="range"
          min={1}
          max={max + 1}
          step={1}
          value={valeur}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-valuetext={auDela ? `Plus de ${max} personnes` : personnes(valeur)}
          className="curseur-equipe absolute inset-0 h-11 w-full"
        />
      </div>

      <div aria-hidden className="relative h-4 text-[12px] tabular-nums text-ink-faint">
        {reperes.map((r) => (
          <span key={r} className="absolute -translate-x-1/2" style={{ left: aLaPosition(fraction(r)) }}>
            {r}
          </span>
        ))}
        <span className="absolute right-0">{`${max}+`}</span>
      </div>

      <p className="mt-4 text-balance text-center text-[13px] text-ink-muted">
        Chaque personne paie le prix de sa tranche : ajouter quelqu&apos;un n&apos;augmente jamais le prix des
        autres.
      </p>
    </div>
  );
}

function Carte({
  f,
  equipe,
  periode,
  vedette,
  lignesMax,
}: {
  f: CarteForfait;
  equipe: number;
  periode: BillingInterval;
  vedette: boolean;
  lignesMax: number;
}) {
  const plan = PLANS[f.id];
  const payant = estPayant(f.id);
  const surDevis = plan.tranches === null;
  const tropPetit = equipe > plan.maxSeats;
  // Essentiel (16/10/2026) se paie au mois seulement : sous l'onglet « À
  // l'année », sa carte garde son prix mensuel et le dit.
  const auMois = periode === "year" && Boolean(plan.mensuelSeulement) ? "month" : periode;
  const totalCents = payant && !tropPetit ? prixPourPeriodiciteCents(f.id, equipe, auMois) : null;
  // Le crochet s'appelle à chaque rendu, qu'il y ait un total ou non (règle des crochets).
  // En CENTIMES : « 69,90 € », au centime, comme la caisse (18/10/2026).
  const totalAffiche = useValeurAnimee(totalCents === null ? 0 : totalCents);

  const facteur = auMois === "year" ? 12 - MOIS_OFFERTS_ANNUEL : 1;
  const tranches = payant ? tranchesAffichees(f.id) : [];
  // Un prix pour l'entreprise ne se détaille pas place par place : une seule
  // ligne, « jusqu'à 2 personnes … comprises ».
  const entreprise = prixDEntreprise(tranches);
  const lignes = entreprise
    ? [{ places: `1 ou ${plan.maxSeats} personnes : même prix`, prix: "" }]
    : lignesDeGrille(tranches.map((t) => ({ ...t, cents: t.cents * facteur })));
  // Un forfait trop petit pour l'équipe n'occupe aucune tranche : ses lignes
  // restent éteintes, sinon la carte qui dit « jusqu'à 7 personnes » aurait
  // l'air de facturer sept places.
  const comptes = entreprise
    ? [tropPetit ? 0 : 1]
    : tropPetit
      ? tranches.map(() => 0)
      : repartition(tranches, equipe);

  return (
    <div
      className={`flex h-full flex-col rounded-2xl border p-6 transition-colors ${
        vedette ? "border-accent bg-[var(--color-papier)]" : "border-line bg-canvas hover:border-line-strong"
      }`}
    >
      {/* La pastille prend sa place sur les quatre cartes, occupée ou non :
          sinon la seule carte qui la porte descend son titre de vingt-huit
          pixels, et la rangée entière perd sa ligne de base. Même raison pour
          la hauteur fixe de la phrase. */}
      <div className="mb-3 h-[1.375rem]">
        {vedette ? (
          <span className="w-fit whitespace-nowrap rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-accent-strong)]">
            {/* « pour 5 personnes » : la pastille dit POURQUOI elle a changé de carte. */}
            {equipe > placesMaxEnLigne() ? "Recommandé" : `Recommandé pour ${personnes(equipe)}`}
          </span>
        ) : null}
      </div>
      <h3 className="text-[17px] font-semibold text-ink">{f.label}</h3>
      <p className="mt-1 h-10 text-[13px] text-ink-muted">{f.pour}</p>

      {/* ── Le bloc du prix a une hauteur FIXE, sur quatre colonnes ────────
          Les quatre cartes sont lues comme un seul objet : leurs filets
          doivent s'aligner, quelle que soit la position du curseur. Empilées
          (téléphone, tablette), elles ne s'alignent sur rien : la hauteur
          réservée n'y laisserait que des trous. */}
      <div className="mt-5 lg:h-[5.375rem]">
        {tropPetit ? (
          <>
            <div className="pt-1.5 text-[19px] font-semibold leading-tight text-ink-muted">
              {`Jusqu'à ${personnes(plan.maxSeats)}`}
            </div>
            <div className="mt-1 text-[13px] text-ink-muted">{`Au-delà : ${PLANS[forfaitConseille(equipe)].labelFr}`}</div>
          </>
        ) : entreprise && totalCents !== null ? (
          /* Essentiel : le prix d'ENTRÉE en grand, le prix courant ensuite.
             Demandé le 16/10/2026 (« 1 euro puis 10 euros, ça vend mieux »).
             Les deux montants sont ceux de la caisse (`OFFRE_ESSENTIEL`), et
             le prix courant reste sur la carte, en clair : un prix d'appel qui
             cacherait le prix réel serait trompeur (art. L121-2). */
          <>
            <div className="text-3xl font-semibold leading-tight tracking-tight tabular-nums text-ink">
              {OFFRE_ESSENTIEL.premierMois}
            </div>
            <div className="mt-1 text-[13px] text-ink-muted">le premier mois</div>
            <div className="text-[13px] font-medium text-ink">
              {`puis ${OFFRE_ESSENTIEL.parMois} par mois`}
            </div>
          </>
        ) : totalCents !== null ? (
          <>
            <div className="text-3xl font-semibold leading-tight tracking-tight tabular-nums text-ink">
              {eurosDe(Math.round(totalAffiche))}
            </div>
            <div className="mt-1 text-[13px] text-ink-muted">
              {entreprise
                ? "par mois pour l'entreprise"
                : `${auMois === "year" ? "par an" : "par mois"} pour ${personnes(equipe)}`}
            </div>
            <div className="text-[13px] text-ink-muted">
              {entreprise
                ? `${OFFRE_ESSENTIEL.premierMois} le premier mois`
                : equipe === 1
                  ? "dégressif dès la 2e personne"
                  : `soit ${eurosDe(Math.round(totalCents / equipe))} par personne`}
            </div>
          </>
        ) : (
          <>
            <div className="text-3xl font-semibold leading-tight tracking-tight text-ink">
              {surDevis ? "Sur devis" : "0 €"}
            </div>
            {surDevis ? null : <div className="mt-1 text-[13px] text-ink-muted">pour toujours</div>}
          </>
        )}
      </div>

      {/* Les tranches, une par ligne : celles qu'occupe l'équipe choisie
          s'éclairent et disent combien de places elles comptent. Même hauteur
          réservée sur les quatre colonnes, occupée ou non. */}
      <dl
        className="mt-2 max-w-[15rem] text-[12px] leading-[1.125rem] lg:h-[var(--hauteur-tranches)]"
        style={{ "--hauteur-tranches": `${lignesMax * 1.125}rem` } as CSSProperties}
      >
        {lignes.map((l, i) => {
          const nb = comptes[i];
          return (
            <div
              key={l.places}
              className={`flex justify-between gap-3 transition-colors ${nb > 0 ? "text-ink-muted" : "text-ink-faint"}`}
            >
              <dt>{i === 0 && !entreprise ? `${l.places} personne` : l.places}</dt>
              <dd className={`tabular-nums ${nb > 0 ? "font-medium text-ink" : ""}`}>
                {nb > 0 && !entreprise ? `${nb} × ${l.prix}` : l.prix}
              </dd>
            </div>
          );
        })}
      </dl>

      {periode === "year" ? (
        <p className="mt-1 h-5 text-[13px] font-medium text-[var(--color-accent-strong)]">
          {/* Rien à annoncer sur le gratuit, le sur-devis ni un forfait trop
              petit — mais la place reste prise, pour l'alignement. */}
          {plan.mensuelSeulement
            ? "Au mois seulement"
            : payant && !tropPetit
              ? `${eurosDe(economieAnnuelleCents(f.id, equipe))} économisés par an`
              : ""}
        </p>
      ) : null}

      <p className="mt-4 border-t border-line pt-4 text-[13px] text-ink-muted">
        <span className="font-medium text-ink">{f.credits} crédits</span> {f.creditsQuand}
        <br />
        <span className="font-medium text-ink">{f.sieges}</span>
      </p>

      <ul className="mt-4 flex-1 space-y-1.5">
        {f.inclus.map((it) => (
          <li key={it} className="flex gap-2 text-[13px] text-ink-muted">
            <Check className="mt-0.5 size-3.5 shrink-0 text-accent" />
            {it}
          </li>
        ))}
      </ul>

      <Link
        href={f.href}
        className={`mt-6 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[14px] font-semibold transition-colors ${
          vedette
            ? "bg-accent text-white hover:bg-accent-hover"
            : "border border-line-strong bg-surface text-ink hover:bg-surface-2"
        }`}
      >
        {f.cta}
      </Link>
    </div>
  );
}
