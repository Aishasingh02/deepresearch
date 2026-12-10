import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="font-serif text-2xl font-semibold">Not found</h1>
      <p className="text-sm text-muted-foreground">This page or research session does not exist.</p>
      <Button asChild variant="outline">
        <Link href="/">Back to research</Link>
      </Button>
    </div>
  );
}
