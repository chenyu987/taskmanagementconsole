import { t as tGlobal } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Check, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { cn } from "@/lib/utils";
import { isEnterKey } from "@/lib/keys";
import { SpaceMark, spaceGlyph } from "@/components/SpaceMark";
import { MENU_ITEM, Popover } from "@/features/tasks/Popover";
import { autoOptionColor, isOptionColor, OPTION_COLOR_TAG, OPTION_COLORS, optionColorLabel, type OptionColor } from "@/features/tasks/tagColor";

export type WorkspaceItem = { _id: string; name: string; role: "owner" | "member"; icon?: string; color?: string };
/** 改空间的标记：图标（null = 用名字的第一个字）、颜色（null = 自动） */
export type SpaceMarkPatch = { icon?: string | null; color?: OptionColor | null };
export type MemberItem = {
  _id: string;
  email: string;
  role: "owner" | "member";
  joined: boolean;
  isMe: boolean;
};

/** 后端错误码 → 给人看的话 */
export function memberErrorText(code: string | undefined, action: "invite" | "remove" | "role" | "space") {
  switch (code) {
    case "INVALID_NAME":
      return tGlobal`空间名不能是空的。`;
    case "TOO_LONG":
      return tGlobal`空间名太长了（最多 60 个字）。`;
    case "TOO_MANY":
      return tGlobal`空间已经太多了，先整理一下再建。`;
    case "ALREADY_MEMBER":
      return tGlobal`这个邮箱已经在这个空间里了。`;
    case "INVALID_EMAIL":
      return tGlobal`邮箱格式不对。`;
    case "MOUNT_RULE":
      return action === "invite"
        ? tGlobal`要先把这个人加进挂在本空间下面的空间（例如 EverHarvest），才能加进这里。`
        : tGlobal`这个人还在上层空间里，要先从上层空间移除。`;
    case "LAST_SPACE":
      return tGlobal`至少要留一个空间。`;
    case "CONTAINS_WORKSPACE":
      return tGlobal`这个空间下面还挂着别的空间，要先删除或挪走那个空间。`;
    case "PARENT_DELETED":
      return tGlobal`它原来挂在一个已删除的空间下面，要先恢复那个空间。`;
    case "LAST_OWNER":
      return tGlobal`每个空间至少要留一个所有者。`;
    case "FORBIDDEN":
      return action === "space" ? tGlobal`只有所有者能改空间名。` : tGlobal`只有所有者能管理成员。`;
    default:
      return tGlobal`没有成功，请重试。`;
  }
}

/**
 * 空间与成员：LYC 在这里决定每个人能看哪些空间。
 * 纯展示组件，数据和操作由 MembersPage（真数据）或示例页（样例数据）传入。
 */
export function MembersView({
  workspaces,
  selectedId,
  onSelect,
  members,
  onInvite,
  onRemove,
  onSetRole,
  onCreateSpace,
  onRenameSpace,
  onSetMark,
  onDeleteSpace,
  deletedSpaces,
  onRestoreSpace,
  onBack,
  embedded,
}: {
  workspaces: WorkspaceItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  members: MemberItem[] | undefined;
  onInvite: (email: string, role: "owner" | "member") => Promise<string | null>;
  onRemove: (id: string) => Promise<string | null>;
  onSetRole: (id: string, role: "owner" | "member") => Promise<string | null>;
  /** 新建空间（成功后由外面选中新空间），返回错误文字或 null */
  onCreateSpace: (name: string) => Promise<string | null>;
  onRenameSpace: (name: string) => Promise<string | null>;
  /** 改选中空间的标记（所有者才有）；不传就只显示 */
  onSetMark?: (patch: SpaceMarkPatch) => Promise<string | null>;
  /** 删除选中的空间（软删除，所有者才有）；不传就没有这个按钮 */
  onDeleteSpace?: () => Promise<string | null>;
  /** 自己删掉的空间，可以恢复 */
  deletedSpaces?: { _id: string; name: string; deletedAt: number }[];
  onRestoreSpace?: (id: string) => Promise<string | null>;
  onBack?: () => void;
  /** 放在设置页里（#/settings/spaces）：不要外面的页边距和大标题，设置页自己有 */
  embedded?: boolean;
}) {
  const { t } = useLingui();
  const Outer = embedded ? "div" : "main";
  const ws = workspaces.find((w) => w._id === selectedId);
  const isOwner = ws?.role === "owner";
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"owner" | "member">("member");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** 正在输入的新空间名 / 新名字（null = 没在编辑） */
  const [newSpace, setNewSpace] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  /** 正在确认删除哪个空间 */
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const createSpace = async (e: FormEvent) => {
    e.preventDefault();
    const name = newSpace?.trim();
    if (!name) return setNewSpace(null);
    if (await run(() => onCreateSpace(name), t`已新建空间「${name}」。现在只有你能看到，可以在下面邀请别人。`)) setNewSpace(null);
  };
  const renameSpace = async (e: FormEvent) => {
    e.preventDefault();
    const name = renaming?.trim();
    if (!name || name === ws?.name) return setRenaming(null);
    if (await run(() => onRenameSpace(name))) setRenaming(null);
  };

  const run = async (fn: () => Promise<string | null>, ok?: string) => {
    setPending(true);
    setError(null);
    setNotice(null);
    const err = await fn();
    setPending(false);
    if (err) setError(err);
    else if (ok) setNotice(ok);
    return !err;
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const target = email.trim();
    if (!target) return;
    const ok = await run(
      () => onInvite(target, role),
      t`已邀请 ${target}。请对方打开登录页，点「收到邀请、第一次来？设置密码」，用这个邮箱设密码。`,
    );
    if (ok) setEmail("");
  };

  return (
    <Outer className={embedded ? undefined : "mx-auto max-w-2xl px-4 pb-24 pt-8 sm:px-6 sm:pt-16"}>
      {!embedded && (
      <header className="flex items-baseline justify-between">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
          <Trans>空间与成员</Trans>
        </h1>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="text-sm text-ink-3 transition-colors duration-150 hover:text-ink"
          >
            <Trans>返回今天</Trans>
          </button>
        )}
      </header>
      )}
      <p className={cn("text-sm text-ink-3", !embedded && "mt-2")}>
        <Trans>成员能看到并编辑所在空间里的全部内容，看不到其他空间。</Trans>
      </p>
      <p className="mt-1 text-sm text-ink-3">
        <Trans>空间决定谁能看到；只是自己的分类（求职、健康……）用任务的「领域」就行，需要让另一组人看到时才建新空间。</Trans>
      </p>

      <div className="mt-8 flex gap-5 text-sm" role="tablist" aria-label={t`空间`}>
        {workspaces.map((w) => (
          <button
            key={w._id}
            type="button"
            role="tab"
            aria-selected={w._id === selectedId}
            onClick={() => {
              onSelect(w._id);
              setRenaming(null);
              setError(null);
              setNotice(null);
            }}
            className={cn(
              "flex items-center gap-1.5 transition-colors duration-150",
              w._id === selectedId ? "font-medium text-ink" : "text-ink-3 hover:text-ink-2",
            )}
          >
            <SpaceMark ws={w} />
            {w.name}
          </button>
        ))}
        {newSpace === null ? (
          <button
            type="button"
            onClick={() => {
              setNewSpace("");
              setRenaming(null);
              setError(null);
              setNotice(null);
            }}
            className="flex items-center gap-1 text-ink-3 transition-colors duration-150 hover:text-ink"
          >
            <Plus size={14} />
            <Trans>新建空间</Trans>
          </button>
        ) : (
          <form onSubmit={createSpace} className="flex items-center gap-2">
            <input
              autoFocus
              value={newSpace}
              maxLength={60}
              aria-label={t`新空间的名字`}
              placeholder={t`新空间的名字`}
              onChange={(e) => setNewSpace(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setNewSpace(null)}
              onBlur={() => !newSpace.trim() && setNewSpace(null)}
              className="h-7 w-40 rounded-sm border border-line bg-canvas px-2 text-sm text-ink outline-none placeholder:text-ink-3 focus:border-ink-3"
            />
            <button type="submit" disabled={pending} className="text-ink-2 transition-colors duration-150 hover:text-ink disabled:opacity-50">
              <Trans>建好</Trans>
            </button>
          </form>
        )}
      </div>

      {ws && (
        <div className="mt-6 flex items-center gap-2">
          {renaming === null ? (
            <>
              <MarkEditor ws={ws} onSave={isOwner && onSetMark ? (patch) => void run(() => onSetMark(patch)) : undefined} />
              <h2 className="text-lg font-semibold text-ink">{ws.name}</h2>
              {isOwner && (
                <button
                  type="button"
                  aria-label={t`改空间名`}
                  title={t`改空间名`}
                  onClick={() => {
                    setRenaming(ws.name);
                    setNewSpace(null);
                    setError(null);
                    setNotice(null);
                  }}
                  className="grid size-7 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink"
                >
                  <Pencil size={14} />
                </button>
              )}
            </>
          ) : (
            <form onSubmit={renameSpace} className="flex items-center gap-2">
              <input
                autoFocus
                value={renaming}
                maxLength={60}
                aria-label={t`空间名`}
                onChange={(e) => setRenaming(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && setRenaming(null)}
                onFocus={(e) => e.currentTarget.select()}
                className="h-9 w-64 rounded-md border border-line bg-canvas px-3 text-lg font-semibold text-ink outline-none focus:border-ink-3"
              />
              <button type="submit" disabled={pending} className="text-sm text-ink-2 transition-colors duration-150 hover:text-ink disabled:opacity-50">
                <Trans>保存</Trans>
              </button>
              <button type="button" onClick={() => setRenaming(null)} className="text-sm text-ink-3 transition-colors duration-150 hover:text-ink">
                <Trans>取消</Trans>
              </button>
            </form>
          )}
        </div>
      )}

      {isOwner && (
        <form onSubmit={submit} className="mt-4 flex gap-2">
          <input
            type="email"
            required
            placeholder={t`邀请成员的邮箱`}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-10 min-w-0 flex-1 rounded-md border border-line bg-canvas px-3 text-sm text-ink outline-none transition-colors duration-150 placeholder:text-ink-3 focus:border-ink-3"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as "owner" | "member")}
            aria-label={t`角色`}
            className="h-10 rounded-md border border-line bg-canvas px-2 text-sm text-ink-2 outline-none focus:border-ink-3"
          >
            <option value="member">{t`成员`}</option>
            <option value="owner">{t`所有者`}</option>
          </select>
          <button
            type="submit"
            disabled={pending}
            className="h-10 rounded-md bg-ink px-4 text-sm font-medium text-canvas transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.98] disabled:opacity-50"
          >
            <Trans>邀请</Trans>
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
      {notice && <p className="mt-3 text-sm text-ink-2">{notice}</p>}

      <section className="mt-8">
        {members === undefined ? (
          <p className="text-sm text-ink-3">
            <Trans>正在加载…</Trans>
          </p>
        ) : (
          <ul>
            {members.map((m) => (
              <li
                key={m._id}
                className="group -mx-2 flex items-center justify-between gap-4 rounded-md px-2 py-3 transition-colors duration-150 hover:bg-fill"
              >
                <div className="min-w-0">
                  <p className="truncate text-[15px] text-ink">
                    {m.email}
                    {m.isMe && (
                      <span className="ml-2 text-xs text-ink-3">
                        <Trans>你</Trans>
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-ink-3">{m.joined ? <Trans>已加入</Trans> : <Trans>已邀请，等对方注册</Trans>}</p>
                </div>
                <div className="flex shrink-0 items-center gap-4 text-sm">
                  {isOwner && !m.isMe && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => void run(() => onRemove(m._id))}
                      className="text-ink-3 opacity-0 transition-[opacity,color] duration-150 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100"
                    >
                      <Trans>移除</Trans>
                    </button>
                  )}
                  {isOwner && !m.isMe ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() =>
                        void run(() => onSetRole(m._id, m.role === "owner" ? "member" : "owner"))
                      }
                      title={t`点击切换角色`}
                      className="w-14 text-right text-ink-2 transition-colors duration-150 hover:text-ink"
                    >
                      {m.role === "owner" ? t`所有者` : t`成员`}
                    </button>
                  ) : (
                    <span className="w-14 text-right text-ink-3">
                      {m.role === "owner" ? t`所有者` : t`成员`}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {isOwner && onDeleteSpace && ws && (
        <section className="mt-12 border-t border-line pt-6">
          {confirmDelete === ws._id ? (
            <div className="space-y-3">
              <p className="text-sm text-ink-2">
                <Trans>
                  删除「{ws.name}」？里面的全部内容会一起进回收站，所有成员都看不到了。之后可以在下面「已删除的空间」里恢复。
                </Trans>
              </p>
              <div className="flex gap-4 text-sm">
                <button
                  type="button"
                  disabled={pending}
                  onClick={async () => {
                    const name = ws.name;
                    if (await run(onDeleteSpace, t`已删除空间「${name}」。`)) setConfirmDelete(null);
                  }}
                  className="font-medium text-danger transition-opacity duration-150 hover:opacity-80 disabled:opacity-50"
                >
                  <Trans>删除空间</Trans>
                </button>
                <button type="button" onClick={() => setConfirmDelete(null)} className="text-ink-3 transition-colors duration-150 hover:text-ink">
                  <Trans>取消</Trans>
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setConfirmDelete(ws._id);
                setError(null);
                setNotice(null);
              }}
              className="flex items-center gap-1.5 text-sm text-ink-3 transition-colors duration-150 hover:text-danger"
            >
              <Trash2 size={14} />
              <Trans>删除这个空间…</Trans>
            </button>
          )}
        </section>
      )}

      {deletedSpaces && deletedSpaces.length > 0 && onRestoreSpace && (
        <section className="mt-10">
          <h2 className="text-sm font-medium text-ink-2">
            <Trans>已删除的空间</Trans>
          </h2>
          <ul className="mt-2">
            {deletedSpaces.map((d) => (
              <li key={d._id} className="-mx-2 flex items-center justify-between gap-4 rounded-md px-2 py-2.5 transition-colors duration-150 hover:bg-fill">
                <div className="min-w-0">
                  <p className="truncate text-[15px] text-ink-2">{d.name}</p>
                  <p className="text-xs text-ink-3">
                    <Trans>删除于 {new Date(d.deletedAt).toLocaleDateString()}</Trans>
                  </p>
                </div>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => void run(() => onRestoreSpace(d._id), t`已恢复空间「${d.name}」。`)}
                  className="flex shrink-0 items-center gap-1 text-sm text-ink-2 transition-colors duration-150 hover:text-ink disabled:opacity-50"
                >
                  <RotateCcw size={14} />
                  <Trans>恢复</Trans>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Outer>
  );
}

/**
 * 空间的标记（LYC 2026-12-10）：几个空间的任务混在一起时放在标题前面。所有者点它改：
 * 图标（一个 emoji 或 1–2 个字，空着 = 名字的第一个字）和颜色（和领域标签同一套）。
 */
function MarkEditor({ ws, onSave }: { ws: WorkspaceItem; onSave?: (patch: SpaceMarkPatch) => void }) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [icon, setIcon] = useState(ws.icon ?? "");
  const big = "h-7 min-w-7 text-base";
  if (!onSave) return <SpaceMark ws={ws} className={big} />;
  const saveIcon = () => {
    const v = icon.trim();
    if (v !== (ws.icon ?? "")) onSave({ icon: v || null });
  };
  const current: OptionColor = isOptionColor(ws.color) ? ws.color : autoOptionColor(ws._id);
  return (
    <span className="relative flex">
      <button
        type="button"
        aria-label={t`改空间的标记`}
        title={t`改空间的标记`}
        aria-expanded={open}
        onClick={() => {
          setIcon(ws.icon ?? "");
          setOpen((v) => !v);
        }}
        className="rounded-sm transition-opacity duration-150 hover:opacity-80"
      >
        <SpaceMark ws={ws} className={big} />
      </button>
      {open && (
        <Popover
          onClose={() => {
            saveIcon();
            setOpen(false);
          }}
        >
          <p className="px-2 pb-1 pt-1 text-xs text-ink-3">
            <Trans>几个空间的任务放在一起时，标题前面会有这个标记。</Trans>
          </p>
          <label className="flex items-center gap-2 px-2 py-1 text-sm text-ink-2">
            <Trans>图标</Trans>
            <input
              autoFocus
              value={icon}
              maxLength={16}
              placeholder={spaceGlyph({ ...ws, icon: undefined })}
              aria-label={t`空间的图标`}
              onChange={(e) => setIcon(e.target.value)}
              onBlur={saveIcon}
              onKeyDown={(e) => isEnterKey(e) && e.currentTarget.blur()}
              className="h-7 w-20 rounded-sm border border-line bg-canvas px-2 text-sm text-ink outline-none placeholder:text-ink-3 focus:border-accent"
            />
          </label>
          <p className="px-2 pb-1 text-xs text-ink-3">
            <Trans>一个 emoji 或一两个字；空着就用名字的第一个字。</Trans>
          </p>
          <div className="my-1 h-px bg-line" />
          <p className="px-2 pb-0.5 pt-1 text-xs text-ink-3">
            <Trans>颜色</Trans>
          </p>
          {OPTION_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="menuitemradio"
              aria-checked={current === c}
              className={MENU_ITEM}
              onClick={() => onSave({ color: c })}
            >
              <span className="flex items-center gap-2">
                <span className={cn("size-4 shrink-0 rounded-sm ring-1 ring-inset ring-line", OPTION_COLOR_TAG[c])} />
                {optionColorLabel(c)}
              </span>
              {current === c && <Check size={12} className="shrink-0" />}
            </button>
          ))}
        </Popover>
      )}
    </span>
  );
}
