"use client";

import { useEffect, useId, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ThemeToggleButton } from "@/components/ThemeToggleButton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  SCHOOL_LOCATION,
  SCHOOL_NAME,
  SCHOOL_SHORT_NAME,
} from "@/constants/main/school";
import { useAuth } from "@/providers/AuthProvider";

export default function HubLoginPage() {
  const { login, user, loading } = useAuth();
  const router = useRouter();
  const errorId = useId();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && user) {
      router.replace("/hub");
    }
  }, [user, loading, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoginError(null);
    setSubmitting(true);

    const { error } = await login(email.trim(), password);
    if (error) {
      setLoginError(error);
      setSubmitting(false);
      return;
    }

    toast.success("Bem-vindo!");
    router.push("/hub");
  }

  if (loading || user) {
    return (
      <div className="hub-app-background grid min-h-screen place-items-center px-4">
        <div className="flex flex-col items-center gap-3">
          <div className="size-9 animate-spin rounded-full border-[3px] border-sky-200 border-t-sky-600 dark:border-sky-950 dark:border-t-sky-400" />
          <p className="text-sm font-medium text-muted-foreground">
            Verificando sessão...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="hub-app-background flex min-h-screen flex-col font-sans selection:bg-sky-600 selection:text-white dark:selection:bg-sky-400 dark:selection:text-sky-950">
      <header className="w-full shrink-0">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link
            href="/main"
            className="inline-flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-200/60 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Site da escola</span>
          </Link>

          <ThemeToggleButton className="rounded-xl text-slate-600 hover:bg-slate-200/60 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white" />
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-8 sm:px-6 sm:py-12">
        <div className="w-full max-w-[420px]">
          <div className="mb-6 flex items-center gap-3.5 px-1">
            <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-sky-200/80 bg-sky-50 shadow-[0_8px_24px_-12px_rgba(2,132,199,0.55)] dark:border-sky-800/80 dark:bg-sky-950/55">
              <Image
                src="/logo_escola.png"
                alt={`Brasão da ${SCHOOL_NAME}`}
                width={48}
                height={48}
                className="size-full object-cover"
                priority
              />
            </span>

            <div className="min-w-0">
              <p className="truncate text-lg font-extrabold leading-tight tracking-tight text-slate-950 dark:text-white">
                FélixHub
              </p>
              <p className="mt-0.5 truncate text-sm text-slate-500 dark:text-slate-400">
                {SCHOOL_SHORT_NAME} · {SCHOOL_LOCATION}
              </p>
            </div>
          </div>

          <section
            aria-labelledby="login-heading"
            className="rounded-3xl border border-slate-200/85 bg-white p-6 shadow-[0_24px_70px_-44px_rgba(15,23,42,0.42)] sm:p-8 dark:border-white/10 dark:bg-slate-900/90 dark:shadow-[0_24px_70px_-38px_rgba(0,0,0,0.75)]"
          >
            <div className="mb-6">
              <h1
                id="login-heading"
                className="text-2xl font-extrabold tracking-tight text-slate-950 dark:text-white"
              >
                Entrar
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                Acesse com seu e-mail e senha.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {loginError && (
                <Alert
                  id={errorId}
                  variant="destructive"
                  className="rounded-xl border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/70 dark:bg-rose-950/45 dark:text-rose-200"
                >
                  <AlertCircle className="size-4" aria-hidden="true" />
                  <AlertDescription className="text-rose-800 dark:text-rose-200">
                    {loginError}
                  </AlertDescription>
                </Alert>
              )}

              <div className="space-y-1.5">
                <Label
                  htmlFor="email"
                  className="text-sm font-semibold text-slate-700 dark:text-slate-200"
                >
                  E-mail
                </Label>
                <Input
                  id="email"
                  type="email"
                  inputMode="email"
                  placeholder="seu@email.com"
                  autoComplete="email"
                  spellCheck={false}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (loginError) setLoginError(null);
                  }}
                  aria-invalid={Boolean(loginError)}
                  aria-describedby={loginError ? errorId : undefined}
                  className="h-11 rounded-xl border-slate-200 bg-slate-50/70 px-3.5 text-slate-950 caret-sky-600 placeholder:text-slate-400 focus-visible:border-sky-500 focus-visible:bg-white focus-visible:ring-sky-500/20 dark:border-slate-800 dark:bg-slate-950/70 dark:text-white dark:caret-sky-400 dark:placeholder:text-slate-500 dark:focus-visible:border-sky-400 dark:focus-visible:bg-slate-950 dark:focus-visible:ring-sky-400/20"
                  autoFocus
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="password"
                  className="text-sm font-semibold text-slate-700 dark:text-slate-200"
                >
                  Senha
                </Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    placeholder="Digite sua senha"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (loginError) setLoginError(null);
                    }}
                    aria-invalid={Boolean(loginError)}
                    aria-describedby={loginError ? errorId : undefined}
                    className="h-11 rounded-xl border-slate-200 bg-slate-50/70 px-3.5 pr-11 text-slate-950 caret-sky-600 placeholder:text-slate-400 focus-visible:border-sky-500 focus-visible:bg-white focus-visible:ring-sky-500/20 dark:border-slate-800 dark:bg-slate-950/70 dark:text-white dark:caret-sky-400 dark:placeholder:text-slate-500 dark:focus-visible:border-sky-400 dark:focus-visible:bg-slate-950 dark:focus-visible:ring-sky-400/20"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={
                      showPassword ? "Ocultar senha" : "Mostrar senha"
                    }
                    aria-pressed={showPassword}
                    className="absolute right-1.5 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/50 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
                  >
                    {showPassword ? (
                      <EyeOff className="size-4" aria-hidden="true" />
                    ) : (
                      <Eye className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <Button
                type="submit"
                className="mt-2 h-11 w-full rounded-xl bg-slate-950 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-slate-800 active:scale-[0.99] focus-visible:ring-sky-500/40 disabled:opacity-50 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200 dark:focus-visible:ring-sky-400/40"
                disabled={submitting || !email.trim() || !password}
              >
                {submitting ? (
                  <span className="flex items-center gap-2">
                    <Loader2
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                    Entrando...
                  </span>
                ) : (
                  "Entrar"
                )}
              </Button>
            </form>

            <p className="mt-6 border-t border-slate-100 pt-4 text-xs leading-relaxed text-slate-500 dark:border-white/10 dark:text-slate-400">
              Acesso exclusivo da gestão, coordenação e equipe docente. Se
              precisar de ajuda, procure a coordenação escolar.
            </p>
          </section>
        </div>
      </main>

      <footer className="border-t border-slate-200/70 bg-white/55 px-4 py-5 text-center text-sm leading-relaxed text-muted-foreground dark:border-white/10 dark:bg-slate-950/45">
        <strong className="font-semibold text-slate-600 dark:text-slate-300">
          FélixHub
        </strong>{" "}
        · Plataforma de gestão escolar
        <span className="mx-2 text-slate-300 dark:text-slate-700">•</span>©{" "}
        {new Date().getFullYear()} Misael Lima
      </footer>
    </div>
  );
}
