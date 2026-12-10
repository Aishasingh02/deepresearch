"use client";

import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import * as React from "react";
import { toast } from "sonner";
import { api, errorText } from "@/lib/client/api";
import { MODE_LABELS } from "@/lib/client/format";
import type { ResearchMode } from "@/types/research";
import { Button } from "./ui/button";
import { Card, CardTitle } from "./ui/card";
import { Input, Label, Select, Textarea } from "./ui/form";

export function PreferencesForm(initial: { name: string; defaultMode: ResearchMode; defaultInstructions: string }) {
  const router = useRouter();
  const [values, setValues] = React.useState(initial);
  const [busy, setBusy] = React.useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api("/api/settings", { method: "PATCH", body: values });
      toast.success("Preferences saved");
      router.refresh();
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardTitle>Preferences</CardTitle>
      <form onSubmit={save} className="mt-3 flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="name">Display name</Label>
          <Input id="name" value={values.name} maxLength={80} onChange={(e) => setValues({ ...values, name: e.target.value })} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="mode">Default research mode</Label>
          <Select
            id="mode"
            value={values.defaultMode}
            onChange={(e) => setValues({ ...values, defaultMode: e.target.value as ResearchMode })}
          >
            {Object.entries(MODE_LABELS).map(([id, { name, hint }]) => (
              <option key={id} value={id}>
                {name}: {hint.toLowerCase()}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="default-instructions">Default instructions</Label>
          <Textarea
            id="default-instructions"
            value={values.defaultInstructions}
            maxLength={2000}
            placeholder="Added to every new research request."
            onChange={(e) => setValues({ ...values, defaultInstructions: e.target.value })}
          />
        </div>
        <Button type="submit" disabled={busy} className="self-start">
          Save preferences
        </Button>
      </form>
    </Card>
  );
}

export function PasswordForm() {
  const [currentPassword, setCurrent] = React.useState("");
  const [newPassword, setNew] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api("/api/settings/password", { method: "POST", body: { currentPassword, newPassword } });
      toast.success("Password changed. Please sign in again.");
      await signOut({ redirectTo: "/login" });
    } catch (error) {
      toast.error(errorText(error));
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardTitle>Password</CardTitle>
      <p className="mt-1 text-xs text-muted-foreground">Changing it signs you out everywhere.</p>
      <form onSubmit={save} className="mt-3 flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="current">Current password</Label>
          <Input id="current" type="password" autoComplete="current-password" required value={currentPassword} onChange={(e) => setCurrent(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="new">New password</Label>
          <Input id="new" type="password" autoComplete="new-password" required minLength={10} value={newPassword} onChange={(e) => setNew(e.target.value)} />
        </div>
        <Button type="submit" variant="outline" disabled={busy} className="self-start">
          Change password
        </Button>
      </form>
    </Card>
  );
}
