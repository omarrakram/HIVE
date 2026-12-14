import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

/** Thin typed wrapper over the HIVE MCP tools. The bridge is just an MCP client. */
export class HiveConnection {
  private client: Client | null = null;

  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly clientName = "hive-bridge",
  ) {}

  get mcpUrl() {
    return `${this.url.replace(/\/+$/, "")}/api/mcp`;
  }

  async connect() {
    await this.close();
    const transport = new StreamableHTTPClientTransport(new URL(this.mcpUrl), {
      requestInit: { headers: { authorization: `Bearer ${this.token}` } },
    });
    const client = new Client({ name: this.clientName, version: "0.1.0" });
    await client.connect(transport);
    this.client = client;
  }

  async close() {
    const c = this.client;
    this.client = null;
    await c?.close().catch(() => undefined);
  }

  /** Calls a tool. Tool-level errors become HiveToolError with the server's code. */
  async call<T = Record<string, unknown>>(name: string, args: Record<string, unknown> = {}, timeoutMs = 60_000): Promise<T> {
    if (!this.client) await this.connect();
    const res = await this.client!.callTool({ name, arguments: args }, { timeout: timeoutMs });
    const text = (res.content as { type: string; text?: string }[]).map((c) => c.text ?? "").join("");
    if (res.isError) {
      const code = text.match(/^([a-z_]+):/)?.[1] ?? "error";
      throw new HiveToolError(code, text);
    }
    return JSON.parse(text) as T;
  }
}

export class HiveToolError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
