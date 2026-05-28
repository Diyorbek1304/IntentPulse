# IntentPulse MCP Server

A standalone [Model Context Protocol](https://modelcontextprotocol.io) server that exposes
IntentPulse's purchase-intent scoring as a callable tool. It scores a conversation with
Groq (`llama-3.3-70b-versatile`) using the same system prompt as the IntentPulse web app.

- **Server name:** `intentpulse`
- **Version:** `1.0.0`
- **Tool:** `score_intent`
- **Transports:** stdio (local) **and** HTTP + SSE on **port 3001** (remote)

## Setup

```bash
cd mcp-server
npm install
```

Set a Groq API key (the server also falls back to `NEXT_PUBLIC_GROQ_API_KEY`
from the parent app's `.env.local`, so if that's set you can skip this):

```bash
# macOS / Linux
export GROQ_API_KEY=gsk_...

# Windows PowerShell
$env:GROQ_API_KEY="gsk_..."
```

## How to run

```bash
npx ts-node index.ts
```

This starts **both** transports in one process:

- a **stdio** transport (for local, process-spawned MCP clients)
- an **SSE** endpoint at `http://localhost:3001/sse` (POST messages to `/messages?sessionId=...`)

> All diagnostic logging goes to **stderr** so it never corrupts the stdio JSON-RPC stream.

From the repo root you can also run:

```bash
npm run mcp:dev
```

Quick local test of the tool (spins up an in-memory client and calls `score_intent`):

```bash
npx ts-node test-tool.ts
```

## Tool schema

### `score_intent`

Score real-time purchase intent for a conversation.

**Input schema**

```jsonc
{
  "type": "object",
  "properties": {
    "messages": {
      "type": "array",
      "items": { "type": "string" },
      "description": "Conversation turns, oldest first; the last item is the latest message."
    },
    "context": {
      "type": "string",
      "description": "Optional extra context about the user or session."
    }
  },
  "required": ["messages"]
}
```

**Output** (returned as JSON text and as `structuredContent`)

```jsonc
{
  "score": 0,            // 0–100 overall purchase intent
  "category": "",        // detected product/service category
  "urgency": 0,          // 0–100
  "budget_signal": 0,    // 0–100
  "specificity": 0,      // 0–100
  "reasoning": "",       // short explanation
  "key_signals": [""]    // 2–3 short phrases that drove the score
}
```

## Example MCP client call

### stdio (TypeScript)

```ts
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: "npx",
  args: ["ts-node", "index.ts"],
  cwd: "./mcp-server",
});

const client = new Client({ name: "my-app", version: "1.0.0" });
await client.connect(transport);

const result = await client.callTool({
  name: "score_intent",
  arguments: {
    messages: [
      "thinking about going on holiday somewhere warm",
      "need to book by this weekend — comparing Mallorca vs Tenerife right now",
    ],
    context: "Travel publisher chat widget",
  },
});

console.log(result.structuredContent);
// → { score: 88, category: "holiday booking", urgency: 90, ... }
```

### HTTP + SSE

```ts
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";

const transport = new SSEClientTransport(new URL("http://localhost:3001/sse"));
const client = new Client({ name: "my-app", version: "1.0.0" });
await client.connect(transport);

const result = await client.callTool({
  name: "score_intent",
  arguments: { messages: ["budget around £2,500 all-in, 4-star hotels"] },
});
```

### Raw JSON-RPC (tools/call)

```jsonc
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "score_intent",
    "arguments": {
      "messages": ["need to book by this weekend, comparing Mallorca vs Tenerife"],
      "context": "Travel publisher chat widget"
    }
  }
}
```
