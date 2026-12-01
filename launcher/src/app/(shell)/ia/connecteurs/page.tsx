import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Connecteurs } from "@/components/ia/connecteurs";
import { PageHeader } from "@/components/ui/page-header";
import { evenementsOuverts } from "@/config/connecteurs";
import { etatAgenda } from "@/lib/agenda/etat";
import { getSessionOrNull } from "@/lib/auth/session";
import { canauxDe } from "@/lib/connecteurs/depot";
import { whatsappOuvertA } from "@/lib/connecteurs/whatsapp/reglages";
import { etatWhatsApp } from "@/lib/connecteurs/whatsapp/service";
import { etatDesContacts } from "@/lib/contacts/etat";
import { etatDesDossiers } from "@/lib/dossiers/etat";
import { etatsDesComptes } from "@/lib/agenda/etat-comptes";
import { etatDesRendezVous } from "@/lib/agenda/rendezvous-etat";
import { offreMicrosoft } from "@/lib/mail/offre-microsoft";
import { etatDuRangement } from "@/lib/rangement/etat";

export const metadata: Metadata = {
  title: "Connecteurs",
  description: "Branchez NØDE OS à vos outils de tous les jours : votre agenda, vos rendez-vous, vos contacts, les dossiers que lit votre assistant, les salons de votre équipe, vos automatisations, le rangement de vos documents.",
};

export const dynamic = "force-dynamic";

/**
 * Les connecteurs.
 *
 * ── Ce que cet écran a cessé d'être ─────────────────────────────────────────
 *
 * Il interrogeait depuis le navigateur les intégrations d'origine de Frappe
 * (Google Agenda, Google Drive, Slack…) et affichait leur état. Relevé
 * du 05/10/2026 sur les six espaces en service : aucune n'avait jamais été
 * reliée, et aucune ne pouvait aboutir — voir `config/connecteurs.ts`.
 *
 * Il ne lit plus rien chez Frappe. L'état est le nôtre (PostgreSQL), rendu ici
 * côté serveur : l'écran arrive complet, sans sonde ni clignotement.
 *
 * ── Qui voit quoi ───────────────────────────────────────────────────────────
 *
 * ⚠️  Les canaux et le rangement des documents ne sont LUS que pour le
 *     Dirigeant. Un salarié ne les reçoit pas dans le code de sa page, même
 *     masqués : ce qui n'est pas envoyé au navigateur ne peut pas y être
 *     retrouvé.
 */
export default async function ConnecteursPage({
  searchParams,
}: {
  searchParams: Promise<{ microsoft?: string | string[]; google?: string | string[]; pour?: string | string[] }>;
}) {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  const [agenda, comptes, canaux, whatsapp, contacts, rangement, rendezvous, dossiers, { microsoft, google, pour }] = await Promise.all([
    etatAgenda(session),
    etatsDesComptes(session),
    session.isManager ? canauxDe(session.tenantId) : Promise.resolve([]),
    // Le compte des messages du mois : au Dirigeant seul, comme les canaux.
    session.isManager ? etatWhatsApp(session.tenantId) : Promise.resolve(null),
    etatDesContacts(session),
    // Un salarié n'en reçoit que « c'est proposé à votre espace » : voir `lib/rangement/etat.ts`.
    etatDuRangement(session),
    // À chacun le sien : l'état est celui de la personne connectée, jamais d'une autre.
    etatDesRendezVous(session),
    // De même : les dossiers qu'ELLE a ouverts à SON assistant. Le Dirigeant ne reçoit pas ceux d'un salarié.
    etatDesDossiers(session),
    searchParams,
  ]);

  // L'envoi et la réception par Microsoft 365 se règlent dans la messagerie ;
  // ici, on sait seulement s'il faut encore les dire « pas encore ».
  const offre = await offreMicrosoft(session.tenantId);

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <PageHeader
        title="Connecteurs"
        description="Branchez NØDE OS à vos outils de tous les jours. Touchez une tuile pour la régler."
      />
      <Connecteurs
        agenda={agenda}
        comptes={comptes}
        // L'issue d'un parcours chez un fournisseur : un mot de notre liste, rien d'autre.
        retours={{
          microsoft: typeof microsoft === "string" ? microsoft.slice(0, 40) : undefined,
          google: typeof google === "string" ? google.slice(0, 40) : undefined,
        }}
        canaux={canaux}
        estDirigeant={session.isManager}
        evenements={evenementsOuverts(session.plan)}
        plan={session.plan}
        courrierMicrosoft={offre.ouvert}
        receptionMicrosoft={offre.reception}
        contacts={contacts}
        rangement={rangement}
        rendezvous={rendezvous}
        dossiers={dossiers}
        whatsapp={whatsapp}
        // Un salarié sait seulement que c'est ouvert à son espace : la ligne « Pas encore » disparaît pour lui aussi.
        whatsappOuvert={whatsappOuvertA(session.tenantId)}
        // Pour quoi la personne revient de chez Google ou Microsoft : un mot de notre liste, rien d'autre.
        pour={pour === "documents" || pour === "rendezvous" || pour === "dossiers" ? pour : undefined}
      />
    </div>
  );
}
