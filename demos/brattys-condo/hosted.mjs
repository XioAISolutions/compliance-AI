// Hosted version for sharing a link (e.g. on Railway).
// Built-in checks run in the visitor's browser. The public fixtures mode sends
// questions and fictional documents to XIO's authenticated private GPU worker.
// Other installations opt in to hosted model, GPU document reading, or voice
// features with GRACE_LINK_SENDS and their corresponding service credentials.
import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { timingSafeEqual } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { render } from "./scripts/render.mjs";
import { loadPackage } from "./engine/load.mjs";
import { runCheck, readOwnDocument } from "./engine/engine.mjs";
import { extractWithModel } from "./engine/llm-extract.mjs";
import { withDeskLease, DESK_MODEL, DESK_OLLAMA } from "./engine/desk-lease.mjs";
import { askLive, askLocal, cleanDocs, checkQuotes, LIVE_MODEL } from "./engine/live.mjs";
import { createGpuBroker } from "./engine/gpu-broker.mjs";
import { askDesk, askDeskLocal, checkDeskReply } from "./engine/desk-chat.mjs";
import { fdDeskDocs } from "./engine/firmdesk.mjs";
import { decodeSpeech, SPEECH_BODY_LIMIT, transcribeSpeech } from "./engine/speech.mjs";

const PORT = Number(process.env.PORT || 8080);
const LOCAL = process.env.GRACE_DESK_LOCAL === "1";
const FIXTURES_ONLY = !LOCAL && process.env.GRACE_PUBLIC_FIXTURES_ONLY === "1";
const LINK_SENDS = process.env.GRACE_LINK_SENDS === "1";
const ANTHROPIC = !LOCAL && !FIXTURES_ONLY && LINK_SENDS && Boolean(process.env.ANTHROPIC_API_KEY);
const GPU = !LOCAL && LINK_SENDS && Boolean(process.env.GRACE_GPU_BROKER_TOKEN?.trim());
const MODEL_READ = LOCAL || (GPU && !FIXTURES_ONLY);
const LIVE = LOCAL || ANTHROPIC || GPU;
const CHAT = ANTHROPIC || (FIXTURES_ONLY && GPU);
const SPEECH = FIXTURES_ONLY && GPU && process.env.GRACE_LINK_SPEECH === "1";
const SPEECH_BIN = process.env.GRACE_TINYASR_BIN || "/workspace/slava/brattys-condo-state/tinyasr/tinyasr-transcribe";
const VOICE = !FIXTURES_ONLY && LINK_SENDS && Boolean(process.env.ELEVENLABS_API_KEY);
const VOICE_ID = process.env.ELEVENLABS_VOICE_ID || "JBFqnCBsd6RMkjVDRZzb";
const VOICE_MODEL = process.env.ELEVENLABS_MODEL || "eleven_flash_v2_5";
const ORIGINALS = loadPackage(new URL("./docs/maple-ridge", import.meta.url).pathname);
const REVISED_DISCLOSURE = "01-disclosure-statement";
const REVISED = ORIGINALS.map((doc) => doc.id === REVISED_DISCLOSURE
  ? { ...doc, text: readFileSync(new URL(`./docs/revisions/${REVISED_DISCLOSURE}-revised.md`, import.meta.url), "utf8") }
  : doc);
const MAPLE_TITLES = { "01-disclosure-statement": "disclosure statement", "02-declaration": "declaration", "03-budget-statement": "budget statement", "04-agreement-of-purchase-and-sale": "agreement of purchase and sale", "05-tarion-addendum": "Tarion addendum" };
const client = ANTHROPIC ? new Anthropic({ timeout: 45_000, maxRetries: 1 }) : null;
const gpu = GPU ? createGpuBroker(process.env.GRACE_GPU_BROKER_TOKEN.trim(), checkedGpuReply) : null;

function mapleDocuments(body) {
  if (FIXTURES_ONLY) {
    if (body.fixtureVersion === undefined || body.fixtureVersion === "original") return ORIGINALS;
    if (body.fixtureVersion === "revised") return REVISED;
    throw Object.assign(new Error("Invalid demo version."), { status: 400 });
  }
  const docs = body.docs;
  if (docs !== undefined && (!Array.isArray(docs) || docs.length !== ORIGINALS.length || docs.some((d) => !d || typeof d.text !== "string" || d.text.length >= 20_000 || !ORIGINALS.some((o) => o.id === d.id)) || new Set(docs.map((d) => d.id)).size !== ORIGINALS.length)) {
    throw Object.assign(new Error("Invalid demo documents."), { status: 400 });
  }
  return cleanDocs(docs, ORIGINALS);
}

const STATEMENT_AMOUNT = /^((?:Sale price|Credit purchaser with deposits|Balance due on closing): )\$(?:0|[1-9]\d{0,2}(?:,\d{3}){0,4})(?:\.\d{2})?\.$/;
function demoStatement(doc, text) {
  if (!doc.id.endsWith("-soa")) return false;
  const oldLines = doc.text.split("\n");
  const newLines = text.split("\n");
  return oldLines.length === newLines.length && oldLines.every((line, i) => {
    if (line === newLines[i]) return true;
    const title = line.match(STATEMENT_AMOUNT)?.[1];
    return Boolean(title && title === newLines[i].match(STATEMENT_AMOUNT)?.[1]);
  });
}

function checkedGpuReply(kind, payload, reply) {
  if (kind === "speech") {
    if (reply?.status !== 200 || typeof reply.body?.text !== "string") {
      return { status: 503, body: { error: "Dictation is temporarily unavailable. You can still type your question." } };
    }
    return { status: 200, body: { text: reply.body.text.slice(0, 1200) } };
  }
  const bad = { status: 503, body: { error: "The private GPU did not answer. Please try again." } };
  if (reply?.status !== 200) return bad;
  if (kind === "read") {
    if (typeof reply.body?.model !== "string") return bad;
    // Never take the worker's report on trust: re-check every figure it proposes against the file here.
    // A worker on older code sends only its report; then the built-in readers run here and its count is shown.
    const facts = Array.isArray(reply.body.facts) ? reply.body.facts.slice(0, 300).filter((f) => f && typeof f.quote === "string" && typeof f.key === "string").map((f) => ({ key: f.key, value: f.value, quote: f.quote.slice(0, 600), source: `model:${String(reply.body.model).slice(0, 60)}` })) : [];
    const report = readOwnDocument(payload.text, payload.name, facts);
    return { status: 200, body: { report, model: String(reply.body.model).slice(0, 100), candidates: facts.length || Number(reply.body.candidates) || 0, accepted: report.ai ? report.ai.accepted : 0, rechecked: Boolean(facts.length) } };
  }
  if (typeof reply.body?.answer !== "string" || !Array.isArray(reply.body.cites)) return bad;
  if (kind === "desk") {
    if (!Array.isArray(reply.body.edits)) return bad;
    const body = checkDeskReply(reply.body, [...payload.deskDocs, ...payload.mapleDocs]);
    body.dropped = [...body.dropped, ...(Array.isArray(reply.body.dropped) ? reply.body.dropped : [])].slice(0, 100);
    body.editsDropped = [...body.editsDropped, ...(Array.isArray(reply.body.editsDropped) ? reply.body.editsDropped : [])].slice(0, 100);
    return { status: 200, body: { ...body, model: String(reply.body.model || "Private GPU").slice(0, 100) } };
  }
  const { kept, dropped } = checkQuotes(reply.body.cites, payload.docs);
  const findings = runCheck(payload.docs).findings;
  return { status: 200, body: {
    answer: reply.body.answer.slice(0, 2000),
    cites: kept,
    dropped: [...dropped, ...(Array.isArray(reply.body.dropped) ? reply.body.dropped : [])].slice(0, 100),
    items: (Array.isArray(reply.body.items) ? reply.body.items : []).filter((n) => findings.some((f) => f.number === n)),
    model: String(reply.body.model || "Private GPU").slice(0, 100),
  } };
}

const page = render("hosted", { live: LIVE, voice: VOICE, localModel: LOCAL, modelRead: MODEL_READ, chat: CHAT, fixturesOnly: FIXTURES_ONLY, speech: SPEECH });
const OG_PNG = readFileSync(new URL("./web/assets/og.png", import.meta.url));
// Grace's recorded lines (made once with ElevenLabs). Served as plain files, so listening needs no key and sends nothing.
const CLIP_DIR = new URL("./web/assets/voice/", import.meta.url);
const CLIPS = Object.fromEntries(readdirSync(CLIP_DIR).filter((f) => /^[a-z0-9]+\.mp3$/.test(f)).map((f) => ["/voice/" + f, readFileSync(new URL(f, CLIP_DIR))]));
function sendClip(req, res, buf) {
  const head = { "content-type": "audio/mpeg", "accept-ranges": "bytes", "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" };
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ""));
  if (m && (m[1] || m[2])) {
    let start = m[1] ? Number(m[1]) : Math.max(0, buf.length - Number(m[2]));
    let end = m[1] && m[2] ? Math.min(Number(m[2]), buf.length - 1) : buf.length - 1;
    if (start > end || start >= buf.length) { res.writeHead(416, { "content-range": `bytes */${buf.length}` }); return res.end(); }
    res.writeHead(206, { ...head, "content-range": `bytes ${start}-${end}/${buf.length}`, "content-length": end - start + 1 });
    return res.end(req.method === "HEAD" ? undefined : buf.subarray(start, end + 1));
  }
  res.writeHead(200, { ...head, "content-length": buf.length });
  return res.end(req.method === "HEAD" ? undefined : buf);
}
const PDFJS = new URL("./node_modules/pdfjs-dist/legacy/build/", import.meta.url);
const VENDOR = { "/vendor/pdf.min.mjs": readFileSync(new URL("pdf.min.mjs", PDFJS)), "/vendor/pdf.worker.min.mjs": readFileSync(new URL("pdf.worker.min.mjs", PDFJS)) };
// Link preview for Outlook, Teams, Slack and iMessage. The host only fills meta tags, and is checked first.
function pageFor(req) {
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
  if (!/^[a-z0-9.-]+(:\d{2,5})?$/i.test(host)) return page;
  const origin = `https://${host}`;
  const t = "Grace: condo document check (demo)";
  const d = "Check an amended disclosure statement and compare the fictional closing files. " + (FIXTURES_ONLY && LIVE
    ? "If you ask Grace a question, XIO’s model reads your question and the sample files. Opened files stay in your browser."
    : LIVE || VOICE ? "The checks run in your browser. Optional AI features use the configured service." : "Nothing you type or open leaves the page.");
  return page.replace("<!--OG-->", [
    `<meta property="og:type" content="website">`, `<meta property="og:site_name" content="XIO AI">`,
    `<meta property="og:title" content="${t}">`, `<meta property="og:description" content="${d}">`,
    `<meta property="og:url" content="${origin}/">`, `<meta property="og:image" content="${origin}/og.png">`,
    `<meta property="og:image:width" content="1200">`, `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="Grace, condo document check: an amended disclosure statement checked change by change.">`,
    `<meta name="twitter:card" content="summary_large_image">`,
  ].join("\n"));
}
const connect = LIVE || VOICE ? "'self'" : "'none'";
const CSP = `default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline' 'self'; worker-src 'self'; connect-src ${connect}; img-src data:; media-src 'self' blob: data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`;

// Simple per-visitor and per-day limits so a shared link can't run up a bill.
const hits = new Map(); let day = new Date().toISOString().slice(0, 10); let dayCount = { grace: 0, voice: 0 };
const dailyGrace = Number(process.env.GRACE_DAILY_LIMIT ?? (FIXTURES_ONLY ? 30 : 600));
const DAILY = { grace: Number.isSafeInteger(dailyGrace) && dailyGrace >= 0 ? dailyGrace : FIXTURES_ONLY ? 30 : 600, voice: Number(process.env.VOICE_DAILY_LIMIT || 400) };
const HOURLY = { grace: FIXTURES_ONLY ? 12 : 60, voice: 60 };
function allow(req, kind) {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) { day = today; dayCount = { grace: 0, voice: 0 }; hits.clear(); }
  const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
  const key = `${kind}:${ip}`; const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < 3_600_000);
  if (list.length >= HOURLY[kind] || dayCount[kind] >= DAILY[kind]) return false;
  list.push(now); hits.set(key, list); dayCount[kind]++;
  return true;
}
const readBody = (req, max) => new Promise((ok, bad) => {
  let size = 0;
  const chunks = [];
  req.on("data", (chunk) => {
    size += chunk.length;
    if (size > max) {
      chunks.length = 0;
      bad(Object.assign(new Error("Request too large."), { status: 413 }));
    } else chunks.push(chunk);
  });
  req.on("end", () => ok(Buffer.concat(chunks).toString("utf8")));
  req.on("error", bad);
});
async function readJson(req, max) {
  const raw = await readBody(req, max);
  try {
    const body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw Object.assign(new Error("Invalid JSON request."), { status: 400 });
  }
}
const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };

async function handle(req, res, worker = false) {
  const path = (req.url || "/").split("?")[0];
  try {
    // The PDF reader (pdf.js, Apache-2.0). Only code is served; a PDF the visitor opens is read in their browser.
    if (path === "/vendor/pdf.min.mjs" || path === "/vendor/pdf.worker.min.mjs") {
      res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" });
      return res.end(VENDOR[path]);
    }
    if (path === "/health") { res.writeHead(200, { "content-type": "text/plain" }); return res.end("ok"); }

    if ((["/api/gpu/work", "/api/gpu/result", "/api/gpu/heartbeat"].includes(path)) && req.method === "POST") {
      if (!GPU) return json(res, 404, { error: "Private GPU is off." });
      if (!gpu.authorized(req.headers.authorization)) return json(res, 401, { error: "Unauthorized." });
      if (path === "/api/gpu/work") {
        await readJson(req, 1000);
        const work = await gpu.work();
        if (work) return json(res, 200, work);
        res.writeHead(204, { "cache-control": "no-store" });
        return res.end();
      }
      if (path === "/api/gpu/heartbeat") {
        const body = await readJson(req, 1000);
        return gpu.heartbeat(body.job, body.claim) ? json(res, 200, { ok: true }) : json(res, 404, { error: "Question expired or not assigned." });
      }
      const body = await readJson(req, 500_000);
      if (!gpu.finish(body.job, body.claim, body.reply)) return json(res, 404, { error: "Question expired or not assigned." });
      return json(res, 200, { ok: true });
    }

    if (path === "/api/grace/result" && req.method === "POST") {
      if (!GPU) return json(res, 404, { error: "Private GPU is off." });
      const body = await readJson(req, 1000);
      if (typeof body.id !== "string" || !/^[A-Za-z0-9_-]{32}$/.test(body.id)) return json(res, 400, { error: "Invalid question ticket." });
      const result = gpu.result(body.id);
      return json(res, result.status, result.body);
    }

    if (path === "/api/speech" && req.method === "POST") {
      if (!worker && !SPEECH) return json(res, 404, { error: "Dictation is off on this link." });
      if (!worker && !allow(req, "grace")) return json(res, 429, { error: "This link has reached its request limit. Try again later." });
      const { audio } = await readJson(req, SPEECH_BODY_LIMIT);
      const pcm = decodeSpeech(audio);
      if (worker) return json(res, 200, { text: await transcribeSpeech(pcm, SPEECH_BIN) });
      const queued = gpu.enqueue("speech", { audio });
      return queued.id ? json(res, 202, { id: queued.id }) : json(res, queued.status, { error: queued.error });
    }

    if (path === "/api/read" && req.method === "POST") {
      if (!MODEL_READ) return json(res, 404, { error: "Private document reading is off." });
      if (!allow(req, "grace")) return json(res, 429, { error: "Grace has answered a lot of questions from this link today. Try again later." });
      const body = await readJson(req, 150_000);
      if (typeof body.text !== "string" || !body.text.trim() || body.text.length > 30_000) return json(res, 400, { error: "Choose a text document of up to 30,000 characters." });
      const name = typeof body.name === "string" ? body.name.slice(0, 80) : "Document";
      if (LOCAL) {
        const docs = [{ id: "own", text: body.text }];
        const facts = await withDeskLease(() => extractWithModel(docs, { baseUrl: DESK_OLLAMA + "/v1", model: DESK_MODEL }));
        const report = readOwnDocument(body.text, name, facts);
        return json(res, 200, { report, facts: facts.map(({ key, value, quote }) => ({ key, value, quote })), model: DESK_MODEL, candidates: facts.length, accepted: report.ai ? report.ai.accepted : 0 });
      }
      const queued = gpu.enqueue("read", { text: body.text, name });
      return queued.id ? json(res, 202, { id: queued.id }) : json(res, queued.status, { error: queued.error });
    }

    if (path === "/api/grace" && req.method === "POST") {
      if (!LIVE) return json(res, 404, { error: "Live answers are off." });
      if (!allow(req, "grace")) return json(res, 429, { error: "Grace has answered a lot of questions from this link today. Try again later." });
      const body = await readJson(req, 200_000);
      const question = typeof body.question === "string" ? body.question.trim().slice(0, 800) : "";
      if (!question) return json(res, 400, { error: "Empty question." });
      const docs = mapleDocuments(body);
      if ((LOCAL || GPU) && docs.reduce((sum, doc) => sum + doc.text.length, 0) > 120_000) return json(res, 400, { error: "Document package exceeds the model's input limit." });
      const decisions = body.decisions && typeof body.decisions === "object" && !Array.isArray(body.decisions)
        ? Object.fromEntries(Object.entries(body.decisions).filter(([, call]) => call === "raise" || call === "note")) : {};
      const history = Array.isArray(body.history) ? body.history.slice(-6).filter((h) => h && typeof h.q === "string" && typeof h.a === "string").map((h) => ({ q: h.q.slice(0, 500), a: h.a.slice(0, 800) })) : [];
      if (GPU) {
        const queued = gpu.enqueue("grace", { question, docs, decisions, history });
        if (queued.id) return json(res, 202, { id: queued.id });
        if (!client || queued.status !== 503) return json(res, queued.status, { error: queued.error });
      }
      const result = runCheck(docs);
      const context = { question, docs, findings: result.findings, decisions, history };
      const out = LOCAL ? await withDeskLease(() => askLocal({ baseUrl: DESK_OLLAMA, model: DESK_MODEL }, context)) : await askLive(client, context);
      return json(res, 200, { ...out, model: LOCAL ? DESK_MODEL : LIVE_MODEL });
    }

    if (path === "/api/desk" && req.method === "POST") {
      if (worker) {
        const context = await readJson(req, 300_000);
        if (typeof context.question !== "string" || !context.question.trim() || !Array.isArray(context.deskDocs) || !Array.isArray(context.mapleDocs) || !Array.isArray(context.findings)) {
          return json(res, 400, { error: "Invalid desk request." });
        }
        const out = await withDeskLease(() => askDeskLocal({ baseUrl: DESK_OLLAMA, model: DESK_MODEL }, context));
        return json(res, 200, { ...out, model: DESK_MODEL });
      }
      if (!CHAT) return json(res, 404, { error: "Grace's chat is off on this link." });
      if (!allow(req, "grace")) return json(res, 429, { error: "Grace has answered a lot of questions from this link today. Try again later." });
      const body = await readJson(req, 300_000);
      const question = typeof body.question === "string" ? body.question.trim().slice(0, 1200) : "";
      if (!question) return json(res, 400, { error: "Empty question." });
      // The demo's date comes from the page, but only within two days of the server's own clock.
      const sent = Date.parse(body.now), nowMs = Date.now();
      const now = Number.isFinite(sent) && Math.abs(sent - nowMs) < 2 * 86_400_000 ? new Date(sent) : new Date(nowMs);
      const overrides = {};
      if (body.overrides && typeof body.overrides === "object" && !Array.isArray(body.overrides)) {
        for (const doc of fdDeskDocs(now)) {
          const text = body.overrides[doc.id];
          if (doc.id.startsWith("lc-") && typeof text === "string" && text.length < 8000 && (!FIXTURES_ONLY || demoStatement(doc, text))) overrides[doc.id] = text;
        }
      }
      const maple = mapleDocuments(body).map((d) => ({ ...d, title: MAPLE_TITLES[d.id] || d.id }));
      const history = Array.isArray(body.history) ? body.history.slice(-8).filter((h) => h && typeof h.q === "string" && typeof h.a === "string").map((h) => ({ q: h.q.slice(0, 600), a: h.a.slice(0, 900) })) : [];
      const screen = typeof body.screen === "string" ? body.screen.slice(0, 300) : "";
      const state = typeof body.state === "string" ? body.state.slice(0, 1500) : "";
      const context = { question, screen, state, history, deskDocs: fdDeskDocs(now, overrides), mapleDocs: maple, findings: runCheck(maple).findings };
      if (FIXTURES_ONLY) {
        const queued = gpu.enqueue("desk", context);
        return queued.id ? json(res, 202, { id: queued.id }) : json(res, queued.status, { error: queued.error });
      }
      const out = await askDesk(client, context);
      return json(res, 200, { ...out, model: LIVE_MODEL });
    }

    if (path === "/api/voice" && req.method === "POST") {
      if (!VOICE) return json(res, 404, { error: "Voice is off." });
      if (!allow(req, "voice")) return json(res, 429, { error: "Voice limit reached for today." });
      const text = String(JSON.parse(await readBody(req, 20_000)).text || "").trim().slice(0, 1200);
      if (!text) return json(res, 400, { error: "Nothing to read." });
      const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(VOICE_ID)}?output_format=mp3_44100_128`, {
        method: "POST",
        headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY, "content-type": "application/json", accept: "audio/mpeg" },
        body: JSON.stringify({ text, model_id: VOICE_MODEL }),
      });
      if (!r.ok) { console.error("voice error", r.status, (await r.text()).slice(0, 300)); return json(res, 502, { error: "The voice service didn't answer." }); }
      res.writeHead(200, { "content-type": "audio/mpeg", "cache-control": "no-store" });
      return res.end(Buffer.from(await r.arrayBuffer()));
    }

    if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); return res.end(); }
    if (CLIPS[path]) return sendClip(req, res, CLIPS[path]);
    if (path === "/og.png") { res.writeHead(200, { "content-type": "image/png", "cache-control": "public, max-age=86400" }); return res.end(req.method === "HEAD" ? undefined : OG_PNG); }
    if (path !== "/" && path !== "/index.html") { res.writeHead(302, { location: "/" }); return res.end(); }
    res.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": CSP,
      "x-robots-tag": "noindex, nofollow",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "permissions-policy": "microphone=(self), camera=(), geolocation=()",
      "cache-control": "no-store",
    });
    res.end(req.method === "HEAD" ? undefined : pageFor(req));
  } catch (e) {
    console.error("Request failed", e?.status || 500, e?.name || "Error");
    if (!res.headersSent) json(res, e?.status || 500, { error: e?.status ? e.message : "Something went wrong on the server." });
  }
}

createServer((req, res) => handle(req, res)).listen(PORT, LOCAL ? "127.0.0.1" : "0.0.0.0", () => console.log(`Maple Ridge hosted demo on port ${PORT} (live answers ${LIVE ? "on" : "off"}, private GPU ${GPU || LOCAL ? "on" : "off"}, voice ${VOICE ? "on" : "off"})`));

if (LOCAL) {
  const tokenFile = process.env.GRACE_GPU_TOKEN_FILE || "/workspace/slava/brattys-condo-state/proxy-token";
  const expected = Buffer.from("Bearer " + readFileSync(tokenFile, "utf8").trim());
  createServer((req, res) => {
    if (req.method === "GET" && req.url === "/health") return res.end("ok");
    const actual = Buffer.from(String(req.headers.authorization || ""));
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return json(res, 401, { error: "Unauthorized" });
    if (req.method !== "POST" || !["/api/grace", "/api/read", "/api/desk", "/api/speech"].includes(req.url)) return json(res, 404, { error: "Not found" });
    return handle(req, res, true);
  }).listen(Number(process.env.GRACE_GPU_PROXY_PORT || 8792), "127.0.0.1");
}
