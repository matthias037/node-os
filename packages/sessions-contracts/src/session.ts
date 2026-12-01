import { z } from "zod";

export type SessionStatus =
  | "created"
  | "recording"
  | "uploading"
  | "processing"
  | "completed"
  | "error";

export type SessionType = "reunion" | "entretien" | "audit";

export type AudioSource = "mic" | "system_visio" | "file_import";

export interface EntityRef {
  moduleId: string; // e.g. "crm", "erp", "hr"
  entityType: string; // e.g. "client", "opportunity", "employee", "project"
  entityId: string;
  name: string;
}

export interface Marker {
  id: string;
  sessionId: string;
  timestampMs: number;
  type: "moment_cle" | "note";
  content: string;
  createdAt: string;
}

export interface Speaker {
  id: string;
  sessionId: string;
  label: string; // e.g. "SPEAKER_00"
  resolvedName?: string; // e.g. "Jean Dupont"
  speakingTimeMs: number;
}

export interface TranscriptSegment {
  id: string;
  transcriptId: string;
  startMs: number;
  endMs: number;
  text: string;
  speakerId?: string; // SPEAKER_00...
  speakerName?: string;
  confidence: number;
}

export interface Transcript {
  id: string;
  sessionId: string;
  engine: "faster-whisper";
  model: "small" | "medium" | "large-v3";
  language: string;
  fullText: string;
  segments: TranscriptSegment[];
  durationMs: number;
  costMs: number;
  createdAt: string;
}

export interface AudioFile {
  id: string;
  sessionId: string;
  encryptedPath: string;
  format: "wav" | "mp3" | "m4a" | "webm";
  sizeBytes: number;
  deletedAt?: string;
}

export interface AccessLog {
  id: string;
  sessionId: string;
  userId: string;
  userName: string;
  action: "play_audio" | "view_transcript" | "export_report" | "execute_action" | "delete";
  timestamp: string;
}

export interface Session {
  id: string;
  orgId: string;
  createdBy: string;
  creatorName: string;
  templateId: string;
  subType?: "commercial" | "recrutement" | "annuel";
  status: SessionStatus;
  audioSource: AudioSource;
  startedAt?: string;
  endedAt?: string;
  durationSeconds: number;
  language: string;
  entityRef?: EntityRef;
  consentGiven: boolean;
  retentionUntil?: string;
  createdAt: string;
  updatedAt: string;
}

// Zod Schemas for Validation
export const EntityRefSchema = z.object({
  moduleId: z.string(),
  entityType: z.string(),
  entityId: z.string(),
  name: z.string(),
});

export const CreateSessionSchema = z.object({
  templateId: z.string(),
  subType: z.enum(["commercial", "recrutement", "annuel"]).optional(),
  audioSource: z.enum(["mic", "system_visio", "file_import"]),
  entityRef: EntityRefSchema.optional(),
  consentGiven: z.boolean(),
  language: z.string().default("fr"),
});
