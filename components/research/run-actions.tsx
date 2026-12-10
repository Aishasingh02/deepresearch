"use client";

import { Play, RotateCcw, Square } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { api, errorText } from "@/lib/client/api";
import { RESUMABLE_STATUSES, type SessionStatus } from "@/types/research";
import { Button } from "../ui/button";

export function RunActions({
  id,
  status,
  onChange,
}: {
  id: string;
  status: SessionStatus;
  onChange: () => Promise<void> | void;
}) {
  const [busy, setBusy] = React.useState(false);

  async function act(action: "start" | "resume" | "cancel", success: string) {
    setBusy(true);
    try {
      await api(`/api/research/${id}/${action}`, { method: "POST" });
      toast.success(success);
      await onChange();
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  if (status === "QUEUED" || status === "RUNNING") {
    return (
      <Button variant="outline" size="sm" disabled={busy} onClick={() => act("cancel", "Cancelling research")}>
        <Square />
        Cancel
      </Button>
    );
  }
  if (status === "DRAFT") {
    return (
      <Button size="sm" disabled={busy} onClick={() => act("start", "Research started")}>
        <Play />
        Start
      </Button>
    );
  }
  if (RESUMABLE_STATUSES.includes(status)) {
    return (
      <Button size="sm" disabled={busy} onClick={() => act("resume", "Resuming research")}>
        <RotateCcw />
        Resume
      </Button>
    );
  }
  return null;
}
