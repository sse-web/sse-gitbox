import { Suspense } from "react";
import { ActionEditorForm } from "@/components/ActionEditorForm";

export default async function EditActionPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return (
    <main className="mx-auto w-full max-w-7xl px-4 pb-16 pt-6 sm:px-6 lg:px-8">
      <Suspense
        fallback={<div className="gb-card mx-auto h-96 max-w-5xl animate-pulse rounded-3xl" />}
      >
        <ActionEditorForm mode="edit" editSlug={decodeURIComponent(slug)} />
      </Suspense>
    </main>
  );
}
