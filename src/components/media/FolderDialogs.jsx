"use client";

import React, { useState } from "react";
import { Dialog } from "radix-ui";
import { FolderMinus, FolderPlus, PencilLine, Trash2, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

// Same rule as the server (src/server/schemas.ts folderName), so most mistakes show before sending.
const NAME = /^[\p{L}\p{N} _\-&().,'!#+@]+$/u;
const RESERVED = ["all media", "unfiled", "all", "all files"];

export function checkFolderName(raw, folders, except) {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) return "Enter a folder name.";
  if (name.length > 60) return "Keep it under 60 characters.";
  if (!NAME.test(name)) return "Use letters, numbers, spaces and - _ & ( ) . , ' ! # + @ only.";
  if (RESERVED.includes(name.toLowerCase())) return "Pick a different name.";
  if (folders.some((f) => f.name.toLowerCase() === name.toLowerCase() && f.name.toLowerCase() !== except?.toLowerCase())) return "A folder with that name already exists.";
  return "";
}

const field = "min-h-10 w-full rounded-lg border bg-background px-3 text-sm outline-none focus:ring-2";
const secondary = "inline-flex min-h-10 cursor-pointer items-center justify-center rounded-lg border border-hairline bg-card px-4 text-sm font-medium hover:border-foreground/40 disabled:opacity-50";
const primary = "inline-flex min-h-10 cursor-pointer items-center justify-center rounded-lg bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50";
const danger = "inline-flex min-h-10 cursor-pointer items-center justify-center rounded-lg bg-[#c4262e] px-4 text-sm font-medium text-white hover:bg-[#a51f26] disabled:opacity-50";

function Shell({ open, onOpenChange, icon: Icon, tone, title, description, children }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-[#080718]/55 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in motion-reduce:animate-none" />
        <Dialog.Content className="brand brand-themed fixed top-1/2 left-1/2 z-[91] w-[min(440px,calc(100vw-2rem))] -translate-1/2 rounded-2xl border border-hairline !bg-card p-6 shadow-2xl data-[state=open]:animate-in data-[state=open]:fade-in data-[state=open]:zoom-in-95 motion-reduce:animate-none">
          <div className="flex gap-4">
            <span aria-hidden className={cn("grid size-10 shrink-0 place-items-center rounded-xl", tone === "danger" ? "bg-destructive/10 text-destructive" : "bg-tint-strong text-brand-ink")}>
              <Icon className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="!text-[1.05rem] !leading-snug !tracking-tight [overflow-wrap:anywhere]">{title}</Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-muted-ink">{description}</Dialog.Description>
            </div>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Create a folder (no `folder`) or rename one. `onSave(name)` resolves, or throws with a message to show. */
export function FolderNameDialog({ open, onOpenChange, folder, folders, onSave }) {
  return (
    <Shell
      open={open}
      onOpenChange={onOpenChange}
      icon={folder ? PencilLine : FolderPlus}
      title={folder ? `Rename "${folder.name}"` : "New folder"}
      description={folder ? (folder.count ? `The ${folder.count === 1 ? "file" : `${folder.count} files`} in it move with it.` : "The folder is empty.") : "Group files by campaign, client or format."}
    >
      {/* Inside the dialog's content, so it starts fresh each time the dialog opens. */}
      <NameForm folder={folder} folders={folders} onSave={onSave} onDone={() => onOpenChange(false)} />
    </Shell>
  );
}

function NameForm({ folder, folders, onSave, onDone }) {
  const [name, setName] = useState(folder?.name ?? "");
  const [error, setError] = useState("");
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  const problem = checkFolderName(name, folders, folder?.name);
  const unchanged = folder && name.trim().replace(/\s+/g, " ") === folder.name;
  const shown = error || (touched ? problem : "");

  const submit = async (e) => {
    e.preventDefault();
    setTouched(true);
    if (unchanged) return onDone();
    if (problem) return;
    setSaving(true);
    try {
      await onSave(name.trim().replace(/\s+/g, " "));
      onDone();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
      <form onSubmit={submit} noValidate className="mt-5">
        <label htmlFor="folder-name" className="mb-1.5 block text-sm font-medium">Folder name</label>
        <input
          id="folder-name"
          autoFocus
          value={name}
          maxLength={80}
          onChange={(e) => { setName(e.target.value); setError(""); }}
          onBlur={() => name && setTouched(true)}
          aria-invalid={Boolean(shown)}
          aria-describedby={shown ? "folder-name-error" : undefined}
          placeholder="e.g. Spring campaign"
          className={cn(field, shown ? "border-destructive focus:ring-destructive/20" : "border-hairline focus:border-brand focus:ring-brand/20")}
        />
        <p id="folder-name-error" role={shown ? "alert" : undefined} className={cn("mt-1.5 min-h-5 text-xs", shown ? "text-destructive" : "text-muted-ink")}>
          {shown || `${name.trim().length}/60`}
        </p>
        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Dialog.Close asChild><button type="button" className={secondary}>Cancel</button></Dialog.Close>
          <button type="submit" disabled={saving || (touched && Boolean(problem))} className={primary}>
            {saving ? "Saving…" : folder ? "Rename" : "Create folder"}
          </button>
        </div>
      </form>
  );
}

/** Delete a folder: its files go to Unfiled, or are deleted too. */
export function DeleteFolderDialog({ open, onOpenChange, folder, onDelete }) {
  if (!folder) return null;
  const n = folder.count;
  return (
    <Shell
      open={open}
      onOpenChange={onOpenChange}
      icon={TriangleAlert}
      tone="danger"
      title={`Delete "${folder.name}"?`}
      description={n ? `It holds ${n} ${n === 1 ? "file" : "files"}. Choose what happens to ${n === 1 ? "it" : "them"}.` : "The folder is empty. This can't be undone."}
    >
      <DeleteForm n={n} onDelete={onDelete} onDone={() => onOpenChange(false)} />
    </Shell>
  );
}

function DeleteForm({ n, onDelete, onDone }) {
  const [files, setFiles] = useState("unfile");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const noun = n === 1 ? "file" : "files";

  const confirm = async () => {
    setSaving(true);
    try {
      await onDelete(n ? files : "unfile");
      onDone();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  const option = (value, Icon, label, hint) => (
    <label className={cn("flex cursor-pointer gap-3 rounded-xl border p-3 transition-colors", files === value ? (value === "delete" ? "border-destructive/60 bg-destructive/5" : "border-brand bg-tint") : "border-hairline hover:border-foreground/30")}>
      <input type="radio" name="folder-files" value={value} checked={files === value} onChange={() => setFiles(value)} className="mt-0.5 accent-[#6d28d9]" />
      <span className="min-w-0">
        <span className={cn("flex items-center gap-1.5 text-sm font-medium", value === "delete" && "text-destructive")}><Icon aria-hidden className="size-4" /> {label}</span>
        <span className="mt-0.5 block text-xs text-muted-ink">{hint}</span>
      </span>
    </label>
  );

  return (
    <>
      {n > 0 && (
        <fieldset className="mt-5 grid gap-2">
          <legend className="sr-only">What happens to the files</legend>
          {option("unfile", FolderMinus, `Keep the ${noun}, move to Unfiled`, "Only the folder is removed.")}
          {option("delete", Trash2, `Delete the ${noun} too`, "Files a draft or scheduled post still uses are kept, in Unfiled.")}
        </fieldset>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Dialog.Close asChild><button type="button" className={secondary}>Cancel</button></Dialog.Close>
        <button type="button" onClick={confirm} disabled={saving} className={danger}>
          {saving ? "Deleting…" : n && files === "delete" ? `Delete folder and ${noun}` : "Delete folder"}
        </button>
      </div>
    </>
  );
}
