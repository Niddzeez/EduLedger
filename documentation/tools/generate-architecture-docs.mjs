import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, "..", "..");
export const GENERATED_DIR = path.join(ROOT, "documentation", "generated");

const ROUTE_MOUNTS = new Map([
  ["backend/src/auth/routes/auth.routes.ts", "/api/auth"],
  ["backend/src/system/routes/reconciliation.routes.ts", "/api/system"],
  ["backend/src/identity/routes/students.routes.ts", "/api/students"],
  ["backend/src/identity/routes/classes.routes.ts", "/api/classes"],
  ["backend/src/identity/routes/sections.routes.ts", "/api/sections"],
  ["backend/src/identity/routes/teachers.routes.ts", "/api/teachers"],
  ["backend/src/academics/routes/academicYear.routes.ts", "/api/academic-year-system"],
  ["backend/src/finance/routes/academic-years.routes.ts", "/api/academic-years"],
  ["backend/src/finance/routes/ledgers.routes.ts", "/api/ledgers"],
  ["backend/src/finance/routes/expenses.routes.ts", "/api/expenses"],
  ["backend/src/finance/routes/receipts.routes.ts", "/api/students/:studentId/receipts"],
  ["backend/src/finance/routes/reports.routes.ts", "/api/reports"],
  ["backend/src/finance/routes/receipt-detail.routes.ts", "/api/receipts"],
  ["backend/src/system/routes/activity.routes.ts", "/api/system/activity"],
  ["backend/src/system/routes/financeConsistency.routes.ts", "/api/system"],
  ["backend/src/system/routes/ledgerReplay.routes.ts", "/api/system"],
  ["backend/src/system/routes/ledgerTimeline.routes.ts", "/api/system"],
  ["backend/src/finance/routes/feeStructure.routes.ts", "/api/fee-structures"],
  ["backend/src/finance/routes/normalizedFinance.routes.ts", "/api/financial-accounts"],
  ["backend/src/finance/routes/normalizedReports.routes.ts", "/api/financial-reports"],
  ["backend/src/finance/routes/supply.routes.ts", "/api/supplies"],
  ["backend/src/finance/routes/trip.routes.ts", "/api/trips"],
  ["backend/src/academics/routes/calendar.routes.ts", "/api/calendar"],
  ["backend/src/dashboard/routes/dashboard.routes.ts", "/api/dashboard"],
  ["backend/src/dashboard/routes/bootstrap.routes.ts", "/api/dashboard/bootstrap"],
  ["backend/src/system/routes/health.routes.ts", "/health"],
]);

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) result.push(...walk(full));
    else result.push(full);
  }
  return result;
}

function read(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), "utf8");
}

function relative(fullPath) {
  return path.relative(ROOT, fullPath).replaceAll(path.sep, "/");
}

function hash(content) {
  // Keep generated manifests stable across Windows (CRLF) and Linux (LF).
  const text = Buffer.isBuffer(content) ? content.toString("utf8") : String(content);
  return crypto.createHash("sha256").update(text.replaceAll("\r\n", "\n")).digest("hex");
}

function endpoint(base, local) {
  const combined = (base + "/" + local).replaceAll(/\/+/g, "/");
  if (combined.length > 1 && combined.endsWith("/")) return combined.slice(0, -1);
  return combined;
}

function parseRoutes() {
  const rows = [];
  for (const [file, mount] of ROUTE_MOUNTS) {
    const source = read(file);
    const regex = /router\.(get|post|patch|put|delete)\s*\(\s*["']([^"']+)["']/g;
    let match;
    while ((match = regex.exec(source)) !== null) {
      rows.push({
        method: match[1].toUpperCase(),
        path: endpoint(mount, match[2]),
        source: file,
      });
    }
  }
  return rows.sort((a, b) => (a.path + " " + a.method).localeCompare(b.path + " " + b.method));
}

function extractLiteral(segment) {
  const quoteChars = ['"', "'", String.fromCharCode(96)];
  let start = -1;
  let quote = "";
  for (const candidate of quoteChars) {
    const index = segment.indexOf(candidate);
    if (index !== -1 && (start === -1 || index < start)) {
      start = index;
      quote = candidate;
    }
  }
  if (start === -1) return null;
  const end = segment.indexOf(quote, start + 1);
  if (end === -1) return null;
  return segment.slice(start + 1, end);
}

function parseFrontendApiUsage() {
  const files = walk(path.join(ROOT, "frontend", "src"))
    .filter((file) => /\.(ts|tsx)$/.test(file));
  const rows = [];
  for (const full of files) {
    const source = fs.readFileSync(full, "utf8");
    const regex = /apiClient\.(get|post|patch|put|delete)\b/g;
    let match;
    while ((match = regex.exec(source)) !== null) {
      const literal = extractLiteral(source.slice(match.index, match.index + 500));
      rows.push({
        method: match[1].toUpperCase(),
        path: literal || "(dynamic or unresolved path)",
        source: relative(full),
      });
    }
    if (source.includes("fetch(")) {
      rows.push({
        method: "FETCH",
        path: "(direct fetch; inspect source)",
        source: relative(full),
      });
    }
  }
  return rows.sort((a, b) => (a.source + " " + a.method + " " + a.path)
    .localeCompare(b.source + " " + b.method + " " + b.path));
}

function parseMongoModels() {
  const files = walk(path.join(ROOT, "backend", "src", "identity", "models"))
    .filter((file) => file.endsWith(".model.ts"));
  return files.map((full) => {
    const source = fs.readFileSync(full, "utf8");
    const modelMatch = source.match(/mongoose\.model\(\s*["']([^"']+)["']/);
    const fields = [];
    for (const line of source.split(/\r?\n/)) {
      const match = line.match(/^\s{8}([A-Za-z_][A-Za-z0-9_]*)\s*:\s*\{/);
      if (match && !fields.includes(match[1])) fields.push(match[1]);
    }
    return {
      model: modelMatch ? modelMatch[1] : "(model name unresolved)",
      source: relative(full),
      fields,
    };
  }).sort((a, b) => a.model.localeCompare(b.model));
}

function parsePostgresSchema() {
  const tables = [];
  const foreignKeys = [];
  const views = [];
  const files = walk(path.join(ROOT, "backend", "sql"))
    .filter((file) => file.endsWith(".sql"))
    .sort();

  for (const full of files) {
    const source = fs.readFileSync(full, "utf8");
    const tableRegex = /CREATE TABLE(?: IF NOT EXISTS)?\s+(?:public\.)?([A-Za-z_][A-Za-z0-9_]*)\s*\(([\s\S]*?)\n\);/g;
    let tableMatch;
    while ((tableMatch = tableRegex.exec(source)) !== null) {
      const columns = [];
      for (const line of tableMatch[2].split(/\r?\n/)) {
        const trimmed = line.trim().replace(/,$/, "");
        const column = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s+([A-Za-z][A-Za-z0-9_]*(?:\([^)]*\))?(?:\[\])?)/);
        if (column && !/^(CONSTRAINT|REFERENCES|CHECK|PRIMARY|UNIQUE|FOREIGN|EXCLUDE|AND|OR)\b/i.test(trimmed)) {
          columns.push({ name: column[1], type: column[2] });
        }
      }
      tables.push({ name: tableMatch[1], columns, source: relative(full) });
    }

    const fkRegex = /ALTER TABLE ONLY\s+(?:public\.)?([A-Za-z_][A-Za-z0-9_]*)[\s\S]*?FOREIGN KEY\s*\(([^)]+)\)\s*[\s\S]*?REFERENCES\s+(?:public\.)?([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]+)\)/g;
    let fkMatch;
    while ((fkMatch = fkRegex.exec(source)) !== null) {
      foreignKeys.push({
        fromTable: fkMatch[1],
        fromColumn: fkMatch[2].trim(),
        toTable: fkMatch[3],
        toColumn: fkMatch[4].trim(),
      });
    }

    const inlineFkRegex = /([A-Za-z_][A-Za-z0-9_]*)\s+[^,\n]+?REFERENCES\s+(?:public\.)?([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]+)\)/g;
    for (const table of tables.filter((item) => item.source === relative(full))) {
      const tableMatch = source.match(new RegExp("CREATE TABLE(?: IF NOT EXISTS)?\\s+(?:public\\.)?" + table.name + "\\s*\\(([\\s\\S]*?)\\n\\);"));
      if (!tableMatch) continue;
      let inlineMatch;
      while ((inlineMatch = inlineFkRegex.exec(tableMatch[1])) !== null) {
        foreignKeys.push({
          fromTable: table.name,
          fromColumn: inlineMatch[1],
          toTable: inlineMatch[2],
          toColumn: inlineMatch[3].trim(),
        });
      }
    }

    const viewRegex = /CREATE (?:MATERIALIZED )?VIEW\s+(?:public\.)?([A-Za-z_][A-Za-z0-9_]*)/g;
    let viewMatch;
    while ((viewMatch = viewRegex.exec(source)) !== null) views.push(viewMatch[1]);
  }

  return { source: files.map((file) => relative(file)), tables, foreignKeys, views };
}

function markdownTable(headers, rows) {
  const lines = [
    "| " + headers.join(" | ") + " |",
    "| " + headers.map(() => "---").join(" | ") + " |",
  ];
  for (const row of rows) {
    lines.push("| " + row.map((value) => String(value).replaceAll("|", "\\|")).join(" | ") + " |");
  }
  return lines.join("\n");
}

function renderApiInventory(routes) {
  const rows = routes.map((row) => [row.method, row.path, row.source]);
  return "# Generated API Inventory\n\n"
    + "This file is generated from route handlers mounted by backend/src/app.ts.\n\n"
    + markdownTable(["Method", "Path", "Route source"], rows) + "\n";
}

function renderFrontendUsage(rows) {
  const body = rows.map((row) => [row.method, row.path, row.source]);
  return "# Generated Frontend API Usage\n\n"
    + "This file is generated from apiClient and direct fetch references under frontend/src.\n\n"
    + markdownTable(["Method", "Path expression", "Frontend source"], body) + "\n";
}

function renderMongoModels(models) {
  const rows = models.map((model) => [
    model.model,
    model.source,
    model.fields.length ? model.fields.join(", ") : "(nested or unresolved)",
  ]);
  return "# Generated MongoDB Model Inventory\n\n"
    + "This file is generated from Mongoose model files under backend/src/identity/models.\n\n"
    + markdownTable(["Model", "Source", "Top-level fields detected"], rows) + "\n";
}

function renderPostgresSchema(schema) {
  const blocks = [];
  for (const table of schema.tables) {
    const fields = table.columns.slice(0, 30).map((column) => "        " + column.name + " " + column.type);
    blocks.push("    " + table.name + " {\n" + fields.join("\n") + "\n    }");
  }
  const relations = schema.foreignKeys.map((fk) =>
    "    " + fk.fromTable + " }o--|| " + fk.toTable + " : " + fk.fromColumn
  );
  const diagram = ["~~~mermaid", "erDiagram"].concat(blocks, relations, ["~~~"]).join("\n");
  const tableRows = schema.tables.map((table) => [
    table.name,
    table.columns.map((column) => column.name + " " + column.type).join(", "),
  ]);
  return "# Generated PostgreSQL Schema Inventory\n\n"
    + "This file is generated from all SQL files under backend/sql/.\n\n"
    + "## Entity relationship diagram\n\n" + diagram + "\n\n"
    + "## Tables\n\n" + markdownTable(["Table", "Columns detected"], tableRows) + "\n\n"
    + "## Views\n\n"
    + (schema.views.length ? schema.views.map((view) => "- " + view).join("\n") : "- None detected") + "\n";
}

function renderGraph(routes, models, schema) {
  const routeDomains = Array.from(new Set(
    routes.map((row) => row.path.split("/").slice(0, 3).join("/"))
  )).sort();
  const lines = [
    "flowchart LR",
    "    Browser[React frontend]",
    "    API[Express API]",
    "    Mongo[(MongoDB)]",
    "    PG[(PostgreSQL)]",
    "    Browser --> API",
    "    API --> Mongo",
    "    API --> PG",
    "    API --> Audit[Financial audit log]",
    "    API --> Reports[Reports and receipts]",
  ];
  for (const domain of routeDomains) {
    const id = domain.replace(/[^A-Za-z0-9]/g, "_").replace(/^_+/, "") || "api";
    lines.push("    API --> " + id + "[" + domain + "]");
  }
  for (const model of models) {
    const id = "mongo_" + model.model.replace(/[^A-Za-z0-9]/g, "_");
    lines.push("    Mongo --> " + id + "[" + model.model + "]");
  }
  for (const table of schema.tables) {
    lines.push("    PG --> pg_" + table.name + "[" + table.name + "]");
  }
  return lines.join("\n") + "\n";
}

export function buildOutputs() {
  const sourceFiles = [
    ...walk(path.join(ROOT, "backend", "src")).filter((file) => file.endsWith(".ts")),
    ...walk(path.join(ROOT, "frontend", "src")).filter((file) => /\.(ts|tsx)$/.test(file)),
    ...walk(path.join(ROOT, "backend", "sql")).filter((file) => file.endsWith(".sql")),
  ].sort();

  const sourceHashes = {};
  for (const file of sourceFiles) sourceHashes[relative(file)] = hash(fs.readFileSync(file));

  const routes = parseRoutes();
  const frontendUsage = parseFrontendApiUsage();
  const mongoModels = parseMongoModels();
  const postgres = parsePostgresSchema();

  return {
    "api-inventory.md": renderApiInventory(routes),
    "frontend-api-usage.md": renderFrontendUsage(frontendUsage),
    "mongo-models.md": renderMongoModels(mongoModels),
    "postgres-schema.md": renderPostgresSchema(postgres),
    "system-graph.mmd": renderGraph(routes, mongoModels, postgres),
    "manifest.json": JSON.stringify({
      generator: "documentation/tools/generate-architecture-docs.mjs",
      sourceHashes,
      routeCount: routes.length,
      frontendApiReferenceCount: frontendUsage.length,
      mongoModelCount: mongoModels.length,
      postgresTableCount: postgres.tables.length,
    }, null, 2) + "\n",
  };
}

export function writeOutputs(outputs = buildOutputs()) {
  fs.mkdirSync(GENERATED_DIR, { recursive: true });
  for (const [name, content] of Object.entries(outputs)) {
    fs.writeFileSync(path.join(GENERATED_DIR, name), content, "utf8");
  }
}

const runningDirectly = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (runningDirectly) {
  writeOutputs();
  console.log("Generated architecture documentation in " + path.relative(ROOT, GENERATED_DIR));
}
