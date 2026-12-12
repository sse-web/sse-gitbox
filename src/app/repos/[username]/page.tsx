import type { Metadata } from "next";
import { OwnerReposClient } from "@/components/OwnerReposClient";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  const clean = decodeURIComponent(username || "").trim();
  return {
    title: `@${clean} Repositories — SSE GitBox`,
    description: `Browse, inspect, and download repositories for @${clean} in SSE GitBox.`,
  };
}

export default async function OwnerReposPage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  const clean = decodeURIComponent(username || "")
    .trim()
    .replace(/^@+/, "");
  return <OwnerReposClient username={clean} />;
}
