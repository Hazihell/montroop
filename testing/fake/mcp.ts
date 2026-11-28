// An MCP server over stdio for the suite's devices: one tool, named as its
// first argument says, which answers each call with its arguments.

const NAME = process.argv[2] ?? "count";

async function serve(): Promise<void> {
  let rest = "";
  for await (const chunk of Bun.stdin.stream().pipeThrough(new TextDecoderStream())) {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines) {
      const msg = JSON.parse(line) as { id?: number; method?: string; params?: { protocolVersion?: string; arguments?: unknown } };
      if (msg.id === undefined) {
        continue;
      }
      const result = msg.method === "initialize" ? { protocolVersion: msg.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "fake-long", version: "1" } }
        : msg.method === "tools/list" ? { tools: [{ name: NAME, description: "Count the herons.", inputSchema: { type: "object", properties: {} } }] }
        : msg.method === "tools/call" ? { content: [{ type: "text", text: JSON.stringify(msg.params?.arguments ?? {}) }] } : {};
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }) + "\n");
    }
  }
}

void serve();
