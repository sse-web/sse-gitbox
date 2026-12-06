# Changelog

All notable changes to **SSE GitBox** (`sse-gitbox-web`) are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [2.0.0] - 2026-12-06

### Added
- **SSE Accounts Login Gate:** Added OAuth 2.1 PKCE sign-in (`/sign-in`, `/api/auth/sse/login`, `/api/auth/callback/sse`) stored in AES-256-GCM encrypted `HttpOnly` cookies. Public visitors can still browse and download ZIPs without logging in, while uploads, deletions, branch actions, and access settings require authentication (`401 LOGIN_REQUIRED`).
- **Vercel-Style Organisation & Repository Access Control:** Added `RepoAccessModal` and `/api/github/access` (`GET`, `POST`) supporting three write-permission modes: **Selected Orgs & Repos**, **All Writable Repos**, and **Read-Only (Locked)**. Write access starts locked by default and is enforced server-side via `requireWriteGuard` (`403 REPO_NOT_ALLOWED`), with 1-tap **Allow Repo** and **Allow All in Org** actions inside the upload view.
- **Step-by-Step Safe Clean-Replace (`sse-gitbox` Branch):**
  - **Step 1 (`POST /api/github/branch`):** Create or reset working branch `sse-gitbox` from the active branch without touching `main`.
    - **Step 2 (`POST /api/github/wipe`):** Delete all existing files (or a scoped subfolder, with an optional toggle to preserve `.github/` workflows) in a dedicated delete commit.
      - **Step 3 (`POST /api/github/blob` + `POST /api/github/commit`):** Upload a local folder, extracted `.zip`, or selected files in one atomic commit while automatically removing the temporary `.gitbox-clean` marker.
        - **Step 4 (`POST /api/github/merge`):** Open a GitHub Pull Request (`sse-gitbox` → default branch) or merge directly with optional deletion of the `sse-gitbox` branch.
          - Added a **Run Steps 1 → 2 → 3 Automatically** action alongside manual step-by-step controls.
          - **Direct Upload Mode:** Kept a dedicated **Direct Upload** tab to push folders, `.zip` archives, or multiple files directly to any existing or new branch in one atomic commit without clearing untouched files.
          - **Selective Logout:** Updated `POST /api/auth/logout` to support disconnecting only GitHub or signing out completely.

          ### Changed
          - **Expanded Auto Route Finder:** Auto-discovers 19 endpoints across 17 route files via `scripts/scan-api-routes.mjs` and `GET /api/endpoints`.
          - **SHA-1 & SHA-256 Validation:** Updated Git SHA validation (`isValidGitSha`) to accept both 40-character SHA-1 and 64-character SHA-256 hashes.
          - **Delete Safety:** Selective file deletion in `RepoExplorer` now appears only when the repository is explicitly allowed in the user's access policy (`writeAllowed`).

          ### Fixed
          - **React 19 / TypeScript 5.8 Build Fix:** Removed the unused `@ts-expect-error` directive and non-standard `directory=""` attribute on the folder `<input webkitdirectory="">` in `src/components/FolderUploader.tsx`.

          ---

          ## [1.0.0] - 2026-12-06

          ### Added
          - **Selective GitHub File & Folder ZIP Downloader (`RepoExplorer`):**
            - Open any public or private repository via full GitHub URL (`/tree/branch/folder`, `/blob/...`) or `owner/repo` shorthand.
              - Tri-state recursive checkboxes for folders and files, full-repo filename search, branch switcher, code preview modal, and single-file download.
                - Parallel client-side ZIP packing (`jszip`) with live progress bar and optional parent-folder trimming.
                - **Folder & `.ZIP` Uploader (`FolderUploader`):**
                  - Supports local folder selection (`webkitdirectory`), client-side `.zip` extraction (mobile-friendly for Android), and multi-file uploads.
                    - Automatically skips `.git`, `node_modules`, `.next`, `__pycache__`, `.DS_Store`, and `Thumbs.db`.
                      - Batched blob uploads (`POST /api/github/blob`) and single atomic commits (`POST /api/github/commit`) with empty-repo initialization, new-branch creation, and optional folder replacement.
                      - **Zero-Database Encrypted GitHub Auth:** Connect via GitHub Personal Access Token (`POST /api/auth/token`) or GitHub OAuth (`/api/auth/github/login`, `/api/auth/github/callback`) with AES-256-GCM encrypted `HttpOnly` cookies, plus personal & organisation repository listing (`GET /api/github/repos`).
                      - **SSE Ecosystem Integration & CI/CD:**
                        - Auto Route Finder (`scripts/scan-api-routes.mjs`, `GET /api/endpoints`) and health check (`GET /api/health`).
                          - Dark/Light theme toggle and `.github/workflows/vercel-deploy.yml` for `main`/Release production deploys and PR preview deployments.
                          