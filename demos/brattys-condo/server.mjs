// Private Grace for the firm's own machine (the 4090 box, or a Mac Studio).
// Listens on 127.0.0.1 only. Documents go nowhere except the model on this computer.
// Same page and the same API shapes as the hosted link's private-GPU mode, without a broker.
import { createServer } from "node:http";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { render } from "./scripts/render.mjs";
import { extractWithModel, assertLocal, modelStatus } from "./engine/llm-extract.mjs";
import { askLocal, cleanDocs } from "./engine/live.mjs";
import { runCheck, readOwnDocument } from "./engine/engine.mjs";
import { loadPackage } from "./engine/load.mjs";

const PORT = Number(process.env.PORT || 8790);
const MODEL = process.env.MODEL || "qwen3.8:27b";
const BASE = process.env.MODEL_BASE_URL || "http://127.0.0.1:11434/v1"; // OpenAI-compatible
const NATIVE = BASE.replace(/\/v1\/?$/, "");                            // Ollama's own API, for answers
assertLocal(BASE);
const root = new URL(".", import.meta.url).pathname;
mkdirSync(`${root}data`, { recursive: true });
const ORIGINALS = loadPackage(`${root}docs/maple-ridge`);
const VENDOR = Object.fromEntries(["pdf.min.mjs", "pdf.worker.min.mjs"].map((f) => [`/vendor/${f}`, readFileSync(`${root}node_modules/pdfjs-dist/legacy/build/${f}`)]));
const page = render("server", { live: true, localModel: true, modelRead: true });
const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
const readBody = (req, max) => new Promise((ok, bad) => { let b = ""; req.on("data", (c) => { b += c; if (b.length > max) { bad(Object.assign(new Error("Request too large."), { status: 413 })); req.destroy(); } }); req.on("end", () => ok(b)); req.on("error", bad); });
let busy = false; // one model job at a time on one GPU
async function oneAtATime(fn) { if (busy) throw Object.assign(new Error("The local model is busy with another request. Try again in a moment."), { status: 429 }); busy = true; try { return await fn(); } finally { busy = false; } }

createServer(async (req, res) => {
  const path = (req.url || "/").split("?")[0];
  try {
    if (req.method === "GET" && (path === "/" || path === "/index.html")) { res.writeHead(200, { "content-type": "text/html; charset=utf-8", "x-content-type-options": "nosniff", "cache-control": "no-store" }); return res.end(page); }
    if (req.method === "GET" && VENDOR[path]) { res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "x-content-type-options": "nosniff" }); return res.end(VENDOR[path]); }
    if (req.method === "GET" && path === "/api/status") return json(res, 200, { ...(await modelStatus({ baseUrl: BASE, model: MODEL })), model: MODEL });
    if (req.method === "POST" && path === "/api/read") {
      const body = JSON.parse(await readBody(req, 2_000_000));
      if (typeof body.text !== "string" || !body.text.trim()) return json(res, 400, { error: "Nothing to read." });
      const name = typeof body.name === "string" ? body.name.slice(0, 80) : "Document";
      const facts = await oneAtATime(() => extractWithModel([{ id: "own", text: body.text }], { baseUrl: BASE, model: MODEL }));
      const report = readOwnDocument(body.text, name, facts);
      return json(res, 200, { report, model: MODEL, candidates: facts.length, accepted: report.ai ? report.ai.accepted : 0 });
    }
    if (req.method === "POST" && path === "/api/grace") {
      const body = JSON.parse(await readBody(req, 400_000));
      const question = String(body.question || "").trim().slice(0, 800);
      if (!question) return json(res, 400, { error: "Empty question." });
      const docs = cleanDocs(body.docs, ORIGINALS);
      const decisions = body.decisions && typeof body.decisions === "object" ? body.decisions : {};
      const history = Array.isArray(body.history) ? body.history : [];
      const out = await oneAtATime(() => askLocal({ baseUrl: NATIVE, model: MODEL }, { question, docs, findings: runCheck(docs).findings, decisions, history }));
      return json(res, 200, { ...out, model: MODEL });
    }
    if (req.method === "POST" && path === "/api/audit") {
      appendFileSync(`${root}data/audit.jsonl`, (await readBody(req, 100_000)).replace(/\n/g, " ") + "\n");
      return json(res, 200, { ok: true });
    }
    json(res, 404, { error: "not found" });
  } catch (e) { json(res, e.status || 500, { error: e.status ? e.message : `Something went wrong: ${e.message}` }); }
}).listen(PORT, "127.0.0.1", async () => {
  console.log(`Grace (private): http://127.0.0.1:${PORT}`);
  const st = await modelStatus({ baseUrl: BASE, model: MODEL });
  console.log(st.ready ? `Local model ready: ${MODEL}. Documents are sent nowhere else.` : `Local model NOT ready: ${st.why}. The page still works with the built-in reader.`);
});
