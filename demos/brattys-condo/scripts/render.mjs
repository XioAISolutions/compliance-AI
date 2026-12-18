import { readFileSync } from "node:fs";
import { loadPackage } from "../engine/load.mjs";

const root = new URL("..", import.meta.url).pathname;

export function render(mode) {
  const strip = (f) => readFileSync(`${root}engine/${f}`, "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "");
  const engine = strip("engine.mjs") + "\n" + strip("grace.mjs");
  const docs = loadPackage(`${root}docs/maple-ridge`);
  const csp = mode === "server"
    ? "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:; form-action 'none'; base-uri 'none'"
    : "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; img-src data:; form-action 'none'; base-uri 'none'";
  const limit = mode === "server"
    ? "On this machine, facts are read both by the local AI model and by the checker's own pattern reader, and both pass the same word-for-word check. The AI reading has to be tested on the firm's own documents before anyone relies on it."
    : "This file uses the checker's own pattern reader, which is written for this fictional package. On the firm's machine, a local AI model reads real documents in any wording, and its reading goes through the same word-for-word check.";
  const html = readFileSync(`${root}web/app.html`, "utf8");
  const hosted = mode === "hosted";
  return (hosted
    ? html
        .replace('<meta name="viewport"', '<meta name="robots" content="noindex, nofollow">\n<meta name="viewport"')
        .replace('<span class="badge" id="b-local">Runs entirely on this computer</span>', '<span class="badge" id="b-local">The check runs in your browser, not on a server</span>')
    : html)
    .replace("__CSP__", csp)
    .replace("__MODE__", mode)
    .replace("__LIMIT_READER__", limit)
    .replace("__DOCS__", () => JSON.stringify(docs).replace(/</g, "\\u003c"))
    .replace("__ENGINE__", () => engine);
}
