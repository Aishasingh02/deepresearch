import type { Metadata } from "next";
import { PasswordForm, PreferencesForm } from "@/components/settings-forms";
import { ThemeSwitch } from "@/components/theme";
import { Card, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/session";
import { formatCount } from "@/lib/client/format";
import { getDb } from "@/lib/db/client";
import { getEnv, missingProviderKeys } from "@/lib/env";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser("/settings");
  const usage = await getDb().researchSession.aggregate({
    where: { userId: user.id },
    _count: true,
    _sum: { inputTokens: true, outputTokens: true, searchCalls: true, extractCalls: true },
  });
  const env = getEnv();
  const missing = missingProviderKeys();
  const rows: [string, string][] = [
    ["Research sessions", String(usage._count)],
    ["Model tokens used", formatCount((usage._sum.inputTokens ?? 0) + (usage._sum.outputTokens ?? 0))],
    ["Search and extract calls", String((usage._sum.searchCalls ?? 0) + (usage._sum.extractCalls ?? 0))],
    ["Language model", env.GEMINI_API_KEY ? env.GEMINI_MODEL : "Not configured"],
    ["Web search", env.TAVILY_API_KEY ? "Tavily" : "Not configured"],
  ];

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-8">
      <h1 className="font-serif text-2xl font-semibold">Settings</h1>
      <PreferencesForm name={user.name ?? ""} defaultMode={user.defaultMode} defaultInstructions={user.defaultInstructions} />
      <Card>
        <CardTitle className="mb-3">Appearance</CardTitle>
        <ThemeSwitch />
      </Card>
      <Card>
        <CardTitle>Usage and providers</CardTitle>
        <dl className="mt-3 divide-y text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 py-2">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        {missing.length > 0 && (
          <p className="mt-2 text-xs text-warning">Set {missing.join(" and ")} in the server environment to run research.</p>
        )}
      </Card>
      <PasswordForm />
    </div>
  );
}
