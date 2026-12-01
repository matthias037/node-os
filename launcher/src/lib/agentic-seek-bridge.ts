/**
 * NØDE OS AgenticSeek Bridge (Decoupled IPC Client)
 * Connects NØDE IA orchestrator to the isolated agenticSeek sidecar engine
 * via clean inter-process boundary to preserve NØDE OS proprietary license.
 */

import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import type { WebSearchResult } from "./web-search";

const execFileAsync = promisify(execFile);

export interface AgenticSeekResponse {
  success: boolean;
  engine?: string;
  steps?: string[];
  results?: WebSearchResult[];
  error?: string;
}

export async function invokeAgenticSeek(query: string): Promise<AgenticSeekResponse> {
  try {
    const nodeRoot = join(process.cwd(), "..");
    const adapterPath = join(nodeRoot, "services", "agentic_seek", "adapter.py");

    const { stdout } = await execFileAsync("python3", [adapterPath, query], {
      timeout: 12000,
    });

    const data = JSON.parse(stdout) as AgenticSeekResponse;
    if (data && data.success) {
      return data;
    }
  } catch (err) {
    console.warn("[AgenticSeek Sidecar Execution Warning]", err);
  }

  return { success: false, results: [] };
}
