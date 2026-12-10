"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import toast from "react-hot-toast";
import {
  AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowUp, CircleAlert, CircleCheck, Download, Eye, EyeOff, Image as ImageIcon, LoaderCircle, Lock, PenSquare, Redo2, Shapes, Sparkles, Square, Type, Undo2, Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { FONT_FAMILIES, type DesignSpec, type Layer } from "@/server/creative/schema";
import { api, type ProjectDetail } from "./api";

// The layer editor. The picture is always the server's render (the same renderer as the export),
// so what you see is exactly what you get; the boxes over it are for choosing and moving layers.

const WEIGHTS = [[400, "Regular"], [500, "Medium"], [600, "Semi-bold"], [700, "Bold"], [800, "Extra-bold"]] as const;
const ICONS: Record<Layer["type"], typeof Type> = { text: Type, image: ImageIcon, product: ImageIcon, logo: Sparkles, background: Square, shape: Shapes, icon: Shapes, decoration: Shapes };
const field = "w-full rounded-lg border border-hairline bg-background px-2.5 py-1.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/15";
const label = "mb-1 block text-xs font-medium text-muted-ink";
const Spinner = ({ className }: { className?: string }) => <LoaderCircle aria-hidden className={cn("animate-spin motion-reduce:animate-none", className)} />;

const layerName = (l: Layer) => (l.type === "text" ? l.text.split("\n")[0].slice(0, 32) || l.role : l.name || l.type);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

type Props = { detail: ProjectDetail; onChange: (d: ProjectDetail) => void; onUseInPost: (post: { mediaUrl: string; description: string; title: string }) => void };

export default function Editor({ detail, onChange, onUseInPost }: Props) {
  const current = detail.current!;
  const saved = current.spec;
  const [draft, setDraft] = useState<DesignSpec>(() => structuredClone(saved));
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [box, setBox] = useState({ w: 600, h: 600 });
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; x: number; y: number; lx: number; ly: number } | null>(null);

  // A new version from the server replaces the draft.
  const [seen, setSeen] = useState(current.id);
  if (seen !== current.id) {
    setSeen(current.id);
    setDraft(structuredClone(saved));
  }

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: Math.max(320, Math.min(window.innerHeight * 0.72, 900)) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const k = Math.min(box.w / draft.width, box.h / draft.height);
  const dirty = !same(draft, saved);
  const layer = draft.layers.find((l) => l.id === selected) ?? null;
  const ordered = useMemo(() => [...draft.layers].sort((a, b) => b.z - a.z), [draft.layers]);
  const openIssues = (current.qa?.issues ?? []).filter((i) => !i.fixed);
  const fixedCount = (current.qa?.issues ?? []).filter((i) => i.fixed).length;

  const update = (id: string, change: Partial<Layer>) => setDraft((d) => ({ ...d, layers: d.layers.map((l) => (l.id === id ? ({ ...l, ...change } as Layer) : l)) }));

  const apply = async () => {
    setBusy("apply");
    try {
      onChange(await api<ProjectDetail>("PATCH", `/${detail.project.id}/spec`, { baseRevisionId: current.id, spec: draft }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const history = async (to: "undo" | "redo") => {
    setBusy(to);
    try {
      onChange(await api<ProjectDetail>("POST", `/${detail.project.id}/history`, { to }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const exportAs = async (scale: 1 | 2, format: "jpeg" | "png", then: "download" | "library" | "post") => {
    setBusy(`export-${then}-${scale}-${format}`);
    try {
      const out = await api<{ url: string; caption: string; width: number; height: number }>("POST", `/${detail.project.id}/export`, { revisionId: current.id, scale, format });
      if (then === "download") {
        const a = document.createElement("a");
        a.href = out.url;
        a.download = `${detail.project.title.replace(/[^\p{L}\p{N} _-]/gu, "").slice(0, 60) || "design"}-${out.width}x${out.height}.${format === "png" ? "png" : "jpg"}`;
        document.body.append(a);
        a.click();
        a.remove();
      }
      if (then === "library" || then === "download") toast.success(`Saved to the “AI designs” folder (${out.width}×${out.height})`);
      if (then === "post") onUseInPost({ mediaUrl: out.url, description: out.caption, title: detail.project.title });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const reorder = (id: string, dir: 1 | -1) =>
    setDraft((d) => {
      const list = [...d.layers].sort((a, b) => a.z - b.z);
      const i = list.findIndex((l) => l.id === id);
      const j = i + dir;
      if (i < 1 || j < 1 || j >= list.length) return d; // the background stays at the bottom
      [list[i], list[j]] = [list[j], list[i]];
      return { ...d, layers: list.map((l, n) => ({ ...l, z: n })) as Layer[] };
    });

  // Moving with the pointer or the arrow keys.
  const down = (e: ReactPointerEvent, l: Layer) => {
    e.stopPropagation();
    setSelected(l.id);
    if (l.locked || l.type === "background") return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id: l.id, x: e.clientX, y: e.clientY, lx: l.x, ly: l.y };
  };
  const move = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    update(d.id, { x: Math.round(d.lx + (e.clientX - d.x) / k), y: Math.round(d.ly + (e.clientY - d.y) / k) });
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!selected || /input|textarea|select/i.test((e.target as HTMLElement).tagName)) return;
      const step = e.shiftKey ? 10 : 1;
      const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (!delta) return;
      e.preventDefault();
      setDraft((d) => ({ ...d, layers: d.layers.map((l) => (l.id === selected && l.type !== "background" && !l.locked ? ({ ...l, x: l.x + delta[0], y: l.y + delta[1] } as Layer) : l)) }));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected]);

  const status = current.qa?.status;
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-3">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-hairline bg-card p-2">
          <Button variant="outline" onClick={() => history("undo")} disabled={Boolean(busy) || !current.parentId} title="Undo">{busy === "undo" ? <Spinner /> : <Undo2 aria-hidden />} Undo</Button>
          <Button variant="outline" onClick={() => history("redo")} disabled={Boolean(busy)} title="Redo">{busy === "redo" ? <Spinner /> : <Redo2 aria-hidden />} Redo</Button>
          <span className="text-xs text-muted-ink">Version {current.number}</span>
          <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium", status === "passed" ? "bg-success/15 text-success" : status === "needs_review" ? "bg-warning/15 text-warning" : "bg-destructive/10 text-destructive")}>
            {status === "passed" ? <CircleCheck aria-hidden className="size-3.5" /> : <CircleAlert aria-hidden className="size-3.5" />}
            {status === "passed" ? "Quality checks passed" : status === "needs_review" ? "Please check" : "Has problems"}
          </span>
          <div className="ml-auto flex flex-wrap gap-2">
            {dirty && <Button variant="ghost" onClick={() => setDraft(structuredClone(saved))} disabled={Boolean(busy)}>Discard</Button>}
            <Button onClick={apply} disabled={!dirty || Boolean(busy)}>{busy === "apply" ? <Spinner /> : <Wand2 aria-hidden />} Apply changes</Button>
          </div>
        </div>

        {/* Canvas */}
        <div ref={frame} className="grid place-items-center rounded-xl border border-hairline bg-[repeating-conic-gradient(var(--color-tint,#eee)_0_25%,transparent_0_50%)] bg-[length:20px_20px] p-3" onPointerDown={() => setSelected(null)}>
          <div className="relative overflow-hidden rounded-md shadow-lg" style={{ width: draft.width * k, height: draft.height * k }}>
            {current.renderUrl && <img src={current.renderUrl} alt={`${detail.project.title}, version ${current.number}`} className="absolute inset-0 size-full select-none" draggable={false} />}
            {(busy === "apply") && <div className="absolute inset-0 grid place-items-center bg-black/30 text-sm font-medium text-white"><span className="flex items-center gap-2"><Spinner className="size-4" /> Rendering…</span></div>}
            {[...draft.layers].sort((a, b) => a.z - b.z).filter((l) => l.type !== "background" && l.visible).map((l) => (
              <button
                key={l.id}
                type="button"
                aria-label={`Select ${layerName(l)}`}
                onPointerDown={(e) => down(e, l)}
                onPointerMove={move}
                onPointerUp={() => (drag.current = null)}
                className={cn("absolute cursor-pointer rounded-sm outline-offset-0", selected === l.id ? "outline-2 outline-brand outline-solid" : "hover:outline-1 hover:outline-dashed hover:outline-white/80", l.locked && "cursor-default")}
                style={{ left: l.x * k, top: l.y * k, width: l.w * k, height: l.h * k, transform: l.rotation ? `rotate(${l.rotation}deg)` : undefined }}
              />
            ))}
          </div>
        </div>
        {dirty && <p className="text-xs text-muted-ink">The boxes show your changes. Apply them to see the finished picture; each change is saved as a new version you can undo.</p>}

        {/* Quality */}
        {(openIssues.length > 0 || fixedCount > 0) && (
          <section className="rounded-xl border border-hairline bg-card p-3">
            <p className="text-sm font-medium">Quality checks</p>
            {fixedCount > 0 && <p className="mt-1 text-xs text-muted-ink">{fixedCount} {fixedCount === 1 ? "problem was" : "problems were"} fixed automatically.</p>}
            <ul className="mt-2 space-y-1.5">
              {openIssues.map((i, n) => (
                <li key={n} className="flex gap-2 text-sm">
                  <CircleAlert aria-hidden className={cn("mt-0.5 size-4 shrink-0", i.severity === "error" ? "text-destructive" : "text-warning")} />
                  <button type="button" className="text-left hover:underline disabled:no-underline" disabled={!i.layerId || !draft.layers.some((l) => l.id === i.layerId)} onClick={() => setSelected(i.layerId)}>{i.message}</button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {/* Side panel */}
      <aside className="space-y-4">
        <section className="rounded-xl border border-hairline bg-card p-3">
          <p className="mb-2 text-sm font-medium">Use this design</p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={() => exportAs(1, "jpeg", "download")} disabled={Boolean(busy) || dirty}>{busy === "export-download-1-jpeg" ? <Spinner /> : <Download aria-hidden />} JPG</Button>
            <Button variant="outline" onClick={() => exportAs(1, "png", "download")} disabled={Boolean(busy) || dirty}>{busy === "export-download-1-png" ? <Spinner /> : <Download aria-hidden />} PNG</Button>
            <Button variant="outline" onClick={() => exportAs(2, "jpeg", "download")} disabled={Boolean(busy) || dirty} className="col-span-2">{busy === "export-download-2-jpeg" ? <Spinner /> : <Download aria-hidden />} High resolution (2×)</Button>
            <Button onClick={() => exportAs(1, "jpeg", "post")} disabled={Boolean(busy) || dirty} className="col-span-2">{busy === "export-post-1-jpeg" ? <Spinner /> : <PenSquare aria-hidden />} Use in a post</Button>
          </div>
          {dirty && <p className="mt-2 text-xs text-muted-ink">Apply or discard your changes first.</p>}
        </section>

        <section className="rounded-xl border border-hairline bg-card p-3">
          <p className="mb-2 text-sm font-medium">Layers</p>
          <ul className="max-h-72 space-y-0.5 overflow-y-auto">
            {ordered.map((l) => {
              const Icon = ICONS[l.type];
              return (
                <li key={l.id} className={cn("flex items-center gap-1 rounded-lg pr-1", selected === l.id ? "bg-tint" : "hover:bg-tint/60")}>
                  <button type="button" onClick={() => setSelected(l.id)} className="flex min-h-9 min-w-0 flex-1 cursor-pointer items-center gap-2 pl-2 text-left text-sm">
                    <Icon aria-hidden className="size-4 shrink-0 text-muted-ink" />
                    <span className={cn("truncate", !l.visible && "text-muted-ink line-through")}>{layerName(l)}</span>
                    {(l.type === "product" || l.type === "logo") && <Lock aria-label="Kept exactly as supplied" className="size-3 shrink-0 text-muted-ink" />}
                  </button>
                  {l.type !== "background" && (
                    <>
                      <button type="button" aria-label="Move up" onClick={() => reorder(l.id, 1)} className="grid size-7 cursor-pointer place-items-center rounded text-muted-ink hover:bg-card"><ArrowUp aria-hidden className="size-3.5" /></button>
                      <button type="button" aria-label="Move down" onClick={() => reorder(l.id, -1)} className="grid size-7 cursor-pointer place-items-center rounded text-muted-ink hover:bg-card"><ArrowDown aria-hidden className="size-3.5" /></button>
                      <button type="button" aria-label={l.visible ? "Hide" : "Show"} onClick={() => update(l.id, { visible: !l.visible })} className="grid size-7 cursor-pointer place-items-center rounded text-muted-ink hover:bg-card">{l.visible ? <Eye aria-hidden className="size-3.5" /> : <EyeOff aria-hidden className="size-3.5" />}</button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        {layer && <Properties layer={layer} spec={draft} update={(c) => update(layer.id, c)} />}
      </aside>
    </div>
  );
}

function Num({ name, value, onChange, min, max }: { name: string; value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  return (
    <label className="block">
      <span className={label}>{name}</span>
      <input type="number" value={Math.round(value)} min={min} max={max} onChange={(e) => Number.isFinite(e.target.valueAsNumber) && onChange(e.target.valueAsNumber)} className={field} />
    </label>
  );
}
function Colour({ name, value, onChange }: { name: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center justify-between gap-2">
      <span className="text-xs font-medium text-muted-ink">{name}</span>
      <span className="flex items-center gap-2"><code className="text-xs text-muted-ink">{value}</code><input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-hairline bg-transparent" /></span>
    </label>
  );
}

function Properties({ layer, spec, update }: { layer: Layer; spec: DesignSpec; update: (change: Partial<Layer>) => void }) {
  const kept = layer.type === "product" || layer.type === "logo";
  const ratio = layer.w / layer.h;
  return (
    <section className="space-y-3 rounded-xl border border-hairline bg-card p-3">
      <p className="text-sm font-medium">{layerName(layer)}</p>
      {kept && <p className="rounded-lg bg-tint px-2.5 py-2 text-xs text-muted-ink">Kept exactly as supplied. You can move and resize it; its shape and colours never change.</p>}
      {layer.type === "text" && (
        <>
          <label className="block"><span className={label}>Words</span><textarea value={layer.text} rows={3} maxLength={600} onChange={(e) => update({ text: e.target.value })} className={cn(field, "resize-y")} /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className={label}>Font</span><select value={layer.font} onChange={(e) => update({ font: e.target.value as typeof layer.font })} className={field}>{FONT_FAMILIES.map((f) => <option key={f}>{f}</option>)}</select></label>
            <label className="block"><span className={label}>Weight</span><select value={layer.weight} onChange={(e) => update({ weight: Number(e.target.value) })} className={field}>{WEIGHTS.map(([w, n]) => <option key={w} value={w}>{n}</option>)}</select></label>
            <Num name="Size" value={layer.size} min={8} max={400} onChange={(v) => update({ size: v, minSize: Math.min(layer.minSize, v) })} />
            <div>
              <span className={label}>Align</span>
              <div className="flex gap-1">
                {([["left", AlignLeft], ["center", AlignCenter], ["right", AlignRight]] as const).map(([a, Icon]) => (
                  <button key={a} type="button" aria-label={`Align ${a}`} aria-pressed={layer.align === a} onClick={() => update({ align: a })} className={cn("grid size-8 cursor-pointer place-items-center rounded-md border", layer.align === a ? "border-brand bg-tint" : "border-hairline")}><Icon aria-hidden className="size-4" /></button>
                ))}
              </div>
            </div>
          </div>
          <Colour name="Colour" value={layer.color} onChange={(v) => update({ color: v })} />
          {layer.background && <Colour name="Button colour" value={layer.background.color} onChange={(v) => update({ background: { ...layer.background!, color: v } })} />}
        </>
      )}
      {layer.type === "background" && <Colour name="Base colour" value={layer.color} onChange={(v) => update({ color: v })} />}
      {(layer.type === "shape") && <Colour name="Colour" value={layer.fill} onChange={(v) => update({ fill: v })} />}
      {(layer.type === "icon" || layer.type === "decoration") && <Colour name="Colour" value={layer.color} onChange={(v) => update({ color: v })} />}
      {layer.type !== "background" && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Num name="Left" value={layer.x} onChange={(v) => update({ x: v })} />
            <Num name="Top" value={layer.y} onChange={(v) => update({ y: v })} />
            <Num name="Width" value={layer.w} min={1} max={spec.width} onChange={(v) => update(kept ? { w: v, h: Math.round(v / ratio) } : { w: v })} />
            <Num name="Height" value={layer.h} min={1} max={spec.height} onChange={(v) => update(kept ? { h: v, w: Math.round(v * ratio) } : { h: v })} />
          </div>
          {!kept && (
            <label className="block">
              <span className={label}>See-through ({Math.round((1 - layer.opacity) * 100)}%)</span>
              <input type="range" min={0.1} max={1} step={0.05} value={layer.opacity} onChange={(e) => update({ opacity: Number(e.target.value) })} className="w-full accent-[var(--brand,#6d28d9)]" />
            </label>
          )}
        </>
      )}
    </section>
  );
}
