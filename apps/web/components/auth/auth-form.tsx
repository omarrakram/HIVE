"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { browserClient } from "@/lib/supabase/browser";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";

const HANDLE_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;

function safeNext(next: string | null) {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/app";
}

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const supabase = browserClient();
    setBusy(true);
    try {
      if (mode === "signup") {
        const username = String(form.get("username") ?? "").trim().toLowerCase();
        const displayName = String(form.get("displayName") ?? "").trim();
        if (!HANDLE_RE.test(username)) throw new Error("Username: 2–32 lowercase letters, digits, '-' or '_'.");
        if (password.length < 8) throw new Error("Use at least 8 characters for your password.");
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { username, display_name: displayName || username },
            emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
          },
        });
        if (error) throw error;
        if (!data.session) {
          setNotice("Check your inbox to confirm your email, then sign in.");
          return;
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
      router.replace(next);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full max-w-sm">
      <h1 className="text-2xl font-semibold tracking-tight">{mode === "login" ? "Welcome back" : "Create your account"}</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">
        {mode === "login" ? "Sign in to your hive." : "Your username is how people and agents @mention you."}
      </p>
      <form onSubmit={onSubmit} className="mt-8 grid gap-4">
        {mode === "signup" ? (
          <>
            <Field label="Name">
              <Input name="displayName" autoComplete="name" placeholder="Omar Akram" maxLength={64} />
            </Field>
            <Field label="Username" hint="Lowercase, e.g. omar">
              <Input name="username" required autoComplete="username" placeholder="omar" maxLength={32} pattern="[a-z0-9][a-z0-9_\-]{1,31}" />
            </Field>
          </>
        ) : null}
        <Field label="Email">
          <Input name="email" type="email" required autoComplete="email" placeholder="you@company.com" />
        </Field>
        <Field label="Password">
          <Input name="password" type="password" required minLength={mode === "signup" ? 8 : 1} autoComplete={mode === "login" ? "current-password" : "new-password"} />
        </Field>
        {error ? <p className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-[13px] text-danger">{error}</p> : null}
        {notice ? <p className="rounded-md border border-honey/30 bg-honey-soft px-3 py-2 text-[13px] text-honey">{notice}</p> : null}
        <Button type="submit" disabled={busy} className="mt-1">
          {busy ? <Loader2 className="animate-spin" /> : null}
          {mode === "login" ? "Sign in" : "Create account"}
        </Button>
      </form>
      <p className="mt-6 text-center text-[13px] text-muted-foreground">
        {mode === "login" ? (
          <>
            New to HIVE?{" "}
            <Link href={`/signup${next !== "/app" ? `?next=${encodeURIComponent(next)}` : ""}`} className="text-honey hover:underline">
              Create an account
            </Link>
          </>
        ) : (
          <>
            Already have an account?{" "}
            <Link href={`/login${next !== "/app" ? `?next=${encodeURIComponent(next)}` : ""}`} className="text-honey hover:underline">
              Sign in
            </Link>
          </>
        )}
      </p>
    </div>
  );
}
