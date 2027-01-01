# Maple Ridge Towers: private disclosure package check (Brattys LLP demo)

A demo for a condo-development practice whose senior partner is cautious about AI. It checks a disclosure package for internal inconsistencies and is built around the objections a careful partner raises:

| Objection | What the demo shows |
|---|---|
| "AI makes things up" (Ko v. Li, 2025 ONSC 2965) | No finding reaches the report unless its quote is found word for word in the cited document and the number re-read from that quote matches. "Have the AI invent a fact" shows a fabricated quote being rejected. |
| "Client files can't leave the firm" | The server listens on 127.0.0.1 only and refuses any model address that isn't on the same machine. The sendable page is locked by its own Content-Security-Policy (`connect-src 'none'`), so it can't make network requests. |
| "Who is responsible?" | Export is blocked until a named lawyer approves. The approval is bound to a SHA-256 fingerprint of the exact report; editing any document cancels it. |
| "Can we prove what happened?" | Every run, rejection, approval and export goes into a hash-chained log. Changing an old entry is detected. |

**Whose side:** Grace works for the developer's lawyer. She checks the package before it is delivered to buyers, so the firm catches each inconsistency before a buyer's lawyer or Tarion does, and writes the fix list for the drafting team and a plain-language note to the developer client.

Everything is fictional: Maple Ridge Towers, Northgate Fictional Homes Inc., 1 Demo Crescent and every figure.

## What's in the package

`docs/maple-ridge/` has five documents (disclosure statement, declaration, first-year budget statement, agreement of purchase and sale, Tarion addendum) with **12 planted inconsistencies** listed in `answer-key.json`. `docs/maple-ridge-clean/` is the same package with all 12 corrected.

## Prove it before showing it

```sh
node eval.mjs                      # built-in reader, no model needed
node eval.mjs --model qwen3.8:27b  # the local model on the 4090
```

The eval checks: 12/12 caught with no extras; every quote verbatim; zero findings on the corrected package; each error caught on its own when it is the only one; four kinds of invented fact rejected; sign-off voided by an edit; audit tampering detected.

## Run it

- **Sendable file (no install):** `node scripts/build-sendable.mjs` writes `dist/maple-ridge-demo.html`. It opens offline in any modern browser and uses the built-in reader.
- **On the 4090 box (one step):** `bash scripts/start-4090.sh` (Linux) or `powershell -ExecutionPolicy Bypass -File scripts\start-4090.ps1` (Windows). It checks Node and Ollama, starts Ollama on 127.0.0.1 only, downloads `qwen3.8:27b` the first time, runs the eval through the model, starts Grace at http://127.0.0.1:8790 and opens it. Needs Node 22+ and Ollama installed first. `scripts/setup-4090.*` remain for a one-time setup without starting the server.

## Five-minute walkthrough for the partner

1. Open the page: 12 inconsistencies across 5 documents, each with both passages side by side and their line numbers.
2. Open the rescission finding: the agreement says 7 days, the disclosure statement says 10, and the note cites s. 73 of the Condominium Act, 1998.
3. Click **Have the AI invent a fact**: the invented deposit clause is rejected because it isn't in the declaration.
4. In **Try to break it**, change the declaration's 214 units to 212 and run again: 11 findings, and the earlier approval is cancelled.
5. Approve as the reviewing lawyer and export the memo, then click **Try to change an old entry** and watch the record flag it.
6. On the 4090 box: unplug the network cable and click **Read with the local AI model**.

## Limits, stated plainly

- PDFs: text PDFs only. Scans are refused, not guessed at.
- The built-in reader is written for this package's wording. Real packages need the local model, and the model path has only been tested here against a stand-in model; run `node eval.mjs --model qwen3.8:27b` on the 4090 before relying on it.
- It checks consistency between documents and one statutory period. It is not a full review against the Condominium Act, 1998, and it gives no legal advice.
- The s. 73 note should be confirmed against the current statute by counsel.

## Simple view (the default)

The link opens in a simple view written for a reader who has never used the tool: large text, one
problem per screen with the two documents' exact sentences side by side, "why it matters", and two
large buttons (fix it before buyers see it, or note it on the file). At the end the reader
sees the start of the fix list, types their name to approve, and gets one-tap downloads. A "Larger text"
switch makes everything bigger. "Full view" in the header (or `?full` on the link) opens the workspace
with Grace's chat, the documents, own-file checking and the activity record; both views share the
same calls and sign-off.


### What makes it feel alive (simple view)

- Grace visibly reads the five documents on the first screen, then says how long the real check took (a few hundredths of a second) and that the reading was slowed down to watch.
- Each problem shows two cards side by side, with the words that disagree lighting up, Grace's own plain-language note beside her face, twelve progress dots and an "On the fix list" counter that bumps each time an item is added.
- **Try to trick Grace:** change the number in a sentence the documents agree on, and Grace re-reads all five documents and flags it. Putting it back restores the identical report, so an earlier sign-off still matches. Every attempt is in the activity record.
- **Read it to me:** Grace reads each screen aloud with the device's own voice (no key needed), or with the ElevenLabs voice when that key is set.
- Phones set to reduce motion get the same screens with no animation.

### The firm's checklist

After the twelve disagreements, Grace checks the package against the firm's own drafting rules
(the playbook idea from Spellbook and LQ.AI). The demo ships seven sample rules in
`SAMPLE_CHECKLIST` (`engine/engine.mjs`): a figure that must equal, stay under or reach a number
(10 days to rescind, deposits no more than 20%, leases of at least 12 months), a ratio (reserve
contribution at least 10% of the yearly budget, worked out per document), and wording a document
must contain ("held in trust" in the agreement). Each result is Met, Not met or Missing, and quotes
the exact line it rests on. The lawyer can put the rules not met on the fix list (their own lettered
section) or note them on file, and can change a number, remove a rule or add a required phrase on
screen; the change re-runs the check, goes in the activity record, and changes the report fingerprint,
so an earlier sign-off no longer matches. The checklist also appears in the full view, the memo, the
print pack and an Excel sheet, and Grace answers "does it meet our checklist?".

The firm keeps its checklist as a small file: "Download these rules" saves `Firm checklist - Grace.json`,
and "Open rules I saved before" reads it back in the browser (nothing is stored online). A file is
checked rule by rule before use (`readRulesFile`): only known figures, comparisons and documents, and
plain wording of up to 120 characters, at most 50 rules; anything else is refused and nothing changes.

### Earlier projects (precedent)

Grace compares the package with two earlier made-up projects for the same developer, Birch Hill
Residences (2023) and Lakeshore Commons (2025), in `docs/precedents/` (the DraftWise idea). Their
clauses are read and checked word for word like any other figure (`precedentSources`). For terms that
should not change between projects (rescission period, total deposits, minimum lease, pet limit),
`precedentCompare` says what the earlier projects said and which current document departs: both earlier
projects said 10 days, so the agreement of purchase and sale is the one out of line. The problem screen
shows this with a "Show their wording" button; the fix list adds the earlier wording for the departing
document; there is an Excel "Earlier projects" sheet and Grace answers "how did we word this before?".
Figures that are specific to each project (unit counts, dates, budgets) are not compared.

### Defined terms and schedules

After the firm checklist, Grace checks drafting slips a buyer's lawyer would notice (the Definely idea):
in each document with a definitions list, capitalized terms used but never defined and defined terms
never used; across the package, schedules referred to but not attached (`runTermsCheck`). The made-up
agreement carries three: "Balance Due on Closing" is used but not defined, Schedule F is referred to but
not attached, and "Interim Occupancy Fee" is defined but never used. These are found by pattern and
the screen says so; the lawyer puts them on the fix list (their own section) or notes them on file.

### Checking a revised version

"Check a revised version" compares a revised document with the current one, the job a developer's
lawyer does before sending buyers a revised disclosure statement. `compareVersions` (`engine/engine.mjs`)
diffs line by line, marks the words that changed, labels each change (figure changed, wording changed,
new sentence, removed), and re-runs the whole check to show which disagreements the revision creates,
fixes or changes, and which checklist rules flip. The sample revision
(`docs/revisions/01-disclosure-statement-revised.md`) has six changes: visitor parking 24 to 18 (a new
disagreement with the declaration), the Unit 1204 fee brought in line with the budget (a fix), a later
occupancy date, a new "held in trust" sentence, and two wording edits. A lawyer can also open their own
revised Word or text file, read in the browser only. Grace says that whether a change is material is the
lawyer's call. "Use the revised version in the review" swaps it in and re-checks; both steps are recorded.

The lawyer marks each change "Material" or "Not material" on screen. Once the report is approved, the
comparison downloads as a Word change list (`changeList` in `engine/grace.mjs`): the summary, what the
revision does to the package, every change with its before and after lines quoted word for word, the
lawyer's call on each, and a short list of the changes marked material. Unapproved, it reads as a draft
and the download stays locked, like every other export. The same calls go into a "Revised version" sheet
in the Excel register, and each call is recorded in the activity record.

## Sharing a link (hosted)

`node hosted.mjs` (the `start` script) serves the page on `0.0.0.0:$PORT` for a host such as Railway.
`/health` returns `ok`. The local-model version stays `npm run start:local` on the firm's own machine.

With no keys set (the default), the documents are fictional, the check runs in the visitor's browser,
and the page's Content-Security-Policy (`connect-src 'none'`) blocks it from sending anything anywhere.
A lawyer can drop in their own PDF, Word (.docx) or text file, or edit any document on screen: the file is
read in the browser and never leaves it, and Grace re-checks all five documents and says what changed.

PDFs are read with [pdf.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`, Apache License 2.0), served
from this same site at `/vendor/pdf.min.mjs` and `/vendor/pdf.worker.min.mjs` the first time a PDF is
opened; the CSP adds only `script-src 'self'` and `worker-src 'self'` for it, and `connect-src` stays
`'none'`. It reads the text a PDF carries (one saved from Word or a drafting system), rejoins lines that
were wrapped across the page, and cites findings by page. A scanned PDF has no text to read and is
refused with a message saying so; reading scans needs OCR, which this link does not do. A saved copy
of the page opened from disk can't load the reader and says so.

For the public 4090 preview, set `GRACE_PUBLIC_FIXTURES_ONLY=1`, enable `GRACE_LINK_SENDS=1`, and
keep the matching `GRACE_GPU_BROKER_TOKEN` on the Railway service and its worker. Use
`GRACE_DAILY_LIMIT=40` for a short client preview. Ask Grace and open questions use the fictional
sample files via the 4090. Uploaded documents and edits to private review files stay in the browser.
The server selects its own original or amended Maple Ridge sample. The browser sends written
questions, recent chat and the fictional closing desk context when the visitor uses live chat.
Set `GRACE_LINK_SENDS=0` to switch model requests off while keeping the document checks available.

For English dictation, install the pinned TinyASR CPU executable on the broker host with
`scripts/setup-tinyasr.sh`, update and restart the condo app and broker worker, then set
`GRACE_LINK_SPEECH=1` on Railway. Dictation accepts up to 12 seconds. The worker deletes the
temporary audio file after decoding. The transcript goes into the message field for review.
Pressing Send runs the question on Qwen, which claims the existing exclusive GPU lease.
Set `GRACE_LINK_SPEECH=0` to hide the microphone while keeping text chat available.

Other hosted modes also require `GRACE_LINK_SENDS=1` and can use these optional variables:

- `ANTHROPIC_API_KEY`: Grace answers open questions with a live model (`engine/live.mjs`, default
  `claude-opus-5-5`, server-side refusal fallback enabled). The review steps, letter, memo and client note
  stay deterministic. Every quote the model returns is checked word for word on the server and dropped
  if it is not in the documents. The page then allows `connect-src 'self'` and the hosted page says so.
- `ELEVENLABS_API_KEY`: Grace can read her answers aloud through a server-side proxy (`/api/voice`).

The public 4090 preview disables the external model and voice routes. In other hosted modes,
each optional route returns 404 when its key is missing.

## Exports

Everything is built in the browser, with no server: the fix list for the drafting team, the note to
the developer and the review memo as Word files, the issues register as an Excel workbook (Issues, Activity
record, Sign-off), and a printable review pack (save as PDF from the print dialog). Downloads unlock
only after a named lawyer approves the exact report and calls; copying is always allowed for reading.

## Grace on the page

Grace is the first thing a visitor sees. She answers from the checker's verified result
(`engine/grace.mjs`), so every quote she shows has already passed the word-for-word check.
She puts findings in review order (purchaser rights and money first, the same order as the report),
explains each one with the quoted lines, runs the invented-fact test on request, answers the
partner's questions about data, responsibility and case law, and drafts a fix list for the
developer's drafting team listing every inconsistency. The fix list can only be copied after a named
lawyer approves the exact report, and any document edit locks it again. Questions outside the
documents get a plain refusal rather than a guess. `node eval.mjs` checks all of this.

### The review, start to finish

"Walk me through it" takes the lawyer through every item in review order. For each one they make a
call: fix it before the package goes out, or note it on file. Grace keeps count ("Where are we?"),
marks each call on the report, and builds three outputs from those calls: the fix list for the drafting
team, a plain-language note to the developer (the firm's client), and the review memo. The lawyer can approve from inside
the chat. All three unlock only for the exact report and calls that were approved; a document edit or a
changed call locks them again. Every call and every copy is in the tamper-evident record.

## How a lawyer can check Grace (simple view)

Ideas taken from how the larger legal AI tools win over wary partners: every claim traces to its source.

- **See it in the document:** every quote card says it was found word for word, with the line number, and opens the whole document at that sentence, highlighted (the same idea as CoCounsel's verbatim cells and OpenContracts' inline highlights).
- **How can I check Grace's work?** One screen that runs a made-up quote through the same word-for-word gate every fact passes and shows it thrown out (LQ.AI's citation engine, the LexisNexis buyer's question "what happens when it can't find support?"), lists everything compared including the checks that came out fine, says plainly what Grace does not check, and shows the record is intact.
- **Excel:** a new "Everything compared" sheet, the table-review layout firms use in Harvey, Legora and CoCounsel.

### Blind test on a clean copy

The obvious objection to any demo is that its mistakes were planted by its makers. "Test Grace blind"
answers it: Grace first checks `docs/maple-ridge-clean` (every mistake corrected, nothing should be
found), then `plantMistakes` (`engine/engine.mjs`) changes 1, 3 or 5 figures at random (a different
figure, document and amount each time, 13 kinds of figure), the list is sealed with a SHA-256
fingerprint before the check runs, and the reveal shows each hidden change next to what was found,
plus any false alarm. `eval.mjs` runs 900 random tests (all caught, none extra). The screen says
plainly what this proves (the checking) and what it doesn't (reading a firm's real documents, which
the link's fixed reader can't; that is tested on the firm's own closed project in the private version).

### Two-person sign-off

Downloads unlock only when two different people are named: the person who prepared the review and the
lawyer who approves it. The preparer can't approve their own review. Both names go into the activity
record, the memo, the fix list, the change list, the print pack and the Excel sign-off sheet.

Where the browser supports it, each person signs with their own device key (a WebAuthn passkey: Face ID,
Touch ID, Windows Hello or a security key) instead of typing a name (`engine/signoff.mjs`). The first
press sets up that person's key on the device; the next press signs. Each signature covers the person's
name, their role, the report fingerprint and a fingerprint of the lawyer's calls, and requires the
device to confirm who is signing (user verification). The page checks both signatures before it
unlocks the downloads, a "Check the signatures" button re-checks them, and the Excel sign-off sheet
carries each public key, signed data and signature so they can be checked again later. Changing any
call after sign-off breaks the signatures and locks the downloads. Nothing is sent to a server: the
private key never leaves the device, and the page keeps only the public half, in this browser.

Limits: on the demo link anyone can set up a key under any name, so a key proves a distinct person
and device signed, not who that person is. In the firm's version each key is registered against the
lawyer's firm login. Where the browser has no device key (or the page runs from a saved file), typed
names remain available and every record marks them as not verified.

### How Grace works, and where documents go

One screen shows Grace directing the five checks (agreement across documents, firm checklist, defined
terms, earlier projects, revised versions), each writing to one sealed record for the matter, and the
measured result of this session (documents and words read, figures found word for word, items for a
lawyer, check time, calls made, last blind-test score). Each check opens from its tile. The same screen
says where documents go: on the link, nothing leaves the browser (the page's security policy blocks all
network requests unless the live model or voice is switched on); in the proposed private version,
everything runs on a computer in the firm's office.

### Trying one of your own documents

"Try one of your own documents" reads a PDF, Word or text file on its own, in the browser, and never mixes
it into the sample review. `readOwnDocument` (`engine/engine.mjs`) lists every figure found, each
quoted with the file's own line number, flags a figure stated two ways inside the document, checks
the rescission period against the statute, adds up a budget table, lists defined terms never used,
and names every kind of figure it did not find, as "not checked, not that it agrees". The reader now
also takes usual real-world wording: "two hundred and twelve (212) Residential Dwelling Units",
"28-storey", "the 1st day of September, 2028", ISO dates, "Total budgeted common expenses: $…",
"deposits aggregating 15%", "cooling-off period of ten (10) days". "Check a revised version" now
refuses a file that is not a version of the sample document and points to this screen instead.

### Key dates and deadlines

"Key dates and deadlines" (`engine/dates.mjs`) counts the occupancy deadlines from the package's own
dates, the way Tarion's Condominium Delayed Occupancy Warranty (RB06C) sets them out: the last day for
the developer to give notice moving the First Tentative Occupancy Date (90 days before it, flagged when
it falls on a weekend), the Outside Occupancy Date and the buyers' 30-day termination window after it.
The Tarion addendum's dates govern; where another document gives a different date, the screen says so
and shows the deadline that date would imply (in the sample, the disclosure statement's June 1, 2028
would move the notice deadline 92 days earlier). Each date quotes its source line. Rules that depend on
later notices (Firm, Final Tentative and Delayed Occupancy Dates, and the buyer's 10-day rescission) are
listed without dates. After sign-off the dates download as a calendar file (.ics) with a reminder two
weeks before each. They are also in the Excel record and the print pack. Confirm every date against the
signed addendum before docketing.

### Record of how AI was used

A one-page record for the matter file or an insurer (`engine/record.mjs`): what Grace did, which model
(if any) was used, where the documents went, who prepared and approved the review and how they signed,
the sealed-record and blind-test results, and how the review lines up with the Law Society of Ontario's
existing duties (competence, confidentiality, supervision), plus one optional sentence for telling the
client. The LSO has said its existing rules apply to generative AI rather than adding AI-specific rules;
section numbers in the record should be confirmed by counsel. Downloads as Word after sign-off.

### Private Grace on the firm's computer (the AI reader)

`server.mjs` serves the same page on 127.0.0.1 only, with a local model behind it (Ollama or any
OpenAI-compatible server on the same machine; `engine/llm-extract.mjs` refuses any other address).
What the model adds:

- **Reads any wording.** In "Try one of your own documents", "Read with the local AI" sends the file's
  text to the local model, which proposes figures. Each is accepted only if its quote is word for word in the file, the figure is written
  in that quote, and it sits next to the word it describes ("two hundred and twelve homes", "28 floors",
  "15 per cent"). A figure attached to the wrong thing, or a quote that isn't in the file, is thrown out and
  counted on screen. Figures the AI found are tagged "read by the AI". Long documents are read in pieces of
  whole lines (about 12,000 characters each), so every quote stays a full line.
- **Open questions.** Grace answers with the local model , with the same rules and
  the same word-for-word quote check as the hosted version (`askLocal` in `engine/live.mjs`).
- **Status.** The page asks `/api/status` and says whether the model is running; without it, everything
  still works with the built-in reader. One model job runs at a time. The API shapes match the hosted
  link's private-GPU mode (`/api/read`, `/api/grace`), so the same page serves both.

Test without a GPU: `node scripts/mock-model.mjs` (port 11999), then
`MODEL_BASE_URL=http://127.0.0.1:11999/v1 node server.mjs` or `node eval.mjs --model qwen3.8:27b` with the
same variable. The stand-in model answers like a model, including some figures in wording the built-in
reader doesn't know and one invented fact per document for the check to reject. It proves the plumbing,
not the real model's accuracy: run `start-4090` for that.
