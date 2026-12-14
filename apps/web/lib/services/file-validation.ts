/** Detects a file's real type from its bytes and extension. Pure — unit tested. */
const EXT_TEXT: Record<string, string> = {
  txt: "text/plain",
  log: "text/plain",
  md: "text/markdown",
  markdown: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  yaml: "application/x-yaml",
  yml: "application/x-yaml",
  ts: "text/x-typescript",
  tsx: "text/x-typescript",
  py: "text/x-python",
  js: "text/javascript",
  mjs: "text/javascript",
  jsx: "text/javascript",
  sql: "text/plain",
  toml: "text/plain",
  rs: "text/plain",
  go: "text/plain",
  java: "text/plain",
  sh: "text/plain",
  css: "text/plain",
};

function startsWith(bytes: Uint8Array, sig: number[], offset = 0) {
  return sig.every((b, i) => bytes[offset + i] === b);
}

export function sniffFile(filename: string, bytes: Uint8Array, _declared?: string | null): string | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return "image/gif";
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";

  // Anything else must be valid UTF-8 text without NUL bytes and with a known text extension.
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  const type = EXT_TEXT[ext];
  if (!type) return null;
  if (bytes.includes(0)) return null;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
  return type;
}
