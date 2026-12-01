"use client";

import { useState } from "react";
import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { toApiError, errorMessage } from "@/lib/api-errors";

/**
 * Fermeture définitive de l'espace entreprise.
 *
 * ── Pourquoi cet écran est verbeux ──────────────────────────────────────────
 *
 * Il n'existe pas de « annuler » côté client. Tout ce qui n'est pas dit ici sera
 * découvert après coup, quand il sera trop tard : les collaborateurs perdent
 * leur accès, l'historique commercial part avec le site, les crédits restants ne
 * sont pas remboursés.
 *
 * Les deux confirmations demandées (recopier le nom, ressaisir le mot de passe)
 * sont exigées par le SERVEUR — les reproduire ici ne fait qu'éviter un
 * aller-retour et une erreur affichée après coup.
 *
 * ── Réservé au Dirigeant ────────────────────────────────────────────────────
 *
 * Le composant n'est même pas rendu pour un collaborateur, mais c'est
 * `requireManager()` qui refuse réellement : masquer un bouton n'a jamais
 * empêché personne d'appeler une route.
 */
export function DangerZoneCard({ companyName }: { companyName: string }) {
  const [open, setOpen] = useState(false);
  const [typedName, setTypedName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameMatches = typedName.trim() === companyName.trim();

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/tenant", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmCompanyName: typedName.trim(), password }),
      });
      if (!res.ok) throw await toApiError(res);

      // Rechargement complet plutôt qu'une navigation côté client : plus rien
      // ne doit subsister en mémoire d'un espace qui n'existe plus.
      window.location.href = "/login";
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3">
      <h3 className="text-xs font-medium uppercase tracking-wide text-ink-faint">
        Zone sensible
      </h3>

      <div className="rounded-2xl border border-danger/30 bg-surface p-5">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-danger" />
          <div className="min-w-0 flex-1 space-y-3">
            <div className="space-y-1">
              <h4 className="text-sm font-bold text-ink">
                Supprimer l&apos;espace {companyName}
              </h4>
              <p className="text-xs leading-relaxed text-ink-muted">
                Cette action est <strong className="text-ink">définitive</strong>. Elle
                supprime vos logiciels et leurs données, les comptes de tous vos
                collaborateurs, vos conversations avec l&apos;IA et le solde de crédits
                restant, qui n&apos;est pas remboursé.
              </p>
            </div>

            {!open ? (
              <button
                type="button"
                onClick={() => setOpen(true)}
                className="flex items-center gap-2 rounded-lg border border-danger/40 px-3.5 py-2 text-xs font-semibold text-danger transition-colors hover:bg-danger-soft"
              >
                <Trash2 className="size-4" />
                Supprimer mon espace
              </button>
            ) : (
              <div className="space-y-3 rounded-xl border border-danger/30 bg-danger-soft/40 p-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink">
                    Recopiez le nom de votre entreprise :{" "}
                    <span className="font-mono text-danger">{companyName}</span>
                  </label>
                  <input
                    type="text"
                    value={typedName}
                    onChange={(e) => setTypedName(e.target.value)}
                    className="w-full rounded-xl border border-line bg-surface px-3.5 py-2 text-xs text-ink focus:border-danger focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink">
                    Confirmez avec votre mot de passe
                  </label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full rounded-xl border border-line bg-surface px-3.5 py-2 text-xs text-ink focus:border-danger focus:outline-none"
                  />
                </div>

                {error && (
                  <p className="rounded-lg border border-danger/30 bg-surface px-3 py-2 text-xs text-danger">
                    {error}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void remove()}
                    disabled={busy || !nameMatches || !password}
                    className="flex items-center gap-2 rounded-lg bg-danger px-4 py-2 text-xs font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-40"
                  >
                    {busy ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Trash2 className="size-4" />
                    )}
                    Supprimer définitivement
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      setTypedName("");
                      setPassword("");
                      setError(null);
                    }}
                    disabled={busy}
                    className="rounded-lg border border-line px-3.5 py-2 text-xs font-semibold text-ink-muted hover:text-ink disabled:opacity-50"
                  >
                    Annuler
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
