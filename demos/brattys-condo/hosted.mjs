// Hosted version for sharing a link (e.g. on Railway).
// The check itself runs in the visitor's browser. Two optional extras switch on
// only when their key is set in the service's environment (never in the code):
//   ANTHROPIC_API_KEY  -> Grace answers any question with a live model; the server
//                         checks every quote word for word before it is shown.
//   ELEVENLABS_API_KEY -> Grace can read her answers aloud.
// Without them the page is fully static and blocked from making any request.
// Fictional documents only; nothing is stored.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { render } from "./scripts/render.mjs";
import { loadPackage } from "./engine/load.mjs";
import { runCheck } from "./engine/engine.mjs";
import { askLive, cleanDocs, LIVE_MODEL } from "./engine/live.mjs";

const PORT = Number(process.env.PORT || 8080);
const LIVE = Boolean(process.env.ANTHROPIC_API_KEY);
const VOICE = Boolean(process.env.ELEVENLABS_API_KEY);
const VOICE_ID = process.env.ELEVENLABS_VOICE_ID || "JBFqnCBsd6RMkjVDRZzb";
const VOICE_MODEL = process.env.ELEVENLABS_MODEL || "eleven_flash_v2_5";
const ORIGINALS = loadPackage(new URL("./docs/maple-ridge", import.meta.url).pathname);
const client = LIVE ? new Anthropic({ timeout: 45_000, maxRetries: 1 }) : null;

const page = render("hosted", { live: LIVE, voice: VOICE });
const OG_PNG = readFileSync(new URL("./web/assets/og.png", import.meta.url));
const PDFJS = new URL("./node_modules/pdfjs-dist/legacy/build/", import.meta.url);
const VENDOR = { "/vendor/pdf.min.mjs": readFileSync(new URL("pdf.min.mjs", PDFJS)), "/vendor/pdf.worker.min.mjs": readFileSync(new URL("pdf.worker.min.mjs", PDFJS)) };
// Link preview for Outlook, Teams, Slack and iMessage. The host only fills meta tags, and is checked first.
function pageFor(req) {
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
  if (!/^[a-z0-9.-]+(:\d{2,5})?$/i.test(host)) return page;
  const origin = `https://${host}`;
  const t = "Grace: condo disclosure check (5-minute demo)";
  const d = "Five condo documents, twelve places they don't agree. Catch them before a buyer's lawyer does, and get the fix list written for you. Fictional documents, nothing to install, no sign-in.";
  return page.replace("<!--OG-->", [
    `<meta property="og:type" content="website">`, `<meta property="og:site_name" content="XIO AI">`,
    `<meta property="og:title" content="${t}">`, `<meta property="og:description" content="${d}">`,
    `<meta property="og:url" content="${origin}/">`, `<meta property="og:image" content="${origin}/og.png">`,
    `<meta property="og:image:width" content="1200">`, `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="Grace, an AI assistant, beside the words: Five condo documents. Twelve places they don't agree.">`,
    `<meta name="twitter:card" content="summary_large_image">`,
  ].join("\n"));
}
const connect = LIVE || VOICE ? "'self'" : "'none'";
const CSP = `default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline' 'self'; worker-src 'self'; connect-src ${connect}; img-src data:; media-src blob: data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`;

// Simple per-visitor and per-day limits so a shared link can't run up a bill.
const hits = new Map(); let day = new Date().toISOString().slice(0, 10); let dayCount = { grace: 0, voice: 0 };
const DAILY = { grace: Number(process.env.GRACE_DAILY_LIMIT || 600), voice: Number(process.env.VOICE_DAILY_LIMIT || 400) };
const HOURLY = { grace: 60, voice: 60 };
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
const readBody = (req, max) => new Promise((ok, bad) => { let b = ""; req.on("data", (c) => { b += c; if (b.length > max) { bad(new Error("too large")); req.destroy(); } }); req.on("end", () => ok(b)); req.on("error", bad); });
const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };

createServer(async (req, res) => {
  const path = (req.url || "/").split("?")[0];
  try {
    // The PDF reader (pdf.js, Apache-2.0). Only code is served; a PDF the visitor opens is read in their browser.
    if (path === "/vendor/pdf.min.mjs" || path === "/vendor/pdf.worker.min.mjs") {
      res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" });
      return res.end(VENDOR[path]);
    }
    if (path === "/health") { res.writeHead(200, { "content-type": "text/plain" }); return res.end("ok"); }

    if (path === "/api/grace" && req.method === "POST") {
      if (!LIVE) return json(res, 404, { error: "Live answers are off." });
      if (!allow(req, "grace")) return json(res, 429, { error: "Grace has answered a lot of questions from this link today. Try again later." });
      const body = JSON.parse(await readBody(req, 200_000));
      const question = String(body.question || "").trim().slice(0, 800);
      if (!question) return json(res, 400, { error: "Empty question." });
      const docs = cleanDocs(body.docs, ORIGINALS);
      const result = runCheck(docs);
      const decisions = body.decisions && typeof body.decisions === "object" ? body.decisions : {};
      const out = await askLive(client, { question, docs, findings: result.findings, decisions, history: Array.isArray(body.history) ? body.history : [] });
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
    console.error(path, e && e.message);
    if (!res.headersSent) json(res, 500, { error: "Something went wrong on the server." });
  }
}).listen(PORT, "0.0.0.0", () => console.log(`Maple Ridge hosted demo on port ${PORT} (live answers ${LIVE ? "on" : "off"}, voice ${VOICE ? "on" : "off"})`));
