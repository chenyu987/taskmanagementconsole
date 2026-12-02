import { Trans, useLingui } from "@lingui/react/macro";
import { useMutation } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { ExportButton } from "@/features/export/ExportButton";
import { authClient } from "@/lib/auth-client";
import { LocaleSwitch } from "@/lib/LocaleSwitch";
import { clearSnapshot } from "@/lib/offlineSnapshot";
import { openSearch } from "@/lib/openNode";
import { cn } from "@/lib/utils";

/**
 * 首页（任务表）和今日页右上角的导航。current：当前页（不再显示成链接）。
 * LYC 2026-12-03：任务表是首页（像他的 Notion Tasks），今日视图是其中一页。
 */
export function AppNav({ current }: { current: "tasks" | "today" }) {
  const { t } = useLingui();
  const saveLocale = useMutation(api.prefs.setLocale);
  const link = "text-sm text-ink-3 transition-colors duration-150 hover:text-ink";
  return (
    <div className="flex flex-wrap justify-end gap-x-5 gap-y-2">
      {current === "today" ? (
        <a href="#/" className={link}>
          <Trans context="page">任务</Trans>
        </a>
      ) : (
        <a href="#/today" className={link}>
          <Trans>今天</Trans>
        </a>
      )}
      <button type="button" onClick={openSearch} className={link} title={t`搜索（⌘K）`}>
        <Trans>搜索</Trans>
      </button>
      <a href="#/outline" className={link}>
        <Trans>大纲</Trans>
      </a>
      <a href="#/map" className={link}>
        <Trans>思维导图</Trans>
      </a>
      <a href="#/tree" className={link}>
        <Trans>树状图</Trans>
      </a>
      <a href="#/deps" className={link}>
        <Trans>依赖图</Trans>
      </a>
      <a href="#/activity" className={link}>
        <Trans>变更记录</Trans>
      </a>
      <a href="#/members" className={link}>
        <Trans>空间与成员</Trans>
      </a>
      <ExportButton className={cn(link, "disabled:text-ink-3")} />
      <LocaleSwitch onSwitch={(locale) => void saveLocale({ locale })} />
      <button
        type="button"
        onClick={() => {
          clearSnapshot();
          void authClient.signOut();
        }}
        className={link}
      >
        <Trans>退出</Trans>
      </button>
    </div>
  );
}
