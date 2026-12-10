"use client";

import { inWorkspace } from "@/lib/workspace-client";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { DropdownMenu } from "radix-ui";
import {
  ArrowDownUp, Check, Film, Folder, FolderMinus, FolderOpen, FolderPlus, Folders, Image as ImageIcon, Images, LayoutGrid, List,
  LoaderCircle, MoreHorizontal, PencilLine, RefreshCw, Search, SearchX, Sparkles, Trash2, UploadCloud, X,
} from "lucide-react";
import { toast } from "react-hot-toast";
import MediaGrid, { DRAG_TYPE, UNFILED, folderLabel } from "@/components/media/MediaGrid";
import MediaUploaderModal from "@/components/media/MediaUploaderModal";
import AiBulkCreator from "@/components/media/AiBulkCreator";
import ImageCropperModal from "@/components/media/ImageCropperModal";
import PostComposerModal from "@/components/composer/PostComposerModal";
import { DeleteFolderDialog, FolderNameDialog } from "@/components/media/FolderDialogs";
import { cn } from "@/lib/utils";
import { StatCard as Stat, StatGrid } from "@/components/layout/PageKit";

const SORT_OPTIONS = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "name_asc", label: "Name A–Z" },
  { value: "size_desc", label: "Largest first" },
];
const TYPES = [
  { value: "all", label: "All", Icon: Images },
  { value: "image", label: "Images", Icon: ImageIcon },
  { value: "video", label: "Videos", Icon: Film },
];
// The folder filter: "" is every file, "__unfiled" is files in no folder, anything else a folder name.
const ALL = "";
const LOOSE = "__unfiled";

const menu = "brand brand-themed z-[60] min-w-44 rounded-xl border border-hairline !bg-card p-1 shadow-xl";
const menuItem = "flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-sm outline-none select-none data-[highlighted]:bg-tint";
const control = "min-h-10 rounded-lg border border-hairline bg-card text-sm";
const ghostButton = "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-hairline bg-card px-3 text-sm font-medium hover:border-brand/40 hover:bg-tint";

async function send(path, method, body) {
  const res = await fetch(inWorkspace(path), { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const hasFiles = (e) => [...e.dataTransfer.types].includes("Files");
const hasMedia = (e) => [...e.dataTransfer.types].includes(DRAG_TYPE);

function FolderMenu({ folder, onRename, onDelete, active }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        aria-label={`Actions for folder ${folder.name}`}
        className={cn("grid size-7 shrink-0 cursor-pointer place-items-center rounded-md", active ? "text-white/90 hover:bg-white/20 data-[state=open]:bg-white/20" : "text-muted-ink hover:bg-tint-strong hover:text-foreground data-[state=open]:bg-tint-strong")}
      >
        <MoreHorizontal aria-hidden className="size-4" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4} className={menu}>
          <DropdownMenu.Item className={menuItem} onSelect={onRename}><PencilLine aria-hidden className="size-4 text-muted-ink" /> Rename</DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 h-px bg-hairline" />
          <DropdownMenu.Item className={cn(menuItem, "text-destructive")} onSelect={onDelete}><Trash2 aria-hidden className="size-4" /> Delete folder</DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** One folder in the sidebar. With `dropTo`, files dragged from the grid can be dropped on it. */
function FolderRow({ icon: Icon, label, count, active, onClick, children, hint, dropTo, dragging, onDropFiles }) {
  const [over, setOver] = useState(false);
  const droppable = dropTo !== undefined;
  return (
    <li
      onDragOver={droppable ? (e) => { if (!hasMedia(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; setOver(true); } : undefined}
      onDragLeave={droppable ? () => setOver(false) : undefined}
      onDrop={droppable ? (e) => { setOver(false); if (!hasMedia(e)) return; e.preventDefault(); onDropFiles(JSON.parse(e.dataTransfer.getData(DRAG_TYPE) || "[]"), dropTo); } : undefined}
      className={cn(
        "group flex items-center gap-1 rounded-lg pr-1.5 transition-colors",
        active ? "bg-brand text-white shadow-sm" : "hover:bg-tint",
        droppable && dragging && !active && "outline-1 outline-dashed outline-brand/40",
        over && "!bg-tint-strong outline-2 outline-solid outline-brand text-foreground"
      )}
    >
      <button type="button" onClick={onClick} aria-current={active ? "true" : undefined} title={hint} className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-lg pl-3 text-left text-sm">
        <Icon aria-hidden className={cn("size-4 shrink-0", active && !over ? "text-white" : "text-muted-ink")} />
        <span className={cn("truncate", active && "font-medium")}>{over ? "Move here" : label}</span>
      </button>
      <span className={cn("grid h-5 min-w-6 shrink-0 place-items-center rounded-full px-1.5 text-xs font-medium tabular-nums", active ? "bg-white/20 text-white" : "bg-tint text-muted-ink group-hover:bg-card")}>{count}</span>
      {children}
    </li>
  );
}

export default function MediaPage() {
  const [assets, setAssets] = useState([]);
  const [summary, setSummary] = useState({ folders: [], total: 0, unfiled: 0, images: 0, videos: 0 });
  const [active, setActive] = useState(ALL);
  const [activeType, setActiveType] = useState("all");
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState("newest");
  const [view, setView] = useState("grid");
  // Which filter the files on screen belong to; loading until it matches the current one.
  const [loadedKey, setLoadedKey] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [desktopDrop, setDesktopDrop] = useState(false);

  const [uploader, setUploader] = useState(null); // null, or { files: File[] }
  const [cropperTargetAsset, setCropperTargetAsset] = useState(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerInitialPost, setComposerInitialPost] = useState(null);
  // The AI creator stays mounted once opened, so a batch keeps running while it is hidden.
  const [aiMounted, setAiMounted] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiProgress, setAiProgress] = useState(null);
  const backToAi = useRef(false);
  // { mode: "create" } | { mode: "rename", folder } | { mode: "delete", folder }
  const [dialog, setDialog] = useState(null);
  const request = useRef(0);
  const searchBox = useRef(null);

  const folders = summary.folders;
  const activeFolder = active && active !== LOOSE ? folders.find((f) => f.name.toLowerCase() === active.toLowerCase()) : null;
  const key = `${active}|${activeType}|${searchQuery}`;
  const loaded = loadedKey !== null;

  const fetchMedia = useCallback(async () => {
    const id = ++request.current;
    try {
      const params = new URLSearchParams();
      if (active) params.set("folder", active);
      if (activeType !== "all") params.set("type", activeType);
      if (searchQuery) params.set("search", searchQuery);
      const res = await fetch(inWorkspace(`/media?${params.toString()}`));
      if (id !== request.current) return;
      if (!res.ok) throw new Error();
      const data = await res.json();
      setAssets(data.assets || []);
      setSummary({ folders: data.folders || [], total: data.total || 0, unfiled: data.unfiled || 0, images: data.images || 0, videos: data.videos || 0 });
    } catch {
      if (id === request.current) toast.error("Could not load your media. Please try again.");
    } finally {
      if (id === request.current) setLoadedKey(`${active}|${activeType}|${searchQuery}`);
    }
  }, [active, activeType, searchQuery]);

  useEffect(() => {
    const t = setTimeout(fetchMedia, 0);
    return () => clearTimeout(t);
  }, [fetchMedia]);

  useEffect(() => {
    const t = setTimeout(() => setSearchQuery(searchInput.trim()), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  // "/" jumps to search, like most libraries.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || /input|textarea|select/i.test(e.target.tagName) || e.target.isContentEditable) return;
      e.preventDefault();
      searchBox.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    await fetchMedia();
    setRefreshing(false);
  };

  const sortedAssets = [...assets].sort((a, b) => {
    if (sortBy === "newest") return new Date(b.createdAt) - new Date(a.createdAt);
    if (sortBy === "oldest") return new Date(a.createdAt) - new Date(b.createdAt);
    if (sortBy === "name_asc") return (a.name || "").localeCompare(b.name || "");
    if (sortBy === "size_desc") return (b.size || 0) - (a.size || 0);
    return 0;
  });

  const handleInsertIntoPost = (asset) => {
    setComposerInitialPost({ title: asset.name ? asset.name.replace(/\.[^/.]+$/, "") : "", mediaUrl: asset.url, description: "" });
    setComposerOpen(true);
  };

  const moveAssets = async (ids, folder) => {
    try {
      const data = await send("/media/move", "POST", { ids, folder });
      toast.success(`Moved ${plural(data.moved, "file")} to ${folderLabel(data.folder)}`);
      await fetchMedia();
      return true;
    } catch (err) {
      toast.error(err.message);
      return false;
    }
  };
  const createFolder = async (name) => {
    const data = await send("/media/folders", "POST", { name });
    toast.success(`Folder "${data.folder.name}" created`);
    setActive(data.folder.name);
    await fetchMedia();
  };
  const renameFolder = async (folder, newName) => {
    const data = await send("/media/folders", "PATCH", { name: folder.name, newName });
    toast.success(`Renamed to "${data.name}"`);
    if (activeFolder?.name === folder.name) setActive(data.name);
    else await fetchMedia();
  };
  const deleteFolder = async (folder, files) => {
    const data = await send("/media/folders", "DELETE", { name: folder.name, files });
    if (files === "delete") {
      toast.success(`Folder deleted with ${plural(data.deleted, "file")}`);
      if (data.kept) toast(`${plural(data.kept, "file")} used by a waiting post ${data.kept === 1 ? "was" : "were"} kept in Unfiled.`, { icon: "ℹ️" });
    } else toast.success(data.unfiled ? `Folder deleted. ${plural(data.unfiled, "file")} moved to Unfiled.` : "Folder deleted");
    if (activeFolder?.name === folder.name) setActive(ALL);
    else await fetchMedia();
  };

  const title = active === ALL ? "All files" : active === LOOSE ? "Unfiled" : activeFolder?.name ?? active;
  const filtering = Boolean(searchQuery) || activeType !== "all";
  const uploadTarget = active === ALL || active === LOOSE ? UNFILED : activeFolder?.name ?? UNFILED;
  const openUpload = (files = []) => setUploader({ files });
  const openAi = () => { setAiMounted(true); setAiOpen(true); };
  const aiButton = "inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-brand/40 bg-tint px-4 text-sm font-semibold text-brand-ink hover:border-brand hover:bg-tint-strong";
  const openFolderDialog = (mode, folder) => setDialog({ mode, folder });
  const clearFilters = () => { setSearchInput(""); setSearchQuery(""); setActiveType("all"); };
  const showAll = () => { setActive(ALL); clearFilters(); };

  const emptyState = () => {
    if (filtering) {
      return {
        icon: SearchX, title: "No files match", body: searchQuery ? `Nothing in ${title} matches "${searchQuery}".` : `There are no ${activeType === "image" ? "images" : "videos"} in ${title}.`,
        actions: <button type="button" onClick={clearFilters} className={ghostButton}><X aria-hidden className="size-4" /> Clear filters</button>,
      };
    }
    if (summary.total === 0) {
      return {
        icon: Images, title: "Your media library is empty", body: "Drop photos and short videos here, or upload them. Reuse them in any post, and keep campaigns and clients apart with folders.",
        actions: (
          <>
            <button type="button" onClick={() => openUpload()} className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover"><UploadCloud aria-hidden className="size-4" /> Upload files</button>
            <button type="button" onClick={openAi} className={aiButton}><Sparkles aria-hidden className="size-4" /> Create with AI</button>
            <button type="button" onClick={() => openFolderDialog("create")} className={cn(ghostButton, "min-h-10 px-4")}><FolderPlus aria-hidden className="size-4" /> New folder</button>
          </>
        ),
      };
    }
    return {
      icon: FolderOpen, title: active === LOOSE ? "Every file is in a folder" : `${title} is empty`,
      body: active === LOOSE ? "Files you upload without picking a folder show up here." : "Drop files here to upload them into this folder, or drag files from All files onto it in the folder list.",
      actions: (
        <>
          <button type="button" onClick={() => openUpload()} className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover"><UploadCloud aria-hidden className="size-4" /> Upload here</button>
          <button type="button" onClick={showAll} className={cn(ghostButton, "min-h-10 px-4")}>View all files</button>
        </>
      ),
    };
  };
  const empty = loaded && loadedKey === key && sortedAssets.length === 0 ? emptyState() : null;

  const sortLabel = SORT_OPTIONS.find((o) => o.value === sortBy)?.label;
  const rowDrop = { dragging: draggingFiles, onDropFiles: moveAssets };

  return (
    <>
      <div className="w-full space-y-5 p-4 sm:p-6 lg:p-8">
        {/* Overview */}
        <StatGrid>
          <Stat icon={Images} label="All files" value={summary.total} tone="brand" loading={!loaded} />
          <Stat icon={ImageIcon} label="Images" value={summary.images} tone="sky" loading={!loaded} />
          <Stat icon={Film} label="Videos" value={summary.videos} tone="pink" loading={!loaded} />
          <Stat icon={Folders} label="Folders" value={folders.length} tone="amber" loading={!loaded} />
        </StatGrid>

        <div className="grid items-start gap-5 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-6">
          {/* Folders */}
          <aside aria-label="Folders" className="rounded-2xl border border-hairline bg-card p-2 shadow-sm lg:sticky lg:top-4">
            <div className="flex min-h-11 items-center justify-between gap-2 pr-1 pl-3">
              <h2 className="!text-sm !font-semibold">Folders</h2>
              <button type="button" onClick={() => openFolderDialog("create")} className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-brand/30 bg-tint px-2.5 text-xs font-semibold text-brand-ink hover:border-brand">
                <FolderPlus aria-hidden className="size-3.5" /> New folder
              </button>
            </div>
            <ul className="grid gap-0.5 max-lg:max-h-72 max-lg:overflow-y-auto">
              <FolderRow icon={Images} label="All files" count={summary.total} active={active === ALL} onClick={() => setActive(ALL)} />
              <FolderRow icon={FolderMinus} label="Unfiled" count={summary.unfiled} active={active === LOOSE} onClick={() => setActive(LOOSE)} hint="Files that are in no folder" dropTo={UNFILED} {...rowDrop} />
              <li aria-hidden className="px-3 pt-3 pb-1 text-[11px] font-semibold tracking-wide text-muted-ink uppercase">Your folders</li>
              {folders.map((f) => (
                <FolderRow key={f.name} icon={activeFolder?.name === f.name ? FolderOpen : Folder} label={f.name} count={f.count} active={activeFolder?.name === f.name} onClick={() => setActive(f.name)} dropTo={f.name} {...rowDrop}>
                  <FolderMenu folder={f} active={activeFolder?.name === f.name} onRename={() => openFolderDialog("rename", f)} onDelete={() => openFolderDialog("delete", f)} />
                </FolderRow>
              ))}
              {loaded && folders.length === 0 && (
                <li>
                  <button type="button" onClick={() => openFolderDialog("create")} className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg border border-dashed border-brand/40 px-3 py-3 text-left text-xs text-muted-ink hover:bg-tint hover:text-brand-ink">
                    <FolderPlus aria-hidden className="size-4 shrink-0 text-brand-ink" /> No folders yet. Make one for a campaign or a client.
                  </button>
                </li>
              )}
            </ul>
            {draggingFiles && <p className="mx-1 mt-2 rounded-lg bg-tint px-3 py-2 text-xs font-medium text-brand-ink">Drop on a folder to move</p>}
          </aside>

          {/* Files */}
          <section
            aria-label={title}
            className="relative min-w-0 space-y-4"
            onDragEnter={(e) => hasFiles(e) && setDesktopDrop(true)}
            onDragOver={(e) => { if (hasFiles(e)) e.preventDefault(); }}
          >
            {/* Toolbar: every control is the same height. */}
            <div className="flex flex-col gap-2.5 rounded-2xl border border-hairline bg-card p-2 shadow-sm md:flex-row md:items-center">
              <div className="relative w-full min-w-0 md:w-64 xl:w-80">
                <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-ink" />
                <input
                  ref={searchBox}
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Escape" && setSearchInput("")}
                  placeholder="Search by name or tag"
                  aria-label="Search files"
                  className={cn(control, "w-full bg-background pr-16 pl-9 outline-none placeholder:text-muted-ink focus:border-brand focus:ring-2 focus:ring-brand/20")}
                />
                {searchInput ? (
                  <button type="button" onClick={() => setSearchInput("")} aria-label="Clear search" className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-muted-ink hover:bg-tint"><X aria-hidden className="size-4" /></button>
                ) : (
                  <kbd className="pointer-events-none absolute top-1/2 right-2.5 hidden -translate-y-1/2 rounded border border-hairline px-1.5 font-sans text-xs text-muted-ink sm:block">/</kbd>
                )}
              </div>
              <div className="flex flex-1 flex-wrap items-center gap-2">
                <div role="radiogroup" aria-label="File type" className="flex min-h-10 items-center gap-0.5 rounded-lg border border-hairline bg-background p-1">
                  {TYPES.map(({ value, label, Icon }) => (
                    <button key={value} type="button" role="radio" aria-checked={activeType === value} onClick={() => setActiveType(value)} className={cn("flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-sm", activeType === value ? "bg-brand font-medium text-white shadow-sm" : "text-muted-ink hover:bg-tint hover:text-foreground")}>
                      <Icon aria-hidden className="size-3.5" /> {label}
                    </button>
                  ))}
                </div>
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger className={cn(control, "flex cursor-pointer items-center gap-2 bg-background px-3 hover:border-brand/40 data-[state=open]:border-brand")}>
                    <ArrowDownUp aria-hidden className="size-4 text-muted-ink" /> <span className="whitespace-nowrap">{sortLabel}</span>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content align="end" sideOffset={6} className={menu}>
                      <DropdownMenu.Label className="px-2.5 py-1.5 text-xs font-medium text-muted-ink">Sort by</DropdownMenu.Label>
                      <DropdownMenu.RadioGroup value={sortBy} onValueChange={setSortBy}>
                        {SORT_OPTIONS.map((o) => (
                          <DropdownMenu.RadioItem key={o.value} value={o.value} className={menuItem}>
                            <span className="grid size-4 place-items-center"><DropdownMenu.ItemIndicator><Check aria-hidden className="size-4 text-brand-ink" /></DropdownMenu.ItemIndicator></span>
                            {o.label}
                          </DropdownMenu.RadioItem>
                        ))}
                      </DropdownMenu.RadioGroup>
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
                <div role="radiogroup" aria-label="View" className="flex min-h-10 items-center gap-0.5 rounded-lg border border-hairline bg-background p-1">
                  {[["grid", LayoutGrid, "Grid view"], ["list", List, "List view"]].map(([value, Icon, label]) => (
                    <button key={value} type="button" role="radio" aria-checked={view === value} aria-label={label} title={label} onClick={() => setView(value)} className={cn("grid size-8 cursor-pointer place-items-center rounded-md", view === value ? "bg-brand text-white shadow-sm" : "text-muted-ink hover:bg-tint hover:text-foreground")}>
                      <Icon aria-hidden className="size-4" />
                    </button>
                  ))}
                </div>
                <button type="button" onClick={refresh} disabled={refreshing} aria-label="Refresh" title="Refresh" className={cn(control, "grid w-10 cursor-pointer place-items-center bg-background text-muted-ink hover:text-foreground disabled:opacity-60")}>
                  <RefreshCw aria-hidden className={cn("size-4", refreshing && "animate-spin")} />
                </button>
                <button type="button" onClick={openAi} title="Make pictures and posts with AI" className={cn(aiButton, "ml-auto")}>
                  {aiProgress ? <><LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> AI {aiProgress.done}/{aiProgress.total}</> : <><Sparkles aria-hidden className="size-4" /> Create with AI</>}
                </button>
                <button type="button" onClick={() => openUpload()} title={`Upload into ${folderLabel(uploadTarget)}`} className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-white shadow-sm shadow-brand/30 hover:bg-brand-hover">
                  <UploadCloud aria-hidden className="size-4" /> Upload
                </button>
              </div>
            </div>

            {filtering && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted-ink">Showing</span>
                {activeType !== "all" && <button type="button" onClick={() => setActiveType("all")} className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-tint-strong px-2.5 py-1 text-xs font-medium text-brand-ink hover:bg-tint">{activeType === "image" ? "Images" : "Videos"} <X aria-hidden className="size-3" /></button>}
                {searchQuery && <button type="button" onClick={() => setSearchInput("")} className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-tint-strong px-2.5 py-1 text-xs font-medium text-brand-ink hover:bg-tint">“{searchQuery}” <X aria-hidden className="size-3" /></button>}
                <button type="button" onClick={clearFilters} className="cursor-pointer text-xs text-muted-ink underline-offset-2 hover:text-foreground hover:underline">Clear all</button>
              </div>
            )}

            {empty ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-hairline bg-card px-6 py-16 text-center">
                <span aria-hidden className="grid size-16 place-items-center rounded-2xl bg-tint-strong text-brand-ink"><empty.icon className="size-7" /></span>
                <h3 className="mt-4 !text-lg !font-semibold">{empty.title}</h3>
                <p className="mt-1.5 max-w-md text-sm text-muted-ink">{empty.body}</p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">{empty.actions}</div>
              </div>
            ) : (
              <MediaGrid
                assets={sortedAssets}
                loading={!loaded}
                dimmed={loaded && loadedKey !== key}
                view={view}
                folders={folders}
                onInsertIntoPost={handleInsertIntoPost}
                onOpenCropper={setCropperTargetAsset}
                onChanged={fetchMedia}
                onMove={moveAssets}
                onDragChange={setDraggingFiles}
              />
            )}

            {/* Files dragged in from the computer. */}
            {desktopDrop && (
              <div
                className="absolute inset-0 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-brand bg-tint/90 backdrop-blur-sm"
                onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }}
                onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDesktopDrop(false); }}
                onDrop={(e) => { e.preventDefault(); setDesktopDrop(false); const files = [...e.dataTransfer.files]; if (files.length) openUpload(files); }}
              >
                <div className="pointer-events-none text-center">
                  <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-brand text-white shadow-lg"><UploadCloud aria-hidden className="size-7" /></span>
                  <p className="mt-3 text-base font-semibold text-brand-ink">Drop to upload</p>
                  <p className="text-sm text-muted-ink">into {folderLabel(uploadTarget)}</p>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>

      <FolderNameDialog
        open={dialog?.mode === "create" || dialog?.mode === "rename"}
        onOpenChange={(open) => !open && setDialog(null)}
        folder={dialog?.mode === "rename" ? dialog.folder : null}
        folders={folders}
        onSave={(name) => (dialog?.mode === "rename" ? renameFolder(dialog.folder, name) : createFolder(name))}
      />
      <DeleteFolderDialog
        open={dialog?.mode === "delete"}
        onOpenChange={(open) => !open && setDialog(null)}
        folder={dialog?.mode === "delete" ? dialog.folder : null}
        onDelete={(files) => deleteFolder(dialog.folder, files)}
      />

      {/* Mounted only while open, so it starts in the folder that is open now. */}
      {uploader && (
        <MediaUploaderModal
          isOpen
          onClose={() => setUploader(null)}
          existingFolders={folders.map((f) => f.name)}
          currentFolder={uploadTarget}
          initialFiles={uploader.files}
          onUploadComplete={fetchMedia}
        />
      )}

      {cropperTargetAsset && (
        <ImageCropperModal
          isOpen
          onClose={() => setCropperTargetAsset(null)}
          imageUrl={cropperTargetAsset.url}
          imageName={cropperTargetAsset.name}
          onSavedToLibrary={() => {
            fetchMedia();
            toast.success("Cropped copy added to the library");
          }}
          onApplyToComposer={(croppedUrl) => handleInsertIntoPost({ name: `Cropped_${cropperTargetAsset.name}`, url: croppedUrl })}
        />
      )}

      {aiMounted && (
        <AiBulkCreator
          open={aiOpen}
          onOpenChange={setAiOpen}
          onProgress={setAiProgress}
          folders={folders}
          currentFolder={activeFolder?.name ?? ""}
          onChanged={fetchMedia}
          onUseInPost={(post) => {
            backToAi.current = true;
            setAiOpen(false);
            setComposerInitialPost(post);
            setComposerOpen(true);
          }}
        />
      )}

      <PostComposerModal
        isOpen={composerOpen}
        onClose={() => {
          setComposerOpen(false);
          if (backToAi.current) {
            backToAi.current = false;
            setAiOpen(true);
          }
        }}
        initialPost={composerInitialPost}
        onPostSaved={() => {
          fetchMedia();
          toast.success("Post scheduled!");
        }}
      />
    </>
  );
}
