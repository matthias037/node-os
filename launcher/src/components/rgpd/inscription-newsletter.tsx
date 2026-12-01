"use client";

import { useState } from "react";
import { Check, Loader2 } from "lucide-react";

/**
 * Inscription à la lettre d'information, depuis le pied du site public.
 *
 * ── Une case à cocher, décochée ─────────────────────────────────────────────
 *
 * ⚠️  Le consentement doit être un acte POSITIF. Une case pré-cochée, ou une
 *     mention « en validant vous acceptez de recevoir nos actualités » glissée
 *     sous un autre formulaire, ne valent pas consentement — c'est le point le
 *     plus régulièrement sanctionné en matière de prospection.
 *
 *     D'où un formulaire à lui seul, avec sa propre case, décochée, et le bouton
 *     qui reste inerte tant qu'elle ne l'est pas.
 *
 * ── Et une réponse qui ne révèle rien ───────────────────────────────────────
 *
 * Le message de confirmation est le même pour une nouvelle inscription et pour
 * une adresse déjà présente. Dire « vous êtes déjà inscrit » ferait de ce
 * formulaire un moyen de vérifier si une adresse figure dans notre liste.
 */
export function InscriptionNewsletter({
  titre = "Recevoir nos actualités",
  grand = false,
}: {
  titre?: string;
  /** Le bloc de la page des nouveautés : mêmes champs, à la taille d'une section. */
  grand?: boolean;
} = {}) {
  const texte = grand ? "text-[15px]" : "text-[12px]";
  const petit = grand ? "text-[13px]" : "text-[11px]";
  const [email, setEmail] = useState("");
  const [accepte, setAccepte] = useState(false);
  const [etat, setEtat] = useState<"attente" | "envoi" | "fait">("attente");
  const [erreur, setErreur] = useState<string | null>(null);

  async function soumettre(e: React.FormEvent) {
    e.preventDefault();
    setEtat("envoi");
    setErreur(null);
    try {
      const r = await fetch("/api/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (!r.ok) {
        const d = (await r.json().catch(() => null)) as { error?: string } | null;
        throw new Error(d?.error ?? "L'inscription n'a pas abouti.");
      }
      setEtat("fait");
    } catch (err) {
      setErreur(err instanceof Error ? err.message : "L'inscription n'a pas abouti.");
      setEtat("attente");
    }
  }

  if (etat === "fait") {
    return (
      <p className={`flex items-center gap-2 ${texte} text-ink-muted`}>
        <Check className="size-3.5 text-[var(--color-ok)]" />
        C&apos;est noté. Vous pourrez vous désinscrire d&apos;un clic depuis
        n&apos;importe quel message.
      </p>
    );
  }

  return (
    <form onSubmit={soumettre} className={grand ? "space-y-3" : "space-y-2"}>
      {/* Le titre n'est pas un intertitre : le bloc qui le porte a le sien. */}
      {grand ? null : <p className="text-[12px] font-medium text-ink">{titre}</p>}
      <div className="flex flex-wrap gap-2">
        <input
          type="email"
          required
          value={email}
          onChange={(ev) => setEmail(ev.target.value)}
          placeholder="vous@entreprise.fr"
          aria-label="Votre adresse e-mail"
          className={`min-w-0 flex-1 rounded-lg border border-line bg-surface ${grand ? "px-4 py-3" : "px-3 py-1.5"} ${texte} text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-accent`}
        />
        <button
          type="submit"
          disabled={!accepte || etat === "envoi" || !email.trim()}
          className={
            grand
              ? "inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-accent)] px-5 py-3 text-[15px] font-medium text-[var(--color-accent-ink)] transition-colors hover:bg-[var(--color-accent-hover)] disabled:opacity-50"
              : "inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-[12px] font-medium text-ink transition-colors hover:bg-surface-hover disabled:opacity-50"
          }
        >
          {etat === "envoi" ? <Loader2 className="size-3 animate-spin" /> : null}
          S&apos;inscrire
        </button>
      </div>

      <label className={`flex cursor-pointer items-start gap-2 ${petit} leading-relaxed text-ink-muted`}>
        <input
          type="checkbox"
          checked={accepte}
          onChange={(ev) => setAccepte(ev.target.checked)}
          className="mt-0.5 size-3.5 shrink-0 rounded border-line accent-accent"
        />
        <span>
          J&apos;accepte de recevoir les actualités de NØDE OS. Quelques messages
          par an, jamais de publicité de tiers, et une désinscription en un clic
          dans chacun.
        </span>
      </label>

      {erreur ? <p className={`${petit} text-[var(--color-danger)]`}>{erreur}</p> : null}
    </form>
  );
}
