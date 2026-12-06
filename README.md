# SSE GitBox v2.0 (`sse-gitbox-web`)

- **Public Download Without Login:** Anyone can open public GitHub repositories, preview files, tick specific files or whole folders, and download a `.zip` archive immediately.
- **SSE Accounts Login Gate:** Upload, Delete, Branch Creation, and Repo Access settings require signing in with **SSE Accounts** (`https://sse-account.vercel.app`).
- **Vercel-Style Allowed Orgs & Repos Control:** After signing in and connecting GitHub, users explicitly choose which GitHub **Organisations** (`sse-web`, `sse-bots`, etc.) or **Specific Repositories** are allowed for write/delete operations. Every write API enforces this allowlist server-side.
- **Step-by-Step Safe Clean-Replace (`sse-gitbox` Branch):**
  1. Create (or reset) branch `sse-gitbox` from your base branch (`main`).
  2. Delete all existing files on `sse-gitbox` and push a dedicated delete commit.
  3. Upload your new local folder or extracted `.zip` archive and push a clean atomic upload commit.
  4. Open a Pull Request (`sse-gitbox` → `main`) or merge directly from SSE GitBox.
- **Direct Upload Mode:** Users can also upload folders, `.zip` archives, or multiple files directly to any allowed branch in a single atomic commit.
