import type { Metadata } from "next";
import "./globals.css";
import { AuthProvider } from "@/components/AuthProvider";
import { ThemeProvider } from "@/components/ThemeProvider";
import { TopNav } from "@/components/TopNav";

export const metadata: Metadata = {
  title: "SSE GitBox — GitHub File Manager, ZIP Downloader & App Uploader",
  description:
    "Browse any GitHub repository in a clean file manager, download specific files or folders as ZIP, and sign in with SSE Accounts + GitHub App for guided step-by-step uploads and deletions.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className="min-h-screen antialiased">
        <ThemeProvider>
          <AuthProvider>
            <TopNav />
            {children}
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
