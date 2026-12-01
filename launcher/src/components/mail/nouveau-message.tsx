"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PenSquare, X } from "lucide-react";
import {
  FormulaireMessage,
  type Expediteur,
} from "@/components/mail/formulaire-message";

/**
 * « Nouveau message » — ce qui manquait pour que la messagerie serve.
 *
 * ── Le manque le plus grave du module ───────────────────────────────────────
 *
 * Le propriétaire l'a formulé sans détour : « avec celle actuelle je ne peux
 * même pas envoyer de messages ». C'était exact. On pouvait répondre, on
 * pouvait transférer, on pouvait expédier un devis depuis l'ERP — mais écrire à
 * quelqu'un était impossible. Une messagerie dont le premier geste est absent
 * n'est pas une messagerie.
 *
 * ── Pourquoi le bouton est le SEUL « primary » de l'écran ───────────────────
 *
 * C'est l'action que l'on vient faire. Tout le reste — chercher, changer de
 * boîte, répondre — découle d'un message déjà présent. Deux boutons primaires
 * sur un écran, et aucun des deux ne se voit.
 */
export function NouveauMessage({
  expediteurs,
  destinatairesInitiaux = "",
  objetInitial = "",
  corpsInitial = "",
  ouvertAuChargement = false,
}: {
  expediteurs: Expediteur[];
  /** Prérempli par une proposition de l'assistant, ou par un lien. */
  destinatairesInitiaux?: string;
  objetInitial?: string;
  /** Corps proposé par l'assistant. */
  corpsInitial?: string;
  ouvertAuChargement?: boolean;
}) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(ouvertAuChargement);
  const declencheur = useRef<HTMLButtonElement>(null);

  /**
   * Ce que la fenêtre propose — et un numéro : un formulaire NEUF à chaque lien suivi.
   *
   * ⚠️  Sa conversation du 14/10/2026 : « Ouvrir le message prérempli » ne
   *     s'affichait pas. Le bouton de l'assistant mène à /mail?composer=1&… :
   *     depuis la messagerie elle-même, c'est une navigation SANS rechargement.
   *     Le composant restait monté, et `useState(ouvertAuChargement)` ne se relit
   *     qu'au montage — la fenêtre restait fermée, sur ses anciennes valeurs.
   */
  const [propose, setPropose] = useState({ a: destinatairesInitiaux, objet: objetInitial, corps: corpsInitial, n: 0 });

  // Un NOUVEAU lien suivi : la fenêtre s'ouvre sur ses valeurs. Ajusté pendant le
  // rendu, en comparant au dernier lien vu — la façon que React recommande pour
  // un état qui suit ses propriétés (un effet ferait un rendu de trop).
  const lien = ouvertAuChargement ? [destinatairesInitiaux, objetInitial, corpsInitial].join("\u0000") : "";
  const [dernierLien, setDernierLien] = useState(lien);
  if (lien !== dernierLien) {
    setDernierLien(lien);
    if (lien) {
      setPropose((p) => ({ a: destinatairesInitiaux, objet: objetInitial, corps: corpsInitial, n: p.n + 1 }));
      setOuvert(true);
    }
  }

  // L'adresse est rendue propre : le même bouton, recliqué, mène encore quelque
  // part — une adresse identique à celle de la page ne déclenche rien.
  useEffect(() => {
    if (!lien) return;
    const url = new URL(window.location.href);
    for (const cle of ["composer", "a", "objet", "corps"]) url.searchParams.delete(cle);
    router.replace(`${url.pathname}${url.search}`, { scroll: false });
  }, [lien, router]);

  /**
   * Échap ferme, et le focus revient au bouton.
   *
   * ⚠️  Sans le retour de focus, un utilisateur au clavier se retrouve au début
   *     du document après chaque fermeture — c'est la faute d'accessibilité la
   *     plus courante des fenêtres modales, et la plus simple à éviter.
   */
  const fermer = useCallback(() => {
    setOuvert(false);
    declencheur.current?.focus();
  }, []);

  useEffect(() => {
    if (!ouvert) return;
    const surTouche = (e: KeyboardEvent) => {
      if (e.key === "Escape") fermer();
    };
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, [ouvert, fermer]);

  // ⚠️  Aucune boîte d'envoi : on n'affiche PAS un bouton qui ouvrirait une
  //     fenêtre incapable d'expédier. L'écran renvoie ailleurs — voir la page.
  if (expediteurs.length === 0) return null;

  return (
    <>
      <button
        ref={declencheur}
        type="button"
        data-visite="mail-nouveau"
        onClick={() => setOuvert(true)}
        className="inline-flex items-center gap-2 rounded-xl bg-accent px-3.5 py-2 text-[13px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
      >
        <PenSquare className="size-4" />
        Nouveau message
      </button>

      {ouvert ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Nouveau message"
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/30 p-0 backdrop-blur-sm sm:items-center sm:p-6"
          onMouseDown={(e) => {
            // Fermeture au clic sur le fond, jamais sur un glissement parti de
            // l'intérieur : sélectionner le texte du message fermait la fenêtre.
            if (e.target === e.currentTarget) fermer();
          }}
        >
          <div className="animate-rise flex max-h-full w-full max-w-2xl flex-col overflow-y-auto rounded-t-2xl border border-line bg-surface p-5 sm:rounded-2xl">
            <div className="mb-4 flex items-start justify-between gap-4">
              <h2 className="text-[15px] font-semibold text-ink">Nouveau message</h2>
              <button
                type="button"
                onClick={fermer}
                aria-label="Fermer"
                className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-surface-2 hover:text-ink"
              >
                <X className="size-4" />
              </button>
            </div>

            <FormulaireMessage
              key={propose.n}
              forme="nouveau"
              expediteurs={expediteurs}
              destinatairesInitiaux={propose.a}
              objetImpose={propose.objet}
              texteInitial={propose.corps}
              onEnvoye={fermer}
              onAnnuler={fermer}
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
