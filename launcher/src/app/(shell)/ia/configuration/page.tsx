import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BrainCircuit } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { AiPreferencesForm } from "@/components/ia/ai-preferences-form";
import { getSessionOrNull } from "@/lib/auth/session";
import { loadAiPreferences, resolveAiConfig } from "@/lib/ai/preferences";

export const metadata: Metadata = {
  title: "Configuration IA",
};

/**
 * Configuration IA.
 *
 * ── Ce que cette page était ─────────────────────────────────────────────────
 *
 * Cinq lignes décoratives, un cadenas « Bientôt modifiable », et un TODO
 * assumé : « les lignes sont volontairement inertes tant que ce stockage
 * n'existe pas ».
 *
 * ── Ce qui se jouait derrière ───────────────────────────────────────────────
 *
 * Le profil d'entreprise réellement injecté dans le prompt des agents venait de
 * variables d'environnement de la plateforme d'agents — `COMPANY_NAME="Node"`.
 * Autrement dit : l'agent de CHAQUE client s'entendait dire qu'il travaillait
 * pour NØDE, dans le développement logiciel. Le réglage manquant n'était pas un
 * confort, il corrigeait une information fausse donnée au modèle.
 *
 * ── Chargement côté serveur ────────────────────────────────────────────────
 *
 * Les réglages sont lus ici et passés au composant : l'écran s'affiche complet,
 * et le rendu serveur détient déjà la session.
 */
export default async function AiConfigurationPage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  const [rows, effective] = await Promise.all([
    loadAiPreferences({ tenantId: session.tenantId, userId: session.userId }),
    resolveAiConfig({
      tenantId: session.tenantId,
      userId: session.userId,
      plan: session.plan,
    }),
  ]);

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <PageHeader
        title="Configuration IA"
        description="Le comportement de l'IA, partagé par toutes vos applications."
      />

      <AiPreferencesForm
        initial={{
          company: rows.company,
          personal: rows.personal,
          effective: {
            tone: effective.tone,
            language: effective.language,
            model: effective.model,
          },
          viewer: { isManager: session.isManager, plan: session.plan },
        }}
      />

      <div className="flex items-start gap-3 rounded-2xl border border-dashed border-line-strong bg-surface-2/60 p-5">
        <BrainCircuit className="mt-0.5 size-4 shrink-0 text-ink-faint" />
        <p className="text-[13px] leading-relaxed text-ink-muted">
          Ces réglages s&apos;appliquent à toutes vos applications NØDE d&apos;un
          coup : l&apos;assistant du CRM comme la conversation puisent dans la même
          configuration. Ils prennent effet dès la prochaine sollicitation, sans
          reconnexion.
        </p>
      </div>
    </div>
  );
}
