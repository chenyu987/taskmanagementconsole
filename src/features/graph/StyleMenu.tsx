import { Trans, useLingui } from "@lingui/react/macro";
import { Palette } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { COLOR_BY, EDGES, SHAPES, TREE_DIRS, type ColorBy, type EdgeStyle, type GraphStyle, type Shape, type TreeDir } from "./style";

/** 图的样式设置（工具栏「样式」）：着色、形状、连线（树状图另有方向）。改了立刻生效并保存（每人一份，三张图共用） */
export function StyleMenu({ style, onChange, treeDir }: { style: GraphStyle; onChange: (style: GraphStyle) => void; /** 树状图：显示「方向」 */ treeDir?: boolean }) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const colorLabel: Record<ColorBy, string> = { none: t`不着色`, status: t`状态`, type: t`类型`, workspace: t({ message: "空间", context: "colorBy" }), assignee: t`负责人` };
  const shapeLabel: Record<Shape, string> = { rounded: t`圆角`, pill: t`胶囊`, plain: t`只有文字` };
  const edgeLabel: Record<EdgeStyle, string> = { curve: t`曲线`, step: t`折线`, straight: t`直线` };
  const dirLabel: Record<TreeDir, string> = { down: t`根在上，往下长`, up: t`根在下，往上长` };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex items-center gap-1.5 rounded-sm px-2 py-1 text-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink",
          open && "bg-fill text-ink",
        )}
      >
        <Palette size={14} />
        <Trans>样式</Trans>
      </button>
      {open && (
        <div role="dialog" aria-label={t`图的样式`} className="absolute right-0 top-full z-20 mt-1 w-64 space-y-3 rounded-md bg-raised p-3 shadow-pop">
          {treeDir && (
            <Group label={t`方向`}>
              {TREE_DIRS.map((d) => (
                <Choice key={d} on={style.treeDir === d} onClick={() => onChange({ ...style, treeDir: d })}>
                  {dirLabel[d]}
                </Choice>
              ))}
            </Group>
          )}
          <Group label={t`着色`}>
            {COLOR_BY.map((c) => (
              <Choice key={c} on={style.colorBy === c} onClick={() => onChange({ ...style, colorBy: c })}>
                {colorLabel[c]}
              </Choice>
            ))}
          </Group>
          <Group label={t`形状`}>
            {SHAPES.map((s) => (
              <Choice key={s} on={style.shape === s} onClick={() => onChange({ ...style, shape: s })}>
                {shapeLabel[s]}
              </Choice>
            ))}
          </Group>
          <Group label={t`连线`}>
            {EDGES.map((e) => (
              <Choice key={e} on={style.edge === e} onClick={() => onChange({ ...style, edge: e })}>
                {edgeLabel[e]}
              </Choice>
            ))}
          </Group>
          <p className="text-xs text-ink-3">
            <Trans>只影响你自己看到的样子，三张图共用。</Trans>
          </p>
        </div>
      )}
    </div>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label}>
      <div className="mb-1 text-xs text-ink-3">{label}</div>
      <div className="flex flex-wrap gap-1">{children}</div>
    </div>
  );
}

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "rounded-sm px-2 py-1 text-sm transition-colors duration-150",
        on ? "bg-fill font-medium text-ink ring-1 ring-line" : "text-ink-3 hover:bg-fill hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}
