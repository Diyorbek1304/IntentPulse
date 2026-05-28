import path from "path";
import express from "express";
import dotenv from "dotenv";
import Groq from "groq-sdk";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { z } from "zod";

// Load env from this dir and from the parent Next app's .env.local (convenience).
dotenv.config();
dotenv.config({ path: path.resolve(__dirname, "..", ".env.local") });

const MODEL = "llama-3.3-70b-versatile";
const SSE_PORT = 3001;

// Identical system prompt to the IntentPulse web component (Groq).
const SYSTEM = `You are a real-time purchase intent scoring engine for conversational advertising.
Return ONLY a raw JSON object — no markdown fences, no backticks, no prose before or after.

Schema:
{"score":0,"category":"","urgency":0,"budget_signal":0,"specificity":0,"reasoning":"","key_signals":[""]}

All numeric fields are integers 0–100.
key_signals: array of 2–3 short phrases (≤ 4 words each) that most influenced the score.

Scoring rubric:
0–25   Browsing: vague, exploratory, no clear need
26–50  Considering: category interest, early stage
51–70  Researching: comparing options, needs specifics
71–85  Planning: near-term, budget identified
86–100 Ready to buy: deciding between final options`;

export interface IntentResult {
  score: number;
  category: string;
  urgency: number;
  budget_signal: number;
  specificity: number;
  reasoning: string;
  key_signals: string[];
}

/**
 * Calls Groq with the IntentPulse system prompt and returns the parsed intent JSON.
 */
export async function scoreIntent(
  messages: string[],
  context?: string
): Promise<IntentResult> {
  const apiKey =
    process.env.GROQ_API_KEY || process.env.NEXT_PUBLIC_GROQ_API_KEY;
  if (!apiKey || apiKey === "your_key_here") {
    throw new Error(
      "GROQ_API_KEY is not set (or is the placeholder). Export a real key before calling score_intent."
    );
  }

  const groq = new Groq({ apiKey });

  const prior = messages.slice(0, -1);
  const latest = messages[messages.length - 1] ?? "";
  const ctx = prior.map((m, i) => `[${i + 1}] "${m}"`).join("\n");
  const userContent =
    `${context ? `Context: ${context}\n\n` : ""}` +
    `${ctx ? `Prior turns:\n${ctx}\n\n` : ""}` +
    `Latest message: "${latest}"\n\nReturn intent JSON.`;

  const resp = await groq.chat.completions.create({
    model: MODEL,
    max_tokens: 400,
    messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: userContent },
    ],
  });

  const raw = resp.choices[0]?.message?.content ?? "{}";
  const txt = raw.replace(/```(?:json)?/g, "").trim();
  return JSON.parse(txt) as IntentResult;
}

/**
 * Builds an MCP server instance with the score_intent tool registered.
 * A fresh instance is created per transport/connection.
 */
export function createServer(): McpServer {
  const server = new McpServer({ name: "intentpulse", version: "1.0.0" });

  server.tool(
    "score_intent",
    "Score real-time purchase intent for a conversation using Groq. " +
      "Returns score, category, urgency, budget_signal, specificity, reasoning, and key_signals.",
    {
      messages: z
        .array(z.string())
        .describe("Conversation turns, oldest first; the last item is the latest message."),
      context: z
        .string()
        .optional()
        .describe("Optional extra context about the user or session."),
    },
    async ({ messages, context }) => {
      try {
        const result = await scoreIntent(messages, context);
        return {
          content: [{ type: "text", text: JSON.stringify(result) }],
          structuredContent: result as unknown as Record<string, unknown>,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `score_intent failed: ${message}` }],
          isError: true,
        };
      }
    }
  );

  return server;
}

async function main() {
  // 1) stdio transport for local, process-spawned MCP clients.
  //    NOTE: never write to stdout here — it carries the JSON-RPC stream.
  const stdioServer = createServer();
  await stdioServer.connect(new StdioServerTransport());
  console.error("[intentpulse] stdio transport connected");

  // 2) HTTP + SSE transport for remote clients on port 3001.
  const app = express();
  const transports: Record<string, SSEServerTransport> = {};

  app.get("/sse", async (_req, res) => {
    const transport = new SSEServerTransport("/messages", res);
    transports[transport.sessionId] = transport;
    res.on("close", () => {
      delete transports[transport.sessionId];
    });
    const server = createServer();
    await server.connect(transport);
  });

  app.post("/messages", async (req, res) => {
    const sessionId = req.query.sessionId as string;
    const transport = transports[sessionId];
    if (transport) {
      await transport.handlePostMessage(req, res);
    } else {
      res.status(400).send("No transport found for sessionId");
    }
  });

  app.listen(SSE_PORT, () => {
    console.error(
      `[intentpulse] SSE endpoint on http://localhost:${SSE_PORT}/sse (POST /messages?sessionId=...)`
    );
  });
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
