import { RequireAuth } from "@/components/auth/require-auth";
import { Shell } from "@/components/shell/shell";
import { getSessionOrNull } from "@/lib/auth/session";
import type { PlanId } from "@/config/plans";

/**
 * Rendu dynamique OBLIGATOIRE.
 *
 * Ce layout lit la session, donc le cookie. Sans cette déclaration, Next
 * prérendrait la coquille en statique et le forfait serait figé au moment du
 * build — tous les tenants verraient la même barre latérale.
 *
 * La bascule automatique en dynamique ne peut pas jouer : `requireSession()`
 * intercepte ses erreurs pour dégrader proprement, ce qui capture aussi le signal
 * interne que Next émet depuis `cookies()`.
 */
export const dynamic = "force-dynamic";

/** Everything in this route group is behind the session and inside the chrome. */
export default async function ShellLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Le forfait est résolu ICI, côté serveur, et transmis à la barre latérale :
  // elle affichait auparavant toutes les applications quel que soit
  // l'abonnement, alors que le hub les verrouillait — deux vues du même objet
  // donnaient une réponse opposée.
  // `getSessionOrNull` et non `requireSession` : cette dernière construit des
  // NextResponse, ce qui fait échouer le rendu d'un composant serveur.
  const session = await getSessionOrNull();

  // Session absente ou tenant non provisionné : `proxy.ts` a déjà renvoyé les
  // visiteurs anonymes vers /login et `RequireAuth` prend le relais côté client.
  // On dégrade sur le socle Freemium plutôt que de faire échouer la coquille.
  const plan: PlanId = session?.plan ?? "en_attente";

  return (
    <RequireAuth>
      <Shell plan={plan}>{children}</Shell>
    </RequireAuth>
  );
}
