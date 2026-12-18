import { readdirSync, readFileSync } from "node:fs";
import { join, basename } from "node:path";

export function loadPackage(dir) {
  return readdirSync(dir).filter((f) => f.endsWith(".md")).sort()
    .map((f) => ({ id: basename(f, ".md"), text: readFileSync(join(dir, f), "utf8") }));
}
