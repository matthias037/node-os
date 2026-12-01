"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertCircle, ArrowLeft, Check, Eye, EyeOff, Loader2 } from "lucide-react";

/**
 * Saisie du nouveau mot de passe.
 *
 * ── Le lien est vérifié à l'ouverture, pas à l'envoi ────────────────────────
 *
 * Un lien expiré découvert APRÈS que la personne a composé et confirmé un mot
 * de passe est une double perte : le temps, et la confiance dans le produit au
 * moment précis où elle est déjà contrariée d'avoir oublié son accès.
 *
 * ── La règle affichée est celle du serveur ──────────────────────────────────
 *
 * Même formulation, mêmes seuils que `/api/auth/password/reset` et que
 * l'acceptation d'invitation. Trois règles divergentes, c'est un utilisateur qui
 * compose un mot de passe accepté ici et refusé ailleurs, sans comprendre.
 */

const REGLE =
  "Au moins 8 caractères, une majuscule, et un chiffre ou caractère spécial.";

function motDePasseRefuse(motDePasse: string): string | null {
  if (
    motDePasse.length < 8 ||
    !/[A-Z]/.test(motDePasse) ||
    !/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(motDePasse)
  ) {
    return `Mot de passe trop faible. ${REGLE}`;
  }
  return null;
}

export function ReinitialiserForm() {
  const searchParams = useSearchParams();
  const jeton = searchParams.get("jeton") ?? "";

  // `null` = vérification en cours. On n'affiche NI le formulaire ni l'erreur
  // tant qu'on ne sait pas : montrer le formulaire puis le retirer donnerait
  // l'impression d'un écran qui se dérobe.
  const [lienValide, setLienValide] = useState<boolean | null>(null);
  const [motDePasse, setMotDePasse] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [visible, setVisible] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState(false);

  useEffect(() => {
    if (!jeton) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLienValide(false);
      return;
    }
    let annule = false;
    void fetch(`/api/auth/password/reset?jeton=${encodeURIComponent(jeton)}`)
      .then((r) => r.json())
      .then((corps: { valide?: boolean }) => {
        if (!annule) setLienValide(Boolean(corps.valide));
      })
      .catch(() => {
        // Une vérification impossible ne condamne PAS le lien : on laisse
        // tenter, et le serveur tranchera à l'envoi.
        if (!annule) setLienValide(true);
      });
    return () => {
      annule = true;
    };
  }, [jeton]);

  async function soumettre(event: React.FormEvent) {
    event.preventDefault();
    setErreur(null);

    if (motDePasse !== confirmation) {
      setErreur("Les deux mots de passe ne correspondent pas.");
      return;
    }
    const refus = motDePasseRefuse(motDePasse);
    if (refus) {
      setErreur(refus);
      return;
    }

    setEnvoi(true);
    try {
      const reponse = await fetch("/api/auth/password/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jeton, motDePasse }),
      });
      if (reponse.ok) {
        setFait(true);
        return;
      }
      const corps = (await reponse.json().catch(() => ({}))) as { error?: string };
      setErreur(corps.error ?? "La réinitialisation a échoué.");
      // 410 = lien consommé ou expiré : le formulaire n'a plus de sens.
      if (reponse.status === 410) setLienValide(false);
    } catch {
      setErreur("Le service est momentanément indisponible. Réessayez.");
    } finally {
      setEnvoi(false);
    }
  }

  if (fait) {
    return (
      <div className="space-y-5">
        <div className="animate-rise flex items-start gap-3 rounded-xl border border-line bg-surface-2 px-4 py-3.5">
          <Check className="mt-0.5 size-4 shrink-0 text-[var(--color-ok)]" />
          <div className="space-y-1.5">
            <p className="text-sm text-ink">Votre mot de passe a été changé.</p>
            <p className="text-[13px] text-ink-muted">
              Le lien que vous venez d&apos;utiliser ne fonctionne plus.
            </p>
          </div>
        </div>
        <a
          href="/login"
          className="flex w-full items-center justify-center rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
        >
          Se connecter
        </a>
      </div>
    );
  }

  if (lienValide === null) {
    return (
      <p className="flex items-center gap-2 text-sm text-ink-muted">
        <Loader2 className="size-4 animate-spin" />
        Vérification du lien…
      </p>
    );
  }

  if (!lienValide) {
    return (
      <div className="space-y-5">
        <p className="animate-rise flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>
            Ce lien est expiré ou a déjà servi. Les liens ne sont valables
            qu&apos;une heure, et une seule fois.
          </span>
        </p>
        <a
          href="/mot-de-passe-oublie"
          className="flex w-full items-center justify-center rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
        >
          Demander un nouveau lien
        </a>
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

  const champ =
    "w-full rounded-lg border border-line bg-surface-2 py-2.5 pl-3.5 pr-11 text-sm text-ink placeholder:text-ink-faint transition-colors hover:border-line-strong focus:border-accent focus:outline-none";

  return (
    <form onSubmit={soumettre} className="space-y-5">
      <div className="space-y-2">
        <label
          htmlFor="motdepasse"
          className="block text-sm font-medium text-ink-muted"
        >
          Nouveau mot de passe
        </label>
        <div className="relative">
          <input
            id="motdepasse"
            type={visible ? "text" : "password"}
            autoComplete="new-password"
            required
            autoFocus
            value={motDePasse}
            onChange={(event) => setMotDePasse(event.target.value)}
            placeholder="••••••••"
            className={champ}
          />
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            className="absolute inset-y-0 right-0 grid w-11 place-items-center text-ink-faint transition-colors hover:text-ink-muted"
            aria-label={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
          >
            {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        <p className="text-[12px] text-ink-faint">{REGLE}</p>
      </div>

      <div className="space-y-2">
        <label
          htmlFor="confirmation"
          className="block text-sm font-medium text-ink-muted"
        >
          Confirmation
        </label>
        <input
          id="confirmation"
          // Volontairement toujours masqué : c'est ce qui donne au champ son
          // utilité. Le rendre visible en même temps que le premier réduirait la
          // confirmation à une recopie visuelle.
          type="password"
          autoComplete="new-password"
          required
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          placeholder="••••••••"
          className={champ}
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
        {envoi ? "Enregistrement…" : "Changer mon mot de passe"}
      </button>
    </form>
  );
}
