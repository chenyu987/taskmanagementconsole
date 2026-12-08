import { getFunctionName, type FunctionReference } from "convex/server";
import { cacheKey, readCached } from "./queryCache";
import { canonicalArgs } from "./tempIds";

/**
 * 还没被服务器确认的修改（像 Apple Notes 一样丝滑，LYC 2026-12-08）。
 *
 * 每个修改带一个「乐观更新」函数（和 Convex 的 OptimisticUpdate 写法一样：store.getQuery / setQuery）。
 * 界面显示的值 = 服务器的值（还没连上时是这台设备上次存的，见 queryCache）+ 依次套上这里所有还没确认的修改。
 * 和 Convex 自带的乐观更新相比：刚打开、还没连上服务器时也生效（Convex 的只作用在已经拿到服务器结果的 query 上）；
 * 新建的节点用临时 id（tempIds.ts），之后对它的修改也能立刻显示。
 *
 * 修改在服务器确认后去掉：Convex 的 mutation 在它的结果已经反映到 query 里之后才 resolve，所以去掉时不闪。
 * 失败了也去掉（界面回到服务器的值），并报给 BackgroundErrors 显示。
 */

export type LocalStore = {
  getQuery<Q extends FunctionReference<"query">>(query: Q, args?: Q["_args"]): Q["_returnType"] | undefined;
  setQuery<Q extends FunctionReference<"query">>(query: Q, args: Q["_args"], value: Q["_returnType"] | undefined): void;
};
export type Updater<A> = (store: LocalStore, args: A) => void;

type Op = { id: number; updater: Updater<unknown>; args: unknown };

let ops: Op[] = [];
let nextId = 1;
let version = 0;
const listeners = new Set<() => void>();

function notify() {
  version += 1;
  for (const l of listeners) l();
}

export function subscribePending(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
export const pendingVersion = () => version;
export const pendingCount = () => ops.length;

/** 加一个还没确认的修改；返回去掉它的函数 */
export function addPending<A>(updater: Updater<A>, args: A): () => void {
  const op: Op = { id: nextId++, updater: updater as Updater<unknown>, args };
  ops = [...ops, op];
  notify();
  return () => {
    const before = ops.length;
    ops = ops.filter((o) => o.id !== op.id);
    if (ops.length !== before) notify();
  };
}

const keyOf = (query: FunctionReference<"query">, args: unknown) => cacheKey(getFunctionName(query), args ?? {});

/** 某个 query 界面上该显示的值：base 依次套上所有还没确认的修改 */
export function applyPending(key: string, base: unknown): unknown {
  let value = base;
  for (const op of ops) {
    const store: LocalStore = {
      getQuery: (q, a) => {
        const k = keyOf(q, a);
        return (k === key ? value : readCached(k)) as never;
      },
      setQuery: (q, a, v) => {
        if (keyOf(q, a) === key) value = v;
      },
    };
    try {
      // 临时 id 已经换成真 id 的，按真 id 套（服务器的值里已经是真 id 了）
      op.updater(store, canonicalArgs(op.args));
    } catch {
      /* 某个乐观更新出错不影响别的，也不影响服务器上的修改 */
    }
  }
  return value;
}

/** 某个 query 现在界面上显示的值（删除前记下来，撤销时放回去用） */
export function currentValue<Q extends FunctionReference<"query">>(query: Q, args: Q["_args"]): Q["_returnType"] | undefined {
  const key = keyOf(query, args);
  return applyPending(key, readCached(key)) as Q["_returnType"] | undefined;
}

// ───────────── 后台出错：修改已经先显示了，服务器没收下时告诉用户 ─────────────

const errorListeners = new Set<(e: unknown) => void>();
export function onBackgroundError(l: (e: unknown) => void): () => void {
  errorListeners.add(l);
  return () => {
    errorListeners.delete(l);
  };
}
export function reportBackgroundError(e: unknown) {
  for (const l of errorListeners) l(e);
}
