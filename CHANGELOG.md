# Changelog

All notable changes to **SSE GitBox** (`sse-gitbox-web`) are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [3.15.0] - 2027-01-01

### Added
- **Step-by-Step Large Upload Queue (`src/lib/upload-chunks.ts`, `src/components/UploadWizard.tsx`):**
  - Automatically detects large uploads (`> 100` files or `> 12 MB`, such as 880+ file folders/ZIPs) in both **Clean Replace** and **Direct Upload** modes and separates them into manageable commit steps (`50`, `100`, or `150` files per step).
  - Supports **Auto-Upload All Steps** (with **Pause After Current Step**), **Upload Step X Only** for manual step-by-step control, and **Retry Step X / Resume Remaining** so already-completed steps stay committed on GitHub without losing progress.
  - Added in-session blob SHA caching (including partial batch recovery) and paginated file preview rendering (`150` files per page) so large selections stay smooth on mobile.

### Fixed
- **Rate-Limit & Timeout Resilience for Bulk Uploads (`src/lib/github-api.ts`, `src/app/api/github/blob/route.ts`, `src/app/api/github/commit/route.ts`, `src/components/UploadWizard.tsx`):**
  - Added `ghFetchWithRetry`, `Retry-After` / secondary rate-limit detection, and automatic client-side retry with live countdowns on HTTP `429`, secondary `403`, `5xx`, and transient network errors.
  - Reduced blob micro-batch size to `6` files / `1.4 MB` raw with gentle server concurrency (`2`) and `maxDuration = 60`, plus safe non-JSON error handling (`413` / `504`).
  - Added automatic server-side Git tree chunking (`250` entries per `POST /git/trees` call) and raised schema limits in `/api/github/commit` so large commits and post-wipe blob reuse never time out.

### Changed
- Updated `package.json`, `package-lock.json`, `/api/endpoints`, `/api/health`, `/api/launcher-apps`, `generated-api-routes.json`, `README.md`, and `User-Agent` to `3.15.0`.

---

## [3.14.0] - 2026-12-14

### Added
- **VS Code-Style JSON Schema IntelliSense in `ShikiCodeEditor` (`src/lib/json-schema-catalog.ts`, `src/lib/json-schema-engine.ts`, `src/components/JsonSchemaPopover.tsx`, `src/components/ShikiCodeEditor.tsx`):**
  - Predefined JSON Schemas & Default JSON templates for `vercel.json`, `tsconfig.json` / `jsconfig.json`, `package.json`, `eas.json`, `app.json`, `.prettierrc.json`, `manifest.json`, and `components.json`.
  - Cursor-aware property key & enum/boolean value autocomplete triggered automatically while typing, via `Ctrl+Space`, or via the mobile-friendly **Suggest** toolbar button, plus live syntax & schema validation problems with click-to-jump line numbers.
  - **Add Any Custom Schema** (`POST /api/schemas` + `localStorage`) via any public HTTPS JSON Schema URL (proxied safely through `GET /api/json-schema?url=...`) or pasted inline JSON Schema, plus automatic `"$schema"` URL detection inside any JSON file.
  - **Replace with Default JSON** 1-click button (undoable via Undo) and **Insert `$schema`** shortcut.
- **Persistent URL Tab Synchronization (`?tab=...`):**
  - Synced active tabs in `/repo/[owner]/[repo]` (`files`, `commits`, `actions`, `releases`, `prs`, `upload`, `delete`) and `/actions` (`approved`, `recommended`, `all`) to the URL query string so reloads, shared links, sign-in redirects, and browser Back/Forward always stay on the same tab.

### Changed
- Updated `package.json`, `package-lock.json`, `/api/endpoints`, `/api/health`, `/api/launcher-apps`, `generated-api-routes.json`, `README.md`, and `User-Agent` to `3.14.0`.

---

## [3.13.0] - 2026-12-14

### Added
- **Markdown Reader with Shiki Code Highlighting (`src/components/MarkdownReader.tsx`, `src/lib/syntax-highlight.ts`):**
  - Renders `.md`, `.mdx`, and `.markdown` files with full GFM support (headings, tables, blockquotes, GitHub `[!NOTE]`/`[!TIP]`/`[!WARNING]` alerts, task checklists, inline formatting, relative repository image loading, and internal repo link navigation).
  - Highlights every fenced code block inside Markdown using **Shiki** (`night-owl` dark / `one-light` light) with line numbers, language badges, and 1-click Copy buttons.
  - Auto-renders the active folder's `README.md` directly below the file list inside `RepoFileManager` with an **Open Full / Edit** button.
- **Interactive SVG Previewer & Live Sandboxed File Runners (`src/components/RichFilePreview.tsx`, `src/components/CodeViewerPanel.tsx`, `src/components/RepoFileManager.tsx`):**
  - **SVG (`.svg`):** Live preview with Checkerboard / Dark / Light canvas toggle, zoom controls, `viewBox` inspector, 1-click **Export PNG**, and Code/Edit switching.
  - **HTML (`.html`, `.htm`):** Sandboxed `iframe` live runner with Desktop / Tablet / Mobile viewport switcher, Re-run control, and live Console output inspector.
  - **JavaScript / TypeScript (`.js`, `.mjs`, `.cjs`, `.ts`):** Opt-in browser sandbox runner with captured `console` logs and execution timing.
  - **CSV / TSV (`.csv`, `.tsv`) & JSON (`.json`):** Searchable, sortable data table viewer and collapsible interactive JSON tree explorer.
  - **Inline Media & PDF Viewer:** Added inline preview support (up to 8 MB) for `.pdf`, `.mp4`/`.webm`/`.mov` video, `.mp3`/`.wav`/`.ogg`/`.m4a` audio, and `.avif`/`.png`/`.jpg`/`.webp`/`.gif` images.
  - Added a live **Preview** tab inside inline **Edit** mode (`Edit Code | Preview | Preview Diff`) for Markdown, SVG, HTML, CSV, and JSON files.

### Changed
- Updated `package.json`, `package-lock.json`, `/api/endpoints`, `/api/health`, `/api/launcher-apps`, `README.md`, and `User-Agent` to `3.13.0`.

---

## [3.12.0] - 2026-12-14

### Fixed
- **Strict Sequential Step Locking (`src/components/UploadWizard.tsx`, `src/components/DeleteWizard.tsx`):**
  - Locked future steps in the top stepper progress bar with a lock icon (`disabled`) until the previous step is completed and required fields (branch name, staged files, commit title) are filled.
- **Inline Below-Button Upload Progress & Status (`src/components/UploadWizard.tsx`, `src/components/DeleteWizard.tsx`):**
  - Moved the upload progress bar, error alerts, and Direct Upload success card from the top of the form to immediately below each step's action buttons so mobile users see progress and feedback right where they tap without scrolling back to the top.
- **Release Version Selector (`src/lib/ai-release-pr.ts`, `src/app/api/github/releases/route.ts`, `src/components/ReleasePanel.tsx`, `src/lib/types.ts`):**
  - Added detection for unreleased `package.json` versions (e.g. showing **Current: `v1.1.0` (Unreleased)** by default instead of skipping ahead to `v1.2.0`), alongside **Patch**, **Minor**, and **Major** quick-select options.
  - Locked the Release Tag field against manual editing so releases strictly use the selected Current / Patch / Minor / Major version.

### Changed
- Updated `package.json`, `package-lock.json`, `/api/endpoints`, `/api/health`, `/api/launcher-apps`, `README.md`, and `User-Agent` to `3.12.0`.

---

## [3.11.0] - 2026-12-14

### Added
- **Predefined GitHub Actions Add Box (`Actions` tab inside `/repo/[owner]/[repo]`, `RepoActionsPanel.tsx`, `/api/github/actions/detect`, `/api/github/actions/install`):**
  - Automatically scans each repository's file tree and `package.json` (root & nested mobile packages) to detect languages and frameworks (`React Native`, `Expo`, `Kotlin`, `Android`, `Vercel`, `Next.js`, `TypeScript`, `Python`, `Changelog`).
  - Smartly recommends matching workflows—such as **Android APK & AAB Builder** and **Android Keystore Generator** when React Native or Kotlin is detected, **Vercel Deploy** when `vercel.json`/`next` is present, plus **Auto Tag & Release (`release-change.yml`)**, **Auto Release (`release.yml`)**, **Changelog Generator**, **CI Build**, **Auto Assignee**, and **PR Auto-Labeler**.
  - Supports multi-select batch installation into `.github/workflows/` in a single atomic commit, live YAML customization inside `ShikiCodeEditor`, installed-workflow detection, and optional Co-Authors.
- **Actions Dashboard & Community Recommendations (`/actions`, `/actions/new`, `/actions/[slug]/edit`, `ActionEditorForm.tsx`, `/api/actions`, `/api/actions/[slug]`):**
  - Added a dedicated **Actions Dashboard** (`/actions`) linked from `TopNav` with Predefined Actions & User Recommendations tabs, category & language filtering, YAML preview modal, community upvoting (`+1`), and 1-click Admin Approval.
  - Added dedicated **`/actions/new`** and **`/actions/[slug]/edit`** pages where admins can create/edit predefined actions (with custom languages, auto-detect package/file triggers, required secrets, and Shiki YAML editor) and any logged-in user can recommend new actions.

### Changed
- Updated `package.json`, `package-lock.json`, `/api/endpoints`, `/api/health`, `/api/launcher-apps`, `README.md`, `generated-api-routes.json`, and `User-Agent` to `3.11.0`.

---

## [3.10.0] - 2026-12-12

### Added
- **AI Releaser & Changelog Generator (`Releases` tab, `ReleasePanel.tsx`, `src/lib/ai-release-pr.ts`, `/api/github/releases`, `/api/ai/release-notes`):**
  - Automatically checks all previous GitHub releases, tags, `package.json`, existing `CHANGELOG.md`, and commits/file diffs since the last release before generating a draft.
  - Generates suggested SemVer tags (`Patch` / `Minor` / `Major`), Release Title, GitHub Release Notes, and Keep-a-Changelog `CHANGELOG.md` entries with an interactive Shiki Markdown editor for full review before publishing.
  - Publishes to GitHub only after explicit approval, with optional atomic `CHANGELOG.md` commit, `package.json` version bump, Draft/Pre-release flags, and optional Co-Authors.
- **Daily AI Quotas with Admin Bypass (`src/lib/ai-rate-limit.ts`, `src/lib/mongodb.ts`):**
  - Added MongoDB-backed daily rate limits (`AI_RELEASE_DAILY_LIMIT=3`, `AI_CHANGELOG_DAILY_LIMIT=5`) strictly on the Release and Changelog generators, with live remaining-quota badges.
  - Kept the Commit Message Generator and Pull Request Generator completely unlimited, and bypassed all limits for Admins (`sseRole` admin/head/owner or `ADMIN_EMAILS` / `ADMIN_USERNAMES`).
- **AI Pull Request Title & Description Generator (`Pull Requests` tab, `PullRequestPanel.tsx`, `/api/ai/pr-message`, `/api/github/pull-request`):**
  - Added unlimited AI PR title & Markdown description generation comparing any two branches (accessible from the new **Pull Requests** tab and **UploadWizard Step 4 → Draft PR with AI**), plus 1-click direct Pull Request creation on GitHub and open PR listing.
- **Optional Co-Authors on All Commits (`CommitMessageFields.tsx`, `src/lib/commit-context.ts`):**
  - Added an optional collapsible Co-Authors picker across Upload, Clean Replace, Merge, Delete, Inline Code Edit, New File, and Release Changelog commits, appending standard GitHub `Co-authored-by: Name <email>` trailers (supporting `@username` GitHub noreply shorthand and recent co-author memory).

### Changed
- Updated `package.json`, `package-lock.json`, `/api/endpoints`, `/api/health`, `/api/launcher-apps`, `README.md`, `.env.example`, `generated-api-routes.json`, and `User-Agent` to `3.10.0`.

---

## [3.9.0] - 2026-12-12

### Added
- **Live Shiki Code Editor (`src/components/ShikiCodeEditor.tsx`, `src/lib/syntax-highlight.ts`):**
  - Replaced plain edit textareas in both **CodeViewerPanel** (inline Edit mode) and **NewFileModal** with a synchronized Shiki dual-theme live editor (`Night Owl` dark / `One Light` light) featuring pixel-matched line-number gutters, active line indicator, and a VS Code-style `Ln, Col` status bar.
  - Added mobile-friendly editor toolbar controls: **Undo / Redo**, **Tab / Shift+Tab** indentation + **Enter** auto-indent, **Find & Replace** (`Ctrl+F`, case-sensitive toggle, Replace 1 / Replace All), **Word Wrap**, **1-Click Format JSON** with syntax error reporting, **Reset to Original**, and **Fullscreen Expand**.
- **Shiki-Highlighted Diffs, Quick File Search & File History Jump:**
  - Added Shiki syntax highlighting, **Word Wrap**, and **Copy Patch** to `FileDiffModal` and `CodeViewerPanel`'s live Preview Diff tab, plus **Word Wrap** to `CommitHistoryPanel`.
  - Added **Find in File** line search and a **History** button in `CodeViewerPanel` that opens the **Commits** tab pre-filtered to the active file path.

### Fixed
- **Mobile Diff Modal Header (`FileDiffModal.tsx`):** Fixed the squeezed single-row header on narrow phones where the filename, `MODIFIED` badge, and file size wrapped into a narrow column; switched to a clean 2-row responsive header.
- **Mobile Code Viewer Action Bar (`CodeViewerPanel.tsx`):** Fixed the **Download** button clipping off the right card edge on narrow phones by placing file size & line count neatly beneath the filename and giving the action buttons full row width.
- Updated `package.json`, `package-lock.json`, `/api/endpoints`, `/api/health`, `/api/launcher-apps`, `README.md`, `.env.example`, `generated-api-routes.json`, and `User-Agent` to `3.9.0`.

---

## [3.8.0] - 2026-12-12

### Added
- **Commit History & Live Commit Diff Inspector (`Commits` tab, `CommitHistoryPanel.tsx`, `GET /api/github/commits`, `GET /api/github/commits/[sha]`):**
  - Added a dedicated **Commits** tab inside `/repo/[owner]/[repo]` (accessible for both public visitors and signed-in users) showing recent branch commits with author avatars, relative timestamps, verified badges, SHA copy buttons, file/folder path filtering, and pagination.
  - Clicking any commit opens its live GitHub diff directly in GitBox with `+additions / -deletions`, collapsible file cards, status badges (`Added`, `Modified`, `Removed`, `Renamed`), and line-numbered unified diff hunks.
- **Inline Code Editor with Live Diff Preview & AI Commit (`CodeViewerPanel.tsx`):**
  - Added an **Edit** button on text/code files for signed-in users with write access, supporting live **Edit Code** / **Preview Diff** tabs, real-time `+additions / -deletions` hunk calculation, **Generate with AI** commit messaging from the live diff, and 1-click atomic commit straight to the active branch.
- **Quick `+ New File` Creator (`NewFileModal.tsx`, `RepoFileManager.tsx`):**
  - Added a **New File** button in the file manager toolbar (and empty-repo view) to create nested files directly in the browser with AI commit message generation and empty-repo bootstrap support.

### Changed
- Updated `package.json`, `package-lock.json`, `/api/endpoints`, `/api/health`, `/api/launcher-apps`, `README.md`, `.env.example`, `generated-api-routes.json`, and `User-Agent` to `3.8.0`.

---

## [3.7.0] - 2026-12-12

### Added
- **Organization & User Repository Browser (`/repos/[username]`, `GET /api/github/owner/[username]`):**
  - Added dedicated `/repos/{username}` pages to browse all repositories for any GitHub organization (e.g. `sse-web`, `sse-bots`, `sse-science`) or personal username (`sseworld`), automatically merging public repos with private repos granted to the SSE GitBox GitHub App when signed in.
  - Added organization/user profile header, quick org switcher, connected org chips, live search, language/visibility filters, sorting (`Recently Updated`, `Most Stars`, `Name A–Z`), clickable `{owner}` breadcrumbs inside `/repo/[owner]/[repo]`, and direct org/username routing from the homepage search bar and `Ctrl+K` Quick Jump.
- **Interactive Git Diff Viewer (`src/lib/git-diff.ts`, `src/components/FileDiffModal.tsx`):**
  - Added a GitHub-style unified Git diff viewer accessible from every `New` / `Modified` staged file (**Diff** button) and via **Review Git Diff** in `UploadWizard`.
  - Computes line-by-line additions (`+`), deletions (`-`), and unified `@@ ... @@` hunks in the browser with old/new line number gutters, **Changes Only** vs **Full File** toggle, `←`/`→` navigation across changed files, and inline include/ignore toggles.
- **Diff-Driven AI Commit Generation (`src/lib/commit-context.ts`, `src/lib/ai-commit.ts`, `POST /api/ai/commit-message`):**
  - Upgraded **Generate with AI** to fetch existing blobs for modified files, compute real unified git diffs and `+additions / -deletions` stats, and send the actual changed hunks to Gemini / OpenAI / Groq / OpenRouter (and the smart fallback) so commit titles and descriptions accurately summarize real code changes.

### Fixed
- Restored `src/app/api/health/route.ts` and updated version metadata across `package.json`, `package-lock.json`, `/api/endpoints`, `/api/health`, `/api/launcher-apps`, `README.md`, `.env.example`, and `User-Agent` to `3.7.0`.

---

## [3.6.0] - 2026-12-12

### Added
- **Smart Diff & Skip Unchanged Files (`src/lib/git-blob-hash.ts`, `src/components/UploadWizard.tsx`):**
  - Automatically computes GitHub-compatible Git blob SHA-1 hashes (`SHA-1("blob <size>\0<bytes>")`) in the browser (with CRLF-to-LF line-ending tolerance and a pure-JS SHA-1 fallback) whenever you pick a folder, `.ZIP` archive, or files.
  - Compares every staged file against the target branch's Git tree (`New`, `Modified`, or `Unchanged`) with zero extra GitHub API calls and automatically ignores unchanged files so only changed files are uploaded.
  - Added a **Skip unchanged files (Smart Diff)** toggle, diff summary bar (`New` / `Modified` / `Unchanged` + upload bytes saved), filter tabs (`Changed`, `All`, `Unchanged`), and automatic branch-tree fetching when switching target branches in Direct Upload.
  - Added **Smart Blob Reuse** for Clean Replace after a Step 2 Wipe: unchanged files reuse their existing GitHub blob SHAs directly in the Step 3 tree without re-uploading a single byte.

### Changed
- **Faster Parallel Blob Uploads (`POST /api/github/blob`):** Upgraded sequential per-file blob creation to bounded parallel uploads (concurrency of 4) to speed up uploading changed files.
- **Safe Folder Replacement (`POST /api/github/commit`):** Added `preservePaths` support so Direct Upload with **Replace folder completely** keeps skipped unchanged files intact while still deleting removed files.
- **Sharper AI Commit Messages (`src/lib/commit-context.ts`):** Excluded unchanged files from AI commit analysis so generated titles and descriptions reflect only truly added or modified files.
- Updated `package.json`, `package-lock.json`, `/api/endpoints`, `/api/health`, `README.md`, `.env.example`, and `User-Agent` to `3.6.0`.

---

## [3.5.0] - 2026-12-11

### Added
- **SSE App Launcher in Top Navigation (`AppLauncher.tsx`, `GET /api/launcher-apps`):**
  - Added a portal-rendered 9-dot (`LayoutGrid`) **App Launcher** popover in `TopNav` synced dynamically with **SSE Accounts** (`/api/apps`), displaying up to 6 pinned Studio Apps with sanitized SVG/logo icons, accent badges, active site indicator (`Here`), refresh button, and a **More Apps** button linking to `${SSE_ACCOUNTS_URL}/apps`.
  - Added server-side cached proxy (`GET /api/launcher-apps`) with 5-minute in-memory & CDN caching and a graceful fallback app list if SSE Accounts is unreachable.

### Fixed
- **TypeScript Build Fixes (`src/lib/ai-commit.ts`, `src/lib/commit-context.ts`):**
  - Annotated `AiProvider[]` on the provider fallback order in `ai-commit.ts` to resolve strict TypeScript union widening errors during `npm run build`.
  - Fixed `sf.included` property access and `File | Blob` typing in `commit-context.ts` for staged upload snippet extraction.

### Changed
- Updated `package.json`, `/api/endpoints`, `/api/health`, `README.md`, `.env.example`, and `User-Agent` to `3.5.0`.

---

## [3.4.0] - 2026-12-11

### Added
- **AI Commit Title & Description Generator (`POST /api/ai/commit-message`, `src/lib/ai-commit.ts`):**
  - Added VS Code / GitHub-style **Generate with AI** commit messaging powered by **Google Gemini (`gemini-3.5-flash-lite` with `gemini-3.8-flash` fallback)** via structured JSON output, with optional drop-in support for **OpenAI (`gpt-5-mini`)**, **Groq (`openai/gpt-oss-20b`)**, **OpenRouter (`openrouter/free`)**, and a deterministic smart fallback when no API key is configured.
  - Added client-side change analyzer (`src/lib/commit-context.ts`) that detects newly added vs modified staged files and samples key code/version files (skipping binaries and lockfiles) for accurate commit headlines and bulleted descriptions.
  - Added reusable `CommitMessageFields` component (`src/components/CommitMessageFields.tsx`) featuring a 72-char title counter, expandable description textarea, **Conventional** vs **Plain** style switcher, and live model badge.

### Changed
- **Upload & Delete Wizards (`UploadWizard.tsx`, `DeleteWizard.tsx`):** Upgraded Direct Upload, Clean Replace (Step 2 Wipe, Step 3 Upload, Step 4 Merge), and Delete Wizard with separate **Commit Title** + **Description** fields (joined with `\n\n` for native GitHub commit descriptions) and 1-click AI generation.
- **Commit API Message Limits (`/api/github/commit`, `/api/github/wipe`, `/api/github/merge`):** Raised maximum commit message length from 300 to 4,000 characters to support full multi-line commit descriptions.
- Updated `package.json`, `/api/endpoints`, `/api/health`, `README.md`, `.env.example`, and `User-Agent` to `3.4.0`.

---

## [3.3.2] - 2026-12-11

### Fixed
- **Compact Code Viewer & File List Heights (`CodeViewerPanel.tsx`, `RepoFileManager.tsx`):** Removed forced `min-h-[380px]` on the code viewer and `min-h-[400px]` on the file table so short files (e.g. 3–4 line configs) and small folders close tightly right beneath their last line without wasted empty space; added a clean empty-file state for 0-byte files and fixed mobile metadata truncation (`Night...`).
- **Phantom Trailing Blank Line (`src/lib/syntax-highlight.ts`):** Stripped a single trailing EOF newline before line splitting and Shiki highlighting so files ending in `\n` no longer display an extra empty numbered line at the bottom.
- **Eliminated Redundant GitHub API Fetches on Folder Navigation (`/repo/[owner]/[repo]/page.tsx`):** Tracked the loaded `owner/repo@branch` key so opening folders (`?path=...`) switches directories instantaneously in memory without re-fetching `/api/github/tree`.
- **Preserved Upload Step 4 (PR / Merge) & Delete Summary Screens (`/repo/[owner]/[repo]/page.tsx`, `DeleteWizard.tsx`):** Removed branch and selection dependencies from wizard React `key` props so pushing a commit on `sse-gitbox` no longer remounts the wizard back to Step 1 while the branch tree refreshes.
- **Mobile Branch Switcher Keyboard Popup (`BranchDropdown.tsx`):** Removed `autoFocus` from the branch search input so tapping the branch dropdown on mobile does not force the on-screen keyboard over the branch list.
- **Auto-SSO Default (`src/lib/github-session.ts`):** Changed `NEXT_PUBLIC_AUTO_SSO` default to `false` so unauthenticated visitors stay on public download pages until clicking Sign In.

### Changed
- **Custom Branch Dropdown in Direct Upload (`UploadWizard.tsx`):** Replaced the native `<select>` branch picker with `BranchDropdown` and added a same-branch guard before merging.
- Updated `package.json`, `/api/endpoints`, and `/api/health` version to `3.3.2`.

---

## [3.3.1] - 2026-12-11

### Fixed
- **Bright White File List Divider Lines (`src/app/globals.css`):** Fixed `.gb-divider.divide-y > :not(:last-child)` inheriting bright text `currentColor` in Tailwind v4 by binding row dividers to `--gb-border-subtle` (`rgba(255, 255, 255, 0.06)` in Dark Mode / `#edf1f7` in Light Mode).
- **Mobile Code Viewer Header Layout (`src/components/CodeViewerPanel.tsx`):** Stacked the file path/icon row above the metadata and action buttons on mobile screens so file paths and `size · lines · Night Owl` no longer squeeze into narrow vertical columns.
- **Mobile File List Spacing (`src/components/RepoFileManager.tsx`):** Compacted mobile row padding and size column width (`w-16`) so filenames have extra horizontal room before truncating.

### Changed
- Updated `package.json`, `/api/endpoints`, and `/api/health` version to `3.3.1`.

---

## [3.3.0] - 2026-12-11

### Added
- **SSE Icons (`sse-mui:`) File & Folder Icons Across GitBox:**
  - Added cached server-side icon proxy (`GET /api/sse-icons/[iconId]`) fetching optimized SVGs from **SSE Icons** (`https://sse-icons.vercel.app`, default pack `sse-mui`) with `inline=1` (preserves download stats), in-memory hit/miss caching, 7-day CDN cache headers, and single-request fallback resolution.
  - Added `src/lib/sse-icon-map.ts` mapping 100+ exact filenames (`package.json`, `next.config.*`, `tsconfig.json`, `vercel.json`, `turbo.json`, `Dockerfile`, `.gitignore`, `.env`, `CHANGELOG.md`, etc.), compound extensions (`.d.ts`, `.test.tsx`, `.stories.tsx`), 80+ file extensions, 60+ named folders (closed & open states), and automatic `-light` theme variants.
  - Added `SseFileIcon` and `SseFolderIcon` (`src/components/SseFileIcons.tsx`) with automatic Lucide icon fallback if offline or unavailable.

### Changed
- **File Manager, Code Viewer & Wizards:** Replaced generic monochrome Lucide icons with crisp `sse-mui:` SVGs across `RepoFileManager` (Directory Tree Sidebar, List View, and Grid View), `CodeViewerPanel` header, `UploadWizard` staged file list, and `DeleteWizard` file picker.
- Updated `package.json`, `/api/endpoints`, `/api/health`, `README.md`, and `.env.example` version to `3.3.0`.

---

## [3.2.0] - 2026-12-10

### Changed
- **Migrated Syntax Highlighting from `highlight.js` to Shiki (`shiki`):**
  - Replaced `highlight.js` with **Shiki** using its zero-WASM JavaScript RegExp engine (`createJavaScriptRegexEngine`) and on-demand language grammar loading in `src/lib/syntax-highlight.ts`.
  - Configured official dual themes: **Night Owl (`night-owl`)** for Dark Mode and **One Light (`one-light`)** for Light Mode, switching instantaneously via Shiki CSS variables in `src/app/globals.css`.
  - Updated `CodeViewerPanel` to render lines immediately while Shiki loads grammars asynchronously, displaying the active theme (`Night Owl` / `One Light`) in the file header.
  - Updated `package.json`, `/api/endpoints`, `/api/health`, and GitHub `User-Agent` version to `3.2.0`.

### Removed
- Removed `highlight.js` dependency and legacy `.hljs-*` CSS rules.

---

## [3.1.0] - 2026-12-10

### Added
- **MongoDB Persistence for GitHub App Installations (`src/lib/mongodb.ts`, `src/lib/github-installation-store.ts`):**
  - Persists each user's AES-256-GCM encrypted GitHub App access/refresh tokens and installation metadata in MongoDB (`github_installations` collection) linked to their SSE Account ID.
  - Added lazy, build-safe MongoDB connection pooling via `@vercel/functions` (`attachDatabasePool`) with automatic fallback to cookie-only mode when `MONGODB_URI` is not set.
  - Added `serverExternalPackages: ["mongodb"]` in `next.config.ts`.

### Changed
- **Automatic GitHub App Re-Hydration (`src/app/api/auth/callback/sse/route.ts`, `src/lib/github-session.ts`):**
  - Signing back in via SSE Accounts or opening SSE GitBox on a new device automatically restores and rotates the saved GitHub App connection from MongoDB so users do not need to reconnect GitHub repeatedly.
  - Synced active installation lists to MongoDB on `/api/auth/github/callback`, `/api/github/installations`, and `/api/github/repos`.
  - Updated `POST /api/auth/logout` so regular **Sign Out** preserves the saved MongoDB GitHub App link for future logins, while **Disconnect GitHub App** removes the stored database record cleanly.
  - Updated `/api/health` to verify MongoDB connectivity (`"db": "connected"` / `"not_configured"`).
  - Updated `package.json`, `/api/endpoints`, `/api/health`, and GitHub `User-Agent` version to `3.1.0`.

---

## [3.0.0] - 2026-12-10

### Added
- **GitHub App Integration (Replaces Access Tokens):**
  - Added `src/lib/github-app.ts` supporting GitHub App User-to-Server OAuth, automatic refresh-token rotation, optional RSA-SHA256 App JWT installation verification, and direct GitHub installation/configuration links.
  - Added `GET /api/github/installations` and updated `GET /api/github/repos` to list installations and only repositories authorized on the GitHub App.
  - Updated `/api/auth/github/callback` to handle both OAuth authorization and GitHub App `setup_action` (`install` / `update`) redirects.
- **Dedicated Obsidian File Manager (`/repo/[owner]/[repo]`):**
  - Moved repository browsing out of `/` into `/repo/[owner]/[repo]` with URL-synced `?branch=` and `?path=` navigation.
  - Redesigned `RepoFileManager` in a clean obsidian-black + royal-blue panel style with a collapsible nested folder tree sidebar (desktop sidebar + mobile drawer), compact `Name / Size / ...` table rows, Grid & List views, portal-rendered three-dot row action menus (`View Code`, `Download File` / `Download Folder ZIP`, `Copy Path`, and logged-in `Delete`), and a floating bottom ZIP selection bar.
  - Added a quick `+ Open Repo` jump modal (`Ctrl+K`) in `TopNav`.
- **Syntax-Highlighted Inline Code Viewer (`CodeViewerPanel` & `src/lib/syntax-highlight.ts`):**
  - Integrated `highlight.js` with a balanced multi-line HTML splitter and custom Obsidian Dark / GitHub Light syntax color palettes so Python docstrings, TypeScript/JS, JSON, YAML, HTML, CSS, Markdown, and Shell files render with vivid line-numbered syntax coloring, word-wrap toggle, 1-click Copy, and native image preview.
- **Automatic Silent SSO Login (`prompt=none`):**
  - Added silent OIDC check (`/api/auth/sse/login?silent=1` + `AuthProvider`) so users already signed into **SSE Accounts** sign in automatically without interrupting anonymous visitors.
- **Step-by-Step Upload & Delete Wizards:**
  - Built `UploadWizard` with a visual progress stepper for **4-Step Clean Replace (`sse-gitbox` branch)** and **2-Step Direct Upload**.
  - Built `DeleteWizard` with a dedicated **3-Step Delete** flow for selected files or folder/branch wipes.
- **Dispatch-Only Auto Release Workflow (`.github/workflows/release.yml`):**
  - Added manual `workflow_dispatch` release automation parsing the latest version and release notes from `CHANGELOG.md` with duplicate tag/release protection.

### Changed
- **Strict Public Download-Only Mode:** Hid all Upload, Delete, and GitHub App management UI from `/repo/[owner]/[repo]` until signed in; guests only see Browse, Colored Code Preview, and Download controls.
- **Refined Home Launcher (`/`):** Fast Quick Open bar, recent repositories list, and logged-in GitHub App installations/repositories dashboard routing into `/repo/[owner]/[repo]`.
- Updated `package.json` and `/api/endpoints` version to `3.0.0`.

### Fixed
- **Branch Dropdown Clipping / Z-Index Overlap:** Rebuilt `BranchDropdown` using React `createPortal(..., document.body)` with dynamic viewport-clamped fixed positioning and auto-flip so it never clips or renders behind sibling cards on mobile or desktop.

### Removed
- Removed Personal Access Token login (`/api/auth/token`, `ConnectGitHubModal`) and manual cookie-based allowlist (`/api/github/access`, `RepoAccessModal`), replacing them with native GitHub App installations.

---

## [2.0.0] - 2026-12-06

### Added
- **SSE Accounts Login Gate:** OAuth 2.1 PKCE sign-in (`/sign-in`, `/api/auth/sse/login`, `/api/auth/callback/sse`) stored in AES-256-GCM encrypted `HttpOnly` cookies.
- **Step-by-Step Safe Clean-Replace (`sse-gitbox` Branch):** Added `/api/github/branch`, `/api/github/wipe`, `/api/github/commit`, and `/api/github/merge`.
- **Direct Upload Mode** and **Selective Logout**.

### Changed
- Expanded Auto Route Finder and updated Git SHA validation to accept both SHA-1 and SHA-256 hashes.

### Fixed
- Removed unused `@ts-expect-error` directive and non-standard `directory=""` attribute in `FolderUploader.tsx`.

---

## [1.0.0] - 2026-12-06

### Added
- Selective GitHub File & Folder ZIP Downloader (`jszip`), Folder & `.ZIP` Uploader, Auto Route Finder (`/api/endpoints`), Dark/Light theme, and Vercel GitHub Actions deployment workflow.
