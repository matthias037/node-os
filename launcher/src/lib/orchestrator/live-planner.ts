/**
 * NØDE OS Orchestrator Component 3: Live Planner Agent
 * Generates an instant streaming action plan formatted as structured XML
 * `<Sequence><Step title="..." subtitle="...">...</Step></Sequence>`
 * for real-time frontend UI rendering.
 */

import type { MaskedQuery, RoutingDecision, LivePlanSequence, PlanStep } from "./types";

export class LivePlannerAgent {
  public static readonly SYSTEM_PROMPT = `KV_CACHE_ID: live_planner_v2
Tu es l'Agent Planner de Node OS.
RÈGLE D'OR : La 1ère étape de TOUT plan doit obligatoirement s'intituler "1. Analyse de la requête".
Tu DOIS générer un plan d'action immédiat au format XML strict :
<Sequence>
  <Step title="1. Analyse de la requête" subtitle="Terminé">Cadrage de l'intention utilisateur.</Step>
  <Step title="2. Action suivante" subtitle="En cours">Description de l'action.</Step>
</Sequence>

Règles :
- Les sous-titres valides sont : "En attente", "En cours", "Terminé".
- Pas de texte autour de la balise <Sequence>.`;

  /**
   * Generates a LivePlanSequence for a given prompt and routing decision.
   */
  public static generatePlan(
    maskedQuery: MaskedQuery,
    decision: RoutingDecision
  ): LivePlanSequence {
    const prompt = maskedQuery.maskedText;
    const steps: PlanStep[] = [];

    if (decision.intentCategory === "search") {
      steps.push({
        id: "1",
        title: "1. Analyse de la requête",
        subtitle: "Terminé",
        description: `Cadrage et extraction des entités pour : "${prompt.slice(0, 45)}"`,
        toolName: "web_search",
        dependencies: [],
      });
      steps.push({
        id: "2",
        title: "2. Interrogation & vérification des sources web",
        subtitle: "En cours",
        description: "Validation des faits et élimination des données non vérifiées.",
        dependencies: ["1"],
      });
      steps.push({
        id: "3",
        title: "3. Synthèse certifiée sans hallucination",
        subtitle: "En attente",
        description: "Mise en page Markdown avec données officielles et liens.",
        dependencies: ["1", "2"],
      });
    } else if (decision.intentCategory === "code") {
      steps.push({
        id: "1",
        title: "1. Analyse de la requête",
        subtitle: "Terminé",
        description: "Étude des contraintes et types TypeScript/Python.",
        dependencies: [],
      });
      steps.push({
        id: "2",
        title: "2. Élaboration de la logique typée",
        subtitle: "En cours",
        description: "Élaboration des modules et composants résilients.",
        dependencies: ["1"],
      });
      steps.push({
        id: "3",
        title: "3. Validation syntaxique & restitution",
        subtitle: "En attente",
        description: "Contrôle de conformité et formatage final.",
        dependencies: ["1", "2"],
      });
    } else {
      steps.push({
        id: "1",
        title: "1. Analyse de la requête",
        subtitle: "Terminé",
        description: `Cadrage et compréhension de l'intention : "${prompt.slice(0, 45)}"`,
        dependencies: [],
      });
      steps.push({
        id: "2",
        title: "2. Orchestration & Exécution NØDE OS",
        subtitle: "En cours",
        description: "Traitement et vérification rigoureuse des connaissances.",
        dependencies: ["1"],
      });
      steps.push({
        id: "3",
        title: "3. Restitution du résultat",
        subtitle: "En attente",
        description: "Rendu direct sans données inventées.",
        dependencies: ["1", "2"],
      });
    }

    const xmlSteps = steps
      .map(
        (s) =>
          `  <Step title="${s.title}" subtitle="${s.subtitle}">\n    ${s.description}\n  </Step>`
      )
      .join("\n");

    const rawXml = `<Sequence>\n${xmlSteps}\n</Sequence>`;

    return {
      sequenceId: `seq_${Date.now()}`,
      steps,
      rawXml,
    };
  }
}
