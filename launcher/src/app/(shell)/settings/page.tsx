import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { estApplicationBureau } from "@/config/bureau";
import { TuilesParametres } from "@/components/settings/parametres-nav";
import { getSessionOrNull } from "@/lib/auth/session";
import { themesPour } from "@/config/parametres";
import { planAllows } from "@/config/plans";

export const metadata: Metadata = {
  title: "Paramètres",
};

/**
 * Le sommaire des paramètres (19/10/2026).
 *
 * Il empilait tout sur une seule page — compte, équipe, consommation, accès,
 * entreprise, messagerie, pointage, suppression de l'espace — et l'on cherchait
 * des yeux. Il ne montre plus que des tuiles, rangées par thème
 * (`config/parametres`) ; chaque réglage a sa page.
 *
 * Le forfait et le rôle sont lus ICI, côté serveur : un salarié ne voit pas les
 * réglages du Dirigeant, et les réglages de l'ERP sont marqués « Avec l'ERP »
 * quand le forfait ne l'a pas — leur page explique pourquoi. Le refus réel
 * vient de chaque page et de chaque route, jamais de l'absence d'une tuile.
 *
 * Ni bandeau de compte ni sous-titre : la tuile « Mon profil » y mène, et la
 * déconnexion est dans le menu de la personne, en haut à droite.
 */
export default async function SettingsPage() {
  const session = await getSessionOrNull();
  // La disposition (shell) impose déjà une session ; cette garde couvre le cas
  // d'une session expirée entre le rendu de la coquille et celui de la page.
  if (!session) redirect("/login");

  const themes = themesPour({
    dirigeant: session.isManager,
    sessions: planAllows(session.plan, "sessions"),
    dansApplication: estApplicationBureau((await headers()).get("user-agent") ?? ""),
  });

  return (
    <div className="mx-auto max-w-4xl space-y-7">
      <h2 className="text-2xl font-semibold tracking-tight text-ink">Paramètres</h2>

      <TuilesParametres themes={themes} avecErp={planAllows(session.plan, "erp")} />
    </div>
  );
}
