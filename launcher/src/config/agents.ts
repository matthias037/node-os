import type { FeatureId } from "@/config/plans";

/**
 * Registre des agents IA de NØDE OS.
 *
 * ── La distinction fondatrice ────────────────────────────────────────────────
 *
 * Il y a DEUX natures d'IA dans le produit, et les confondre mène à un système
 * incohérent :
 *
 *   • un AGENT SPÉCIALISÉ par logiciel — CRM, ERP, RH, Gantt… Il connaît les
 *     doctypes de SON logiciel, agit dessus par des outils, et vit dans une
 *     plateforme dédiée (`NODE-ai-agent-platform` pour le CRM,
 *     `NODE-ai-agent-platform-ERP` pour l'ERP). Il n'a rien à faire hors de son
 *     périmètre : un agent CRM ne touche pas à la paie.
 *
 *   • la CONVERSATION — qui n'est PAS un agent spécialisé, mais un LLM
 *     généraliste, du même ordre que Claude ou Gemini. Elle répond sur tout,
 *     ne pilote aucun logiciel, et reste servie par l'orchestrateur du launcher
 *     (`lib/orchestrator/`). Elle n'apparaît donc pas dans ce registre.
 *
 * ── Pourquoi ce registre vit DANS le launcher ────────────────────────────────
 *
 * Parce que c'est lui qui facture. Le coût en crédits et le forfait requis sont
 * des décisions commerciales : les laisser à chaque plateforme d'agents, c'est
 * garantir qu'elles divergeront, et qu'un client paiera un tarif différent selon
 * l'agent qu'il sollicite.
 *
 * Les plateformes d'agents ne connaissent donc ni les prix ni les forfaits :
 * elles demandent une autorisation au launcher et reçoivent un verdict.
 */

export interface AgentDefinition {
  /** Identifiant transmis par la plateforme d'agents à chaque appel. */
  id: string;
  labelFr: string;
  /** Logiciel auquel l'agent est rattaché (`tenant_modules.app_key`). */
  appKey: string;
  /**
   * Fonctionnalité de forfait exigée.
   *
   * C'est celle du LOGICIEL, pas une fonctionnalité « IA » distincte : un client
   * qui n'a pas l'ERP dans son forfait n'a aucune raison d'accéder à l'agent ERP.
   */
  feature: FeatureId;
  /**
   * Coût en crédits d'une sollicitation.
   *
   * Débité AVANT l'exécution et remboursé si elle échoue — le client ne paie
   * jamais une réponse qu'il n'a pas eue.
   */
  creditsPerCall: number;
  /**
   * Actions au tarif particulier, en crédits.
   *
   * ── Pourquoi ici et pas un agent de plus ──────────────────────────────────
   *
   * L'analyse quotidienne du CRM lit l'ensemble du pipeline et produit une
   * synthèse : elle ne coûte pas la même chose qu'une question ponctuelle. Mais
   * c'est le MÊME agent, sur le même logiciel — en faire une entrée distincte
   * casserait la règle « un agent par logiciel » que le produit annonce.
   *
   * Le tarif reste donc décidé par NØDE OS, jamais par la plateforme d'agents :
   * elle nomme une action, elle n'en fixe pas le prix.
   */
  actions?: Record<string, number>;
}

/**
 * Agents spécialisés déclarés.
 *
 * ⚠️  Ajouter un agent ici ne le fait pas exister : il faut aussi une plateforme
 *     qui l'implémente. Mais l'omettre le rend inutilisable — l'autorisation est
 *     refusée pour tout identifiant inconnu, plutôt que d'accorder un accès par
 *     défaut à ce qui n'a pas été prévu.
 */
export const AGENTS: Record<string, AgentDefinition> = {
  crm: {
    id: "crm",
    labelFr: "Agent CRM",
    appKey: "crm",
    feature: "crm",
    // Un appel d'agent enchaîne plusieurs requêtes au modèle (routage,
    // planification, synthèse) et lit des documents : il coûte plus qu'un
    // échange de conversation, facturé 1 à 2 crédits.
    creditsPerCall: 3,
    actions: {
      // Analyse matinale ou du soir. Déclenchée À LA DEMANDE : elle se lançait
      // automatiquement à chaque ouverture du tableau de bord CRM, donc deux
      // fois par jour et par utilisateur, sans que personne ne l'ait demandée.
      daily_analysis: 2,
      // Plan d'exécution : UNE complétion structurée, sans chaînage d'agents ni
      // lecture de documents — d'où un tarif inférieur à l'appel complet.
      //
      // Elle était jusqu'ici GRATUITE, et c'était un défaut : la route
      // `generate_plan` appelait Mistral sans rien débiter. Non facturée, elle
      // restait le seul chemin par lequel un client pouvait consommer nos
      // jetons sans que son solde bouge.
      generate_plan: 2,
    },
  },
  erp: {
    id: "erp",
    labelFr: "Agent ERP",
    appKey: "erp",
    feature: "erp",
    creditsPerCall: 3,
  },
  rh: {
    id: "rh",
    labelFr: "Agent RH",
    appKey: "rh",
    feature: "rh",
    creditsPerCall: 3,
  },
  gantt: {
    id: "gantt",
    labelFr: "Agent Projets",
    appKey: "gantt",
    feature: "gantt",
    creditsPerCall: 3,
  },
  mail: {
    id: "mail",
    labelFr: "Agent Messagerie",
    appKey: "mail",
    // ⚠️  `feature: "mail"` et non une fonctionnalité « IA » générique : un
    //     client dont le forfait n'inclut pas la messagerie n'a aucune raison
    //     d'atteindre l'agent qui la pilote. Même règle que l'ERP et le RH.
    feature: "mail",
    // ⚠️  Il ne fait PARTIR aucun message. Il lit, résume, rédige un brouillon
    //     et propose — l'utilisateur relit et envoie. Il n'y a donc aucune
    //     action au tarif particulier : tout ce qu'il fait coûte un appel.
    creditsPerCall: 3,
  },
  sessions: {
    id: "sessions",
    labelFr: "Agent Sessions",
    appKey: "sessions",
    feature: "sessions",
    // Il répond SUR des comptes-rendus déjà produits — il ne transcrit ni
    // n'analyse d'audio, ces deux-là étant facturés par la session
    // elle-même (`sessions_transcription`, `sessions_analyse`).
    creditsPerCall: 3,
  },
};

/**
 * Agent déclaré, ou `null`.
 *
 * `null` sur un identifiant inconnu — jamais un agent par défaut. Une faute de
 * frappe dans l'appelant doit produire un refus visible, pas un accès silencieux
 * à un agent qui n'était pas celui voulu.
 */
export function agentOf(id: string): AgentDefinition | null {
  return AGENTS[id.trim().toLowerCase()] ?? null;
}

/**
 * Coût d'une sollicitation, action comprise.
 *
 * Une action inconnue retombe sur le tarif de base plutôt que d'être refusée :
 * un nom mal orthographié côté plateforme d'agents doit facturer le tarif
 * normal, pas ouvrir un accès gratuit.
 */
export function creditsFor(agent: AgentDefinition, action?: string | null): number {
  if (!action) return agent.creditsPerCall;
  return agent.actions?.[action.trim().toLowerCase()] ?? agent.creditsPerCall;
}

/**
 * Identifiant réservé à la conversation généraliste.
 *
 * Exposé pour que les appelants puissent REFUSER explicitement de la traiter
 * comme un agent spécialisé, au lieu de la voir échouer sur un « agent inconnu »
 * dont le message n'expliquerait rien.
 */
export const CONVERSATION_ID = "conversation";
