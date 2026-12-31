// Offline: makes images with known colors and checks what the extract-colors job finds in them. Reads no settings, database or network.
//   (no flag)  print the results and update the table in docs/COLOR_SEARCH.md
//   --check    print the results, and fail if any image is outside the limits; used by CI
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cases, limits, score } from "../colors.js";

const flags = process.argv.slice(2);
const unknown = flags.find(flag => flag !== "--check");
if (unknown) throw new Error(`Unknown option ${unknown}`);

const rows: string[] = [];
let failed = 0;
for (const item of cases) {
  const { palette, color, dominant, weight, passed } = await score(item);
  if (!passed) failed++;
  const found = palette.map(entry => `${entry.hex} ${Math.round(entry.weight * 100)}%`).join(", ");
  console.log(`${passed ? "ok  " : "FAIL"} ${item.kind.padEnd(8)} ${item.name.padEnd(30)} main ${dominant.toFixed(1).padStart(4)}  color ${color.toFixed(1).padStart(4)}  weight ${weight.toFixed(3)}  ${found}`);
  rows.push(`| ${item.kind} | ${item.name} | ${dominant.toFixed(1)} | ${color.toFixed(1)} | ${item.kind === "gradient" ? "-" : weight.toFixed(2)} | ${found} |`);
}
console.log(`${cases.length - failed} of ${cases.length} within the limits: ${JSON.stringify(limits)}`);
if (failed) process.exitCode = 1;
else if (!flags.includes("--check")) {
  const path = fileURLToPath(new URL("../../../docs/COLOR_SEARCH.md", import.meta.url)), start = "<!-- results: written by npm run eval:colors -->\n", end = "<!-- end of results -->";
  const text = readFileSync(path, "utf8").replace(/\r\n/g, "\n"), from = text.indexOf(start), to = text.indexOf(end);
  if (from < 0 || to < from) throw new Error("docs/COLOR_SEARCH.md has no place for the results.");
  const table = ["| Kind | Image | Main color | Colors | Weights | Palette |", "| --- | --- | ---: | ---: | ---: | --- |", ...rows].join("\n");
  writeFileSync(path, `${text.slice(0, from + start.length)}${table}\n${text.slice(to)}`);
  console.log("Updated docs/COLOR_SEARCH.md");
}
