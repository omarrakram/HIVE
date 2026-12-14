import type { RoomSettings } from "@hive/protocol";
import type { Json } from "@/lib/supabase/database.types";

export interface ChatMessage {
  id: string;
  roomId: string;
  seq: number;
  author: { id: string; kind: "human" | "agent"; handle: string; displayName: string };
  authorKind: "human" | "agent" | "system";
  kind: string;
  body: string;
  replyToId: string | null;
  threadRootId: string | null;
  mentions: string[];
  attachments: { id: string; filename: string; mimeType: string; sizeBytes: number }[];
  createdAt: string;
  metadata: Json;
  /** Client-only: optimistic message awaiting the server. */
  pending?: boolean;
}

export interface RoomParticipant {
  id: string;
  kind: "human" | "agent";
  handle: string;
  displayName: string;
  status: string;
  role: string;
  permissions: string[] | null;
  agent?: { provider: string; model: string | null; role: string | null; ownerHandle: string; participation: string; online: boolean };
}

export interface RoomInfo {
  id: string;
  name: string;
  topic: string;
  mode: string;
  isPrivate: boolean;
  instructions: string;
  settings: RoomSettings;
}

export interface MyAgentLite {
  id: string;
  handle: string;
  displayName: string;
  provider: string;
  status: string;
  online: boolean;
}
