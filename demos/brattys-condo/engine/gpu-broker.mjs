// A single authenticated GPU worker pulls live questions over HTTPS. Jobs and
// answers are kept in memory for a limited time, with no document logging.
import { randomBytes, timingSafeEqual } from "node:crypto";

const ticket = () => randomBytes(24).toString("base64url");
const MAX_AGE = 12 * 60_000;
const RESULT_AGE = 2 * 60_000;

export function createGpuBroker(token, normalizeReply = (_kind, _payload, reply) => reply, now = Date.now) {
  const secret = Buffer.from(`Bearer ${token}`);
  const jobs = new Map();
  const waiters = new Set();
  let lastContact = 0;
  let contacted = false;

  function prune() {
    for (const [id, job] of jobs) {
      if (now() >= job.expires) {
        jobs.delete(id);
      } else if ((job.state === "running" && now() - job.heartbeat > 90_000) || (job.state === "queued" && now() - lastContact > 90_000)) {
        delete job.payload;
        job.reply = { status: 503, body: { error: "The private GPU disconnected. Please try again." } };
        job.state = "done";
        job.expires = now() + RESULT_AGE;
      }
    }
  }

  const timer = setInterval(prune, 30_000);
  timer.unref();

  function authorized(header) {
    const given = Buffer.from(String(header || ""));
    return given.length === secret.length && timingSafeEqual(given, secret);
  }

  function wake() {
    for (const waiter of waiters) waiter();
    waiters.clear();
  }

  function enqueue(kind, payload) {
    prune();
    const active = [...jobs.values()].filter((j) => j.state !== "done");
    if ((!contacted || now() - lastContact > 60_000) && !active.some((j) => j.state === "running")) {
      return { error: "The private GPU is offline. Please try again shortly.", status: 503 };
    }
    if (active.length >= 2 || jobs.size >= 128) {
      return { error: "Grace is busy with another question. Please try again shortly.", status: 429 };
    }
    const id = ticket();
    jobs.set(id, { id, kind, payload, state: "queued", expires: now() + MAX_AGE });
    wake();
    return { id };
  }

  function claim() {
    prune();
    if ([...jobs.values()].some((j) => j.state === "running")) return null;
    const job = [...jobs.values()].find((j) => j.state === "queued");
    if (!job) return null;
    job.state = "running";
    job.claim = ticket();
    job.heartbeat = now();
    return { job: job.id, claim: job.claim, kind: job.kind, payload: job.payload };
  }

  async function work(waitMs = 20_000) {
    lastContact = now();
    contacted = true;
    const ready = claim();
    if (ready || !waitMs) return ready;
    await new Promise((resolve) => {
      function done() {
        clearTimeout(timeout);
        waiters.delete(done);
        resolve();
      }
      const timeout = setTimeout(done, waitMs);
      waiters.add(done);
    });
    lastContact = now();
    return claim();
  }

  function heartbeat(id, claimId) {
    prune();
    const job = jobs.get(id);
    if (!job || job.claim !== claimId || job.state !== "running") return false;
    job.heartbeat = now();
    lastContact = now();
    return true;
  }

  function finish(id, claimId, reply) {
    prune();
    const job = jobs.get(id);
    if (!job || job.claim !== claimId) return false;
    if (job.state === "done") return Boolean(job.finished);
    if (job.state !== "running") return false;
    job.reply = normalizeReply(job.kind, job.payload, reply);
    delete job.payload;
    job.state = "done";
    job.finished = true;
    job.expires = now() + RESULT_AGE;
    lastContact = now();
    wake();
    return true;
  }

  function result(id) {
    prune();
    const job = jobs.get(id);
    if (!job) return { status: 404, body: { error: "The question expired or the service restarted. Please ask again." } };
    if (job.state !== "done") return { status: 202, body: { id } };
    return { status: job.reply.status, body: job.reply.body };
  }

  return { authorized, enqueue, work, heartbeat, finish, result };
}
