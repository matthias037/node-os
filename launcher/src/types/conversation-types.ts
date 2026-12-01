import type { NiveauIA } from "@/config/modeles-ia";

export type AIModelId =
  | "approfondi"
  | "mistral-small-latest"
  | "codestral-latest";

/**
 * Ce que le client demande : un modèle nommé, ou « laisse le logiciel choisir ».
 *
 * `"auto"` n'est PAS un modèle — aucun fournisseur ne porte ce nom. C'est une
 * intention, résolue côté serveur en un modèle réel AVANT le débit, pour que
 * le crédit prélevé soit celui du modèle réellement interrogé.
 */
export type AIModelChoice = AIModelId | "auto";

export interface AIModelSpec {
  id: AIModelId;
  /**
   * Le niveau de service acheté par le client.
   *
   * ⚠️  C'EST LUI QUI PART AU RÉGULATEUR, PAS `apiModel`. Le client achète un
   *     niveau ; le régulateur choisit le modèle qui peut réellement répondre à
   *     l'instant T. Sans cette séparation, le catalogue commercial devient une
   *     promesse technique — et c'est exactement ce qui a cassé : « Mistral
   *     Large » était vendu 2 crédits alors que la clé le refuse en 403, et
   *     chaque question longue échouait.
   */
  niveau: NiveauIA;
  name: string;
  provider: "Mistral AI";
  description: string;
  badge: string;
  creditsPerQuery: number;
  /**
   * Modèle préféré. Essayé en premier s'il est appelable, ignoré sinon.
   * Le tarif ne dépend PAS de lui : il dépend de `creditsPerQuery`, qui est ce
   * que le client a accepté de payer.
   */
  apiModel: string;
}

export const AI_MODELS: AIModelSpec[] = [
  // ── ⚠️  « Mistral Large » A ÉTÉ RETIRÉ DU CATALOGUE le 4 septembre 2026 ────
  //
  //     Il y était vendu 2 crédits, et la clé de production le REFUSE : l'appel
  //     rend 403 « This model is not available in your subscription tier ».
  //     Aucun modèle « large » n'existe dans le catalogue de ce compte —
  //     l'alias comme l'identifiant daté. Le client choisissait donc une chose
  //     et en obtenait une autre.
  //
  //     Il est remplacé par un NIVEAU DE SERVICE, pas par un autre nom de
  //     fournisseur. C'est ce que le client achète réellement : le régulateur
  //     sert le meilleur modèle disponible à ce niveau, aujourd'hui
  //     `ministral-14b`.
  //
  // ⚠️  `apiModel` reste `mistral-large-2512` — une PRÉFÉRENCE, essayée en
  //     premier. Le jour où l'abonnement le permet, « Approfondi » redevient
  //     Mistral Large TOUT SEUL, sans qu'une ligne change ici.
  {
    id: "approfondi",
    niveau: "fort",
    name: "Approfondi",
    provider: "Mistral AI",
    description:
      "Pour l'analyse, la rédaction longue et le raisonnement. NØDE OS choisit " +
      "le modèle le plus capable disponible à cet instant.",
    badge: "Raisonnement",
    creditsPerQuery: 2,
    apiModel: "mistral-large-2512",
  },
  {
    id: "mistral-small-latest",
    // ⚠️  « faible », et c'est ce qui rend les deux tarifs honnêtes. Cette
    //     entrée pointait sur `mistral-small`, plafonné à 20 000 jetons/minute
    //     sur ce compte : le régulateur l'écartait en 429 et servait
    //     `ministral-14b` — c'est-à-dire EXACTEMENT ce que sert « Approfondi »,
    //     facturé le double. Le client payait deux crédits pour le même modèle.
    //
    //     Aux deux niveaux correspondent désormais deux modèles réellement
    //     différents : `ministral-8b` ici, `ministral-14b` là. Si l'abonnement
    //     est relevé, « Approfondi » redevient Mistral Large et l'écart se
    //     creuse encore — sans toucher à ce fichier.
    niveau: "faible",
    name: "Rapide",
    provider: "Mistral AI",
    description: "Pour les échanges courts et les réponses immédiates.",
    badge: "Rapide",
    creditsPerQuery: 1,
    apiModel: "ministral-8b-2512",
  },
  {
    id: "codestral-latest",
    niveau: "fort",
    name: "Codestral",
    provider: "Mistral AI",
    description: "Modèle spécialisé pour la génération de code, TypeScript, Python et refactoring.",
    badge: "Expert Code",
    creditsPerQuery: 2,
    apiModel: "codestral-latest",
  },
];

export type AIRoleId = "general" | "coder" | "crm" | "erp";

export interface AIRoleSpec {
  id: AIRoleId;
  title: string;
  description: string;
  systemPrompt: string;
  iconName: string;
}

export const AI_ROLES: AIRoleSpec[] = [
  {
    id: "general",
    title: "Assistant Général",
    description: "Polyvalent pour la recherche, les résumés et les questions du quotidien.",
    systemPrompt:
      "Tu es NØDE IA, l'Intelligence Artificielle développée par NØDE. Tu réponds à toutes les demandes de l'utilisateur comme un LLM puissant et généraliste, tout en exploitant les outils et connecteurs NØDE OS (CRM, ERP, Gmail, Drive). Tu es 100% loyal envers NØDE.",
    iconName: "Bot",
  },
  {
    id: "coder",
    title: "Expert Code & Architecture",
    description: "Spécialiste TypeScript, Python, React, Next.js et APIs.",
    systemPrompt:
      "Tu es un Architecte Logiciel Senior. Fournis du code propre, performant, typé et prêt à la production avec explications concises.",
    iconName: "Code2",
  },
  {
    id: "crm",
    title: "Expert Commercial CRM",
    description: "Rédacteur d'offres commerciales, relances et prospection client.",
    systemPrompt:
      "Tu es un Directeur Commercial expert en conversion B2B. Rédige des messages d'approche et offres percutants.",
    iconName: "Users",
  },
  {
    id: "erp",
    title: "Analyste Gestion & ERP",
    description: "Analyse financière, suivi des stocks et gestion de projet.",
    systemPrompt:
      "Tu es un Contrôleur de Gestion ERP. Analyse les données chiffrées et formule des recommandations pragmatiques.",
    iconName: "Boxes",
  },
];

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: string;
  thinkingProcess?: {
    steps: string[];
    durationMs: number;
    toolsUsed?: string[];
  };
  modelUsed?: AIModelId;
  creditsUsed?: number;
  attachments?: Array<{
    name: string;
    size: string;
    type: string;
  }>;
  /** Les Documents d'entreprise que la réponse cite (`lib/orchestrator/documents-entreprise.ts`). */
  sourcesDocuments?: Array<{ id: string; nom: string; page: number | null }>;
}

export interface ConversationSession {
  id: string;
  title: string;
  createdAt?: string;
  updatedAt?: string | number;
  modelId?: AIModelId;
  roleId?: AIRoleId;
  messages: ChatMessage[];
  pinned?: boolean;
}

export type ChatSession = ConversationSession;
