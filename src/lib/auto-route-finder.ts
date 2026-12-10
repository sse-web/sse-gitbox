import fs from "node:fs";
import path from "node:path";
import generatedManifest from "./generated-api-routes.json";

export type GitBoxHttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export interface DiscoveredRouteEndpoint {
  method: GitBoxHttpMethod;
  path: string;
  service: string;
  description: string;
  protected: boolean;
}

const SERVICE_NAME = "SSE GitBox";
const HTTP_METHODS: GitBoxHttpMethod[] = [
  "GET",
  "POST",
  "PATCH",
  "PUT",
  "DELETE",
];
const PUBLIC_PREFIXES = ["/api/auth/", "/api/endpoints", "/api/health"];

function walkRouteFiles(dir: string, acc: string[] = []): string[] {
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

function filePathToApiRoute(apiRoot: string, filePath: string): string {
  const relDir = path.relative(apiRoot, path.dirname(filePath));
  const segments = relDir
    .split(path.sep)
    .filter(Boolean)
    .filter((seg) => !(seg.startsWith("(") && seg.endsWith(")")));
  return segments.length > 0 ? `/api/${segments.join("/")}` : "/api";
}

function extractExportedMethods(source: string): GitBoxHttpMethod[] {
  const found = new Set<GitBoxHttpMethod>();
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

export function discoverGitBoxEndpoints(): {
  mode: "auto-fs" | "build-manifest";
  endpoints: DiscoveredRouteEndpoint[];
} {
  try {
    const apiRoot = path.join(process.cwd(), "src", "app", "api");
    if (fs.existsSync(apiRoot)) {
      const files = walkRouteFiles(apiRoot).sort();
      const endpoints: DiscoveredRouteEndpoint[] = [];
      for (const file of files) {
        const source = fs.readFileSync(file, "utf8");
        const routePath = filePathToApiRoute(apiRoot, file);
        const methods = extractExportedMethods(source);
        const descMatch = source.match(/@route-desc:?\s*(.+)/i);
        const isProtected =
          !PUBLIC_PREFIXES.some(
            (p) => routePath === p || routePath.startsWith(p)
          ) && /\brequireWriteGuard\b|\bgetValidGitHubSession\b/i.test(source);
        for (const method of methods) {
          endpoints.push({
            method,
            path: routePath,
            service: SERVICE_NAME,
            description: descMatch
              ? descMatch[1].trim()
              : `${method} ${routePath} (${SERVICE_NAME}).`,
            protected: isProtected,
          });
        }
      }
      if (endpoints.length > 0) {
        return { mode: "auto-fs", endpoints };
      }
    }
  } catch {
    /* fallback below */
  }

  return {
    mode: "build-manifest",
    endpoints: Array.isArray(generatedManifest?.endpoints)
      ? (generatedManifest.endpoints as DiscoveredRouteEndpoint[])
      : [],
  };
}
