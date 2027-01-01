// Drafted corrections. For each problem, Grace drafts the corrected sentence for every answer the
// documents give, keeping each document's own wording and changing only the figure. She does not pick
// the answer: the lawyer does. The drafts can be downloaded as a Word file with tracked changes, so the
// drafting team accepts or rejects each change in Word.
import { FACT_TYPES, valuePositions, displayValue, numberWords, shortName } from "./engine.mjs";
import { zip } from "./exports.mjs";

const kindOf = (key) => { const t = FACT_TYPES.find((x) => x.key === String(key).split(":")[0]); return t ? t.kind : null; };
const draftEsc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const draftCap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const COUNT_NOUN = { residential_units: ["residential unit", "residential units"], parking_units: ["parking unit", "parking units"], storage_units: ["storage unit", "storage units"], visitor_parking: ["visitor space", "visitor spaces"], storeys: ["storey", "storeys"], pet_limit: ["pet per unit", "pets per unit"] };
function optionDisplay(key, kind, v) {
  const nn = COUNT_NOUN[String(key).split(":")[0]];
  return kind === "count" && nn ? `${v} ${Number(v) === 1 ? nn[0] : nn[1]}` : displayValue(kind, v);
}
const UNIT_WORDS = /^(\)?\s*)(pets?|days?|months?|units?|years?|spaces?)\b/i;

// The figure written the way the original wrote it.
function writeLike(kind, orig, value) {
  if (kind === "date") return displayValue("date", value);
  const n = Number(value);
  if (/^[a-z][a-z -]*$/i.test(orig)) { const w = numberWords(n)[0]; if (!w) return null; return /^[A-Z]/.test(orig) ? draftCap(w) : w; }
  const cents = /\.\d{2}$/.test(orig) || !Number.isInteger(n);
  const comma = /,/.test(orig) || (!/^\d{4,}$/.test(orig) && n >= 1000);
  let s = cents ? n.toFixed(2) : String(Math.round(n));
  if (comma) { const [i, f] = s.split("."); s = i.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (f ? "." + f : ""); }
  return s;
}

// The quote with the figure changed from `from` to `to`, everywhere it is written. null if it can't be done safely.
export function rewriteQuote(key, quote, from, to) {
  const kind = kindOf(key); if (!kind) return null;
  const q = String(quote);
  if (/\s{2,}/.test(q)) return null; // positions are counted on single-spaced text
  const pos = valuePositions(kind, from, q).sort((a, b) => a[0] - b[0]).filter((p, i, all) => !i || p[0] >= all[i - 1][1]);
  if (!pos.length) return null;
  let out = q;
  for (const [s, e] of [...pos].reverse()) {
    const w = writeLike(kind, q.slice(s, e), to); if (w === null) return null;
    out = out.slice(0, s) + w + out.slice(e);
  }
  // "two (2) pets" -> "one (1) pet", and back.
  if (kind !== "date" && kind !== "money" && kind !== "percent") {
    const last = valuePositions(kind, to, out).sort((a, b) => b[1] - a[1])[0];
    if (last) {
      const rest = out.slice(last[1]), m = rest.match(UNIT_WORDS);
      if (m) {
        const word = m[2], one = Number(to) === 1;
        const fixed = one ? word.replace(/s$/i, "") : /s$/i.test(word) ? word : word + "s";
        out = out.slice(0, last[1]) + m[1] + fixed + rest.slice(m[0].length);
      }
    }
  }
  return out === q ? null : out;
}

// Other figures on the same line that may depend on the changed one (a budget row, an instalment list).
function otherFigures(quote, before) {
  const strip = String(quote).replace(before, " ").replace(/\bunit\s+\d+/gi, " ");
  return /\$\s?\d|\d+\s?%|\b\d{2,}\b/.test(strip);
}

// One option per answer the documents give: { value, display, statute, changes: [{ docId, docTitle, line, before, after, check }], manual }
export function draftOptions(finding) {
  const kind = kindOf(finding.key); if (!kind || !finding.sources || finding.sources.length < 2) return [];
  const values = [];
  for (const s of finding.sources) if (s.value !== undefined && !values.some((v) => String(v) === String(s.value))) values.push(s.value);
  if (values.length < 2) return [];
  const type = FACT_TYPES.find((x) => x.key === String(finding.key).split(":")[0]) || {};
  const lawValue = finding.authority && type.rule && type.rule.equals !== undefined ? type.rule.equals : null;
  const opts = values.map((v) => {
    const changes = [], manual = [];
    for (const s of finding.sources) {
      if (String(s.value) === String(v)) continue;
      const after = rewriteQuote(finding.key, s.quote, s.value, v);
      if (after) changes.push({ docId: s.docId, docTitle: s.docTitle, line: s.line, before: s.quote, after, check: (kind === "money" || kind === "percent") && otherFigures(s.quote, String(s.display || "")) });
      else manual.push({ docId: s.docId, docTitle: s.docTitle, line: s.line, before: s.quote });
    }
    const keep = finding.sources.filter((s) => String(s.value) === String(v)).map((s) => s.docTitle);
    const statute = lawValue !== null && Number(v) === Number(lawValue);
    const lawNote = lawValue !== null && !statute ? `${displayValue(kind, v)} is not the ${displayValue(kind, lawValue)} that ${type.rule.authority} gives. Counsel to confirm against the current statute.` : "";
    return { value: v, display: optionDisplay(finding.key, kind, v), statute, lawNote, keep: [...new Set(keep)], changes, manual };
  });
  // The figure the statute gives comes first. Otherwise keep the order the documents give.
  return opts.sort((a, b) => Number(b.statute) - Number(a.statute));
}

// Short label for the button: "Use 10 days" + "Changes the agreement of purchase and sale".
export function optionLabel(opt) {
  const docs = [...new Set([...opt.changes, ...opt.manual].map((c) => shortName(c.docTitle)))];
  return { title: `Fix it: use ${opt.display}`, sub: docs.length ? `Changes the ${docs.join(" and the ")}` : "No change needed" };
}

// The picked option for a finding, from decisions["pick:<key>"], or null.
export function pickedOption(finding, decisions = {}) {
  const v = decisions["pick:" + finding.key]; if (v === undefined) return null;
  return draftOptions(finding).find((o) => String(o.value) === String(v)) || null;
}

// Lines for the fix list: the proposed wording for a picked figure.
export function proposedLines(finding, decisions = {}) {
  const o = pickedOption(finding, decisions); if (!o) return [];
  const out = [`   Lawyer's choice: ${o.display}. Proposed wording (tracked changes are in the corrections file):`];
  for (const c of o.changes) out.push(`   - ${draftCap(shortName(c.docTitle))}, line ${c.line}: "${c.after}"${c.check ? " Check the other figures on this line, which may depend on it." : ""}`);
  for (const c of o.manual) out.push(`   - ${draftCap(shortName(c.docTitle))}, line ${c.line}: change to ${o.display} by hand. I could not draft this sentence safely.`);
  return out;
}

// Word-level tracked changes between two sentences, as WordprocessingML runs.
function trackedRuns(before, after, id, author, date) {
  const a = before.split(/(\s+)/), b = after.split(/(\s+)/);
  let p = 0; while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0; while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const head = a.slice(0, p).join(""), del = a.slice(p, a.length - s).join(""), ins = b.slice(p, b.length - s).join(""), tail = a.slice(a.length - s).join("");
  const r = (t) => t ? `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr><w:t xml:space="preserve">${draftEsc(t)}</w:t></w:r>` : "";
  const dr = (t) => `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr><w:delText xml:space="preserve">${draftEsc(t)}</w:delText></w:r>`;
  const at = `w:author="${draftEsc(author)}" w:date="${date}"`;
  return r(head) + (del ? `<w:del w:id="${id.n++}" ${at}>${dr(del)}</w:del>` : "") + (ins ? `<w:ins w:id="${id.n++}" ${at}>${r(ins)}</w:ins>` : "") + r(tail);
}

// The corrected documents as one Word file with tracked changes, one section per document.
// Each changed line appears in full, with the change tracked; unchanged lines are left out, with a note.
export function correctionsDocx(result, decisions = {}, docs = [], now = new Date().toISOString()) {
  const author = "Grace (XIO AI), drafted for the responsible lawyer";
  const date = now.replace(/\.\d+Z$/, "Z"), id = { n: 1 };
  const byDoc = new Map();
  for (const f of result.findings) {
    if (decisions[f.key] !== "raise") continue;
    const o = pickedOption(f, decisions); if (!o) continue;
    for (const c of o.changes) { if (!byDoc.has(c.docId)) byDoc.set(c.docId, []); byDoc.get(c.docId).push({ ...c, label: f.label, choice: o.display }); }
  }
  const run = (t, o = {}) => `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>${o.b ? "<w:b/>" : ""}${o.i ? "<w:i/>" : ""}${o.color ? `<w:color w:val="${o.color}"/>` : ""}<w:sz w:val="${o.sz || 22}"/></w:rPr><w:t xml:space="preserve">${draftEsc(t)}</w:t></w:r>`;
  const para = (runs, after = 120) => `<w:p><w:pPr><w:spacing w:after="${after}"/></w:pPr>${runs}</w:p>`;
  let body = para(run("DRAFT FOR REVIEW BY THE RESPONSIBLE LAWYER. NOT SENT.", { b: true, color: "A4262C", sz: 20 }));
  body += para(run("Maple Ridge Towers: drafted corrections, with tracked changes", { b: true, sz: 32 }), 200);
  body += para(run("Each change below uses the figure the lawyer chose and keeps the document's own wording. Accept or reject each change in Word (Review, then Accept or Reject). Nothing here decides which figure is legally correct; that is the lawyer's call."));
  if (!byDoc.size) body += para(run("No corrections are drafted yet. Choose a figure on a problem to draft its correction.", { i: true }));
  const order = docs.length ? docs.map((d) => d.id).filter((x) => byDoc.has(x)) : [...byDoc.keys()];
  for (const docId of order) {
    const list = byDoc.get(docId).sort((x, y) => x.line - y.line);
    body += para(run(draftCap(shortName(list[0].docTitle)), { b: true, sz: 26 }), 120);
    for (const c of list) {
      body += para(run(`Line ${c.line}. ${c.label}: ${c.choice}.`, { b: true, sz: 20, color: "555555" }), 40);
      body += para(trackedRuns(c.before, c.after, id, author, date), 80);
      if (c.check) body += para(run("Check the other figures on this line, which may depend on this one.", { i: true, sz: 20, color: "A4262C" }), 160);
    }
  }
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const settings = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:trackRevisions/></w:settings>`;
  return zip([
    { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>` },
    { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
    { name: "word/_rels/document.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/></Relationships>` },
    { name: "docProps/core.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Drafted corrections</dc:title><dc:creator>Grace (XIO AI) for review by the responsible lawyer</dc:creator></cp:coreProperties>` },
    { name: "word/settings.xml", data: settings },
    { name: "word/document.xml", data: doc },
  ]);
}
// Count of drafted changes for the picked figures (for the download button).
export function correctionsCount(result, decisions = {}) {
  return result.findings.filter((f) => decisions[f.key] === "raise").reduce((n, f) => { const o = pickedOption(f, decisions); return n + (o ? o.changes.length : 0); }, 0);
}
