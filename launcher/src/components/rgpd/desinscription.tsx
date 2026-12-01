"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Loader2 } from "lucide-react";

/**
 * Le geste de désinscription, en un clic et sans rien demander.
 *
 * ── Ce que cet écran ne fait pas, et c'est délibéré ─────────────────────────
 *
 * Il ne demande pas pourquoi, ne propose pas de « recevoir moins souvent », et
 * ne cache pas le bouton derrière une question. Un formulaire de rétention à ce
 * moment-là n'obtient jamais qu'une chose : le clic sur « Signaler comme spam »,
 * qui abîme la réputation de tout notre domaine — donc les invitations et les
 * réinitialisations de mot de passe de tous nos clients.
 */
export function Desinscription({ jeton }: { jeton: string }) {
  const [etat, setEtat] = useState<"attente" | "envoi" | "fait">("attente");

  async function confirmer() {
    setEtat("envoi");
    try {
      await fetch(`/api/newsletter/desinscription?jeton=${encodeURIComponent(jeton)}`, {
        method: "DELETE",
      });
    } catch {
      // Sans conséquence pour l'utilisateur : la route répond toujours 200, et
      // afficher une erreur ici ferait douter quelqu'un qui a bien cliqué.
    }
    setEtat("fait");
  }

  if (etat === "fait") {
    return (
      <div className="space-y-4">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-ink">
          <Check className="size-6 text-[var(--color-ok)]" />
          C&apos;est fait
        </h1>
        <p className="text-sm leading-relaxed text-ink-muted">
          Vous ne recevrez plus notre lettre d&apos;information. Les messages liés
          à votre compte — factures, réinitialisation de mot de passe, alertes de
          sécurité — continuent d&apos;arriver : ce ne sont pas des envois
          commerciaux, et s&apos;en désinscrire reviendrait à ne plus pouvoir
          utiliser le service.
        </p>
        <Link href="/" className="inline-block text-sm text-accent-strong hover:underline">
          Retour à l&apos;accueil
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight text-ink">
        Ne plus recevoir la lettre d&apos;information
      </h1>
      <p className="text-sm leading-relaxed text-ink-muted">
        Un clic suffit. Nous ne vous demanderons ni votre adresse, ni de motif.
      </p>
      <button
        type="button"
        onClick={() => void confirmer()}
        disabled={etat === "envoi"}
        className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-60"
      >
        {etat === "envoi" ? <Loader2 className="size-4 animate-spin" /> : null}
        Confirmer ma désinscription
      </button>
      <p className="text-xs leading-relaxed text-ink-faint">
        Nous conservons la trace de votre opposition — c&apos;est ce qui garantit
        qu&apos;un futur envoi ne vous atteindra pas. Aucune autre donnée
        n&apos;est conservée de ce fait.
      </p>
    </div>
  );
}
