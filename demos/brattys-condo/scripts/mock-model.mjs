// Stand-in for a local model, for testing the model path without a GPU.
// It answers like a model would: the facts the built-in reader finds, a few in
// wording the built-in reader doesn't know, and one invented fact per document
// so the quote check has something to reject. It also answers questions.
import { createServer } from "node:http";
import { extractReference } from "../engine/engine.mjs";

const WORDS = { "two hundred and twelve": 212, "two hundred and fourteen": 214, "fifteen": 15, "ten": 10, "seven": 7 };
function looseFacts(text) {
  const out = [];
  for (const line of text.split("\n")) {
    let m;
    if ((m = line.match(/(two hundred and \w+) (?:homes|suites)/i)) && WORDS[m[1].toLowerCase()]) out.push({ key: "residential_units", value: WORDS[m[1].toLowerCase()], quote: line });
    if ((m = line.match(/on (\d+) floors/i))) out.push({ key: "storeys", value: Number(m[1]), quote: line });
    if ((m = line.match(/deposit[^.]*?(\d+) per cent/i))) out.push({ key: "deposit_pct", value: Number(m[1]), quote: line });
    if ((m = line.match(/cancel[^.]*?within (?:\w+ )?\((\d+)\) days/i))) out.push({ key: "rescission_days", value: Number(m[1]), quote: line });
  }
  return out;
}
const port = Number(process.env.PORT || 11999);
createServer((req, res) => {
  if (req.method === "GET" && req.url.startsWith("/v1/models")) { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ data: [{ id: process.env.MOCK_MODEL || "qwen3.8:27b" }] })); }
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const msgs = JSON.parse(body).messages;
    const content = msgs[msgs.length - 1].content;
    res.setHeader("content-type", "application/json");
    const native = req.url.startsWith("/api/chat");
    const wrap = (content) => JSON.stringify(native ? { message: { content } } : { choices: [{ message: { content } }] });
    if (/^You are Grace/.test(msgs[0].content)) {
      const line = (content.match(/\d+\| (.*rescind.*)/) || [])[1] || "";
      const answer = { answer: "The agreement gives 7 days to rescind; the disclosure statement gives 10.", cites: [{ doc_id: "04-agreement-of-purchase-and-sale", quote: line.trim() }, { doc_id: "01-disclosure-statement", quote: "a made-up sentence that is not in the documents" }], item_numbers: [1] };
      return res.end(wrap(JSON.stringify(answer)));
    }
    const id = content.match(/Document id: (.+)/)[1].trim();
    const text = content.split("<document>\n")[1].split("\n</document>")[0];
    const facts = [...extractReference([{ id, text }]).map(({ key, value, quote }) => ({ key, value, quote })), ...looseFacts(text)];
    facts.push({ key: "deposit_pct", value: 5, quote: "The Purchaser may pay a reduced deposit of 5% of the Purchase Price." });
    res.end(wrap(`<think>reading</think>${JSON.stringify({ facts })}`));
  });
}).listen(port, "127.0.0.1", () => console.log(`mock model on 127.0.0.1:${port}`));
