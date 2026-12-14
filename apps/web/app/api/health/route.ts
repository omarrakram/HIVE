import { HIVE_PROTOCOL_VERSION } from "@hive/protocol";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ ok: true, service: "hive", protocol: HIVE_PROTOCOL_VERSION });
}
