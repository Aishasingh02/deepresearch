import { Loader2 } from "lucide-react";
import { STATUS_LABELS } from "@/lib/client/format";
import { cn } from "@/lib/utils";
import type { SessionStatus } from "@/types/research";
import { Badge } from "./ui/card";

export function StatusBadge({ status }: { status: SessionStatus }) {
  const { label, className } = STATUS_LABELS[status];
  return (
    <Badge className={cn(className)}>
      {status === "RUNNING" && <Loader2 className="size-3 animate-spin" />}
      {label}
    </Badge>
  );
}
