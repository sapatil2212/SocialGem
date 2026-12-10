"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { signIn, signOut, useSession } from "next-auth/react";
import { Dialog } from "radix-ui";
import { Camera, CircleCheck, KeyRound, LoaderCircle, LogOut, Mail, ShieldAlert, Trash2, TriangleAlert, UserRound, X } from "lucide-react";
import { FcGoogle } from "react-icons/fc";
import { CodeInput } from "@/components/auth/CodeStep";
import { PasswordChecklist, PasswordInput } from "@/components/auth/PasswordField";
import { postAccount } from "@/components/auth/api";
import { Button } from "@/components/ui/button";
import { Field, FormAlert, Input } from "@/components/ui/field";
import { cn } from "@/lib/utils";

type Details = { name: string; email: string; image: string | null; password: boolean; google: boolean; createdAt: string };
type Props = { details: Details; googleReady: boolean; error: string; linked: boolean };
type Reply = { ok: true; data: Record<string, unknown> } | { ok: false; message: string; fields: Record<string, string> };

/** Calls one of our /api/me routes. Errors come back as a message plus per-field messages. */
async function call(method: string, path: string, body?: object | FormData): Promise<Reply> {
  try {
    const form = body instanceof FormData;
    const response = await fetch(path, { method, ...(body && { body: form ? body : JSON.stringify(body), headers: form ? undefined : { "Content-Type": "application/json" } }) });
    const data = await response.json().catch(() => ({}));
    if (response.ok) return { ok: true, data };
    const error = typeof data.error === "string" ? data.error : data.error?.message;
    return { ok: false, message: error || "That did not work. Please try again.", fields: data.fields ?? data.error?.fields ?? {} };
  } catch {
    return { ok: false, message: "We could not reach the server. Please try again.", fields: {} };
  }
}

function Panel({ title, text, icon: Icon, children, tone, className }: { title: string; text: string; icon: typeof UserRound; children: ReactNode; tone?: "danger"; className?: string }) {
  return (
    <section className={cn("flex flex-col rounded-2xl border bg-card shadow-sm", tone === "danger" ? "border-destructive/40" : "border-hairline", className)}>
      <header className={cn("flex items-start gap-3 border-b px-5 py-4", tone === "danger" ? "border-destructive/20 bg-destructive/5" : "border-hairline")}>
        <span aria-hidden className={cn("grid size-9 shrink-0 place-items-center rounded-xl", tone === "danger" ? "bg-destructive/10 text-destructive" : "bg-tint-strong text-brand-ink")}><Icon className="size-4.5" /></span>
        <div className="min-w-0">
          <h2 className={cn("!text-base !font-semibold", tone === "danger" && "!text-destructive")}>{title}</h2>
          <p className="mt-0.5 text-sm text-muted-ink">{text}</p>
        </div>
      </header>
      <div className="flex-1 p-5">{children}</div>
    </section>
  );
}

function Modal({ open, onOpenChange, title, description, children, locked }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; description: string; children: ReactNode; locked?: boolean }) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !locked && onOpenChange(next)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-[#080718]/60 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in motion-reduce:animate-none" />
        <Dialog.Content onInteractOutside={(e) => locked && e.preventDefault()} className="brand brand-themed fixed top-1/2 left-1/2 z-[91] max-h-[90vh] w-[min(460px,calc(100vw-2rem))] -translate-1/2 overflow-y-auto rounded-2xl border border-hairline !bg-card p-6 shadow-2xl data-[state=open]:animate-in data-[state=open]:fade-in data-[state=open]:zoom-in-95 motion-reduce:animate-none">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <Dialog.Title className="!text-lg !font-semibold !tracking-tight">{title}</Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-muted-ink">{description}</Dialog.Description>
            </div>
            {!locked && <Dialog.Close aria-label="Close" className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-ink hover:bg-tint"><X aria-hidden className="size-4" /></Dialog.Close>}
          </div>
          <div className="mt-5">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const initials = (name: string, email: string) => (name || email || "U").trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");

/** Photo with an upload button over it. */
function Avatar({ image, name, email, onChanged, children }: { image: string | null; name: string; email: string; onChanged: (message: string, problem?: boolean) => void; children: ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(image);
  const { update } = useSession();

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return onChanged("Choose a JPG, PNG or WebP photo.", true);
    if (file.size > 5 * 1024 * 1024) return onChanged("Photos can be up to 5 MB.", true);
    setBusy(true);
    const form = new FormData();
    form.append("file", file);
    const reply = await call("POST", "/api/me/photo", form);
    setBusy(false);
    if (!reply.ok) return onChanged(reply.message, true);
    setShown(String(reply.data.image));
    await update();
    onChanged("Photo updated.");
  };
  const remove = async () => {
    setBusy(true);
    const reply = await call("DELETE", "/api/me/photo");
    setBusy(false);
    if (!reply.ok) return onChanged(reply.message, true);
    setShown(null);
    await update();
    onChanged("Photo removed.");
  };

  return (
    <div className="relative flex flex-wrap items-end gap-x-5 gap-y-4 px-5 pb-5">
      <div className="group relative -mt-12 size-24 shrink-0 rounded-[1.4rem] bg-card p-1 shadow-lg">
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={shown} alt="" referrerPolicy="no-referrer" className="size-full rounded-2xl object-cover" />
        ) : (
          <span aria-hidden className="gradient-brand grid size-full place-items-center rounded-2xl text-3xl font-semibold">{initials(name, email)}</span>
        )}
        <button type="button" disabled={busy} onClick={() => input.current?.click()} aria-label="Upload a new photo" className="absolute inset-1 grid cursor-pointer place-items-center rounded-2xl bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-100">
          {busy ? <LoaderCircle aria-hidden className="size-6 animate-spin motion-reduce:animate-none" /> : <Camera aria-hidden className="size-6" />}
        </button>
      </div>
      <div className="min-w-0 flex-1">{children}</div>
      <div className="grid justify-items-start gap-1.5 sm:justify-items-end">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => input.current?.click()}><Camera aria-hidden /> {shown ? "Change photo" : "Upload photo"}</Button>
          {shown && <Button type="button" variant="ghost" disabled={busy} onClick={remove} className="text-destructive hover:text-destructive">Remove</Button>}
        </div>
        <p className="text-xs text-muted-ink">JPG, PNG or WebP, up to 5 MB.</p>
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
    </div>
  );
}

/** Forgot password: email, then the 6-digit code, then the new password, then sign in again. */
function ForgotDialog({ open, onOpenChange, email }: { open: boolean; onOpenChange: (open: boolean) => void; email: string }) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Reset your password" description="We email you a 6-digit code to prove the inbox is yours.">
      {open && <ForgotSteps accountEmail={email} onClose={() => onOpenChange(false)} />}
    </Modal>
  );
}

function ForgotSteps({ accountEmail, onClose }: { accountEmail: string; onClose: () => void }) {
  const [step, setStep] = useState<"email" | "code" | "password" | "done">("email");
  const [email, setEmail] = useState(accountEmail);
  const [pending, setPending] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [problem, setProblem] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (!wait) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);
  useEffect(() => {
    if (step !== "done") return;
    const t = setTimeout(() => signOut({ callbackUrl: "/login?done=reset" }), 2500);
    return () => clearTimeout(t);
  }, [step]);

  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    setProblem("");
    if (email.trim().toLowerCase() !== accountEmail.toLowerCase()) return setFields({ email: "Enter the email of this account." });
    setFields({});
    setBusy(true);
    const reply = pending ? await postAccount("resend", { pending, purpose: "reset" }) : await postAccount("forgot", { email: email.trim() });
    setBusy(false);
    if (!reply.ok) return setProblem(reply.message);
    setPending(reply.pending ?? "");
    setWait(60);
    setStep("code");
  };
  const reset = async (event: FormEvent) => {
    event.preventDefault();
    setProblem("");
    if (password !== confirm) return setFields({ confirm: "The passwords do not match." });
    setFields({});
    setBusy(true);
    const reply = await postAccount("reset", { pending, code, password });
    setBusy(false);
    if (reply.ok) return setStep("done");
    if (reply.code === "CODE" || reply.code === "TRIES") {
      setCode("");
      setStep("code");
    }
    setProblem(reply.message);
    setFields(reply.fields);
  };

  const dots = (
    <ol aria-label="Steps" className="mb-5 flex items-center gap-2 text-xs text-muted-ink">
      {["Email", "Code", "New password"].map((label, i) => {
        const at = ["email", "code", "password", "done"].indexOf(step);
        return (
          <li key={label} className="flex items-center gap-2">
            <span className={cn("grid size-6 place-items-center rounded-full text-[11px] font-semibold", i < at ? "bg-brand text-white" : i === at ? "bg-tint-strong text-brand-ink ring-2 ring-brand/40" : "bg-tint")}>{i < at ? <CircleCheck aria-hidden className="size-3.5" /> : i + 1}</span>
            <span className={cn(i === at && "font-medium text-foreground")}>{label}</span>
            {i < 2 && <span aria-hidden className="h-px w-5 bg-hairline" />}
          </li>
        );
      })}
    </ol>
  );

  if (step === "done") {
    return (
      <div role="status" className="grid justify-items-center gap-3 py-4 text-center">
        <span className="grid size-14 place-items-center rounded-full bg-success/10 text-success"><CircleCheck aria-hidden className="size-7" /></span>
        <p className="text-base font-semibold">Password updated</p>
        <p className="text-sm text-muted-ink">Please sign in again with your new password. Taking you to the log in page…</p>
        <LoaderCircle aria-hidden className="size-5 animate-spin text-muted-ink motion-reduce:animate-none" />
      </div>
    );
  }

  return (
    <div>
      {dots}
      {problem && <div className="mb-4"><FormAlert>{problem}</FormAlert></div>}
      {step === "email" && (
        <form onSubmit={send} noValidate className="grid gap-4">
          <Field label="Email" error={fields.email}><Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus /></Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || !email.trim()}>{busy && <LoaderCircle aria-hidden className="animate-spin" />} Send code</Button>
          </div>
        </form>
      )}
      {step === "code" && (
        <form onSubmit={(e) => { e.preventDefault(); if (code.length === 6) { setProblem(""); setStep("password"); } }} className="grid gap-4">
          <p className="flex items-center gap-2 text-sm text-muted-ink"><Mail aria-hidden className="size-4 shrink-0" /> We sent a code to <b className="font-medium text-foreground">{accountEmail}</b>.</p>
          <CodeInput value={code} onChange={(v) => { setCode(v); if (v.length === 6) { setProblem(""); setStep("password"); } }} invalid={Boolean(problem)} />
          <div className="flex items-center justify-between gap-2">
            <button type="button" disabled={busy || wait > 0} onClick={() => send()} className="cursor-pointer text-sm font-medium text-brand-ink disabled:cursor-default disabled:text-muted-ink">{wait > 0 ? `Send again in ${wait}s` : "Send a new code"}</button>
            <Button type="submit" disabled={code.length !== 6}>Verify</Button>
          </div>
        </form>
      )}
      {step === "password" && (
        <form onSubmit={reset} noValidate className="grid gap-4">
          <Field label="New password" error={fields.password}><PasswordInput autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus /></Field>
          <PasswordChecklist value={password} />
          <Field label="Confirm new password" error={fields.confirm}><PasswordInput autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
          <div className="flex justify-between gap-2">
            <Button type="button" variant="outline" onClick={() => setStep("code")}>Back</Button>
            <Button type="submit" disabled={busy || !password || !confirm}>{busy && <LoaderCircle aria-hidden className="animate-spin" />} Update password</Button>
          </div>
        </form>
      )}
    </div>
  );
}

function ChangePassword({ email, onForgot }: { email: string; onForgot: () => void }) {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [done, setDone] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setProblem("");
    if (password !== confirm) return setFields({ confirm: "The new passwords do not match." });
    setFields({});
    setBusy(true);
    const reply = await call("POST", "/api/me/password", { current, password, confirm });
    setBusy(false);
    if (!reply.ok) {
      setFields(reply.fields);
      return setProblem(reply.message);
    }
    setDone(true);
    setTimeout(() => signOut({ callbackUrl: "/login?done=reset" }), 2500);
  };

  if (done) {
    return (
      <p role="status" className="flex items-center gap-2.5 rounded-xl border border-success/30 bg-success/5 p-3.5 text-sm font-medium text-success">
        <CircleCheck aria-hidden className="size-4 shrink-0" /> Password updated. Please sign in again. Taking you to the log in page…
      </p>
    );
  }
  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      {problem && <FormAlert>{problem}</FormAlert>}
      <input type="email" autoComplete="username" value={email} readOnly hidden />
      <Field label="Current password" error={fields.current}><PasswordInput autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="New password" error={fields.password}><PasswordInput autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <Field label="Confirm new password" error={fields.confirm}><PasswordInput autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
      </div>
      {password && <PasswordChecklist value={password} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onForgot} className="cursor-pointer text-sm font-medium text-brand-ink hover:underline">Forgot password?</button>
        <Button type="submit" disabled={busy || !current || !password || !confirm}>{busy && <LoaderCircle aria-hidden className="animate-spin" />} Update password</Button>
      </div>
      <p className="text-xs text-muted-ink">You will be signed out everywhere and asked to sign in with the new password.</p>
    </form>
  );
}

type Summary = { workspaces: string[]; posts: number; media: number; channels: number; joined: number };

function DeleteDialog({ open, onOpenChange, password }: { open: boolean; onOpenChange: (open: boolean) => void; password: boolean }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [typed, setTyped] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    if (!open) return;
    let live = true;
    call("GET", "/api/me/delete").then((reply) => live && reply.ok && setSummary(reply.data as unknown as Summary));
    return () => {
      live = false;
    };
  }, [open]);

  const remove = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    const reply = await call("POST", "/api/me/delete", { confirm: typed, ...(password && { password: secret }) });
    if (!reply.ok) {
      setBusy(false);
      return setProblem(reply.message);
    }
    await signOut({ callbackUrl: "/login?done=deleted" });
  };

  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) {
      setTyped("");
      setSecret("");
      setProblem("");
    }
  };

  return (
    <Modal open={open} onOpenChange={close} locked={busy} title="Delete your account permanently?" description="This cannot be undone. Everything below is removed for good.">
      <form onSubmit={remove} className="grid gap-4">
        <ul className="grid gap-1.5 rounded-xl border border-destructive/30 bg-destructive/5 p-3.5 text-sm">
          {summary ? (
            <>
              <li><b>{summary.workspaces.length}</b> {summary.workspaces.length === 1 ? "workspace" : "workspaces"}{summary.workspaces.length ? `: ${summary.workspaces.join(", ")}` : ""}</li>
              <li><b>{summary.posts}</b> posts, <b>{summary.media}</b> media files and <b>{summary.channels}</b> connected channels</li>
              <li>Your AI plans, brand profile, notifications and photo</li>
              {summary.joined > 0 && <li>You leave <b>{summary.joined}</b> {summary.joined === 1 ? "workspace" : "workspaces"} someone else owns. Their content stays.</li>}
            </>
          ) : (
            <li className="flex items-center gap-2 text-muted-ink"><LoaderCircle aria-hidden className="size-4 animate-spin" /> Counting what will be deleted…</li>
          )}
        </ul>
        <p className="text-xs text-muted-ink">Payments and invoices are kept as the law requires, without your name or email.</p>
        {problem && <FormAlert>{problem}</FormAlert>}
        <Field label="Type DELETE to confirm"><Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" placeholder="DELETE" /></Field>
        {password && <Field label="Your password"><PasswordInput autoComplete="current-password" value={secret} onChange={(e) => setSecret(e.target.value)} /></Field>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => close(false)}>Cancel</Button>
          <button type="submit" disabled={busy || typed.trim().toUpperCase() !== "DELETE" || (password && !secret)} className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#c4262e] px-4 text-sm font-medium text-white hover:bg-[#a51f26] disabled:cursor-not-allowed disabled:opacity-50">
            {busy ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : <Trash2 aria-hidden className="size-4" />} Delete permanently
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function AccountSettings({ details, googleReady, error, linked }: Props) {
  const router = useRouter();
  const [problem, setProblem] = useState(error);
  const [done, setDone] = useState(linked && details.google ? "Google is connected. You can now log in with it." : "");
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(""), 4000);
    return () => clearTimeout(t);
  }, [done]);
  const [busy, setBusy] = useState("");
  const [ask, setAsk] = useState<"" | "connect" | "disconnect">("");
  const [askProblem, setAskProblem] = useState("");
  const [forgot, setForgot] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [name, setName] = useState(details.name);
  const googleOnly = details.google && !details.password;

  const say = (message: string, isProblem = false) => {
    setProblem(isProblem ? message : "");
    setDone(isProblem ? "" : message);
  };

  const rename = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    say("");
    setBusy("name");
    const reply = await call("PATCH", "/api/me", { name });
    setBusy("");
    if (!reply.ok) return say(reply.message, true);
    say("Name saved.");
    router.refresh();
  };

  const confirm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get("password");
    say("");
    setAskProblem("");
    setBusy("google");
    const reply = await call(ask === "connect" ? "POST" : "DELETE", "/api/me/google", { password });
    if (!reply.ok) {
      setBusy("");
      return setAskProblem(reply.message);
    }
    if (ask === "connect") {
      await signIn("google", { callbackUrl: "/account?linked=1" }).catch(() => {
        setBusy("");
        setAskProblem("We could not open Google. Please try again.");
      });
      return;
    }
    setBusy("");
    setAsk("");
    say("Google is disconnected.");
    router.refresh();
  };

  const since = new Date(details.createdAt).toLocaleDateString(undefined, { month: "long", year: "numeric" });

  return (
    <div className="grid w-full items-start gap-5 p-4 sm:p-6 lg:p-8 xl:grid-cols-2">
      {/* Who you are */}
      <section className="overflow-hidden rounded-2xl border border-hairline bg-card shadow-sm xl:col-span-2">
        <div aria-hidden className="gradient-brand h-24" />
        <Avatar image={details.image} name={details.name} email={details.email} onChanged={(m, p) => say(m, p)}>
          <p className="truncate text-xl font-semibold tracking-tight">{details.name || "Your account"}</p>
          <p className="truncate text-sm text-muted-ink">{details.email}</p>
          <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
            {details.google && <span className="inline-flex items-center gap-1 rounded-full border border-hairline bg-background px-2 py-0.5"><FcGoogle aria-hidden className="size-3.5" /> Google</span>}
            {details.password && <span className="inline-flex items-center gap-1 rounded-full border border-hairline bg-background px-2 py-0.5"><KeyRound aria-hidden className="size-3.5 text-brand-ink" /> Password</span>}
            <span className="rounded-full bg-tint px-2 py-0.5 text-muted-ink">Member since {since}</span>
          </div>
        </Avatar>
      </section>

      {problem && <div className="xl:col-span-2"><FormAlert>{problem}</FormAlert></div>}
      {done && <p role="status" className="flex items-center gap-2.5 rounded-xl border border-success/30 bg-success/5 p-3.5 text-sm font-medium text-success animate-in fade-in slide-in-from-top-1 xl:col-span-2"><CircleCheck aria-hidden className="size-4 shrink-0" />{done}</p>}

      <Panel icon={UserRound} title="Profile" text="Your name as teammates see it." className="self-stretch">
        <form onSubmit={rename} className="grid gap-4">
          <Field label="Name"><Input name="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" /></Field>
          <Field label="Email" hint="This is the address you sign in with."><Input value={details.email} readOnly className="text-muted-ink" /></Field>
          <Button type="submit" className="w-fit" disabled={busy === "name" || name.trim() === details.name}>{busy === "name" ? "Saving" : "Save name"}</Button>
        </form>
      </Panel>

      <Panel icon={KeyRound} className="self-stretch" title="Login method" text={googleOnly ? "You sign in with Google. There is no password to manage." : "Keep at least one way to log in that you can always reach."}>
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-hairline p-3">
            <span className="grid size-10 place-items-center rounded-lg border border-hairline bg-white"><FcGoogle className="size-5" /></span>
            <span className="min-w-0 flex-1">
              <b className="block font-semibold">Google</b>
              <span className="text-sm text-muted-ink">{details.google ? `Connected as ${details.email}` : googleReady ? "Not connected" : "Not set up on this server yet"}</span>
            </span>
            {details.google ? (
              details.password ? <Button variant="outline" onClick={() => setAsk("disconnect")}>Disconnect</Button> : <span className="rounded-full bg-success/10 px-2.5 py-1 text-xs font-medium text-success">Your login method</span>
            ) : (
              <Button variant="outline" disabled={!googleReady || !details.password} onClick={() => setAsk("connect")}>Connect</Button>
            )}
          </div>
          {details.password && (
            <div className="flex flex-wrap items-center gap-4 rounded-xl border border-hairline p-3">
              <span className="grid size-10 place-items-center rounded-lg border border-hairline text-brand-ink"><KeyRound aria-hidden className="size-5" /></span>
              <span className="min-w-0 flex-1"><b className="block font-semibold">Email and password</b><span className="text-sm text-muted-ink">Change it below whenever you like.</span></span>
            </div>
          )}
        </div>
      </Panel>

      {details.password && (
        <Panel icon={ShieldAlert} title="Change password" text="Enter your current password, then the new one twice." className="xl:col-span-2">
          <ChangePassword email={details.email} onForgot={() => setForgot(true)} />
        </Panel>
      )}

      <Panel icon={LogOut} title="Sessions" text="Useful if you lost a device or used a shared computer." className={details.password ? "" : "xl:col-span-2"}>
        <Button
          variant="outline"
          disabled={busy === "sessions"}
          onClick={async () => {
            say("");
            setBusy("sessions");
            const reply = await call("DELETE", "/api/me/sessions");
            if (!reply.ok) {
              setBusy("");
              return say(reply.message, true);
            }
            await signOut({ callbackUrl: "/login" });
          }}
        >
          <LogOut aria-hidden /> Log out everywhere
        </Button>
      </Panel>

      <Panel icon={TriangleAlert} tone="danger" title="Danger zone" text="Deleting your account removes your workspaces and everything in them." className={details.password ? "" : "xl:col-span-2"}>
        <div className="flex flex-wrap items-center gap-4">
          <p className="min-w-0 flex-1 text-sm text-muted-ink">Posts, media, channels, AI plans and settings are deleted for good. This cannot be undone.</p>
          <button type="button" onClick={() => setDeleting(true)} className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-destructive/50 px-4 text-sm font-medium text-destructive hover:bg-destructive hover:text-white">
            <Trash2 aria-hidden className="size-4" /> Delete account
          </button>
        </div>
      </Panel>

      <ForgotDialog open={forgot} onOpenChange={setForgot} email={details.email} />
      <DeleteDialog open={deleting} onOpenChange={setDeleting} password={details.password} />

      <Modal open={Boolean(ask)} onOpenChange={(open) => { if (!open && !busy) { setAsk(""); setAskProblem(""); } }} title={ask === "disconnect" ? "Disconnect Google?" : "Connect Google"} description={ask === "disconnect" ? "You will log in with your email and password. Enter your password to confirm." : "Enter your password to confirm it is you. Google opens next."}>
        <form onSubmit={confirm} className="grid gap-4">
          {askProblem && <FormAlert>{askProblem}</FormAlert>}
          <Field label="Password"><PasswordInput name="password" autoComplete="current-password" /></Field>
          <div className="flex justify-end gap-2">
            <Dialog.Close asChild><Button type="button" variant="outline" disabled={busy === "google"}>Cancel</Button></Dialog.Close>
            <Button type="submit" disabled={busy === "google"}>{busy === "google" && <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />}{ask === "disconnect" ? "Disconnect" : "Continue"}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
