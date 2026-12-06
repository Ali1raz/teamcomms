#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const BASELINE_PATH = path.join(ROOT, "comment-baseline.json");
const SCOPE = [
  "app",
  "components",
  "lib",
  "hooks",
  "realtime",
  "prisma",
  "proxy.ts",
  "instrumentation.ts",
  "layouts",
  "editor",
];
const EXCLUDED_PREFIXES = [
  "components/ui/",
  "components/reui/",
  "components/docs-sidebar/",
  "layouts/docs/",
  "app/docs/",
  "generated/",
  "graphify-out/",
  ".next/",
  "node_modules/",
];
const SOURCE_EXT = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const EXCLUDED_FILE = /\.d\.ts$/;

function walk(relative) {
  const absolute = path.join(ROOT, relative);
  const stat = fs.statSync(absolute, { throwIfNoEntry: false });
  if (!stat) return [];
  if (stat.isFile()) return [relative];

  return fs.readdirSync(absolute, { withFileTypes: true }).flatMap((entry) => {
    const child = `${relative}/${entry.name}`;
    if (entry.isDirectory()) {
      if (entry.name.startsWith(".")) return [];
      if (EXCLUDED_PREFIXES.includes(`${child}/`)) return [];
      return walk(child);
    }
    return SOURCE_EXT.has(path.extname(entry.name)) &&
      !EXCLUDED_FILE.test(entry.name)
      ? [child]
      : [];
  });
}

function countComments(text) {
  let count = 0;
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (
      trimmed.startsWith("//") ||
      trimmed.startsWith("/*") ||
      trimmed.startsWith("*/") ||
      trimmed.startsWith("*")
    ) {
      count++;
      continue;
    }
    if (trimmed.includes("{/*")) {
      count++;
      continue;
    }
    const index = line.indexOf("//");
    if (index === -1) continue;
    const before = line.slice(0, index);
    if (!before.endsWith(":") && !before.includes("://")) count++;
  }
  return count;
}

const counts = new Map();
for (const entry of SCOPE) {
  for (const file of walk(entry)) {
    const text = fs.readFileSync(path.join(ROOT, file), "utf8");
    const count = countComments(text);
    if (count > 0) counts.set(file, count);
  }
}

const sorted = [...counts.entries()].sort(([a], [b]) => a.localeCompare(b));
const total = sorted.reduce((sum, [, count]) => sum + count, 0);

if (process.argv.includes("--update")) {
  const files = Object.fromEntries(sorted);
  fs.writeFileSync(
    BASELINE_PATH,
    `${JSON.stringify({ total, files }, null, 2)}\n`
  );
  console.log(
    `Comment baseline updated: ${total} lines across ${sorted.length} files.`
  );
  process.exit(0);
}

if (!fs.existsSync(BASELINE_PATH)) {
  console.error("comment-baseline.json is missing. Run: pnpm comments:update");
  process.exit(1);
}

const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, "utf8"));
const violations = sorted.filter(
  ([file, count]) => count > (baseline.files[file] ?? 0)
);

if (violations.length > 0) {
  console.error(
    "New comments are not allowed. Keep the non-obvious why in code or an ADR."
  );
  for (const [file, count] of violations) {
    console.error(
      `  ${file}: ${count} (baseline ${baseline.files[file] ?? 0})`
    );
  }
  console.error(
    "If a comment is a justified why-comment, run: pnpm comments:update"
  );
  process.exit(1);
}

console.log(`Comments: ${total} lines (baseline ${baseline.total}).`);
