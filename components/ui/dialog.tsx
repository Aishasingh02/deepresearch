"use client";

import { X } from "lucide-react";
import { Dialog as Primitive } from "radix-ui";
import * as React from "react";
import { cn } from "@/lib/utils";

export const Dialog = Primitive.Root;
export const DialogTrigger = Primitive.Trigger;
export const DialogClose = Primitive.Close;

export function DialogContent({
  title,
  description,
  className,
  children,
  side,
}: {
  title: string;
  description?: string;
  className?: string;
  children: React.ReactNode;
  side?: "left";
}) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay className="fixed inset-0 z-40 bg-black/40 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
      <Primitive.Content
        {...(description ? {} : { "aria-describedby": undefined })}
        className={cn(
          "fixed z-50 flex flex-col gap-4 border bg-card p-5 shadow-xl",
          side === "left"
            ? "inset-y-0 left-0 w-72 max-w-[85vw] overflow-y-auto data-[state=open]:animate-in data-[state=open]:slide-in-from-left"
            : "left-1/2 top-1/2 max-h-[85vh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-xl data-[state=open]:animate-in data-[state=open]:fade-in-0",
          className,
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Primitive.Title className="text-base font-semibold">{title}</Primitive.Title>
            {description && (
              <Primitive.Description className="mt-1 text-sm text-muted-foreground">{description}</Primitive.Description>
            )}
          </div>
          <Primitive.Close className="rounded-md p-1 hover:bg-muted" aria-label="Close">
            <X className="size-4" />
          </Primitive.Close>
        </div>
        {children}
      </Primitive.Content>
    </Primitive.Portal>
  );
}
