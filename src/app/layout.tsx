import type { Metadata } from "next";
import "./globals.css";
import { ThemeProvider } from "@/components/ThemeProvider";

export const metadata: Metadata = {
  title: "SSE GitBox — Selective GitHub ZIP Downloader & Safe Folder Uploader",
  description:
    "Download specific files or folders from public GitHub repos as ZIP without login, or sign in to allow orgs/repos and safely replace or upload folders via sse-gitbox.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className="min-h-screen antialiased">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
