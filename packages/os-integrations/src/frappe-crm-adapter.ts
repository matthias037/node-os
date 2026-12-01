import type {
  EntityRef,
  ActionCapability,
  ActionPreview,
  ProposedAction,
} from "@node-os/sessions-contracts";
import type {
  OsModuleAdapter,
  UserActor,
  ExecutionResult,
} from "./adapter-interface.js";

export class FrappeCrmAdapter implements OsModuleAdapter {
  public readonly moduleId = "crm";
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly apiSecret: string;

  constructor(
    baseUrl = process.env.FRAPPE_CRM_URL || "http://localhost:8000",
    apiKey = process.env.FRAPPE_API_KEY || "",
    apiSecret = process.env.FRAPPE_API_SECRET || ""
  ) {
    this.baseUrl = baseUrl;
    this.apiKey = apiKey;
    this.apiSecret = apiSecret;
  }

  public async isEnabled(): Promise<boolean> {
    return Boolean(this.baseUrl && this.apiKey);
  }

  public async search(query: string, _types?: string[]): Promise<EntityRef[]> {
    if (!query || query.length < 2) return [];

    try {
      // Fetch matching Leads, Deals, or Customers from Frappe CRM REST API
      const res = await fetch(
        `${this.baseUrl}/api/resource/CRM Lead?filters=[["lead_name","like","%${encodeURIComponent(query)}%"]]&fields=["name","lead_name"]`,
        {
          headers: {
            Authorization: `token ${this.apiKey}:${this.apiSecret}`,
          },
        }
      );
      if (!res.ok) return [];

      const data = (await res.json()) as { data?: Array<{ name: string; lead_name: string }> };
      return (data.data || []).map((item) => ({
        moduleId: "crm",
        entityType: "lead",
        entityId: item.name,
        name: item.lead_name || item.name,
      }));
    } catch {
      return [];
    }
  }

  public describeCapabilities(): ActionCapability[] {
    return [
      {
        actionType: "create_activity",
        label: "Créer une activité CRM",
        description: "Enregistre un compte-rendu d'appel ou de réunion dans la fiche client",
        targetModule: "crm",
        requiredFields: ["subject", "content", "lead_id"],
      },
      {
        actionType: "create_task",
        label: "Créer une tâche assignée",
        description: "Crée une tâche avec responsable et date d'échéance",
        targetModule: "crm",
        requiredFields: ["title", "assigned_to", "due_date"],
      },
      {
        actionType: "update_opportunity_stage",
        label: "Mettre à jour l'étape de l'opportunité",
        description: "Fait avancer l'opportunité commerciale (ex: Qualification -> Proposition)",
        targetModule: "crm",
        requiredFields: ["deal_id", "new_stage"],
      },
    ];
  }

  public async preview(action: ProposedAction): Promise<ActionPreview> {
    const payload = action.userModifiedPayload || action.payload;
    return {
      actionId: action.id,
      targetModule: "crm",
      summary: `${action.label} (Cible : ${payload.lead_id || payload.deal_id || "CRM"})`,
      diffText: `+ Création objet CRM : ${action.actionType}\n  Payload: ${JSON.stringify(payload, null, 2)}`,
      payloadToExecute: payload,
    };
  }

  public async execute(action: ProposedAction, actor: UserActor): Promise<ExecutionResult> {
    const payload = action.userModifiedPayload || action.payload;

    try {
      // Map NØDE OS JWT user email to Frappe user
      const payloadWithActor = {
        ...payload,
        owner: actor.email,
        created_by_node_os: true,
      };

      const endpoint =
        action.actionType === "create_activity"
          ? `${this.baseUrl}/api/resource/CRM Activity`
          : action.actionType === "create_task"
            ? `${this.baseUrl}/api/resource/CRM Task`
            : `${this.baseUrl}/api/resource/CRM Deal/${payload.deal_id}`;

      const method = action.actionType === "update_opportunity_stage" ? "PUT" : "POST";

      const res = await fetch(endpoint, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `token ${this.apiKey}:${this.apiSecret}`,
        },
        body: JSON.stringify(payloadWithActor),
      });

      if (!res.ok) {
        const errText = await res.text();
        return {
          success: false,
          message: `Échec d'exécution CRM Frappe (${res.status}): ${errText}`,
        };
      }

      const resData = (await res.json()) as { data?: { name?: string } };
      return {
        success: true,
        remoteObjectRef: resData.data?.name || "frappe_crm_obj",
        message: `Action '${action.label}' exécutée avec succès dans Frappe CRM par ${actor.name}.`,
        resultData: resData.data,
      };
    } catch (err) {
      return {
        success: false,
        message: `Erreur de connexion à Frappe CRM : ${(err as Error).message}`,
      };
    }
  }
}
