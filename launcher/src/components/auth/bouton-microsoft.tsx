"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

/**
 * Connexion par compte Microsoft 365.
 *
 * ── Pourquoi ce second fournisseur, alors que le premier disait « un seul » ──
 *
 * Le commentaire de `bouton-google.tsx` écartait Facebook, pas Microsoft : il
 * citait d'ailleurs « Google Workspace ou Microsoft » comme les deux endroits
 * où vit le compte professionnel d'un dirigeant de PME. Microsoft 365 est le
 * plus répandu des deux dans les entreprises françaises ; s'en tenir à Google
 * revenait à demander à la majorité des prospects de retenir un mot de passe de
 * plus.
 *
 * Le raisonnement d'origine reste valable pour tout le reste : un fournisseur
 * de plus, c'est un secret à faire tourner et un chemin d'authentification à
 * auditer. On s'arrête à ces deux-là.
 *
 * ── Le libellé dit « Microsoft », pas « Microsoft 365 » ──────────────────────
 *
 * Les règles de marque de Microsoft imposent « Sign in with Microsoft » — la
 * marque de l'identité, pas celle de la suite bureautique. Un compte Entra
 * d'une entreprise sans abonnement 365 fonctionne tout aussi bien.
 *
 * ⚠️  Le parcours n'accepte QUE les comptes professionnels ou scolaires. Un
 *     compte personnel (outlook.com, hotmail.fr) est refusé, à dessein :
 *     Microsoft ne garantit pas la vérification de l'adresse sur ces comptes.
 *     Voir `lib/oauth/microsoft.ts`.
 */

export function BoutonMicrosoft({
  libelle = "Continuer avec Microsoft",
  action = "connexion",
  desactive = false,
}: {
  libelle?: string;
  /** `inscription` pré-remplit le questionnaire ; `connexion` ouvre l'espace. */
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
        // propres cookies et afficher son écran de consentement.
        window.location.href = `/api/auth/microsoft/start?action=${action}`;
      }}
      className="flex w-full items-center justify-center gap-3 rounded-lg border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink transition-colors hover:border-line-strong hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? (
        <Loader2 className="size-4 animate-spin text-ink-muted" />
      ) : (
        <LogoMicrosoft />
      )}
      {pending ? "Redirection…" : libelle}
    </button>
  );
}

/**
 * Logo Microsoft officiel — les quatre carrés.
 *
 * Tracé en SVG plutôt que chargé en image : une ressource de moins à servir, et
 * il ne casse pas si le fichier disparaît. Les quatre couleurs sont celles de la
 * charte Microsoft, qui impose de ne pas les altérer et de conserver les carrés
 * séparés par un intervalle.
 */
function LogoMicrosoft() {
  return (
    <svg viewBox="0 0 18 18" className="size-[18px] shrink-0" aria-hidden="true">
      <rect x="0" y="0" width="8.4" height="8.4" fill="#F25022" />
      <rect x="9.6" y="0" width="8.4" height="8.4" fill="#7FBA00" />
      <rect x="0" y="9.6" width="8.4" height="8.4" fill="#00A4EF" />
      <rect x="9.6" y="9.6" width="8.4" height="8.4" fill="#FFB900" />
    </svg>
  );
}
