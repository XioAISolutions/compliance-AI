import { mkdirSync, writeFileSync } from "node:fs";
import { render } from "./render.mjs";
const out = new URL("../dist/maple-ridge-demo.html", import.meta.url).pathname;
mkdirSync(new URL("../dist", import.meta.url).pathname, { recursive: true });
writeFileSync(out, render("static"));
console.log(`wrote ${out}`);
