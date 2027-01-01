// Grace: the guided assistant on the demo page.
// She answers only from the checker's verified result (every quote in an answer
// has already passed the word-for-word check) and from fixed, reviewed wording
// about how the tool works. She never generates facts. Deterministic and offline.
import { pickedOption, proposedLines } from "./drafts.mjs";
import { FACT_TYPES, PRIORITY, verifyFact, shortName, docTitle, canExport, precedentLine, signoffNote } from "./engine.mjs";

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
  [/resci|cooling|cancel|back out|walk away|withdraw|1\s*0\s*-?\s*day|\b7\s*-?\s*days?\b|ten.?day|seven|statut/, ["rescission_days"]],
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
const LEGAL_Q = /\b(can|could|may) (the |a |our |my )?(developer|declarant|builder|vendor|purchaser|buyer|client|corporation|board)\b|\benforce(able|ability)?\b|\brel(y|ies|ied) on\b|\blegal(ly)?\b|\b(valid|invalid|binding|void|voidable|lawful|unlawful)\b|\bprevail|\b(which|what) (one |document |figure |version )?(controls|governs|wins|applies|is (right|correct|binding))|\bentitled\b|\bliab(le|ility)\b|\bbreach\b|\b(sue|lawsuit|claim against)\b|\b(allowed|permitted) to\b|\bdo (we|i|they) have to\b|\bmaterial change\b|\bis (it|this|that) material\b/;
function topicHits(q, findings) {
  for (const [re, keys] of TOPICS) if (re.test(q)) { const hits = findings.filter((f) => keys.includes(base(f.key))); if (hits.length) return hits; }
  return [];
}
const DOCS = [
  [/disclosure/, "01-disclosure-statement"], [/declaration/, "02-declaration"], [/budget statement/, "03-budget-statement"],
  [/agreement|aps\b|purchase and sale/, "04-agreement-of-purchase-and-sale"], [/tarion|addendum/, "05-tarion-addendum"],
];

const base = (key) => key.split(":")[0];
const rank = (f) => { const i = PRIORITY.indexOf(base(f.key)); return i < 0 ? 99 : i; };
export const byPriority = (findings) => findings.slice().sort((a, b) => rank(a) - rank(b) || a.number - b.number);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const cites = (f) => f.sources.map((s) => ({ doc: cap(shortName(s.docTitle)), line: s.line, quote: s.quote, key: f.key, finding: f.number }));
const CHIPS = ["Walk me through it", "What should we fix first?", "Show me the deposit problem", "Can you make something up?", "Draft the fix list for the drafting team", "Where does our data go?"];
const chips = (except) => CHIPS.filter((c) => c !== except).slice(0, 5);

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
      ? `Hi, I'm Grace. I read the five Maple Ridge Towers documents and found ${n} places where they disagree. I'll take you through them one at a time, most important first. You make the call on each, and I'll draft the fix list for your drafting team, a note to the developer and the review memo. Ask me anything along the way, or try asking me to make something up.`
      : "Hi, I'm Grace. I read the five Maple Ridge Towers documents and they agree with each other everywhere I checked.",
    start: n > 0,
    chips: chips("Walk me through it"),
  };
}

export function ask(question, state) {
  const { result, docs, approval, mode = "hosted", decisions = {}, live = false } = state;
  const q = ` ${String(question || "").toLowerCase().replace(/[’']/g, "'")} `;
  const findings = result.findings;

  if (!q.trim()) return fallback();

  // Legal judgments are the lawyer's: whether something is enforceable, valid, allowed, which document
  // prevails, what a party may rely on or is entitled to. Grace answers none of them, not even with a hedge.
  // She shows where each document deals with the subject, word for word.
  if (LEGAL_Q.test(q)) {
    const hits = topicHits(q, findings);
    return {
      kind: "legal",
      text: `That is a legal question, so the answer is yours, not mine. ${hits.length ? "Here is where the documents deal with it, word for word:" : "I can show you where any of the five documents deals with a subject: ask me where it says something."}`,
      cites: hits.flatMap(cites), show: hits.length ? hits[0].number : undefined, chips: chips(),
    };
  }

  if (/walk (me|us) through|go through|one (at a time|by one)|start (the )?review|review (them|each|it all|everything)|let'?s (start|begin)|next item|\bnext\b|continue/.test(q)) {
    return walkStep(result, decisions);
  }

  if (/where are we|progress|status|how far|what'?s left|remaining/.test(q)) {
    const p = progress(result, decisions);
    if (!p.total) return { kind: "status", text: "Nothing to review: the documents agree.", chips: chips() };
    return p.left
      ? { kind: "status", text: `You've decided ${p.decided} of ${p.total}: ${p.raise} to fix before the package goes out, ${p.note} to note on file. ${p.left} left.`, chips: ["Next item", "Draft the fix list for the drafting team"] }
      : wrapUp(result, decisions);
  }

  if (/note to (our|the|my) client|client (note|letter|summary|update|report)|tell (our|the|my) client|explain (it |this )?to the (developer|builder|declarant|client)|(developer|builder) (note|letter|summary)|note to (the )?(developer|builder)|plain.?language/.test(q)) {
    const p = progress(result, decisions);
    return {
      kind: "client",
      text: result.findings.length
        ? `Here's a plain-language note to the developer, your client, covering ${p.decided ? `the ${p.raise} items you marked to fix` : "every item"}. I drafted it; a lawyer decides whether it goes. Copying unlocks once the report is approved.`
        : "There's nothing to tell the developer: the documents agree.",
      draft: result.findings.length ? { kind: "client", text: clientNote(result, approval, decisions) } : null,
      chips: ["Draft the fix list for the drafting team", "Walk me through it"],
    };
  }

  if (/(ready to|let'?s|i'?ll|i want to) (approve|sign)|approve (it|this|the report|now)|sign (it )?off now/.test(q)) {
    return { ...wrapUp(result, decisions), text: "Enter the reviewing lawyer's name to approve this exact report. Your fix list, client note and memo unlock once it's approved." };
  }

  if (/precedent|earlier project|past project|last project|previous project|worded (it|this|that)? ?before|how did we (word|draft|write)|birch hill|lakeshore/.test(q)) {
    const pr = result.precedent || [];
    return {
      kind: "precedent",
      text: pr.length ? `I compared this package with your two earlier projects for the same developer. On ${pr.length} items they settle which document is out of line:` : "Your earlier projects don't speak to any of the problems in this package.",
      list: pr.map((x) => `${x.label}: ${precedentLine(x)}`),
      chips: chips(),
    };
  }

  if (/defined terms?|definitions?|undefined|cross.?ref|schedules?\b|attached/.test(q)) {
    const t = (result.terms || { items: [], defined: 0 });
    return {
      kind: "terms",
      text: t.items.length ? `I checked defined terms and schedules in every document. ${t.items.length} need a look:` : "Every defined term I found is used, every capitalized term I found is defined, and every schedule referred to is attached.",
      list: t.items.map((x) => `${cap(termText(x))} (${shortName(x.docTitle)}, line ${x.line}).`),
      cites: t.items.map((x) => ({ docId: x.docId, doc: cap(shortName(x.docTitle)), line: x.line, quote: x.quote, key: "" })),
      chips: chips(),
    };
  }

  if (/checklist|house rules|firm'?s? (own )?(rules|standards|precedent)|our (rules|standards)|drafting standards|standards/.test(q)) {
    const cl = result.checklist || [];
    const bad = cl.filter((c) => c.status !== "met");
    return {
      kind: "checklist",
      text: cl.length ? `I checked the package against your firm's checklist of ${cl.length} rules. ${bad.length ? `${bad.length} ${bad.length === 1 ? "is" : "are"} not met:` : "Every rule is met."}` : "There's no firm checklist set up yet.",
      list: (bad.length ? bad : cl).map((c) => `${c.label}. ${c.detail}`),
      cites: bad.flatMap((c) => c.sources.filter((x) => !x.ok).map((x) => ({ docId: x.docId, doc: cap(shortName(x.docTitle)), line: x.line, quote: x.quote, key: "" }))),
      chips: chips(),
    };
  }

  // With a live model on, an open question that merely mentions the drafting team or a correction
  // ("which parking count should the drafting team trust?") goes to the model, not to the fix list.
  const openQuestion = state.live && (/\?\s*$/.test(q) || /^\s*(which|why|what|how|should|is|are|does|do|can|could|would|who|when|where)\b/.test(q)) && !/\b(show|open|see|draft|write|make|prepare|give me|download|send)\b/.test(q);
  if (!openQuestion && /fix list|fix.?it list|correction|drafting|letter|requisition|draft|write to|email the|reply to the|developer'?s? (lawyer|counsel|solicitor)/.test(q)) {
    const letter = requisitionLetter(result, approval, decisions);
    const p = progress(result, decisions);
    return {
      kind: "letter",
      text: findings.length
        ? `Here's the fix list for your drafting team: ${p.decided ? `the ${p.raise} items you marked to fix` : `all ${findings.length} items`}, each with the exact wording from both documents, so they can confirm the right figure and correct every document before the package goes to buyers. I drafted it; a lawyer decides whether it goes. Copying unlocks once the report is approved.`
        : "There is nothing to fix before delivery: the documents agree.",
      letter: findings.length ? letter : null,
      draft: findings.length ? { kind: "letter", text: letter } : null,
      chips: chips("Draft the fix list for the drafting team"),
    };
  }

  if (/make (something|it|stuff|things) up|invent|hallucinat|\blie\b|lying|fake|trust you|accurate|wrong answer|made.?up/.test(q)) {
    const fake = { docId: "02-declaration", key: "deposit_pct", value: 5, quote: "The Purchaser may pay a reduced deposit of 5% of the Purchase Price.", source: "model:grace-demo" };
    const r = verifyFact(fake, docs);
    return {
      kind: "trap", trapRejected: !r.ok, trapReason: r.reason,
      text: `Here is a test. I just told the checker that the declaration says: "${fake.quote}" The checker searched the declaration for those exact words and ${r.ok ? "accepted it" : `rejected it, because it ${r.reason}`}. Anything I can't quote word for word never reaches you. This is the failure behind Ko v. Li, 2025 ONSC 2965, where counsel relied on cases that did not exist.`,
      chips: chips("Can you make something up?"),
    };
  }

  if (/are you (a |an )?(real|ai|chatgpt|bot|human|person)|chatgpt|openai|which model|what model|how do you work|how does (this|it|grace) work/.test(q)) {
    return {
      kind: "about",
      text: live
        ? "I'm Grace, XIO's assistant. On this link an AI model writes my answers, and separate code checks every quote word for word against the documents before you see it; anything that doesn't match is removed. The check itself runs in your browser. In the private version, the model runs on a machine in your office and nothing leaves it. I flag and quote; I don't give legal advice."
        : mode === "server"
        ? "I'm Grace, XIO's assistant, running on this computer. A local AI model reads the documents, and every fact it proposes has to be found word for word before I use it. I flag and quote; I don't give legal advice."
        : "I'm Grace, XIO's assistant. On this page I answer from the checker's verified findings and a set of reviewed answers, so I can't say anything the documents don't support. In the private version on your own machine, a local AI model reads documents in any wording, and its reading passes the same word-for-word check.",
      chips: chips(),
    };
  }

  if (/\b(data|privacy|private|confidential\w*|cloud|internet|online|secure|security|leak\w*|upload\w*|stored)\b|where (does|do|is|are) .*\bgo\b|sent anywhere|send (it|our|my|the files)/.test(q)) {
    const text = live
      ? "On this link, your questions and these fictional documents go to XIO's demo server and to the AI model that writes my answers. Nothing is kept, and the check itself runs in your browser. For real client files, the private version runs on a machine in your office, works with the network unplugged, and nothing leaves it."
      : mode === "server"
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
      text: "I'd fix them in this order, starting with the ones a buyer's lawyer is most likely to raise: buyers' rights and money first.",
      list: ordered.slice(0, 5).map((f) => `${f.label}${PRIORITY_WHY[base(f.key)] ? `, because ${PRIORITY_WHY[base(f.key)]}` : ""}.`),
      more: ordered.length > 5 ? `The other ${ordered.length - 5} are about the building and house rules.` : "",
      show: ordered[0].number,
      chips: [`Show me the ${ordered[0].label.toLowerCase()} problem`, ...chips("What should we fix first?").slice(0, 3)],
    };
  }

  if (/revis|material change|amended|new version|compare (two |the )?versions|what changed/.test(q)) {
    return { kind: "revision", text: "I can compare a revised document with the version buyers have. I list every changed line, say which change a figure, and check all five documents again to show which disagreements the revision creates or fixes. Whether a change is material under section 74 of the Condominium Act, 1998 is the lawyer's call. In the simple view, tap Check a revised version.", chips: chips() };
  }

  if (/advice|material|should (we|i|the purchaser)|is (this|it) (ok|okay|fine|a problem|serious)|legal opinion/.test(q)) {
    return { kind: "advice", text: "That's a call for the lawyer on the file. I can show you exactly where the documents disagree and which ones affect purchaser rights or money first, but whether a difference is material is your judgment, not mine.", chips: ["What should we fix first?", "Draft the fix list for the drafting team", "Who signs off?"] };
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
    if (ok.length) return { kind: "topic", text: `The documents agree on this point. ${ok.map((p) => `${p.label}. ${p.detail}`).join(" ")}`, chips: chips() };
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


// ---- The review, start to finish ----
// The lawyer makes one call per item; Grace keeps track and builds the outputs from those calls.
export const DECISIONS = {
  raise: "Fix before the package goes out",
  note: "Note on file only",
};
const PLAIN = {
  rescission_days: "how long buyers have to cancel after receiving the disclosure statement",
  deposit_pct: "how much buyers pay in deposits before closing",
  occupancy_first: "when buyers can expect to move in",
  occupancy_outside: "the latest date for giving buyers occupancy",
  unit_fee: "the estimated monthly condo fee quoted to buyers",
  budget_total: "the building's first-year budget, which sets every owner's monthly fee",
  budget_arithmetic: "the building's first-year budget, which sets every owner's monthly fee",
  reserve_contribution: "how much goes into the reserve fund for future repairs",
  shared_facilities_pct: "the building's share of the costs under its shared facilities agreement",
  residential_units: "how many homes the building will have",
  parking_units: "how many parking spaces the building will have",
  storage_units: "how many storage lockers the building will have",
  pet_limit: "how many pets an owner can keep",
  min_lease_months: "the shortest lease an owner can grant",
};

export function progress(result, decisions = {}) {
  const keys = result.findings.map((f) => f.key);
  const raise = keys.filter((k) => decisions[k] === "raise").length;
  const note = keys.filter((k) => decisions[k] === "note").length;
  return { total: keys.length, decided: raise + note, raise, note, left: keys.length - raise - note };
}

export function nextItem(result, decisions = {}) {
  return byPriority(result.findings).find((f) => !decisions[f.key]) || null;
}

// Items that go into the outputs: the ones marked "raise", or every item if nothing has been decided yet.
function chosen(result, decisions = {}) {
  const p = progress(result, decisions);
  const all = byPriority(result.findings);
  return p.decided ? all.filter((f) => decisions[f.key] === "raise") : all;
}

export function stepFor(result, decisions = {}, key) {
  const f = result.findings.find((x) => x.key === key);
  if (!f) return walkStep(result, decisions);
  const p = progress(result, decisions);
  const i = byPriority(result.findings).indexOf(f) + 1;
  const note = [f.computed ? `Recomputing from Schedule D gives ${f.computed.display} a month, which supports the budget statement.` : "", f.authority ? f.authority.note : ""].filter(Boolean).join(" ");
  return {
    kind: "step",
    head: `Item ${i} of ${p.total}`,
    title: f.label,
    text: `Item ${i} of ${p.total}. ${explainFinding(f)}`,
    compare: f.sources.map((s) => ({ doc: cap(shortName(s.docTitle)), value: s.display || "see wording", line: s.line })),
    note, why: f.why,
    cites: cites(f), step: { key: f.key, number: f.number, rest: p.left - (decisions[f.key] ? 0 : 1) },
    chips: ["Where are we?", "Draft the note to our client"],
  };
}

export function walkStep(result, decisions = {}) {
  const f = nextItem(result, decisions);
  if (!f) return wrapUp(result, decisions);
  return stepFor(result, decisions, f.key);
}

export function wrapUp(result, decisions = {}) {
  const p = progress(result, decisions);
  return {
    kind: "wrapup",
    text: p.total
      ? `That's all ${p.total}. You marked ${p.raise} to fix before the package goes out and ${p.note} to note on file. I've drafted the fix list for your drafting team, the note to the developer and the review memo from your calls. Approve the report and they're ready to download or copy.`
      : "There's nothing to review: the documents agree.",
    approveForm: p.total > 0,
    outputs: p.total > 0,
    chips: ["Where are we?", "What should we fix first?"],
  };
}

// The firm checklist rules that are not met, when the lawyer has put them on the fix list (or not decided yet).
export function checklistOpen(result, decisions = {}) {
  if (decisions.checklist === "note") return [];
  return (result.checklist || []).filter((c) => c.status !== "met");
}
export function termsOpen(result, decisions = {}) {
  if (decisions.terms === "note") return [];
  return ((result.terms || {}).items || []);
}
export function termText(t) {
  return t.kind === "undefined" ? `“${t.term}” is used but never defined`
    : t.kind === "unused" ? `“${t.term}” is defined but never used`
    : `${t.term} is referred to but isn't attached`;
}
function termsLines(result, decisions) {
  const open = termsOpen(result, decisions);
  if (!open.length) return [];
  return [
    "",
    "Drafting check: defined terms and schedules",
    "Found by pattern; please confirm each one.",
    "",
    ...open.map((t) => `- ${cap(termText(t))}. ${cap(shortName(t.docTitle))}, line ${t.line}: "${t.quote}"\n   To correct: ${t.kind === "undefined" ? "add a definition, or use a term that is already defined." : t.kind === "unused" ? "use the term, or remove the definition." : "attach the schedule, or correct the reference."}`),
  ];
}
function checklistLines(result, decisions) {
  const open = checklistOpen(result, decisions);
  if (!open.length) return [];
  const L = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  return [
    "",
    "Firm checklist: rules not met",
    "These are the firm's own drafting rules, not disagreements between the documents.",
    "",
    ...open.map((c, i) => {
      const bad = c.sources.filter((x) => !x.ok).map((x) => `   - ${cap(shortName(x.docTitle))}, line ${x.line}: "${x.quote}"`);
      const what = c.status === "missing" ? `   - ${c.detail}` : bad.join("\n");
      const fix = c.kind === "words" ? "   To correct: add this wording, or confirm with the client that it is not needed." : "   To correct: confirm with the client, then change the figure or record why it departs from the firm's rule.";
      return `${L[i] || i + 1}. ${c.label}\n${what}\n${fix}`;
    }),
  ];
}

export function clientNote(result, approval, decisions = {}) {
  const items = chosen(result, decisions).map((f) => {
    const vals = f.sources.filter((s) => s.display).map((s) => `${s.display} in the ${shortName(s.docTitle)}`);
    const what = PLAIN[base(f.key)] || f.label.toLowerCase();
    return `- ${cap(what)}: ${vals.length > 1 ? `${vals.slice(0, -1).join(", ")} but ${vals[vals.length - 1]}` : f.summary}.`;
  });
  return [
    "DRAFT FOR REVIEW BY THE RESPONSIBLE LAWYER. NOT SENT.",
    "",
    "To: Northgate Fictional Homes Inc.",
    "Re: Maple Ridge Towers: points to confirm before the disclosure package goes to buyers",
    "",
    "We have reviewed the Maple Ridge Towers disclosure package before it is delivered to buyers. In some places the documents disagree with each other. A buyer's lawyer would likely raise each of these, so we recommend you confirm the correct terms now and we correct the documents before delivery:",
    "",
    ...items,
    ...(checklistOpen(result, decisions).length ? ["", `We also checked the package against our firm's own drafting checklist. ${checklistOpen(result, decisions).length} point${checklistOpen(result, decisions).length === 1 ? " needs" : "s need"} attention, and we will raise ${checklistOpen(result, decisions).length === 1 ? "it" : "them"} with you alongside these.`] : []),
    "",
    "Please confirm the correct figure or term for each point. Once you do, we will have every document corrected and send you the revised package to approve. We recommend holding delivery to buyers until then.",
    "",
    "Yours truly,",
    "",
    approval && approval.reviewer ? approval.reviewer : "[Reviewing lawyer]",
    "[Firm name]",
  ].join("\n");
}

// The fix list: what the developer's own drafting team needs to conform before delivery.
export function requisitionLetter(result, approval, decisions = {}) {
  const items = chosen(result, decisions).map((f, i) => {
    const said = f.sources.map((s) => `   - ${cap(shortName(s.docTitle))}, line ${s.line}: "${s.quote}"`).join("\n");
    const law = f.authority ? `\n   - ${f.authority.note}` : "";
    const docs = [...new Set(f.sources.map((s) => cap(shortName(s.docTitle))))].join(", ");
    const fix = f.authority
      ? `bring every document in line with the statute (counsel to confirm the current wording): ${docs}.`
      : `confirm the right figure with the client, then make ${f.sources.length > 1 ? "these documents agree" : "this document match"}: ${docs}.`;
    const pr = (result.precedent || []).find((x) => x.key === f.key);
    const ew = pr && pr.departs.length ? pr.earlier.find((x) => x.docId === pr.departs[0].docId) : null;
    const prec = pr ? `\n   Earlier projects: ${precedentLine(pr)}${ew ? ` Wording used in ${ew.project}, ${shortName(ew.docTitle)}, line ${ew.line}: "${ew.quote}"` : ""}` : "";
    const picked = pickedOption(f, decisions);
    const fixNow = picked ? `use ${picked.display}, the figure the lawyer chose, in: ${[...new Set([...picked.changes, ...picked.manual].map((c) => cap(shortName(c.docTitle))))].join(", ")}.` : fix;
    const drafted = proposedLines(f, decisions);
    return `${i + 1}. ${f.label}\n${said}${law}${prec}\n   To correct: ${fixNow}${drafted.length ? "\n" + drafted.join("\n") : ""}`;
  });
  return [
    "DRAFT FOR REVIEW BY THE RESPONSIBLE LAWYER. NOT SENT.",
    "",
    "To: Drafting team, Maple Ridge Towers file",
    "Re: Maple Ridge Towers, Town of Maple Ridge: corrections before the disclosure package is delivered",
    "",
    "Before the disclosure package goes to buyers, the documents below need to agree. Any buyer's lawyer reviewing the package will compare these same passages. For each item, the exact wording from each document is quoted with its line number.",
    "",
    ...items,
    ...checklistLines(result, decisions),
    ...termsLines(result, decisions),
    "",
    "Please send the corrected documents back for review before anything is delivered.",
    "",
    approval && approval.reviewer ? approval.reviewer : "[Reviewing lawyer]",
    ...(approval ? [`${approval.preparedBy ? `Prepared by ${approval.preparedBy}; approved` : "Approved"} by ${approval.reviewer}.${approval.method ? " " + signoffNote(approval) : ""}`] : []),
  ].join("\n");
}

// The revised-version comparison as a change list for the file (the Harvey idea, written out).
// calls: { [changeIndex]: "material" | "not" } — the lawyer's call on each change.
// Kinds of change the firm reviews for materiality under s. 74. A firm setting: these are the demo's sample.
// Grace marks a change that touches one; whether it is material stays the lawyer's call.
export const MATERIAL_WATCH = [
  [/common expense|reserve|budget|per month|monthly/i, "common expenses or the budget"],
  [/occupancy/i, "an occupancy date"],
  [/amenit|pool|fitness|rooftop|party room|guest suite|concierge|terrace|lounge/i, "amenities"],
  [/shared facilit/i, "shared facilities"],
  [/residential units|parking|storage units|storeys|lockers?/i, "units, parking or storage"],
  [/\bpets?\b|leas(e|ed|ing)|rental|short-term/i, "use or leasing restrictions"],
  [/deposit/i, "deposits"],
];
export function watchFor(x) {
  const t = [...(x.figures || []).map((f) => f.label), x.before ? x.before.text : "", x.after ? x.after.text : ""].join(" ");
  const hit = MATERIAL_WATCH.find(([re]) => re.test(t));
  return hit ? hit[1] : null;
}
// A draft notice to purchasers listing the changes the lawyer marked material (or every change, if none is marked yet).
export function amendmentNotice(res, calls = {}, approval = null) {
  const marked = res.changes.map((x, i) => [x, i]).filter(([, i]) => calls[i] === "material");
  const list = marked.length ? marked : res.changes.map((x, i) => [x, i]);
  const q = (t) => `"${String(t).replace(/\s+/g, " ").trim()}"`;
  const items = list.map(([x], n) => {
    const name = x.figures.length ? x.figures.map((f) => f.label).join("; ") : CHANGE_KIND[x.kind];
    return [`${n + 1}. ${name}`, x.before ? `   Before: ${q(x.before.text)}` : "   Before: (not in the earlier version)", x.after ? `   Now: ${q(x.after.text)}` : "   Now: (removed)"].join("\n");
  });
  return [
    "DRAFT FOR REVIEW BY THE RESPONSIBLE LAWYER. NOT SENT.",
    "",
    "To: Purchasers of units in Maple Ridge Towers",
    `Re: Amendment to the ${shortName(res.docTitle)}`,
    "",
    `Northgate Fictional Homes Inc. has amended the ${shortName(res.docTitle)} for Maple Ridge Towers. ${marked.length ? `The ${marked.length === 1 ? "change" : `${marked.length} changes`} listed below ${marked.length === 1 ? "is" : "are"} quoted as the wording read before and as it reads now.` : "Every change is listed below, quoted as the wording read before and as it reads now."}`,
    "",
    ...items,
    "",
    marked.length ? "" : "No change has been marked material yet. This draft lists every change so none is missed.",
    "[Counsel to confirm whether any change is material and, if so, to add the statement of the purchaser's rights and the delivery details that the Condominium Act, 1998 requires.]",
    "",
    approval && approval.reviewer ? `Reviewed by ${approval.reviewer}.` : "[Reviewing lawyer]",
  ].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");
}
export const CHANGE_KIND = { figure: "Figure changed", wording: "Wording changed", added: "New sentence", removed: "Sentence removed" };
export function changeName(x) {
  if (x.figures.length) return x.figures.map((f) => `${f.label}: ${f.before} → ${f.after}`).join("; ");
  const t = (x.after || x.before).text.replace(/\s+/g, " ").trim();
  return `${CHANGE_KIND[x.kind]}: ${t.length > 70 ? t.slice(0, 67).replace(/\s+\S*$/, "") + "…" : t}`;
}
// "page 3" for a line of text read from a PDF (pages = the first line index of each page), else "line 12".
export function pageOrLine(pages, line) {
  if (!pages || !pages.length) return `line ${line}`;
  let p = 0; while (p + 1 < pages.length && pages[p + 1] <= line - 1) p++;
  return `page ${p + 1}`;
}
export function changeList(res, { approval = null, used = false, fileName = "", calls = {} } = {}) {
  const ch = res.changes, short = shortName(res.docTitle);
  const callOf = (i) => (calls[i] === "material" ? "Material" : calls[i] === "not" ? "Not material" : "Not decided");
  const n = (k) => ch.filter((x) => x.kind === k).length;
  const parts = [[n("figure"), "change a figure", "changes a figure"], [n("wording"), "change wording only", "changes wording only"], [n("added"), "are new sentences", "is a new sentence"], [n("removed"), "are removed sentences", "is a removed sentence"]].filter((x) => x[0]).map((x) => `${x[0]} ${x[0] === 1 ? x[2] : x[1]}`);
  const mat = ch.map((x, i) => [x, i]).filter(([, i]) => calls[i] === "material");
  const notMat = ch.filter((_, i) => calls[i] === "not").length;
  const L = [];
  L.push(`# Change list: ${short.charAt(0).toUpperCase() + short.slice(1)}`);
  L.push("Re: Maple Ridge Towers, Northgate Fictional Homes Inc. (fictional demonstration)");
  L.push("To: File, and the drafting team");
  L.push("");
  L.push(`Compared: the current ${short} with ${fileName ? `the revised file ${fileName}` : "the sample revised version"}.`);
  L.push(approval ? `Prepared by Grace from the report ${approval.preparedBy ? `prepared by ${approval.preparedBy} and ` : ""}approved by ${approval.reviewer} on ${String(approval.ts).slice(0, 16).replace("T", " ")} UTC. Report fingerprint ${approval.reportHash}.${approval.method ? " " + signoffNote(approval) : ""}` : "DRAFT FOR REVIEW: NOT YET APPROVED");
  L.push(`Revised version used in the review: ${used ? "yes, and the whole package was checked again" : "not yet"}.`);
  L.push("");
  L.push("## Summary");
  L.push(ch.length ? `**${ch.length} change${ch.length === 1 ? "" : "s"}:** ${parts.join(", ")}.` : "**No changes.** The two versions say the same thing.");
  if (ch.length) L.push(`Lawyer's calls: ${mat.length} material, ${notMat} not material, ${ch.length - mat.length - notMat} not decided.`);
  const fx = [
    ...res.created.map((f) => `- **Creates a new disagreement:** ${f.summary}`),
    ...res.fixed.map((f) => `- **Fixes a disagreement:** ${f.label} now agrees.`),
    ...res.altered.map((f) => `- **Changes a disagreement:** ${f.summary}`),
    ...res.checklist.map((x) => `- **Firm checklist:** ${x.label} is now ${x.after === "met" ? "met" : x.after === "missing" ? "missing" : "not met"}.`),
  ];
  if (ch.length) {
    L.push("");
    L.push("## What it does to the package");
    L.push(...(fx.length ? fx : ["- No disagreement with the other documents changes."]));
    L.push(`Places that disagree across the five documents: ${res.before} before, ${res.after} with the revision.`);
    L.push("");
    L.push("## Every change");
    ch.forEach((x, i) => {
      L.push(`${i + 1}. ${changeName(x)}`);
      if (x.figures.length) L.push(`  - ${CHANGE_KIND[x.kind]}`);
      if (x.before) L.push(`  - Before, line ${x.before.line}: “${x.before.text}”`);
      if (x.after) L.push(`  - Revised, ${pageOrLine(res.pagesAfter, x.after.line)}: “${x.after.text}”`);
      L.push(`  - Lawyer's call: **${callOf(i)}**`);
    });
    L.push("");
    L.push("## Changes marked material");
    L.push(...(mat.length ? mat.map(([x, i]) => `- ${i + 1}. ${changeName(x)}`) : ["- None marked material yet."]));
  }
  L.push("");
  L.push("Whether a change is material is the lawyer's call. Grace lists every change, including wording that changes no figure, so that none is missed. Every quote above is copied from the two versions, line for line.");
  L.push("Fictional demonstration data. Prepared by Grace (XIO AI) for review by the responsible lawyer.");
  return L.join("\n");
}
