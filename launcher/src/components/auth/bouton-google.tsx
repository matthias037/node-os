"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

/**
 * Connexion par compte Google.
 *
 * ── Un seul fournisseur, et c'est délibéré ──────────────────────────────────
 *
 * Pas de Facebook. NØDE OS s'adresse à des entreprises : le compte
 * professionnel d'un dirigeant de PME est chez Google Workspace ou Microsoft,
 * pas sur un réseau social. Ajouter un fournisseur, c'est ajouter un secret à
 * faire tourner, une politique de confidentialité à mettre à jour et un chemin
 * d'authentification de plus à auditer — pour une commodité que personne
 * n'utiliserait ici.
 *
 * ── Le bouton est large, le logo est officiel ───────────────────────────────
 *
 * Le logo Google est tracé en SVG plutôt que chargé en image : c'est une
 * ressource de moins à servir, et surtout il ne casse pas si le fichier
 * disparaît. Les couleurs sont celles de la charte Google, qui impose de ne pas
 * les altérer.
 */

export function BoutonGoogle({
  libelle = "Continuer avec Google",
  action = "connexion",
  desactive = false,
}: {
  libelle?: string;
  /** `inscription` crée un espace ; `connexion` rejoint un espace existant. */
  action?: "connexion" | "inscription";
  desactive?: boolean;
}) {
  const [pending, setPending] = useState(false);

  return (
    <button
      type="button"
      disabled={desactive || pending}
      onClick={() => {
        setPending(true);
        // Navigation PLEINE PAGE et non `fetch` : le fournisseur doit poser ses
        // propres cookies et afficher son écran de consentement. Une requête en
        // arrière-plan ne le permettrait pas.
        window.location.href = `/api/auth/google/start?action=${action}`;
      }}
      className="flex w-full items-center justify-center gap-3 rounded-lg border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink transition-colors hover:border-line-strong hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? (
        <Loader2 className="size-4 animate-spin text-ink-muted" />
      ) : (
        <LogoGoogle />
      )}
      {pending ? "Redirection…" : libelle}
    </button>
  );
}

/** Logo Google officiel. Les couleurs ne doivent pas être modifiées. */
function LogoGoogle() {
  return (
    <svg viewBox="0 0 18 18" className="size-[18px] shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z"
      />
      <path
        fill="#FBBC05"
        d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3-2.33Z"
      />
      <path
        fill="#EA4335"
        d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.9 11.43 0 9 0A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z"
      />
    </svg>
  );
}

/**
 * Séparateur « ou » entre l'identification par fournisseur et le formulaire.
 *
 * Les deux traits sont des `<span>` décoratifs plutôt qu'un `<hr>` : un lecteur
 * d'écran annoncerait deux séparateurs de section là où il n'y en a pas.
 */
export function SeparateurOu() {
  return (
    <div className="flex items-center gap-3" aria-hidden="true">
      <span className="h-px flex-1 bg-line" />
      <span className="text-xs text-ink-faint">ou</span>
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}
