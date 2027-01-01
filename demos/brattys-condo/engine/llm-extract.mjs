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

// Long documents are read in pieces of whole lines, so every quote stays a full line of the document.
export function chunkLines(text, maxChars = 12000) {
  const out = []; let cur = [];
  let len = 0;
  for (const line of String(text).split("\n")) {
    if (len + line.length + 1 > maxChars && cur.length) { out.push(cur.join("\n")); cur = []; len = 0; }
    cur.push(line); len += line.length + 1;
  }
  if (cur.length) out.push(cur.join("\n"));
  return out;
}

export async function chatJSON({ baseUrl, model, messages, timeoutMs = 180000 }) {
  assertLocal(baseUrl);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST", headers: { "content-type": "application/json" }, signal: ctl.signal,
      body: JSON.stringify({ model, temperature: 0, response_format: { type: "json_object" }, messages }),
    });
  } finally { clearTimeout(timer); }
  if (!res.ok) throw new Error(`The local model answered ${res.status}`);
  const body = await res.json();
  // drop any visible reasoning block some models emit before the answer
  const text = (body.choices?.[0]?.message?.content || "{}").replace(/<think>[\s\S]*?<\/think>/g, "");
  try { return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)); } catch { return {}; }
}

export async function extractWithModel(docs, {
  baseUrl = process.env.MODEL_BASE_URL || "http://127.0.0.1:11434/v1",
  model = process.env.MODEL || "qwen3.8:27b",
  timeoutMs = 180000, maxChars = 12000,
} = {}) {
  assertLocal(baseUrl);
  const facts = [];
  for (const doc of docs) {
    for (const piece of chunkLines(doc.text, maxChars)) {
      const parsed = await chatJSON({ baseUrl, model, timeoutMs, messages: [{ role: "user", content: prompt({ id: doc.id, text: piece }) }] });
      for (const f of parsed.facts || []) {
        // dates come back as YYYY-MM-DD; everything else as a number
        const value = typeof f.value === "string" && !/^\d{4}-\d{2}-\d{2}$/.test(f.value) ? Number(String(f.value).replace(/[$,%\s]/g, "")) : f.value;
        facts.push({ docId: doc.id, key: String(f.key), value, quote: String(f.quote || ""), source: `model:${model}` });
      }
    }
  }
  return facts;
}

// Is the local model server up, and does it have the model? Never throws.
export async function modelStatus({ baseUrl, model }) {
  try {
    assertLocal(baseUrl);
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 3000);
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/models`, { signal: ctl.signal }).finally(() => clearTimeout(timer));
    if (!res.ok) return { ready: false, why: `the model server answered ${res.status}` };
    const ids = ((await res.json()).data || []).map((m) => m.id);
    const ok = ids.some((id) => id === model || id === `${model}:latest`);
    return ok ? { ready: true, model } : { ready: false, why: `${model} isn't downloaded yet (run: ollama pull ${model})`, models: ids.slice(0, 10) };
  } catch (e) { return { ready: false, why: /Refusing/.test(e.message) ? e.message : "no model server is running on this computer (start Ollama)" }; }
}
