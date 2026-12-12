# SSE GitBox v3.10 (`sse-gitbox-web`)

Modern GitHub File Manager, Selective ZIP Downloader, and GitHub App Stepwise Uploader/Deleter for the **SSE Ecosystem**:

- **GitHub App Integration (No PATs):** Replaces manual Personal Access Tokens with a full **GitHub App** (User-to-Server OAuth with automatic token refresh + Installation repository scoping managed directly on GitHub, just like Vercel).
- **Dedicated File Manager (`/repo/[owner]/[repo]`):** Fast home launcher routes directly into a rich file manager with a collapsible folder tree sidebar, List & Grid views, syntax-clean code preview, full-repo search, branch switcher, and selective multi-file/folder ZIP downloads.
- **Public Download Only + Automatic Login:** Anonymous visitors only see file browsing, preview, and ZIP downloads (zero upload or delete controls). Users already signed into **SSE Accounts** are automatically signed in via silent OIDC (`prompt=none`) on arrival.
- **Guided Step-by-Step Upload & Delete Wizards:**
  - **4-Step Clean Replace (`sse-gitbox` branch):** Step 1 Create Branch → Step 2 Delete Old Files & Commit → Step 3 Upload Folder / `.ZIP` & Commit → Step 4 Open PR or Merge.
  - **2-Step Direct Upload:** Step 1 Pick Folder / `.ZIP` / Files → Step 2 Target Branch & Atomic Commit.
  - **3-Step Delete Wizard:** Step 1 Pick Files/Folder/Repo Wipe → Step 2 Choose Branch (`sse-gitbox` or current) → Step 3 Confirm & Push Delete Commit.
