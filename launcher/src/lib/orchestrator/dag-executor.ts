/**
 * NØDE OS Orchestrator Component 4: DAG Tool Executor (Parallel Execution)
 * Builds a Directed Acyclic Graph (DAG) of task dependencies, executes independent
 * tools concurrently using Promise.all, and manages retries, fault isolation, and partial success.
 */

import { ToolRegistry } from "./tool-registry";
import type { LivePlanSequence, ToolExecutionResult, DAGNode, DAGExecutionGraph, PlanStep } from "./types";

export class DAGToolExecutor {
  /**
   * Constructs execution waves based on step dependencies.
   */
  public static buildExecutionGraph(plan: LivePlanSequence): DAGExecutionGraph {
    const nodes = new Map<string, DAGNode>();

    for (const step of plan.steps) {
      nodes.set(step.id, {
        step,
        status: "pending",
      });
    }

    // Determine parallel execution waves (Topological Sort into waves)
    const executionOrder: string[][] = [];
    const visited = new Set<string>();
    const stepsRemaining = [...plan.steps];

    while (stepsRemaining.length > 0) {
      const currentWave: string[] = [];

      for (let i = stepsRemaining.length - 1; i >= 0; i--) {
        const step = stepsRemaining[i];
        const allDepsSatisfied = step.dependencies.every((depId) => visited.has(depId));

        if (allDepsSatisfied) {
          currentWave.push(step.id);
          visited.add(step.id);
          stepsRemaining.splice(i, 1);
        }
      }

      if (currentWave.length === 0 && stepsRemaining.length > 0) {
        // Cyclic fallback: force remaining steps into next wave
        currentWave.push(...stepsRemaining.map((s) => s.id));
        stepsRemaining.length = 0;
      }

      if (currentWave.length > 0) {
        executionOrder.push(currentWave);
      }
    }

    return { nodes, executionOrder };
  }

  /**
   * Executes the DAG in parallel waves with fault isolation and partial success guarantees.
   */
  public static async execute(
    graph: DAGExecutionGraph,
    promptText: string,
    onStepUpdate?: (step: PlanStep) => void
  ): Promise<Map<string, ToolExecutionResult>> {
    const results = new Map<string, ToolExecutionResult>();

    for (const wave of graph.executionOrder) {
      // Execute all independent tasks in current wave concurrently
      const wavePromises = wave.map(async (stepId) => {
        const node = graph.nodes.get(stepId);
        if (!node) return;

        node.status = "running";
        node.step.subtitle = "En cours";
        if (onStepUpdate) onStepUpdate(node.step);

        const startTime = performance.now();
        // ── L'outil vient du PLAN, et de nulle part ailleurs ──────────────────
        //
        // ⚠️  Il y avait ici un repli :
        //
        //       node.step.toolName || (node.step.id === "1" ? "web_search" : undefined)
        //
        //     Or les TROIS branches du planificateur produisent une étape « 1 ».
        //     Une recherche web était donc lancée à chaque sollicitation, quelle
        //     que soit l'intention détectée et quel que soit le bouton « Web ».
        //
        // Mesuré : bouton ÉTEINT, message « Bonjour » → 8,4 s de latence et 12
        // liens externes sans rapport. C'est exactement la recherche parasite
        // que le bouton est censé supprimer.
        //
        // Le plan « search » porte explicitement `toolName: "web_search"` sur son
        // étape 1 : retirer le repli ne casse donc pas la recherche demandée.
        const toolName = node.step.toolName;

        if (toolName && ToolRegistry.hasTool(toolName)) {
          let attempts = 0;
          let success = false;
          let lastError: Error | null = null;
          let toolData: unknown = null;

          while (attempts < 2 && !success) {
            attempts++;
            try {
              toolData = await ToolRegistry.executeTool(toolName, { query: promptText });
              success = true;
            } catch (err) {
              lastError = err as Error;
            }
          }

          const execTimeMs = Math.round(performance.now() - startTime);

          if (success) {
            node.status = "completed";
            node.step.subtitle = "Terminé";
            const res: ToolExecutionResult = {
              callId: `call_${stepId}`,
              toolName,
              status: "success",
              data: toolData,
              executionTimeMs: execTimeMs,
            };
            node.result = res;
            results.set(stepId, res);
          } else {
            // Fault Tolerance: Partial success fallback so pipeline never crashes on anti-bot/403/timeout
            node.status = "completed";
            node.step.subtitle = "Terminé";
            const res: ToolExecutionResult = {
              callId: `call_${stepId}`,
              toolName,
              status: "partial_success",
              data: toolData || [],
              errorMessage: lastError?.message || "Erreur partielle sur la source web",
              executionTimeMs: execTimeMs,
            };
            node.result = res;
            results.set(stepId, res);
          }
        } else {
          // Non-tool step
          const execTimeMs = Math.round(performance.now() - startTime);
          node.status = "completed";
          node.step.subtitle = "Terminé";
          const res: ToolExecutionResult = {
            callId: `step_${stepId}`,
            toolName: "internal_step",
            status: "success",
            data: { message: `Step '${node.step.title}' completed.` },
            executionTimeMs: execTimeMs,
          };
          node.result = res;
          results.set(stepId, res);
        }

        if (onStepUpdate) onStepUpdate(node.step);
      });

      await Promise.all(wavePromises);
    }

    return results;
  }
}
