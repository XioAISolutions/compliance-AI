// Stand-in for a local model, for testing the model path without a GPU.
// It answers like a model would, and adds one invented fact per document so
// the quote check has something to reject.
import { createServer } from "node:http";
import { extractReference } from "../engine/engine.mjs";

const port = Number(process.env.PORT || 11999);
createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const content = JSON.parse(body).messages[0].content;
    const id = content.match(/Document id: (.+)/)[1].trim();
    const text = content.split("<document>\n")[1].split("\n</document>")[0];
    const facts = extractReference([{ id, text }]).map(({ key, value, quote }) => ({ key, value, quote }));
    facts.push({ key: "deposit_pct", value: 5, quote: "The Purchaser may pay a reduced deposit of 5% of the Purchase Price." });
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ facts }) } }] }));
  });
}).listen(port, "127.0.0.1", () => console.log(`mock model on 127.0.0.1:${port}`));
