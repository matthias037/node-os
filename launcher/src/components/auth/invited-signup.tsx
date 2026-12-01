"use client";

import { useEffect, useState } from "react";
import {
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Shield,
  ArrowRight,
  AlertCircle,
} from "lucide-react";
import { toApiError, errorMessage } from "@/lib/api-errors";

/**
 * Inscription d'un collaborateur INVITÉ.
 *
 * ── Le défaut que cet écran répare ───────────────────────────────────────────
 *
 * Le lien d'invitation menait sur `/register`, c'est-à-dire sur le tunnel du
 * Dirigeant. Deux ruptures s'y cumulaient :
 *
 *   1. le lien produit par l'API porte `?invitation=`, alors que le tunnel lisait
 *      `?invite=` — le jeton n'était même pas vu ;
 *   2. et de toute façon, le tunnel appelle `/api/auth/register`, qui CRÉE UNE
 *      ENTREPRISE. Un collaborateur invité se retrouvait donc à la tête d'un
 *      espace vide au lieu de rejoindre le sien.
 *
 * `/api/invitations/accept` existait, complet et testé, mais aucune interface ne
 * l'appelait.
 *
 * ── Pourquoi un écran court, et non le tunnel en huit étapes ────────────────
 *
 * Le jeton porte déjà l'entreprise, l'adresse et le rôle. Demander à l'invité un
 * secteur d'activité, un forfait ou une taille d'équipe n'aurait aucun effet :
 * ces choix appartiennent au Dirigeant. Ne restent que son nom et son mot de
 * passe.
 */

interface Preview {
  email: string;
  role: "manager" | "employee";
  companyName: string;
  expiresAt: string;
  workspaceUrl: string | null;
}

export function InvitedSignup({ token }: { token: string }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(true);
  const [invalid, setInvalid] = useState<string | null>(null);

  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ message: string; workspaceUrl: string | null } | null>(
    null,
  );

  // Le jeton part dans le CORPS, jamais dans la chaîne de requête : les URL
  // atterrissent dans les journaux de serveur et l'historique du navigateur.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/invitations/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        const body = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setInvalid(body?.error ?? "Cette invitation n'est plus valable.");
        } else {
          setPreview(body as Preview);
        }
      } catch {
        if (!cancelled) setInvalid("Impossible de vérifier cette invitation.");
      } finally {
        if (!cancelled) setLoadingPreview(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  // Mêmes critères que le serveur (`/api/invitations/accept`). Les dupliquer ici
  // n'affaiblit rien : c'est un confort d'affichage, le refus reste serveur.
  const criteria = {
    length: password.length >= 8,
    uppercase: /[A-Z]/.test(password),
    numberOrSpecial: /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password),
  };
  const allCriteria = criteria.length && criteria.uppercase && criteria.numberOrSpecial;

  const submit = async () => {
    if (!fullName.trim()) {
      setError("Veuillez indiquer votre prénom et nom.");
      return;
    }
    if (!allCriteria) {
      setError(
        "Le mot de passe doit faire au moins 8 caractères, avec une majuscule et un chiffre ou caractère spécial.",
      );
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/invitations/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, fullName: fullName.trim(), password }),
      });
      if (!res.ok) throw await toApiError(res);
      const body = (await res.json()) as { message: string };
      setDone({
        message: body.message,
        workspaceUrl: preview?.workspaceUrl ?? null,
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  // ── Écrans terminaux ───────────────────────────────────────────────────────

  if (loadingPreview) {
    return (
      <Card>
        <div className="flex items-center gap-3 text-xs text-ink-muted">
          <Loader2 className="size-4 animate-spin" />
          Vérification de votre invitation…
        </div>
      </Card>
    );
  }

  if (invalid) {
    return (
      <Card>
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-danger">
            <AlertCircle className="size-5" />
            <h3 className="text-sm font-bold">Ce lien n&apos;est plus utilisable</h3>
          </div>
          <p className="text-xs text-ink-muted leading-relaxed">{invalid}</p>

          {/* ── ⚠️  DEUX CAUSES, ET L'ÉCRAN NE PEUT PAS LES DISTINGUER ──────
              Le jeton d'une invitation ACCEPTÉE est retiré de l'index de
              résolution — délibérément : cela referme la fenêtre pendant
              laquelle un lien oublié dans une boîte reste une clé de
              l'entreprise. Le serveur ne peut donc pas dire « déjà utilisée »
              plutôt que « inconnue », et il ne DOIT pas : la distinction
              apprendrait à un inconnu qu'un jeton a existé.

              L'écran nomme donc les deux cas et donne une issue à chacun. Le
              message précédent n'en nommait qu'un — « demandez-en un nouveau »
              — ce qui renvoyait vers son Dirigeant une personne dont le compte
              était déjà créé et fonctionnel, et à qui l'on ne pouvait de toute
              façon pas réémettre d'invitation : son adresse est celle d'un
              compte existant. */}
          <div className="space-y-2 rounded-xl border border-line bg-surface-2 p-3">
            <p className="text-xs font-semibold text-ink">
              Vous avez déjà créé votre compte ?
            </p>
            <p className="text-[11px] leading-relaxed text-ink-muted">
              Un lien d&apos;invitation ne sert qu&apos;une fois. S&apos;il a déjà
              servi, votre espace existe : il suffit de vous connecter.
            </p>
            <a
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-accent-hover"
            >
              Se connecter
            </a>
            <p className="text-[11px] leading-relaxed text-ink-faint">
              Mot de passe oublié ? Utilisez « Mot de passe oublié » sur l&apos;écran
              de connexion — ou demandez à votre responsable de vous envoyer un
              lien de connexion.
            </p>
          </div>

          <p className="text-xs text-ink-faint leading-relaxed">
            Sinon, le lien a peut-être dépassé ses 14 jours de validité :
            demandez-en un nouveau à la personne qui vous a invité.
          </p>
        </div>
      </Card>
    );
  }

  if (done) {
    return (
      <Card>
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-emerald-600">
            <CheckCircle2 className="size-5" />
            <h3 className="text-sm font-bold">Compte créé</h3>
          </div>
          <p className="text-xs text-ink-muted leading-relaxed">{done.message}</p>
          {done.workspaceUrl && (
            <a
              href={done.workspaceUrl}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-accent text-white font-bold text-xs shadow-sm hover:bg-accent-hover transition-all"
            >
              <span>Accéder à mon espace</span>
              <ArrowRight className="size-4" />
            </a>
          )}
          {/*
            L'activation dépend de la file de synchronisation Frappe. Le dire
            franchement vaut mieux qu'une redirection immédiate vers un écran de
            connexion qui refuserait le compte sans explication.
          */}
          <p className="text-[11px] text-ink-faint leading-relaxed">
            Si la connexion est refusée dans les premières minutes, c&apos;est que
            l&apos;activation de vos accès est encore en cours. Réessayez un peu
            plus tard.
          </p>
        </div>
      </Card>
    );
  }

  // ── Formulaire ─────────────────────────────────────────────────────────────

  return (
    <Card>
      <div className="space-y-5">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Building2 className="size-4 text-accent" />
            <h3 className="text-base font-bold text-ink">
              Rejoindre {preview?.companyName}
            </h3>
          </div>
          <p className="text-xs text-ink-muted leading-relaxed">
            Vous avez été invité en tant que{" "}
            <strong className="text-ink">
              {preview?.role === "manager" ? "Dirigeant" : "Collaborateur"}
            </strong>
            . Votre identifiant de connexion sera{" "}
            <strong className="text-ink">{preview?.email}</strong>.
          </p>
        </div>

        {/*
          L'adresse invitée n'est PAS modifiable : elle est fixée par
          l'invitation. La rendre modifiable permettrait de créer un compte sous
          une autre adresse que celle que le Dirigeant a autorisée.
        */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-ink">Votre prénom et nom</label>
          <input
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="ex : Sophie Martin"
            className="w-full px-3.5 py-2.5 rounded-xl border border-line bg-surface text-xs text-ink focus:outline-none focus:border-accent transition-all"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-ink">Choisissez un mot de passe</label>
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
              className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-line bg-surface text-xs text-ink focus:outline-none focus:border-accent transition-all"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink cursor-pointer p-1"
            >
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>

          <ul className="space-y-1 pt-1.5">
            <Criterion ok={criteria.length}>Au moins 8 caractères</Criterion>
            <Criterion ok={criteria.uppercase}>Au moins 1 majuscule</Criterion>
            <Criterion ok={criteria.numberOrSpecial}>
              Au moins 1 chiffre ou caractère spécial
            </Criterion>
          </ul>
        </div>

        {error && (
          <div className="rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={() => void submit()}
          disabled={submitting}
          className="w-full flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-accent text-white font-bold text-xs shadow-sm hover:bg-accent-hover transition-all cursor-pointer disabled:opacity-50"
        >
          {submitting ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              <span>Création de votre compte…</span>
            </>
          ) : (
            <>
              <Shield className="size-4" />
              <span>Rejoindre l&apos;équipe</span>
            </>
          )}
        </button>
      </div>
    </Card>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="w-full max-w-md rounded-3xl border border-line bg-surface p-6 shadow-sm">
      {children}
    </div>
  );
}

function Criterion({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2 text-xs">
      {ok ? (
        <CheckCircle2 className="size-3.5 text-emerald-500" />
      ) : (
        <div className="size-3.5 rounded-full border border-line-strong" />
      )}
      <span className={ok ? "text-ink font-medium" : "text-ink-muted"}>{children}</span>
    </li>
  );
}
