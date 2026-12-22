// Reading a file the lawyer drops onto the page: plain text, or a Word (.docx) document.
// Runs in the browser with no libraries and no network. A .docx is a ZIP file; we find
// word/document.xml, inflate it with the browser's own DecompressionStream, and keep the
// paragraph text. Tables become one line per row, with cells separated by " | ".

export const IMPORT_LIMIT = 2_000_000; // bytes

function u16(b, o) { return b[o] | (b[o + 1] << 8); }
function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }

function zipEntry(bytes, wanted) {
  // End of central directory: signature 0x06054b50 within the last 64 KB.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (u32(bytes, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("not a Word file");
  const count = u16(bytes, eocd + 10);
  let p = u32(bytes, eocd + 16);
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (u32(bytes, p) !== 0x02014b50) break;
    const method = u16(bytes, p + 10), size = u32(bytes, p + 20);
    const nameLen = u16(bytes, p + 28), extraLen = u16(bytes, p + 30), commentLen = u16(bytes, p + 32);
    const local = u32(bytes, p + 42);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    if (name === wanted) {
      const start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
      return { method, data: bytes.subarray(start, start + size) };
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error("no document text inside this Word file");
}

async function inflateRaw(data) {
  if (typeof DecompressionStream === "undefined") throw new Error("this browser can't open Word files; paste the text instead");
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescapeXml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) =>
  e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTITIES[e] ?? m));

export function textFromDocumentXml(xml) {
  const body = xml.replace(/<w:tab\/>/g, "\t").replace(/<w:br[^>]*\/>/g, "\n");
  const lines = [];
  const paraText = (p) => [...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("");
  // Tables: one line per row.
  const parts = body.split(/(<w:tbl>[\s\S]*?<\/w:tbl>)/);
  for (const part of parts) {
    if (part.startsWith("<w:tbl>")) {
      for (const row of part.match(/<w:tr[\s>][\s\S]*?<\/w:tr>/g) || []) {
        const cells = (row.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || []).map((c) => (c.match(/<w:p[\s>][\s\S]*?<\/w:p>/g) || []).map(paraText).join(" ").trim());
        lines.push(cells.join(" | "));
      }
    } else {
      for (const p of part.match(/<w:p[\s>][\s\S]*?<\/w:p>|<w:p\/>/g) || []) lines.push(paraText(p));
    }
  }
  return unescapeXml(lines.join("\n")).replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export async function readDocx(bytes) {
  const e = zipEntry(bytes, "word/document.xml");
  const raw = e.method === 0 ? e.data : e.method === 8 ? await inflateRaw(e.data) : null;
  if (!raw) throw new Error("this Word file uses a compression I can't read");
  return textFromDocumentXml(new TextDecoder().decode(raw));
}

// file: { name, size, arrayBuffer() } (a browser File). Returns { text, kind }.
export const PDF_LIMIT = 30_000_000; // bytes
// Text from a PDF, page by page, using pdf.js (passed in, so this file has no dependency).
// Lines are rebuilt from the positions pdf.js reports; a scanned PDF has no text and says so.
export async function pdfTextFrom(pdfjs, bytes) {
  const task = pdfjs.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, stopAtErrors: false });
  const doc = await task.promise;
  const lines = [], pages = [];
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      pages.push(lines.length);
      // Rebuild the page's lines from where pdf.js says each piece of text sits.
      const raw = []; let cur = null, lastY = null;
      const flush = () => { if (cur) { const t = cur.text.replace(/[ \t\u00a0]+/g, " ").trim(); if (t) raw.push({ ...cur, text: t }); } cur = null; };
      for (const it of content.items) {
        if (typeof it.str !== "string") continue;
        const x = it.transform ? it.transform[4] : 0, y = it.transform ? Math.round(it.transform[5]) : lastY, w = Number(it.width) || 0, h = it.transform ? Math.abs(it.transform[3]) : 0;
        if (cur && lastY !== null && y !== null && Math.abs(y - lastY) > 2) flush();
        if (!cur) cur = { text: "", x0: x, x1: x, h: 0 };
        if (cur.text && it.str && !/\s$/.test(cur.text) && !/^\s/.test(it.str) && !/^[,.;:)]/.test(it.str)) cur.text += " ";
        cur.text += it.str; cur.x0 = Math.min(cur.x0, x); cur.x1 = Math.max(cur.x1, x + w); if (it.str.trim()) cur.h = Math.max(cur.h, h);
        if (it.hasEOL) flush();
        if (y !== null) lastY = y;
      }
      flush();
      // Re-join a sentence that the layout wrapped: the line before it runs close to the right margin.
      const full = Math.max(1, ...raw.map((l) => l.x1 - l.x0));
      const numbered = (t) => /^(\d+(\.\d+)+|\d+\.|\(?[a-z]\)|[ivx]+\.|Schedule [A-Z0-9]|Article|Section|Part) /i.test(t);
      let prev = null;
      for (const l of raw) {
        if (prev && prev.x1 - prev.x0 >= full * 0.8 && Math.abs(prev.h - l.h) < 0.6 && !/[.:;?!”"]$/.test(prev.text) && !numbered(l.text)) { lines[lines.length - 1] += ` ${l.text}`; prev = l; continue; }
        lines.push(l.text); prev = l;
      }
      page.cleanup();
    }
  } finally { await task.destroy(); }
  return { text: lines.join("\n"), pages, pageCount: pages.length };
}
export async function readUpload(file, opts = {}) {
  const name = String(file.name || "").toLowerCase();
  const isPdf = name.endsWith(".pdf");
  if (file.size > (isPdf ? PDF_LIMIT : IMPORT_LIMIT)) throw new Error(isPdf ? "that PDF is over 30 MB; save the part you want checked as its own PDF" : "that file is over 2 MB; paste the part you want checked instead");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (name.endsWith(".docx")) return { text: await readDocx(bytes), kind: "Word document" };
  if (isPdf) {
    if (!opts.pdf) throw new Error("PDFs can be read on the shared link, not in this saved copy; save it as .docx or paste the text");
    if (!String.fromCharCode(...bytes.slice(0, 1024)).includes("%PDF-")) throw new Error("that file doesn't look like a PDF");
    let out;
    try { out = await opts.pdf(bytes); } catch (e) { throw new Error(/password/i.test(String(e && (e.name + e.message))) ? "that PDF is password-protected; open it, save a copy without the password, and try again" : "I couldn't read that PDF"); }
    if (out.text.replace(/\s+/g, "").length < 40) throw new Error(`that PDF has ${out.pageCount} ${out.pageCount === 1 ? "page" : "pages"} but almost no text, so it is probably a scan. Scans need the private version's text recognition; on this link, try a PDF saved from Word`);
    return { text: out.text, kind: "PDF", pages: out.pages, pageCount: out.pageCount };
  }
  if (name.endsWith(".doc")) throw new Error("I can't read old .doc files on this link yet; save it as .docx or paste the text");
  const text = new TextDecoder().decode(bytes);
  if (/\u0000/.test(text.slice(0, 2000))) throw new Error("that doesn't look like a text file; try a .docx or paste the text");
  return { text: text.replace(/\r\n?/g, "\n").trim(), kind: "text file" };
}
