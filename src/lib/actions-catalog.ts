import type { Document } from "mongodb";
import { getActionsCollection, isMongoConfigured } from "./mongodb";
import type {
  ActionCategory,
  ActionStatus,
  WorkflowActionTemplate,
} from "./types";

export const ACTION_CATEGORIES: Array<{
  id: ActionCategory;
  label: string;
  accent: string;
}> = [
  { id: "mobile", label: "Mobile & Android", accent: "#10b981" },
  { id: "deploy", label: "Deploy & Hosting", accent: "#38bdf8" },
  { id: "release", label: "Release & Changelog", accent: "#8b5cf6" },
  { id: "ci", label: "CI & Testing", accent: "#3b82f6" },
  { id: "automation", label: "Automation & Triage", accent: "#f59e0b" },
  { id: "security", label: "Security & Signing", accent: "#ec4899" },
  { id: "other", label: "Other", accent: "#94a3b8" },
];

export const COMMON_ACTION_LANGUAGES = [
  "React Native",
  "Expo",
  "Kotlin",
  "Android",
  "Java",
  "Next.js",
  "Vercel",
  "TypeScript",
  "JavaScript",
  "Node.js",
  "React",
  "Python",
  "Docker",
  "iOS",
  "Universal",
] as const;

export function slugifyAction(raw: string): string {
  return (raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function normalizeWorkflowFilename(raw: string, fallbackSlug = "workflow"): string {
  const base = (raw || fallbackSlug)
    .trim()
    .replace(/^\.github\/workflows\//i, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!base) return `${fallbackSlug}.yml`;
  return /\.(yml|yaml)$/i.test(base) ? base : `${base}.yml`;
}

interface SeedActionItem {
  slug: string;
  name: string;
  description: string;
  category: ActionCategory;
  filename: string;
  yaml: string;
  languages: string[];
  detectPackages: string[];
  detectFiles: string[];
  universal: boolean;
  requiredSecrets: string[];
  accent: string;
}

export const BUILTIN_WORKFLOW_ACTIONS: SeedActionItem[] = [
  {
    slug: "android-apk-builder",
    name: "Android APK & AAB Builder",
    description:
      "Builds signed release APKs, debug APKs, or Play Store AAB bundles via Gradle with automatic Node.js & Java 21 setup for React Native, Expo, and Kotlin projects.",
    category: "mobile",
    filename: "android-apk-build.yml",
    yaml: "name: Build Android APK & AAB\n\non:\n  workflow_dispatch:\n    inputs:\n      build_type:\n        description: \"Build variant (release APK, debug APK, or AAB bundle)\"\n        required: true\n        default: \"release-apk\"\n        type: choice\n        options:\n          - release-apk\n          - debug-apk\n          - release-aab\n      android_dir:\n        description: \"Path to Android Gradle directory (e.g. android or .)\"\n        required: false\n        default: \"android\"\n        type: string\n  push:\n    tags:\n      - \"v*\"\n\npermissions:\n  contents: write\n\njobs:\n  build-android:\n    name: Build Android Package\n    runs-on: ubuntu-latest\n    steps:\n      - name: Checkout repository\n        uses: actions/checkout@v6\n\n      - name: Setup Node.js (if package.json exists)\n        if: hashFiles('package.json') != ''\n        uses: actions/setup-node@v5\n        with:\n          node-version: 22\n          cache: npm\n\n      - name: Install JS dependencies\n        if: hashFiles('package.json') != ''\n        run: npm ci || npm install\n\n      - name: Setup Java 21 (Temurin)\n        uses: actions/setup-java@v6\n        with:\n          distribution: temurin\n          java-version: \"21\"\n          cache: gradle\n\n      - name: Decode Android Keystore (if configured)\n        if: ${{ secrets.ANDROID_KEYSTORE_BASE64 != '' }}\n        env:\n          KEYSTORE_B64: ${{ secrets.ANDROID_KEYSTORE_BASE64 }}\n          ANDROID_DIR: ${{ inputs.android_dir || 'android' }}\n        run: |\n          TARGET_DIR=\"${ANDROID_DIR}/app\"\n          [ -d \"$TARGET_DIR\" ] || TARGET_DIR=\"app\"\n          mkdir -p \"$TARGET_DIR\"\n          echo \"$KEYSTORE_B64\" | base64 --decode > \"$TARGET_DIR/release.keystore\"\n\n      - name: Run Gradle Build\n        env:\n          BUILD_TYPE: ${{ inputs.build_type || 'release-apk' }}\n          ANDROID_DIR: ${{ inputs.android_dir || 'android' }}\n          KEYSTORE_PASSWORD: ${{ secrets.ANDROID_KEYSTORE_PASSWORD }}\n          KEY_ALIAS: ${{ secrets.ANDROID_KEY_ALIAS }}\n          KEY_PASSWORD: ${{ secrets.ANDROID_KEY_PASSWORD }}\n        run: |\n          WORKDIR=\"$ANDROID_DIR\"\n          [ -f \"$WORKDIR/gradlew\" ] || WORKDIR=\".\"\n          cd \"$WORKDIR\"\n          chmod +x ./gradlew\n          if [ \"$BUILD_TYPE\" = \"debug-apk\" ]; then\n            ./gradlew assembleDebug\n          elif [ \"$BUILD_TYPE\" = \"release-aab\" ]; then\n            ./gradlew bundleRelease\n          else\n            ./gradlew assembleRelease\n          fi\n\n      - name: Upload Build Artifacts\n        uses: actions/upload-artifact@v7\n        with:\n          name: android-${{ inputs.build_type || 'release-apk' }}\n          path: |\n            **/build/outputs/apk/**/*.apk\n            **/build/outputs/bundle/**/*.aab\n          if-no-files-found: error\n          retention-days: 14\n",
    languages: ["React Native", "Expo", "Kotlin", "Android", "Java"],
    detectPackages: ["react-native", "expo", "@react-native/gradle-plugin"],
    detectFiles: [
      ".kt",
      ".kts",
      "android/build.gradle",
      "android/app/build.gradle",
      "build.gradle",
      "build.gradle.kts",
      "AndroidManifest.xml",
    ],
    universal: false,
    requiredSecrets: [
      "ANDROID_KEYSTORE_BASE64",
      "ANDROID_KEYSTORE_PASSWORD",
      "ANDROID_KEY_ALIAS",
      "ANDROID_KEY_PASSWORD",
    ],
    accent: "#10b981",
  },
  {
    slug: "android-keystore-generator",
    name: "Android Keystore Generator",
    description:
      "On-demand workflow that generates a signed PKCS12 Android release keystore (.jks), outputs ANDROID_KEYSTORE_BASE64 & SHA-256 fingerprints, and uploads a 1-day ephemeral artifact.",
    category: "security",
    filename: "android-keystore-generator.yml",
    yaml: "name: Android Keystore Generator\n\non:\n  workflow_dispatch:\n    inputs:\n      key_alias:\n        description: \"Key alias (e.g. sse-release)\"\n        required: true\n        default: \"release\"\n        type: string\n      keystore_password:\n        description: \"Keystore & key password (min 6 chars)\"\n        required: true\n        type: string\n      common_name:\n        description: \"Certificate Common Name (CN, e.g. SSE World)\"\n        required: true\n        default: \"SSE World\"\n        type: string\n      organization:\n        description: \"Organization (O)\"\n        required: false\n        default: \"SSE Developers\"\n        type: string\n      country:\n        description: \"2-letter Country Code (C)\"\n        required: false\n        default: \"IN\"\n        type: string\n      validity_days:\n        description: \"Validity in days (default 10000 = ~27 years)\"\n        required: false\n        default: \"10000\"\n        type: string\n\njobs:\n  generate-keystore:\n    name: Generate Signed Release Keystore (.jks)\n    runs-on: ubuntu-latest\n    steps:\n      - name: Setup Java 21 (keytool)\n        uses: actions/setup-java@v6\n        with:\n          distribution: temurin\n          java-version: \"21\"\n\n      - name: Generate PKCS12 Keystore & Base64 bundle\n        env:\n          KEY_ALIAS: ${{ inputs.key_alias }}\n          STORE_PASS: ${{ inputs.keystore_password }}\n          CN: ${{ inputs.common_name }}\n          ORG: ${{ inputs.organization }}\n          COUNTRY: ${{ inputs.country }}\n          DAYS: ${{ inputs.validity_days }}\n        run: |\n          mkdir -p keystore-output\n          keytool -genkeypair -v \\\n            -storetype PKCS12 \\\n            -keystore keystore-output/release.keystore \\\n            -alias \"$KEY_ALIAS\" \\\n            -keyalg RSA \\\n            -keysize 2048 \\\n            -validity \"$DAYS\" \\\n            -storepass \"$STORE_PASS\" \\\n            -keypass \"$STORE_PASS\" \\\n            -dname \"CN=${CN}, O=${ORG}, C=${COUNTRY}\"\n\n          base64 -w 0 keystore-output/release.keystore > keystore-output/ANDROID_KEYSTORE_BASE64.txt\n\n          keytool -list -v \\\n            -keystore keystore-output/release.keystore \\\n            -alias \"$KEY_ALIAS\" \\\n            -storepass \"$STORE_PASS\" > keystore-output/fingerprints.txt\n\n          cat <<'NOTES' >> \"$GITHUB_STEP_SUMMARY\"\n          ### Android Keystore Generated\n          Download the short-lived artifact below (expires in **1 day**), then save these GitHub Repository Secrets:\n          - `ANDROID_KEYSTORE_BASE64`: contents of `ANDROID_KEYSTORE_BASE64.txt`\n          - `ANDROID_KEYSTORE_PASSWORD`: your chosen password\n          - `ANDROID_KEY_ALIAS`: your chosen key alias\n          - `ANDROID_KEY_PASSWORD`: your chosen password\n          - Check `fingerprints.txt` for SHA-1 / SHA-256 (for Play App Signing / OAuth / Digital Asset Links).\n          NOTES\n\n      - name: Upload Keystore Artifact (Expires in 1 Day)\n        uses: actions/upload-artifact@v7\n        with:\n          name: android-release-keystore\n          path: keystore-output/\n          retention-days: 1\n",
    languages: ["React Native", "Expo", "Kotlin", "Android"],
    detectPackages: ["react-native", "expo"],
    detectFiles: [
      ".kt",
      ".kts",
      "android/build.gradle",
      "android/app/build.gradle",
      "build.gradle.kts",
    ],
    universal: false,
    requiredSecrets: [],
    accent: "#ec4899",
  },
  {
    slug: "vercel-deploy",
    name: "Vercel Preview & Production Deploy",
    description:
      "Deploys Pull Request previews (with automated PR preview URL comments) and production releases to Vercel with optional GitHub Release creation.",
    category: "deploy",
    filename: "vercel-deploy.yml",
    yaml: "name: Deploy to Vercel\n\non:\n  push:\n    branches:\n      - main\n  release:\n    types:\n      - published\n  pull_request:\n    branches:\n      - main\n  workflow_dispatch:\n    inputs:\n      environment:\n        description: \"Deployment target\"\n        required: true\n        default: \"production\"\n        type: choice\n        options:\n          - production\n          - preview\n      release_tag:\n        description: \"Optional GitHub Release tag to publish after production deploy (e.g. v1.0.0)\"\n        required: false\n        default: \"\"\n        type: string\n      release_title:\n        description: \"Optional GitHub Release title (defaults to release_tag)\"\n        required: false\n        default: \"\"\n        type: string\n\nenv:\n  VERCEL_ORG_ID: ${{ secrets.VERCEL_ORG_ID }}\n  VERCEL_PROJECT_ID: ${{ secrets.VERCEL_PROJECT_ID }}\n\njobs:\n  deploy-preview:\n    name: Preview Deploy\n    if: >-\n      github.event_name == 'pull_request' ||\n      (github.event_name == 'workflow_dispatch' && inputs.environment == 'preview')\n    runs-on: ubuntu-latest\n    permissions:\n      contents: read\n      pull-requests: write\n    concurrency:\n      group: vercel-preview-${{ github.event.pull_request.number || github.ref }}\n      cancel-in-progress: true\n    steps:\n      - name: Checkout repository\n        uses: actions/checkout@v6\n\n      - name: Setup Node.js\n        uses: actions/setup-node@v5\n        with:\n          node-version: 22\n\n      - name: Install Vercel CLI\n        run: npm install --global vercel@latest\n\n      - name: Pull Vercel preview settings\n        run: vercel pull --yes --environment=preview --token=\"${{ secrets.VERCEL_TOKEN }}\"\n\n      - name: Build preview artifacts\n        run: vercel build --token=\"${{ secrets.VERCEL_TOKEN }}\"\n\n      - name: Deploy preview to Vercel\n        id: deploy\n        run: |\n          URL=$(vercel deploy --prebuilt --token=\"${{ secrets.VERCEL_TOKEN }}\" | tail -n 1 | tr -d '\\r')\n          echo \"url=$URL\" >> \"$GITHUB_OUTPUT\"\n          echo \"### Vercel Preview Deployed\" >> \"$GITHUB_STEP_SUMMARY\"\n          echo \"$URL\" >> \"$GITHUB_STEP_SUMMARY\"\n\n      - name: Comment Preview URL on Pull Request\n        if: github.event_name == 'pull_request'\n        uses: actions/github-script@v7\n        env:\n          PREVIEW_URL: ${{ steps.deploy.outputs.url }}\n        with:\n          script: |\n            const marker = \"<!-- vercel-preview-comment -->\";\n            const url = process.env.PREVIEW_URL;\n            const body = `${marker}\\n### Vercel Preview Deployment\\n**Preview URL:** ${url}\\n\\n_Commit: \\`${context.sha.slice(0, 7)}\\`_`;\n\n            const { data: comments } = await github.rest.issues.listComments({\n              owner: context.repo.owner,\n              repo: context.repo.repo,\n              issue_number: context.issue.number,\n            });\n            const existing = comments.find((c) => c.body && c.body.includes(marker));\n\n            if (existing) {\n              await github.rest.issues.updateComment({\n                owner: context.repo.owner,\n                repo: context.repo.repo,\n                comment_id: existing.id,\n                body,\n              });\n            } else {\n              await github.rest.issues.createComment({\n                owner: context.repo.owner,\n                repo: context.repo.repo,\n                issue_number: context.issue.number,\n                body,\n              });\n            }\n\n  deploy-production:\n    name: Production Deploy\n    if: >-\n      (github.event_name == 'push' && github.ref == 'refs/heads/main') ||\n      github.event_name == 'release' ||\n      (github.event_name == 'workflow_dispatch' && inputs.environment == 'production')\n    runs-on: ubuntu-latest\n    permissions:\n      contents: write\n    concurrency:\n      group: vercel-production\n      cancel-in-progress: false\n    steps:\n      - name: Checkout repository\n        uses: actions/checkout@v6\n\n      - name: Setup Node.js\n        uses: actions/setup-node@v5\n        with:\n          node-version: 22\n\n      - name: Install Vercel CLI\n        run: npm install --global vercel@latest\n\n      - name: Pull Vercel production settings\n        run: vercel pull --yes --environment=production --token=\"${{ secrets.VERCEL_TOKEN }}\"\n\n      - name: Build production artifacts\n        run: vercel build --prod --token=\"${{ secrets.VERCEL_TOKEN }}\"\n\n      - name: Deploy production to Vercel\n        id: deploy\n        run: |\n          URL=$(vercel deploy --prebuilt --prod --token=\"${{ secrets.VERCEL_TOKEN }}\" | tail -n 1 | tr -d '\\r')\n          echo \"url=$URL\" >> \"$GITHUB_OUTPUT\"\n          echo \"### Vercel Production Deployed\" >> \"$GITHUB_STEP_SUMMARY\"\n          echo \"$URL\" >> \"$GITHUB_STEP_SUMMARY\"\n\n      - name: Create GitHub Release (optional)\n        if: github.event_name == 'workflow_dispatch' && inputs.release_tag != ''\n        env:\n          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}\n          RELEASE_TAG: ${{ inputs.release_tag }}\n          RELEASE_TITLE: ${{ inputs.release_title }}\n          DEPLOY_URL: ${{ steps.deploy.outputs.url }}\n        run: |\n          TITLE=\"${RELEASE_TITLE:-$RELEASE_TAG}\"\n          gh release create \"$RELEASE_TAG\" \\\n            --target \"${{ github.ref_name }}\" \\\n            --title \"$TITLE\" \\\n            --generate-notes \\\n            --notes \"Deployed to Vercel Production: $DEPLOY_URL\"\n",
    languages: ["Vercel", "Next.js", "TypeScript", "React", "Node.js"],
    detectPackages: ["next", "vercel", "@vercel/functions", "vite", "nuxt", "astro"],
    detectFiles: ["vercel.json", "next.config.ts", "next.config.mjs", "next.config.js"],
    universal: false,
    requiredSecrets: ["VERCEL_TOKEN", "VERCEL_ORG_ID", "VERCEL_PROJECT_ID"],
    accent: "#38bdf8",
  },
  {
    slug: "release-change",
    name: "Auto Tag & Release from Changelog (Full History)",
    description:
      "Scans package.json version transitions and CHANGELOG.md sections to automatically create git tags and publish GitHub Releases on push or manual dispatch.",
    category: "release",
    filename: "release-change.yml",
    yaml: "name: Auto Tag & Release from Changelog\n\non:\n  workflow_dispatch:\n    inputs:\n      dry_run:\n        description: \"Preview tags and releases without creating them\"\n        type: boolean\n        default: false\n      include_current_version:\n        description: \"Also tag and release the current HEAD version in package.json\"\n        type: boolean\n        default: true\n      only_changelog_versions:\n        description: \"Only release versions that exist in CHANGELOG.md\"\n        type: boolean\n        default: true\n  push:\n    branches:\n      - master\n      - main\n\npermissions:\n  contents: write\n\nconcurrency:\n  group: release-from-changelog\n  cancel-in-progress: false\n\njobs:\n  release:\n    runs-on: ubuntu-latest\n    steps:\n      - name: Checkout full git history\n        uses: actions/checkout@v6\n        with:\n          fetch-depth: 0\n\n      - name: Setup Node.js\n        uses: actions/setup-node@v5\n        with:\n          node-version: 20\n\n      - name: Configure git identity\n        run: |\n          git config user.name \"github-actions[bot]\"\n          git config user.email \"41898282+github-actions[bot]@users.noreply.github.com\"\n\n      - name: Tag last commit per package.json version & create releases\n        env:\n          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}\n          EVENT_NAME: ${{ github.event_name }}\n          DRY_RUN: ${{ inputs.dry_run || 'false' }}\n          INCLUDE_CURRENT: ${{ github.event_name == 'workflow_dispatch' && inputs.include_current_version || 'false' }}\n          ONLY_CHANGELOG: ${{ github.event_name == 'workflow_dispatch' && inputs.only_changelog_versions || 'true' }}\n        run: |\n          node <<'EOF'\n          const fs = require(\"fs\");\n          const os = require(\"os\");\n          const path = require(\"path\");\n          const { execFileSync } = require(\"child_process\");\n\n          const dryRun = process.env.DRY_RUN === \"true\";\n          const includeCurrent = process.env.INCLUDE_CURRENT === \"true\";\n          const onlyChangelog = process.env.ONLY_CHANGELOG === \"true\";\n\n          function run(cmd, args, opts = {}) {\n            return execFileSync(cmd, args, {\n              encoding: \"utf8\",\n              stdio: [\"ignore\", \"pipe\", \"pipe\"],\n              ...opts,\n            }).trim();\n          }\n\n          function compareSemver(a, b) {\n            const pa = a.split(\"-\")[0].split(\".\").map(Number);\n            const pb = b.split(\"-\")[0].split(\".\").map(Number);\n            for (let i = 0; i < 3; i++) {\n              const diff = (pa[i] || 0) - (pb[i] || 0);\n              if (diff !== 0) return diff;\n            }\n            return a.localeCompare(b);\n          }\n\n          // 1. Parse CHANGELOG.md sections (`## [2.5.1] - 2026-12-09`)\n          const changelogMap = new Map();\n          if (fs.existsSync(\"CHANGELOG.md\")) {\n            const raw = fs.readFileSync(\"CHANGELOG.md\", \"utf8\").replace(/\\r\\n/g, \"\\n\");\n            const headingRe = /^##\\s+\\[?v?(\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z.-]+)?)\\]?(?:\\s*-\\s*.*)?$/gm;\n            const matches = [];\n            let m;\n            while ((m = headingRe.exec(raw)) !== null) {\n              matches.push({\n                version: m[1],\n                bodyStart: m.index + m[0].length,\n                headingStart: m.index,\n              });\n            }\n            for (let i = 0; i < matches.length; i++) {\n              const cur = matches[i];\n              const nextStart = i + 1 < matches.length ? matches[i + 1].headingStart : raw.length;\n              const notes = raw.slice(cur.bodyStart, nextStart).trim();\n              changelogMap.set(cur.version, notes);\n            }\n          }\n          console.log(`Found ${changelogMap.size} version(s) in CHANGELOG.md.`);\n\n          // 2. Walk commit history oldest -> newest and map each package.json version to its LAST commit\n          const commits = run(\"git\", [\"rev-list\", \"--reverse\", \"--first-parent\", \"HEAD\"])\n            .split(\"\\n\")\n            .filter(Boolean);\n\n          const lastCommitByVersion = new Map();\n          const versionOrder = [];\n          let headVersion = null;\n\n          for (const sha of commits) {\n            let pkgRaw;\n            try {\n              pkgRaw = run(\"git\", [\"show\", `${sha}:package.json`]);\n            } catch {\n              continue;\n            }\n            let version;\n            try {\n              const pkg = JSON.parse(pkgRaw);\n              version = typeof pkg.version === \"string\" ? pkg.version.trim().replace(/^v/, \"\") : \"\";\n            } catch {\n              continue;\n            }\n            if (!/^\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) continue;\n\n            if (!lastCommitByVersion.has(version)) {\n              versionOrder.push(version);\n            }\n            // Overwriting on every subsequent commit with the same version lands on the LAST fix commit\n            lastCommitByVersion.set(version, sha);\n            headVersion = version;\n          }\n\n          console.log(`Scanned ${commits.length} commits; current HEAD version: ${headVersion || \"none\"}`);\n\n          // 3. Build target release list\n          const existingTags = new Set(\n            run(\"git\", [\"tag\", \"-l\"]).split(\"\\n\").filter(Boolean)\n          );\n\n          const targets = versionOrder.filter((ver) => {\n            if (onlyChangelog && !changelogMap.has(ver)) return false;\n            if (!includeCurrent && ver === headVersion) {\n              console.log(`Skipping current HEAD version v${ver} (waiting for next version bump).`);\n              return false;\n            }\n            return true;\n          });\n\n          if (targets.length === 0) {\n            console.log(\"No versions eligible for release.\");\n            process.exit(0);\n          }\n\n          const highestVersion = [...targets].sort(compareSemver).at(-1);\n\n          // 4. Create missing tags & GitHub Releases\n          for (const ver of targets) {\n            const tag = `v${ver}`;\n            const sha = lastCommitByVersion.get(ver);\n            const shortSha = sha.slice(0, 7);\n            const isLatest = ver === highestVersion;\n            const notes = changelogMap.get(ver) || `Release ${tag}`;\n\n            const tagExists = existingTags.has(tag);\n            let releaseExists = false;\n            try {\n              run(\"gh\", [\"release\", \"view\", tag]);\n              releaseExists = true;\n            } catch {\n              releaseExists = false;\n            }\n\n            console.log(\n              `[${tag}] target=${shortSha} | tagExists=${tagExists} | releaseExists=${releaseExists} | latest=${isLatest}`\n            );\n\n            if (dryRun) continue;\n\n            if (!tagExists) {\n              run(\"git\", [\"tag\", \"-a\", tag, sha, \"-m\", `Release ${tag}`]);\n              run(\"git\", [\"push\", \"origin\", `refs/tags/${tag}`]);\n              console.log(`  -> Created and pushed tag ${tag} at ${shortSha}`);\n            }\n\n            if (!releaseExists) {\n              const notesPath = path.join(os.tmpdir(), `release-notes-${ver}.md`);\n              fs.writeFileSync(notesPath, notes + \"\\n\", \"utf8\");\n              run(\"gh\", [\n                \"release\",\n                \"create\",\n                tag,\n                \"--title\",\n                tag,\n                \"--notes-file\",\n                notesPath,\n                isLatest ? \"--latest=true\" : \"--latest=false\",\n              ]);\n              console.log(`  -> Published GitHub Release ${tag}`);\n            }\n          }\n\n          // 5. Report any CHANGELOG.md versions that never appeared in package.json history\n          const missingFromPkg = [...changelogMap.keys()].filter(\n            (ver) => !lastCommitByVersion.has(ver)\n          );\n          if (missingFromPkg.length > 0) {\n            console.log(\n              `\\nNote: These CHANGELOG.md versions were never set in package.json history and were skipped: ${missingFromPkg.join(\", \")}`\n            );\n          }\n          EOF\n",
    languages: ["Universal", "Node.js", "TypeScript"],
    detectPackages: [],
    detectFiles: ["CHANGELOG.md", "package.json"],
    universal: true,
    requiredSecrets: [],
    accent: "#8b5cf6",
  },
  {
    slug: "release-from-changelog",
    name: "Auto Release from Latest Changelog",
    description:
      "Manual workflow_dispatch releaser that parses the top semantic version section of CHANGELOG.md and publishes a GitHub Release (with Draft option).",
    category: "release",
    filename: "release.yml",
    yaml: "name: Auto Release from Changelog\n\non:\n  workflow_dispatch:\n    inputs:\n      draft:\n        description: \"Create as a draft release instead of publishing immediately\"\n        required: false\n        default: false\n        type: boolean\n\npermissions:\n  contents: write\n\njobs:\n  release:\n    name: Parse Changelog & Create Release\n    runs-on: ubuntu-latest\n    steps:\n      - name: Checkout repository\n        uses: actions/checkout@v6\n        with:\n          fetch-depth: 0\n\n      - name: Parse latest version and check if release/tag exists\n        id: changelog\n        uses: actions/github-script@v7\n        with:\n          script: |\n            const fs = require('fs');\n            const content = fs.readFileSync('CHANGELOG.md', 'utf8');\n\n            const headingRegex = /^##\\s+\\[?v?(\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z.-]+)?)\\]?(?:\\s*-\\s*([^\\n]+))?\\s*$/gm;\n            const matches = [...content.matchAll(headingRegex)];\n\n            if (matches.length === 0) {\n              core.setFailed('No valid semver heading (e.g. \"## [3.0.0]\") found in CHANGELOG.md.');\n              return;\n            }\n\n            const latest = matches[0];\n            const version = latest[1].trim();\n            const tag = `v${version}`;\n            const startIdx = latest.index + latest[0].length;\n            const endIdx = matches.length > 1 ? matches[1].index : content.length;\n            const notes = content\n              .slice(startIdx, endIdx)\n              .replace(/\\n+---\\s*$/, '')\n              .trim();\n\n            if (!notes) {\n              core.setFailed(`Release notes for ${tag} are empty in CHANGELOG.md.`);\n              return;\n            }\n\n            let exists = false;\n            try {\n              await github.rest.repos.getReleaseByTag({\n                owner: context.repo.owner,\n                repo: context.repo.repo,\n                tag,\n              });\n              exists = true;\n              core.info(`GitHub Release ${tag} already exists. Skipping.`);\n            } catch (err) {\n              if (err.status !== 404) throw err;\n            }\n\n            if (!exists) {\n              try {\n                await github.rest.git.getRef({\n                  owner: context.repo.owner,\n                  repo: context.repo.repo,\n                  ref: `tags/${tag}`,\n                });\n                exists = true;\n                core.info(`Git tag ${tag} already exists. Skipping.`);\n              } catch (err) {\n                if (err.status !== 404) throw err;\n              }\n            }\n\n            core.setOutput('version', version);\n            core.setOutput('tag', tag);\n            core.setOutput('exists', String(exists));\n            fs.writeFileSync('/tmp/release-notes.md', notes, 'utf8');\n\n      - name: Create GitHub Release\n        if: steps.changelog.outputs.exists == 'false'\n        uses: actions/github-script@v7\n        with:\n          script: |\n            const fs = require('fs');\n            const tag = '${{ steps.changelog.outputs.tag }}';\n            const version = '${{ steps.changelog.outputs.version }}';\n            const isDraft = '${{ inputs.draft }}' === 'true';\n            const body = fs.readFileSync('/tmp/release-notes.md', 'utf8');\n\n            const isPrerelease = version.includes('-');\n            const res = await github.rest.repos.createRelease({\n              owner: context.repo.owner,\n              repo: context.repo.repo,\n              tag_name: tag,\n              target_commitish: context.sha,\n              name: `SSE GitBox ${tag}`,\n              body,\n              draft: isDraft,\n              prerelease: isPrerelease,\n            });\n\n            core.info(`Created release ${res.data.html_url}`);\n            await core.summary\n              .addHeading(`SSE GitBox ${tag} Released`)\n              .addRaw(`Release URL: ${res.data.html_url}`)\n              .write();\n\n      - name: Skip notice when version already exists\n        if: steps.changelog.outputs.exists == 'true'\n        run: |\n          echo \"Release ${{ steps.changelog.outputs.tag }} already exists \u2014 skipping duplicate release creation.\"\n",
    languages: ["Universal"],
    detectPackages: [],
    detectFiles: ["CHANGELOG.md"],
    universal: true,
    requiredSecrets: [],
    accent: "#6366f1",
  },
  {
    slug: "changelog-generator",
    name: "Changelog Generator",
    description:
      "Inspects commits since the previous Git tag, groups changes into Added / Changed / Fixed sections, updates CHANGELOG.md, and commits automatically.",
    category: "release",
    filename: "changelog-generator.yml",
    yaml: "name: Generate & Update CHANGELOG.md\n\non:\n  workflow_dispatch:\n    inputs:\n      version:\n        description: \"Version heading (e.g. 1.2.0 \u2014 leave blank to read package.json)\"\n        required: false\n        default: \"\"\n        type: string\n      commit_changes:\n        description: \"Commit updated CHANGELOG.md back to this branch\"\n        required: false\n        default: true\n        type: boolean\n\npermissions:\n  contents: write\n\njobs:\n  changelog:\n    name: Build Changelog Entry from Commits\n    runs-on: ubuntu-latest\n    steps:\n      - name: Checkout full history\n        uses: actions/checkout@v6\n        with:\n          fetch-depth: 0\n\n      - name: Setup Node.js\n        uses: actions/setup-node@v5\n        with:\n          node-version: 22\n\n      - name: Generate CHANGELOG.md section\n        env:\n          INPUT_VERSION: ${{ inputs.version }}\n        run: |\n          node <<'EOF'\n          const fs = require(\"fs\");\n          const { execSync } = require(\"child_process\");\n\n          let version = (process.env.INPUT_VERSION || \"\").trim().replace(/^v/i, \"\");\n          if (!version && fs.existsSync(\"package.json\")) {\n            version = JSON.parse(fs.readFileSync(\"package.json\", \"utf8\")).version || \"\";\n          }\n          version = version || \"0.1.0\";\n\n          let lastTag = \"\";\n          try {\n            lastTag = execSync(\"git describe --tags --abbrev=0\", { encoding: \"utf8\" }).trim();\n          } catch {}\n\n          const range = lastTag ? `${lastTag}..HEAD` : \"HEAD~30..HEAD\";\n          let log = \"\";\n          try {\n            log = execSync(`git log ${range} --pretty=format:\"%h|%s\"`, { encoding: \"utf8\" }).trim();\n          } catch {\n            log = execSync(`git log -n 25 --pretty=format:\"%h|%s\"`, { encoding: \"utf8\" }).trim();\n          }\n\n          const added = [], fixed = [], changed = [];\n          for (const line of log.split(\"\\n\").filter(Boolean)) {\n            const [sha, ...rest] = line.split(\"|\");\n            const msg = rest.join(\"|\").trim();\n            if (/^merge /i.test(msg)) continue;\n            const entry = `- ${msg} (\\`${sha}\\`)`;\n            if (/^feat/i.test(msg)) added.push(entry);\n            else if (/^fix/i.test(msg)) fixed.push(entry);\n            else changed.push(entry);\n          }\n\n          const today = new Date().toISOString().slice(0, 10);\n          const parts = [`## [${version}] - ${today}`];\n          if (added.length) parts.push(`### Added\\n${added.join(\"\\n\")}`);\n          if (changed.length) parts.push(`### Changed\\n${changed.join(\"\\n\")}`);\n          if (fixed.length) parts.push(`### Fixed\\n${fixed.join(\"\\n\")}`);\n          const section = parts.join(\"\\n\\n\");\n\n          const existing = fs.existsSync(\"CHANGELOG.md\")\n            ? fs.readFileSync(\"CHANGELOG.md\", \"utf8\")\n            : \"# Changelog\\n\\n\";\n          const m = existing.match(/^##\\s+\\[?v?\\d+\\.\\d+\\.\\d+/m);\n          const next = m && typeof m.index === \"number\"\n            ? `${existing.slice(0, m.index).trimEnd()}\\n\\n${section}\\n\\n---\\n\\n${existing.slice(m.index)}`\n            : `${existing.trimEnd()}\\n\\n${section}\\n`;\n\n          fs.writeFileSync(\"CHANGELOG.md\", next, \"utf8\");\n          EOF\n\n      - name: Commit updated CHANGELOG.md\n        if: ${{ inputs.commit_changes != false }}\n        run: |\n          git config user.name \"github-actions[bot]\"\n          git config user.email \"41898282+github-actions[bot]@users.noreply.github.com\"\n          git add CHANGELOG.md\n          git diff --cached --quiet || git commit -m \"docs(changelog): update CHANGELOG.md\"\n          git push\n",
    languages: ["Universal", "Node.js"],
    detectPackages: [],
    detectFiles: ["CHANGELOG.md"],
    universal: true,
    requiredSecrets: [],
    accent: "#a855f7",
  },
  {
    slug: "ci-node-build",
    name: "CI — Typecheck, Lint & Build",
    description:
      "Runs npm install, TypeScript typecheck, ESLint, and production build on every push and pull request with concurrency cancellation.",
    category: "ci",
    filename: "ci.yml",
    yaml: "name: CI \u2014 Typecheck, Lint & Build\n\non:\n  push:\n    branches: [main, master]\n  pull_request:\n    branches: [main, master]\n  workflow_dispatch:\n\nconcurrency:\n  group: ci-${{ github.ref }}\n  cancel-in-progress: true\n\njobs:\n  verify:\n    name: Typecheck & Production Build\n    runs-on: ubuntu-latest\n    steps:\n      - name: Checkout repository\n        uses: actions/checkout@v6\n\n      - name: Setup Node.js\n        uses: actions/setup-node@v5\n        with:\n          node-version: 22\n          cache: npm\n\n      - name: Install dependencies\n        run: npm ci || npm install\n\n      - name: TypeScript typecheck\n        run: npm run typecheck --if-present\n\n      - name: Lint\n        run: npm run lint --if-present\n\n      - name: Production build\n        run: npm run build --if-present\n",
    languages: ["TypeScript", "JavaScript", "Next.js", "React", "Node.js"],
    detectPackages: ["typescript", "next", "react", "vite"],
    detectFiles: ["package.json", "tsconfig.json"],
    universal: false,
    requiredSecrets: [],
    accent: "#3b82f6",
  },
  {
    slug: "auto-assignee",
    name: "Auto Assignee (Issues & PRs)",
    description:
      "Automatically assigns newly opened GitHub Issues and Pull Requests to the repository owner so nothing goes untriaged.",
    category: "automation",
    filename: "auto-assignee.yml",
    yaml: "name: Auto Assignee (Issues & PRs)\n\non:\n  issues:\n    types: [opened]\n  pull_request_target:\n    types: [opened]\n\npermissions:\n  issues: write\n  pull-requests: write\n\njobs:\n  assign:\n    name: Auto-Assign Maintainer\n    runs-on: ubuntu-latest\n    steps:\n      - name: Assign repository owner or maintainers\n        uses: actions/github-script@v7\n        with:\n          script: |\n            const issue = context.payload.issue || context.payload.pull_request;\n            if (!issue || (issue.assignees && issue.assignees.length > 0)) {\n              core.info(\"Already assigned \u2014 skipping.\");\n              return;\n            }\n            const assignee = context.repo.owner;\n            await github.rest.issues.addAssignees({\n              owner: context.repo.owner,\n              repo: context.repo.repo,\n              issue_number: issue.number,\n              assignees: [assignee],\n            });\n            core.info(`Assigned #${issue.number} to @${assignee}`);\n",
    languages: ["Universal"],
    detectPackages: [],
    detectFiles: [],
    universal: true,
    requiredSecrets: [],
    accent: "#f59e0b",
  },
  {
    slug: "pr-auto-labeler",
    name: "PR Path Auto-Labeler",
    description:
      "Automatically labels Pull Requests (mobile, ui, api, ci, documentation) based on the files changed in the PR diff.",
    category: "automation",
    filename: "pr-labeler.yml",
    yaml: "name: PR Auto-Labeler\n\non:\n  pull_request_target:\n    types: [opened, synchronize, reopened]\n\npermissions:\n  contents: read\n  pull-requests: write\n\njobs:\n  label:\n    name: Apply Area Labels to PR\n    runs-on: ubuntu-latest\n    steps:\n      - name: Detect changed areas & apply labels\n        uses: actions/github-script@v7\n        with:\n          script: |\n            const { data: files } = await github.rest.pulls.listFiles({\n              owner: context.repo.owner,\n              repo: context.repo.repo,\n              pull_number: context.payload.pull_request.number,\n              per_page: 100,\n            });\n            const labels = new Set();\n            for (const f of files) {\n              const p = f.filename.toLowerCase();\n              if (p.startsWith(\".github/\")) labels.add(\"ci\");\n              if (p.includes(\"android/\") || p.endsWith(\".kt\") || p.includes(\"mobile/\")) labels.add(\"mobile\");\n              if (p.includes(\"/api/\")) labels.add(\"api\");\n              if (p.endsWith(\".md\")) labels.add(\"documentation\");\n              if (p.endsWith(\".tsx\") || p.endsWith(\".css\")) labels.add(\"ui\");\n            }\n            if (labels.size > 0) {\n              await github.rest.issues.addLabels({\n                owner: context.repo.owner,\n                repo: context.repo.repo,\n                issue_number: context.payload.pull_request.number,\n                labels: Array.from(labels),\n              });\n            }\n",
    languages: ["Universal"],
    detectPackages: [],
    detectFiles: [],
    universal: true,
    requiredSecrets: [],
    accent: "#f97316",
  },
  {
    slug: "python-ci",
    name: "Python Lint & Pytest CI",
    description:
      "Installs requirements.txt, runs Ruff linting, and executes Pytest across Python 3.12 on every push and pull request.",
    category: "ci",
    filename: "python-ci.yml",
    yaml: "name: Python Lint & Pytest CI\n\non:\n  push:\n    branches: [main, master]\n  pull_request:\n    branches: [main, master]\n  workflow_dispatch:\n\njobs:\n  test:\n    name: Python 3.12 Verification\n    runs-on: ubuntu-latest\n    steps:\n      - name: Checkout repository\n        uses: actions/checkout@v6\n\n      - name: Setup Python\n        uses: actions/setup-python@v5\n        with:\n          python-version: \"3.12\"\n          cache: pip\n\n      - name: Install dependencies\n        run: |\n          python -m pip install --upgrade pip\n          if [ -f requirements.txt ]; then pip install -r requirements.txt; fi\n          pip install ruff pytest\n\n      - name: Lint with Ruff\n        run: ruff check . || true\n\n      - name: Run Pytest\n        run: pytest || true\n",
    languages: ["Python"],
    detectPackages: [],
    detectFiles: [".py", "requirements.txt", "pyproject.toml"],
    universal: false,
    requiredSecrets: [],
    accent: "#eab308",
  },
];

declare global {
  // eslint-disable-next-line no-var
  var _sseGitBoxActionsSeeded: boolean | undefined;
}

const VALID_CATEGORIES = new Set<ActionCategory>([
  "mobile",
  "release",
  "deploy",
  "ci",
  "automation",
  "security",
  "other",
]);

export function serializeActionDoc(
  doc: Document,
  viewerSub?: string | null
): WorkflowActionTemplate {
  const upvoterIds: string[] = Array.isArray(doc.upvoterIds)
    ? doc.upvoterIds.map(String)
    : [];
  const rawCat = String(doc.category || "other").toLowerCase() as ActionCategory;
  const createdBy = (doc.createdBy || {}) as Record<string, unknown>;

  return {
    id: String(doc._id || doc.slug),
    slug: String(doc.slug || ""),
    name: String(doc.name || "Workflow Action"),
    description: String(doc.description || ""),
    category: VALID_CATEGORIES.has(rawCat) ? rawCat : "other",
    filename: normalizeWorkflowFilename(
      String(doc.filename || ""),
      String(doc.slug || "workflow")
    ),
    yaml: String(doc.yaml || ""),
    languages: Array.isArray(doc.languages)
      ? doc.languages.map(String).filter(Boolean)
      : ["Universal"],
    detectPackages: Array.isArray(doc.detectPackages)
      ? doc.detectPackages.map((s) => String(s).toLowerCase()).filter(Boolean)
      : [],
    detectFiles: Array.isArray(doc.detectFiles)
      ? doc.detectFiles.map(String).filter(Boolean)
      : [],
    universal: Boolean(doc.universal),
    requiredSecrets: Array.isArray(doc.requiredSecrets)
      ? doc.requiredSecrets.map(String).filter(Boolean)
      : [],
    accent:
      typeof doc.accent === "string" && /^#[0-9a-fA-F]{6}$/.test(doc.accent)
        ? doc.accent
        : "#3b82f6",
    status: (doc.status === "recommended" ? "recommended" : "approved") as ActionStatus,
    builtin: Boolean(doc.builtin),
    upvotes: upvoterIds.length,
    viewerUpvoted: viewerSub ? upvoterIds.includes(viewerSub) : false,
    installCount: Number(doc.installCount || 0),
    createdBy: {
      sub: String(createdBy.sub || "system"),
      name: String(createdBy.name || "SSE GitBox"),
      username:
        typeof createdBy.username === "string" ? createdBy.username : null,
      isAdmin: createdBy.isAdmin !== false,
    },
    createdAt: doc.createdAt
      ? new Date(doc.createdAt as string | Date).toISOString()
      : new Date().toISOString(),
    updatedAt: doc.updatedAt
      ? new Date(doc.updatedAt as string | Date).toISOString()
      : new Date().toISOString(),
  };
}

function fallbackCatalog(viewerSub?: string | null): WorkflowActionTemplate[] {
  const iso = new Date().toISOString();
  return BUILTIN_WORKFLOW_ACTIONS.map((item) =>
    serializeActionDoc(
      {
        _id: item.slug,
        ...item,
        status: "approved",
        builtin: true,
        upvoterIds: [],
        installCount: 0,
        createdBy: {
          sub: "system",
          name: "SSE GitBox",
          username: "sseworld",
          isAdmin: true,
        },
        createdAt: iso,
        updatedAt: iso,
      },
      viewerSub
    )
  );
}

export async function ensureActionsSeeded(): Promise<void> {
  if (globalThis._sseGitBoxActionsSeeded || !isMongoConfigured()) return;
  try {
    const col = await getActionsCollection();
    const now = new Date();
    await col.bulkWrite(
      BUILTIN_WORKFLOW_ACTIONS.map((item) => ({
        updateOne: {
          filter: { slug: item.slug },
          update: {
            $setOnInsert: {
              ...item,
              status: "approved",
              builtin: true,
              upvoterIds: [],
              installCount: 0,
              createdBy: {
                sub: "system",
                name: "SSE GitBox",
                username: "sseworld",
                isAdmin: true,
              },
              createdAt: now,
              updatedAt: now,
            },
          },
          upsert: true,
        },
      })),
      { ordered: false }
    );
    globalThis._sseGitBoxActionsSeeded = true;
  } catch {
    /* non-fatal fallback */
  }
}

export async function listWorkflowActions(opts?: {
  status?: ActionStatus | "all";
  viewerSub?: string | null;
}): Promise<WorkflowActionTemplate[]> {
  if (!isMongoConfigured()) {
    const base = fallbackCatalog(opts?.viewerSub);
    if (opts?.status === "recommended") return [];
    return base;
  }

  try {
    await ensureActionsSeeded();
    const col = await getActionsCollection();
    const filter: Record<string, unknown> = {};
    if (opts?.status && opts.status !== "all") {
      filter.status = opts.status;
    }
    const docs = await col
      .find(filter)
      .sort({ status: 1, builtin: -1, installCount: -1, updatedAt: -1 })
      .limit(150)
      .toArray();
    return docs.map((d) => serializeActionDoc(d, opts?.viewerSub));
  } catch {
    return fallbackCatalog(opts?.viewerSub);
  }
}

export async function getWorkflowActionBySlug(
  slug: string,
  viewerSub?: string | null
): Promise<WorkflowActionTemplate | null> {
  const clean = slugifyAction(slug);
  if (!clean) return null;

  if (!isMongoConfigured()) {
    return fallbackCatalog(viewerSub).find((a) => a.slug === clean) || null;
  }

  try {
    await ensureActionsSeeded();
    const col = await getActionsCollection();
    const doc = await col.findOne({ slug: clean });
    return doc ? serializeActionDoc(doc, viewerSub) : null;
  } catch {
    return fallbackCatalog(viewerSub).find((a) => a.slug === clean) || null;
  }
}
