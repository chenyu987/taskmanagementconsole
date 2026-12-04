import { Trans, useLingui } from "@lingui/react/macro";
import { useMutation } from "convex/react";
import { ChevronDown, Download, Ellipsis, Languages, LogOut, RefreshCw, Search, ScrollText, Users } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "../../../convex/_generated/api";
import { ExportButton } from "@/features/export/ExportButton";
import { MENU_ITEM, Popover } from "@/features/tasks/Popover";
import { BUILD_TIME, requestUpdateCheck } from "@/lib/appUpdate";
import { authClient } from "@/lib/auth-client";
import { LocaleSwitch } from "@/lib/LocaleSwitch";
import { clearSnapshot } from "@/lib/offlineSnapshot";
import { openSearch } from "@/lib/openNode";
import { cn } from "@/lib/utils";

/**
 * 首页（任务表）和今日页最上面的导航（LYC 2026-12-04 精简）：
 * 左边只放常去的几页：任务、今天、大纲、图（思维导图 / 树状图 / 依赖图收进一个下拉）；
 * 右边是搜索（⌘K）和「⋯」菜单（变更记录、空间与成员、导出 JSON、语言、检查更新、退出）。
 * 当前页高亮，不再「是哪页就不显示哪页」。
 * 手机上（窄屏）钉在屏幕最上面，实底不透明；往下滚了才出现底下一条细线，内容不会从它下面透出来显得糊（LYC 2026-12-04）。
 * 放它的页面要把它放成 main 的直接子元素，main 在手机上顶部不留内边距。
 */
export function AppNav({ current }: { current: "tasks" | "today" }) {
  const { t } = useLingui();
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  const scrolled = useScrolled();
  return (
    <div
      className={cn(
        "flex w-full items-center justify-between gap-4",
        "max-sm:sticky max-sm:top-0 max-sm:z-20 max-sm:-mx-4 max-sm:w-[calc(100%+2rem)] max-sm:border-b max-sm:bg-canvas max-sm:px-4 max-sm:py-2 max-sm:transition-colors max-sm:duration-150",
        scrolled ? "max-sm:border-line" : "max-sm:border-transparent",
      )}
    >
      <nav aria-label={t`页面`} className="-ml-2 flex items-center gap-0.5">
        <Tab href="#/" active={current === "tasks"}>
          <Trans context="page">任务</Trans>
        </Tab>
        <Tab href="#/today" active={current === "today"}>
          <Trans>今天</Trans>
        </Tab>
        <Tab href="#/outline">
          <Trans>大纲</Trans>
        </Tab>
        <GraphMenu />
      </nav>
      <div className="-mr-2 flex items-center gap-0.5">
        <button type="button" onClick={openSearch} title={t`搜索（⌘K）`} className={cn(ITEM, "gap-2")}>
          <Search size={14} />
          <span className="max-sm:sr-only">
            <Trans>搜索</Trans>
          </span>
          <kbd className="font-mono text-xs text-ink-3 max-md:hidden">{isMac ? "⌘K" : "Ctrl K"}</kbd>
        </button>
        <MoreMenu />
      </div>
    </div>
  );
}

/** 页面往下滚了没有（手机上导航栏下面要不要画线） */
function useScrolled() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 4);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return scrolled;
}

/** 导航里每一项：文字按钮，悬停有底色 */
const ITEM =
  "inline-flex h-8 items-center rounded-sm px-2 text-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink";
const ROW = cn(MENU_ITEM, "justify-start");

function Tab({ href, active, children }: { href: string; active?: boolean; children: ReactNode }) {
  return (
    <a href={href} aria-current={active ? "page" : undefined} className={cn(ITEM, active && "font-medium text-ink")}>
      {children}
    </a>
  );
}

/** 「图」：三张图收进一个下拉 */
function GraphMenu() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(ITEM, "gap-1", open && "bg-fill text-ink")}
      >
        <Trans>图</Trans>
        <ChevronDown size={12} />
      </button>
      {open && (
        <Popover onClose={close}>
          <a href="#/map" role="menuitem" className={ROW} onClick={close}>
            <Trans>思维导图</Trans>
          </a>
          <a href="#/tree" role="menuitem" className={ROW} onClick={close}>
            <Trans>树状图</Trans>
          </a>
          <a href="#/deps" role="menuitem" className={ROW} onClick={close}>
            <Trans>依赖图</Trans>
          </a>
        </Popover>
      )}
    </div>
  );
}

/** 「⋯」：不常用的页面和账号操作 */
function MoreMenu() {
  const { t, i18n } = useLingui();
  const saveLocale = useMutation(api.prefs.setLocale);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t`更多`}
        title={t`更多`}
        onClick={() => setOpen((o) => !o)}
        className={cn(ITEM, "w-8 justify-center px-0", open && "bg-fill text-ink")}
      >
        <Ellipsis size={16} />
      </button>
      {open && (
        <Popover onClose={close} align="right">
          <a href="#/activity" role="menuitem" className={ROW} onClick={close}>
            <ScrollText size={14} className="text-ink-3" />
            <Trans>变更记录</Trans>
          </a>
          <a href="#/members" role="menuitem" className={ROW} onClick={close}>
            <Users size={14} className="text-ink-3" />
            <Trans>空间与成员</Trans>
          </a>
          {/* 导出要等下载准备好，菜单开着显示进度 */}
          <ExportButton className={ROW} icon={<Download size={14} className="text-ink-3" />} />
          <div className="my-1 h-px bg-line" role="separator" />
          <LocaleSwitch
            className={ROW}
            icon={<Languages size={14} className="text-ink-3" />}
            onSwitch={(locale) => {
              close();
              void saveLocale({ locale });
            }}
          />
          <button
            type="button"
            role="menuitem"
            className={ROW}
            onClick={() => {
              close();
              requestUpdateCheck();
            }}
          >
            <RefreshCw size={14} className="text-ink-3" />
            <span className="flex-1">
              <Trans>检查更新</Trans>
            </span>
            {BUILD_TIME && (
              <span className="text-xs text-ink-3" title={t`这一版的发布时间`}>
                {new Date(BUILD_TIME).toLocaleString(i18n.locale, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
              </span>
            )}
          </button>
          <button
            type="button"
            role="menuitem"
            className={ROW}
            onClick={() => {
              clearSnapshot();
              void authClient.signOut();
            }}
          >
            <LogOut size={14} className="text-ink-3" />
            <Trans>退出</Trans>
          </button>
        </Popover>
      )}
    </div>
  );
}
