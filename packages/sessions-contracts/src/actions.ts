import { z } from "zod";

export type ProposedActionStatus =
  | "proposee"
  | "validee"
  | "modifiee"
  | "ignoree"
  | "executee"
  | "echec";

export interface ProposedAction {
  id: string;
  sessionId: string;
  targetModule: string; // e.g. "crm", "erp", "hr"
  actionType: string; // e.g. "create_activity", "create_task", "update_opportunity_stage"
  label: string;
  payload: Record<string, unknown>;
  confidence: number;
  status: ProposedActionStatus;
  userModifiedPayload?: Record<string, unknown>;
  createdAt: string;
}

export interface ActionExecution {
  id: string;
  proposedActionId: string;
  executedBy: string;
  executedAt: string;
  resultJson: Record<string, unknown>;
  remoteObjectRef?: string;
  reversible: boolean;
}

export interface ActionCapability {
  actionType: string;
  label: string;
  description: string;
  targetModule: string;
  requiredFields: string[];
}

export interface ActionPreview {
  actionId: string;
  targetModule: string;
  summary: string;
  diffText: string;
  payloadToExecute: Record<string, unknown>;
}

export const ProposedActionSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  targetModule: z.string(),
  actionType: z.string(),
  label: z.string(),
  payload: z.record(z.unknown()),
  confidence: z.number().min(0).max(1),
  status: z.enum(["proposee", "validee", "modifiee", "ignoree", "executee", "echec"]),
  userModifiedPayload: z.record(z.unknown()).optional(),
  createdAt: z.string(),
});
