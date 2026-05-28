import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "./index";

const SAMPLE = [
  "thinking about going on holiday somewhere warm",
  "probably Spain or the Canaries, flying from London",
  "need to book by this weekend — comparing Mallorca vs Tenerife right now",
];

async function main() {
  const server = createServer();
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();

  await server.connect(serverTransport);

  const client = new Client({ name: "intentpulse-test", version: "1.0.0" });
  await client.connect(clientTransport);

  const tools = await client.listTools();
  console.log(
    "Registered tools:",
    tools.tools.map((t) => t.name).join(", ")
  );
  console.log(
    "score_intent input schema:",
    JSON.stringify(
      tools.tools.find((t) => t.name === "score_intent")?.inputSchema,
      null,
      2
    )
  );

  console.log("\nCalling score_intent with sample messages...");
  const result = await client.callTool({
    name: "score_intent",
    arguments: { messages: SAMPLE, context: "Travel publisher chat widget" },
  });

  console.log("\nTool result:");
  console.log(JSON.stringify(result, null, 2));

  await client.close();
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
