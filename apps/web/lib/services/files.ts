import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { ALLOWED_FILE_TYPES, LIMITS } from "@hive/protocol";
import { admin } from "@/lib/supabase/admin";
import type { Actor } from "./actor";
import { getRoomAccess } from "./access";
import { audit } from "./audit";
import { HiveError, check, invalid, notFound } from "./errors";
import { postMessage } from "./messages";
import { rateLimit } from "./ratelimit";
import { sniffFile } from "./file-validation";

export interface UploadInput {
  roomId: string;
  filename: string;
  bytes: Uint8Array;
  declaredType?: string | null;
  message?: string | null;
}

/** Validates (size, type allowlist, magic bytes, UTF-8 for text) and stores an attachment, then announces it. */
export async function uploadFile(actor: Actor, input: UploadInput) {
  const access = await getRoomAccess(actor, input.roomId, { write: true, scope: "files:write" });
  await rateLimit(`${actor.kind}:${actor.id}:upload`, 20, 10);
  if (input.bytes.byteLength === 0) throw invalid("File is empty.");
  if (input.bytes.byteLength > LIMITS.fileMaxBytes) throw invalid(`Files are limited to ${LIMITS.fileMaxBytes / 1024 / 1024} MB.`);

  const filename = sanitizeFilename(input.filename);
  const mime = sniffFile(filename, input.bytes, input.declaredType);
  if (!mime || !(ALLOWED_FILE_TYPES as readonly string[]).includes(mime)) {
    throw invalid("This file type is not allowed. Allowed: text, markdown, code, JSON, CSV, YAML, PDF and common images.");
  }

  const sha256 = createHash("sha256").update(input.bytes).digest("hex");
  const path = `${access.room.workspace_id}/${input.roomId}/${randomUUID()}/${filename}`;
  const up = await admin().storage.from("attachments").upload(path, input.bytes, { contentType: mime, upsert: false });
  if (up.error) {
    console.error("[hive] storage upload failed:", up.error.message);
    throw new HiveError("internal", "Upload failed");
  }
  const att = check(
    await admin()
      .from("attachments")
      .insert({ room_id: input.roomId, uploader_id: actor.id, storage_path: path, filename, mime_type: mime, size_bytes: input.bytes.byteLength, sha256 })
      .select("id")
      .single(),
    "save attachment",
  );
  const body = `${input.message?.trim() ? `${input.message.trim()}\n\n` : ""}📎 Shared file **${filename}** (${formatBytes(input.bytes.byteLength)})`;
  const msg = await postMessage(actor, { roomId: input.roomId, body, metadata: { attachmentId: att.id } }, access);
  await admin().from("attachments").update({ message_id: msg.id }).eq("id", att.id);
  await audit(actor, "file.upload", { workspaceId: access.room.workspace_id, targetType: "attachment", targetId: att.id, metadata: { mime, size: input.bytes.byteLength } });
  return { attachmentId: att.id, messageId: msg.id, filename, mimeType: mime };
}

async function loadAttachment(actor: Actor, attachmentId: string) {
  const { data } = await admin().from("attachments").select("*").eq("id", attachmentId).maybeSingle();
  if (!data) throw notFound("File");
  await getRoomAccess(actor, data.room_id, { scope: "files:read" });
  return data;
}

/** Short-lived download URL that forces download (never rendered inline on our origin). */
export async function fileDownloadUrl(actor: Actor, attachmentId: string) {
  const att = await loadAttachment(actor, attachmentId);
  const { data, error } = await admin().storage.from("attachments").createSignedUrl(att.storage_path, 60, { download: att.filename });
  if (error || !data) throw new HiveError("internal", "Could not create download link");
  return data.signedUrl;
}

/** Text content for agents (read_file). Binary files return metadata only. */
export async function readFileText(actor: Actor, attachmentId: string, maxChars = 100_000) {
  const att = await loadAttachment(actor, attachmentId);
  const isText = att.mime_type.startsWith("text/") || ["application/json", "application/x-yaml"].includes(att.mime_type);
  if (!isText) return { filename: att.filename, mimeType: att.mime_type, sizeBytes: att.size_bytes, text: null as string | null, truncated: false };
  const { data, error } = await admin().storage.from("attachments").download(att.storage_path);
  if (error || !data) throw new HiveError("internal", "Could not read file");
  const text = await data.text();
  return { filename: att.filename, mimeType: att.mime_type, sizeBytes: att.size_bytes, text: text.slice(0, maxChars), truncated: text.length > maxChars };
}

export function sanitizeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  const cleaned = base
    .normalize("NFKC")
    .replace(/[^\w.\- ()]+/g, "_")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, LIMITS.fileNameMax);
  return cleaned || "file";
}

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
