import { readdirSync, readFileSync } from "node:fs";
import { join, basename } from "node:path";

export function loadPackage(dir) {
  return readdirSync(dir).filter((f) => f.endsWith(".md")).sort()
    .map((f) => ({ id: basename(f, ".md"), text: readFileSync(join(dir, f), "utf8") }));
}

export function loadPrecedents(dir) {
  const names = { "birch-hill": ["Birch Hill Residences", 2023], lakeshore: ["Lakeshore Commons", 2025] };
  return readdirSync(dir).filter((d) => names[d]).map((d) => ({ project: names[d][0], year: names[d][1], docs: loadPackage(join(dir, d)) }));
}
