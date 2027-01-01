import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createGpuBroker } from "../engine/gpu-broker.mjs";
import { loadPackage } from "../engine/load.mjs";

const TOKEN = "test-token-not-a-secret";
const AUTH = { authorization: `Bearer ${TOKEN}` };
const QUESTION = { question: "What do the documents say about the rescission period?" };

test("broker limits, ticket and claim isolation, idempotency, heartbeat and expiry", async () => {
  let now = 1;
  const broker = createGpuBroker(TOKEN, (_kind, _payload, reply) => reply, () => now);
  assert(!broker.authorized("Bearer wrong"));
  assert(broker.authorized(AUTH.authorization));
  assert.equal(broker.enqueue("grace", QUESTION).status, 503);
  assert.equal(await broker.work(0), null);
  const a = broker.enqueue("grace", QUESTION).id;
  const b = broker.enqueue("read", { text: "Synthetic" }).id;
  assert.equal(broker.enqueue("grace", QUESTION).status, 429);
  const work = await broker.work(0);
  assert.equal(work.job, a);
  assert.equal(await broker.work(0), null);
  assert.equal(broker.result(b).status, 202);
  assert.equal(broker.finish(a, "wrong", {}), false);
  const reply = { status: 200, body: { answer: "Test" } };
  assert(broker.finish(a, work.claim, reply));
  assert(broker.finish(a, work.claim, { status: 500 }));
  assert.deepEqual(broker.result(a), reply);
  const second = await broker.work(0);
  assert.equal(second.job, b);
  now += 80_000;
  assert(broker.heartbeat(b, second.claim));
  now += 80_000;
  assert.equal(broker.result(b).status, 202);
  assert.equal(broker.result(a).status, 404);
  now += 20_000;
  assert.equal(broker.result(b).status, 503);
  assert(!broker.finish(b, second.claim, reply));
  assert.equal(broker.enqueue("grace", QUESTION).status, 503);
});

async function hosted(token, run, extra = { GRACE_LINK_SENDS: "1" }) {
  const socket = createServer();
  await new Promise((resolve) => socket.listen(0, "127.0.0.1", resolve));
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  const child = spawn(process.execPath, ["hosted.mjs"], { cwd: new URL("..", import.meta.url), env: { ...process.env, PORT: String(port), GRACE_GPU_BROKER_TOKEN: token, GRACE_DESK_LOCAL: "0", ANTHROPIC_API_KEY: "", ELEVENLABS_API_KEY: "", GRACE_LINK_SENDS: "", GRACE_PUBLIC_FIXTURES_ONLY: "", GRACE_LINK_SPEECH: "", ...extra }, stdio: "ignore" });
  const base = `http://127.0.0.1:${port}`;
  async function post(path, body, headers = {}) {
    const r = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
    return { status: r.status, body: r.status === 204 ? null : await r.json() };
  }
  try {
    for (let i = 0; i < 50; i++) {
      const ready = await fetch(base + "/health").then((r) => r.ok).catch(() => false);
      if (ready) break;
      await sleep(100);
    }
    assert.equal(await fetch(base + "/health").then((r) => r.text()), "ok");
    await run(base, post);
  } finally {
    child.kill();
    await once(child, "exit");
  }
}

test("hosted static fixture remains offline without credentials", () => hosted("", async (base, post) => {
  const page = await fetch(base);
  assert.match(page.headers.get("content-security-policy"), /connect-src 'none'/);
  assert.match(await page.text(), /const LIVE = false/);
  assert.equal((await post("/api/grace", QUESTION)).status, 404);
  assert.equal((await post("/api/read", { text: "sample" })).status, 404);
}));

test("the public link sends nothing by default, even with a GPU token set", () => hosted(TOKEN, async (base, post) => {
  const page = await fetch(base).then((r) => r.text());
  assert.match(page, /const LIVE = false/);
  assert.match(page, /const MODEL_READ = false/);
  assert.match(page, /connect-src 'none'/);
  assert.equal((await post("/api/gpu/work", {}, AUTH)).status, 404);
}, {}));

test("the sends switch disables GPU chat even when public fixtures and a token are configured", () => hosted(TOKEN, async (base, post) => {
  const page = await fetch(base);
  assert.match(page.headers.get("content-security-policy"), /connect-src 'none'/);
  assert.equal((await page.text()).match(/const CHAT = (true|false)/)?.[1], "false");
  assert.equal((await post("/api/desk", QUESTION)).status, 404);
  assert.equal((await post("/api/speech", { audio: "aaaa" })).status, 404);
  assert.equal((await post("/api/gpu/work", {}, AUTH)).status, 404);
}, { GRACE_LINK_SENDS: "0", GRACE_PUBLIC_FIXTURES_ONLY: "1", GRACE_LINK_SPEECH: "1" }));

test("hosted GPU endpoints authenticate, validate and return checked results", () => hosted(TOKEN, async (base, post) => {
  const page = await fetch(base).then((r) => r.text());
  assert.match(page, /const LIVE = true/);
  assert.match(page, /const MODEL_READ = true/);
  assert.equal((await post("/api/gpu/work", {})).status, 401);
  assert.equal((await post("/api/gpu/result", {})).status, 401);
  assert.equal((await post("/api/gpu/heartbeat", {})).status, 401);
  assert.equal((await post("/api/grace", QUESTION)).status, 503);
  assert.equal((await post("/api/grace", { question: "" })).status, 400);
  assert.equal((await post("/api/grace", { question: "x".repeat(210_000) })).status, 413);
  assert.equal((await post("/api/grace", { ...QUESTION, docs: [{ id: "fake", text: "x" }] })).status, 400);
  assert.equal((await post("/api/read", { text: "x".repeat(30_001) })).status, 400);

  const worker = post("/api/gpu/work", {}, AUTH);
  await sleep(100);
  const queued = await post("/api/grace", QUESTION);
  assert.equal(queued.status, 202);
  const work = (await worker).body;
  assert.equal(work.job, queued.body.id);
  assert.equal(work.kind, "grace");
  const doc = work.payload.docs[0];
  const quote = doc.text.split("\n").find((line) => line.length > 10);
  const answer = { answer: "Test answer", cites: [{ doc_id: doc.id, quote }, { doc_id: doc.id, quote: "invented clause 77777" }], dropped: [], items: [999], model: "qwen3.8:27b" };
  const completed = { job: work.job, claim: work.claim, reply: { status: 200, body: answer } };
  assert.equal((await post("/api/gpu/result", completed)).status, 401);
  assert.equal((await post("/api/gpu/result", { ...completed, claim: "wrong" }, AUTH)).status, 404);
  assert.equal((await post("/api/gpu/result", completed, AUTH)).status, 200);
  const result = await post("/api/grace/result", { id: queued.body.id });
  assert.equal(result.status, 200);
  assert.equal(result.body.cites.length, 1);
  assert.equal(result.body.dropped.length, 1);
  assert.equal(result.body.items.length, 0);
  assert.equal((await post("/api/gpu/result", completed, AUTH)).status, 200);
  assert.equal((await post("/api/grace/result", { id: "z".repeat(32) })).status, 404);

  const document = await post("/api/read", { text: "A synthetic document.", name: "Example.txt" });
  assert.equal(document.status, 202);
  const readWork = (await post("/api/gpu/work", {}, AUTH)).body;
  assert.equal(readWork.kind, "read");
  assert.equal(readWork.payload.text, "A synthetic document.");
  // The link never takes the worker's report on trust: a claimed figure that isn't in the file is dropped.
  const report = { found: [{ key: "storeys", label: "Number of storeys", items: [{ line: 1, quote: "made up", display: "99" }] }], figures: 99 };
  const facts = [{ key: "storeys", value: 99, quote: "A synthetic document." }];
  assert.equal((await post("/api/gpu/result", { job: readWork.job, claim: readWork.claim, reply: { status: 200, body: { model: "qwen3.8:27b", report, facts } } }, AUTH)).status, 200);
  const read = (await post("/api/grace/result", { id: document.body.id })).body;
  assert.equal(read.report.figures, 0);
  assert.equal(read.candidates, 1);
  assert.equal(read.accepted, 0);
  assert.equal(read.rechecked, true);
}));

test("public GPU desk checks edits and keeps uploaded review text out of both queues", () => hosted(TOKEN, async (base, post) => {
  const page = await fetch(base).then((r) => r.text());
  assert.equal(page.match(/const CHAT = (true|false)/)?.[1], "true");
  assert.equal(page.match(/const MODEL_READ = (true|false)/)?.[1], "false");
  const marker = "PRIVATE-UPLOADED-TEXT-FIXTURE-4816";
  assert.equal((await post("/api/read", { text: marker })).status, 404);

  const originals = loadPackage(fileURLToPath(new URL("../docs/maple-ridge/", import.meta.url)));
  const docs = originals.map((doc) => ({ ...doc, text: marker }));
  const worker = post("/api/gpu/work", {}, AUTH);
  await sleep(100);
  const queued = await post("/api/desk", { question: "Fix the statement for Unit 807", docs });
  assert.equal(queued.status, 202);
  const work = (await worker).body;
  assert.equal(work.job, queued.body.id);
  assert.equal(work.kind, "desk");
  assert(!JSON.stringify(work.payload).includes(marker));
  assert.equal(work.payload.mapleDocs[0].text, originals[0].text);

  const sale = { doc_id: "lc-807-soa", line: 3, find: "Sale price: $698,900.", replace: "Sale price: $689,900." };
  const balance = { doc_id: "lc-807-soa", line: 6, find: "Balance due on closing: $564,832.40.", replace: "Balance due on closing: $555,832.40." };
  const quote = { doc_id: "lc-807-aps", quote: "1.1 The Purchase Price is $689,900." };
  const body = {
    answer: "I found two corrections.",
    cites: [quote, { ...quote, quote: "Fictitious quote not in the agreement" }],
    edits: [sale, balance, { ...sale, find: "Fictitious line not in the statement" }],
    draft: "Please see our proposed corrections.",
    open: "unit:807",
    model: "qwen3.8:27b",
  };
  const result = { job: work.job, claim: work.claim, reply: { status: 200, body } };
  assert.equal((await post("/api/gpu/result", result)).status, 401);
  assert.equal((await post("/api/gpu/result", result, AUTH)).status, 200);
  const checked = await post("/api/grace/result", { id: queued.body.id });
  assert.equal(checked.status, 200);
  assert.deepEqual(checked.body.cites.map((cite) => cite.quote), [quote.quote]);
  assert.deepEqual(checked.body.edits.map((edit) => edit.replace), [sale.replace, balance.replace]);
  assert.equal(checked.body.dropped.length, 1);
  assert.equal(checked.body.editsDropped.length, 1);
  assert.equal(checked.body.draft, body.draft);
  assert.equal(checked.body.open, "unit:807");

  const legacy = await post("/api/grace", { ...QUESTION, docs });
  assert.equal(legacy.status, 202);
  const legacyWork = (await post("/api/gpu/work", {}, AUTH)).body;
  assert.equal(legacyWork.kind, "grace");
  assert(!JSON.stringify(legacyWork.payload).includes(marker));
  assert.equal(legacyWork.payload.docs[0].text, originals[0].text);
}, { GRACE_LINK_SENDS: "1", GRACE_PUBLIC_FIXTURES_ONLY: "1" }));

test("dictation queues bounded PCM and returns editable text without starting a desk question", () => hosted(TOKEN, async (base, post) => {
  assert.match(await fetch(base).then((r) => r.text()), /const SPEECH = true/);
  assert.equal((await post("/api/speech", { audio: "aaaa" })).status, 400);
  assert.equal((await post("/api/speech", { audio: "/".repeat(520_000) })).status, 413);
  const audio = Buffer.alloc(16_000).toString("base64");
  const worker = post("/api/gpu/work", {}, AUTH);
  await sleep(100);
  const queued = await post("/api/speech", { audio, docs: "should not be forwarded" });
  assert.equal(queued.status, 202);
  const { job, claim, kind, payload } = (await worker).body;
  assert.equal(kind, "speech");
  assert.deepEqual(payload, { audio });
  const text = "Fix the statement for unit 807.";
  const reply = { status: 200, body: { text } };
  assert.equal((await post("/api/gpu/result", { job, claim, reply })).status, 401);
  assert.equal((await post("/api/gpu/result", { job, claim, reply }, AUTH)).status, 200);
  assert.deepEqual(await post("/api/grace/result", { id: queued.body.id }), { status: 200, body: { text } });
}, { GRACE_LINK_SENDS: "1", GRACE_PUBLIC_FIXTURES_ONLY: "1", GRACE_LINK_SPEECH: "1" }));
