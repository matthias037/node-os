import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { planAllows, type PlanId } from "@/config/plans";
import { ecransRetiresPour } from "@/lib/tenancy/acces-pages";
import { CopiloteMail } from "@/components/mail/copilote";
import { SuiviEcran } from "@/components/telemetrie/suivi-ecran";

export const metadata: Metadata = { title: "NØDE Mail" };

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
 * Gabarit de la messagerie.
 *
 * ── Il n'enveloppe RIEN ────────────────────────────────────────────────────
 *
 * Les gabarits de l'ERP, du RH et des Projets posent une barre latérale et un
 * `<main>` autour de leurs pages. Celui-ci ne pose que le copilote et le
 * compteur d'écrans, et rend `children` tel quel.
 *
 * ⚠️  Ce n'est pas une omission. La messagerie tient en TROIS COLONNES dans une
 *     hauteur d'écran fixe — rail des boîtes, liste, lecture — et calcule ses
 *     hauteurs depuis `h-screen`. L'envelopper dans le `<main>` scrollable des
 *     autres logiciels ferait déborder la page entière au lieu de faire défiler
 *     la liste, et le message ouvert partirait sous le pli.
 *
 *     La barre de retour vers « Tous mes logiciels » vit donc dans l'en-tête de
 *     la page, où elle remplace la barre latérale des autres modules.
 *
 * Le copilote, lui, est en `position: fixed` : il flotte au-dessus des trois
 * colonnes sans participer à leur mise en page. C'est ce qui permet de le
 * monter ici sans toucher à la page.
 */
export default async function LayoutMail({ children }: { children: React.ReactNode }) {
  const session = await getSessionOrNull();
  const plan = (session?.plan ?? "en_attente") as PlanId;

  // ⚠️  L'absence de session se traite AVANT le forfait. Sans ce test, un
  //     visiteur déconnecté prenait le forfait « freemium » par défaut, ratait
  //     le contrôle ci-dessous et partait vers /apps — c'est-à-dire vers un
  //     second renvoi, avec « votre forfait ne comprend pas la messagerie »
  //     pour toute explication à quelqu'un qui n'est simplement pas connecté.
  if (!session) redirect("/login");

  const refusees = await ecransRetiresPour(session);

  // Le forfait ensuite : sans lui, la page afficherait « aucune boîte
  // raccordée » et inviterait à en déclarer une que le client ne peut pas avoir.
  if (!planAllows(plan, "mail")) redirect("/apps");

  return (
    <>
      {/* Compte l'ouverture des écrans : tenant, jour, écran. Jamais l'utilisateur. */}
      <SuiviEcran application="mail" />
      {children}
      <CopiloteMail ecransRetires={refusees} basesAutorisees={basesDuForfait(plan)} />
    </>
  );
}
