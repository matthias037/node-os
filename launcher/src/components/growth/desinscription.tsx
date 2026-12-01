"use client";

import { useState } from "react";
import { Check, Loader2, MailX } from "lucide-react";

export function DesinscriptionGrowth({ jeton }: { jeton: string }) {
  const [etat, setEtat] = useState<"attente" | "envoi" | "fait" | "erreur">("attente");

  async function confirmer() {
    setEtat("envoi");
    try {
      const r = await fetch(`/api/growth/desinscription?j=${encodeURIComponent(jeton)}`, { method: "POST" });
      setEtat(r.ok ? "fait" : "erreur");
    } catch {
      setEtat("erreur");
    }
  }

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-lg flex-col justify-center px-6 py-16">
      <div className="rounded-2xl border border-line bg-surface p-6 shadow-xs sm:p-8">
        <span className="grid size-10 place-items-center rounded-xl bg-surface-2 text-ink-muted">
          {etat === "fait" ? <Check className="size-5 text-[var(--color-ok)]" /> : <MailX className="size-5" />}
        </span>
        {etat === "fait" ? (
          <>
            <h1 className="mt-4 text-xl font-semibold tracking-tight text-ink">C&apos;est fait</h1>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted">
              Vous ne recevrez plus de messages automatiques de cette entreprise. Les messages
              qu&apos;une personne vous écrirait elle-même ne sont pas concernés.
            </p>
          </>
        ) : (
          <>
            <h1 className="mt-4 text-xl font-semibold tracking-tight text-ink">Ne plus recevoir de messages</h1>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted">
              Vous avez reçu un message automatique d&apos;une entreprise qui utilise NØDE OS. En
              confirmant, votre adresse ne recevra plus aucune de ses séquences — ni celle-ci, ni
              les suivantes. Aucun compte, aucune saisie : le lien suffit.
            </p>
            {!jeton ? (
              <p className="mt-4 text-sm text-[var(--color-danger)]">Ce lien est incomplet : ouvrez-le depuis le message reçu.</p>
            ) : null}
            {etat === "erreur" ? (
              <p className="mt-4 text-sm text-[var(--color-danger)]">La demande n&apos;a pas pu être enregistrée. Réessayez dans un instant.</p>
            ) : null}
            <button
              type="button"
              onClick={() => void confirmer()}
              disabled={!jeton || etat === "envoi"}
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
            >
              {etat === "envoi" ? <Loader2 className="size-4 animate-spin" /> : <MailX className="size-4" />}
              Confirmer
            </button>
          </>
        )}
      </div>
    </main>
  );
}
