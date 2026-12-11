const EXACT_FILENAMES: Record<string, string[]> = {
  "package.json": ["nodejs", "npm", "json"],
  "package-lock.json": ["nodejs", "npm", "json"],
  "pnpm-lock.yaml": ["pnpm", "yaml"],
  "pnpm-workspace.yaml": ["pnpm", "yaml"],
  "yarn.lock": ["yarn", "lock"],
  "bun.lock": ["bun", "lock"],
  "bun.lockb": ["bun", "lock"],
  "bunfig.toml": ["bun", "toml"],
  "tsconfig.json": ["tsconfig", "typescript", "json"],
  "jsconfig.json": ["jsconfig", "javascript", "json"],
  "vercel.json": ["vercel", "json"],
  ".vercelignore": ["vercel"],
  "turbo.json": ["turborepo", "json"],
  "typedoc.json": ["typedoc", "json"],
  "biome.json": ["biome", "json"],
  "biome.jsonc": ["biome", "json"],
  "zeabur.json": ["zeabur", "json"],
  "firebase.json": ["firebase", "json"],
  ".firebaserc": ["firebase"],
  "dockerfile": ["docker"],
  "containerfile": ["docker"],
  ".dockerignore": ["docker"],
  "docker-compose.yml": ["docker", "yaml"],
  "docker-compose.yaml": ["docker", "yaml"],
  "compose.yml": ["docker", "yaml"],
  "compose.yaml": ["docker", "yaml"],
  ".gitignore": ["git"],
  ".gitattributes": ["git"],
  ".gitmodules": ["git"],
  ".gitkeep": ["git"],
  ".gitbox-clean": ["git"],
  "readme.md": ["readme", "markdown"],
  "readme.txt": ["readme", "document"],
  "readme": ["readme", "document"],
  "changelog.md": ["changelog", "markdown"],
  "changelog": ["changelog", "document"],
  "contributing.md": ["contributing", "markdown"],
  "license": ["certificate", "document"],
  "license.md": ["certificate", "markdown"],
  "license.txt": ["certificate", "document"],
  "security.md": ["lock", "markdown"],
  "codeowners": ["codeowners", "document"],
  "robots.txt": ["robots", "document"],
  "favicon.ico": ["favicon", "image"],
  "requirements.txt": ["python", "document"],
  "pyproject.toml": ["python", "toml"],
  "pipfile": ["python"],
  "pipfile.lock": ["python", "lock"],
  "cargo.toml": ["rust", "toml"],
  "cargo.lock": ["rust", "lock"],
  "go.mod": ["go-mod", "go"],
  "go.sum": ["go-mod", "go"],
  "gemfile": ["ruby"],
  "gemfile.lock": ["ruby", "lock"],
  "composer.json": ["php", "json"],
  "composer.lock": ["php", "lock"],
  "makefile": ["makefile"],
  "cmakelists.txt": ["cmake"],
  "xmake.lua": ["xmake", "lua"],
  ".editorconfig": ["editorconfig", "settings"],
  ".npmrc": ["npm", "settings"],
  ".nvmrc": ["nodejs"],
  ".node-version": ["nodejs"],
  ".python-version": ["python"],
  ".env": ["tune", "settings"],
  ".env.example": ["tune", "settings"],
  ".env.local": ["tune", "settings"],
  ".env.development": ["tune", "settings"],
  ".env.production": ["tune", "settings"],
  ".env.test": ["tune", "settings"],
  "renovate.json": ["renovate", "json"],
  "dependabot.yml": ["dependabot", "yaml"],
  "dependabot.yaml": ["dependabot", "yaml"],
  "zizmor.yml": ["zizmor", "yaml"],
  "zizmor.yaml": ["zizmor", "yaml"],
  "schema.prisma": ["prisma"],
  "procfile": ["heroku", "console"],
  "netlify.toml": ["netlify", "toml"],
  "render.yaml": ["yaml"],
};

const PREFIX_PATTERNS: Array<{ test: RegExp; icons: string[] }> = [
  { test: /^next\.config\./i, icons: ["next", "javascript"] },
  { test: /^tailwind\.config\./i, icons: ["tailwindcss", "css"] },
  { test: /^postcss\.config\./i, icons: ["postcss", "css"] },
  { test: /^vite\.config\./i, icons: ["vite", "typescript"] },
  { test: /^vitest\.config\./i, icons: ["vitest", "vite"] },
  { test: /^tsconfig\..*\.json$/i, icons: ["tsconfig", "typescript", "json"] },
  { test: /^eslint\.config\.|^\.eslintrc/i, icons: ["eslint", "javascript"] },
  { test: /^prettier\.config\.|^\.prettierrc|^\.prettierignore$/i, icons: ["prettier"] },
  { test: /^jest\.config\./i, icons: ["jest"] },
  { test: /^playwright\.config\./i, icons: ["playwright"] },
  { test: /^cypress\.config\./i, icons: ["cypress"] },
  { test: /^astro\.config\./i, icons: ["astro"] },
  { test: /^nuxt\.config\./i, icons: ["nuxt"] },
  { test: /^svelte\.config\./i, icons: ["svelte"] },
  { test: /^webpack\.config\./i, icons: ["webpack"] },
  { test: /^rollup\.config\./i, icons: ["rollup"] },
  { test: /^babel\.config\.|^\.babelrc/i, icons: ["babel"] },
  { test: /^umi\.config\.|^\.umirc/i, icons: ["umi"] },
  { test: /^dockerfile\./i, icons: ["docker"] },
  { test: /^\.env\./i, icons: ["tune", "settings"] },
];

const COMPOUND_EXTENSIONS: Array<{ suffix: string; icons: string[] }> = [
  { suffix: ".d.ts", icons: ["typescript-def", "typescript"] },
  { suffix: ".d.mts", icons: ["typescript-def", "typescript"] },
  { suffix: ".d.cts", icons: ["typescript-def", "typescript"] },
  { suffix: ".test.tsx", icons: ["test-jsx", "react-ts", "typescript"] },
  { suffix: ".spec.tsx", icons: ["test-jsx", "react-ts", "typescript"] },
  { suffix: ".test.jsx", icons: ["test-jsx", "react", "javascript"] },
  { suffix: ".spec.jsx", icons: ["test-jsx", "react", "javascript"] },
  { suffix: ".test.ts", icons: ["test-ts", "typescript"] },
  { suffix: ".spec.ts", icons: ["test-ts", "typescript"] },
  { suffix: ".test.js", icons: ["test-js", "javascript"] },
  { suffix: ".spec.js", icons: ["test-js", "javascript"] },
  { suffix: ".test.mjs", icons: ["test-js", "javascript"] },
  { suffix: ".stories.tsx", icons: ["storybook", "react-ts"] },
  { suffix: ".stories.ts", icons: ["storybook", "typescript"] },
  { suffix: ".stories.jsx", icons: ["storybook", "react"] },
  { suffix: ".stories.js", icons: ["storybook", "javascript"] },
  { suffix: ".module.css", icons: ["css"] },
  { suffix: ".module.scss", icons: ["sass", "css"] },
  { suffix: ".tar.gz", icons: ["zip"] },
];

const EXTENSIONS: Record<string, string[]> = {
  ts: ["typescript"],
  mts: ["typescript"],
  cts: ["typescript"],
  tsx: ["react-ts", "react", "typescript"],
  jsx: ["react", "javascript"],
  js: ["javascript"],
  mjs: ["javascript"],
  cjs: ["javascript"],
  py: ["python"],
  pyw: ["python"],
  pyi: ["python"],
  ipynb: ["jupyter", "python"],
  json: ["json"],
  jsonc: ["json"],
  json5: ["json"],
  yml: ["yaml"],
  yaml: ["yaml"],
  md: ["markdown"],
  markdown: ["markdown"],
  mdx: ["mdx", "markdown"],
  html: ["html"],
  htm: ["html"],
  css: ["css"],
  scss: ["sass", "css"],
  sass: ["sass", "css"],
  less: ["less", "css"],
  svg: ["svg", "image"],
  png: ["image"],
  jpg: ["image"],
  jpeg: ["image"],
  gif: ["image"],
  webp: ["image"],
  avif: ["image"],
  bmp: ["image"],
  ico: ["favicon", "image"],
  mp4: ["video"],
  webm: ["video"],
  mov: ["video"],
  avi: ["video"],
  mkv: ["video"],
  mp3: ["audio"],
  wav: ["audio"],
  ogg: ["audio"],
  flac: ["audio"],
  zip: ["zip"],
  rar: ["zip"],
  "7z": ["zip"],
  tar: ["zip"],
  gz: ["zip"],
  pdf: ["pdf"],
  sh: ["console"],
  bash: ["console"],
  zsh: ["console"],
  fish: ["console"],
  ps1: ["powershell", "console"],
  bat: ["console"],
  cmd: ["console"],
  sql: ["database"],
  sqlite: ["database"],
  db: ["database"],
  go: ["go"],
  rs: ["rust"],
  java: ["java"],
  kt: ["kotlin"],
  kts: ["kotlin"],
  c: ["c"],
  h: ["h", "c"],
  cpp: ["cpp"],
  cc: ["cpp"],
  cxx: ["cpp"],
  hpp: ["hpp", "cpp"],
  cs: ["csharp"],
  php: ["php"],
  rb: ["ruby"],
  swift: ["swift"],
  dart: ["dart"],
  lua: ["lua"],
  zig: ["zig"],
  twig: ["twig"],
  vue: ["vue"],
  svelte: ["svelte"],
  astro: ["astro"],
  xml: ["xml"],
  xaml: ["xaml", "xml"],
  toml: ["toml"],
  ini: ["settings"],
  cfg: ["settings"],
  conf: ["settings"],
  env: ["tune", "settings"],
  graphql: ["graphql"],
  gql: ["graphql"],
  prisma: ["prisma"],
  proto: ["proto"],
  tf: ["terraform"],
  tfvars: ["terraform"],
  lock: ["lock"],
  txt: ["document"],
  log: ["log", "document"],
  csv: ["table", "document"],
  tsv: ["table", "document"],
  ttf: ["font"],
  otf: ["font"],
  woff: ["font"],
  woff2: ["font"],
  wasm: ["webassembly"],
  sol: ["solidity"],
  ex: ["elixir"],
  exs: ["elixir"],
  erl: ["erlang"],
  hs: ["haskell"],
  scala: ["scala"],
  r: ["r"],
  jl: ["julia"],
  gradle: ["gradle"],
  groovy: ["groovy"],
  diff: ["diff"],
  patch: ["diff"],
  http: ["http"],
  pem: ["key", "lock"],
  key: ["key", "lock"],
  crt: ["certificate", "lock"],
  sln: ["visualstudio"],
  csproj: ["visualstudio", "csharp"],
  vscodeignore: ["vscode"],
};

const FOLDER_NAMES: Record<string, string> = {
  src: "src",
  source: "src",
  app: "app",
  apps: "app",
  api: "api",
  apis: "api",
  components: "components",
  component: "components",
  ui: "components",
  lib: "lib",
  libs: "lib",
  library: "lib",
  public: "public",
  ".github": "github",
  workflows: "gh-workflows",
  scripts: "scripts",
  script: "scripts",
  styles: "css",
  style: "css",
  css: "css",
  assets: "resource",
  static: "resource",
  resources: "resource",
  images: "images",
  image: "images",
  img: "images",
  imgs: "images",
  media: "images",
  icons: "svg",
  icon: "svg",
  svg: "svg",
  svgs: "svg",
  fonts: "font",
  font: "font",
  types: "typescript",
  typings: "typescript",
  "@types": "typescript",
  hooks: "hook",
  hook: "hook",
  utils: "utils",
  util: "utils",
  helpers: "helper",
  helper: "helper",
  config: "config",
  configs: "config",
  settings: "config",
  docs: "docs",
  doc: "docs",
  documentation: "docs",
  test: "test",
  tests: "test",
  __tests__: "test",
  spec: "test",
  specs: "test",
  prisma: "prisma",
  database: "database",
  db: "database",
  migrations: "database",
  models: "database",
  schemas: "database",
  data: "database",
  auth: "secure",
  security: "secure",
  admin: "admin",
  routes: "routes",
  router: "routes",
  pages: "views",
  views: "views",
  layouts: "layout",
  layout: "layout",
  middleware: "middleware",
  middlewares: "middleware",
  server: "server",
  backend: "server",
  client: "client",
  frontend: "client",
  dist: "dist",
  build: "dist",
  out: "dist",
  ".next": "next",
  node_modules: "node",
  ".vscode": "vscode",
  ".git": "git",
  android: "android",
  ios: "ios",
  python: "python",
  venv: "python",
  __pycache__: "python",
  docker: "docker",
  supabase: "supabase",
  firebase: "firebase",
  vercel: "vercel",
  ".vercel": "vercel",
  packages: "packages",
  plugins: "plugin",
  plugin: "plugin",
  themes: "theme",
  theme: "theme",
  locales: "i18n",
  i18n: "i18n",
  context: "context",
  store: "store",
  state: "store",
  services: "api",
  templates: "template",
  examples: "examples",
  videos: "video",
  video: "video",
  audio: "audio",
  downloads: "download",
  uploads: "upload",
  logs: "log",
  keys: "keys",
  certs: "keys",
};

/** Icons that have dedicated `-light` variants in Material Icon Theme */
const LIGHT_VARIANT_ICONS = new Set([
  "next",
  "vercel",
  "zeabur",
  "prisma",
  "bun",
  "astro",
  "rust",
  "github",
  "markdown",
  "mdx",
  "console",
  "turborepo",
  "xmake",
  "folder-github",
  "folder-vercel",
  "folder-next",
]);

function expandWithTheme(
  candidates: string[],
  mode: "dark" | "light"
): string[] {
  const out: string[] = [];
  for (const id of candidates) {
    if (mode === "light" && LIGHT_VARIANT_ICONS.has(id)) {
      out.push(`${id}-light`);
    }
    out.push(id);
  }
  return Array.from(new Set(out));
}

export function resolveFileIconCandidates(
  filePathOrName: string,
  mode: "dark" | "light" = "dark"
): string[] {
  const baseName = (filePathOrName.split("/").pop() || filePathOrName)
    .trim()
    .toLowerCase();

  let candidates: string[] = [];

  if (EXACT_FILENAMES[baseName]) {
    candidates = [...EXACT_FILENAMES[baseName]];
  } else {
    for (const pat of PREFIX_PATTERNS) {
      if (pat.test.test(baseName)) {
        candidates = [...pat.icons];
        break;
      }
    }
  }

  if (candidates.length === 0) {
    for (const comp of COMPOUND_EXTENSIONS) {
      if (baseName.endsWith(comp.suffix)) {
        candidates = [...comp.icons];
        break;
      }
    }
  }

  if (candidates.length === 0 && baseName.includes(".")) {
    const ext = baseName.split(".").pop() || "";
    if (EXTENSIONS[ext]) {
      candidates = [...EXTENSIONS[ext]];
    }
  }

  candidates.push("file", "document");
  return expandWithTheme(candidates, mode).slice(0, 6);
}

export function resolveFolderIconCandidates(
  folderNameOrPath: string,
  open = false,
  mode: "dark" | "light" = "dark"
): string[] {
  const baseName = (folderNameOrPath.split("/").pop() || folderNameOrPath)
    .trim()
    .toLowerCase();

  const mapped = FOLDER_NAMES[baseName];
  const candidates: string[] = [];

  if (mapped) {
    if (open) {
      candidates.push(`folder-${mapped}-open`, `folder-${mapped}`);
    } else {
      candidates.push(`folder-${mapped}`);
    }
  }

  if (open) {
    candidates.push("folder-base-open", "folder-open", "folder-base", "folder");
  } else {
    candidates.push("folder-base", "folder");
  }

  return expandWithTheme(candidates, mode).slice(0, 6);
}

export function buildSseIconProxyUrl(candidates: string[]): string {
  const clean = candidates.filter((c) => /^[a-z0-9-]+$/i.test(c));
  const primary = clean[0] || "file";
  const rest = clean.slice(1);
  const qs = rest.length > 0 ? `?fallbacks=${encodeURIComponent(rest.join(","))}` : "";
  return `/api/sse-icons/${encodeURIComponent(primary)}${qs}`;
}
