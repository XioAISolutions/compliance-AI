// Hosted version for sharing a link (e.g. on Railway). Serves one static page.
// The check runs in the visitor's browser; the page is locked by its own
// Content-Security-Policy so it cannot send anything anywhere. No AI model and
// no document upload on this server. Fictional documents only.
import { createServer } from "node:http";
import { render } from "./scripts/render.mjs";

const page = render("hosted");
const PORT = Number(process.env.PORT || 8080);
const CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; img-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";

createServer((req, res) => {
  const path = (req.url || "/").split("?")[0];
  if (path === "/health") { res.writeHead(200, { "content-type": "text/plain" }); return res.end("ok"); }
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); return res.end(); }
  if (path !== "/" && path !== "/index.html") { res.writeHead(302, { location: "/" }); return res.end(); }
  res.writeHead(200, {
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": CSP,
    "x-robots-tag": "noindex, nofollow",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cache-control": "no-store",
  });
  res.end(req.method === "HEAD" ? undefined : page);
}).listen(PORT, "0.0.0.0", () => console.log(`Maple Ridge hosted demo on port ${PORT}`));
