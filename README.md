# SSE GitBox (`sse-gitbox-web`)

Mobile-friendly GitHub utility for the **SSE Ecosystem**:
1. **Selective File & Folder ZIP Downloader:** Open any public or private GitHub repository (or browse your own repos & orgs like `sse-web` and `sse-bots`), check specific files or whole folders, preview code, and download a single `.zip` archive preserving folder structure.
2. **Folder & ZIP Uploader (Atomic Single Commit):** Upload an entire local folder, multiple files, or a `.zip` archive (auto-extracted in your browser — ideal for Android mobile!) directly into any GitHub repository branch or a brand-new branch in **one single clean Git commit** via the GitHub Git Data API.
3. **Zero Database Required:** GitHub OAuth tokens or Personal Access Tokens are stored strictly inside AES-256-GCM encrypted `HttpOnly` cookies.
4. **Auto Route Finder (`/api/endpoints`):** Automatically discovers all Next.js API routes at build time and runtime for SSE Accounts.
