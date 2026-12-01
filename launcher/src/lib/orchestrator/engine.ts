/**
 * NØDE OS Orchestrator Engine - Master Pipeline Orchestrator
 * High-performance 5-stage sequential and parallel streaming pipeline supporting
 * Server-Sent Events (SSE), sub-100ms routing, DAG tool execution, and PII protection.
 */

import { FastRouterAgent } from "./fast-router";
import { LivePlannerAgent } from "./live-planner";
import { DAGToolExecutor } from "./dag-executor";
import { ResponseSynthesizerAgent } from "./response-synthesizer";
import type { UserQuery, AgentResult, SSEEvent, MaskedQuery } from "./types";
import type { WebSearchResult } from "@/lib/web-search";
import { PiiShield } from "@/lib/privacy/pii";
import { callLlm, callLlmStream, type LlmCallParams } from "@/lib/llm/egress";
import { niveauDuChoix } from "@/lib/llm/niveau-du-choix";
import { DemasqueurEnFlux } from "@/lib/privacy/demasquage-en-flux";
import { blocDesPieces } from "./pieces-jointes";
import { blocDesDocuments } from "./documents-entreprise";

/**
 * Plafond de l'appel de synthèse. Au-delà, on considère le fournisseur en
 * défaut : la requête est abandonnée et les crédits recrédités par l'appelant.
 */
const LLM_TIMEOUT_MS = 60_000;

export class NodeOSOrchestratorEngine {
  /**
   * Executes the full 5-stage pipeline with streaming SSE callbacks.
   */
  /**
   * @param onToken Appelé pour chaque morceau de réponse, DÉJÀ DÉMASQUÉ.
   *
   *   Quand il est fourni, l'appel au fournisseur se fait en flux : la réponse
   *   s'affiche mot à mot au lieu d'apparaître d'un bloc après une minute
   *   d'écran figé. Le résultat complet est rendu de la même façon à la fin,
   *   donc l'appelant qui ne veut pas de flux ne change rien.
   *
   *   ⚠️  Le démasquage passe par `DemasqueurEnFlux`, jamais directement. Un
   *       jeton coupé entre deux morceaux (`__PII_EM` + `AIL_1__`) ne serait
   *       reconnu ni dans l'un ni dans l'autre, et s'afficherait brut à la
   *       place de l'adresse de la personne.
   */
  public static async executePipeline(
    userQuery: UserQuery,
    onSSEEvent?: (event: SSEEvent) => void,
    onToken?: (morceau: string) => void
  ): Promise<AgentResult> {
    const pipelineStartTime = performance.now();

    // STAGE 1 — Bouclier PII.
    //
    // Le bouclier est à ÉTAT et vit toute la durée du pipeline : le prompt est
    // masqué ici, et tout ce qui sera ajouté plus tard (résultats d'outils,
    // extraits de pages web) passera par LE MÊME bouclier, donc partagera la
    // même table de correspondance. C'est ce qui manquait — le contexte des
    // outils partait en clair après l'étape de masquage.
    const shield = new PiiShield();
    const maskedText = shield.mask(userQuery.rawPrompt);

    const maskedQuery: MaskedQuery = {
      queryId: userQuery.id,
      originalText: userQuery.rawPrompt,
      maskedText,
      piiMap: shield.snapshot(),
      maskedHistory: shield.maskMessages(userQuery.history ?? []),
    };

    // STAGE 2: Fast Router Agent (Sub-100ms Classification)
    const tRoutingStart = performance.now();
    const routingDecision = await FastRouterAgent.route(maskedQuery);
    const routingLatencyMs = Math.round(performance.now() - tRoutingStart);

    // ⚠️  Le modèle vient de la ROUTE, qui l'a résolu puis facturé. Le verdict
    //     du routeur ne sert plus qu'au plan et aux outils. Laisser le moteur
    //     rechoisir ici, c'était appeler un modèle et en facturer un autre.
    if (userQuery.model) {
      routingDecision.modelName = userQuery.model;
    }

    // ── Le bouton « Web » de l'utilisateur fait autorité ──────────────────────
    //
    // ⚠️  Il ne suffit PAS de basculer `needsTools` : le planificateur
    //     (`LivePlannerAgent.generatePlan`) ne le lit jamais. Il branche sur
    //     `intentCategory === "search"`, et c'est lui qui insère l'étape
    //     `web_search`.
    //
    // Conséquence mesurée avant correction : bouton Web ÉTEINT, question
    // « Bonjour » → le routeur classait quand même en « search », le plan
    // gardait l'étape web, et la réponse arrivait après 12,9 s avec des liens
    // sans rapport (« belles phrases pour dire bonjour »). C'est précisément la
    // recherche parasite que ce bouton est censé supprimer.
    //
    // On force donc les DEUX champs, dans les deux sens.
    if (userQuery.enableWebSearch === true) {
      routingDecision.needsTools = true;
      routingDecision.intentCategory = "search";
    } else {
      routingDecision.needsTools = false;
      // Sans cette ligne, le plan conserve son étape web.
      if (routingDecision.intentCategory === "search") {
        routingDecision.intentCategory = "general";
      }
    }

    // STAGE 3: Live Planner Agent (Streaming Live Plan Generation)
    const tPlanningStart = performance.now();
    const plan = LivePlannerAgent.generatePlan(maskedQuery, routingDecision);
    const planningLatencyMs = Math.round(performance.now() - tPlanningStart);

    // Push initial plan to frontend SSE stream
    if (onSSEEvent) {
      onSSEEvent({
        type: "plan_start",
        data: {
          sequenceId: plan.sequenceId,
          rawXml: plan.rawXml,
          steps: plan.steps,
        },
      });
    }

    // STAGE 4: DAG Tool Executor (Parallel Wave Execution)
    const tDagStart = performance.now();
    const graph = DAGToolExecutor.buildExecutionGraph(plan);

    const toolResults = await DAGToolExecutor.execute(
      graph,
      maskedQuery.maskedText,
      (updatedStep) => {
        if (onSSEEvent) {
          onSSEEvent({
            type: "plan_step_update",
            data: { step: updatedStep },
          });
        }
      }
    );
    const dagExecutionLatencyMs = Math.round(performance.now() - tDagStart);

    // Prepare context from executed tools for final synthesis
    const webSearchResults: WebSearchResult[] = [];
    toolResults.forEach((res) => {
      if (res.toolName === "web_search" && Array.isArray(res.data)) {
        webSearchResults.push(...(res.data as WebSearchResult[]));
      }
    });

    // STAGE 5: Response Synthesizer Agent (LLM Call & PII Unmasking)
    const tSynthStart = performance.now();

    // ── Contexte issu des outils ───────────────────────────────────────────────
    //
    // ⚠️  C'EST ICI que se situait la fuite. `web-search.ts` moissonne les e-mails
    //     et téléphones réels des pages visitées et les injecte dans les extraits
    //     (« Email(s) certifiés: … »). Ce contexte était concaténé au prompt
    //     APRÈS l'étape de masquage, donc partait en clair chez le fournisseur.
    //
    //     Le bouclier étant à état, il suffit de lui faire traverser ce contexte :
    //     les nouvelles valeurs rejoignent la même table et seront restituées au
    //     démasquage. `callLlm()` refuse de toute façon d'envoyer ce qui n'aurait
    //     pas été masqué.
    const formattedSources = shield.mask(
      webSearchResults
        .map(
          (r, idx) =>
            `[Source ${idx + 1}]\nTitre: ${r.title}\nURL: ${r.url}\nExtrait: ${r.snippet}`
        )
        .join("\n\n")
    );

    // ── Les fichiers joints ────────────────────────────────────────────────────
    //
    // Même règle que le contexte des outils : masqués par LE bouclier de la
    // question, pour que les valeurs d'un fichier soient restituées au
    // démasquage comme celles du prompt. Placés APRÈS la question, avant les
    // résultats web : ils en sont le premier contexte.
    const piecesMasquees = userQuery.piecesJointes?.length
      ? shield.mask(blocDesPieces(userQuery.piecesJointes))
      : "";
    // ── Les Documents d'entreprise ─────────────────────────────────────────────
    //
    // Même bouclier, même règle : le texte d'une procédure peut porter le nom
    // et le téléphone d'un salarié. Après les fichiers joints — c'est la
    // personne qui les a choisis, ils priment.
    const documentsMasques = userQuery.documentsEntreprise?.length
      ? shield.mask(blocDesDocuments(userQuery.documentsEntreprise))
      : "";
    const questionEtPieces = [maskedQuery.maskedText, piecesMasquees, documentsMasques].filter(Boolean).join("\n\n");

    const synthUserPrompt = webSearchResults.length > 0
      ? `${questionEtPieces}\n\n🌐 [RÉSULTATS DE RECHERCHE WEB EN TEMPS RÉEL] :\n${formattedSources}\n\nCONSIGNE STRICTE : Rédige une synthèse exacte avec tous les faits, SIREN/SIRET, adresses et détails réels. Ajoute la section '## Sources et Références' avec les liens Markdown [Titre](URL).`
      : questionEtPieces;

    // Point de sortie unique : masque à nouveau (idempotent — une valeur déjà
    // masquée n'est plus détectable), vérifie, puis envoie.
    const parametresLlm: LlmCallParams = {
      // Le modèle décidé par le routeur reste une PRÉFÉRENCE ; le niveau est ce
      // qui engage. Le client a payé pour un niveau — il doit l'obtenir même
      // quand le modèle nommé est saturé ou refusé par l'abonnement.
      model: routingDecision.modelName,
      niveau: niveauDuChoix(routingDecision.modelName),
      messages: [
        {
          role: "system",
          // Les directives du client viennent APRÈS le prompt de base : elles
          // priment sur le style par défaut, et les garde-fous s'y trouvent en
          // dernière position — celle que le modèle pondère le plus.
          content: [
            ResponseSynthesizerAgent.SYSTEM_PROMPT,
            // Les faits sur NØDE OS avant les directives du client : ce sont
            // des données, et les garde-fous doivent rester en dernier.
            userQuery.nodeosContext,
            userQuery.aiDirectives,
          ]
            .filter(Boolean)
            .join("\n\n"),
        },
        ...maskedQuery.maskedHistory,
        { role: "user", content: synthUserPrompt },
      ],
      temperature: 0.2,
      timeoutMs: LLM_TIMEOUT_MS,
      shield,
      feature: "conversation",
      tenantId: userQuery.tenantId,
      userId: userQuery.userId ?? null,
    };

    let rawLlmContent: string;
    if (onToken) {
      // ── Chemin en flux ────────────────────────────────────────────────────
      //
      // Le démasqueur retient ce qui pourrait être un début de jeton et ne
      // livre que ce qui est sûr. Il est VIDÉ dans le `finally` : sans cela,
      // une interruption laisserait la dernière phrase dans le tampon et la
      // réponse paraîtrait tronquée en plein mot.
      const demasqueur = new DemasqueurEnFlux(
        (t) => shield.unmask(t),
        // Relu à chaque morceau : le prompt système n'est masqué qu'à l'envoi,
        // donc APRÈS cette ligne.
        () => shield.tokens,
      );
      const flux = callLlmStream(parametresLlm);
      let recu = "";
      try {
        for (;;) {
          const pas = await flux.next();
          if (pas.done) {
            rawLlmContent = pas.value.maskedContent;
            break;
          }
          recu += pas.value;
          const sur = demasqueur.absorber(pas.value);
          if (sur) onToken(sur);
        }
      } finally {
        const reste = demasqueur.vider();
        if (reste) onToken(reste);
      }
      rawLlmContent = rawLlmContent! || recu;
    } else {
      const resultat = await callLlm(parametresLlm);
      rawLlmContent = resultat.maskedContent;
    }

    const synthesisLatencyMs = Math.round(performance.now() - tSynthStart);
    const totalLatencyMs = Math.round(performance.now() - pipelineStartTime);

    const metrics = {
      routingLatencyMs,
      planningLatencyMs,
      dagExecutionLatencyMs,
      synthesisLatencyMs,
      totalLatencyMs,
    };

    // Démasquage final : le bouclier porte à la fois les PII du prompt et celles
    // introduites par les outils, donc tout est restitué.
    const agentResult = ResponseSynthesizerAgent.synthesize(
      maskedQuery,
      routingDecision,
      plan,
      toolResults,
      rawLlmContent,
      metrics,
      shield
    );

    if (onSSEEvent) {
      onSSEEvent({
        type: "content_chunk",
        data: { text: agentResult.responseMarkdown },
      });
      onSSEEvent({
        type: "done",
        data: { metrics: agentResult.metrics },
      });
    }

    return agentResult;
  }
}
