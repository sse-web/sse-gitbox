import type { Metadata } from "next";
import "./globals.css";
import { ThemeProvider } from "@/components/ThemeProvider";

export const metadata: Metadata = {
  title: "SSE GitBox — Selective GitHub ZIP Downloader & Folder Uploader",
  description:
    "Pick specific files or folders from any public or private GitHub repository and download them as a ZIP, or upload folders and ZIP archives in a single atomic commit.",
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
