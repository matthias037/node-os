import type { PassageTrouve } from "@/lib/documents-entreprise/regles";

/**
 * NØDE OS Orchestrator Engine - Core Type Definitions
 * Complete type specifications for Multi-Agent Orchestration, DAG Execution,
 * Privacy Shield, Fast Routing, and SSE Streaming.
 */

export type LLMTier = "tier1_fast" | "tier2_standard" | "tier3_reasoning";

export interface UserQuery {
  id: string;
  rawPrompt: string;
  /**
   * Entreprise à qui imputer le coût des appels du pipeline.
   *
   * Obligatoire : le pipeline émet plusieurs appels LLM (routage, synthèse), et
   * chacun est une dépense réelle. Sans imputation, elle n'apparaîtrait dans
   * aucune marge.
   */
  tenantId: string;
  userId?: string;
  conversationId?: string;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  gemId?: string;
  enableWebSearch?: boolean;
  /**
   * Directives de configuration IA du client (ton, langue, contexte métier,
   * garde-fous), déjà résolues par `resolveAiConfig`.
   *
   * Sans elles, la conversation ignorait des réglages que l'écran
   * « Configuration IA » annonce pourtant comme valant « pour toutes vos
   * applications » : un client qui demandait le tutoiement et l'anglais les
   * obtenait dans l'assistant du CRM, jamais ici.
   */
  aiDirectives?: string;

  /**
   * Faits sur NØDE OS lui-même, résolus AVANT l'appel.
   *
   * ── Pourquoi ici, et pas un outil du registre ───────────────────────────
   *
   * Il serait tentant d'enregistrer un outil « solde_credits » dans
   * `ToolRegistry`. Ce serait mort-né : il n'y a AUCUN function-calling ici.
   * `getAllTools()` n'est jamais appelé, la liste des outils ne part jamais au
   * modèle, et seul un plan codé en dur peut poser un `toolName` — que seul
   * `web_search` reçoit. C'est exactement le sort de `system_status` :
   * enregistré, et jamais atteint.
   *
   * Le mécanisme qui marche est celui-ci : une chaîne posée avant l'appel et
   * concaténée au message système. C'est aussi celui qu'emploie la plateforme
   * d'agents pour ses compétences — un seul principe des deux côtés.
   */
  nodeosContext?: string;

  /**
   * Modèle à interroger, résolu et DÉJÀ FACTURÉ par la route appelante.
   *
   * ── Pourquoi il vient d'en haut ─────────────────────────────────────────
   *
   * Le moteur choisissait lui-même son modèle, par l'heuristique du routeur,
   * pendant que la route facturait celui que le client avait coché. Trois
   * modèles coexistaient : celui affiché, celui facturé, celui appelé. Un
   * client qui prenait « Small » pour économiser déclenchait « Large » dès
   * 400 caractères, et payait pourtant le tarif Small.
   *
   * Le débit devant précéder l'appel, la RÉSOLUTION doit le précéder aussi.
   * Elle a donc lieu dans la route, une fois pour toutes, et le moteur se
   * contente d'obéir.
   */
  model?: string;

  /**
   * Les fichiers joints à CETTE question, déjà lus en texte par la route
   * (`pieces-jointes.ts`). Le moteur les fait traverser le bouclier avec le
   * reste : ils ne partent jamais en clair.
   */
  piecesJointes?: Array<{ nom: string; texte: string; note: string | null }>;
  /**
   * Les passages des Documents d'entreprise trouvés pour cette question
   * (`lib/documents-entreprise/recherche.ts`), au plus quatre. Masqués par le
   * même bouclier que la question, placés après les fichiers joints.
   */
  documentsEntreprise?: PassageTrouve[];
}

export interface PIIMaskingMap {
  [placeholder: string]: string;
}

export interface MaskedQuery {
  queryId: string;
  originalText: string;
  maskedText: string;
  piiMap: PIIMaskingMap;
  maskedHistory: Array<{ role: "user" | "assistant"; content: string }>;
}

export interface RoutingDecision {
  queryId: string;
  tier: LLMTier;
  modelName: string;
  needsTools: boolean;
  intentCategory: "search" | "code" | "system" | "crm_erp" | "general";
  confidenceScore: number;
  latencyMs: number;
}

export interface PlanStep {
  id: string;
  title: string;
  subtitle: "En attente" | "En cours" | "Terminé" | "Échec";
  description: string;
  toolName?: string;
  toolArgs?: Record<string, unknown>;
  dependencies: string[];
}

export interface LivePlanSequence {
  sequenceId: string;
  steps: PlanStep[];
  rawXml: string;
}

export interface ToolCall {
  callId: string;
  stepId: string;
  toolName: string;
  inputParams: Record<string, unknown>;
  dependencies: string[];
}

export interface ToolExecutionResult {
  callId: string;
  toolName: string;
  status: "success" | "error" | "fallback" | "partial_success";
  data: unknown;
  errorMessage?: string;
  executionTimeMs: number;
}

export interface DAGNode {
  step: PlanStep;
  call?: ToolCall;
  result?: ToolExecutionResult;
  status: "pending" | "running" | "completed" | "failed";
}

export interface DAGExecutionGraph {
  nodes: Map<string, DAGNode>;
  executionOrder: string[][]; // Parallel execution waves: [[step1, step2], [step3]]
}

export interface AgentResult {
  queryId: string;
  responseMarkdown: string;
  plan: LivePlanSequence;
  toolsUsed: string[];
  metrics: {
    routingLatencyMs: number;
    planningLatencyMs: number;
    dagExecutionLatencyMs: number;
    synthesisLatencyMs: number;
    totalLatencyMs: number;
  };
}

export interface SSEEvent {
  type: "plan_start" | "plan_step_update" | "tool_executing" | "tool_result" | "content_chunk" | "done" | "error";
  data: Record<string, unknown>;
}
