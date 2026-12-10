import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ReportView } from "@/components/research/report-view";
import { loadSessionPage } from "@/lib/research/page-data";

export const metadata: Metadata = { title: "Report" };

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await loadSessionPage(id, `/research/${id}/report`);
  if (!session.report || session.status !== "COMPLETED") redirect(`/research/${id}`);
  return <ReportView key={session.id} session={session} />;
}
