"use client";

import { inWorkspace } from "@/lib/workspace-client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DropdownMenu } from "radix-ui";
import { Check, ChevronRight, Crop, Download, Film, Folder, FolderInput, FolderMinus, GripVertical, Image as ImageIcon, Minus, MoreHorizontal, Send, Trash2, X } from "lucide-react";
import { toast } from "react-hot-toast";
import { askConfirm } from "@/components/ui/confirm";
import { cn } from "@/lib/utils";

export const UNFILED = "All Media";
/** Drag type for files dragged onto a folder in the sidebar. */
export const DRAG_TYPE = "application/x-socialgem-media";
export const folderLabel = (name) => (!name || name === UNFILED ? "Unfiled" : name);

const menu = "brand brand-themed z-[60] min-w-48 rounded-xl border border-hairline !bg-card p-1 shadow-xl";
const item = "flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-sm outline-none select-none data-[highlighted]:bg-tint data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

const formatFileSize = (bytes) => {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};
const formatDate = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");

async function send(path, method) {
  const res = await fetch(inWorkspace(path), { method });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

/** "Move to" choices: Unfiled plus every folder, with the current one ticked. */
function MoveItems({ folders, current, onPick }) {
  const isCurrent = (name) => current?.toLowerCase() === name.toLowerCase();
  return (
    <>
      <DropdownMenu.Item className={item} disabled={current === UNFILED} onSelect={() => onPick(UNFILED)}>
        <FolderMinus aria-hidden className="size-4 text-muted-ink" /> Unfiled
        {current === UNFILED && <Check aria-hidden className="ml-auto size-4 text-brand-ink" />}
      </DropdownMenu.Item>
      {folders.length > 0 && <DropdownMenu.Separator className="my-1 h-px bg-hairline" />}
      <div className="max-h-64 overflow-y-auto">
        {folders.map((f) => (
          <DropdownMenu.Item key={f.name} className={item} disabled={isCurrent(f.name)} onSelect={() => onPick(f.name)}>
            <Folder aria-hidden className="size-4 text-muted-ink" /> <span className="truncate">{f.name}</span>
            <span className="ml-auto pl-3 text-xs text-muted-ink tabular-nums">{isCurrent(f.name) ? <Check aria-hidden className="size-4 text-brand-ink" /> : f.count}</span>
          </DropdownMenu.Item>
        ))}
      </div>
    </>
  );
}

function AssetMenu({ asset, folders, onInsertIntoPost, onOpenCropper, onMove, onDownload, onDelete, className }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger aria-label={`Actions for ${asset.name}`} className={cn("grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-ink hover:bg-tint hover:text-foreground data-[state=open]:bg-tint data-[state=open]:text-foreground", className)}>
        <MoreHorizontal aria-hidden className="size-4" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} className={menu}>
          <DropdownMenu.Item className={item} onSelect={() => onInsertIntoPost?.(asset)}><Send aria-hidden className="size-4 text-muted-ink" /> Use in a post</DropdownMenu.Item>
          {asset.type !== "video" && <DropdownMenu.Item className={item} onSelect={() => onOpenCropper?.(asset)}><Crop aria-hidden className="size-4 text-muted-ink" /> Crop and resize</DropdownMenu.Item>}
          <DropdownMenu.Sub>
            <DropdownMenu.SubTrigger className={cn(item, "data-[state=open]:bg-tint")}>
              <FolderInput aria-hidden className="size-4 text-muted-ink" /> Move to <ChevronRight aria-hidden className="ml-auto size-4 text-muted-ink" />
            </DropdownMenu.SubTrigger>
            <DropdownMenu.Portal>
              <DropdownMenu.SubContent sideOffset={6} className={menu}>
                <MoveItems folders={folders} current={asset.folder || UNFILED} onPick={(f) => onMove([asset.id], f)} />
              </DropdownMenu.SubContent>
            </DropdownMenu.Portal>
          </DropdownMenu.Sub>
          <DropdownMenu.Item className={item} onSelect={() => onDownload(asset)}><Download aria-hidden className="size-4 text-muted-ink" /> Download</DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 h-px bg-hairline" />
          <DropdownMenu.Item className={cn(item, "text-destructive")} onSelect={() => onDelete(asset)}><Trash2 aria-hidden className="size-4" /> Delete</DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function Checkbox({ checked, partial, onClick, label, className }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={partial ? "mixed" : checked}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "grid size-5 shrink-0 cursor-pointer place-items-center rounded-md border-2 transition-colors",
        checked || partial ? "border-brand bg-brand text-white" : "border-muted-ink/50 bg-card hover:border-brand",
        className
      )}
    >
      {partial ? <Minus aria-hidden className="size-3" strokeWidth={3} /> : checked && <Check aria-hidden className="size-3" strokeWidth={3} />}
    </button>
  );
}

function Thumb({ asset, className }) {
  return asset.type === "video" ? (
    <video src={asset.url} className={cn("size-full object-cover", className)} preload="metadata" muted />
  ) : (
    <img src={asset.url} alt="" loading="lazy" draggable={false} className={cn("size-full object-cover", className)} />
  );
}

export default function MediaGrid({ assets = [], loading = false, dimmed = false, view = "grid", folders = [], onInsertIntoPost, onOpenCropper, onChanged, onMove, onDragChange }) {
  const [picked, setPicked] = useState(new Set());
  const [lightboxAsset, setLightboxAsset] = useState(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(null);
  const anchor = useRef(null);
  // Only files on screen count as selected (not ones left behind in another folder or search).
  const selectedIds = useMemo(() => new Set(assets.map((a) => a.id).filter((id) => picked.has(id))), [assets, picked]);
  const selecting = selectedIds.size > 0;

  // Escape clears the selection.
  useEffect(() => {
    if (!selecting) return;
    const onKey = (e) => e.key === "Escape" && !document.querySelector("[role=dialog],[role=menu]") && setPicked(new Set());
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selecting]);

  // Shift-click selects everything between the last click and this one.
  const toggleSelect = (id, e) => {
    const next = new Set(selectedIds);
    const ids = assets.map((a) => a.id);
    if (e?.shiftKey && anchor.current && ids.includes(anchor.current)) {
      const [a, b] = [ids.indexOf(anchor.current), ids.indexOf(id)].sort((x, y) => x - y);
      ids.slice(a, b + 1).forEach((x) => next.add(x));
    } else if (next.has(id)) next.delete(id);
    else next.add(id);
    anchor.current = id;
    setPicked(next);
  };
  const allSelected = assets.length > 0 && selectedIds.size === assets.length;
  const selectAll = () => setPicked(allSelected ? new Set() : new Set(assets.map((a) => a.id)));

  const handleDownload = (asset) => {
    const a = document.createElement("a");
    a.href = asset.url;
    a.target = "_blank";
    a.rel = "noopener";
    a.download = asset.name || "media-asset";
    a.click();
  };

  const moveTo = async (ids, folder) => {
    setBusy(true);
    const ok = await onMove(ids, folder);
    setBusy(false);
    if (ok) setPicked(new Set());
  };

  const handleDelete = async (asset) => {
    const ok = await askConfirm({ title: `Delete "${asset.name}"?`, body: "It is removed from your media library. Posts already sent are not affected.", confirmLabel: "Delete", tone: "danger" });
    if (!ok) return;
    try {
      await send(`/media/${asset.id}`, "DELETE");
      toast.success("File deleted");
      onChanged?.();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleBatchDelete = async () => {
    const count = selectedIds.size;
    const ok = await askConfirm({ title: `Delete ${count} ${count === 1 ? "file" : "files"}?`, body: "They are removed from your media library. Files used by a draft or scheduled post are kept.", confirmLabel: `Delete ${count === 1 ? "file" : "files"}`, tone: "danger" });
    if (!ok) return;
    setBusy(true);
    let done = 0;
    for (const id of selectedIds) {
      try {
        await send(`/media/${id}`, "DELETE");
        done++;
      } catch (_) {}
    }
    setBusy(false);
    if (done < count) toast.error(`${count - done} ${count - done === 1 ? "file is" : "files are"} used by a waiting post and ${count - done === 1 ? "was" : "were"} kept`);
    if (done) toast.success(`Deleted ${done} ${done === 1 ? "file" : "files"}`);
    setPicked(new Set());
    onChanged?.();
  };

  // Dragging a selected file drags the whole selection.
  const dragStart = (asset, e) => {
    const ids = selectedIds.has(asset.id) ? [...selectedIds] : [asset.id];
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(ids));
    e.dataTransfer.effectAllowed = "move";
    const ghost = document.createElement("div");
    ghost.textContent = ids.length === 1 ? asset.name : `${ids.length} files`;
    ghost.style.cssText = "position:fixed;top:-100px;left:0;padding:6px 12px;border-radius:9px;background:#6d28d9;color:#fff;font:600 13px system-ui;box-shadow:0 6px 20px rgba(0,0,0,.25);max-width:240px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
    document.body.appendChild(ghost);
    e.dataTransfer.setDragImage(ghost, 16, 16);
    setTimeout(() => ghost.remove(), 0);
    setDragging(new Set(ids));
    onDragChange?.(true);
  };
  const dragEnd = (e) => {
    // Dropped on a folder: those files have moved, so let go of the selection.
    if (e.dataTransfer?.dropEffect === "move") setPicked(new Set());
    setDragging(null);
    onDragChange?.(false);
  };

  if (loading) {
    return view === "list" ? (
      <div className="overflow-hidden rounded-2xl border border-hairline bg-card">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 border-b border-hairline px-4 py-3 last:border-0">
            <div className="size-11 animate-pulse rounded-lg bg-tint-strong" />
            <div className="h-3 w-48 animate-pulse rounded bg-tint-strong" />
          </div>
        ))}
      </div>
    ) : (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4 2xl:grid-cols-5">
        {Array.from({ length: 8 }).map((_, idx) => (
          <div key={idx} className="overflow-hidden rounded-xl border border-hairline bg-card">
            <div className="aspect-[4/3] animate-pulse bg-tint-strong" />
            <div className="space-y-2 p-3"><div className="h-3 w-3/4 animate-pulse rounded bg-tint-strong" /><div className="h-2.5 w-1/2 animate-pulse rounded bg-tint" /></div>
          </div>
        ))}
      </div>
    );
  }

  const common = { folders, onInsertIntoPost, onOpenCropper, onMove: moveTo, onDownload: handleDownload, onDelete: handleDelete };

  return (
    <div className={cn("space-y-3 transition-opacity", dimmed && "pointer-events-none opacity-60")}>
      {/* Selection bar: always there, so the page doesn't jump when you pick something. */}
      <div className={cn("sticky top-0 z-20 flex min-h-12 flex-wrap items-center gap-2 rounded-xl border px-3 py-1.5 text-sm transition-colors", selecting ? "border-brand/40 bg-card shadow-md" : "border-transparent")}>
        <Checkbox checked={allSelected} partial={selecting && !allSelected} onClick={selectAll} label={allSelected ? "Deselect all" : "Select all"} />
        <span className={cn("font-medium", !selecting && "text-muted-ink")}>{selecting ? `${selectedIds.size} of ${assets.length} selected` : `${assets.length} ${assets.length === 1 ? "file" : "files"}`}</span>
        {!selecting && assets.length > 1 && <span className="hidden text-xs text-muted-ink md:inline">· Shift-click to select a range, or drag files onto a folder</span>}
        {selecting && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <DropdownMenu.Root>
              <DropdownMenu.Trigger disabled={busy} className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg bg-brand px-3 font-medium text-white hover:bg-brand-hover disabled:opacity-50">
                <FolderInput aria-hidden className="size-4" /> Move to…
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content align="end" sideOffset={6} className={menu}>
                  <MoveItems folders={folders} current={null} onPick={(f) => moveTo([...selectedIds], f)} />
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
            <button type="button" disabled={busy} onClick={handleBatchDelete} className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-destructive/40 bg-card px-3 font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50">
              <Trash2 aria-hidden className="size-4" /> Delete
            </button>
            <button type="button" onClick={() => setPicked(new Set())} title="Clear selection (Esc)" className="flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-muted-ink hover:bg-tint hover:text-foreground">
              <X aria-hidden className="size-4" /> Clear
            </button>
          </div>
        )}
      </div>

      {view === "list" ? (
        <div className="overflow-hidden rounded-2xl border border-hairline bg-card">
          <div className="hidden grid-cols-[28px_minmax(0,1fr)_160px_90px_110px_40px] items-center gap-3 border-b border-hairline bg-tint/50 px-4 py-2 text-xs font-medium text-muted-ink md:grid">
            <span /><span>Name</span><span>Folder</span><span>Size</span><span>Added</span><span />
          </div>
          <ul>
            {assets.map((asset) => {
              const isSelected = selectedIds.has(asset.id);
              return (
                <li
                  key={asset.id}
                  draggable
                  onDragStart={(e) => dragStart(asset, e)}
                  onDragEnd={dragEnd}
                  className={cn(
                    "group grid grid-cols-[28px_minmax(0,1fr)_40px] items-center gap-3 border-b border-hairline px-4 py-2 last:border-0 md:grid-cols-[28px_minmax(0,1fr)_160px_90px_110px_40px]",
                    isSelected ? "bg-tint" : "hover:bg-tint/50",
                    dragging?.has(asset.id) && "opacity-40"
                  )}
                >
                  <Checkbox checked={isSelected} onClick={(e) => toggleSelect(asset.id, e)} label={`Select ${asset.name}`} />
                  <button type="button" onClick={() => setLightboxAsset(asset)} className="flex min-w-0 cursor-pointer items-center gap-3 text-left">
                    <span className="relative size-11 shrink-0 overflow-hidden rounded-lg bg-tint"><Thumb asset={asset} />{asset.type === "video" && <Film aria-hidden className="absolute right-0.5 bottom-0.5 size-3.5 rounded bg-black/60 p-0.5 text-white" />}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium group-hover:text-brand-ink">{asset.name}</span>
                      <span className="block truncate text-xs text-muted-ink md:hidden">{folderLabel(asset.folder)} · {formatFileSize(asset.size)}</span>
                    </span>
                  </button>
                  <span className="hidden min-w-0 items-center gap-1.5 truncate text-sm text-muted-ink md:flex"><Folder aria-hidden className="size-3.5 shrink-0" /><span className="truncate">{folderLabel(asset.folder)}</span></span>
                  <span className="hidden text-sm text-muted-ink tabular-nums md:block">{formatFileSize(asset.size)}</span>
                  <span className="hidden text-sm text-muted-ink md:block">{formatDate(asset.createdAt)}</span>
                  <AssetMenu asset={asset} {...common} />
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4 2xl:grid-cols-5">
          {assets.map((asset) => {
            const isSelected = selectedIds.has(asset.id);
            const isVideo = asset.type === "video";
            return (
              <div
                key={asset.id}
                draggable
                onDragStart={(e) => dragStart(asset, e)}
                onDragEnd={dragEnd}
                className={cn(
                  "group relative overflow-hidden rounded-xl border bg-card shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-lg motion-reduce:transition-none motion-reduce:hover:translate-y-0",
                  isSelected ? "border-brand ring-2 ring-brand/40" : "border-hairline hover:border-brand/40",
                  dragging?.has(asset.id) && "opacity-40"
                )}
              >
                <button
                  type="button"
                  onClick={(e) => (selecting ? toggleSelect(asset.id, e) : setLightboxAsset(asset))}
                  aria-label={selecting ? `Select ${asset.name}` : `Preview ${asset.name}`}
                  className="relative block aspect-[4/3] w-full cursor-pointer overflow-hidden bg-tint"
                >
                  <Thumb asset={asset} className="transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none" />
                  <span className={cn("absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-transparent transition-opacity", isSelected || selecting ? "opacity-100" : "opacity-0 group-hover:opacity-100")} />
                  <span className="absolute right-2 bottom-2 flex items-center gap-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[11px] font-medium text-white">
                    {isVideo ? <Film aria-hidden className="size-3" /> : <ImageIcon aria-hidden className="size-3" />} {isVideo ? "Video" : "Image"}
                  </span>
                  <GripVertical aria-hidden className="absolute top-1/2 left-1 size-4 -translate-y-1/2 text-white opacity-0 drop-shadow group-hover:opacity-80" />
                </button>

                <Checkbox
                  checked={isSelected}
                  onClick={(e) => toggleSelect(asset.id, e)}
                  label={`Select ${asset.name}`}
                  className={cn("absolute top-2.5 left-2.5 shadow-sm", !isSelected && "border-white bg-black/25 hover:bg-black/40")}
                />

                <button
                  type="button"
                  onClick={() => onInsertIntoPost?.(asset)}
                  className="absolute top-2 right-2 flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-white/95 px-2.5 text-xs font-semibold text-[#3b1a8a] shadow-md transition-opacity hover:bg-white focus-visible:opacity-100 lg:opacity-0 lg:group-hover:opacity-100"
                >
                  <Send aria-hidden className="size-3.5" /> Use
                </button>

                <div className="flex items-center gap-1 p-2.5 pl-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium" title={asset.name}>{asset.name}</p>
                    <p className="flex items-center gap-1 truncate text-xs text-muted-ink">
                      <Folder aria-hidden className="size-3 shrink-0" />
                      <span className="truncate">{folderLabel(asset.folder)}</span>
                      <span aria-hidden>·</span>
                      <span className="shrink-0 tabular-nums">{formatFileSize(asset.size)}</span>
                    </p>
                  </div>
                  <AssetMenu asset={asset} {...common} />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Preview */}
      <Dialog.Root open={Boolean(lightboxAsset)} onOpenChange={(open) => !open && setLightboxAsset(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[70] bg-[#080718]/80 backdrop-blur-sm" />
          {lightboxAsset && (
            <Dialog.Content aria-describedby={undefined} className="fixed top-1/2 left-1/2 z-[71] flex max-h-[90vh] w-[min(960px,94vw)] -translate-1/2 flex-col overflow-hidden rounded-2xl border border-white/10 bg-zinc-950 shadow-2xl">
              <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <Dialog.Title className="truncate !text-sm !font-medium !text-white">{lightboxAsset.name}</Dialog.Title>
                  <p className="truncate text-xs text-zinc-400">{folderLabel(lightboxAsset.folder)} · {formatFileSize(lightboxAsset.size)} · {formatDate(lightboxAsset.createdAt)}</p>
                </div>
                <button type="button" onClick={() => handleDownload(lightboxAsset)} className="hidden min-h-9 cursor-pointer items-center gap-2 rounded-lg px-3 text-sm text-zinc-300 hover:bg-white/10 hover:text-white sm:flex">
                  <Download aria-hidden className="size-4" /> Download
                </button>
                <button type="button" onClick={() => { onInsertIntoPost?.(lightboxAsset); setLightboxAsset(null); }} className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg bg-brand px-3 text-sm font-medium text-white hover:bg-brand-hover">
                  <Send aria-hidden className="size-4" /> Use in a post
                </button>
                <Dialog.Close aria-label="Close preview" className="grid size-9 cursor-pointer place-items-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-white"><X aria-hidden className="size-5" /></Dialog.Close>
              </div>
              <div className="flex min-h-0 flex-1 items-center justify-center bg-black/50 p-4">
                {lightboxAsset.type === "video" ? (
                  <video src={lightboxAsset.url} controls autoPlay className="max-h-[70vh] max-w-full rounded-lg" />
                ) : (
                  <img src={lightboxAsset.url} alt={lightboxAsset.name} className="max-h-[70vh] max-w-full rounded-lg object-contain" />
                )}
              </div>
            </Dialog.Content>
          )}
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
