"use client";

import { Loader2, Telescope } from "lucide-react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import * as React from "react";
import { api, errorText } from "@/lib/client/api";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Input, Label } from "./ui/form";

export function AuthForm({ mode, callbackUrl }: { mode: "login" | "register"; callbackUrl: string }) {
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const register = mode === "register";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (register) await api("/api/register", { method: "POST", body: { name, email, password } });
      const result = await signIn("credentials", { email, password, redirect: false });
      if (result?.error) throw new Error("Incorrect email or password, or too many attempts.");
      // A full load so server components see the new session.
      window.location.assign(callbackUrl);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  const other = register ? "/login" : "/register";

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 p-4">
      <Link href="/" className="flex items-center gap-2 font-serif text-lg font-semibold">
        <Telescope className="size-6 text-primary" />
        Deep Research
      </Link>
      <Card className="w-full max-w-sm p-6">
        <h1 className="text-lg font-semibold">{register ? "Create your account" : "Sign in"}</h1>
        <form onSubmit={submit} className="mt-4 flex flex-col gap-3">
          {register && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="name">Name (optional)</Label>
              <Input id="name" autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              type="password"
              required
              minLength={register ? 10 : 1}
              autoComplete={register ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {register && <p className="text-xs text-muted-foreground">At least 10 characters.</p>}
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />}
            {register ? "Create account" : "Sign in"}
          </Button>
        </form>
        <p className="mt-4 text-center text-sm text-muted-foreground">
          {register ? "Already have an account?" : "New here?"}{" "}
          <Link href={`${other}?callbackUrl=${encodeURIComponent(callbackUrl)}`} className="text-primary hover:underline">
            {register ? "Sign in" : "Create an account"}
          </Link>
        </p>
      </Card>
    </div>
  );
}
