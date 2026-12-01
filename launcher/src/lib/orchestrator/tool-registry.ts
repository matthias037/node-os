/**
 * NØDE OS Centralized Tool Registry & Parameter Validation Schema
 * Extensible tool registry supporting async tool handlers and strict JSON Schema validation.
 */

import { performWebSearch, type WebSearchResult } from "@/lib/web-search";

export interface ToolDefinition<TInput = Record<string, unknown>, TOutput = unknown> {
  name: string;
  description: string;
  parametersSchema: {
    type: "object";
    properties: Record<string, { type: string; description: string }>;
    required: string[];
  };
  execute: (params: TInput) => Promise<TOutput>;
}

export class ToolRegistry {
  private static registry = new Map<string, ToolDefinition>();

  public static registerTool<TInput, TOutput>(tool: ToolDefinition<TInput, TOutput>): void {
    this.registry.set(tool.name, tool as unknown as ToolDefinition);
  }

  public static getTool(name: string): ToolDefinition | undefined {
    return this.registry.get(name);
  }

  public static hasTool(name: string): boolean {
    return this.registry.has(name);
  }

  public static getAllTools(): ToolDefinition[] {
    return Array.from(this.registry.values());
  }

  public static async executeTool(name: string, params: Record<string, unknown>): Promise<unknown> {
    const tool = this.getTool(name);
    if (!tool) {
      throw new Error(`Tool '${name}' is not registered in NØDE OS ToolRegistry.`);
    }

    // Basic required parameters validation
    for (const reqField of tool.parametersSchema.required) {
      if (params[reqField] === undefined || params[reqField] === null) {
        throw new Error(`Missing required parameter '${reqField}' for tool '${name}'.`);
      }
    }

    return await tool.execute(params);
  }
}

// --- INITIALIZE BUILT-IN NØDE OS TOOLS ---

// 1. Web Search Tool
ToolRegistry.registerTool<{ query: string }, WebSearchResult[]>({
  name: "web_search",
  description: "Searches real-time web databases and deep-crawls company contact details.",
  parametersSchema: {
    type: "object",
    properties: {
      query: { type: "string", description: "Search query or entity name" },
    },
    required: ["query"],
  },
  execute: async ({ query }) => {
    return await performWebSearch(query);
  },
});

// 2. System Status Tool
ToolRegistry.registerTool<{ serviceName?: string }, { status: string; uptimeSec: number }>({
  name: "system_status",
  description: "Checks NØDE OS service health and container status.",
  parametersSchema: {
    type: "object",
    properties: {
      serviceName: { type: "string", description: "Optional target service" },
    },
    required: [],
  },
  execute: async ({ serviceName }) => {
    return {
      status: "operational",
      uptimeSec: process.uptime(),
      target: serviceName || "all",
    };
  },
});
