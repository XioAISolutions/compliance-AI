// Grace: the guided assistant on the demo page.
// She answers only from the checker's verified result (every quote in an answer
// has already passed the word-for-word check) and from fixed, reviewed wording
// about how the tool works. She never generates facts. Deterministic and offline.
import { FACT_TYPES, PRIORITY, verifyFact, shortName, docTitle, canExport } from "./engine.mjs";

const PRIORITY_WHY = {
  rescission_days: "it decides how long a purchaser can walk away",
  deposit_pct: "it is the purchaser's money held before closing",
  occupancy_first: "purchasers plan moves and financing around it",
  occupancy_outside: "it is the last date before a purchaser can terminate",
  unit_fee: "it is what the purchaser pays every month",
  budget_total: "every unit's monthly fee is built on it",
  budget_arithmetic: "every unit's monthly fee is built on it",
  reserve_contribution: "an underfunded reserve fund means special assessments later",
  shared_facilities_pct: "it moves cost onto every owner",
};

const TOPICS = [
  [/deposit/, ["deposit_pct"]],
  [/resci|cooling|cancel|back out|walk away|withdraw|1\s*0\s*-?\s*day|ten.?day|seven|statut/, ["rescission_days"]],
  [/occupan|move.?in|closing|delay|tarion|outside date/, ["occupancy_first", "occupancy_outside"]],
  [/reserve/, ["reserve_contribution"]],
  [/\b1204\b|monthly|condo fee|maintenance fee|\bfees?\b/, ["unit_fee"]],
  [/budget|common expense|operating|add up|arithmetic|math/, ["budget_total", "budget_arithmetic"]],
  [/shared|amenit|facilit/, ["shared_facilities_pct"]],
  [/visitor/, ["visitor_parking"]],
  [/parking|garage/, ["parking_units"]],
  [/storage|locker/, ["storage_units"]],
  [/\bpets?\b|\bdogs?\b|\bcats?\b|animal/, ["pet_limit"]],
  [/leas|\brent|tenant|airbnb|short.?term/, ["min_lease_months"]],
  [/storey|floors|height/, ["storeys"]],
  [/residential|suites|how many units|number of units|unit count/, ["residential_units"]],
];
const DOCS = [
  [/disclosure/, "01-disclosure-statement"], [/declaration/, "02-declaration"], [/budget statement/, "03-budget-statement"],
  [/agreement|aps\b|purchase and sale/, "04-agreement-of-purchase-and-sale"], [/tarion|addendum/, "05-tarion-addendum"],
];

const base = (key) => key.split(":")[0];
const rank = (f) => { const i = PRIORITY.indexOf(base(f.key)); return i < 0 ? 99 : i; };
export const byPriority = (findings) => findings.slice().sort((a, b) => rank(a) - rank(b) || a.number - b.number);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const cites = (f) => f.sources.map((s) => ({ doc: cap(shortName(s.docTitle)), line: s.line, quote: s.quote, key: f.key, finding: f.number }));
const CHIPS = ["What should we fix first?", "Show me the deposit problem", "Can you make something up?", "Draft the letter to the developer's lawyer", "Where does our data go?"];
const chips = (except) => CHIPS.filter((c) => c !== except).slice(0, 4);

function explainFinding(f) {
  const parts = f.sources.filter((s) => s.display).map((s) => `the ${shortName(s.docTitle)} says ${s.display}`);
  let text = parts.length > 1
    ? `${f.label}: ${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}.`
    : f.summary;
  if (f.computed) text += ` Recomputing from Schedule D gives ${f.computed.display} a month, which supports the budget statement.`;
  if (f.authority) text += ` ${f.authority.note}`;
  text += ` Why it matters: ${f.why}`;
  return text;
}

export function opening(result) {
  const n = result.findings.length;
  const top = byPriority(result.findings)[0];
  return {
    kind: "opening",
    text: n
      ? `Hi, I'm Grace. I read the five Maple Ridge Towers documents and found ${n} places where they disagree. Every answer I give quotes the documents word for word, and a lawyer signs off before anything leaves.${top ? ` The one I'd look at first is ${top.label.toLowerCase()}.` : ""}`
      : "Hi, I'm Grace. I read the five Maple Ridge Towers documents and they agree with each other everywhere I checked.",
    chips: chips(),
  };
}

export function ask(question, state) {
  const { result, docs, approval, mode = "hosted" } = state;
  const q = ` ${String(question || "").toLowerCase().replace(/[’']/g, "'")} `;
  const findings = result.findings;

  if (!q.trim()) return fallback();

  if (/letter|requisition|draft|write to|email the|reply to the|developer'?s? (lawyer|counsel|solicitor)/.test(q)) {
    const letter = requisitionLetter(result, approval);
    return {
      kind: "letter",
      text: findings.length
        ? `Here is a draft letter to the developer's lawyer asking them to confirm the correct figure for each of the ${findings.length} items. I drafted it; a lawyer decides whether it goes. Copying unlocks once the report is approved in the sign-off section.`
        : "There is nothing to raise with the developer's lawyer: the documents agree.",
      letter: findings.length ? letter : null,
      canCopy: canExport(result, approval),
      chips: chips("Draft the letter to the developer's lawyer"),
    };
  }

  if (/make (something|it|stuff|things) up|invent|hallucinat|\blie\b|lying|fake|trust you|accurate|wrong answer|made.?up/.test(q)) {
    const fake = { docId: "02-declaration", key: "deposit_pct", value: 5, quote: "The Purchaser may pay a reduced deposit of 5% of the Purchase Price.", source: "model:grace-demo" };
    const r = verifyFact(fake, docs);
    return {
      kind: "trap", trapRejected: !r.ok, trapReason: r.reason,
      text: `Let's test it. I just told the checker that the declaration says: "${fake.quote}" The checker searched the declaration for those exact words and ${r.ok ? "accepted it" : `rejected it, because it ${r.reason}`}. Anything I can't quote word for word never reaches you. This is the failure behind Ko v. Li, 2025 ONSC 2965, where counsel relied on cases that did not exist.`,
      chips: chips("Can you make something up?"),
    };
  }

  if (/are you (a |an )?(real|ai|chatgpt|bot|human|person)|chatgpt|openai|which model|what model|how do you work|how does (this|it|grace) work/.test(q)) {
    return {
      kind: "about",
      text: mode === "server"
        ? "I'm Grace, XIO's assistant, running on this computer. A local AI model reads the documents, and every fact it proposes has to be found word for word before I use it. I flag and quote; I don't give legal advice."
        : "I'm Grace, XIO's assistant. On this page I answer from the checker's verified findings and a set of reviewed answers, so I can't say anything the documents don't support. In the private version on your own machine, a local AI model reads documents in any wording, and its reading passes the same word-for-word check.",
      chips: chips(),
    };
  }

  if (/\b(data|privacy|private|confidential\w*|cloud|internet|online|secure|security|leak\w*|upload\w*|stored)\b|where (does|do|is|are) .*\bgo\b|sent anywhere|send (it|our|my|the files)/.test(q)) {
    const text = mode === "server"
      ? "Your documents go only to the AI model on this computer. The program refuses any other address, and it works with the network cable unplugged."
      : mode === "hosted"
        ? "Nowhere. This page loads once, then its own security setting blocks every internet request, so nothing you type or edit can be sent anywhere. You can test it: turn on airplane mode and keep using the page. Your edits stay in this browser tab and are gone when you close it. For real client files, the private version runs on a machine in your office."
        : "Nowhere. This file's own security setting blocks every internet request, and it works with the network turned off. For real client files, the private version runs on a machine in your office.";
    return { kind: "data", text, chips: chips("Where does our data go?") };
  }

  if (/(fix|look at|review|tackle|deal with|start|check)\b.*\bfirst|priorit|most important|urgent|worst|start with|\btop (issue|problem|item)s?|in what order|which (one|ones|issue|problem)s? (first|matter)/.test(q)) {
    if (!findings.length) return { kind: "priority", text: "Nothing to fix: the documents agree.", chips: chips() };
    const ordered = byPriority(findings);
    return {
      kind: "priority",
      text: "I'd take them in this order, purchaser rights and money first:",
      list: ordered.slice(0, 5).map((f) => `${f.label}${PRIORITY_WHY[base(f.key)] ? `, because ${PRIORITY_WHY[base(f.key)]}` : ""}.`),
      more: ordered.length > 5 ? `The other ${ordered.length - 5} are about the building and house rules.` : "",
      show: ordered[0].number,
      chips: [`Show me the ${ordered[0].label.toLowerCase()} problem`, ...chips("What should we fix first?").slice(0, 3)],
    };
  }

  if (/advice|material|should (we|i|the purchaser)|is (this|it) (ok|okay|fine|a problem|serious)|legal opinion/.test(q)) {
    return { kind: "advice", text: "That's a call for the lawyer on the file. I can show you exactly where the documents disagree and which ones affect purchaser rights or money first, but whether a difference is material is your judgment, not mine.", chips: ["What should we fix first?", "Draft the letter to the developer's lawyer", "Who signs off?"] };
  }

  if (/responsib|liab|accountab|who signs|sign.?off|who approves|supervis/.test(q)) {
    return { kind: "responsibility", text: "The lawyer who signs off. I flag and quote; I don't advise or send anything. Nothing can be exported until a named lawyer approves the exact report, and any change after that blocks export until it's approved again. That fits the Law Society of Ontario's guidance that lawyers stay responsible for supervising AI tools.", chips: chips() };
  }

  if (/cost|price|pricing|how much|fee for (you|grace|xio)|trial|free/.test(q) && !/condo fee|monthly|common expense/.test(q)) {
    return { kind: "cost", text: "The two-week trial is free. XIO brings a machine to your office, it runs offline on your own files, and the drive is wiped at the end with a written confirmation. Slava at XIO quotes the private version after the trial.", chips: chips() };
  }

  if (/ko v|case law|\bcases?\b|rule 4\.06|authorit|citation/.test(q)) {
    return { kind: "law", text: "In Ko v. Li, 2025 ONSC 2965, counsel filed authorities generated by AI that did not exist. Ontario's Rule 4.06.1(2.1) now has counsel certify that the authorities they cite are authentic. That is why I quote every fact word for word and the checker drops anything it can't find.", chips: chips() };
  }

  for (const [re, keys] of TOPICS) {
    if (!re.test(q)) continue;
    const hits = findings.filter((f) => keys.includes(base(f.key)));
    if (hits.length) {
      return {
        kind: "topic", text: hits.map(explainFinding).join(" "),
        cites: hits.flatMap(cites), show: hits[0].number, chips: chips(),
      };
    }
    const labels = FACT_TYPES.filter((t) => keys.includes(t.key)).map((t) => t.label);
    const ok = result.passed.filter((p) => labels.some((l) => p.label.startsWith(l)));
    if (ok.length) return { kind: "topic", text: `No problem there. ${ok.map((p) => `${p.label}. ${p.detail}`).join(" ")}`, chips: chips() };
    return { kind: "topic", text: "I didn't find that stated in these documents, so I have nothing to compare.", chips: chips() };
  }

  for (const [re, id] of DOCS) {
    if (!re.test(q)) continue;
    const doc = docs.find((d) => d.id === id);
    const hits = findings.filter((f) => f.sources.some((s) => s.docId === id));
    const name = doc ? shortName(docTitle(doc)) : "document";
    return {
      kind: "doc",
      text: hits.length ? `The ${name} is involved in ${hits.length} of the ${findings.length} items:` : `The ${name} agrees with the other documents everywhere I checked.`,
      list: hits.map((f) => `${f.label}: ${f.summary.replace(/^[^:]*:\s*/, "")}`),
      show: hits[0] && hits[0].number, chips: chips(),
    };
  }

  if (/check|review|wrong|issue|problem|found|find|summar|overview|disagree|mismatch|inconsisten|what('s| is) (in|up)/.test(q)) {
    return {
      kind: "summary",
      text: findings.length ? `I found ${findings.length} places where the documents disagree, and ${result.passed.length} checks passed. Here they are in the order I'd review them:` : "The documents agree everywhere I checked.",
      list: byPriority(findings).map((f) => f.summary),
      chips: chips(),
    };
  }

  if (/^\s*(hi|hello|hey|good (morning|afternoon|evening))\b|help|what can you|who are you/.test(q)) return { ...opening(result), kind: "help" };
  return fallback();
}

function fallback() {
  return {
    kind: "fallback",
    text: "I only answer from these five documents and about how this check works, so I'd rather not guess. You could ask about deposits, occupancy dates, fees, parking, pets or leasing, or tap one of these.",
    chips: chips(),
  };
}

export function requisitionLetter(result, approval) {
  const items = byPriority(result.findings).map((f, i) => {
    const said = f.sources.map((s) => `   - ${cap(shortName(s.docTitle))}, line ${s.line}: "${s.quote}"`).join("\n");
    const law = f.authority ? `\n   - ${f.authority.note}` : "";
    return `${i + 1}. ${f.label}\n${said}${law}`;
  });
  return [
    "DRAFT FOR REVIEW BY THE RESPONSIBLE LAWYER. NOT SENT.",
    "",
    "To: Counsel for Northgate Fictional Homes Inc.",
    "Re: Maple Ridge Towers, Town of Maple Ridge: inconsistencies in the disclosure package",
    "",
    "We act for a purchaser in Maple Ridge Towers. In reviewing the disclosure package delivered to our client, we noted the following inconsistencies between the documents. Please confirm in writing which figure or term is correct in each case and provide corrected documents.",
    "",
    ...items,
    "",
    "We look forward to your reply.",
    "",
    "Yours truly,",
    "",
    approval && approval.reviewer ? approval.reviewer : "[Reviewing lawyer]",
    "[Firm name]",
  ].join("\n");
}
