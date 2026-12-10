import type { Metadata } from "next";
import { HistoryList } from "@/components/history-list";
import { requireUser } from "@/lib/auth/session";
import { listSessions } from "@/lib/research/service";

export const metadata: Metadata = { title: "History" };

export default async function HistoryPage() {
  const user = await requireUser("/history");
  const sessions = await listSessions(user.id, { take: 200 });
  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="mb-4 font-serif text-2xl font-semibold">Research history</h1>
      <HistoryList sessions={sessions} />
    </div>
  );
}
