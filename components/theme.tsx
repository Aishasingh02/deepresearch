"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { ThemeProvider as NextThemes, useTheme } from "next-themes";
import * as React from "react";
import { Toaster } from "sonner";
import { cn } from "@/lib/utils";

function ThemedToaster() {
  const { resolvedTheme } = useTheme();
  return <Toaster theme={resolvedTheme === "dark" ? "dark" : "light"} position="bottom-right" richColors closeButton />;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemes attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      {children}
      <ThemedToaster />
    </NextThemes>
  );
}

const subscribe = () => () => {};

export function ThemeSwitch() {
  const { theme, setTheme } = useTheme();
  // The stored theme is unknown during server rendering.
  const mounted = React.useSyncExternalStore(subscribe, () => true, () => false);
  const options = [
    { id: "light", label: "Light theme", icon: Sun },
    { id: "dark", label: "Dark theme", icon: Moon },
    { id: "system", label: "System theme", icon: Monitor },
  ];
  return (
    <div className="flex w-fit gap-0.5 rounded-lg bg-muted p-0.5" role="group" aria-label="Theme">
      {options.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          aria-label={label}
          aria-pressed={mounted && theme === id}
          onClick={() => setTheme(id)}
          className={cn("rounded-md p-1.5 text-muted-foreground", mounted && theme === id && "bg-card text-foreground shadow-sm")}
        >
          <Icon className="size-3.5" />
        </button>
      ))}
    </div>
  );
}
