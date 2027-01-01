// Disclosure package consistency engine.
//
// Runs unchanged in Node 22 and in a browser (no imports, no network).
// The design rule that matters for a cautious reviewer:
//
//   Nothing reaches the report unless its quote is found word for word in
//   the cited document AND the value re-read from that quote matches.
//
// Facts can come from the reference reader (pattern based, below) or from a
// local language model (see llm-extract.mjs). Both go through verifyFact(),
// so a model cannot add a finding the documents do not support.

// ---------------------------------------------------------------------------
// Value parsing
// ---------------------------------------------------------------------------

const WORD_NUMBERS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30,
};
const MONTHS = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7,
  august: 8, september: 9, october: 10, november: 11, december: 12,
};

export function parseValue(kind, raw) {
  const s = String(raw).trim();
  if (kind === "date") {
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
    const dayOf = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+day\s+of\s+([A-Za-z]+),?\s*(\d{4})$/i);
    const m = dayOf ? [null, dayOf[2], dayOf[1], dayOf[3]] : s.match(/^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/);
    if (!m || !MONTHS[m[1].toLowerCase()]) return null;
    const mm = String(MONTHS[m[1].toLowerCase()]).padStart(2, "0");
    return `${m[3]}-${mm}-${String(m[2]).padStart(2, "0")}`;
  }
  // "ten (10)" -> 10 ; the digits in brackets win when both are present.
  const paren = s.match(/\((\d+)\)/);
  if (paren) return Number(paren[1]);
  const word = s.toLowerCase().match(/^[a-z]+$/);
  if (word && WORD_NUMBERS[s.toLowerCase()] !== undefined) return WORD_NUMBERS[s.toLowerCase()];
  const num = s.replace(/[$,%\s]/g, "");
  if (num === "" || Number.isNaN(Number(num))) return null;
  return Number(num);
}

export function displayValue(kind, v) {
  if (v === null || v === undefined) return "?";
  if (kind === "money") return "$" + v.toLocaleString("en-CA", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
  if (kind === "percent") return `${v}%`;
  if (kind === "days") return `${v} days`;
  if (kind === "months") return `${v} months`;
  if (kind === "date") {
    const [y, m, d] = v.split("-").map(Number);
    const name = Object.keys(MONTHS).find((k) => MONTHS[k] === m);
    return `${name[0].toUpperCase()}${name.slice(1)} ${d}, ${y}`;
  }
  return String(v);
}

// ---------------------------------------------------------------------------
// What the checker looks for
// ---------------------------------------------------------------------------

const NUM = "(?<v>\\d[\\d,]*)";
const MONEY = "(?<v>\\$[\\d,]+(?:\\.\\d{2})?)";
const PCT = "(?<v>\\d+(?:\\.\\d+)?)%";
const WORDNUM = "(?<v>[a-z]+ \\(\\d+\\)|\\d+)";
const DATE = "(?<v>[A-Z][a-z]+ \\d{1,2}, \\d{4}|\\d{1,2}(?:st|nd|rd|th)? day of [A-Z][a-z]+,? \\d{4}|\\d{4}-\\d{2}-\\d{2})";
// Counts may be written "212", "two hundred and twelve (212)" or "212 Residential Units".
const CNT = "(?<v>\\d[\\d,]*)\\)?";

// Review order: purchaser rights and money first, then the building, then house rules.
export const PRIORITY = [
  "rescission_days", "deposit_pct", "occupancy_first", "occupancy_outside", "unit_fee",
  "budget_total", "budget_arithmetic", "reserve_contribution", "shared_facilities_pct",
  "residential_units", "parking_units", "storage_units", "pet_limit", "min_lease_months",
  "unit_proportion", "visitor_parking", "storeys",
];

export const FACT_TYPES = [
  { key: "residential_units", label: "Number of residential units", kind: "count", severity: "high",
    patterns: [`${CNT} residential (?:dwelling )?units`, String.raw`^\s*(?:the )?number of residential (?:dwelling )?units(?:\s+is\s+|\s*:\s*)${NUM}\s*\.?\s*$`],
    why: "The unit count drives the proportions in the declaration and every purchaser's share of common expenses." },
  { key: "parking_units", label: "Number of parking units", kind: "count", severity: "high",
    patterns: [`${CNT} parking units`],
    why: "Parking units are sold as separate units, so a wrong count can mean selling a unit that will not exist." },
  { key: "storage_units", label: "Number of storage units", kind: "count", severity: "medium",
    patterns: [`${CNT} storage units`],
    why: "Storage units are sold as separate units, so the counts have to agree before sales close." },
  { key: "visitor_parking", label: "Visitor parking spaces", kind: "count", severity: "low",
    patterns: [`${CNT} visitor parking spaces`],
    why: "Visitor parking is a common element purchasers rely on." },
  { key: "storeys", label: "Number of storeys", kind: "count", severity: "low",
    patterns: [`${CNT}[- ]storeys?\\b`],
    why: "Building height is a basic description purchasers rely on." },
  { key: "budget_total", label: "Total annual common expenses", kind: "money", severity: "high",
    patterns: [`total (?:annual |budgeted )?common expenses(?: of| are| is|:) ${MONEY}`],
    why: "The disclosure statement has to match the budget statement it summarises; purchasers rely on this figure." },
  { key: "reserve_contribution", label: "Reserve fund contribution", kind: "money", severity: "high",
    patterns: [`contribution to the reserve fund of ${MONEY}`, `reserve fund contribution(?: of| is|:) ${MONEY}`],
    why: "An understated reserve contribution is a common source of later special assessments and purchaser complaints." },
  { key: "shared_facilities_pct", label: "Share of shared facilities costs", kind: "percent", severity: "high",
    patterns: [`pay ${PCT} of the shared facilities costs`, `Shared facilities \\(${PCT} share\\)`],
    why: "The cost-sharing percentage has to be the same in the declaration, the disclosure statement and the budget." },
  { key: "occupancy_first", label: "First Tentative Occupancy Date", kind: "date", severity: "high",
    patterns: [`First Tentative Occupancy Date(?: is| shall be| will be|:)(?: the)? ${DATE}`],
    why: "Critical dates in the Tarion addendum control delay compensation; the disclosure statement must not contradict them." },
  { key: "occupancy_outside", label: "Outside Occupancy Date", kind: "date", severity: "high",
    patterns: [`Outside Occupancy Date(?: is| shall be| will be|:)(?: the)? ${DATE}`],
    why: "The outside date is a purchaser's termination trigger." },
  { key: "deposit_pct", label: "Total deposits", kind: "percent", severity: "high",
    patterns: [`deposits? (?:totalling|totaling|aggregating|equal to) ${PCT} of the Purchase Price`],
    why: "The deposit structure described to purchasers has to match the agreement they sign." },
  { key: "rescission_days", label: "Rescission period", kind: "days", severity: "high",
    patterns: [`rescind[^.]*?within ${WORDNUM} days`, `cooling[- ]off period of ${WORDNUM} days`],
    why: "The rescission period is set by statute; a shorter period in the agreement invites a challenge to the sale.",
    rule: { equals: 10, authority: "Condominium Act, 1998, s. 73", note: "Section 73 gives a purchaser 10 days after receiving the disclosure statement to rescind. Counsel to confirm against the current statute." } },
  { key: "pet_limit", label: "Pet limit per unit", kind: "count", severity: "medium",
    patterns: [`${WORDNUM} pets? per unit`],
    why: "Use restrictions in the disclosure statement must match the declaration that will bind owners." },
  { key: "min_lease_months", label: "Minimum lease term", kind: "months", severity: "medium",
    patterns: [`(?:term of )?less than ${WORDNUM} months`],
    why: "Leasing restrictions matter to investor purchasers and must match the declaration." },
  { key: "unit_fee", label: "Monthly common expenses", kind: "money", severity: "high", perUnit: true,
    patterns: [`common expenses for Unit (?<unit>\\d+) are estimated at ${MONEY} per month`],
    why: "The fee quoted to a purchaser must match the budget statement." },
  { key: "unit_proportion", label: "Common expense proportion", kind: "percent", severity: "medium", perUnit: true, single: true,
    patterns: [`Unit (?<unit>\\d+) \\([^)]*\\): ${PCT}`],
    why: "Schedule proportions are used to recompute each unit's fee." },
];

const TYPE_BY_KEY = Object.fromEntries(FACT_TYPES.map((t) => [t.key, t]));

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

export function docTitle(doc) {
  const h = doc.text.split("\n").find((l) => l.startsWith("# "));
  return h ? h.slice(2).trim() : doc.id;
}

const SHORT_NAMES = [
  [/tarion addendum/i, "Tarion addendum"],
  [/budget statement/i, "budget statement"],
  [/disclosure statement/i, "disclosure statement"],
  [/agreement of purchase and sale/i, "agreement of purchase and sale"],
  [/declaration/i, "declaration"],
];

export function shortName(title) {
  const hit = SHORT_NAMES.find(([re]) => re.test(title));
  return hit ? hit[1] : title.replace(/\(extract\)/i, "").trim().toLowerCase();
}

function lineOf(text, index) {
  return text.slice(0, index).split("\n").length;
}

function factId(type, unit) {
  return unit ? `${type.key}:${unit}` : type.key;
}

// ---------------------------------------------------------------------------
// Reference reader (no model). Pattern based, deterministic, fully offline.
// ---------------------------------------------------------------------------

export function extractReference(docs) {
  const facts = [];
  for (const doc of docs) {
    const lines = doc.text.split("\n");
    lines.forEach((line, i) => {
      for (const type of FACT_TYPES) {
        for (const p of type.patterns) {
          const m = line.match(new RegExp(p, "i"));
          if (!m) continue;
          facts.push({
            docId: doc.id,
            key: factId(type, m.groups.unit),
            quote: line.trim(),
            value: parseValue(type.kind, m.groups.v),
            source: "reference",
          });
        }
      }
    });
  }
  return facts;
}

// ---------------------------------------------------------------------------
// Verification: the gate every fact passes before it can be used.
// ---------------------------------------------------------------------------

export function verifyFact(fact, docs) {
  const fail = (reason) => ({ ok: false, fact, reason });
  const doc = docs.find((d) => d.id === fact.docId);
  if (!doc) return fail(`cites a document that is not in the package (${fact.docId})`);
  const baseKey = String(fact.key || "").split(":")[0];
  const unit = String(fact.key || "").split(":")[1];
  const type = TYPE_BY_KEY[baseKey];
  if (!type) return fail(`uses an unknown fact type (${fact.key})`);
  if (typeof fact.quote !== "string" || fact.quote.trim().length < 8) return fail("has no usable quote");
  const at = doc.text.indexOf(fact.quote);
  if (at === -1) return fail(`quotes text that does not appear word for word in ${docTitle(doc)}`);
  // Re-read the value from the quote itself; the claimed value must match.
  for (const p of type.patterns) {
    const m = fact.quote.match(new RegExp(p, "i"));
    if (!m) continue;
    if (type.perUnit && m.groups.unit !== unit) continue;
    const reread = parseValue(type.kind, m.groups.v);
    if (reread !== fact.value) return fail(`claims ${displayValue(type.kind, fact.value)} but the quote says ${displayValue(type.kind, reread)}`);
    return { ok: true, fact: { ...fact, line: lineOf(doc.text, at), docTitle: docTitle(doc) } };
  }
  // A fact proposed by an AI reader in wording the fixed patterns don't know is still accepted
  // when the quote is word for word in the document AND the claimed figure is written in that quote.
  // It is marked, so the lawyer can see which figures the checker re-read itself and which it matched.
  if (String(fact.source || "").startsWith("model:") && valueInQuote(type.kind, fact.value, fact.quote) && quoteMentions(type, fact.quote, fact.value)) {
    return { ok: true, fact: { ...fact, line: lineOf(doc.text, at), docTitle: docTitle(doc), check: "figure-in-quote" } };
  }
  return fail(`quote does not state the ${type.label.toLowerCase()}`);
}

// Spelled-out whole numbers up to 9,999, the way agreements write them ("two hundred and twelve").
const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
export function numberWords(n) {
  if (!Number.isInteger(n) || n < 0 || n > 9999) return [];
  const under100 = (x) => x < 20 ? [ONES[x]] : x % 10 ? [`${TENS[Math.floor(x / 10)]}-${ONES[x % 10]}`, `${TENS[Math.floor(x / 10)]} ${ONES[x % 10]}`] : [TENS[x / 10]];
  const under1000 = (x) => {
    if (x < 100) return under100(x);
    const h = `${ONES[Math.floor(x / 100)]} hundred`, r = x % 100;
    return r ? under100(r).flatMap((w) => [`${h} and ${w}`, `${h} ${w}`]) : [h];
  };
  if (n < 1000) return under1000(n);
  const th = `${ONES[Math.floor(n / 1000)]} thousand`, r = n % 1000;
  return r ? under1000(r).flatMap((w) => [`${th} ${w}`, `${th} and ${w}`]) : [th];
}
const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
// Every place the figure is written in the quote, as [start, end] positions.
export function valuePositions(kind, value, quote) {
  const q = String(quote).toLowerCase().replace(/\s+/g, " "), out = [];
  const find = (needle, re) => { if (!needle && !re) return; const rx = re || new RegExp(needle.replace(/[.$()*+?[\]\\^|{}]/g, "\\$&"), "g"); let m; while ((m = rx.exec(q))) out.push([m.index, m.index + m[0].length]); };
  if (kind === "date") {
    const m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return out;
    const [y, mo, d] = [m[1], MONTH_NAMES[+m[2] - 1], String(+m[3])];
    const sfx = { 1: "st", 2: "nd", 3: "rd", 21: "st", 22: "nd", 23: "rd", 31: "st" }[+d] || "th";
    [`${mo} ${d}, ${y}`, `${mo} ${d} ${y}`, `${d} ${mo} ${y}`, `${d} ${mo}, ${y}`, `${d}${sfx} day of ${mo}, ${y}`, `${d}${sfx} day of ${mo} ${y}`, `${y}-${m[2]}-${m[3]}`, `${mo} ${d}${sfx}, ${y}`].forEach((f) => find(f));
    return out;
  }
  const n = Number(value); if (!Number.isFinite(n)) return out;
  const [i, f] = String(n).split("."); const g = i.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const f2 = f ? n.toFixed(2).split(".")[1] : ""; const nums = f ? [...new Set([`${g}.${f2}`, `${i}.${f2}`, `${g}.${f}`, `${i}.${f}`])] : [g, i];
  for (const t of nums) find(null, new RegExp(`(?<![\\d.,])${t.replace(/[.,]/g, "\\$&")}(?:\\.00)?(?![\\d]|,\\d)`, "g"));
  if (Number.isInteger(n)) for (const w of numberWords(n)) find(null, new RegExp(`\\b${w}\\b`, "g"));
  return out;
}
export function valueInQuote(kind, value, quote) {
  const q = String(quote).toLowerCase(), pos = valuePositions(kind, value, quote);
  if (!pos.length) return false;
  if (kind === "money") return /\$|dollars/.test(q);
  if (kind === "percent") return pos.some(([, e]) => /^\s*(%|per ?cent)/.test(q.replace(/\s+/g, " ").slice(e)));
  return true;
}
// The figure has to be about the right thing: a word naming the fact must sit next to it.
// Counts come before their noun ("212 homes", "28 floors"); other figures may sit either side.
const FACT_WORDS = {
  residential_units: /\b(residential|dwelling|units?|suites?|homes?)\b/g, parking_units: /\bparking\b/g, storage_units: /\b(storage|lockers?)\b/g, visitor_parking: /\bvisitor/g,
  storeys: /\b(storeys?|stories|floors?)\b/g, budget_total: /\b(common expenses|budget)/g, reserve_contribution: /\breserve/g, shared_facilities_pct: /\bshared/g,
  occupancy_first: /\bfirst tentative\b|\btentative occupancy\b|\bfirst occupancy\b/g, occupancy_outside: /\boutside\b/g, deposit_pct: /\bdeposits?\b/g, rescission_days: /\b(rescind|rescission|cooling|cancel)/g,
  pet_limit: /\bpets?\b/g, min_lease_months: /\b(lease|leasing|rent)/g, unit_fee: /\bcommon expenses|\bfees?\b|\bper month\b/g, unit_proportion: /\bproportion|\bshare\b/g,
};
function quoteMentions(type, quote, value) {
  const re = FACT_WORDS[type.key]; if (!re) return true;
  let q = String(quote).toLowerCase().replace(/\s+/g, " "); const pos = valuePositions(type.kind, value, quote);
  // A per-unit figure names its unit ("Unit 905"); that number is not a rival figure.
  if (type.perUnit) q = q.replace(/\bunit \d+/g, (m) => "unit " + "#".repeat(m.length - 5));
  const words = [...q.matchAll(re)].map((m) => [m.index, m.index + m[0].length]);
  const otherNumber = (a, b) => /\d/.test(q.slice(a, b));
  if (type.kind === "count") return pos.some(([, e]) => words.some(([s]) => s >= e && s - e <= 30 && !otherNumber(e, s)));
  return pos.some(([ps, pe]) => words.some(([s, e]) => (s >= pe ? s - pe : ps - e) <= 60 && !otherNumber(Math.min(pe, e), Math.max(ps, s))));
}

// ---------------------------------------------------------------------------
// Plain reader for the lawyer's own files: finds figures in wording the fixed patterns don't know.
// It proposes; the same figure-in-quote check decides. Used only on a document read on its own.
// ---------------------------------------------------------------------------

const WORD_VAL = Object.fromEntries([...ONES.map((w, i) => [w, i]), ...TENS.map((w, i) => [w, i * 10]).filter(([w]) => w)]);
function wordsToNumber(phrase) {
  const toks = phrase.toLowerCase().split(/[\s-]+/).filter((t) => t && t !== "and");
  if (!toks.length) return null;
  let total = 0, cur = 0;
  for (const t of toks) {
    if (t in WORD_VAL) cur += WORD_VAL[t];
    else if (t === "hundred") cur = (cur || 1) * 100;
    else if (t === "thousand") { total += (cur || 1) * 1000; cur = 0; }
    else return null;
  }
  const n = total + cur;
  return Number.isInteger(n) && n <= 9999 ? n : null;
}
const WORD_RUN = new RegExp(`\\b(?:(?:${[...Object.keys(WORD_VAL), "hundred", "thousand"].join("|")})(?:(?:[\\s-]+(?:and[\\s]+)?)(?=(?:${[...Object.keys(WORD_VAL), "hundred", "thousand"].join("|")})\\b))?)+\\b`, "gi");
function numbersIn(line) {
  const out = new Set();
  for (const m of line.matchAll(/(?<![\d$.,])\d{1,3}(?:,\d{3})+(?![\d,]|\.\d)|(?<![\d$.,])\d+(?![\d,]|\.\d)/g)) out.add(Number(m[0].replace(/,/g, "")));
  for (const m of line.matchAll(WORD_RUN)) { const n = wordsToNumber(m[0]); if (n !== null && n > 0) out.add(n); }
  return [...out];
}
function candidateValues(kind, line) {
  if (kind === "money") return [...line.matchAll(/\$\s?([\d,]+(?:\.\d{2})?)/g)].map((m) => Number(m[1].replace(/,/g, ""))).filter(Number.isFinite);
  if (kind === "date") {
    const out = [];
    for (const m of line.matchAll(/\b([A-Z][a-z]+) (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})\b/g)) { const v = parseValue("date", `${m[1]} ${m[2]}, ${m[3]}`); if (v) out.push(v); }
    for (const m of line.matchAll(/\b(\d{1,2}) ([A-Z][a-z]+),? (\d{4})\b/g)) { const v = parseValue("date", `${m[2]} ${m[1]}, ${m[3]}`); if (v) out.push(v); }
    return out;
  }
  if (kind === "percent") {
    const out = [...line.matchAll(/(\d+(?:\.\d+)?)\s?(?:%|per ?cent)/gi)].map((m) => Number(m[1]));
    return [...out, ...numbersIn(line)];
  }
  return numbersIn(line);
}
// How far the figure sits from a word naming this kind of fact (smaller is closer).
function nounDistance(type, quote, value) {
  const re = FACT_WORDS[type.key]; if (!re) return Infinity;
  const q = String(quote).toLowerCase().replace(/\s+/g, " ");
  const words = [...q.matchAll(re)].map((m) => [m.index, m.index + m[0].length]);
  let best = Infinity;
  for (const [ps, pe] of valuePositions(type.kind, value, quote)) for (const [s, e] of words) best = Math.min(best, s >= pe ? s - pe : Math.max(0, ps - e));
  return best;
}
export function extractPlain(doc) {
  const facts = [];
  doc.text.split("\n").forEach((line) => {
    if (!line.trim() || /^#/.test(line)) return;
    const unitNo = (line.match(/\bunit (\d{2,5})\b/i) || [])[1];
    const offers = [];
    for (const type of FACT_TYPES) {
      if (type.single) continue;
      if (type.perUnit && !unitNo) continue;
      if (type.key === "budget_total" && (unitNo || /\bmonth/i.test(line))) continue;
      for (const v of new Set(candidateValues(type.kind, line))) {
        if (type.kind === "date" ? !v : !Number.isFinite(v)) continue;
        if (!valueInQuote(type.kind, v, line) || !quoteMentions(type, line, v)) continue;
        // Periods need their unit next to the figure ("10 days", "twelve (12) months"); section numbers never count.
        if ((type.kind === "days" || type.kind === "months") && !valuePositions(type.kind, v, line).some(([, e]) => new RegExp(`^\\)?\\s*(?:\\(\\d+\\)\\s*)?(?:business |calendar |clear )?${type.kind === "days" ? "days?" : "months?"}\\b`).test(line.toLowerCase().replace(/\s+/g, " ").slice(e)))) continue;
        if (new RegExp(`^\\s*${v}(?:\\.\\d+)*[.)]\\s`).test(line)) continue;
        // "2 parking spaces per suite" is a rate, not the building's count.
        if (type.kind === "count" && type.key !== "pet_limit" && valuePositions(type.kind, v, line).every(([, e]) => /^[^.,;\d]{0,30}\bper (unit|suite|home|owner|dwelling)\b/.test(line.toLowerCase().slice(e)))) continue;
        offers.push({ type, v, d: nounDistance(type, line, v) });
      }
    }
    // One figure, one meaning: where two kinds claim the same figure, the nearer naming word wins.
    for (const o of offers) {
      if (offers.some((x) => x !== o && x.v === o.v && x.type.kind === o.type.kind && x.d < o.d)) continue;
      facts.push({ docId: doc.id, key: o.type.perUnit ? `${o.type.key}:${unitNo}` : o.type.key, quote: line.trim(), value: o.v, source: "model:plain-reader" });
    }
  });
  return facts;
}

// ---------------------------------------------------------------------------
// Cross-document comparison
// ---------------------------------------------------------------------------

function round2(n) { return Math.round(n * 100) / 100; }

function budgetTableCheck(docs) {
  const out = [];
  for (const doc of docs) {
    const rows = doc.text.split("\n").filter((l) => /^\|[^|]+\|\s*\$[\d,]+(\.\d{2})?\s*\|$/.test(l.trim()));
    if (rows.length < 3) continue;
    let sum = 0; let total = null; let totalRow = null;
    for (const r of rows) {
      const [, label, amount] = r.split("|").map((x) => x.trim());
      const v = parseValue("money", amount);
      if (/^total$/i.test(label)) { total = v; totalRow = r.trim(); } else sum += v;
    }
    if (total === null) continue;
    out.push({
      ok: round2(sum) === round2(total),
      label: `The ${shortName(docTitle(doc))} adds up`,
      detail: `Line items sum to ${displayValue("money", round2(sum))}; stated total ${displayValue("money", total)}.`,
      quote: totalRow, docId: doc.id,
    });
  }
  return out;
}

export function compare(facts, docs) {
  const findings = [];
  const passed = [];
  const byKey = {};
  for (const f of facts) (byKey[f.key] ||= []).push(f);

  for (const [key, list] of Object.entries(byKey)) {
    const type = TYPE_BY_KEY[key.split(":")[0]];
    const unit = key.split(":")[1];
    const label = unit ? `${type.label} for Unit ${unit}` : type.label;
    // one entry per document (first mention wins; later identical ones are noise)
    const perDoc = [];
    for (const f of list) if (!perDoc.some((p) => p.docId === f.docId && p.value === f.value)) perDoc.push(f);
    const distinct = [...new Set(perDoc.map((f) => f.value))];
    const sources = perDoc.map((f) => ({
      docId: f.docId, docTitle: f.docTitle, line: f.line, quote: f.quote,
      value: f.value, display: displayValue(type.kind, f.value), source: f.source,
    }));
    const ruleBreaches = type.rule ? sources.filter((s) => s.value !== type.rule.equals) : [];

    if (distinct.length > 1 || ruleBreaches.length) {
      findings.push({
        key, label, severity: type.severity,
        summary: distinct.length > 1
          ? `${label}: ${sources.map((s) => `${s.display} in the ${shortName(s.docTitle)}`).join(", ")}.`
          : `${label} is ${ruleBreaches.map((s) => s.display).join(" / ")}, which departs from the statutory period.`,
        why: type.why,
        sources,
        authority: ruleBreaches.length ? { citation: type.rule.authority, note: type.rule.note, offending: ruleBreaches.map((s) => s.docTitle) } : null,
      });
    } else if (perDoc.length > 1 || type.single) {
      passed.push(perDoc.length > 1
        ? { label: `${label} match: ${displayValue(type.kind, distinct[0])}`, detail: `Same in the ${sources.map((s) => shortName(s.docTitle)).join(" and the ")}.`, quote: sources[0].quote, docId: sources[0].docId }
        : { label: `${label} read from the ${shortName(sources[0].docTitle)}: ${displayValue(type.kind, distinct[0])}`, detail: "Used to recompute the monthly fee below.", quote: sources[0].quote, docId: sources[0].docId });
    }
  }

  // Arithmetic: does the budget table add up?
  for (const c of budgetTableCheck(docs)) {
    if (c.ok) passed.push({ label: c.label, detail: c.detail, quote: c.quote, docId: c.docId });
    else findings.push({ key: "budget_arithmetic", label: "Budget does not add up", severity: "high", summary: c.detail, why: "A budget whose lines do not add up cannot support the fees quoted to purchasers.", sources: [{ docId: c.docId, quote: c.quote, display: "", docTitle: docTitle(docs.find((d) => d.id === c.docId)), line: lineOf(docs.find((d) => d.id === c.docId).text, docs.find((d) => d.id === c.docId).text.indexOf(c.quote)) }], authority: null });
  }

  // Arithmetic: recompute each unit's monthly fee from its schedule proportion.
  const budgetFacts = (byKey.budget_total || []).filter((f) => /budget statement/i.test(f.docTitle || ""));
  for (const prop of facts.filter((f) => f.key.startsWith("unit_proportion:"))) {
    const unit = prop.key.split(":")[1];
    for (const b of budgetFacts) {
      const computed = round2((prop.value / 100) * b.value / 12);
      const stated = (byKey[`unit_fee:${unit}`] || []);
      const supported = stated.filter((s) => Math.abs(s.value - computed) <= 1);
      passed.push({
        label: `Unit ${unit} fee recomputed from the schedule: ${displayValue("money", computed)} a month`,
        detail: `${prop.value}% of ${displayValue("money", b.value)} ÷ 12. ${supported.length ? `Supports the figure in the ${supported.map((s) => shortName(s.docTitle)).join(" and ")}.` : "No stated fee matches within $1."}`,
        quote: prop.quote, docId: prop.docId,
      });
      const f = findings.find((x) => x.key === `unit_fee:${unit}`);
      if (f) f.computed = { value: computed, display: displayValue("money", computed), basis: `${prop.value}% × ${displayValue("money", b.value)} ÷ 12` };
    }
  }

  const order = { high: 0, medium: 1, low: 2 };
  const rank = (f) => { const i = PRIORITY.indexOf(f.key.split(":")[0]); return i < 0 ? 99 : i; };
  findings.sort((a, b) => rank(a) - rank(b) || order[a.severity] - order[b.severity] || a.label.localeCompare(b.label));
  findings.forEach((f, i) => { f.number = i + 1; });
  return { findings, passed };
}

// ---------------------------------------------------------------------------
// The firm's checklist: the firm's own drafting rules, checked against every
// package. Every result quotes a line that was found word for word.
// ---------------------------------------------------------------------------

// What each checkable figure is called on the checklist, and its unit.
export const RULE_FACTS = {
  rescission_days: { name: "Days buyers have to cancel", unit: " days" },
  deposit_pct: { name: "Total deposits", unit: "% of the price" },
  min_lease_months: { name: "Shortest lease an owner can grant", unit: " months" },
  pet_limit: { name: "Pets allowed per unit", unit: "" },
  storeys: { name: "Storeys", unit: "" },
  visitor_parking: { name: "Visitor parking spaces", unit: "" },
};
export const RULE_RATIOS = {
  reserve: { top: "reserve_contribution", bottom: "budget_total", name: "Reserve fund contribution", unit: "% of the yearly budget" },
};
const OP_WORD = { "=": "must be", "<=": "no more than", ">=": "at least" };

// Sample rules for the demo. A firm sets its own.
export const SAMPLE_CHECKLIST = [
  { id: "r1", kind: "value", fact: "rescission_days", op: "=", n: 10 },
  { id: "r2", kind: "value", fact: "deposit_pct", op: "<=", n: 20 },
  { id: "r3", kind: "ratio", ratio: "reserve", op: ">=", n: 10 },
  { id: "r4", kind: "value", fact: "min_lease_months", op: ">=", n: 12 },
  { id: "r5", kind: "words", doc: "01-disclosure-statement", words: "section 73 of the Condominium Act" },
  { id: "r6", kind: "words", doc: "04-agreement-of-purchase-and-sale", words: "held in trust" },
  { id: "r7", kind: "words", doc: "05-tarion-addendum", words: "Outside Occupancy Date" },
];

export function ruleLabel(rule, docs = []) {
  if (rule.kind === "value") { const f = RULE_FACTS[rule.fact]; return `${f.name}: ${OP_WORD[rule.op]} ${rule.n}${f.unit}`; }
  if (rule.kind === "ratio") { const r = RULE_RATIOS[rule.ratio]; return `${r.name}: ${OP_WORD[rule.op]} ${rule.n}${r.unit}`; }
  const d = docs.find((x) => x.id === rule.doc);
  return `The ${d ? shortName(docTitle(d)) : "document"} must say “${rule.words}”`;
}

// Saving and loading the firm's checklist as a small file the firm keeps. A loaded file is
// checked rule by rule: only known figures, comparisons, documents and plain wording get in.
export const RULES_FILE_KIND = "grace-firm-checklist";
export function rulesFile(rules, docs = [], now = new Date().toISOString()) {
  return JSON.stringify({
    kind: RULES_FILE_KIND, version: 1, saved: now,
    note: "Your firm's checklist for Grace. Open it on the checklist screen to use these rules again.",
    rules: rules.map((r) => ({ label: ruleLabel(r, docs), ...Object.fromEntries(Object.entries(r).filter(([k]) => k !== "id")) })),
  }, null, 2);
}
export function readRulesFile(text, docs = []) {
  const no = (reason) => ({ ok: false, reason });
  let data;
  try { data = JSON.parse(String(text).replace(/^\uFEFF/, "")); } catch { return no("This file isn't a saved Grace checklist."); }
  if (!data || data.kind !== RULES_FILE_KIND || !Array.isArray(data.rules)) return no("This file isn't a saved Grace checklist.");
  if (data.rules.length > 50) return no("A checklist can have at most 50 rules.");
  const own = (o, k) => typeof k === "string" && Object.prototype.hasOwnProperty.call(o, k);
  const num = (n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1e9;
  const rules = [];
  for (const [i, r] of data.rules.entries()) {
    const at = `Rule ${i + 1} in the file can't be used`;
    if (!r || typeof r !== "object") return no(`${at}.`);
    const id = `f${i + 1}`;
    if (r.kind === "value") {
      if (!own(RULE_FACTS, r.fact) || !own(OP_WORD, r.op) || !num(r.n)) return no(`${at}: I don't know that figure or comparison.`);
      rules.push({ id, kind: "value", fact: r.fact, op: r.op, n: r.n });
    } else if (r.kind === "ratio") {
      if (!own(RULE_RATIOS, r.ratio) || !own(OP_WORD, r.op) || !num(r.n)) return no(`${at}: I don't know that figure or comparison.`);
      rules.push({ id, kind: "ratio", ratio: r.ratio, op: r.op, n: r.n });
    } else if (r.kind === "words") {
      const words = typeof r.words === "string" ? r.words.replace(/\s+/g, " ").trim() : "";
      if (!docs.some((d) => d.id === r.doc)) return no(`${at}: that document isn't in this package.`);
      if (!words || words.length > 120) return no(`${at}: the wording is empty or too long.`);
      rules.push({ id, kind: "words", doc: r.doc, words });
    } else return no(`${at}.`);
  }
  return { ok: true, rules, saved: typeof data.saved === "string" ? data.saved.slice(0, 10) : "" };
}

const meets = (v, op, n) => (op === "=" ? v === n : op === "<=" ? v <= n : v >= n);
const norm = (t) => t.toLowerCase().replace(/\s+/g, " ");

export function runChecklist(docs, rules = SAMPLE_CHECKLIST, facts = []) {
  return rules.map((rule) => {
    const label = ruleLabel(rule, docs);
    const out = (status, detail, sources = []) => ({ id: rule.id, kind: rule.kind, label, status, detail, sources });
    if (rule.kind === "value") {
      const type = TYPE_BY_KEY[rule.fact];
      const seen = [];
      for (const f of facts) if (f.key === rule.fact && !seen.some((x) => x.docId === f.docId && x.value === f.value)) seen.push(f);
      if (!seen.length) return out("missing", "Not stated in any of the documents.");
      const sources = seen.map((f) => ({ docId: f.docId, docTitle: f.docTitle, line: f.line, quote: f.quote, display: displayValue(type.kind, f.value), ok: meets(f.value, rule.op, rule.n) }));
      const bad = sources.filter((x) => !x.ok);
      return out(bad.length ? "not_met" : "met", bad.length
        ? `${bad.map((x) => `${x.display} in the ${shortName(x.docTitle)}`).join(", ")}.`
        : `${sources.map((x) => `${x.display} in the ${shortName(x.docTitle)}`).join(", ")}.`, sources);
    }
    if (rule.kind === "ratio") {
      const r = RULE_RATIOS[rule.ratio], sources = []; const bits = [];
      for (const doc of docs) {
        const top = facts.find((f) => f.docId === doc.id && f.key === r.top), bottom = facts.find((f) => f.docId === doc.id && f.key === r.bottom);
        if (!top || !bottom || !bottom.value) continue;
        const pct = Math.round((top.value / bottom.value) * 1000) / 10, ok = meets(pct, rule.op, rule.n);
        const name = shortName(docTitle(doc));
        bits.push({ ok, text: `${pct}% in the ${name} (${displayValue("money", top.value)} of ${displayValue("money", bottom.value)})` });
        for (const f of [top, bottom]) sources.push({ docId: f.docId, docTitle: f.docTitle, line: f.line, quote: f.quote, display: f === top ? `${pct}% of the budget` : displayValue("money", f.value), ok });
      }
      if (!bits.length) return out("missing", "No document states both figures.");
      const bad = bits.filter((b) => !b.ok);
      return out(bad.length ? "not_met" : "met", `${(bad.length ? bad : bits).map((b) => b.text).join(", ")}.`, sources);
    }
    const doc = docs.find((d) => d.id === rule.doc);
    if (!doc) return out("missing", "That document is not in the package.");
    const want = norm(String(rule.words || "").trim());
    const lines = doc.text.split("\n");
    const i = want ? lines.findIndex((l) => norm(l).includes(want)) : -1;
    if (i < 0) return out("missing", `These words are not in the ${shortName(docTitle(doc))}.`);
    return out("met", `Found in the ${shortName(docTitle(doc))}, line ${i + 1}.`, [{ docId: doc.id, docTitle: docTitle(doc), line: i + 1, quote: lines[i].trim(), display: "", ok: true }]);
  });
}

// ---------------------------------------------------------------------------
// Defined terms and schedules (the Definely idea): in each document that has a
// definitions list, flag capitalized terms used but never defined and defined
// terms never used; across the package, flag schedules referred to but not
// attached. Found by pattern, so the lawyer confirms each one.
// ---------------------------------------------------------------------------

const TERM_LINK = new Set(["of", "on", "for", "to", "and"]);
const TERM_SKIP_START = new Set(["Schedule", "Section", "Article", "Part"]);
const TERM_STOP = new Set(["Condominium Act", "Ontario", "Inc"]);
const isLabelLine = (l) => /^[A-Z][A-Za-z ]{1,30}:\s/.test(l);
function capitalRuns(line) {
  const body = line.replace(/^\s*\d+(?:\.\d+)*\s+/, "");
  const toks = body.match(/[A-Za-z][A-Za-z'’-]*|\S/g) || [];
  const runs = []; let cur = [], startAt = true, sentence = true;
  const flush = () => {
    while (cur.length && TERM_LINK.has(cur[cur.length - 1])) cur.pop();
    if (cur.length && startAt) cur.shift();
    while (cur.length && TERM_LINK.has(cur[0])) cur.shift();
    if (cur.length) runs.push(cur.join(" "));
    cur = [];
  };
  for (const t of toks) {
    const word = /^[A-Za-z]/.test(t);
    if (word && /^[A-Z]/.test(t)) { if (!cur.length) startAt = sentence; cur.push(t.replace(/['’]s$/, "")); sentence = false; continue; }
    if (word && cur.length && TERM_LINK.has(t)) { cur.push(t); continue; }
    flush();
    if (word) sentence = false; else sentence = /[.?!:]/.test(t) ? true : sentence && false;
  }
  flush();
  return runs;
}
export function runTermsCheck(docs) {
  const items = []; let defined = 0;
  const headings = docs.flatMap((d) => d.text.split("\n").filter((l) => /^#/.test(l)).map((l) => l.toLowerCase()));
  const hasSchedule = (x) => headings.some((h) => new RegExp(`\\bschedule ${x.toLowerCase()}\\b`).test(h));
  for (const doc of docs) {
    const lines = doc.text.split("\n");
    const title = docTitle(doc);
    const defs = new Map();
    lines.forEach((l, i) => { const m = l.match(/^\s*["“]([A-Z][A-Za-z ]+)["”] means\b/); if (m) defs.set(m[1], i); });
    const seenRef = new Set();
    lines.forEach((l, i) => {
      if (/^#/.test(l)) return;
      for (const m of l.matchAll(/\bSchedule ([A-Z0-9]{1,3})\b/g)) {
        const k = m[1];
        if (seenRef.has(k) || hasSchedule(k)) continue;
        seenRef.add(k);
        items.push({ kind: "schedule", term: `Schedule ${k}`, docId: doc.id, docTitle: title, line: i + 1, quote: l.trim() });
      }
    });
    if (!defs.size) continue;
    defined += defs.size;
    const flagged = new Set();
    lines.forEach((l, i) => {
      if (!l.trim() || /^#/.test(l) || /^FICTIONAL/.test(l) || isLabelLine(l)) return;
      const text = l.replace(/^\s*["“][^"”]+["”] means\b/, "");
      for (const run of capitalRuns(text)) {
        if (TERM_SKIP_START.has(run.split(" ")[0]) || TERM_STOP.has(run) || defs.has(run) || flagged.has(run)) continue;
        flagged.add(run);
        items.push({ kind: "undefined", term: run, docId: doc.id, docTitle: title, line: i + 1, quote: l.trim() });
      }
    });
    for (const [term, at] of defs) {
      const re = new RegExp(`\\b${term.replace(/ /g, "\\s+")}\\b`);
      if (!lines.some((l, i) => i !== at && re.test(l))) items.push({ kind: "unused", term, docId: doc.id, docTitle: title, line: at + 1, quote: lines[at].trim() });
    }
  }
  const order = { undefined: 0, schedule: 1, unused: 2 };
  items.sort((a, b) => order[a.kind] - order[b.kind] || a.line - b.line);
  return { items, defined };
}

// ---------------------------------------------------------------------------
// Past-project precedent (the DraftWise idea): how the firm worded the same
// clause in its earlier projects for this developer. Every earlier clause is
// read and checked word for word like any other figure. For terms that should
// not change from project to project, it says which current document departs.
// ---------------------------------------------------------------------------

export const PRECEDENT_STEADY = ["rescission_days", "deposit_pct", "min_lease_months", "pet_limit"];
export function precedentSources(library) {
  const out = [];
  for (const p of library) {
    for (const f of extractReference(p.docs)) {
      const v = verifyFact(f, p.docs);
      if (!v.ok) continue;
      const type = TYPE_BY_KEY[f.key.split(":")[0]];
      out.push({ project: p.project, year: p.year, key: f.key, docId: f.docId, docTitle: v.fact.docTitle, line: v.fact.line, quote: f.quote, value: f.value, display: displayValue(type.kind, f.value) });
    }
  }
  return out.sort((a, b) => b.year - a.year);
}
export function precedentCompare(result, library) {
  const all = precedentSources(library);
  const out = [];
  for (const f of result.findings) {
    const key = f.key.split(":")[0];
    if (!PRECEDENT_STEADY.includes(key)) continue;
    const earlier = all.filter((x) => x.key === key);
    if (!earlier.length) continue;
    const values = [...new Set(earlier.map((x) => x.value))];
    const projects = [...new Set(earlier.slice().sort((a, b) => a.year - b.year).map((x) => `${x.project} (${x.year})`))];
    const steady = values.length === 1;
    const departs = steady ? f.sources.filter((s) => s.value !== values[0]).map((s) => ({ docId: s.docId, docTitle: s.docTitle, line: s.line, display: s.display })) : [];
    out.push({ key: f.key, label: f.label, projects, steady, display: steady ? earlier[0].display : null, departs, earlier });
  }
  return out;
}
// One line in plain words, for the screen, the fix list and Grace.
export function precedentLine(p) {
  const who = p.projects.length === 2 ? `${p.projects[0]} and ${p.projects[1]} both said` : p.projects.length > 2 ? `All ${p.projects.length} earlier projects said` : `${p.projects[0]} said`;
  if (!p.steady) return `Your earlier projects don't agree with each other on this, so they don't settle it.`;
  const unit = p.key.startsWith("pet_limit") ? " pets per unit" : "";
  return `${who} ${p.display}${unit}${p.departs.length ? `, so the ${p.departs.map((d) => shortName(d.docTitle)).join(" and the ")} is the one that departs.` : ", and so does this package."}`;
}

// ---------------------------------------------------------------------------
// Comparing a revised document with the version buyers already have.
// Lists every changed line, says which change a figure, and re-runs the whole
// check to show which disagreements a revision creates, fixes or changes.
// Whether a change is material is the lawyer's call.
// ---------------------------------------------------------------------------

function lcsPairs(a, b) {
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops = []; let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { ops.push(["=", i, j]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push(["-", i, -1]); i++; }
    else { ops.push(["+", -1, j]); j++; }
  }
  while (i < n) ops.push(["-", i++, -1]);
  while (j < m) ops.push(["+", -1, j++]);
  return ops;
}
const NUMS = /\$[\d,]+(?:\.\d+)?|\d[\d,]*(?:\.\d+)?%?|\b(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}/g;
function lineFigures(line) {
  const out = [];
  for (const type of FACT_TYPES) for (const p of type.patterns) {
    const m = line.match(new RegExp(p, "i"));
    if (m) out.push({ key: type.key, label: type.label, value: parseValue(type.kind, m.groups.v), display: displayValue(type.kind, parseValue(type.kind, m.groups.v)) });
  }
  return out;
}
// Word-level difference inside a changed line: [{t, ch}] for the before and after text.
export function wordDiff(before, after) {
  const A = before.split(/(\s+)/), B = after.split(/(\s+)/);
  const ops = lcsPairs(A, B), x = [], y = [];
  for (const [o, i, j] of ops) { if (o === "=") { x.push({ t: A[i] }); y.push({ t: B[j] }); } else if (o === "-") x.push({ t: A[i], ch: true }); else y.push({ t: B[j], ch: true }); }
  const join = (arr) => arr.forEach((v, i) => { if (!v.ch && !v.t.trim() && arr[i - 1] && arr[i - 1].ch && arr[i + 1] && arr[i + 1].ch) v.ch = true; });
  join(x); join(y);
  return { before: x, after: y };
}

export function compareVersions(docs, docId, newText, rules = SAMPLE_CHECKLIST) {
  const doc = docs.find((d) => d.id === docId);
  if (!doc) return null;
  // Compare sentence by sentence, so a Word or PDF version (paragraphs) lines up with a
  // version written one sentence per line. Each sentence keeps the line it came from.
  const units = (text) => String(text).replace(/\r\n?/g, "\n").split("\n").flatMap((l, i) => l.replace(/^\s*#+\s*/, "").replace(/\s*\|\s*/g, " ").trim().split(/(?<=[.;:?!])\s+(?=[“"(]?[A-Z0-9])/).map((t) => t.trim()).filter(Boolean).map((t) => ({ line: i + 1, text: t })));
  const key = (t) => t.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, " ").toLowerCase();
  const UA = units(doc.text), UB = units(newText);
  const A = UA.map((u) => key(u.text)), B = UB.map((u) => key(u.text));
  const ops = lcsPairs(A, B);
  const changes = [];
  let k = 0;
  while (k < ops.length) {
    if (ops[k][0] === "=") { k++; continue; }
    const del = [], add = [];
    while (k < ops.length && ops[k][0] !== "=") { if (ops[k][0] === "-") del.push(ops[k][1]); else add.push(ops[k][2]); k++; }
    const dl = del, al = add;
    const n = Math.max(dl.length, al.length);
    for (let q = 0; q < n; q++) {
      const i = dl[q], j = al[q];
      const before = i === undefined ? null : { line: UA[i].line, text: UA[i].text };
      const after = j === undefined ? null : { line: UB[j].line, text: UB[j].text };
      if (before && after && key(before.text) === key(after.text)) continue;
      const fb = before ? lineFigures(before.text) : [], fa = after ? lineFigures(after.text) : [];
      const figures = [];
      for (const f of fb) { const g = fa.find((x) => x.key === f.key); if (!g || g.value !== f.value) figures.push({ label: f.label, before: f.display, after: g ? g.display : "removed" }); }
      for (const g of fa) if (!fb.some((f) => f.key === g.key)) figures.push({ label: g.label, before: "not stated", after: g.display });
      const numsChanged = String((before && before.text.match(NUMS)) || []) !== String((after && after.text.match(NUMS)) || []);
      const kind = !before ? "added" : !after ? "removed" : figures.length || numsChanged ? "figure" : "wording";
      changes.push({ kind, before, after, figures, words: before && after ? wordDiff(before.text, after.text) : null });
    }
  }
  const was = runCheck(docs, undefined, rules);
  const next = runCheck(docs.map((d) => (d.id === docId ? { ...d, text: String(newText) } : d)), undefined, rules);
  const touches = (f) => f.sources.some((s) => s.docId === docId);
  const created = next.findings.filter((f) => !was.findings.some((g) => g.key === f.key));
  const fixed = was.findings.filter((f) => touches(f) && !next.findings.some((g) => g.key === f.key));
  const altered = next.findings.filter((f) => { const g = was.findings.find((x) => x.key === f.key); return g && g.summary !== f.summary; });
  const clBefore = Object.fromEntries((was.checklist || []).map((c) => [c.id, c.status]));
  const checklist = (next.checklist || []).filter((c) => clBefore[c.id] && clBefore[c.id] !== c.status).map((c) => ({ label: c.label, before: clBefore[c.id], after: c.status }));
  return { docId, docTitle: docTitle(doc), changes, created, fixed, altered, checklist, before: was.findings.length, after: next.findings.length, sentences: UA.length };
}

// ---------------------------------------------------------------------------
// One call: read, verify, compare.
// ---------------------------------------------------------------------------

export function runCheck(docs, proposedFacts, rules = SAMPLE_CHECKLIST) {
  const t0 = (globalThis.performance || Date).now();
  const candidate = proposedFacts || extractReference(docs);
  const accepted = []; const rejected = [];
  for (const f of candidate) {
    const r = verifyFact(f, docs);
    if (r.ok) accepted.push(r.fact); else rejected.push({ fact: f, reason: r.reason });
  }
  const { findings, passed } = compare(accepted, docs);
  const checklist = runChecklist(docs, rules, accepted);
  const terms = runTermsCheck(docs);
  return {
    findings, passed, rejected, checklist, terms,
    factsRead: candidate.length, factsAccepted: accepted.length,
    documents: docs.map((d) => ({ id: d.id, title: docTitle(d) })),
    ms: Math.round(((globalThis.performance || Date).now() - t0) * 10) / 10,
  };
}

// ---------------------------------------------------------------------------
// Hashing, sign-off and the audit log
// ---------------------------------------------------------------------------

export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

// Plain SHA-256 so hashing works the same in Node, in a browser and from a
// file:// page, with no dependency.
export function sha256(message) {
  const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  // UTF-8 encode without TextEncoder so it works in every environment
  const utf8 = unescape(encodeURIComponent(message));
  const bytes = Uint8Array.from(utf8, (c) => c.charCodeAt(0));
  const len = bytes.length;
  const padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
  padded.set(bytes); padded[len] = 0x80;
  const bits = len * 8;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, Math.floor(bits / 0x100000000)); dv.setUint32(padded.length - 4, bits >>> 0);
  let h = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const w = new Uint32Array(64);
  const r = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < padded.length; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = r(w[i-15], 7) ^ r(w[i-15], 18) ^ (w[i-15] >>> 3);
      const s1 = r(w[i-2], 17) ^ r(w[i-2], 19) ^ (w[i-2] >>> 10);
      w[i] = (w[i-16] + s0 + w[i-7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h = h.map((x, i) => (x + [a, b, c, d, e, f, g, hh][i]) >>> 0);
  }
  return h.map((x) => x.toString(16).padStart(8, "0")).join("");
}

export function reportHash(result) {
  return sha256(canonical({ findings: result.findings, passed: result.passed, documents: result.documents, checklist: (result.checklist || []).map((c) => ({ label: c.label, status: c.status, detail: c.detail })), terms: ((result.terms || {}).items || []).map((t) => ({ kind: t.kind, term: t.term, docId: t.docId, line: t.line })) }));
}

export function appendAudit(log, type, data, now = new Date().toISOString()) {
  const prevHash = log.length ? log[log.length - 1].hash : "0".repeat(64);
  const entry = { seq: log.length + 1, ts: now, type, data, prevHash };
  entry.hash = sha256(canonical(entry));
  log.push(entry);
  return entry;
}

export function verifyAudit(log) {
  let prev = "0".repeat(64);
  for (const e of log) {
    const { hash, ...rest } = e;
    if (e.prevHash !== prev || sha256(canonical(rest)) !== hash) return { ok: false, brokenAt: e.seq };
    prev = hash;
  }
  return { ok: true, entries: log.length };
}

// One plain sentence on how the two people signed off.
export function signoffNote(approval) {
  if (!approval) return "";
  if (approval.method === "device" && approval.signatures) {
    const p = approval.signatures.preparer, a = approval.signatures.approver;
    return `Both signed with their own device key (Face ID, Touch ID, Windows Hello or a security key): ${approval.preparedBy}, key ${p.print}; ${approval.reviewer}, key ${a.print}. Each signature covers this exact report and these calls.`;
  }
  if (approval.method === "solo") return "One name typed on the demo. In the firm's version two lawyers sign off, each with their own device key.";
  return "Names were typed, not confirmed with a device key.";
}

export function canExport(result, approval) {
  return Boolean(approval && approval.reportHash === reportHash(result));
}

export function memo(result, approval, decisions = {}) {
  if (!canExport(result, approval)) throw new Error("Export blocked: the report has not been approved in its current form.");
  const lines = [
    `# Disclosure package review: ${result.findings.length} inconsistencies`,
    "",
    `${approval.preparedBy ? `Prepared by ${approval.preparedBy}. ` : ""}Approved by ${approval.reviewer} on ${approval.ts}. Report fingerprint ${approval.reportHash.slice(0, 16)}.`,
    ...(approval.method ? [signoffNote(approval)] : []),
    "",
  ];
  for (const f of result.findings) {
    lines.push(`## ${f.number}. ${f.label} (${f.severity})`, "", f.summary, "");
    for (const s of f.sources) lines.push(`- ${s.docTitle}, line ${s.line}: "${s.quote}"`);
    if (f.computed) lines.push(`- Recomputed from the schedule: ${f.computed.display} (${f.computed.basis})`);
    if (f.authority) lines.push(`- Authority: ${f.authority.citation}. ${f.authority.note}`);
    lines.push("", `Why it matters: ${f.why}`);
    if (decisions[f.key]) lines.push(`Lawyer's call: ${decisions[f.key] === "raise" ? "fix before the package goes out" : "note on file only"}.`);
    lines.push("");
  }
  const cl = result.checklist || [];
  if (cl.length) {
    lines.push(`## Firm checklist: ${cl.filter((c) => c.status !== "met").length} of ${cl.length} rules not met`, "");
    for (const c of cl) {
      lines.push(`- ${c.status === "met" ? "Met" : c.status === "missing" ? "Missing" : "Not met"}: ${c.label}. ${c.detail}`);
      for (const q of c.sources.filter((x) => !x.ok || c.status === "met")) lines.push(`  - ${q.docTitle}, line ${q.line}: "${q.quote}"`);
    }
    if (decisions.checklist) lines.push("", `Lawyer's call on the checklist: ${decisions.checklist === "raise" ? "put the rules not met on the fix list" : "note on file only"}.`);
    lines.push("");
  }
  const ti = (result.terms || {}).items || [];
  if (ti.length) {
    lines.push(`## Defined terms and schedules: ${ti.length} to confirm`, "");
    for (const t of ti) lines.push(`- ${t.kind === "undefined" ? `"${t.term}" used but never defined` : t.kind === "unused" ? `"${t.term}" defined but never used` : `${t.term} referred to but not attached`}. ${t.docTitle}, line ${t.line}: "${t.quote}"`);
    if (decisions.terms) lines.push("", `Lawyer's call: ${decisions.terms === "raise" ? "put them on the fix list" : "note on file only"}.`);
    lines.push("");
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Blind test: hide new mistakes at random in a clean copy, check it without
// being told where, then compare what was found with what was hidden.
// ---------------------------------------------------------------------------

export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const NUMBER_WORDS = Object.fromEntries(Object.entries(WORD_NUMBERS).map(([w, n]) => [n, w]));
function shiftedValue(kind, v, rnd) {
  const pick = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const sign = rnd() < 0.5 ? -1 : 1;
  if (kind === "date") {
    const [y, m, d] = v.split("-").map(Number); const t = new Date(Date.UTC(y, m - 1 + sign * pick(1, 4), d));
    return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
  }
  if (kind === "money") { const pct = pick(3, 15) / 100; return Math.max(1, Math.round(v * (1 + sign * pct) * (v % 1 ? 100 : 1)) / (v % 1 ? 100 : 1)); }
  if (kind === "percent") return Math.max(1, v + sign * pick(1, 5));
  if (kind === "days") return [7, 5, 14, 15, 20][pick(0, 4)];
  if (kind === "months") return Math.max(1, v + sign * pick(1, 6));
  const step = Math.max(1, pick(1, Math.max(3, Math.round(v * 0.1))));
  return v - step >= 2 && sign < 0 ? v - step : v + step;
}
function writeValue(kind, raw, v) {
  if (kind === "date") return displayValue("date", v);
  if (kind === "money") return "$" + v.toLocaleString("en-CA", { minimumFractionDigits: /\.\d{2}$/.test(raw) ? 2 : 0, maximumFractionDigits: 2, useGrouping: /,/.test(raw) || v >= 10000 });
  if (kind === "percent") return String(v);
  if (/^[a-z]+ \(\d+\)$/i.test(raw)) return NUMBER_WORDS[v] ? `${NUMBER_WORDS[v]} (${v})` : String(v);
  return /,/.test(raw) ? v.toLocaleString("en-CA") : String(v);
}
// Every figure the check compares that appears in at least two documents (or has a statutory rule).
export function blindCandidates(docs) {
  const out = [];
  for (const doc of docs) {
    doc.text.split("\n").forEach((line, i) => {
      for (const type of FACT_TYPES) {
        if (type.single) continue;
        for (const p of type.patterns) {
          const m = line.match(new RegExp(p, "i")); if (!m) continue;
          out.push({ docId: doc.id, line: i + 1, text: line, raw: m.groups.v, at: m.index + m[0].indexOf(m.groups.v), key: factId(type, m.groups.unit), type, value: parseValue(type.kind, m.groups.v) });
        }
      }
    });
  }
  return out.filter((c) => c.type.rule || new Set(out.filter((o) => o.key === c.key).map((o) => o.docId)).size > 1);
}
export function plantMistakes(docs, n = 3, seed = Date.now()) {
  const rnd = seededRandom(seed);
  const pool = blindCandidates(docs);
  const keys = [...new Set(pool.map((c) => c.key))];
  for (let i = keys.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [keys[i], keys[j]] = [keys[j], keys[i]]; }
  const planted = []; let out = docs.map((d) => ({ ...d }));
  for (const key of keys.slice(0, Math.min(n, keys.length))) {
    const options = pool.filter((c) => c.key === key);
    const c = options[Math.floor(rnd() * options.length)];
    let v = shiftedValue(c.type.kind, c.value, rnd);
    if (v === c.value) v = c.type.kind === "date" ? shiftedValue("date", c.value, () => 0.9) : c.value + 1;
    const written = writeValue(c.type.kind, c.raw, v);
    const after = c.text.slice(0, c.at) + written + c.text.slice(c.at + c.raw.length);
    out = out.map((d) => { if (d.id !== c.docId) return d; const ls = d.text.split("\n"); ls[c.line - 1] = after; return { ...d, text: ls.join("\n") }; });
    planted.push({ key, label: c.key.includes(":") ? `${c.type.label} for Unit ${c.key.split(":")[1]}` : c.type.label, docId: c.docId, docTitle: docTitle(docs.find((d) => d.id === c.docId)), line: c.line, before: c.text.trim(), after: after.trim(), from: displayValue(c.type.kind, c.value), to: displayValue(c.type.kind, parseValue(c.type.kind, written)) });
  }
  return { docs: out, planted, seed };
}
// Which hidden mistakes the check found, and anything it flagged that was not hidden.
export function scoreBlind(planted, result) {
  const onLine = (f, p) => f.sources.some((s) => s.docId === p.docId && s.line === p.line);
  const rows = planted.map((p) => { const f = result.findings.find((x) => x.key === p.key || onLine(x, p)); return { ...p, caught: !!f, finding: f ? { number: f.number, label: f.label, summary: f.summary } : null }; });
  const extra = result.findings.filter((f) => !planted.some((p) => f.key === p.key || onLine(f, p)));
  return { rows, caught: rows.filter((r) => r.caught).length, total: rows.length, extra };
}

// ---------------------------------------------------------------------------
// One of the user's own documents, read on its own: every figure found (each
// quoted from its line), what was not found, and the checks that make sense
// inside one document. Nothing is compared against the sample package.
// ---------------------------------------------------------------------------
export function readOwnDocument(text, name = "your document", proposed = []) {
  const raw = String(text);
  const body = /^# /.test(raw.split("\n")[0]) ? raw : `# ${String(name).replace(/\.[a-z0-9]+$/i, "")}\n\n${raw}`;
  const doc = { id: "own", text: body };
  const ref = extractReference([doc]).map((f) => verifyFact(f, [doc])).filter((r) => r.ok).map((r) => r.fact);
  const refKeys = new Set(ref.map((f) => `${f.key}|${f.line}|${f.value}`));
  const plain = extractPlain(doc).filter((f) => !ref.some((r) => r.key === f.key && r.quote.trim() === f.quote && r.value === f.value));
  const checked = proposed.map((f) => verifyFact({ ...f, docId: "own" }, [doc]));
  const plainOk = plain.map((f) => verifyFact(f, [doc])).filter((r) => r.ok).map((r) => ({ ...r.fact, source: "plain", check: "figure-in-quote" }));
  plainOk.forEach((f) => refKeys.add(`${f.key}|${f.line}|${f.value}`));
  const ai = checked.filter((r) => r.ok).map((r) => r.fact).filter((f) => !refKeys.has(`${f.key}|${f.line}|${f.value}`));
  const facts = [...ref, ...plainOk, ...ai];
  const { findings, passed } = compare(facts, [doc]);
  const kinds = FACT_TYPES.filter((t) => !t.single);
  const found = kinds.map((t) => {
    const list = facts.filter((f) => f.key.split(":")[0] === t.key);
    const seen = new Set();
    return { key: t.key, label: t.label, items: list.filter((f) => { const k = `${f.line}|${f.value}|${f.key}`; if (seen.has(k)) return false; seen.add(k); return true; }).map((f) => ({ line: f.line, quote: f.quote, display: displayValue(t.kind, f.value) + (f.key.includes(":") ? ` (Unit ${f.key.split(":")[1]})` : ""), by: String(f.source || "").startsWith("model:") ? "ai" : "rules", check: f.check || "re-read" })) };
  }).filter((x) => x.items.length);
  const missing = kinds.filter((t) => !found.some((x) => x.key === t.key)).map((t) => t.label);
  const terms = runTermsCheck([doc]);
  // Line numbers as the user's own file has them (a heading may have been added above).
  const off = body === raw ? 0 : 2, fix = (o) => ({ ...o, line: o.line - off });
  found.forEach((x) => { x.items = x.items.map(fix); });
  findings.forEach((f) => { f.sources = f.sources.map(fix); });
  return {
    lines: raw.split("\n").length, words: (raw.match(/\S+/g) || []).length,
    found, missing, figures: found.reduce((a, x) => a + x.items.length, 0),
    findings, arithmetic: passed.filter((p) => /adds up/.test(p.label)),
    unusedTerms: terms.items.filter((x) => x.kind === "unused").map(fix), defined: terms.defined,
    ai: proposed.length ? { proposed: proposed.length, accepted: ai.length, rejected: checked.filter((r) => !r.ok).map((r) => ({ quote: String(r.fact.quote || "").slice(0, 160), reason: r.reason })) } : null,
  };
}
