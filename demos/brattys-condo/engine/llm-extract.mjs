// Reads facts with a local language model served by Ollama (or any
// OpenAI-compatible server) on this machine. The model only PROPOSES facts;
// engine.verifyFact() accepts a fact only when its quote appears word for word
// in the document and the value re-read from that quote matches.

import { FACT_TYPES } from "./engine.mjs";

const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export function assertLocal(baseUrl) {
  const host = new URL(baseUrl).hostname;
  const privateLan = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
  if (LOOPBACK.has(host)) return;
  if (privateLan && process.env.ALLOW_PRIVATE_LAN_MODEL === "1") return;
  throw new Error(`Refusing to send documents to ${host}. The model must run on this machine (127.0.0.1). ` +
    "Set ALLOW_PRIVATE_LAN_MODEL=1 only for a model box inside the same office network.");
}

function prompt(doc) {
  const kinds = FACT_TYPES.map((t) => `- ${t.key}${t.perUnit ? ":<unit number>" : ""}: ${t.label} (${t.kind})`).join("\n");
  return [
    "You read one document from an Ontario condominium disclosure package and list the facts it states.",
    "Only list facts of these types:",
    kinds,
    "",
    "Rules:",
    "- quote must be copied character for character from the document: one full line, no edits, no ellipses.",
    "- value is a number (no $ or % sign) except dates, which are YYYY-MM-DD.",
    "- If a fact is not stated, leave it out. Do not infer or calculate.",
    'Reply with JSON only: {"facts":[{"key":"...","value":...,"quote":"..."}]}',
    "",
    `Document id: ${doc.id}`,
    "<document>",
    doc.text,
    "</document>",
  ].join("\n");
}

export async function extractWithModel(docs, {
  baseUrl = process.env.MODEL_BASE_URL || "http://127.0.0.1:11434/v1",
  model = process.env.MODEL || "qwen3.8:27b",
  timeoutMs = 180000,
} = {}) {
  assertLocal(baseUrl);
  const facts = [];
  for (const doc of docs) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    let res;
    try {
      res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: ctl.signal,
        body: JSON.stringify({
          model, temperature: 0,
          response_format: { type: "json_object" },
          messages: [{ role: "user", content: prompt(doc) }],
        }),
      });
    } finally { clearTimeout(timer); }
    if (!res.ok) throw new Error(`Model server answered ${res.status} for ${doc.id}`);
    const body = await res.json();
    // drop any visible reasoning block some models emit before the answer
    const text = (body.choices?.[0]?.message?.content || "{}").replace(/<think>[\s\S]*?<\/think>/g, "");
    let parsed;
    try { parsed = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)); }
    catch { parsed = { facts: [] }; }
    for (const f of parsed.facts || []) {
      // dates come back as YYYY-MM-DD; everything else as a number
      const value = typeof f.value === "string" && !/^\d{4}-\d{2}-\d{2}$/.test(f.value) ? Number(String(f.value).replace(/[$,%]/g, "")) : f.value;
      facts.push({ docId: doc.id, key: String(f.key), value, quote: String(f.quote || ""), source: `model:${model}` });
    }
  }
  return facts;
}
