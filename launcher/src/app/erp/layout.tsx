import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { planAllows, type PlanId } from "@/config/plans";
import { ecransRetiresPour } from "@/lib/tenancy/acces-pages";
import { reglageDeLEntreprise } from "@/lib/metier/depot";
import { FournisseurDeMetier } from "@/lib/metier/contexte";
import { SidebarErp } from "@/components/erp/sidebar";
import { CopiloteErp } from "@/components/erp/copilote";
import { RechercheErp } from "@/components/erp/recherche";
import { SuiviEcran } from "@/components/telemetrie/suivi-ecran";

export const metadata: Metadata = {
  title: "ERP",
};

/**
 * Rendu dynamique OBLIGATOIRE — même raison que `/apps` : la page dépend du
 * cookie de session, et `getSessionOrNull()` intercepte ses erreurs, ce qui
 * capture aussi le signal par lequel Next se déclare dynamique.
 */
export const dynamic = "force-dynamic";

/**
 * Les logiciels compris dans le forfait, en clés d'URL.
 *
 * ⚠️  Calculé côté SERVEUR, comme les écrans retirés, et pour la même raison :
 *     `planAllows` lit la grille des forfaits, que le navigateur n'a pas à
 *     connaître. L'assistant s'en sert pour ne pas proposer un écran — ni créer
 *     une tâche — dans un logiciel que le client n'a pas acheté.
 */
const BASES_DU_FORFAIT = ["erp", "rh", "gantt", "crm", "sessions", "mail"] as const;

function basesDuForfait(plan: PlanId): string[] {
  return BASES_DU_FORFAIT.filter((b) => planAllows(plan, b));
}


/**
 * Gabarit de l'ERP.
 *
 * ── Hors du gabarit `(shell)`, volontairement ───────────────────────────────
 *
 * Le shell porte la barre latérale de l'OS. Empiler la nôtre à côté aurait
 * donné deux colonnes de navigation concurrentes — le défaut qu'on reproche
 * justement au Desk de Frappe. On sort donc du shell, et le retour vers l'OS
 * vit en pied de notre barre.
 *
 * ── Ce que cette garde protège, et ce qu'elle ne protège pas ────────────────
 *
 * Elle empêche l'AFFICHAGE de l'ERP à un forfait qui ne l'inclut pas. Elle ne
 * protège aucune donnée : les écrans interrogent Frappe depuis le navigateur,
 * et c'est Frappe — rôles ERPNext, permissions par société — qui décide de ce
 * qui est lisible. Une page ne protège jamais une ressource.
 */
export default async function LayoutErp({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSessionOrNull();

  // Session absente : `proxy.ts` a déjà renvoyé les visiteurs anonymes vers
  // /login. On dégrade sur le socle Freemium, qui n'inclut pas l'ERP.
  const plan = (session?.plan ?? "en_attente") as PlanId;

  // Écrans que l'interface ne propose pas : ceux que le Dirigeant a retirés à
  // ce salarié, et ceux que le MÉTIER de l'entreprise n'affiche à personne —
  // Dirigeant compris. Lus ICI et transmis à la barre latérale : elle est un
  // composant client, elle ne peut pas interroger la base.
  const refusees = await ecransRetiresPour(session);

  // Le métier lui-même, pour les mots et les chiffres du tableau de bord. Une
  // lecture qui échoue laisse l'ERP tel qu'il était avant les métiers.
  const reglage = session ? await reglageDeLEntreprise(session.tenantId).catch(() => null) : null;

  if (!planAllows(plan, "erp")) {
    // Vers /apps et non un 404 : le client A un espace, l'ERP fait simplement
    // partie d'un forfait supérieur. Le hub le lui dit, avec le lien pour y
    // souscrire.
    redirect("/apps");
  }

  return (
    <FournisseurDeMetier metier={reglage?.metier ?? null} retires={refusees} dirigeant={session?.isManager ?? false}>
    <div className="flex min-h-screen flex-col bg-canvas font-sans lg:flex-row">
      <SidebarErp refusees={refusees} />
      {/* Compte l'ouverture des écrans : tenant, jour, écran. Jamais l'utilisateur. */}
      <SuiviEcran application="erp" />
      {/* Le bas réserve la hauteur de la barre de raccourcis mobile (`BarreMobile`),
          sinon la dernière ligne d'une liste reste cachée dessous. */}
      <main className="min-w-0 flex-1 px-4 pt-6 pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] sm:px-6 lg:px-8 lg:pb-6">{children}</main>
      {/* Le copilote vit dans le GABARIT, pas dans les pages : son bouton doit
          rester au même endroit d'un écran à l'autre, et sa conversation
          survivre à la navigation. */}
      <CopiloteErp ecransRetires={refusees} basesAutorisees={basesDuForfait(plan)} />
      {/* Ctrl+K / ⌘K : la recherche, dans le gabarit pour répondre sur tout écran. */}
      <RechercheErp />
    </div>
    </FournisseurDeMetier>
  );
}
