/**
 * Choix du modèle selon la nature de la demande.
 *
 * ── Ce que c'est, et ce que ce n'est pas ────────────────────────────────────
 *
 * Une HEURISTIQUE : des seuils de longueur et des mots-clés. Aucun modèle n'est
 * appelé pour décider — et c'est le bon choix. Faire trancher un modèle
 * coûterait un appel facturé et une seconde de latence pour décider ce qu'un
 * seuil décide aussi bien et gratuitement.
 *
 * ⚠️  Son verdict ne s'applique QUE si le client a demandé le mode automatique.
 *     S'il a nommé un modèle, c'est le sien qui part — c'est lui qui paie.
 *
 * ⚠️  Il ne doit JAMAIS nommer un modèle absent de `AI_MODELS`. Il proposait
 *     `mistral-medium-latest`, qui n'y figure pas : la route facturait alors le
 *     modèle choisi par le client pendant qu'un tout autre était interrogé.
 *     Trois modèles coexistaient — celui affiché, celui facturé, celui appelé.
 */

import type { MaskedQuery, RoutingDecision, LLMTier } from "./types";

export class FastRouterAgent {
  public static readonly SYSTEM_PROMPT = `KV_CACHE_ID: fast_router_v2
You are the Fast Router Classifier for Node OS. Analyze the input in < 100ms.
Determine:
1. LLM Tier:
   - "tier1_fast": Simple questions, formatting, greetings, direct text edits.
   - "tier2_standard": Information search, CRM/ERP queries, summary, business reports.
   - "tier3_reasoning": Complex code generation, multi-step debugging, architectural design.
2. needsTools: true if web search, system files, database, or code execution are required.
3. intentCategory: "search" | "code" | "system" | "crm_erp" | "general".`;

  /**
   * Evaluates intent and model tier in sub-100ms via pattern heuristic & KV-cached classifier.
   */
  public static async route(maskedQuery: MaskedQuery): Promise<RoutingDecision> {
    const startTime = performance.now();
    const prompt = maskedQuery.maskedText.toLowerCase().trim();

    let tier: LLMTier = "tier1_fast";
    let needsTools = false;
    let intentCategory: RoutingDecision["intentCategory"] = "general";
    let modelName = "mistral-small-latest";

    // Small talk / Greetings / Meta questions (must NOT trigger web search)
    const isGreetingOrSmallTalk =
      /^(salut|bonjour|hello|coucou|bonsoir|merci|yo|hi|ça va|ca va|comment ça va|comment ca va|comment vas[- ]tu|comment allez[- ]vous)[\s.!?]*$/i.test(
        prompt
      );

    const isMetaQuery =
      /(tu sers à quoi|qui es[- ]tu|que sais[- ]tu faire|qu'est[- ]ce que tu sais faire|qu'est ce que tu sais faire|quelles sont tes fonctionnalités|a quoi tu sers|présente[- ]toi|tes capacités|ce que tu sais faire)/i.test(
        prompt
      );

    if (isGreetingOrSmallTalk || isMetaQuery) {
      return {
        queryId: maskedQuery.queryId,
        tier: "tier1_fast",
        modelName: "mistral-small-latest",
        needsTools: false,
        intentCategory: "general",
        confidenceScore: 0.99,
        latencyMs: Math.round(performance.now() - startTime),
      };
    }

    // Intent Heuristics for Sub-5ms Decision
    const isSearch =
      prompt.includes("recherche") ||
      prompt.includes("infos sur") ||
      prompt.includes("entreprise") ||
      prompt.includes("qui est") ||
      prompt.includes("combien") ||
      prompt.includes("adresse");

    const isCode =
      prompt.includes("code") ||
      prompt.includes("function") ||
      prompt.includes("typescript") ||
      prompt.includes("python") ||
      prompt.includes("react") ||
      prompt.includes("bug");

    const isCrmErp =
      prompt.includes("client") ||
      prompt.includes("devis") ||
      prompt.includes("facture") ||
      prompt.includes("stock") ||
      prompt.includes("crm") ||
      prompt.includes("erp");

    const isComplexReasoning =
      prompt.length > 300 ||
      prompt.includes("architecture") ||
      prompt.includes("refonte") ||
      prompt.includes("comparatif détaillé");

    if (isComplexReasoning || (isCode && prompt.length > 150)) {
      tier = "tier3_reasoning";
      modelName = "approfondi";
      needsTools = true;
      intentCategory = isCode ? "code" : "system";
    } else if (isSearch) {
      tier = "tier2_standard";
      modelName = "approfondi";
      needsTools = true;
      intentCategory = "search";
    } else if (isCrmErp) {
      tier = "tier2_standard";
      modelName = "approfondi";
      needsTools = true;
      intentCategory = "crm_erp";
    } else if (isCode) {
      tier = "tier2_standard";
      modelName = "approfondi";
      needsTools = true;
      intentCategory = "code";
    }

    const latencyMs = Math.round(performance.now() - startTime);

    return {
      queryId: maskedQuery.queryId,
      tier,
      modelName,
      needsTools,
      intentCategory,
      confidenceScore: 0.98,
      latencyMs,
    };
  }
}
