"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

/**
 * Ouvrir un compte NØDE CAD : une adresse, puis le code reçu. Pas de mot de passe.
 *
 * Une fois le code accepté, `/api/cad/code` pose le témoin du compte ; la page
 * se recharge côté serveur (`router.refresh`) et montre les installateurs à la
 * place de ce formulaire.
 *
 * ⚠️  La case de la lettre d'information est DÉCOCHÉE par défaut : le compte
 *     sert au téléchargement, l'abonnement est un choix à part.
 */
export function AccesNodeCad() {
  const router = useRouter();
  const [etape, setEtape] = useState<"adresse" | "code">("adresse");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [nouvelles, setNouvelles] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  async function demanderCode(e: React.FormEvent) {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    try {
      const r = await fetch("/api/cad/code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const d = (await r.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!r.ok) {
        setErreur(d.message ?? d.error ?? "Le code n'a pas pu être envoyé.");
        return;
      }
      setEtape("code");
    } catch {
      setErreur("Connexion impossible. Vérifiez votre réseau et réessayez.");
    } finally {
      setEnvoi(false);
    }
  }

  async function verifier(e: React.FormEvent) {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    try {
      const r = await fetch("/api/cad/code", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, code: code.trim(), nouvelles }),
      });
      const d = (await r.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!r.ok) {
        setErreur(d.message ?? d.error ?? "Vérification impossible.");
        return;
      }
      router.refresh();
    } catch {
      setErreur("Connexion impossible. Vérifiez votre réseau et réessayez.");
    } finally {
      setEnvoi(false);
    }
  }

  const champ =
    "w-full rounded-xl border border-[var(--color-nuit-line)] bg-[var(--color-nuit-2)] px-4 py-3 text-[15px] text-white placeholder:text-[var(--color-nuit-faint)] focus:border-[var(--color-accent)] focus:outline-none";
  const bouton =
    "inline-flex items-center justify-center rounded-xl bg-[var(--color-accent)] px-5 py-3 text-[15px] font-semibold text-white transition-colors hover:bg-[var(--color-accent-hover)] disabled:opacity-60";

  return (
    <div className="max-w-xl rounded-2xl border border-[var(--color-nuit-line)] bg-[color-mix(in_oklab,var(--color-nuit-2)_55%,transparent)] p-6">
      {etape === "adresse" ? (
        <form onSubmit={demanderCode} className="space-y-4">
          <div>
            <h3 className="text-[17px] font-semibold text-white">Votre compte NØDE CAD, en deux étapes</h3>
            <p className="mt-1.5 text-[14px] leading-relaxed text-[var(--color-nuit-ink)]">
              Une adresse e-mail et un code à six chiffres. Pas de mot de passe, pas d&apos;abonnement.
            </p>
          </div>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-[var(--color-nuit-ink)]">Adresse e-mail</span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="vous@entreprise.fr"
              className={champ}
            />
          </label>
          <button type="submit" disabled={envoi} className={bouton}>
            {envoi ? "Envoi…" : "Recevoir mon code"}
          </button>
          <p className="text-[12px] leading-relaxed text-[var(--color-nuit-faint)]">
            Votre adresse sert à ouvrir le compte et à vous prévenir d&apos;une mise à jour importante. Voir la{" "}
            <Link href="/politique-confidentialite" className="underline hover:text-white">
              politique de confidentialité
            </Link>
            .
          </p>
        </form>
      ) : (
        <form onSubmit={verifier} className="space-y-4">
          <div>
            <h3 className="text-[17px] font-semibold text-white">Le code reçu par e-mail</h3>
            <p className="mt-1.5 text-[14px] leading-relaxed text-[var(--color-nuit-ink)]">
              Envoyé à <span className="text-white">{email}</span>. Il est valable quinze minutes.
            </p>
          </div>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-[var(--color-nuit-ink)]">Code à six chiffres</span>
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              className={`${champ} tracking-[0.4em]`}
            />
          </label>
          <label className="flex items-start gap-3 text-[13px] leading-relaxed text-[var(--color-nuit-ink)]">
            <input
              type="checkbox"
              checked={nouvelles}
              onChange={(e) => setNouvelles(e.target.checked)}
              className="mt-0.5 size-4 accent-[var(--color-accent)]"
            />
            Recevoir aussi les nouveautés de NØDE CAD et de NØDE OS par e-mail (désinscription en un clic).
          </label>
          <div className="flex flex-wrap items-center gap-4">
            <button type="submit" disabled={envoi || code.length !== 6} className={bouton}>
              {envoi ? "Vérification…" : "Accéder au téléchargement"}
            </button>
            <button
              type="button"
              onClick={() => {
                setEtape("adresse");
                setCode("");
                setErreur(null);
              }}
              className="text-[13px] text-[var(--color-nuit-ink)] underline hover:text-white"
            >
              Changer d&apos;adresse
            </button>
          </div>
        </form>
      )}
      {erreur ? (
        <p role="alert" className="mt-4 text-[14px] text-[color-mix(in_oklab,var(--color-accent)_45%,white)]">
          {erreur}
        </p>
      ) : null}
    </div>
  );
}
