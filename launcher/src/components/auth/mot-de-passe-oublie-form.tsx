"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertCircle, ArrowLeft, Loader2, MailCheck } from "lucide-react";

/**
 * Demande de réinitialisation.
 *
 * ── L'écran ne dit jamais si le compte existe ───────────────────────────────
 *
 * Le serveur répond la même chose pour une adresse connue et une adresse
 * inconnue (cf. `/api/auth/password/forgot`), et cet écran doit tenir la même
 * ligne : « si un compte existe à cette adresse ». Un message triomphant
 * (« e-mail envoyé ! ») trahirait l'existence du compte aussi sûrement qu'un
 * code HTTP différent, et transformerait la page en annuaire de nos clients.
 *
 * La formulation prudente a un coût — la personne ne sait pas avec certitude
 * que son message part — compensé par le rappel de vérifier ses indésirables et
 * par la possibilité de recommencer.
 */
export function MotDePasseOublieForm() {
  const searchParams = useSearchParams();
  // L'adresse vient de l'écran de connexion : on ne la fait pas retaper.
  const [email, setEmail] = useState(() => searchParams.get("email") ?? "");
  const [envoi, setEnvoi] = useState(false);
  const [envoye, setEnvoye] = useState(false);
  const [emailActif, setEmailActif] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);

  async function soumettre(event: React.FormEvent) {
    event.preventDefault();
    setEnvoi(true);
    setErreur(null);
    try {
      const reponse = await fetch("/api/auth/password/forgot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (reponse.status === 429) {
        setErreur(
          "Trop de demandes. Patientez quelques minutes avant de réessayer.",
        );
        return;
      }
      const corps = (await reponse.json().catch(() => ({}))) as {
        emailActif?: boolean;
      };
      setEmailActif(corps.emailActif !== false);
      setEnvoye(true);
    } catch {
      setErreur("Le service est momentanément indisponible. Réessayez.");
    } finally {
      setEnvoi(false);
    }
  }

  if (envoye) {
    return (
      <div className="space-y-5">
        <div className="animate-rise flex items-start gap-3 rounded-xl border border-line bg-surface-2 px-4 py-3.5">
          <MailCheck className="mt-0.5 size-4 shrink-0 text-[var(--color-ok)]" />
          <div className="space-y-1.5">
            <p className="text-sm text-ink">
              Si un compte existe à cette adresse, un lien vient d&apos;y être
              envoyé.
            </p>
            <p className="text-[13px] text-ink-muted">
              Il est valable une heure et ne sert qu&apos;une fois. Pensez à
              regarder vos indésirables.
            </p>
          </div>
        </div>

        {/* Une instance sans messagerie ne peut rien envoyer. Le taire
            laisserait la personne attendre indéfiniment un message qui
            n'existe pas. */}
        {!emailActif ? (
          <p className="rounded-xl border border-line bg-[var(--color-danger-soft)] px-4 py-3 text-[13px] text-ink">
            Aucune messagerie n&apos;est configurée sur cet espace : le message
            ne partira pas. Contactez la personne qui administre votre espace
            pour qu&apos;elle réinitialise votre accès.
          </p>
        ) : null}

        <a
          href="/login"
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-muted transition-colors hover:text-ink"
        >
          <ArrowLeft className="size-3.5" />
          Retour à la connexion
        </a>
      </div>
    );
  }

  return (
    <form onSubmit={soumettre} className="space-y-5">
      <div className="space-y-2">
        <label htmlFor="email" className="block text-sm font-medium text-ink-muted">
          Adresse e-mail
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          autoFocus
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="vous@entreprise.fr"
          className="w-full rounded-lg border border-line bg-surface-2 px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-faint transition-colors hover:border-line-strong focus:border-accent focus:outline-none"
        />
      </div>

      {erreur ? (
        <p
          role="alert"
          className="animate-rise flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{erreur}</span>
        </p>
      ) : null}

      <button
        type="submit"
        disabled={envoi}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-[background-color,transform] duration-200 ease-out hover:bg-accent-hover active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 disabled:active:scale-100"
      >
        {envoi ? <Loader2 className="size-4 animate-spin" /> : null}
        {envoi ? "Envoi…" : "Recevoir un lien"}
      </button>

      <a
        href="/login"
        className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-muted transition-colors hover:text-ink"
      >
        <ArrowLeft className="size-3.5" />
        Retour à la connexion
      </a>
    </form>
  );
}
