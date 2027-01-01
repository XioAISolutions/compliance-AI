import { existsSync, readFileSync } from "node:fs";
import { loadPackage, loadPrecedents } from "../engine/load.mjs";

const root = new URL("..", import.meta.url).pathname;

const hosted0 = (m) => m === "hosted";

export function render(mode, opts = {}) {
  const strip = (f) => readFileSync(`${root}engine/${f}`, "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "");
  const engine = strip("engine.mjs") + "\n" + strip("signoff.mjs") + "\n" + strip("dates.mjs") + "\n" + strip("record.mjs") + "\n" + strip("grace.mjs") + "\n" + strip("exports.mjs") + "\n" + strip("drafts.mjs") + "\n" + strip("importer.mjs") + "\n" + strip("firmdesk.mjs");
  const docs = loadPackage(`${root}docs/maple-ridge`);
  const net = mode === "server" || (hosted0(mode) && (opts.live || opts.voice));
  const csp = net
    ? "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:; media-src blob: data:; form-action 'none'; base-uri 'none'"
    : "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; img-src data:; media-src blob: data:; form-action 'none'; base-uri 'none'";
  const limit = opts.modelRead
    ? "The demo uses its built-in pattern reader. You can explicitly ask the RTX 4090 model to read a separate document or answer open questions. Its facts and quotes pass the same checks. Test AI reading with the firm’s own permitted documents before relying on it."
    : mode === "server"
    ? "On this machine, facts are read both by the local AI model and by the checker's own pattern reader, and both pass the same word-for-word check. The AI reading has to be tested on the firm's own documents before anyone relies on it."
    : "This file uses the checker's own pattern reader, which is written for this fictional package. On the firm's machine, a local AI model reads real documents in any wording, and its reading goes through the same word-for-word check.";
  const html = readFileSync(`${root}web/app.html`, "utf8");
  // On the hosted link, the PDF reader (pdf.js) loads from this same site when a PDF is opened.
  const cspPdf = mode === "hosted" || mode === "server" ? csp.replace("script-src 'unsafe-inline'", "script-src 'unsafe-inline' 'self'; worker-src 'self'") : csp;
  // On the hosted link, Grace's recorded lines play from this same site.
  const cspFinal = mode === "hosted" ? cspPdf.replace("media-src blob: data:", "media-src 'self' blob: data:") : cspPdf;
  // Plain logo (a check mark), used only as the page icon. The portrait was dropped after the Dec 28 review.
  const face = "data:image/svg+xml;base64," + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="5" fill="#0a7470"/><path d="M6 12.5l4 4L18 8" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>').toString("base64");
  const hosted = mode === "hosted";
  return (hosted ? html.replace('<meta name="viewport"', '<meta name="robots" content="noindex, nofollow">\n<meta name="viewport"') : html)
    .replace("__CSP__", cspFinal)
    .replace("__MODE__", mode)
    .replaceAll("__FACE__", face)
    .replace("__LIVE__", (hosted || mode === "server") && opts.live ? "true" : "false")
    .replace("__VOICE__", hosted && opts.voice ? "true" : "false")
    .replace("__CHAT__", hosted && opts.chat ? "true" : "false")
    .replace("__CLIPS__", hosted ? "true" : "false")
    .replace("__STEP_CLIPS__", hosted && existsSync(`${root}web/assets/voice/step1.mp3`) ? JSON.stringify({ 1: "/voice/step1.mp3", 2: "/voice/step2.mp3", 3: "/voice/step3.mp3" }) : "null")
    .replace("__LOCAL_MODEL__", opts.localModel ? "true" : "false")
    .replace("__MODEL_READ__", opts.modelRead ? "true" : "false")
    .replace("__FIXTURE_ONLY__", opts.fixturesOnly ? "true" : "false")
    .replace("__SPEECH__", opts.speech ? "true" : "false")
    .replace("__LIMIT_READER__", limit)
    .replace("__DOCS__", () => JSON.stringify(docs).replace(/</g, "\\u003c"))
    .replace("__CLEAN__", () => JSON.stringify(loadPackage(`${root}docs/maple-ridge-clean`)).replace(/</g, "\\u003c"))
    .replace("__PRECEDENTS__", () => JSON.stringify(loadPrecedents(`${root}docs/precedents`)).replace(/</g, "\\u003c"))
    .replace("__REVISED__", () => JSON.stringify(readFileSync(`${root}docs/revisions/01-disclosure-statement-revised.md`, "utf8")).replace(/</g, "\\u003c"))
    .replace("__ENGINE__", () => engine);
}
