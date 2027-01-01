// A model request owns one exclusive Video Desk lease. Browsing the page and
// using the browser's built-in checks do not acquire a lease.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

const DESK = "http://127.0.0.1:8771";
const TOKEN = process.env.GRACE_DESK_TOKEN_FILE || "/workspace/slava/video-desk-state/condo-token";
export const DESK_MODEL = process.env.MODEL || "qwen3.8:27b";
export const DESK_OLLAMA = "http://127.0.0.1:11439";

async function callDesk(action, id, timeout = 10000) {
  const token = readFileSync(TOKEN, "utf8").trim();
  const res = await fetch(`${DESK}/api/condo/${action}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ id }),
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) throw new Error(`Video Desk ${action} returned ${res.status}`);
  if (!(await res.json()).ok) throw new Error(`Video Desk ${action} was refused`);
}

export async function withDeskLease(work) {
  const id = randomUUID();
  let heartbeat;
  let inFlight = Promise.resolve();
  try {
    await callDesk("acquire", id, 245000);
    heartbeat = setInterval(() => {
      inFlight = callDesk("heartbeat", id).catch(() => console.error("Video Desk lease heartbeat unavailable"));
    }, 20000);
    heartbeat.unref();
    return await work();
  } finally {
    clearInterval(heartbeat);
    await inFlight;
    // Even a timed-out acquire might have succeeded at the Desk, so attempt
    // release for every id. A missed release also expires at the Desk.
    await callDesk("release", id).catch(() => console.error("Video Desk lease release unavailable"));
  }
}
