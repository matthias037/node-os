import { Suspense } from "react";
import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/login-form";
import { Wordmark } from "@/components/brand/wordmark";
import { googleOAuthConfigured } from "@/lib/oauth/google";
import { microsoftOAuthConfigured } from "@/lib/oauth/microsoft";
import { messageSso } from "@/lib/auth/messages-sso";
import { TriangleAlert } from "lucide-react";

export const metadata: Metadata = {
  title: "Connexion",
  // Une seule adresse pour Google : `/login?from=…` (le retour après connexion) en faisait des doublons.
  alternates: { canonical: "/login" },
};

// ── Pourquoi la page est dynamique ──────────────────────────────────────────
//
// Elle lit des variables d'environnement pour savoir quels fournisseurs
// proposer. Figée au build, elle afficherait la configuration du moment de la
// construction de l'image, pas celle du serveur.
export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string }>;
}) {
  // ⚠️  Le retour d'un fournisseur redirige ici avec `?erreur=<motif>`. Sans
  //     cet affichage, la personne revenait sur une page inchangée et croyait
  //     que le bouton ne faisait rien — signalé par le client le 07/09/2026.
  const { erreur } = await searchParams;
  const message = messageSso(erreur);

  // Un bouton dont les identifiants ne sont pas renseignés mène à un écran
  // d'erreur après que l'utilisateur a cliqué. Mieux vaut ne pas le montrer.
  const google = await googleOAuthConfigured();
  const microsoft = microsoftOAuthConfigured();
  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-12">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-48 left-1/2 size-[40rem] -translate-x-1/2 rounded-full bg-accent/10 blur-3xl"
      >
        <div className="animate-drift size-full rounded-full bg-accent/20 blur-3xl" />
      </div>
      <div
        aria-hidden
        className="animate-drift pointer-events-none absolute -bottom-56 right-[-10rem] size-[32rem] rounded-full bg-sky-300/15 blur-3xl [animation-delay:-11s]"
      />

      <div className="relative w-full max-w-sm">
        <div className="animate-rise mb-8 flex justify-center">
          <Wordmark size="lg" />
        </div>

        <div className="animate-rise rounded-2xl border border-line bg-surface p-7 shadow-[0_8px_32px_rgba(16,24,40,0.08)] [--delay:80ms]">
          {message ? (
            <p
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-xl border border-[var(--color-warn)]/40 bg-[color-mix(in_oklab,var(--color-warn)_10%,transparent)] px-3.5 py-3 text-[13px] leading-relaxed text-ink"
            >
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
              <span>{message}</span>
            </p>
          ) : null}

          <div className="mb-6 space-y-1.5">
            <h1 className="text-lg font-semibold tracking-tight text-ink">
              Connexion NØDE OS
            </h1>
            <p className="text-sm text-ink-muted">
              Un seul accès pour tous vos logiciels métier.
            </p>
          </div>

          <Suspense
            fallback={<div className="skeleton h-64 rounded-lg" />}
          >
            <LoginForm google={google} microsoft={microsoft} />
          </Suspense>

          <div className="mt-6 pt-4 border-t border-line text-center text-xs text-ink-muted">
            Vous n&apos;avez pas encore d&apos;espace ?{" "}
            <a
              href="/register"
              className="font-bold text-accent hover:underline"
            >
              Créer mon compte
            </a>
          </div>
        </div>

      </div>
    </main>
  );
}
