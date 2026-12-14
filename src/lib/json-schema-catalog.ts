export interface JsonSchemaNode {
  $schema?: string;
  $ref?: string;
  title?: string;
  description?: string;
  markdownDescription?: string;
  type?: string | string[];
  enum?: unknown[];
  const?: unknown;
  default?: unknown;
  properties?: Record<string, JsonSchemaNode>;
  patternProperties?: Record<string, JsonSchemaNode>;
  additionalProperties?: boolean | JsonSchemaNode;
  items?: JsonSchemaNode | JsonSchemaNode[];
  required?: string[];
  allOf?: JsonSchemaNode[];
  anyOf?: JsonSchemaNode[];
  oneOf?: JsonSchemaNode[];
  definitions?: Record<string, JsonSchemaNode>;
  $defs?: Record<string, JsonSchemaNode>;
}

export interface JsonSchemaPreset {
  slug: string;
  name: string;
  description: string;
  fileMatch: string[];
  schemaUrl: string | null;
  fallbackSchema: JsonSchemaNode | null;
  defaultJson: string;
  builtin: boolean;
  createdBySub?: string | null;
}

export const LOCAL_SCHEMAS_STORAGE_KEY = "sse_gitbox_custom_json_schemas_v1";

export function slugifySchema(raw: string): string {
  return (raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export const PREDEFINED_JSON_SCHEMAS: JsonSchemaPreset[] = [
  {
    slug: "vercel",
    name: "vercel.json (Vercel)",
    description:
      "Vercel deployment settings: framework, git auto-deploy control, rewrites, redirects, headers, crons, and serverless functions.",
    fileMatch: ["vercel.json", ".vercel.json"],
    schemaUrl: "https://openapi.vercel.sh/vercel.json",
    builtin: true,
    defaultJson: JSON.stringify(
      {
        $schema: "https://openapi.vercel.sh/vercel.json",
        framework: "nextjs",
        git: {
          deploymentEnabled: {
            main: true,
          },
        },
        cleanUrls: true,
        headers: [
          {
            source: "/(.*)",
            headers: [
              {
                key: "X-Content-Type-Options",
                value: "nosniff",
              },
            ],
          },
        ],
      },
      null,
      2
    ) + "\n",
    fallbackSchema: {
      type: "object",
      additionalProperties: true,
      properties: {
        $schema: {
          type: "string",
          default: "https://openapi.vercel.sh/vercel.json",
          description: "JSON Schema URL for Vercel configuration.",
        },
        framework: {
          type: ["string", "null"],
          description: "Framework preset used by Vercel during builds.",
          enum: [
            "nextjs",
            "vite",
            "create-react-app",
            "remix",
            "astro",
            "nuxtjs",
            "sveltekit-1",
            "gatsby",
            "vue",
            "angular",
            "blitzjs",
            "docusaurus-2",
            "eleventy",
            "hugo",
            "solidstart-1",
            null,
          ],
        },
        buildCommand: {
          type: ["string", "null"],
          description: "Overrides the Build Command from Project Settings (e.g. npm run build).",
          default: "npm run build",
        },
        devCommand: {
          type: ["string", "null"],
          description: "Overrides the Development Command for vercel dev.",
          default: "npm run dev",
        },
        installCommand: {
          type: ["string", "null"],
          description: "Overrides the Install Command (e.g. npm install or pnpm install).",
          default: "npm install",
        },
        outputDirectory: {
          type: ["string", "null"],
          description: "Directory where compiled output is located (e.g. .next, dist, out).",
        },
        ignoreCommand: {
          type: ["string", "null"],
          description: "Shell command that exits 0 to skip building a commit.",
        },
        cleanUrls: {
          type: "boolean",
          default: true,
          description: "Drop .html extensions from URLs automatically.",
        },
        trailingSlash: {
          type: "boolean",
          default: false,
          description: "Enforce or strip trailing slashes on URLs.",
        },
        regions: {
          type: "array",
          description: "Preferred Vercel Serverless Function regions (e.g. bom1 for Mumbai, iad1 for US East).",
          items: {
            type: "string",
            enum: [
              "bom1",
              "sin1",
              "iad1",
              "sfo1",
              "lhr1",
              "fra1",
              "cdg1",
              "hnd1",
              "syd1",
              "gru1",
              "cle1",
              "pdx1",
            ],
          },
        },
        git: {
          type: "object",
          description: "Configure Git-triggered deployments per branch.",
          properties: {
            deploymentEnabled: {
              type: ["boolean", "object"],
              description: "Set to false to disable auto-deploy globally, or map branch names to true/false.",
              properties: {
                main: { type: "boolean", default: false },
                master: { type: "boolean", default: false },
              },
            },
          },
        },
        github: {
          type: "object",
          description: "GitHub integration options (silent comments, autoAlias, enabled).",
          properties: {
            enabled: { type: "boolean", default: true },
            silent: { type: "boolean", default: false },
            autoAlias: { type: "boolean", default: true },
            autoJobCancelation: { type: "boolean", default: true },
          },
        },
        rewrites: {
          type: "array",
          description: "Map incoming paths to destination paths or external URLs without changing the browser URL.",
          items: {
            type: "object",
            required: ["source", "destination"],
            properties: {
              source: { type: "string", description: "Source path pattern (e.g. /api/:path*)." },
              destination: { type: "string", description: "Destination path or URL." },
            },
          },
        },
        redirects: {
          type: "array",
          description: "HTTP redirects from source path to destination URL.",
          items: {
            type: "object",
            required: ["source", "destination"],
            properties: {
              source: { type: "string", description: "Source path pattern." },
              destination: { type: "string", description: "Redirect destination." },
              permanent: { type: "boolean", default: true },
              statusCode: { type: "number", enum: [301, 302, 307, 308] },
            },
          },
        },
        headers: {
          type: "array",
          description: "Custom HTTP response headers for matching routes.",
          items: {
            type: "object",
            required: ["source", "headers"],
            properties: {
              source: { type: "string", description: "Route pattern (e.g. /api/(.*))." },
              headers: {
                type: "array",
                items: {
                  type: "object",
                  required: ["key", "value"],
                  properties: {
                    key: { type: "string", description: "Header name." },
                    value: { type: "string", description: "Header value." },
                  },
                },
              },
            },
          },
        },
        crons: {
          type: "array",
          description: "Scheduled Vercel Cron Jobs hitting API routes.",
          items: {
            type: "object",
            required: ["path", "schedule"],
            properties: {
              path: { type: "string", description: "API route path (e.g. /api/cron)." },
              schedule: { type: "string", description: "Cron expression (e.g. 0 5 * * *)." },
            },
          },
        },
        functions: {
          type: "object",
          description: "Per-function runtime settings (maxDuration, memory).",
          additionalProperties: {
            type: "object",
            properties: {
              maxDuration: { type: "number", default: 30, description: "Max execution duration in seconds." },
              memory: { type: "number", default: 1024, description: "Memory limit in MB." },
            },
          },
        },
      },
    },
  },
  {
    slug: "tsconfig",
    name: "tsconfig.json (TypeScript)",
    description:
      "TypeScript compiler options, path aliases, strictness flags, JSX mode, and include/exclude patterns.",
    fileMatch: ["tsconfig.json", "tsconfig.*.json", "jsconfig.json"],
    schemaUrl: "https://json.schemastore.org/tsconfig",
    builtin: true,
    defaultJson: JSON.stringify(
      {
        $schema: "https://json.schemastore.org/tsconfig",
        compilerOptions: {
          target: "ES2022",
          lib: ["dom", "dom.iterable", "esnext"],
          allowJs: true,
          skipLibCheck: true,
          strict: true,
          noEmit: true,
          esModuleInterop: true,
          module: "esnext",
          moduleResolution: "bundler",
          resolveJsonModule: true,
          isolatedModules: true,
          jsx: "preserve",
          incremental: true,
          plugins: [{ name: "next" }],
          paths: {
            "@/*": ["./src/*"],
          },
        },
        include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
        exclude: ["node_modules"],
      },
      null,
      2
    ) + "\n",
    fallbackSchema: {
      type: "object",
      properties: {
        $schema: {
          type: "string",
          default: "https://json.schemastore.org/tsconfig",
          description: "JSON Schema URI for TypeScript config.",
        },
        extends: {
          type: ["string", "array"],
          description: "Base tsconfig file path or package to inherit from.",
        },
        compilerOptions: {
          type: "object",
          description: "Instructs the TypeScript compiler how to type-check and emit code.",
          properties: {
            target: {
              type: "string",
              description: "Set the JavaScript language version for emitted JavaScript.",
              enum: [
                "ES2020",
                "ES2021",
                "ES2022",
                "ES2023",
                "ES2024",
                "ESNext",
                "ES6",
              ],
            },
            lib: {
              type: "array",
              description: "Bundled library declaration files describing the target runtime environment.",
              items: {
                type: "string",
                enum: ["dom", "dom.iterable", "esnext", "es2022", "es2023", "webworker"],
              },
            },
            module: {
              type: "string",
              description: "Specify what module code is generated.",
              enum: ["esnext", "commonjs", "nodenext", "node16", "es2022", "preserve"],
            },
            moduleResolution: {
              type: "string",
              description: "Specify how TypeScript looks up a file from a given module specifier.",
              enum: ["bundler", "node", "node16", "nodenext", "classic"],
            },
            jsx: {
              type: "string",
              description: "Specify what JSX code is generated.",
              enum: ["preserve", "react-jsx", "react-jsxdev", "react", "react-native"],
            },
            strict: { type: "boolean", default: true, description: "Enable all strict type-checking options." },
            noEmit: { type: "boolean", default: true, description: "Disable emitting compiled files." },
            allowJs: { type: "boolean", default: true, description: "Allow JavaScript files to be part of your program." },
            checkJs: { type: "boolean", default: false, description: "Enable error reporting in type-checked JavaScript files." },
            skipLibCheck: { type: "boolean", default: true, description: "Skip type checking all .d.ts files." },
            esModuleInterop: { type: "boolean", default: true, description: "Emit additional JS to ease importing CommonJS modules." },
            resolveJsonModule: { type: "boolean", default: true, description: "Enable importing .json files." },
            isolatedModules: { type: "boolean", default: true, description: "Ensure each file can be safely transpiled without relying on other imports." },
            incremental: { type: "boolean", default: true, description: "Save .tsbuildinfo files for faster incremental compilation." },
            forceConsistentCasingInFileNames: { type: "boolean", default: true },
            baseUrl: { type: "string", default: ".", description: "Base directory to resolve non-relative module names." },
            outDir: { type: "string", description: "Output folder for all emitted files." },
            rootDir: { type: "string", description: "Root folder within your source files." },
            paths: {
              type: "object",
              description: "Path alias entries that re-map imports to lookup locations.",
            },
            plugins: {
              type: "array",
              description: "Language service plugins (e.g. { name: 'next' }).",
              items: {
                type: "object",
                properties: {
                  name: { type: "string", default: "next" },
                },
              },
            },
          },
        },
        include: {
          type: "array",
          description: "Array of filenames or glob patterns to include in the program.",
          items: { type: "string" },
        },
        exclude: {
          type: "array",
          description: "Array of filenames or glob patterns to skip.",
          items: { type: "string" },
        },
      },
    },
  },
  {
    slug: "package",
    name: "package.json (Node / NPM)",
    description:
      "Node.js package metadata, scripts, dependencies, devDependencies, engines, and module type.",
    fileMatch: ["package.json"],
    schemaUrl: "https://json.schemastore.org/package",
    builtin: true,
    defaultJson: JSON.stringify(
      {
        name: "my-sse-app",
        version: "1.0.0",
        private: true,
        scripts: {
          dev: "next dev",
          build: "next build",
          start: "next start",
          typecheck: "tsc --noEmit",
        },
        dependencies: {},
        devDependencies: {},
      },
      null,
      2
    ) + "\n",
    fallbackSchema: {
      type: "object",
      required: ["name", "version"],
      properties: {
        name: { type: "string", description: "Package name (lowercase, URL-safe)." },
        version: { type: "string", default: "1.0.0", description: "Semantic version (major.minor.patch)." },
        description: { type: "string", description: "Short description of the package." },
        private: { type: "boolean", default: true, description: "Prevent accidental publishing to npm." },
        type: { type: "string", enum: ["module", "commonjs"], description: "Module format for .js files." },
        main: { type: "string", description: "Primary entry point." },
        scripts: {
          type: "object",
          description: "NPM CLI scripts executed via npm run <name>.",
          properties: {
            dev: { type: "string" },
            build: { type: "string" },
            start: { type: "string" },
            lint: { type: "string" },
            typecheck: { type: "string" },
            test: { type: "string" },
          },
        },
        dependencies: { type: "object", description: "Runtime dependencies." },
        devDependencies: { type: "object", description: "Development & build-time dependencies." },
        engines: {
          type: "object",
          description: "Supported Node.js / npm versions.",
          properties: {
            node: { type: "string", default: ">=20.0.0" },
          },
        },
        license: { type: "string", enum: ["MIT", "Apache-2.0", "ISC", "UNLICENSED"] },
      },
    },
  },
  {
    slug: "eas",
    name: "eas.json (Expo EAS Build)",
    description:
      "Expo Application Services build profiles for Android APK/AAB, iOS builds, channels, and store submission.",
    fileMatch: ["eas.json"],
    schemaUrl:
      "https://raw.githubusercontent.com/expo/eas-cli/main/packages/eas-json/schema/eas.schema.json",
    builtin: true,
    defaultJson: JSON.stringify(
      {
        cli: {
          version: ">= 14.0.0",
          appVersionSource: "remote",
        },
        build: {
          development: {
            developmentClient: true,
            distribution: "internal",
          },
          preview: {
            distribution: "internal",
            android: {
              buildType: "apk",
            },
          },
          production: {
            autoIncrement: true,
            android: {
              buildType: "app-bundle",
            },
          },
        },
        submit: {
          production: {},
        },
      },
      null,
      2
    ) + "\n",
    fallbackSchema: {
      type: "object",
      properties: {
        cli: {
          type: "object",
          properties: {
            version: { type: "string", default: ">= 14.0.0" },
            appVersionSource: { type: "string", enum: ["local", "remote"] },
          },
        },
        build: {
          type: "object",
          description: "Named EAS build profiles (development, preview, production).",
          additionalProperties: {
            type: "object",
            properties: {
              developmentClient: { type: "boolean" },
              distribution: { type: "string", enum: ["store", "internal"] },
              channel: { type: "string", description: "EAS Update channel name." },
              autoIncrement: { type: ["boolean", "string"], enum: [true, false, "version", "buildNumber"] },
              android: {
                type: "object",
                properties: {
                  buildType: { type: "string", enum: ["apk", "app-bundle"] },
                  gradleCommand: { type: "string" },
                },
              },
              ios: {
                type: "object",
                properties: {
                  simulator: { type: "boolean" },
                  resourceClass: { type: "string", enum: ["default", "m-medium", "m-large"] },
                },
              },
              env: { type: "object", description: "Build-time environment variables." },
            },
          },
        },
        submit: { type: "object", description: "EAS Submit store configurations." },
      },
    },
  },
  {
    slug: "expo-app",
    name: "app.json (Expo / React Native)",
    description:
      "Expo app manifest: name, slug, version, bundleIdentifier, Android package, plugins, and OTA updates.",
    fileMatch: ["app.json"],
    schemaUrl: null,
    builtin: true,
    defaultJson: JSON.stringify(
      {
        expo: {
          name: "SSE App",
          slug: "sse-app",
          version: "1.0.0",
          orientation: "portrait",
          userInterfaceStyle: "automatic",
          scheme: "sseapp",
          android: {
            package: "com.sseworld.app",
          },
          ios: {
            bundleIdentifier: "com.sseworld.app",
            supportsTablet: true,
          },
        },
      },
      null,
      2
    ) + "\n",
    fallbackSchema: {
      type: "object",
      properties: {
        expo: {
          type: "object",
          required: ["name", "slug"],
          properties: {
            name: { type: "string" },
            slug: { type: "string" },
            version: { type: "string", default: "1.0.0" },
            orientation: { type: "string", enum: ["default", "portrait", "landscape"] },
            userInterfaceStyle: { type: "string", enum: ["automatic", "light", "dark"] },
            scheme: { type: "string" },
            icon: { type: "string" },
            plugins: { type: "array", items: { type: ["string", "array"] } },
            android: {
              type: "object",
              properties: {
                package: { type: "string" },
                versionCode: { type: "number" },
              },
            },
            ios: {
              type: "object",
              properties: {
                bundleIdentifier: { type: "string" },
                supportsTablet: { type: "boolean" },
              },
            },
          },
        },
      },
    },
  },
  {
    slug: "prettierrc",
    name: ".prettierrc.json (Prettier)",
    description: "Prettier code formatting rules (semicolons, quotes, tab width, trailing commas).",
    fileMatch: [".prettierrc", ".prettierrc.json"],
    schemaUrl: "https://json.schemastore.org/prettierrc",
    builtin: true,
    defaultJson: JSON.stringify(
      {
        $schema: "https://json.schemastore.org/prettierrc",
        semi: true,
        singleQuote: false,
        tabWidth: 2,
        trailingComma: "es5",
        printWidth: 100,
      },
      null,
      2
    ) + "\n",
    fallbackSchema: {
      type: "object",
      properties: {
        $schema: { type: "string", default: "https://json.schemastore.org/prettierrc" },
        semi: { type: "boolean", default: true, description: "Print semicolons at the ends of statements." },
        singleQuote: { type: "boolean", default: false, description: "Use single quotes instead of double quotes." },
        tabWidth: { type: "number", default: 2, description: "Number of spaces per indentation level." },
        useTabs: { type: "boolean", default: false },
        printWidth: { type: "number", default: 100, description: "Line length that Prettier will wrap on." },
        trailingComma: { type: "string", enum: ["all", "es5", "none"] },
        arrowParens: { type: "string", enum: ["always", "avoid"] },
        endOfLine: { type: "string", enum: ["lf", "crlf", "cr", "auto"] },
      },
    },
  },
  {
    slug: "manifest",
    name: "manifest.json (Web App / PWA)",
    description: "Progressive Web App manifest: app name, start_url, display mode, theme colors, and icons.",
    fileMatch: ["manifest.json", "site.webmanifest"],
    schemaUrl: "https://json.schemastore.org/web-manifest",
    builtin: true,
    defaultJson: JSON.stringify(
      {
        name: "SSE Web App",
        short_name: "SSE App",
        start_url: "/",
        display: "standalone",
        background_color: "#070b14",
        theme_color: "#3b82f6",
        icons: [
          {
            src: "/icon-192.png",
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: "/icon-512.png",
            sizes: "512x512",
            type: "image/png",
          },
        ],
      },
      null,
      2
    ) + "\n",
    fallbackSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        short_name: { type: "string" },
        description: { type: "string" },
        start_url: { type: "string", default: "/" },
        display: { type: "string", enum: ["standalone", "fullscreen", "minimal-ui", "browser"] },
        orientation: { type: "string", enum: ["any", "natural", "portrait", "landscape"] },
        background_color: { type: "string", default: "#070b14" },
        theme_color: { type: "string", default: "#3b82f6" },
        icons: {
          type: "array",
          items: {
            type: "object",
            properties: {
              src: { type: "string" },
              sizes: { type: "string" },
              type: { type: "string", default: "image/png" },
              purpose: { type: "string", enum: ["any", "maskable", "monochrome"] },
            },
          },
        },
      },
    },
  },
  {
    slug: "components-json",
    name: "components.json (shadcn/ui)",
    description: "shadcn/ui CLI configuration for React / Next.js Tailwind projects.",
    fileMatch: ["components.json"],
    schemaUrl: "https://ui.shadcn.com/schema.json",
    builtin: true,
    defaultJson: JSON.stringify(
      {
        $schema: "https://ui.shadcn.com/schema.json",
        style: "new-york",
        rsc: true,
        tsx: true,
        tailwind: {
          config: "",
          css: "src/app/globals.css",
          baseColor: "slate",
          cssVariables: true,
        },
        aliases: {
          components: "@/components",
          utils: "@/lib/utils",
        },
      },
      null,
      2
    ) + "\n",
    fallbackSchema: {
      type: "object",
      properties: {
        $schema: { type: "string", default: "https://ui.shadcn.com/schema.json" },
        style: { type: "string", enum: ["default", "new-york"] },
        rsc: { type: "boolean", default: true },
        tsx: { type: "boolean", default: true },
        tailwind: {
          type: "object",
          properties: {
            config: { type: "string" },
            css: { type: "string" },
            baseColor: { type: "string", enum: ["slate", "gray", "zinc", "neutral", "stone"] },
            cssVariables: { type: "boolean", default: true },
          },
        },
        aliases: {
          type: "object",
          properties: {
            components: { type: "string", default: "@/components" },
            utils: { type: "string", default: "@/lib/utils" },
            ui: { type: "string", default: "@/components/ui" },
          },
        },
      },
    },
  },
];

function matchPattern(filename: string, pattern: string): boolean {
  const f = filename.toLowerCase();
  const p = pattern.trim().toLowerCase();
  if (!p) return false;
  if (p === f) return true;
  const escaped = p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  try {
    return new RegExp(`^${escaped}$`, "i").test(f);
  } catch {
    return false;
  }
}

export function matchPresetForPath(
  filePath: string,
  presets: JsonSchemaPreset[]
): JsonSchemaPreset | null {
  const baseName = (filePath.split("/").pop() || "").toLowerCase();
  if (!baseName) return null;
  // Prefer user custom schemas first if they match, then built-in exact/glob match
  const customFirst = [
    ...presets.filter((p) => !p.builtin),
    ...presets.filter((p) => p.builtin),
  ];
  for (const preset of customFirst) {
    if (preset.fileMatch.some((pat) => matchPattern(baseName, pat))) {
      return preset;
    }
  }
  return null;
}

export function extractInlineSchemaUrl(jsonText: string): string | null {
  const m = jsonText.match(/"\$schema"\s*:\s*"(https?:\/\/[^"]+)"/);
  return m ? m[1].trim() : null;
}

export function injectSchemaUrlIntoJson(
  jsonText: string,
  schemaUrl: string
): string {
  try {
    const parsed = JSON.parse(jsonText);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const rest = { ...(parsed as Record<string, unknown>) };
      delete rest.$schema;
      return `${JSON.stringify({ $schema: schemaUrl, ...rest }, null, 2)}\n`;
    }
  } catch {
    /* fallback below */
  }
  const trimmed = jsonText.trim();
  if (!trimmed || trimmed === "{}") {
    return `${JSON.stringify({ $schema: schemaUrl }, null, 2)}\n`;
  }
  if (trimmed.startsWith("{")) {
    return `{\n  "$schema": ${JSON.stringify(schemaUrl)},\n${trimmed.slice(1)}`;
  }
  return jsonText;
}

export function loadLocalCustomSchemas(): JsonSchemaPreset[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_SCHEMAS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as JsonSchemaPreset[];
    return Array.isArray(parsed)
      ? parsed.filter((p) => p && typeof p.slug === "string" && typeof p.name === "string")
      : [];
  } catch {
    return [];
  }
}

export function saveLocalCustomSchemas(list: JsonSchemaPreset[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      LOCAL_SCHEMAS_STORAGE_KEY,
      JSON.stringify(list.filter((p) => !p.builtin).slice(0, 40))
    );
  } catch {
    /* ignore */
  }
}
