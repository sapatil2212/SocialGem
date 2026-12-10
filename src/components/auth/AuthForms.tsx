"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { motion } from "motion/react";
import { ArrowRight, CircleCheck, LoaderCircle } from "lucide-react";
import { FcGoogle } from "react-icons/fc";
import { Button } from "@/components/ui/button";
import { Field, FormAlert, Input } from "@/components/ui/field";
import { signInSchema, signUpSchema, type SignIn, type SignUp } from "@/lib/auth-schemas";
import { PLANS, TRIAL_DAYS, priceParts, type PlanKey } from "@/lib/plans";
import { cn } from "@/lib/utils";
import { postAccount } from "./api";
import CodeStep from "./CodeStep";
import { PasswordChecklist, PasswordInput } from "./PasswordField";

const LOGIN_ERRORS: Record<string, string> = {
  InvalidLogin: "That email and password do not match.",
  TooManyAttempts: "Too many attempts. Please wait 15 minutes.",
  EmailNotVerified: "Confirm your email first. We sent you a link when you signed up.",
};
const OFFLINE = "We could not reach the server. Please try again.";

// Sign-up and reset finish on the log in page. The email travels in this tab only, never in the address.
const DONE = { verified: "Email confirmed. Log in to open your dashboard.", reset: "Password changed. Log in with the new one.", deleted: "Your account and everything in it was deleted." };
const KEY = "sg-login-email";

export function leaveForLogin(reason: keyof typeof DONE, email: string, next?: string) {
  try {
    sessionStorage.setItem(KEY, email);
  } catch {}
  const query = new URLSearchParams({ done: reason });
  if (next && next !== "/overview") query.set("next", next);
  window.location.assign(`/login?${query}`);
}

const never = () => () => {};
function rememberedEmail() {
  try {
    return sessionStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

type Props = { next: string; error: string; google: boolean; done?: string };

export function Spinner() {
  return <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />;
}

function Google({ next, enabled, label, onError }: { next: string; enabled: boolean; label: string; onError: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="w-full"
        disabled={busy || !enabled}
        aria-busy={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await signIn("google", { callbackUrl: next });
          } catch {
            onError(OFFLINE);
            setBusy(false);
          }
        }}
      >
        {busy ? <Spinner /> : <FcGoogle />} {busy ? "Opening Google" : label}
      </Button>
      {!enabled && <p className="-mt-2 text-sm text-muted-ink">Google sign-in is not set up on this server yet.</p>}
      <p className="flex items-center gap-4 text-sm text-muted-ink before:h-px before:flex-1 before:bg-hairline after:h-px after:flex-1 after:bg-hairline">or use email</p>
    </>
  );
}

function Switch({ mode, next }: { mode: "login" | "signup"; next: string }) {
  const query = next === "/overview" ? "" : `?next=${encodeURIComponent(next)}`;
  return (
    <nav aria-label="Account" className="mb-6 flex gap-1 rounded-xl border border-hairline bg-card p-1 text-sm">
      {([["login", "Log in"], ["signup", "Sign up"]] as const).map(([key, label]) => (
        <Link key={key} href={`/${key}${query}`} aria-current={mode === key ? "page" : undefined} className="relative grid min-h-9 flex-1 place-items-center rounded-lg font-semibold">
          {mode === key && <motion.span layoutId="auth-tab" className="absolute inset-0 rounded-lg bg-navy" transition={{ type: "spring", stiffness: 380, damping: 32 }} />}
          <span className={mode === key ? "relative text-white" : "relative"}>{label}</span>
        </Link>
      ))}
    </nav>
  );
}

function Head({ title, text }: { title: string; text: ReactNode }) {
  return (
    <>
      <h1 className="!text-2xl !leading-tight">{title}</h1>
      <p className="mt-1.5 mb-5 text-sm text-muted-ink">{text}</p>
    </>
  );
}

export function LoginForm(props: Props) {
  // Waits for the browser, so the remembered email can be filled in without a mismatch.
  const email = useSyncExternalStore(never, rememberedEmail, () => null);
  return <LoginFields key={email === null ? "server" : "browser"} {...props} email={email ?? ""} />;
}

function LoginFields({ next, error, google, done, email }: Props & { email: string }) {
  const [problem, setProblem] = useState(error);
  const [pending, setPending] = useState("");
  const { register, handleSubmit, formState, getValues } = useForm<SignIn>({ resolver: zodResolver(signInSchema), defaultValues: { email, password: "" } });
  const message = done === "verified" || done === "reset" || done === "deleted" ? DONE[done] : "";

  const submit = async (values: SignIn) => {
    setProblem("");
    try {
      const result = await signIn("credentials", { ...values, redirect: false });
      if (result?.ok && !result.error) {
        try {
          sessionStorage.removeItem(KEY);
        } catch {}
        window.location.assign(next);
        return;
      }
      if (result?.error === "TrialEnded") {
        window.location.assign("/trial-ended");
        return;
      }
      if (result?.error === "EmailNotVerified") {
        const reply = await postAccount("challenge", values);
        if (reply.ok) setPending(reply.pending!);
        else setProblem(reply.code === "WAIT" ? "Confirm your email first. Use the code we sent, or wait a minute for a new one." : reply.message);
        return;
      }
      setProblem(LOGIN_ERRORS[result?.error ?? ""] ?? OFFLINE);
    } catch {
      setProblem(OFFLINE);
    }
  };

  if (pending) {
    const address = getValues("email");
    return (
      <CodeStep
        email={address}
        pending={pending}
        purpose="verify"
        action="Confirm email"
        onPending={setPending}
        onBack={() => setPending("")}
        onCode={async (code) => {
          const reply = await postAccount("verify", { pending, code });
          if (!reply.ok) return reply.message;
          leaveForLogin("verified", address, next);
        }}
      />
    );
  }

  return (
    <>
      <Switch mode="login" next={next} />
      <Head title="Welcome back" text="Pick up where your calendar left off." />
      <form noValidate onSubmit={handleSubmit(submit)} className="grid gap-4">
        {message && !problem && (
          <p role="status" className="flex items-center gap-2.5 rounded-xl border border-success/30 bg-success/5 p-3.5 text-sm font-medium text-success"><CircleCheck aria-hidden className="size-4 shrink-0" />{message}</p>
        )}
        {problem && <FormAlert>{problem}</FormAlert>}
        <Google label="Log in with Google" next={next} enabled={google} onError={setProblem} />
        <Field label="Email" error={formState.errors.email?.message}>
          <Input type="email" autoComplete="email" inputMode="email" placeholder="you@business.com" {...register("email")} />
        </Field>
        <Field label="Password" error={formState.errors.password?.message}>
          <PasswordInput autoComplete="current-password" {...register("password")} />
        </Field>
        <Link href="/forgot-password" className="flex min-h-11 w-fit items-center font-semibold text-brand-ink underline-offset-4 hover:underline">Forgot your password?</Link>
        <Button className="shimmer" disabled={formState.isSubmitting} aria-busy={formState.isSubmitting}>
          {formState.isSubmitting ? <><Spinner /> Logging in</> : <>Log in <ArrowRight /></>}
        </Button>
      </form>
    </>
  );
}

/** The plan someone means to continue on after the trial. Kept in a cookie until they first sign in. */
function PlanPicker({ value, onChange }: { value: PlanKey; onChange: (plan: PlanKey) => void }) {
  useEffect(() => {
    document.cookie = `sg_plan=${value}; path=/; max-age=86400; samesite=lax`;
  }, [value]);
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-[0.8125rem] font-medium">Your plan after the {TRIAL_DAYS}-day free trial</legend>
      <div className="grid grid-cols-3 gap-2">
        {PLANS.map((p) => (
          <button key={p.key} type="button" aria-pressed={value === p.key} onClick={() => onChange(p.key)} className={cn("relative grid cursor-pointer gap-0.5 rounded-lg border px-2 py-2 text-left transition-colors", value === p.key ? "border-brand bg-tint ring-1 ring-brand" : "border-hairline bg-card hover:border-brand/40")}>
            <span className="text-[0.8125rem] font-semibold">{p.name}</span>
            <span className="text-xs text-muted-ink">{priceParts(p).price}/mo</span>
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-ink">Free for {TRIAL_DAYS} days, no card needed. You can change this later.</p>
    </fieldset>
  );
}

export function SignUpForm({ next, error, google, plan: initialPlan = "starter" }: Props & { plan?: PlanKey }) {
  const [plan, setPlan] = useState<PlanKey>(initialPlan);
  const [problem, setProblem] = useState(error);
  const [sent, setSent] = useState<{ email: string; pending: string } | null>(null);
  const { register, handleSubmit, setError, control, formState } = useForm<SignUp>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { name: "", email: "", password: "" },
  });
  const password = useWatch({ control, name: "password" });
  const { errors, isSubmitting } = formState;

  const submit = async (values: SignUp) => {
    setProblem("");
    const reply = await postAccount("signup", values);
    if (!reply.ok) {
      setProblem(reply.message);
      for (const [name, message] of Object.entries(reply.fields)) {
        if (name === "name" || name === "email" || name === "password") setError(name, { message });
      }
      return;
    }
    setSent({ email: values.email, pending: reply.pending! });
  };

  if (sent) {
    return (
      <CodeStep
        {...sent}
        purpose="verify"
        action="Confirm email"
        onPending={(pending) => setSent({ ...sent, pending })}
        onBack={() => setSent(null)}
        onCode={async (code) => {
          const reply = await postAccount("verify", { pending: sent.pending, code });
          if (!reply.ok) return reply.message;
          leaveForLogin("verified", sent.email, next);
        }}
      />
    );
  }
  return (
    <>
      <Switch mode="signup" next={next} />
      <Head title="Start your free trial" text={`${TRIAL_DAYS} days free, no card needed. We will email you a code to confirm it is you.`} />
      <form noValidate onSubmit={handleSubmit(submit)} className="grid gap-4">
        {problem && <FormAlert>{problem}</FormAlert>}
        <PlanPicker value={plan} onChange={setPlan} />
        <Google label="Sign up with Google" next={next} enabled={google} onError={setProblem} />
        <Field label="Your name" error={errors.name?.message}>
          <Input autoComplete="name" placeholder="Asha Patil" {...register("name")} />
        </Field>
        <Field label="Email" error={errors.email?.message}>
          <Input type="email" autoComplete="email" inputMode="email" placeholder="you@business.com" {...register("email")} />
        </Field>
        <Field label="Password" error={errors.password?.message}>
          <PasswordInput autoComplete="new-password" {...register("password")} />
        </Field>
        <PasswordChecklist value={password} />
        <Button className="shimmer mt-1" disabled={isSubmitting} aria-busy={isSubmitting}>
          {isSubmitting ? <><Spinner /> Creating your account</> : <>Start {TRIAL_DAYS}-day free trial <ArrowRight /></>}
        </Button>
        <p className="text-sm text-muted-ink">
          By signing up, with email or Google, you accept the draft <Link href="/terms" className="underline">terms</Link> and <Link href="/privacy" className="underline">privacy policy</Link>.
        </p>
      </form>
    </>
  );
}
