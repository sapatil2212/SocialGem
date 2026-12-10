"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import { Dialog } from "radix-ui";
import { CircleAlert, FolderOpen, ImagePlus, Images, LayoutTemplate, LoaderCircle, Palette, Plus, Sparkles, Trash2, Upload, Wand2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { askConfirm } from "@/components/ui/confirm";
import { cn } from "@/lib/utils";
import { inWorkspace } from "@/lib/workspace-client";
import { FORMATS, type FormatKey } from "@/server/creative/formats";
import { LANGUAGES } from "@/server/creative/schema";
import PostComposerModal from "@/components/composer/PostComposerModal";
import { api, newKey, uploadPicture, type BrandKit, type ProjectDetail, type ProjectSummary } from "./api";
import ProjectView from "./ProjectView";
import DesignerChat from "./DesignerChat";
import BatchView from "./BatchView";

// The Design studio: describe a design, approve its words, then edit the result layer by layer.

const field = "w-full rounded-lg border border-hairline bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-brand focus:ring-2 focus:ring-brand/15";
const card = "rounded-2xl border border-hairline bg-card p-4 shadow-sm sm:p-5";
const Spinner = ({ className }: { className?: string }) => <LoaderCircle aria-hidden className={cn("animate-spin motion-reduce:animate-none", className)} />;
const ROLES = [
  ["product", "Product (kept exactly)"],
  ["logo", "Logo (kept exactly)"],
  ["image", "Photo to show (kept exactly)"],
  ["reference_style", "Style inspiration only"],
  ["reference_layout", "Layout inspiration only"],
] as const;
const STARTERS = [
  "A premium Instagram post for our Ayurvedic hair oil, with herbs and green leaves, in Marathi",
  "Diwali greetings from our shop, warm and festive, in Hindi",
  "Weekend offer: 20% off all haircuts, bright and cheerful",
  "3 tips for healthy skin in winter, clean and simple",
];
const TABS = [["chat", "Create with AI", Sparkles], ["new", "Exact text layers", LayoutTemplate], ["designs", "My designs", FolderOpen], ["brand", "Brand kit", Palette]] as const;
type Tab = (typeof TABS)[number][0];

export default function DesignStudio() {
  const [tab, setTab] = useState<Tab>("chat");
  // A layer design (or the layer editor of a chat design) fills the page; a chat lives in its tab.
  const [openId, setOpenId] = useState<string | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);
  // Several designs made together; one of them may be open in the chat.
  const [batchKey, setBatchKey] = useState<string | null>(null);
  const [prefill, setPrefill] = useState("");
  const [post, setPost] = useState<{ mediaUrl: string; description: string; title: string } | null>(null);

  // ?d=<id> opens a design, so a link or a refresh lands in the same place.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const id = query.get("d");
    const set = query.get("b");
    if (set) Promise.resolve().then(() => setBatchKey(set));
    if (id) void show(id);
  }, []);
  const openBatch = (key: string | null) => {
    setBatchKey(key);
    setChatId(null);
    setOpenId(null);
    setTab("chat");
    const url = new URL(window.location.href);
    url.searchParams.delete("d");
    if (key) url.searchParams.set("b", key);
    else url.searchParams.delete("b");
    window.history.replaceState(null, "", url);
  };
  const remember = (id: string | null) => {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("d", id);
    else url.searchParams.delete("d");
    window.history.replaceState(null, "", url);
  };
  const open = (id: string | null) => {
    setOpenId(id);
    remember(id);
  };
  const openChat = (id: string | null) => {
    setChatId(id);
    setOpenId(null);
    setTab("chat");
    remember(id);
  };
  /** Opens a design the way it was made. */
  async function show(id: string) {
    const detail = await api<ProjectDetail>("GET", `/${id}`).catch(() => null);
    if (detail?.mode === "chat") openChat(id);
    else if (detail) open(id);
    else remember(null);
  }

  return (
    <div className="w-full space-y-5 p-4 sm:p-6 lg:p-8">
      {openId ? (
        <ProjectView key={openId} id={openId} onBack={() => (chatId === openId ? openChat(openId) : (open(null), setTab("designs")))} onRestart={(request) => (open(null), setPrefill(request), setTab("new"))} onUseInPost={setPost} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="flex items-center gap-2 !text-xl !tracking-tight"><Sparkles aria-hidden className="size-5 text-brand-ink" /> Design studio</h1>
              <p className="mt-1 text-sm text-muted-ink">{tab === "new" ? "For designs where every character must be exact: you approve the words first and they are typeset by the app." : "Talk to your AI designer. It paints the whole design, adds your real logo and product, and checks the result."}</p>
            </div>
            <div role="tablist" aria-label="Design studio" className="flex gap-0.5 rounded-lg border border-hairline bg-card p-1">
              {TABS.map(([key, label, Icon]) => (
                <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={cn("flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-3 text-sm", tab === key ? "bg-brand font-medium text-white shadow-sm" : "text-muted-ink hover:bg-tint hover:text-foreground")}>
                  <Icon aria-hidden className="size-4" /> {label}
                </button>
              ))}
            </div>
          </div>
          {tab === "chat" && batchKey && !chatId && <BatchView key={batchKey} batchKey={batchKey} onOpen={(id) => (setChatId(id), remember(id))} onNew={() => openBatch(null)} onUseInPost={setPost} />}
          {tab === "chat" && !(batchKey && !chatId) && (
            <DesignerChat
              projectId={chatId}
              onProject={(id) => {
                if (!id) return openBatch(null);
                setChatId(id);
                remember(id);
              }}
              onBatch={openBatch}
              onBackToSet={batchKey && chatId ? () => (setChatId(null), remember(null)) : undefined}
              onEditLayers={open}
              onUseInPost={setPost}
            />
          )}
          {tab === "new" && <CreateForm key={prefill} initial={prefill} onStarted={open} onBrandKit={() => setTab("brand")} />}
          {tab === "designs" && <Designs onOpen={(id) => (setBatchKey(null), void show(id))} onNew={() => openBatch(null)} />}
          {tab === "brand" && <BrandKitView />}
        </>
      )}
      <PostComposerModal isOpen={Boolean(post)} onClose={() => setPost(null)} initialPost={post as never} onPostSaved={() => toast.success("Post saved")} />
    </div>
  );
}

// ---------- New design ----------

type Attached = { mediaId: string; url: string; name: string; role: (typeof ROLES)[number][0] };

function CreateForm({ initial, onStarted, onBrandKit }: { initial: string; onStarted: (id: string) => void; onBrandKit: () => void }) {
  const [request, setRequest] = useState(initial);
  const [format, setFormat] = useState<FormatKey>("ig_portrait");
  const [size, setSize] = useState({ width: 1080, height: 1080 });
  const [language, setLanguage] = useState("");
  const [variations, setVariations] = useState(2);
  const [attached, setAttached] = useState<Attached[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [kit, setKit] = useState<BrandKit | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const key = useRef(newKey());

  useEffect(() => {
    api<BrandKit>("GET", "/brand-kit").then(setKit).catch(() => {});
  }, []);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    try {
      for (const file of [...files].slice(0, 8 - attached.length)) {
        const m = await uploadPicture(file, "Design uploads");
        setAttached((a) => [...a, { mediaId: m.id, url: m.url, name: m.name, role: a.some((x) => x.role === "product") ? "reference_style" : "product" }]);
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const start = async () => {
    setError("");
    setBusy(true);
    try {
      const body = {
        request, format, variations, requestKey: key.current,
        ...(language ? { language } : {}),
        ...(format === "custom" ? size : {}),
        assets: attached.map((a) => ({ mediaId: a.mediaId, role: a.role, name: a.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 120) })),
      };
      const { project } = await api<{ project: { id: string } }>("POST", "", body);
      key.current = newKey();
      onStarted(project.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const logo = kit?.files.find((f) => f.kind === "logo");
  const products = kit?.files.filter((f) => f.kind === "product") ?? [];
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className={cn(card, "space-y-5")}>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium">What should we design?</span>
          <textarea value={request} onChange={(e) => setRequest(e.target.value)} rows={4} maxLength={3000} autoFocus placeholder="e.g. A premium promotional post for our Ayurvedic oil. Show the bottle with herbs and green leaves. Use Marathi. Headline “शुद्धतेची खात्री”." className={cn(field, "resize-y leading-relaxed")} />
        </label>
        <div className="flex flex-wrap gap-1.5">
          {STARTERS.map((s) => <button key={s} type="button" onClick={() => setRequest(s)} className="cursor-pointer rounded-full border border-hairline px-3 py-1.5 text-xs text-muted-ink hover:border-brand/40 hover:text-foreground">{s}</button>)}
        </div>

        <div>
          <span className="mb-1.5 block text-sm font-medium">Size</span>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Size">
            {(Object.keys(FORMATS) as FormatKey[]).map((f) => (
              <button key={f} type="button" role="radio" aria-checked={format === f} onClick={() => setFormat(f)} className={cn("min-h-9 cursor-pointer rounded-lg border px-3 text-sm", format === f ? "border-brand bg-tint font-medium" : "border-hairline hover:border-brand/40")}>
                {FORMATS[f].label}{f !== "custom" && <span className="ml-1.5 text-xs text-muted-ink">{FORMATS[f].width}×{FORMATS[f].height}</span>}
              </button>
            ))}
          </div>
          {format === "custom" && (
            <div className="mt-2 flex items-center gap-2 text-sm">
              <input type="number" min={320} max={4096} value={size.width} onChange={(e) => setSize((s) => ({ ...s, width: e.target.valueAsNumber || 0 }))} aria-label="Width in pixels" className={cn(field, "w-28")} /> ×
              <input type="number" min={320} max={4096} value={size.height} onChange={(e) => setSize((s) => ({ ...s, height: e.target.valueAsNumber || 0 }))} aria-label="Height in pixels" className={cn(field, "w-28")} /> pixels
            </div>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">Language of the words</span>
            <select value={language} onChange={(e) => setLanguage(e.target.value)} className={field}>
              <option value="">As my request says (English if not said)</option>
              {Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <div>
            <span className="mb-1.5 block text-sm font-medium">How many designs to compare</span>
            <div className="flex gap-1" role="radiogroup" aria-label="How many designs">
              {[1, 2, 3, 4].map((n) => <button key={n} type="button" role="radio" aria-checked={variations === n} onClick={() => setVariations(n)} className={cn("min-h-10 min-w-11 cursor-pointer rounded-lg border text-sm tabular-nums", variations === n ? "border-brand bg-brand font-semibold text-white" : "border-hairline hover:border-brand/40")}>{n}</button>)}
            </div>
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-sm font-medium">Pictures for this design <span className="font-normal text-muted-ink">(optional)</span></span>
          <ul className="space-y-2">
            {attached.map((a, i) => (
              <li key={a.mediaId} className="flex items-center gap-3 rounded-lg border border-hairline p-2">
                <img src={a.url} alt="" className="size-12 rounded border border-hairline bg-white object-contain" />
                <span className="min-w-0 flex-1 truncate text-sm">{a.name}</span>
                <select value={a.role} onChange={(e) => setAttached((list) => list.map((x, j) => (j === i ? { ...x, role: e.target.value as Attached["role"] } : x)))} aria-label={`What ${a.name} is for`} className={cn(field, "w-auto py-1.5")}>
                  {ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <button type="button" aria-label={`Remove ${a.name}`} onClick={() => setAttached((list) => list.filter((_, j) => j !== i))} className="grid size-8 cursor-pointer place-items-center rounded text-muted-ink hover:bg-tint"><X aria-hidden className="size-4" /></button>
              </li>
            ))}
          </ul>
          <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
          <Button type="button" variant="outline" className="mt-2" onClick={() => fileInput.current?.click()} disabled={uploading || attached.length >= 8}>{uploading ? <Spinner /> : <ImagePlus aria-hidden />} Add a picture</Button>
          <p className="mt-1.5 text-xs text-muted-ink">Products, logos and photos are placed exactly as they are, never redrawn. Inspiration pictures only guide the look.</p>
        </div>

        {error && <p role="alert" className="flex gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"><CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" /> {error}</p>}
        <Button size="lg" onClick={start} disabled={busy || request.trim().length < 3}>{busy ? <Spinner /> : <Wand2 aria-hidden />} Write the words</Button>
      </div>

      <aside className={cn(card, "space-y-3 lg:self-start")}>
        <p className="text-sm font-semibold">From your brand kit</p>
        {!kit ? <p className="flex items-center gap-2 text-sm text-muted-ink"><Spinner className="size-4" /> Loading…</p> : (
          <>
            <div className="flex items-center gap-3">
              <span className="grid size-12 place-items-center rounded-lg border border-hairline bg-white">{logo ? <img src={logo.url} alt="Your logo" className="max-h-10 max-w-10 object-contain" /> : <ImagePlus aria-hidden className="size-5 text-muted-ink" />}</span>
              <p className="text-sm">{logo ? "Your logo is added to every design." : "No logo yet."}</p>
            </div>
            <p className="text-sm text-muted-ink">{products.length ? `${products.length} product ${products.length === 1 ? "photo" : "photos"} ready to use.` : "No product photos yet."} {kit.colors.length ? `${kit.colors.length} brand colours.` : ""}</p>
            {!kit.contact.phone && !kit.contact.website && !kit.contact.email && <p className="text-sm text-muted-ink">Add your phone or website to show them on offers.</p>}
            <Button variant="outline" onClick={onBrandKit}><Palette aria-hidden /> Open brand kit</Button>
          </>
        )}
      </aside>
    </div>
  );
}

// ---------- My designs ----------

function Designs({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) {
  const [list, setList] = useState<ProjectSummary[] | null>(null);
  const load = useCallback(() => api<{ projects: ProjectSummary[] }>("GET", "").then((d) => setList(d.projects)).catch((e) => toast.error(e.message)), []);
  useEffect(() => {
    void load();
  }, [load]);
  const remove = async (p: ProjectSummary) => {
    if (!(await askConfirm({ title: `Delete “${p.title}”?`, body: "Its versions go too. Pictures already saved to your media library stay.", confirmLabel: "Delete", tone: "danger" }))) return;
    await api<ProjectDetail>("DELETE", `/${p.id}`).catch((e) => toast.error(e.message));
    await load();
  };
  if (!list) return <p role="status" className="flex items-center gap-2 text-sm text-muted-ink"><Spinner className="size-4" /> Loading your designs…</p>;
  if (!list.length)
    return (
      <div className="grid place-items-center rounded-2xl border-2 border-dashed border-hairline bg-card px-6 py-16 text-center">
        <LayoutTemplate aria-hidden className="size-8 text-brand-ink" />
        <p className="mt-3 font-medium">No designs yet</p>
        <Button className="mt-4" onClick={onNew}><Plus aria-hidden /> New design</Button>
      </div>
    );
  return (
    <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {list.map((p) => (
        <li key={p.id} className="group relative overflow-hidden rounded-xl border border-hairline bg-card">
          <button type="button" onClick={() => onOpen(p.id)} className="block w-full cursor-pointer text-left">
            <span className="grid aspect-[4/5] place-items-center bg-tint">{p.coverUrl ? <img src={p.coverUrl} alt="" className="size-full object-cover" /> : <span className="text-xs text-muted-ink">{p.status === "failed" ? "Not made" : "In progress"}</span>}</span>
            <span className="block truncate px-3 pt-2 text-sm font-medium">{p.title}</span>
            <span className="block px-3 pb-2 text-xs text-muted-ink">{p.width}×{p.height} · {{ chat: "In conversation", briefing: "Writing", question: "Has a question", content: "Words to check", designing: "Designing", ready: "Ready", failed: "Failed" }[p.status] ?? p.status}</span>
          </button>
          <button type="button" aria-label={`Delete ${p.title}`} onClick={() => remove(p)} className="absolute top-2 right-2 grid size-8 cursor-pointer place-items-center rounded-lg bg-black/50 text-white opacity-0 group-hover:opacity-100 focus:opacity-100"><Trash2 aria-hidden className="size-4" /></button>
        </li>
      ))}
    </ul>
  );
}

// ---------- Brand kit ----------

function BrandKitView() {
  const [kit, setKit] = useState<BrandKit | null>(null);
  const [contact, setContact] = useState<BrandKit["contact"] | null>(null);
  const [busy, setBusy] = useState("");
  const inputs = { logo: useRef<HTMLInputElement>(null), product: useRef<HTMLInputElement>(null) };
  const [dropOn, setDropOn] = useState<"logo" | "product" | null>(null);
  const [picking, setPicking] = useState<"logo" | "product" | null>(null);

  useEffect(() => {
    api<BrandKit>("GET", "/brand-kit").then((k) => (setKit(k), setContact(k.contact))).catch((e) => toast.error(e.message));
  }, []);

  const add = async (kind: "logo" | "product", files: FileList | null) => {
    if (!files?.length) return;
    setBusy(kind);
    try {
      for (const file of [...files].slice(0, 6)) {
        const m = await uploadPicture(file, "Brand kit");
        setKit(await api<BrandKit>("POST", "/brand-kit/files", { mediaId: m.id, kind, name: file.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 120) || kind }));
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const pick = async (kind: "logo" | "product", m: { id: string; name: string }) => {
    setPicking(null);
    setBusy(kind);
    try {
      setKit(await api<BrandKit>("POST", "/brand-kit/files", { mediaId: m.id, kind, name: m.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 120) || kind }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const remove = async (id: string) => setKit(await api<BrandKit>("DELETE", `/brand-kit/files/${id}`).catch((e) => (toast.error(e.message), kit)));
  const saveContact = async () => {
    setBusy("contact");
    try {
      setKit(await api<BrandKit>("PUT", "/brand-kit", contact));
      toast.success("Contact details saved");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  if (!kit || !contact) return <p role="status" className="flex items-center gap-2 text-sm text-muted-ink"><Spinner className="size-4" /> Loading your brand kit…</p>;
  const files = (kind: string) => kit.files.filter((f) => f.kind === kind);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {(["logo", "product"] as const).map((kind) => (
        <section
          key={kind}
          className={cn(card, dropOn === kind && "ring-2 ring-brand")}
          onDragOver={(e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); setDropOn(kind); } }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropOn(null); }}
          onDrop={(e) => { e.preventDefault(); setDropOn(null); void add(kind, e.dataTransfer.files); }}
        >
          <h2 className="!text-base">{kind === "logo" ? "Logo" : "Product photos"}</h2>
          <p className="mt-1 text-sm text-muted-ink">{kind === "logo" ? "Placed on your designs exactly as uploaded. A PNG with a clear background works best." : "Shown exactly as they are. Cut-out PNGs sit naturally in the scene; other photos go on a clean card."}</p>
          <input ref={inputs[kind]} type="file" accept="image/png,image/jpeg,image/webp" multiple={kind === "product"} hidden onChange={(e) => { void add(kind, e.target.files); e.target.value = ""; }} />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={() => inputs[kind].current?.click()} disabled={Boolean(busy)}>{busy === kind ? <Spinner /> : <Upload aria-hidden />} Upload from computer</Button>
            <Button variant="outline" onClick={() => setPicking(kind)} disabled={Boolean(busy)}><Images aria-hidden /> Choose from media library</Button>
          </div>
          <ul className="mt-4 grid grid-cols-3 gap-3">
            {files(kind).map((f) => (
              <li key={f.id} className="group relative rounded-lg border border-hairline bg-[repeating-conic-gradient(#eee_0_25%,#fff_0_50%)] bg-[length:14px_14px] p-2">
                <img src={f.url} alt={f.name} className="mx-auto h-20 w-full object-contain" />
                <p className="mt-1 truncate text-xs">{f.name}</p>
                <button type="button" aria-label={`Remove ${f.name}`} onClick={() => remove(f.id)} className="absolute top-1 right-1 grid size-7 cursor-pointer place-items-center rounded bg-black/50 text-white opacity-0 group-hover:opacity-100 focus:opacity-100"><Trash2 aria-hidden className="size-3.5" /></button>
              </li>
            ))}
            {!files(kind).length && (
              <li className="col-span-3">
                <button type="button" onClick={() => inputs[kind].current?.click()} disabled={Boolean(busy)} className="flex w-full cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed border-hairline p-6 text-center text-sm text-muted-ink hover:border-brand/50 hover:text-foreground">
                  <ImagePlus aria-hidden className="size-6 text-brand-ink" />
                  <span><span className="font-medium text-brand-ink">Upload {kind === "logo" ? "your logo" : "product photos"}</span> from your computer, or drop {kind === "logo" ? "it" : "them"} here</span>
                  <span className="text-xs">PNG, JPG or WebP, up to 10 MB</span>
                </button>
              </li>
            )}
          </ul>
        </section>
      ))}
      <section className={card}>
        <h2 className="!text-base">Contact details</h2>
        <p className="mt-1 text-sm text-muted-ink">The only phone numbers and web addresses a design may show. Nothing else is ever printed.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {([["phone", "Phone"], ["whatsapp", "WhatsApp"], ["email", "Email"], ["website", "Website"]] as const).map(([k, l]) => (
            <label key={k} className="block"><span className="mb-1 block text-sm font-medium">{l}</span><input value={contact[k]} onChange={(e) => setContact({ ...contact, [k]: e.target.value })} maxLength={k === "email" ? 120 : k === "website" ? 200 : 40} className={field} /></label>
          ))}
          <label className="block sm:col-span-2"><span className="mb-1 block text-sm font-medium">Address</span><input value={contact.address} onChange={(e) => setContact({ ...contact, address: e.target.value })} maxLength={200} className={field} /></label>
        </div>
        <Button className="mt-4" onClick={saveContact} disabled={Boolean(busy)}>{busy === "contact" ? <Spinner /> : null} Save contact details</Button>
      </section>
      <section className={card}>
        <h2 className="!text-base">Colours, voice and facts</h2>
        <p className="mt-1 text-sm text-muted-ink">Written from your website in the AI studio. Designs use your colours and only the facts you approved.</p>
        {kit.colors.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{kit.colors.map((c) => <span key={c.hex} className="inline-flex items-center gap-2 rounded-full border border-hairline px-2.5 py-1 text-xs"><span className="size-4 rounded-full border border-hairline" style={{ background: c.hex }} /> {c.name}</span>)}</div>}
        <Button asChild variant="outline" className="mt-4"><Link href="/studio">{kit.hasGuidelines ? (kit.approved ? "Edit in AI studio" : "Review in AI studio") : "Create in AI studio"}</Link></Button>
      </section>
      {picking && <LibraryPicker title={picking === "logo" ? "Choose your logo" : "Choose a product photo"} onClose={() => setPicking(null)} onPick={(m) => pick(picking, m)} />}
    </div>
  );
}

// ---------- Picking a picture already in the media library ----------

type LibraryItem = { id: string; name: string; url: string; type: string; folder: string };

function LibraryPicker({ title, onClose, onPick }: { title: string; onClose: () => void; onPick: (m: LibraryItem) => void }) {
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [search, setSearch] = useState("");
  useEffect(() => {
    fetch(inWorkspace("/media?type=image"))
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setItems((d.assets ?? []).filter((a: LibraryItem) => !/\.gif(\?|$)/i.test(a.url))))
      .catch(() => (toast.error("Could not load your media library."), setItems([])));
  }, []);
  const shown = (items ?? []).filter((m) => !search || m.name.toLowerCase().includes(search.toLowerCase()));
  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-[#080718]/55 backdrop-blur-sm" />
        <Dialog.Content className="brand brand-themed fixed top-1/2 left-1/2 z-[91] flex max-h-[85dvh] w-[min(760px,calc(100vw-2rem))] -translate-1/2 flex-col rounded-2xl border border-hairline !bg-card p-5 shadow-2xl">
          <div className="flex items-center justify-between gap-3">
            <Dialog.Title className="!text-base">{title}</Dialog.Title>
            <Dialog.Close aria-label="Close" className="grid size-8 cursor-pointer place-items-center rounded-lg text-muted-ink hover:bg-tint"><X aria-hidden className="size-4" /></Dialog.Close>
          </div>
          <Dialog.Description className="mt-1 text-sm text-muted-ink">Pictures in your media library. It is used exactly as it is.</Dialog.Description>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name" aria-label="Search pictures" className={cn(field, "mt-3")} />
          <div className="mt-3 min-h-40 flex-1 overflow-y-auto">
            {!items ? (
              <p role="status" className="flex items-center gap-2 text-sm text-muted-ink"><Spinner className="size-4" /> Loading…</p>
            ) : !shown.length ? (
              <p className="py-10 text-center text-sm text-muted-ink">{items.length ? "No pictures match." : "Your media library has no pictures yet. Upload one from your computer instead."}</p>
            ) : (
              <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                {shown.map((m) => (
                  <li key={m.id}>
                    <button type="button" onClick={() => onPick(m)} className="w-full cursor-pointer rounded-lg border border-hairline bg-[repeating-conic-gradient(#eee_0_25%,#fff_0_50%)] bg-[length:14px_14px] p-2 text-left hover:border-brand">
                      <img src={m.url} alt="" className="mx-auto h-24 w-full object-contain" />
                      <span className="mt-1 block truncate text-xs">{m.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
