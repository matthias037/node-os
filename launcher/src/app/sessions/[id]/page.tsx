import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getSessionOrNull } from "@/lib/auth/session";
import { consignerAcces, lireSession } from "@/lib/sessions/depot";
import { ecransRetiresPour } from "@/lib/tenancy/acces-pages";
import { FicheSession } from "@/components/sessions/fiche-session";

export const dynamic = "force-dynamic";

export default async function PageSession({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  const { id } = await params;
  const acces = { userId: session.userId, isManager: session.isManager };
  const fiche = await lireSession(session.tenantId, acces, id);
  if (!fiche) notFound();

  // ── La trace, posée LÀ OÙ la lecture a lieu ────────────────────────────
  //
  // C'est cette page qui affiche un compte-rendu à un humain — pas la route
  // d'API, que seul le sondage interroge. Consigner ailleurs revenait à ne rien
  // consigner du tout, pendant que deux écrans promettent par écrit que
  // « chacune de vos lectures est consignée ».
  //
  // ⚠️  Seulement un DIRIGEANT, et seulement sur ce qu'il n'a pas créé. Tracer
  //     toutes les lectures produirait un volume que personne ne relirait —
  //     donc un journal qu'on n'ouvre pas, ce qui est pire qu'aucun journal.
  //
  // Non attendu : la trace est un contrepoids, pas une condition. Un journal
  // indisponible ne doit pas empêcher de lire un document de son entreprise.
  if (acces.isManager && fiche.userId !== acces.userId) {
    void consignerAcces({
      tenantId: session.tenantId,
      sessionId: id,
      titre: fiche.titre,
      userId: acces.userId,
      auteur: session.fullName ?? null,
      geste: "lecture_dirigeant",
    });
  }

  // Les écrans retirés à cette personne : une suite du compte-rendu qui y mène
  // est grisée avec son motif, au lieu d'ouvrir une page qui répond 404.
  const ecransRetires = await ecransRetiresPour(session);

  // `useSearchParams` impose une frontière de suspense : sans elle, Next refuse
  // de prérendre la page.
  return (
    <Suspense fallback={null}>
      {/* `lecteur` : celui qui ouvre un brouillon de message depuis la fiche le
          signe de SON nom — pas de celui qui a enregistré la séance. */}
      <FicheSession initiale={fiche} lecteur={session.fullName ?? null} ecransRetires={ecransRetires} />
    </Suspense>
  );
}
