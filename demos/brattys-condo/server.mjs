// Private demo server for the firm's own machine.
// Listens on 127.0.0.1 only. Documents go nowhere except the local model.
import { createServer } from "node:http";
import { appendFileSync, mkdirSync } from "node:fs";
import { render } from "./scripts/render.mjs";
import { extractWithModel, assertLocal } from "./engine/llm-extract.mjs";

const PORT = Number(process.env.PORT || 8790);
const MODEL = process.env.MODEL || "qwen3.8:27b";
const BASE = process.env.MODEL_BASE_URL || "http://127.0.0.1:11434/v1";
assertLocal(BASE);
const auditFile = new URL("./data/audit.jsonl", import.meta.url).pathname;
mkdirSync(new URL("./data", import.meta.url).pathname, { recursive: true });

const page = render("server");
const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
const readBody = (req) => new Promise((ok, bad) => { let b = ""; req.on("data", (c) => { b += c; if (b.length > 5e6) bad(new Error("too large")); }); req.on("end", () => ok(b)); });

createServer(async (req, res) => {
  try {
    if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(page);
    }
    if (req.method === "POST" && req.url === "/api/read") {
      const { docs } = JSON.parse(await readBody(req));
      const t0 = Date.now();
      const facts = await extractWithModel(docs, { baseUrl: BASE, model: MODEL });
      return json(res, 200, { model: MODEL, facts, seconds: ((Date.now() - t0) / 1000).toFixed(1) });
    }
    if (req.method === "POST" && req.url === "/api/audit") {
      appendFileSync(auditFile, (await readBody(req)).replace(/\n/g, " ") + "\n");
      return json(res, 200, { ok: true });
    }
    json(res, 404, { error: "not found" });
  } catch (e) { json(res, 500, { error: e.message }); }
}).listen(PORT, "127.0.0.1", () => {
  console.log(`Maple Ridge demo: http://127.0.0.1:${PORT}`);
  console.log(`Local model: ${MODEL} at ${BASE} (documents are sent nowhere else)`);
});
