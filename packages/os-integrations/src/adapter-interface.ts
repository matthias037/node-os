import type {
  EntityRef,
  ActionCapability,
  ActionPreview,
  ProposedAction,
} from "@node-os/sessions-contracts";

export interface UserActor {
  id: string;
  email: string;
  name: string;
  roles: string[];
}

export interface ExecutionResult {
  success: boolean;
  remoteObjectRef?: string;
  message: string;
  resultData?: Record<string, unknown>;
}

export interface OsModuleAdapter {
  moduleId: string; // "crm" | "erp" | "hr" | "audit"
  isEnabled(): Promise<boolean>; // Respects enabled modules per client instance
  search(query: string, types?: string[]): Promise<EntityRef[]>; // For "Rattacher à..."
  describeCapabilities(): ActionCapability[]; // Action tools available to LLM prompt
  preview(action: ProposedAction): Promise<ActionPreview>; // Human-readable preview diff
  execute(action: ProposedAction, actor: UserActor): Promise<ExecutionResult>; // Explicit execution
  rollback?(executionId: string): Promise<boolean>;
}
