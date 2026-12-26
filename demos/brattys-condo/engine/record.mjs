// A one-page record for the matter file: how AI was used, where the documents
// went, who decided, and how that lines up with a lawyer's usual duties.
import { signoffNote } from "./engine.mjs";

export function aiUseRecord(c) {
  const { result, approval, decisions = {}, audit = { ok: true, entries: 0 }, blind = null, model = null, readModel = null, network = false, where = "browser", rejected = 0, project = "Maple Ridge Towers" } = c;
  const cl = result.checklist || [], clBad = cl.filter((x) => x.status !== "met").length, terms = ((result.terms || {}).items || []).length;
  const calls = Object.values(decisions), raise = calls.filter((v) => v === "raise").length, note = calls.filter((v) => v === "note").length;
  const transfer = where === "machine" ? "on this demo machine" : "through the hosted demo's server";
  const whereText = where === "office" ? "The documents were read on a computer in the firm's office by a local AI model. Nothing was sent outside the firm."
    : model ? `The built-in checks ran in the lawyer's browser. Open questions, selected document text and recent review context went to the configured AI service ${transfer}. Returned quotes were checked against the documents.`
    : network ? "The built-in checks ran in the browser. The page also permits requests to its enabled AI or voice service."
    : "The documents were checked in the lawyer's browser. The page's security policy blocks it from sending anything anywhere, and nothing was uploaded or stored.";
  const readText = readModel ? `A separate document's extracted text was explicitly submitted for AI reading ${transfer} using ${readModel}. Its verified facts were kept separate from the sample review.` : "";
  const S = [
    { h: "What Grace did", p: [
      `Ran five checks on the ${result.documents.length} documents: whether they agree with each other, the firm's checklist, defined terms and schedules, the firm's earlier projects, and any revised version.`,
      `Found ${result.findings.length} disagreements, ${clBad} of ${cl.length} checklist rules not met and ${terms} drafting slips. Each was shown to the lawyer with the documents' own words and line numbers.`,
      `${result.factsAccepted} of ${result.factsRead} figures were found word for word in their documents before being used.${rejected ? ` ${rejected} made-up quote${rejected === 1 ? " was" : "s were"} rejected because the words weren't in the documents.` : ""}`,
      model ? `AI model requested for open questions: ${model}. The review itself, the fix list and the exports come from fixed rules, not the model.` : "No AI model wrote any finding: the review uses fixed rules, and every finding quotes the documents.",
    ] },
    { h: "Where the documents went", p: [whereText, readText].filter(Boolean) },
    { h: "Who reviewed and decided", p: approval ? [
      `${approval.preparedBy ? `Prepared by ${approval.preparedBy}; approved` : "Approved"} by ${approval.reviewer} on ${String(approval.ts).slice(0, 16).replace("T", " ")} UTC.`,
      signoffNote(approval),
      `The lawyer made every call: ${raise} for the fix list, ${note} noted on the file.`,
    ] : ["Not yet signed off. Downloads stay locked until two people sign off."] },
    { h: "Checks anyone can repeat", p: [
      `Sealed activity record: ${audit.entries} entries, ${audit.ok ? "intact" : "altered"}. Each entry is sealed to the one before it, so a changed entry shows.`,
      blind ? `Blind test on a clean copy: caught ${blind.caught} of ${blind.total} hidden mistakes, ${blind.extra} false ${blind.extra === 1 ? "alarm" : "alarms"}. This tests the checking on made-up documents, not reading real ones.` : "Blind test on a clean copy: not run in this session.",
      approval && approval.method === "device" ? "Both sign-off signatures can be checked again from the Excel record." : "",
    ].filter(Boolean) },
    { h: "Professional duties", p: [
      "The Law Society of Ontario has said its existing Rules of Professional Conduct apply to generative AI; it has not made AI-specific rules. How this review lines up:",
      "Competence (section 3.1): a lawyer read each item against the quoted text and made every call. Grace's limits are stated on the page: it checks consistency and one statutory period, not the whole Condominium Act, and gives no legal advice.",
      "Confidentiality (section 3.3): " + (where === "office" ? "documents stayed on the firm's own computer." : model || readModel ? `AI requests sent selected text ${transfer}; the built-in review ran in the browser.` : network ? "the page permits enabled AI or voice requests; no model request is recorded." : "nothing left the browser."),
      "Supervision (section 6.1): Grace's output was treated like a junior's draft: one person prepared the review and a different lawyer approved it.",
      "Telling the client: not required just because AI was used; it depends on the client's expectations and the data involved. If the firm chooses to tell the client, one sentence is enough: \"We used an AI checking tool to compare the documents; a lawyer reviewed every item and made every decision.\"",
    ] },
    { h: "What this record doesn't cover", p: ["It is not legal advice and not a full review against the Condominium Act, 1998. Section numbers above should be confirmed by counsel. Fictional demonstration data."] },
  ];
  return { title: `${project}: record of how AI was used`, sections: S };
}

export function recordText(r) { return [r.title, "", ...r.sections.flatMap((s) => [s.h, ...s.p.map((x) => `- ${x}`), ""])].join("\n"); }
