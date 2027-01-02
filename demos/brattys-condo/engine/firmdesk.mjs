// The firm desk: a made-up morning at a condo practice that acts for developers.
// Three checks run here, all in the browser and all on made-up records:
//   1. month-end closings, each checked against its own agreement and lender commitment;
//   2. a conflict search of a new matter's parties across the firm's other matters;
//   3. new emails filed to the matter they belong to, with what each one asks.
// Every figure and every ask is quoted from a record, and the quote is checked word for word.
// Grace finds and quotes. Whether something is a problem or a conflict is the lawyer's call.

const FD_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const FD_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function fdUtc(y, m, d) { return new Date(Date.UTC(y, m, d)); }
function fdAdd(dt, n) { const x = new Date(dt.getTime()); x.setUTCDate(x.getUTCDate() + n); return x; }
function fdBusinessBack(dt, n) { let x = new Date(dt.getTime()); while (n > 0) { x = fdAdd(x, -1); if (x.getUTCDay() !== 0 && x.getUTCDay() !== 6) n--; } return x; }
export function fdDateText(dt) { return `${FD_MONTHS[dt.getUTCMonth()]} ${dt.getUTCDate()}, ${dt.getUTCFullYear()}`; }
export function fdDayText(dt) { return `${FD_DAYS[dt.getUTCDay()]}, ${fdDateText(dt)}`; }
function fdMoney(n) { const c = Math.round(n * 100) % 100 !== 0; return "$" + n.toLocaleString("en-CA", { minimumFractionDigits: c ? 2 : 0, maximumFractionDigits: 2 }); }
function fdParseMoney(s) { return Number(String(s).replace(/[$,\s]/g, "")); }
function fdParseDate(s) {
  const m = String(s).match(/([A-Z][a-z]+) (\d{1,2}), (\d{4})/);
  if (!m) return null;
  const mo = FD_MONTHS.indexOf(m[1]);
  return mo < 0 ? null : fdUtc(+m[3], mo, +m[2]);
}

// The last business day of the month the viewer is in; if that has passed, the next month's.
// Condo closings bunch up on that day, which is where a firm's hours go.
export function fdClosingDay(now = new Date()) {
  const today = fdUtc(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const lastOf = (y, m) => { let d = fdUtc(y, m + 1, 0); while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d = fdAdd(d, -1); return d; };
  let d = lastOf(today.getUTCFullYear(), today.getUTCMonth());
  if (d < today) d = lastOf(today.getUTCFullYear(), today.getUTCMonth() + 1);
  return d;
}

// The demo's morning: two business days before month-end closings.
export function fdDemoDay(now = new Date()) { return fdBusinessBack(fdClosingDay(now), 2); }

// Six final closings at Lakeshore Commons (made up). Four planted problems, two clean files.
const FD_UNITS = [
  { unit: "1204", buyer: "Mira Castellano", buyerLaw: "Castellano & Reid", lender: "Ferncliff Trust", price: 742500, deps: [37125, 37125, 74250], adj: 4188.62, mortgage: 520000, expOffset: 14 },
  { unit: "807", buyer: "Daniel and Ruth Okonjo", buyerLaw: "Nand Law", lender: "Ferncliff Trust", price: 689900, soaPrice: 698900, deps: [34495, 34495, 68990], adj: 3912.4, mortgage: 480000, expOffset: 10 },
  { unit: "1510", buyer: "Ahmed Siddiqui", buyerLaw: "Lavergne LLP", lender: "Ferncliff Trust", price: 815000, deps: [40750, 40750, 81500], adj: 4377.15, mortgage: 590000, expBack: 2 },
  { unit: "2201", buyer: "Lena Park", buyerLaw: "Ostrowski Law", lender: "Bay Street Credit Union", price: 1120000, deps: [100000, 30000], soaDeps: 120000, adj: 6204.9, mortgage: 800000, expOffset: 21 },
  { unit: "302", buyer: "Tomas Rivera", buyerLaw: "Nand Law", lender: "Bay Street Credit Union", price: 598000, deps: [29900, 29900, 59800], adj: 3120.55, mortgage: 420000, expOffset: 12, missing: "Direction re funds from the purchaser's solicitor: not yet received." },
  { unit: "911", buyer: "Grace Whitfield", buyerLaw: "Castellano & Reid", lender: "Ferncliff Trust", price: 705000, deps: [35250, 35250, 70500], adj: 3988.2, mortgage: 500000, expOffset: 18 },
];

function fdRecords(u, day) {
  const sum = u.deps.reduce((a, b) => a + b, 0);
  const soaPrice = u.soaPrice ?? u.price, soaDeps = u.soaDeps ?? sum;
  const balance = Math.round((soaPrice - soaDeps + u.adj) * 100) / 100;
  const exp = u.expBack ? fdBusinessBack(day, u.expBack) : fdAdd(day, u.expOffset);
  const depDates = u.deps.map((_, i) => fdDateText(fdUtc(2022 + i, 2 + i * 3, 15)));
  const aps = [
    `# Agreement of purchase and sale, Lakeshore Commons, Unit ${u.unit}`,
    `Purchaser: ${u.buyer}.`,
    `1.1 The Purchase Price is ${fdMoney(u.price)}.`,
    ...u.deps.map((d, i) => `2.${i + 1} The Purchaser paid a deposit of ${fdMoney(d)} on ${depDates[i]}.`),
    `3.1 The Closing Date is ${fdDateText(day)}.`,
  ].join("\n");
  const soa = [
    `# Statement of adjustments, Lakeshore Commons, Unit ${u.unit}`,
    `Prepared for closing on ${fdDateText(day)}.`,
    `Sale price: ${fdMoney(soaPrice)}.`,
    `Credit purchaser with deposits: ${fdMoney(soaDeps)}.`,
    `Adjustments to the vendor (common expenses, realty taxes, occupancy fees): ${fdMoney(u.adj)}.`,
    `Balance due on closing: ${fdMoney(balance)}.`,
  ].join("\n");
  const com = [
    `# Mortgage commitment, ${u.lender}, Lakeshore Commons, Unit ${u.unit}`,
    `Borrower: ${u.buyer}.`,
    `Mortgage amount: ${fdMoney(u.mortgage)}.`,
    `This commitment expires on ${fdDateText(exp)}.`,
  ].join("\n");
  const file = [
    `# Closing file, Lakeshore Commons, Unit ${u.unit}`,
    `Title search: clear, subject to the registered declaration.`,
    u.missing || `Direction re funds from the purchaser's solicitor: received.`,
    `Keys: at the sales office.`,
  ].join("\n");
  return { aps, soa, com, file };
}

// A quote counts only if it is a whole line of the record, word for word.
export function fdFound(text, quote) { return String(text).split("\n").some((l) => l.trim() === String(quote).trim()); }
function fdLine(text, re) {
  const lines = String(text).split("\n");
  const i = lines.findIndex((l) => re.test(l));
  return i < 0 ? null : { line: i + 1, quote: lines[i] };
}

// Record ids, as the chat and its edits name them: lc-807-aps, lc-807-soa, lc-807-com, lc-807-file.
export const FD_DOC_TITLES = { aps: "agreement of purchase and sale", soa: "statement of adjustments", com: "mortgage commitment", file: "closing file" };
export function fdClosings(now = new Date(), overrides = {}) {
  const day = fdClosingDay(now);
  const items = FD_UNITS.map((u) => {
    const r = fdRecords(u, day), checks = [];
    for (const k of Object.keys(r)) { const o = overrides[`lc-${u.unit}-${k}`]; if (typeof o === "string") r[k] = o; }
    const missing = (doc) => ({ doc, line: 0, quote: "(this line is missing from the " + FD_DOC_TITLES[doc] + ")", ok: false, missing: true });
    const q = (doc, re) => { const x = fdLine(r[doc], re); return x ? { doc, ...x, ok: fdFound(r[doc], x.quote) } : missing(doc); };
    const price = q("aps", /^1\.1 /), soaPrice = q("soa", /^Sale price/), deps = u.deps.map((_, i) => q("aps", new RegExp(`^2\\.${i + 1} `)));
    const soaDeps = q("soa", /^Credit purchaser/), adj = q("soa", /^Adjustments/), bal = q("soa", /^Balance due/), exp = q("com", /expires on/), dir = q("file", /^Direction re funds/);
    const money = (x) => (x.missing ? NaN : fdParseMoney((x.quote.match(/\$[\d,]+(?:\.\d+)?/) || [])[0]));
    const pA = money(price), pS = money(soaPrice), dA = deps.reduce((a, x) => a + money(x), 0), dS = money(soaDeps), aS = money(adj), bS = money(bal);
    checks.push({ key: "price", label: "Sale price matches the agreement", ok: pA === pS, detail: pA === pS ? `${fdMoney(pA)} in both.` : `The statement of adjustments says ${fdMoney(pS)}; the agreement says ${fdMoney(pA)}.`, quotes: [price, soaPrice] });
    checks.push({ key: "deposits", label: "Deposits credited match the deposits paid", ok: dA === dS, detail: dA === dS ? `${fdMoney(dA)}, ${deps.length} deposits.` : `The statement credits ${fdMoney(dS)}; the agreement records ${deps.length} deposits totalling ${fdMoney(dA)}.`, quotes: dA === dS ? [soaDeps] : [soaDeps, ...deps] });
    const should = Math.round((pA - dA + aS) * 100) / 100;
    checks.push({ key: "balance", label: "Balance due is right", ok: should === bS, detail: should === bS ? `${fdMoney(bS)}.` : `The statement says ${fdMoney(bS)}. From the agreement's price and deposits it should be ${fdMoney(should)}, a difference of ${fdMoney(Math.abs(Math.round((bS - should) * 100) / 100))}.`, quotes: [bal] });
    const ed = exp.missing ? null : fdParseDate(exp.quote);
    checks.push({ key: "commitment", label: "Lender commitment still open on closing day", ok: !!ed && ed >= day, detail: !ed ? "No expiry date found in the commitment." : ed >= day ? `Open until ${fdDateText(ed)}.` : `It expires on ${fdDateText(ed)}, before closing on ${fdDateText(day)}.`, quotes: [exp] });
    const dirOk = !dir.missing && /: received\.$/.test(dir.quote);
    checks.push({ key: "direction", label: "Direction re funds received", ok: dirOk, detail: dirOk ? "Received." : "Not yet received.", quotes: [dir] });
    const bad = checks.filter((c) => !c.ok);
    return { unit: u.unit, buyer: u.buyer, buyerLaw: u.buyerLaw, lender: u.lender, price: pA, balance: bS, checks, bad: bad.length, records: r, edited: Object.keys(r).filter((k) => typeof overrides[`lc-${u.unit}-${k}`] === "string"), allFound: checks.every((c) => c.quotes.every((x) => x && x.ok)) };
  });
  return { day, project: "Lakeshore Commons", items, needYou: items.filter((x) => x.bad).length };
}

// ---------- conflict search ----------
// The firm's other matters and everyone in them (made up).
const FD_MATTERS = [
  { id: "M-2027-014", name: "Maple Ridge Towers: disclosure and registration", client: "Northgate Fictional Homes Inc.", status: "Open", parties: [["Northgate Fictional Homes Inc.", "Client"], ["Ferncliff Trust", "Construction lender"]] },
  { id: "M-2025-188", name: "Lakeshore Commons: final closings", client: "Northgate Fictional Homes Inc.", status: "Open", parties: [["Northgate Fictional Homes Inc.", "Client"], ["Ferncliff Trust", "Lender to several purchasers"], ["Bay Street Credit Union", "Lender to several purchasers"]] },
  { id: "M-2025-061", name: "Lakeshore Commons: shared loading dock dispute", client: "Northgate Fictional Homes Inc.", status: "Closed 2025", parties: [["Northgate Fictional Homes Inc.", "Client"], ["Harbourview Retail Inc.", "Opposing party"]] },
  { id: "M-2024-203", name: "Birch Hill Residences: registration", client: "Northgate Fictional Homes Inc.", status: "Closed 2024", parties: [["Northgate Fictional Homes Inc.", "Client"]] },
  { id: "M-2026-077", name: "Queen East lofts: construction loan", client: "Ferncliff Trust", status: "Open", parties: [["Ferncliff Trust", "Client"], ["Dunmore Builders Ltd.", "Borrower"]] },
  { id: "M-2026-130", name: "Kingsway plaza: sale of retail units", client: "Alder Point Properties", status: "Closed 2026", parties: [["Alder Point Properties", "Client"], ["Lena Park", "Purchaser"]] },
];
// The new matter, as the intake email describes it (see the inbox).
export const FD_NEW_MATTER = {
  name: "Lease of the commercial unit at 45 Ridge Road, next to Maple Ridge Towers",
  client: "Harbour View Retail Ltd.",
  parties: [["Harbour View Retail Ltd.", "Proposed client (tenant)"], ["Ridge Road Commercial Holdings Ltd.", "Landlord"], ["Northgate Fictional Homes Inc.", "Shares the parkade ramp and loading area with the building"]],
};
export function fdNorm(name) {
  return String(name).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]/g, " ").replace(/\b(inc|ltd|limited|corp|corporation|llp|co|company|the)\b/g, " ").replace(/\s+/g, "");
}
export function fdConflicts(newMatter = FD_NEW_MATTER, matters = FD_MATTERS) {
  const hits = [];
  for (const [name, role] of newMatter.parties) {
    for (const m of matters) for (const [pn, pr] of m.parties) {
      const exact = pn.trim().toLowerCase() === name.trim().toLowerCase();
      const same = !exact && fdNorm(pn) === fdNorm(name);
      if (!exact && !same) continue;
      const current = m.status === "Open";
      const clientThere = pr === "Client";
      const opposing = /opposing/i.test(pr);
      const level = clientThere && current ? "high" : opposing || (clientThere && !current) ? "medium" : "low";
      hits.push({ name, role, match: pn, exact, matter: m, matterRole: pr, level,
        why: clientThere && current ? `${pn} is a current client of the firm (${m.name}).` : clientThere ? `${pn} was a client of the firm (${m.name}, ${m.status.toLowerCase()}).` : opposing ? `${pn} was the opposing party in ${m.name} (${m.status.toLowerCase()}).` : `${pn} appears in ${m.name} as ${pr.toLowerCase()}.` });
    }
  }
  const order = { high: 0, medium: 1, low: 2 };
  // One row per party of the new matter and name it matched, with every matter it appears in.
  const groups = [];
  for (const h of hits) {
    let g = groups.find((x) => x.name === h.name && x.match === h.match);
    if (!g) { g = { name: h.name, role: h.role, match: h.match, exact: h.exact, level: h.level, matters: [] }; groups.push(g); }
    g.matters.push({ matter: h.matter, matterRole: h.matterRole, why: h.why, level: h.level });
    if (order[h.level] < order[g.level]) g.level = h.level;
  }
  groups.forEach((g) => g.matters.sort((a, b) => order[a.level] - order[b.level]));
  groups.sort((a, b) => order[a.level] - order[b.level]);
  const clear = newMatter.parties.filter(([n]) => !groups.some((g) => g.name === n)).map(([n, r]) => ({ name: n, role: r }));
  return { matter: newMatter, searched: matters.length, parties: newMatter.parties.length, hits, groups, clear };
}

// ---------- inbox ----------
export function fdInbox(now = new Date()) {
  const day = fdClosingDay(now), demo = fdDemoDay(now), cl = fdClosings(now);
  const u807 = cl.items.find((x) => x.unit === "807"), u1510 = cl.items.find((x) => x.unit === "1510");
  const priceSoa = fdLine(u807.records.soa, /^Sale price/).quote.match(/\$[\d,]+/)[0];
  const exp1510 = fdParseDate(fdLine(u1510.records.com, /expires on/).quote);
  const sent = (n) => fdDateText(n ? fdBusinessBack(demo, n) : demo);
  const mails = [
    { id: "e1", from: "Priya Nand, Nand Law", date: sent(1), subject: "Lakeshore Commons, Unit 807: statement of adjustments",
      body: [`Our clients' agreement shows a purchase price of $689,900.`, `Your statement of adjustments shows a sale price of ${priceSoa}.`, `Please send a revised statement of adjustments before closing.`],
      ask: 2, filed: { kind: "closing", unit: "807" } },
    { id: "e2", from: "Closing desk, Ferncliff Trust", date: sent(1), subject: "Unit 1510, Lakeshore Commons: commitment expiry",
      body: [`Our commitment for Lakeshore Commons Unit 1510 expires on ${fdDateText(exp1510)}.`, `An extension needs a written request from the purchaser's solicitor by 4 p.m. on ${fdDateText(exp1510)}.`],
      ask: 1, filed: { kind: "closing", unit: "1510" } },
    { id: "e3", from: "Tomas Rivera's solicitor, Nand Law", date: sent(0), subject: "Lakeshore Commons Unit 302: direction re funds",
      body: [`We will send the signed direction re funds for Unit 302 on the morning of closing.`, `Please confirm that works for your client.`],
      ask: 1, filed: { kind: "closing", unit: "302" } },
    { id: "e4", from: "Dana Cho, Northgate Fictional Homes Inc.", date: sent(2), subject: "Maple Ridge Towers: amended disclosure statement",
      body: [`Attached is the amended disclosure statement for Maple Ridge Towers, dated November 16, 2026.`, `Can you tell us whether any change needs to go to purchasers?`],
      ask: 1, filed: { kind: "amendment" } },
    { id: "e5", from: "Owen Tate, Harbour View Retail Ltd.", date: sent(0), subject: "New matter: lease at 45 Ridge Road",
      body: [`Harbour View Retail Ltd. would like your firm to act on its lease of the commercial unit at 45 Ridge Road.`, `The building shares its parkade ramp and loading area with Maple Ridge Towers.`, `Can you confirm you can act?`],
      ask: 2, filed: { kind: "conflict" } },
  ];
  // Filing: the matter is chosen from names the email itself contains, and those words are shown.
  return mails.map((m) => {
    const text = m.subject + "\n" + m.body.join("\n");
    const unit = (text.match(/Unit (\d{3,4})/) || [])[1];
    const because = [];
    if (/Lakeshore Commons/.test(text)) because.push("Lakeshore Commons");
    if (unit) because.push(`Unit ${unit}`);
    if (/Maple Ridge Towers/.test(text)) because.push("Maple Ridge Towers");
    if (/New matter/.test(m.subject)) because.push("New matter");
    const matter = m.filed.kind === "closing" ? `Lakeshore Commons: final closings, Unit ${m.filed.unit}` : m.filed.kind === "amendment" ? "Maple Ridge Towers: disclosure and registration" : "New matter: conflict check first";
    return { ...m, matter, because, askQuote: m.body[m.ask], askFound: m.body.includes(m.body[m.ask]) };
  });
}

// Everything the chat may read and quote, as plain documents with ids.
export function fdDeskDocs(now = new Date(), overrides = {}) {
  const c = fdClosings(now, overrides), out = [];
  for (const x of c.items) for (const k of ["aps", "soa", "com", "file"]) out.push({ id: `lc-${x.unit}-${k}`, title: `Lakeshore Commons Unit ${x.unit} ${FD_DOC_TITLES[k]}`, text: x.records[k] });
  for (const m of fdInbox(now)) out.push({ id: `mail-${m.id}`, title: `Email: ${m.subject}`, text: [`From: ${m.from}`, `Date: ${m.date}`, `Subject: ${m.subject}`, ...m.body].join("\n") });
  // Facts computed by code, so the model never has to work them out, and can quote them.
  const k = fdConflicts();
  out.unshift({ id: "desk-checks", title: "Checks computed by code", text: [
    "# Checks computed by code from the files on this desk",
    `Today in this demo is ${fdDayText(fdDemoDay(now))}.`,
    `The Lakeshore Commons closings are on ${fdDayText(c.day)}.`,
    "The firm acts for the developer and vendor, Northgate Fictional Homes Inc. The firm does not act for any buyer. Each buyer has their own lawyer, named below. A letter from the firm never says it acts for a buyer.",
    ...c.items.map((x) => x.bad
      ? `Unit ${x.unit} (${x.buyer}): ${x.bad} ${x.bad === 1 ? "check fails" : "checks fail"}. ${x.checks.filter((q) => !q.ok).map((q) => `${q.label}: no. ${q.detail}`).join(" ")}`
      : `Unit ${x.unit} (${x.buyer}): all 5 checks pass.`),
    ...c.items.map((x) => `Buyer's lawyer for Unit ${x.unit}: ${x.buyerLaw}. Lender: ${x.lender}.`),
    "Unit 1510: only the purchaser's solicitor can ask Ferncliff Trust to extend the commitment. The firm's part is to ask the buyer's lawyer, Lavergne LLP, to make that request.",
    ...k.groups.map((g) => g.exact
      ? `Conflict search: ${g.name} appears in ${g.matters.length} of the firm's matters (${g.matters.map((m) => m.matter.id).join(", ")}).`
      : `Conflict search: the proposed client ${g.name} is spelled differently from ${g.match} in ${g.matters.map((m) => m.matter.id).join(", ")}. Nobody has confirmed whether they are the same company.`),
    ...k.clear.map((p) => `Conflict search: ${p.name} has no match in the firm's matters.`),
    "Conflict search: nobody has decided whether the firm has a conflict or can act. That is the lawyer's decision.",
  ].join("\n") });
  out.push({ id: "firm-matters", title: "The firm's matters and parties", text: ["# The firm's matters (conflict index)", ...FD_MATTERS.map((m) => `${m.id} | ${m.name} | client ${m.client} | ${m.status} | parties: ${m.parties.map(([n, r]) => `${n} (${r})`).join("; ")}`)].join("\n") });
  out.push({ id: "new-matter", title: "New matter intake", text: ["# New matter intake", `Matter: ${FD_NEW_MATTER.name}`, `Proposed client: ${FD_NEW_MATTER.client}`, ...FD_NEW_MATTER.parties.map(([n, r]) => `Party: ${n} (${r})`)].join("\n") });
  return out;
}
export const FD_DOC_IDS = (now = new Date()) => fdDeskDocs(now).map((d) => d.id);
