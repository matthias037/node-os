import { Suspense } from "react";
import type { Metadata } from "next";
import { MotDePasseOublieForm } from "@/components/auth/mot-de-passe-oublie-form";
import { Wordmark } from "@/components/brand/wordmark";

export const metadata: Metadata = {
  title: "Mot de passe oublié",
};

// Le formulaire lit la chaîne de requête (`useSearchParams`) : la page ne peut
// donc pas être figée au build.
export const dynamic = "force-dynamic";

export default function Page() {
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
          <div className="mb-6 space-y-1.5">
            <h1 className="text-lg font-semibold tracking-tight text-ink">
              Mot de passe oublié
            </h1>
            <p className="text-sm text-ink-muted">
              Indiquez votre adresse : nous vous enverrons un lien pour en choisir un nouveau.
            </p>
          </div>

          <Suspense
            fallback={<div className="skeleton h-64 rounded-lg" />}
          >
            <MotDePasseOublieForm />
          </Suspense>
        </div>

      </div>
    </main>
  );
}
