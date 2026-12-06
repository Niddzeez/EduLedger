import fs from "node:fs";
import path from "node:path";
import { buildOutputs, GENERATED_DIR, ROOT } from "./generate-architecture-docs.mjs";

const requiredDocs = [
  "documentation/README.md",
  "documentation/knowledge-base.md",
  "documentation/current-state/README.md",
  "documentation/current-state/backend.md",
  "documentation/current-state/api-contracts.md",
  "documentation/current-state/data-model.md",
  "documentation/current-state/frontend.md",
  "documentation/current-state/finance-flow.md",
  "documentation/current-state/reconciliation-and-defects.md",
];

const failures = [];

for (const relativePath of requiredDocs) {
  if (!fs.existsSync(path.join(ROOT, relativePath))) {
    failures.push("Missing required documentation: " + relativePath);
  }
}

const expected = buildOutputs();
for (const [name, content] of Object.entries(expected)) {
  const file = path.join(GENERATED_DIR, name);
  if (!fs.existsSync(file)) {
    failures.push("Missing generated file: documentation/generated/" + name);
    continue;
  }
  const actual = fs.readFileSync(file, "utf8");
  if (actual !== content) {
    failures.push("Generated file is stale: documentation/generated/" + name);
  }
}

if (failures.length > 0) {
  console.error("Architecture validation failed:");
  for (const failure of failures) console.error("- " + failure);
  console.error("\nRun: npm run docs:architecture");
  process.exit(1);
}

console.log("Architecture documentation is present and generated files are current.");
