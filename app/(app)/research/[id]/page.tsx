import type { Metadata } from "next";
import { ResearchDashboard } from "@/components/research/dashboard";
import { loadSessionPage } from "@/lib/research/page-data";

export const metadata: Metadata = { title: "Research" };

export default async function ResearchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await loadSessionPage(id, `/research/${id}`);
  return <ResearchDashboard key={session.id} initial={session} />;
}
