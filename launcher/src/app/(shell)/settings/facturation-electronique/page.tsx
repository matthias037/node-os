import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Lock } from "lucide-react";

import { planAllows, planOf } from "@/config/plans";
import { getSessionOrNull } from "@/lib/auth/session";
import { lireEntreprise } from "@/lib/tenancy/entreprise";
import { lireConnexion } from "@/lib/facturation-electronique/connexion";
import { listerFactures } from "@/lib/facturation-electronique/depot";
import { espaceProprietaire } from "@/lib/facturation-electronique/ouverture";
import { plateformeDisponible } from "@/lib/facturation-electronique/superpdp";
import { FacturationElectroniquePanneau } from "@/components/settings/facturation-electronique";

export const metadata: Metadata = {
  title: "Facturation électronique",
  description:
    "Relier votre entreprise à sa plateforme agréée : envoyer vos factures, recevoir celles de vos fournisseurs.",
};

export const dynamic = "force-dynamic";

export default async function FacturationElectroniquePage({
  searchParams,
}: {
  searchParams: Promise<{ connexion?: string }>;
}) {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (!session.isManager) notFound();

  // Un espace Freemium n'a pas d'ERPNext : ni facture à envoyer, ni endroit où
  // ranger celles qu'il recevrait. On l'explique, on ne montre pas un bouton
  // qui mènerait à un refus.
  if (!planAllows(session.plan, "erp")) {
    return (
      <div className="mx-auto max-w-3xl">
        <div className="flex items-start gap-3 rounded-2xl border border-line bg-surface p-5">
          <Lock className="mt-0.5 size-4 shrink-0 text-ink-faint" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-ink">Facturation électronique indisponible</p>
            <p className="text-sm leading-relaxed text-ink-muted">
              Elle envoie vos factures de vente et range celles de vos fournisseurs dans
              vos achats : elle appartient au module de gestion, absent du forfait{" "}
              {planOf(session.plan).labelFr}. Elle sera disponible dès le passage à un
              forfait qui l&apos;inclut.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const [entreprise, connexion, emises, recues, params] = await Promise.all([
    lireEntreprise(session.tenantName),
    lireConnexion(session.tenantId),
    listerFactures(session.tenantId, "emise"),
    listerFactures(session.tenantId, "recue"),
    searchParams,
  ]);

  return (
    <FacturationElectroniquePanneau
      configuree={plateformeDisponible(session.tenantId)}
      proprietaire={espaceProprietaire(session.tenantId)}
      connexion={connexion}
      emises={emises}
      recues={recues}
      retour={params.connexion ?? null}
      reglages={{
        siren: entreprise?.siren ?? "",
        regimeTva: entreprise?.regimeTva ?? "",
        natureActivite: entreprise?.natureActivite ?? "",
        disponibles: entreprise?.facturationPrete ?? false,
      }}
    />
  );
}
