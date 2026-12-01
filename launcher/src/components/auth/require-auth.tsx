"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";

/**
 * Frontière d'authentification réelle de la coquille. Le contrôle de cookie de
 * `proxy.ts` n'est qu'un indice ; on attend ici la réponse de Frappe avant de
 * renvoyer les visiteurs vers /login.
 *
 * ── Le chargement infini que ce garde-fou supprime ──────────────────────────
 *
 * La version précédente affichait le spinner dès que `status !== "authenticated"`
 * et ne redirigeait que sur `"unauthenticated"`. L'état `"loading"` n'avait donc
 * AUCUNE sortie : si la promesse d'authentification ne se réglait jamais, la
 * page tournait indéfiniment, sans message ni recours.
 *
 * C'est arrivé pour de bon : `fetch` n'expire pas tout seul, et un conteneur
 * redéployé pendant qu'un onglet est ouvert laisse une requête en suspens.
 * `lib/frappe.ts` a depuis un délai maximal, ce qui traite la cause — mais une
 * interface ne doit pas dépendre d'une seule couche pour ne pas se figer.
 *
 * Ce minuteur est donc une ceinture par-dessus les bretelles : quelle que soit
 * la raison pour laquelle l'authentification n'aboutit pas, l'utilisateur
 * récupère la main au lieu de contempler un rond qui tourne.
 */

/** Marge confortable au-delà du délai de `lib/frappe.ts` (15 s). */
const ATTENTE_MAX_MS = 20_000;

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { status } = useAuth();
  const router = useRouter();
  const [tropLong, setTropLong] = useState(false);

  useEffect(() => {
    if (status !== "unauthenticated") return;

    // ── `?expired=1` : la clé qui ouvre la porte ────────────────────────────
    //
    // Sans ce paramètre, `proxy.ts` renvoie vers /apps quiconque porte un
    // cookie `sid` — même révoqué — et l'utilisateur tourne en boucle sans
    // jamais atteindre la connexion. Il ne peut pas s'en sortir seul : `sid`
    // est HttpOnly, donc invisible et ineffaçable depuis le navigateur.
    //
    // On ne le pose qu'ICI, après que Frappe a CONFIRMÉ que la session est
    // morte. Ce n'est pas une porte dérobée : c'est le constat d'un fait.
    //
    // `window.location` plutôt que `router.replace` : une navigation côté
    // client resterait dans la même page React et ne repasserait pas par le
    // proxy, donc ne nettoierait rien. Il faut un vrai chargement.
    window.location.assign("/login?expired=1");
  }, [status, router]);

  useEffect(() => {
    // Le minuteur n'existe que pendant l'attente : il est nettoyé dès que
    // l'état devient définitif, donc il ne peut pas se déclencher après coup.
    //
    // ⚠️  PAS DE REMISE À ZÉRO ICI. Elle y était, et c'était un `setState`
    //     SYNCHRONE dans un effet — un rendu en cascade, que le compilateur
    //     React refuse. Elle était de surcroît inutile : `status` part de
    //     « loading » et n'y revient jamais (`auth-provider.tsx` ne pose que
    //     des valeurs définitives ensuite). L'affichage est donc simplement
    //     conditionné à l'attente, ce qui dit la même chose sans état à défaire.
    if (status !== "loading") return;
    const t = setTimeout(() => setTropLong(true), ATTENTE_MAX_MS);
    return () => clearTimeout(t);
  }, [status]);

  if (status === "authenticated") return <>{children}</>;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-5 px-6 text-center">
      {tropLong && status === "loading" ? (
        <>
          <p className="max-w-sm text-sm font-medium text-ink">
            La vérification de votre session n&apos;aboutit pas.
          </p>
          <p className="max-w-sm text-[13px] leading-relaxed text-ink-muted">
            Le serveur ne répond pas comme attendu. Vous reconnecter règle le
            problème dans la quasi-totalité des cas.
          </p>
          <a
            href="/login"
            className="rounded-xl bg-accent px-4 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-accent-hover"
          >
            Retourner à la connexion
          </a>
        </>
      ) : (
        <div
          className="size-6 animate-spin rounded-full border-2 border-line-strong border-t-accent"
          role="status"
          aria-label="Chargement"
        />
      )}
    </div>
  );
}
