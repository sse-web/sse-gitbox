import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const API_DIR = path.join(ROOT, "src", "app", "api");
const OUT_FILE = path.join(ROOT, "src", "lib", "generated-api-routes.json");
const SERVICE_NAME = "SSE GitBox";
const HTTP_METHODS = ["GET", "POST", "PATCH", "PUT", "DELETE"];
const PUBLIC_PREFIXES = ["/api/auth/", "/api/endpoints", "/api/health"];

function walkRouteFiles(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkRouteFiles(full, acc);
    } else if (/^route\.(ts|tsx|js|mjs)$/.test(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

function filePathToApiRoute(filePath) {
  const relDir = path.relative(API_DIR, path.dirname(filePath));
  const segments = relDir
    .split(path.sep)
    .filter(Boolean)
    .filter((seg) => !(seg.startsWith("(") && seg.endsWith(")")));
  return segments.length > 0 ? `/api/${segments.join("/")}` : "/api";
}

function extractExportedMethods(source) {
  const found = new Set();
  for (const m of HTTP_METHODS) {
    const fnRe = new RegExp(`export\\s+(?:async\\s+)?function\\s+${m}\\b`);
    const varRe = new RegExp(`export\\s+(?:const|let|var)\\s+${m}\\b`);
    const namedRe = new RegExp(`export\\s*\\{[^}]*\\b${m}\\b[^}]*\\}`);
    if (fnRe.test(source) || varRe.test(source) || namedRe.test(source)) {
      found.add(m);
    }
  }
  return HTTP_METHODS.filter((m) => found.has(m));
}

function humanizeDescription(method, routePath) {
  const verbMap = {
    GET: "Read",
    POST: "Create / execute",
    PATCH: "Update",
    PUT: "Replace / save",
    DELETE: "Delete",
  };
  const cleanSegs = routePath
    .replace(/^\/api\/?/, "")
    .split("/")
    .filter(Boolean)
    .map((s) =>
      /^\[[^\]]+\]$/.test(s)
        ? s.slice(1, -1).replace(/^\.\.\./, "")
        : s.replace(/[-_]+/g, " ")
    );
  const label = cleanSegs.length > 0 ? cleanSegs.join(" / ") : "root";
  return `${verbMap[method] || method} ${label} (${SERVICE_NAME}).`;
}

function isProtectedRoute(routePath, source) {
  if (PUBLIC_PREFIXES.some((p) => routePath === p || routePath.startsWith(p))) {
    return false;
  }
  return /\brequireWriteGuard\b|\brequireAuthenticatedUser\b|\bgetGitHubSession\b/i.test(
    source
  );
}

function scan() {
  const files = walkRouteFiles(API_DIR).sort();
  const endpoints = [];

  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    const routePath = filePathToApiRoute(file);
    const methods = extractExportedMethods(source);
    const isProtected = isProtectedRoute(routePath, source);
    const descMatch = source.match(/@route-desc:?\s*(.+)/i);
    const customDesc = descMatch ? descMatch[1].trim() : null;

    for (const method of methods) {
      endpoints.push({
        method,
        path: routePath,
        service: SERVICE_NAME,
        description: customDesc || humanizeDescription(method, routePath),
        protected: isProtected,
      });
    }
  }

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(
    OUT_FILE,
    JSON.stringify(
      {
        service: SERVICE_NAME,
        generatedAt: new Date().toISOString(),
        endpoints,
      },
      null,
      2
    ) + "\n",
    "utf8"
  );
  console.log(
    `[auto-route-finder] Discovered ${endpoints.length} endpoint(s) across ${files.length} route file(s).`
  );
}

scan();
