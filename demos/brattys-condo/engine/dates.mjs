// Key dates and deadlines that follow from the package's own occupancy dates,
// counted as Tarion's condominium delayed-occupancy warranty describes them.
// The lawyer confirms every date before docketing it.
import { extractReference, verifyFact, displayValue, docTitle, shortName } from "./engine.mjs";

export const DATE_SOURCE = "Tarion, Condominium Delayed Occupancy Warranty (RB06C)";

const toDate = (iso) => new Date(`${iso}T00:00:00Z`);
const toIso = (d) => d.toISOString().slice(0, 10);
export function addDays(iso, n) { const d = toDate(iso); d.setUTCDate(d.getUTCDate() + n); return toIso(d); }
const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const weekday = (iso) => WEEKDAY[toDate(iso).getUTCDay()];
const isWeekend = (iso) => [0, 6].includes(toDate(iso).getUTCDay());
const lastWeekdayOnOrBefore = (iso) => { let d = iso; while (isWeekend(d)) d = addDays(d, -1); return d; };

function datesOf(docs, key) {
  return extractReference(docs).filter((f) => f.key === key).map((f) => verifyFact(f, docs)).filter((r) => r.ok).map((r) => r.fact)
    .map((f) => { const doc = docs.find((d) => d.id === f.docId); const line = doc.text.split("\n").findIndex((l) => l.trim() === f.quote) + 1; return { value: f.value, docId: f.docId, doc: shortName(docTitle(doc)), line, quote: f.quote }; });
}

// Which document governs the occupancy dates: the Tarion addendum, where there is one.
const governing = (list) => list.find((x) => /tarion/i.test(x.docId) || /tarion/i.test(x.doc)) || list[0];

export function keyDates(docs) {
  const ftodAll = datesOf(docs, "occupancy_first"), oodAll = datesOf(docs, "occupancy_outside");
  const ftod = ftodAll.length ? governing(ftodAll) : null, ood = oodAll.length ? governing(oodAll) : null;
  const items = [], warnings = [];
  if (ftod) {
    const due = addDays(ftod.value, -90), safe = lastWeekdayOnOrBefore(due);
    items.push({ id: "ftod-notice", date: due, label: "Last day for the developer to give notice moving the First Tentative Occupancy Date",
      rule: `At least 90 days' written notice before the First Tentative Occupancy Date (${displayValue("date", ftod.value)}). If none is given, that date becomes the Firm Occupancy Date.`,
      from: ftod, weekendNote: due !== safe ? `${weekday(due)}; to be safe, give it by ${weekday(safe)}, ${displayValue("date", safe)}` : "" });
    items.push({ id: "ftod", date: ftod.value, label: "First Tentative Occupancy Date", rule: "The date the developer expects the units to be ready.", from: ftod });
    for (const other of ftodAll.filter((x) => x.value !== ftod.value)) {
      warnings.push({ id: `ftod-${other.docId}`, text: `The ${other.doc} says ${displayValue("date", other.value)}. If buyers rely on that date, the notice deadline would be ${displayValue("date", addDays(other.value, -90))}, ${Math.round((toDate(ftod.value) - toDate(other.value)) / 864e5)} days ${other.value < ftod.value ? "earlier" : "later"} than the ${ftod.doc} gives.`, from: other });
    }
  }
  if (ood) {
    items.push({ id: "ood", date: ood.value, label: "Outside Occupancy Date", rule: "If buyers don't have occupancy by this date, they may terminate.", from: ood });
    items.push({ id: "ood-terminate", date: addDays(ood.value, 30), label: "Last day for buyers to terminate after the Outside Occupancy Date", rule: "Buyers have 30 days after the Outside Occupancy Date to terminate by written notice.", from: ood });
    for (const other of oodAll.filter((x) => x.value !== ood.value)) warnings.push({ id: `ood-${other.docId}`, text: `${other.doc} gives the Outside Occupancy Date as ${displayValue("date", other.value)}.`, from: other });
  }
  items.sort((a, b) => a.date.localeCompare(b.date));
  const rules = [
    { label: "Firm Occupancy Date", text: "Set by notice at least 90 days before the Final Tentative Occupancy Date, and no more than 120 days after it." },
    { label: "Final Tentative Occupancy Date", text: "Notice within 30 days after the roof slab is finished, and at least 90 days before the current Tentative Occupancy Date." },
    { label: "Delayed Occupancy Date", text: "If the Firm Occupancy Date is missed, at least 10 days' written notice of the new date." },
    { label: "Buyer's right to rescind", text: "10 days after each buyer receives the disclosure statement (section 73, Condominium Act, 1998). This runs from each buyer's own receipt date." },
  ];
  return { items, warnings, rules, source: DATE_SOURCE };
}

// A calendar file (.ics) any calendar can open. All-day entries, with a reminder two weeks before.
export function icsFile(kd, { project = "Maple Ridge Towers", now = new Date().toISOString() } = {}) {
  const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
  const fold = (line) => { const out = []; let s = line; while (s.length > 74) { out.push(s.slice(0, 74)); s = " " + s.slice(74); } out.push(s); return out.join("\r\n"); };
  const stamp = now.replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const ev = kd.items.map((x) => [
    "BEGIN:VEVENT", `UID:${x.id}-${x.date}@grace-demo`, `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${x.date.replace(/-/g, "")}`, `DTEND;VALUE=DATE:${addDays(x.date, 1).replace(/-/g, "")}`,
    fold(`SUMMARY:${esc(`${project}: ${x.label}`)}`),
    fold(`DESCRIPTION:${esc(`${x.rule}${x.weekendNote ? ` (${x.weekendNote}.)` : ""}\nFrom the ${x.from.doc}, line ${x.from.line}: "${x.from.quote}"\nCounted as in ${kd.source}. Confirm against the signed addendum before relying on it. Fictional demonstration data.`)}`),
    "BEGIN:VALARM", "ACTION:DISPLAY", fold(`DESCRIPTION:${esc(x.label)}`), "TRIGGER:-P14D", "END:VALARM", "END:VEVENT",
  ].join("\r\n"));
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//XIO AI//Grace demo//EN", "CALSCALE:GREGORIAN", ...ev, "END:VCALENDAR", ""].join("\r\n");
}

export function datesText(kd, { project = "Maple Ridge Towers" } = {}) {
  const L = [`${project}: key dates and deadlines`, `Counted from the package's own dates, as in ${kd.source}. Confirm each against the signed addendum before docketing. Fictional demonstration data.`, ""];
  for (const x of kd.items) L.push(`${displayValue("date", x.date)} (${weekday(x.date)}): ${x.label}.`, `  ${x.rule}${x.weekendNote ? ` ${x.weekendNote}.` : ""}`, `  From the ${x.from.doc}, line ${x.from.line}: "${x.from.quote}"`, "");
  if (kd.warnings.length) { L.push("Dates that disagree:"); for (const w of kd.warnings) L.push(`- ${w.text}`); L.push(""); }
  L.push("Dates that depend on later notices:"); for (const r of kd.rules) L.push(`- ${r.label}: ${r.text}`);
  return L.join("\n");
}
