"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Cookie, SlidersHorizontal } from "lucide-react";

import { useConsentement } from "@/components/rgpd/consentement-provider";
import { BoutonToutRefuser, ReglagesCookies } from "@/components/rgpd/reglages-cookies";

/**
 * Bandeau de consentement.
 *
 * ── Ce qui, dans ce composant, relève du droit et non du goût ───────────────
 *
 * • « Tout accepter » et « Tout refuser » sont côte à côte, de même taille et de
 *   même poids visuel. Un refus enfoui derrière un lien discret est le motif de
 *   sanction le plus fréquent en France.
 * • Aucun bouton de fermeture (« × ») : fermer sans choisir laisserait un état
 *   ambigu que la loi interpréterait comme un refus, alors que l'utilisateur
 *   croirait avoir été neutre. On demande un choix, explicite.
 * • Le bandeau ne bloque PAS la lecture de la page. Rien de non nécessaire n'est
 *   chargé tant qu'aucun choix n'est fait ; il n'y a donc rien à protéger
 *   derrière un mur, et un mur nuirait à l'accès à l'information légale.
 * • Il ne réapparaît pas à chaque page une fois le choix fait — six mois.
 */
export function BanniereCookies() {
  const { consentement, pret, toutAccepter, reglagesOuverts, ouvrirReglages, fermerReglages } =
    useConsentement();
  const [detail, setDetail] = useState(false);

  // `pret` évite le clignotement : tant que le cookie n'est pas lu, on n'affiche
  // rien plutôt qu'un bandeau qui disparaîtrait aussitôt.
  if (!pret) return null;

  const doitChoisir = consentement === null;
  if (!doitChoisir && !reglagesOuverts) return null;

  const ouvertEnReglages = reglagesOuverts || detail;

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label="Choix relatifs aux cookies"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-line bg-surface/98 backdrop-blur"
    >
      <div className="mx-auto max-w-3xl p-4 sm:p-6">
        <div className="flex items-start gap-3">
          <Cookie className="mt-0.5 size-5 shrink-0 text-ink-muted" />
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-ink">
              Vous décidez de ce que nous mesurons
            </h2>
            <p className="mt-1 text-[13px] text-ink-muted">
              Les cookies nécessaires au fonctionnement du service sont toujours
              actifs. Pour tout le reste, rien n&apos;est déposé sans votre accord —
              et refuser est aussi simple qu&apos;accepter. Vous pourrez revenir sur
              ce choix à tout moment.{" "}
              <Link
                href="/cookies"
                className="underline underline-offset-2 hover:text-ink"
              >
                En savoir plus
              </Link>
              .
            </p>

            {/* `pb-2` et 46vh : sans eux, le bouton « Enregistrer mes choix »
                se retrouvait masqué par la barre d'action qui suit — donc
                invisible pour qui ne pense pas à faire défiler. */}
            {ouvertEnReglages ? (
              <div className="mt-4 max-h-[46vh] overflow-y-auto pr-1 pb-2">
                <ReglagesCookies
                  compact
                  onEnregistre={() => {
                    setDetail(false);
                    fermerReglages();
                  }}
                />
              </div>
            ) : null}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={toutAccepter}
                className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-90"
              >
                <Check className="size-4" />
                Tout accepter
              </button>
              <BoutonToutRefuser />
              {!ouvertEnReglages ? (
                <button
                  type="button"
                  onClick={() => {
                    setDetail(true);
                    ouvrirReglages();
                  }}
                  className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-4 py-2 text-[13px] font-medium text-ink transition-colors hover:border-line-strong hover:bg-surface-2"
                >
                  <SlidersHorizontal className="size-4" />
                  Personnaliser
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Lien permanent de retrait, à poser en pied de page. */
export function LienReglagesCookies({ className = "" }: { className?: string }) {
  const { ouvrirReglages } = useConsentement();
  return (
    <button
      type="button"
      onClick={ouvrirReglages}
      className={`underline underline-offset-2 hover:text-ink ${className}`}
    >
      Gérer les cookies
    </button>
  );
}
