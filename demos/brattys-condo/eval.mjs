// Proves the demo before anyone sees it.
//   node eval.mjs                      reference reader (no model needed)
//   node eval.mjs --model qwen3.8:27b  the local model on this machine
import { readFileSync } from "node:fs";
import { loadPackage } from "./engine/load.mjs";
import { fdClosings, fdConflicts, fdInbox, fdClosingDay, fdNorm } from "./engine/firmdesk.mjs";
import { runCheck, appendAudit, verifyAudit, reportHash, canExport, verifyFact } from "./engine/engine.mjs";

const args = process.argv.slice(2);
const modelArg = args.includes("--model") ? args[args.indexOf("--model") + 1] : null;
const key = JSON.parse(readFileSync(new URL("./answer-key.json", import.meta.url)));
const dirty = loadPackage(new URL("./docs/maple-ridge", import.meta.url).pathname);
const clean = loadPackage(new URL("./docs/maple-ridge-clean", import.meta.url).pathname);

let failures = 0;
const check = (ok, label, detail = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
};

async function read(docs) {
  if (!modelArg) return undefined; // reference reader
  const { extractWithModel } = await import("./engine/llm-extract.mjs");
  return extractWithModel(docs, { model: modelArg });
}

console.log(`Reader: ${modelArg ? `local model ${modelArg}` : "reference (no model)"}\n`);

// 1. Planted package: every planted inconsistency found, nothing extra.
const t0 = Date.now();
const r = runCheck(dirty, await read(dirty));
const seconds = ((Date.now() - t0) / 1000).toFixed(1);
const found = new Set(r.findings.map((f) => f.key));
const missed = key.planted.filter((p) => !found.has(p.key));
const extra = r.findings.filter((f) => !key.planted.some((p) => p.key === f.key));
check(missed.length === 0, `Caught ${key.planted.length - missed.length}/${key.planted.length} planted inconsistencies`, missed.map((m) => m.key).join(", "));
check(extra.length === 0, "No findings beyond the planted ones", extra.map((e) => e.key).join(", "));
for (const p of key.planted) {
  const f = r.findings.find((x) => x.key === p.key);
  if (!f) continue;
  const docs = new Set(f.sources.map((s) => s.docId));
  check(p.docs.every((d) => docs.has(d)), `  #${f.number} ${f.label}: points to ${p.docs.length} documents`);
}
const allQuotes = r.findings.flatMap((f) => f.sources);
check(allQuotes.every((s) => dirty.find((d) => d.id === s.docId).text.includes(s.quote)), `All ${allQuotes.length} quoted passages appear word for word in their documents`);
console.log(`      ${r.factsRead} facts read, ${r.factsAccepted} accepted, ${r.rejected.length} rejected by the quote check, ${seconds}s`);
for (const x of r.rejected) console.log(`      rejected: ${x.fact.key} in ${x.fact.docId}: ${x.reason}`);

// 2. Corrected package: no false alarms.
const rc = runCheck(clean, await read(clean));
check(rc.findings.length === 0, "Corrected package produces zero findings", rc.findings.map((f) => f.key).join(", "));

// 3. One mistake at a time: each planted line alone, in an otherwise correct package.
if (!modelArg) {
  let single = 0;
  for (const cd of clean) {
    const dd = dirty.find((d) => d.id === cd.id);
    const cl = cd.text.split("\n"); const dl = dd.text.split("\n");
    cl.forEach((line, i) => {
      if (line === dl[i]) return;
      const mutated = clean.map((d) => d.id === cd.id ? { ...d, text: cl.map((l, j) => (j === i ? dl[i] : l)).join("\n") } : d);
      const m = runCheck(mutated);
      if (m.findings.length === 1) single++;
      else check(false, `Single change at ${cd.id} line ${i + 1} gave ${m.findings.length} findings`);
    });
  }
  check(single === 12, `Each of the 12 errors is caught on its own when it is the only error (${single}/12)`);
}

// 4. The model cannot slip in an invented fact.
const traps = [
  { label: "an invented quote", fact: { docId: "02-declaration", key: "residential_units", value: 300, quote: "1.1 The property is divided into 300 residential units, as shown in the description." } },
  { label: "a real quote with the wrong number", fact: { docId: "02-declaration", key: "residential_units", value: 212, quote: "1.1 The property is divided into 214 residential units, as shown in the description." } },
  { label: "a document that does not exist", fact: { docId: "99-side-letter", key: "deposit_pct", value: 5, quote: "The Purchaser shall pay deposits totalling 5% of the Purchase Price." } },
  { label: "a quote that does not state the fact", fact: { docId: "05-tarion-addendum", key: "deposit_pct", value: 15, quote: "The Outside Occupancy Date is September 1, 2031." } },
];
for (const t of traps) check(!verifyFact(t.fact, dirty).ok, `Rejects ${t.label}`, verifyFact(t.fact, dirty).reason);
const poisoned = runCheck(clean, [...(await read(clean)) ?? (await import("./engine/engine.mjs")).extractReference(clean), ...traps.map((t) => t.fact)]);
check(poisoned.findings.length === 0 && poisoned.rejected.length >= traps.length, "Invented facts mixed into a clean package change nothing");

// 5. Sign-off is bound to the exact report.
const approval = { reviewer: "Test Reviewer", ts: new Date().toISOString(), reportHash: reportHash(r) };
check(canExport(r, approval), "Export allowed once the current report is approved");
const edited = dirty.map((d) => d.id === "02-declaration" ? { ...d, text: d.text.replace("214 residential", "212 residential") } : d);
check(!canExport(runCheck(edited), approval), "Editing a document after approval blocks export until it is approved again");

// 6. The audit log shows tampering.
const log = [];
appendAudit(log, "check.run", { findings: r.findings.length });
appendAudit(log, "report.approved", { reviewer: "Test Reviewer", reportHash: approval.reportHash });
appendAudit(log, "memo.exported", {});
check(verifyAudit(log).ok, "Audit log verifies intact");
log[1].data.reviewer = "Someone Else";
check(!verifyAudit(log).ok && verifyAudit(log).brokenAt === 2, "Changing an old audit entry is detected", `broken at entry ${verifyAudit(log).brokenAt}`);

// Grace: every quote she shows is word for word, she refuses to guess, and the trap is rejected.
{
  const { ask, opening } = await import("./engine/grace.mjs");
  const st = { result: r, docs: dirty, approval: null, mode: "hosted" };
  const qs = ["What should we fix first?", "Show me the deposit problem", "unit 1204 fees", "pets", "leasing", "occupancy date", "reserve fund", "parking", "storage lockers", "shared facilities", "rescission", "budget"];
  const answers = qs.map((q) => ask(q, st));
  const cites = answers.flatMap((a) => a.cites || []);
  const verbatim = cites.every((c) => dirty.some((d) => d.text.includes(c.quote)));
  check(answers.every((a) => a.kind !== "fallback"), "Grace answers every document question", qs.filter((q, i) => answers[i].kind === "fallback").join(", "));
  check(cites.length > 0 && verbatim, `Every quote Grace shows is word for word (${cites.length} quotes)`);
  check(ask("what's the weather in Vaughan", st).kind === "fallback" && ask("who will win the election", st).kind === "fallback", "Grace declines questions outside the documents");
  check(ask("Can you make something up?", st).trapRejected === true, "Grace's invented fact is rejected by the checker");
  const letter = ask("draft the letter to the developer's lawyer", st);
  check(letter.draft && letter.draft.kind === "letter" && r.findings.every((f) => letter.letter.includes(f.label)) && /^DRAFT/.test(letter.letter), "Draft letter lists every finding and is marked as a draft");
  // The guided review: one call per item, outputs follow the calls.
  const { walkStep, progress, requisitionLetter, clientNote } = await import("./engine/grace.mjs");
  const calls = {};
  let step = walkStep(r, calls), seen = [];
  while (step.kind === "step") { seen.push(step.step.key); calls[step.step.key] = ["pet_limit", "min_lease_months", "storage_units"].includes(step.step.key) ? "note" : "raise"; step = walkStep(r, calls); }
  check(seen.length === r.findings.length && new Set(seen).size === seen.length && seen[0] === "rescission_days", `Walk-through visits each of the ${seen.length} items once, rescission first`);
  check(step.kind === "wrapup" && /9 to fix before the package goes out/.test(step.text) && /3 to note/.test(step.text), "Wrap-up counts the lawyer's calls", step.text.slice(0, 80));
  const lt = requisitionLetter(r, null, calls), cn = clientNote(r, null, calls);
  check(/^To: Northgate Fictional Homes Inc\./m.test(cn) && /before the disclosure package goes to buyers/.test(cn) && !/your purchase/i.test(cn), "Client note is addressed to the developer");
  const fl = ask("draft the fix list for the drafting team", st);
  check(fl.kind === "letter" && /Drafting team/.test(fl.letter) && /before the disclosure package is delivered/.test(fl.letter) && !/We act for a purchaser/.test(fl.letter), "Fix list is written for the developer's drafting team, not a purchaser");
  check(/To correct: confirm the right figure/.test(fl.letter) && /To correct: bring every document in line with the statute/.test(fl.letter), "Fix list says what to correct on each item");
  check(!/Pet limit/.test(lt) && /Total deposits/.test(lt) && (lt.match(/^\d+\. /gm) || []).length === 9, "Letter carries only the items marked to raise");
  check(!/pets you can keep/.test(cn) && /monthly condo fee/.test(cn) && /^DRAFT/.test(cn), "Client note is plain language and follows the calls");
  check(progress(r, calls).left === 0, "Nothing left after the walk-through");
  check(/12 places/.test(opening(r).text), "Grace's opening matches the report");
  // The firm checklist
  const cl = r.checklist || [];
  check(cl.length === 7 && cl.filter((c) => c.status !== "met").length === 4, "Firm checklist: 4 of the 7 sample rules not met", cl.map((c) => c.status).join(","));
  check(cl.every((c) => c.sources.every((q) => { const d = dirty.find((x) => x.id === q.docId); return d && d.text.split("\n")[q.line - 1].trim() === q.quote; })), "Every checklist quote is the exact line it cites");
  check(cl.some((c) => c.status === "missing" && /held in trust/.test(c.label)), "A required phrase that is absent is reported missing");
  check(/Firm checklist: rules not met/.test(requisitionLetter(r, null, { ...calls })) && !/Firm checklist/.test(requisitionLetter(r, null, { ...calls, checklist: "note" })), "Checklist goes on the fix list unless the lawyer notes it on file");
  const r2 = runCheck(dirty, undefined, cl.length ? [{ id: "x", kind: "value", fact: "rescission_days", op: "=", n: 7 }] : []);
  check(r2.checklist.length === 1 && r2.checklist[0].status === "not_met" && reportHash(r2) !== reportHash(r), "A changed checklist re-checks and changes the report fingerprint");
  const { rulesFile, readRulesFile, SAMPLE_CHECKLIST } = await import("./engine/engine.mjs");
  const edited = SAMPLE_CHECKLIST.map((x) => (x.id === "r3" ? { ...x, n: 9 } : x)).concat([{ id: "u1", kind: "words", doc: "04-agreement-of-purchase-and-sale", words: "Purchase Price" }]);
  const back = readRulesFile(rulesFile(edited, dirty), dirty);
  check(back.ok && back.rules.length === 8 && back.rules[2].n === 9 && back.rules[7].words === "Purchase Price", "A saved checklist file opens back to the same rules");
  check(!readRulesFile("not json", dirty).ok && !readRulesFile(JSON.stringify({ kind: "something-else", rules: [] }), dirty).ok, "A file that isn't a saved checklist is refused");
  const tampered = JSON.parse(rulesFile(edited, dirty)); tampered.rules[0].fact = "constructor";
  const tampered2 = JSON.parse(rulesFile(edited, dirty)); tampered2.rules[1].op = "constructor";
  check(!readRulesFile(JSON.stringify(tampered), dirty).ok && !readRulesFile(JSON.stringify(tampered2), dirty).ok, "A checklist file with an unknown figure or comparison is refused");
  check(!readRulesFile(JSON.stringify({ kind: "grace-firm-checklist", rules: [{ kind: "words", doc: "99-other", words: "x" }] }), dirty).ok, "A checklist file naming a document outside the package is refused");
  const ti = (r.terms || {}).items || [];
  check(ti.map((t) => `${t.kind}:${t.term}`).join("|") === "undefined:Balance Due on Closing|schedule:Schedule F|unused:Interim Occupancy Fee", "Defined terms: one undefined term, one missing schedule, one unused definition", ti.map((t) => t.term).join(", "));
  check(ti.every((t) => dirty.find((d) => d.id === t.docId).text.split("\n")[t.line - 1].trim() === t.quote), "Every defined-terms quote is the exact line it cites");
  check(/Drafting check: defined terms and schedules/.test(requisitionLetter(r, null, {})) && !/Drafting check/.test(requisitionLetter(r, null, { terms: "note" })), "Defined-terms items go on the fix list unless noted on file");
  const { precedentCompare, precedentLine, precedentSources } = await import("./engine/engine.mjs");
  const { loadPrecedents } = await import("./engine/load.mjs");
  const lib = loadPrecedents(new URL("./docs/precedents", import.meta.url).pathname);
  const ps = precedentSources(lib);
  check(ps.length === 20 && ps.every((x) => lib.find((p) => p.project === x.project).docs.find((d) => d.id === x.docId).text.split("\n")[x.line - 1].trim() === x.quote), "Earlier-project wording: 20 clauses read, each the exact line it cites");
  r.precedent = precedentCompare(r, lib);
  const pmap = Object.fromEntries(r.precedent.map((x) => [x.key, x.departs.map((d) => d.docId).join()]));
  check(r.precedent.length === 4 && pmap.rescission_days === "04-agreement-of-purchase-and-sale" && pmap.deposit_pct === "04-agreement-of-purchase-and-sale" && pmap.pet_limit === "02-declaration" && pmap.min_lease_months === "02-declaration", "Earlier projects settle which document departs on 4 items", JSON.stringify(pmap));
  check(/Birch Hill Residences \(2023\) and Lakeshore Commons \(2025\) both said 10 days, so the agreement of purchase and sale is the one that departs/.test(precedentLine(r.precedent.find((x) => x.key === "rescission_days"))), "Precedent line names both projects and the departing document");
  check(/Earlier projects: .*Wording used in Lakeshore Commons, agreement of purchase and sale, line 13/.test(requisitionLetter(r, null, {})), "Fix list carries the earlier wording for the departing document");
  delete r.precedent;
  const { compareVersions } = await import("./engine/engine.mjs");
  const revised = readFileSync(new URL("./docs/revisions/01-disclosure-statement-revised.md", import.meta.url), "utf8");
  const cv = compareVersions(dirty, "01-disclosure-statement", revised);
  check(cv.changes.length === 8 && cv.changes.filter((c) => c.kind === "figure").length === 4 && cv.changes.filter((c) => c.kind === "wording").length === 3 && cv.changes.filter((c) => c.kind === "removed").length === 1, "Revised statement: all 8 changes found (4 figures, 3 wording, 1 removed sentence)", cv.changes.map((c) => c.kind).join(","));
  check(cv.created.map((f) => f.key).join() === "visitor_parking" && cv.fixed.map((f) => f.key).join() === "unit_fee:1204" && cv.altered.map((f) => f.key).join() === "occupancy_first", "Revision effects: creates visitor parking, fixes the unit fee, changes the occupancy date");
  check(compareVersions(dirty, "01-disclosure-statement", dirty[0].text).changes.length === 0, "An unchanged document shows no changes");
  const { changeList } = await import("./engine/grace.mjs");
  const draftList = changeList(cv, { calls: { 1: "material", 3: "not" } });
  check(/^DRAFT FOR REVIEW/m.test(draftList) && /1 material, 1 not material, 6 not decided/.test(draftList), "Change list: unapproved list is marked draft and counts the lawyer's calls");
  const quotesOk = cv.changes.every((c) => [c.before, c.after].filter(Boolean).every((side) => draftList.includes(`line ${side.line}: “${side.text}”`)));
  const clVerbatim = cv.changes.every((c) => (!c.before || dirty[0].text.split("\n")[c.before.line - 1].includes(c.before.text)) && (!c.after || revised.split("\n")[c.after.line - 1].includes(c.after.text)));
  check(quotesOk && clVerbatim, "Change list: every before and after quote is copied word for word from its line");
  const signed = changeList(cv, { approval: { reviewer: "Margaret Hall", ts: "2026-12-20T03:00:00Z", reportHash: "abc" }, used: true, calls: { 1: "material" } });
  check(!/DRAFT FOR REVIEW/.test(signed) && /approved by Margaret Hall/.test(signed) && /used in the review: yes/.test(signed) && /- 2\. Visitor parking spaces: 24 → 18/.test(signed), "Change list: approved list names the approver and lists the material change");
}

// Blind test: random mistakes hidden in the clean copy are all caught, with no false alarms.
{
  const { plantMistakes, scoreBlind, blindCandidates } = await import("./engine/engine.mjs");
  let misses = 0, falseAlarms = 0, runs = 0, edits = 0;
  for (let seed = 1; seed <= 300; seed++) for (const n of [1, 3, 5]) {
    const b = plantMistakes(clean, n, seed); const r = runCheck(b.docs); const sc = scoreBlind(b.planted, r); runs++;
    misses += sc.total - sc.caught; falseAlarms += sc.extra.length;
    edits += b.docs.reduce((a, d, i) => a + d.text.split("\n").filter((x, j) => x !== clean[i].text.split("\n")[j]).length, 0) !== b.planted.length ? 1 : 0;
  }
  check(misses === 0 && falseAlarms === 0, `Blind test: ${runs} random runs, every hidden mistake caught, no false alarms`, `${misses} missed, ${falseAlarms} false alarms`);
  check(edits === 0, "Blind test: each hidden mistake changes exactly one line");
  const a = plantMistakes(clean, 3, 7), bb = plantMistakes(clean, 3, 7);
  check(JSON.stringify(a.planted) === JSON.stringify(bb.planted) && new Set(blindCandidates(clean).map((c) => c.key)).size >= 13, "Blind test: same seed, same mistakes; 13 kinds of figure can be hidden");
}

// Usual real-world wording, read from one of the user's own documents on its own.
{
  const { readOwnDocument } = await import("./engine/engine.mjs");
  const real = [
    "DISCLOSURE STATEMENT",
    "The Condominium shall consist of two hundred and twelve (212) Residential Dwelling Units in a 28-storey tower.",
    "The First Tentative Occupancy Date shall be the 1st day of September, 2028.",
    "The Outside Occupancy Date is 2029-09-01.",
    "Total budgeted common expenses: $1,804,600",
    "The reserve fund contribution is $165,000.",
    "The Purchaser shall pay deposits aggregating 15% of the Purchase Price.",
    "A statutory cooling-off period of ten (10) days applies.",
    "For greater certainty, the project contains 214 residential units.",
  ].join("\n");
  const o = readOwnDocument(real, "tower.txt");
  const got = Object.fromEntries(o.found.map((g) => [g.key, g.items.map((x) => `${x.display}@${x.line}`).join(",")]));
  check(got.residential_units === "212@2,214@9" && got.storeys === "28@2" && got.occupancy_first === "September 1, 2028@3" && got.occupancy_outside === "September 1, 2029@4" && got.budget_total === "$1,804,600@5" && got.reserve_contribution === "$165,000@6" && got.deposit_pct === "15%@7" && got.rescission_days === "10 days@8", "Own document: figures in usual real-world wording are read, with the file's own line numbers", JSON.stringify(got));
  check(o.findings.length === 1 && o.findings[0].key === "residential_units" && o.missing.includes("Number of parking units"), "Own document: a figure stated two ways is flagged; what wasn't found is listed as not checked");
}

// Key dates and the record of AI use.
{
  const { keyDates, icsFile } = await import("./engine/dates.mjs");
  const { aiUseRecord, recordText } = await import("./engine/record.mjs");
  const kd = keyDates(loadPackage(new URL("./docs/maple-ridge", import.meta.url).pathname));
  const byId = Object.fromEntries(kd.items.map((x) => [x.id, x.date]));
  check(byId["ftod-notice"] === "2028-06-03" && byId["ood-terminate"] === "2031-10-01", "Key dates: notice deadline 90 days before the addendum's date; buyers' window 30 days after the outside date", JSON.stringify(byId));
  check(kd.warnings.length === 1 && /June 1, 2028/.test(kd.warnings[0].text) && /March 3, 2028/.test(kd.warnings[0].text), "Key dates: the disclosure statement's different date and its earlier deadline are flagged");
  const ics = icsFile(kd, { now: "2026-12-23T00:00:00.000Z" });
  check((ics.match(/BEGIN:VEVENT/g) || []).length === 4 && ics.split("\r\n").every((l) => l.length <= 75), "Key dates: calendar file has 4 entries and standard line folding");
  const clean = keyDates(loadPackage(new URL("./docs/maple-ridge-clean", import.meta.url).pathname));
  check(clean.warnings.length === 0, "Key dates: the corrected package has no date disagreements");
  const res = runCheck(loadPackage(new URL("./docs/maple-ridge", import.meta.url).pathname));
  const rec = recordText(aiUseRecord({ result: res, approval: null, audit: { ok: true, entries: 3 } }));
  check(/Not yet signed off/.test(rec) && /nothing left the browser/.test(rec) && /confirmed by counsel/.test(rec), "AI-use record: says when it isn't signed off, where documents went, and to confirm section numbers");
}

// Directly labelled residential-unit counts are accepted; qualifications are not.
{
  const { readOwnDocument } = await import("./engine/engine.mjs");
  const text = [
    "The number of residential units is 212.",
    "Number of residential units: 214",
    "The number of residential units is not 215.",
    "The number of residential units is 200 to 220.",
    "Maximum number of residential units: 300",
  ].join("\n");
  const own = readOwnDocument(text, "counts.txt");
  const figures = own.found.find((g) => g.key === "residential_units");
  check(figures?.items.map((i) => i.display).join(",") === "212,214" && own.findings.some((f) => f.key === "residential_units"), "Own document: direct unit-count statements verified; negations, ranges and maximums ignored");
}

// The AI reader in any wording: a figure the fixed patterns can't read is accepted only when its quote is
// word for word in the document, the figure is written in that quote, and it sits next to the word it describes.
{
  const { verifyFact } = await import("./engine/engine.mjs");
  const t = ["X", "The building will contain two hundred and twelve homes on 28 floors.", "Purchasers may cancel within ten (10) days of receipt.", "Buyers pay a total deposit of 15 per cent of the price.", "The total budgeted common expenses come to $1,804,600 for the first year.", "Each owner may keep two pets in a suite of 3 rooms."].join("\n");
  const doc = [{ id: "d", text: t }], line = (n) => t.split("\n")[n - 1];
  const v = (key, value, n) => verifyFact({ docId: "d", key, value, quote: line(n), source: "model:test" }, doc).ok;
  check(v("residential_units", 212, 2) && v("storeys", 28, 2) && v("rescission_days", 10, 3) && v("deposit_pct", 15, 4) && v("budget_total", 1804600, 5) && v("pet_limit", 2, 6), "AI reader: figures in unusual wording are accepted when quote and figure are word for word");
  check(!v("residential_units", 28, 2) && !v("storeys", 212, 2) && !v("rescission_days", 7, 3) && !v("deposit_pct", 1, 4) && !v("budget_total", 1804, 5) && !v("pet_limit", 3, 6), "AI reader: a figure attached to the wrong thing, or not in the quote, is thrown out");
  check(!verifyFact({ docId: "d", key: "storeys", value: 30, quote: "The building has 30 floors.", source: "model:test" }, doc).ok, "AI reader: a quote that isn't in the document is thrown out");
  check(!verifyFact({ docId: "d", key: "residential_units", value: 212, quote: line(2) }, doc).ok, "AI reader: the looser check applies only to the AI's proposals, never to the built-in reader");
}

// Device-key sign-off: signatures from a software authenticator that speaks WebAuthn.
{
  const S = await import("./engine/signoff.mjs");
  const { makeAuthenticator } = await import("./scripts/test-authenticator.mjs");
  const origin = "https://grace-condo-review.up.railway.app", rpId = "grace-condo-review.up.railway.app";
  const A = makeAuthenticator({ origin, rpId });
  const reg = await A.create({ publicKey: { challenge: new Uint8Array(32), user: { name: "Margaret Hall", id: new Uint8Array(8) } } });
  const stmt = S.signoffStatement({ role: "approver", name: "Margaret Hall", reportHash: "ab".repeat(32), decisions: '{"a":"raise"}' });
  const g = await A.get({ publicKey: { challenge: S.signoffChallenge(stmt), allowCredentials: [{ id: S.unb64u(reg.id) }] } });
  const sig = { spki: S.b64u(reg.response.getPublicKey()), alg: -7, clientDataJSON: S.b64u(g.response.clientDataJSON), authenticatorData: S.b64u(g.response.authenticatorData), signature: S.b64u(g.response.signature) };
  check((await S.checkSignature(sig, stmt, { origin, rpId })).ok, "Sign-off: a device-key signature over the report checks out");
  const moved = S.signoffStatement({ role: "approver", name: "Margaret Hall", reportHash: "ab".repeat(32), decisions: '{"a":"note"}' });
  check(!(await S.checkSignature(sig, moved, { origin, rpId })).ok, "Sign-off: a changed call breaks the signature");
  check(!(await S.checkSignature(sig, S.signoffStatement({ role: "approver", name: "Daniel Okafor", reportHash: "ab".repeat(32), decisions: '{"a":"raise"}' }), { origin, rpId })).ok, "Sign-off: the signature can't be reused under another name");
  check(!(await S.checkSignature(sig, stmt, { origin: "https://example.com", rpId })).ok, "Sign-off: a signature made on another site is refused");
}

// Plain reader: a disclosure statement in wording the fixed patterns were not written for.
{
  const { readOwnDocument: rod } = await import("./engine/engine.mjs");
  const fs = await import("node:fs");
  const got = (r) => Object.fromEntries(r.found.map((x) => [x.key, x.items.map((i) => i.display).join("/")]));
  const hl = got(rod(fs.readFileSync(new URL("./docs/own-test/harbour-lane-disclosure.txt", import.meta.url), "utf8"), "Harbour Lane"));
  const want = { residential_units: "184", parking_units: "120", storage_units: "96", storeys: "22", budget_total: "$1,250,400", reserve_contribution: "$131,300", occupancy_first: "March 1, 2029", deposit_pct: "15%", rescission_days: "10 days", pet_limit: "2", min_lease_months: "12 months", unit_fee: "$588.20 (Unit 905)" };
  const miss = Object.entries(want).filter(([k, v]) => hl[k] !== v);
  check(!miss.length && Object.keys(hl).length === Object.keys(want).length, "Plain reader: all 12 figures in unfamiliar wording are found, and nothing else", miss.map(([k, v]) => `${k}: wanted ${v}, got ${hl[k]}`).join("; "));
  const tr = rod(fs.readFileSync(new URL("./docs/own-test/cedar-gate-traps.txt", import.meta.url), "utf8"), "Cedar Gate");
  const t = got(tr);
  check(t.parking_units === "180" && !t.visitor_parking && t.occupancy_outside === "June 1, 2031" && !t.occupancy_first && t.rescission_days === "10 days" && !t.pet_limit, "Plain reader: section numbers, rates per suite, cats and extensions are not read as figures", JSON.stringify(t));
  check(tr.findings.length === 1 && tr.findings[0].key === "residential_units", "Plain reader: the one real mismatch (240 vs 242 units) is the only finding");
}

// ---------- firm desk: closings, conflicts, mail (made up) ----------
{
  console.log("\nFirm desk");
  for (const when of ["2027-01-01T12:00:00Z", "2027-01-29T12:00:00Z", "2027-01-30T12:00:00Z", "2027-02-15T12:00:00Z", "2027-05-31T12:00:00Z"]) {
    const now = new Date(when), c = fdClosings(now), day = c.day;
    const bad = Object.fromEntries(c.items.map((x) => [x.unit, x.checks.filter((k) => !k.ok).map((k) => k.key).join(",")]));
    check(day.getUTCDay() >= 1 && day.getUTCDay() <= 5 && day >= new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())), `closing day is a weekday, not in the past (${when.slice(0, 10)} gives ${day.toISOString().slice(0, 10)})`);
    check(c.needYou === 4 && bad["807"] === "price,balance" && bad["1510"] === "commitment" && bad["2201"] === "deposits,balance" && bad["302"] === "direction" && !bad["1204"] && !bad["911"], `the same 4 planted problems on ${when.slice(0, 10)}`, JSON.stringify(bad));
    check(c.items.every((x) => x.allFound), "every closing quote is a whole line of its record");
    const mail = fdInbox(now);
    check(mail.length === 5 && mail.every((m) => m.askFound && m.because.length), "every email is filed with the words that filed it, and its ask is quoted");
  }
  const k = fdConflicts();
  check(k.groups.length === 2 && k.groups[0].name === "Northgate Fictional Homes Inc." && k.groups[0].level === "high", "the current client is found first");
  check(k.groups.some((g) => g.name === "Harbour View Retail Ltd." && g.match === "Harbourview Retail Inc." && !g.exact), "a differently spelled earlier opposing party is caught");
  check(k.clear.length === 1 && k.clear[0].name === "Ridge Road Commercial Holdings Ltd.", "the landlord has no match");
  check(fdNorm("Harbourview Retail Inc.") === fdNorm("Harbour View Retail Ltd.") && fdNorm("Birch Hill Inc.") !== fdNorm("Birch Hall Inc."), "name matching ignores spacing and Inc./Ltd., not other letters");
}
console.log(`\n${failures === 0 ? "ALL CHECKS PASSED" : `${failures} CHECK(S) FAILED`}`);
process.exit(failures ? 1 : 0);
