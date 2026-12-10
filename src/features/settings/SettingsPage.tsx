import { Trans, useLingui } from "@lingui/react/macro";
import { isEnterKey } from "@/lib/keys";
import { useMutation } from "@/lib/useMutation";
import { useQuery } from "@/lib/useQuery";
import { CalendarClock, Database, KeyRound, LogOut, Mail, SlidersHorizontal, UserRound, Users } from "lucide-react";
import { Component, useEffect, useState, type ReactNode } from "react";
import { api } from "../../../convex/_generated/api";
import { ChangeEmailDialog } from "@/features/auth/ChangeEmail";
import { ChangePasswordDialog } from "@/features/auth/ChangePassword";
import { ExportButton } from "@/features/export/ExportButton";
import { AppNav } from "@/features/home/AppNav";
import { AutomationsSection } from "@/features/automations/AutomationsSection";
import { MembersPage } from "@/features/members/MembersPage";
import { BUILD_TIME, requestUpdateCheck } from "@/lib/appUpdate";
import { authClient } from "@/lib/auth-client";
import { activateLocale, isLocale, type Locale } from "@/lib/i18n";
import { clearSnapshot } from "@/lib/offlineSnapshot";
import { setThemeMode, useThemeMode, type ThemeMode } from "@/lib/theme";
import { cn } from "@/lib/utils";

/**
 * 设置（LYC 2026-12-07，参考 Notion 的设置）：#/settings/<分区>，「⋯」菜单里的「设置」进来。
 * 左边一列分区（手机上变成上面横着滑的一排），右边一行一项：左边名字和说明，右边控件。
 * - 我的账号：显示名（convex/profile.ts，所有空间一起改）、修改邮箱（输入密码确认，convex/lib/changeEmail.ts）、修改密码、退出别的设备、退出登录
 * - 偏好：外观（跟随系统 / 浅色 / 深色，存在这台设备上，src/lib/theme.ts）、语言（记在账号上，convex/prefs.ts）
 * - 空间与成员：原来的 #/members 页面（#/members 也到这里）
 * - 数据与更新：导出 JSON、这一版的发布时间、检查更新
 * - 自动任务：定时在后台跑的任务（现在是每日总结写进日历，src/features/automations/）
 */
export type SettingsSection = "account" | "preferences" | "spaces" | "data" | "automations";
const SECTIONS: readonly SettingsSection[] = ["account", "preferences", "spaces", "data", "automations"];

export function isSettingsSection(s: string): s is SettingsSection {
  return (SECTIONS as readonly string[]).includes(s);
}

export function SettingsPage({ section }: { section: SettingsSection }) {
  const { t } = useLingui();
  const groups: { label: string; items: { id: SettingsSection; label: string; icon: ReactNode }[] }[] = [
    {
      label: t`账号`,
      items: [
        { id: "account", label: t`我的账号`, icon: <UserRound size={15} /> },
        { id: "preferences", label: t`偏好`, icon: <SlidersHorizontal size={15} /> },
      ],
    },
    {
      label: t`空间`,
      items: [
        { id: "spaces", label: t`空间与成员`, icon: <Users size={15} /> },
        { id: "data", label: t`数据与更新`, icon: <Database size={15} /> },
      ],
    },
    {
      label: t`自动化`,
      items: [{ id: "automations", label: t`自动任务`, icon: <CalendarClock size={15} /> }],
    },
  ];
  const current = groups.flatMap((g) => g.items).find((i) => i.id === section)!;

  return (
    <main className="mx-auto max-w-5xl px-4 pb-24 max-sm:pt-0 sm:px-6 sm:pt-6">
      <AppNav />
      <div className="mt-6 sm:mt-10 sm:flex sm:gap-10">
        <nav aria-label={t`设置`} className="sm:w-48 sm:shrink-0">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            <Trans>设置</Trans>
          </h1>
          {/* 手机：一排横着滑；宽屏：分组的竖列 */}
          <div className="mt-4 flex gap-1 overflow-x-auto [scrollbar-width:none] max-sm:-mx-4 max-sm:border-b max-sm:border-line max-sm:px-4 max-sm:pb-2 sm:mt-6 sm:flex-col sm:gap-5">
            {groups.map((g) => (
              <div key={g.label} className="contents sm:block">
                <p className="mb-1 px-2 text-xs text-ink-3 max-sm:hidden">{g.label}</p>
                {g.items.map((item) => (
                  <a
                    key={item.id}
                    href={`#/settings/${item.id}`}
                    aria-current={item.id === section ? "page" : undefined}
                    className={cn(
                      "flex h-8 shrink-0 items-center gap-2 rounded-sm px-2 text-sm transition-colors duration-150 sm:w-full",
                      item.id === section ? "bg-fill font-medium text-ink" : "text-ink-3 hover:bg-fill hover:text-ink",
                    )}
                  >
                    <span className="text-ink-3">{item.icon}</span>
                    {item.label}
                  </a>
                ))}
              </div>
            ))}
          </div>
        </nav>
        <section aria-label={current.label} className="min-w-0 flex-1 max-sm:mt-6">
          <h2 className="text-lg font-semibold text-ink">{current.label}</h2>
          <div className="mt-4">
            <SectionBoundary key={section}>
            {section === "account" ? (
              <AccountSection />
            ) : section === "preferences" ? (
              <PreferencesSection />
            ) : section === "spaces" ? (
              <MembersPage embedded />
            ) : section === "automations" ? (
              <AutomationsSection />
            ) : (
              <DataSection />
            )}
            </SectionBoundary>
          </div>
        </section>
      </div>
    </main>
  );
}

/** 一项设置：左边名字 + 说明，右边控件（手机上窄的话控件换到下一行） */
function Row({ title, description, children }: { title: ReactNode; description?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-line py-4 last:border-b-0">
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-sm font-medium text-ink">{title}</p>
        {description && <p className="mt-0.5 text-xs leading-5 text-ink-3">{description}</p>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}

const BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-3 text-sm text-ink-2 transition-colors duration-150 hover:bg-fill hover:text-ink disabled:opacity-50";
const SELECT =
  "h-8 rounded-md border border-line bg-canvas px-2 text-sm text-ink outline-none transition-colors duration-150 hover:bg-fill focus:border-ink-3 touch:text-base";

function AccountSection() {
  const { t } = useLingui();
  const profile = useQuery(api.profile.get, {});
  const setName = useMutation(api.profile.setDisplayName);
  const [name, setNameDraft] = useState<string | null>(null);
  const [nameState, setNameState] = useState<"idle" | "saved" | "error">("idle");
  const [changingPassword, setChangingPassword] = useState(false);
  const [changingEmail, setChangingEmail] = useState(false);
  const [othersState, setOthersState] = useState<"idle" | "confirm" | "busy" | "done" | "error">("idle");

  const shownName = profile?.displayName ?? profile?.fallbackName ?? "";
  const draft = name ?? profile?.displayName ?? "";

  const saveName = async () => {
    if (name === null) return;
    const next = name.trim();
    setNameDraft(null);
    if (next === (profile?.displayName ?? "")) return;
    try {
      await setName({ name: next });
      setNameState("saved");
    } catch {
      setNameState("error");
    }
  };

  const signOutOthers = async () => {
    setOthersState("busy");
    const { error } = await authClient.revokeOtherSessions();
    setOthersState(error ? "error" : "done");
  };

  return (
    <div>
      <div className="flex items-center gap-3 pb-4">
        <span aria-hidden className="grid size-11 place-items-center rounded-full bg-fill font-display text-lg font-semibold text-ink-2">
          {shownName.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0">
          <p className="truncate text-[15px] font-medium text-ink">{shownName}</p>
          <p className="truncate text-xs text-ink-3">{profile?.email}</p>
        </div>
      </div>

      <Row
        title={<Trans>显示名</Trans>}
        description={
          nameState === "saved" ? (
            <Trans>已保存。任务表的负责人、看板分组里都用这个名字，所有空间一起改。</Trans>
          ) : nameState === "error" ? (
            <span className="text-danger">
              <Trans>没保存成功，名字最多 40 个字</Trans>
            </span>
          ) : (
            <Trans>任务表的负责人、看板分组里显示的名字。不填就用邮箱 @ 前面的部分。</Trans>
          )
        }
      >
        <input
          value={draft}
          maxLength={40}
          aria-label={t`显示名`}
          placeholder={profile?.fallbackName ?? ""}
          onChange={(e) => {
            setNameDraft(e.target.value);
            setNameState("idle");
          }}
          onBlur={() => void saveName()}
          onKeyDown={(e) => {
            if (isEnterKey(e)) e.currentTarget.blur();
            if (e.key === "Escape") {
              setNameDraft(null);
              e.currentTarget.blur();
            }
          }}
          className="h-8 w-48 rounded-md border border-line bg-canvas px-2 text-sm text-ink outline-none placeholder:text-ink-3 focus:border-ink-3 touch:text-base"
        />
      </Row>

      <Row title={<Trans>邮箱</Trans>} description={<Trans>登录用的邮箱。改的时候要输入现在的密码。</Trans>}>
        <span className="truncate text-sm text-ink-2 max-sm:hidden">{profile?.email}</span>
        <button type="button" className={BUTTON} disabled={!profile?.email} onClick={() => setChangingEmail(true)}>
          <Mail size={14} />
          <Trans>修改邮箱</Trans>
        </button>
      </Row>

      <Row title={<Trans>密码</Trans>} description={<Trans>改登录密码，至少 8 位。要输入现在的密码。</Trans>}>
        <button type="button" className={BUTTON} onClick={() => setChangingPassword(true)}>
          <KeyRound size={14} />
          <Trans>修改密码</Trans>
        </button>
      </Row>

      <Row
        title={<Trans>退出别的设备</Trans>}
        description={
          othersState === "done" ? (
            <Trans>已经退出别的设备，这台设备还登着。</Trans>
          ) : othersState === "error" ? (
            <span className="text-danger">
              <Trans>没退出成功，请稍后再试</Trans>
            </span>
          ) : (
            <Trans>手机、别的电脑上登着的这个账号都要重新登录，这台设备不受影响。</Trans>
          )
        }
      >
        {othersState === "confirm" ? (
          <>
            <button type="button" className={BUTTON} onClick={() => setOthersState("idle")}>
              <Trans context="action">取消</Trans>
            </button>
            <button type="button" className={cn(BUTTON, "text-danger hover:text-danger")} onClick={() => void signOutOthers()}>
              <Trans>确定退出</Trans>
            </button>
          </>
        ) : (
          <button
            type="button"
            className={BUTTON}
            disabled={othersState === "busy"}
            onClick={() => setOthersState("confirm")}
          >
            {othersState === "busy" ? <Trans>请稍候…</Trans> : <Trans>退出别的设备</Trans>}
          </button>
        )}
      </Row>

      <Row title={<Trans>退出登录</Trans>} description={<Trans>只退出这台设备。</Trans>}>
        <button
          type="button"
          className={BUTTON}
          onClick={() => {
            clearSnapshot();
            void authClient.signOut();
          }}
        >
          <LogOut size={14} />
          <Trans>退出</Trans>
        </button>
      </Row>

      {changingPassword && <ChangePasswordDialog onClose={() => setChangingPassword(false)} />}
      {changingEmail && profile?.email && <ChangeEmailDialog current={profile.email} onClose={() => setChangingEmail(false)} />}
    </div>
  );
}

function PreferencesSection() {
  const { t, i18n } = useLingui();
  const mode = useThemeMode();
  const saveLocale = useMutation(api.prefs.setLocale);
  const locale: Locale = isLocale(i18n.locale) ? i18n.locale : "zh-CN";
  const themeLabel: Record<ThemeMode, string> = { system: t`跟随系统`, light: t`浅色`, dark: t`深色` };

  return (
    <div>
      <Row title={<Trans>外观</Trans>} description={<Trans>只改这台设备。跟随系统时，系统切换深浅色这里也跟着变。</Trans>}>
        <select aria-label={t`外观`} value={mode} onChange={(e) => setThemeMode(e.target.value as ThemeMode)} className={SELECT}>
          {(["system", "light", "dark"] as const).map((m) => (
            <option key={m} value={m}>
              {themeLabel[m]}
            </option>
          ))}
        </select>
      </Row>
      <Row title={<Trans>语言</Trans>} description={<Trans>界面用的语言，记在账号上，换设备也一样。只翻译界面，不翻译你写的内容。</Trans>}>
        <select
          aria-label={t`语言`}
          value={locale}
          onChange={(e) => {
            const next = e.target.value as Locale;
            void activateLocale(next);
            void saveLocale({ locale: next });
          }}
          className={SELECT}
        >
          <option value="zh-CN" lang="zh-CN">
            中文
          </option>
          <option value="en" lang="en">
            English
          </option>
        </select>
      </Row>
    </div>
  );
}

function DataSection() {
  const { i18n } = useLingui();
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    if (!checked) return;
    const id = setTimeout(() => setChecked(false), 4000);
    return () => clearTimeout(id);
  }, [checked]);

  return (
    <div>
      <Row
        title={<Trans>导出 JSON</Trans>}
        description={<Trans>把你能看到的全部数据（任务、笔记、评论、连线……）下载成一个文件。</Trans>}
      >
        <ExportButton className={BUTTON} />
      </Row>
      <Row
        title={<Trans>版本</Trans>}
        description={
          checked ? (
            <Trans>检查过了：有新版本会自动换上；没有动静就是已经是最新的。</Trans>
          ) : BUILD_TIME ? (
            <Trans>
              这一版发布于{" "}
              {new Date(BUILD_TIME).toLocaleString(i18n.locale, { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
            </Trans>
          ) : (
            <Trans>开发版</Trans>
          )
        }
      >
        <button
          type="button"
          className={BUTTON}
          onClick={() => {
            requestUpdateCheck();
            setChecked(true);
          }}
        >
          <Trans>检查更新</Trans>
        </button>
      </Row>
    </div>
  );
}

/** 旧链接 #/members → 设置里的空间与成员 */
export function settingsRoute(route: string): SettingsSection | null {
  if (route === "/members") return "spaces";
  if (route === "/settings") return "account";
  if (route.startsWith("/settings/")) {
    const s = route.slice("/settings/".length);
    return isSettingsSection(s) ? s : "account";
  }
  return null;
}

/** 一个分区出错（比如后端还没部署新函数）时只在这里显示一句话，不让整个页面变成空白 */
class SectionBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <SectionError /> : this.props.children;
  }
}

function SectionError() {
  return (
    <p role="alert" className="text-sm text-ink-3">
      <Trans>这一部分没加载出来，请稍后刷新再试。</Trans>
    </p>
  );
}
