import { Skeleton } from "@/components/ui/card";

export default function Loading() {
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 p-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-1/2" />
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
