/**
 * 临时 id（像 Apple Notes 一样丝滑，LYC 2026-12-08）：新建节点时界面上立刻出现一行，用临时 id；
 * 服务器建好后把临时 id 换成真的 id。期间对这一行的操作（改标题、缩进、删除）先在界面上生效，
 * 发给服务器之前等真的 id（whenReal / resolveArgs）。
 *
 * 换 id 时 React 的 key 用 stableKey 保持不变，正在编辑的输入框不会重新挂载，光标不跳。
 */

export const TEMP_PREFIX = "optimistic:";

const real = new Map<string, string>();
const temp = new Map<string, string>(); // 真 id → 临时 id（只为 stableKey）
const waiters = new Map<string, { promise: Promise<string>; resolve: (id: string) => void; reject: (e: unknown) => void }>();
let seq = 0;

export function isTemp(id: unknown): id is string {
  return typeof id === "string" && id.startsWith(TEMP_PREFIX);
}

export function newTempId(): string {
  seq += 1;
  const id = `${TEMP_PREFIX}${Date.now().toString(36)}-${seq}-${Math.random().toString(36).slice(2, 7)}`;
  let resolve!: (id: string) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<string>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  // 没人等也不要报「未处理的 rejection」
  promise.catch(() => {});
  waiters.set(id, { promise, resolve, reject });
  return id;
}

/** 服务器建好了：临时 id → 真 id */
export function resolveTemp(tempId: string, realId: string) {
  real.set(tempId, realId);
  temp.set(realId, tempId);
  waiters.get(tempId)?.resolve(realId);
  waiters.delete(tempId);
}

/** 服务器没建成：等这个 id 的操作一起失败 */
export function failTemp(tempId: string, error: unknown) {
  waiters.get(tempId)?.reject(error);
  waiters.delete(tempId);
}

/** 已经知道真 id 就换成真的，否则原样 */
export function canonical<T>(id: T): T {
  return (isTemp(id) ? ((real.get(id) as T | undefined) ?? id) : id) as T;
}

/** React key：真 id 是从临时 id 换来的就继续用临时 id，组件不重新挂载 */
export function stableKey(id: string): string {
  return temp.get(id) ?? id;
}

/** 等到真 id（不是临时 id 就直接返回） */
export function whenReal(id: string): Promise<string> {
  if (!isTemp(id)) return Promise.resolve(id);
  const r = real.get(id);
  if (r) return Promise.resolve(r);
  const w = waiters.get(id);
  return w ? w.promise : Promise.reject(new Error("UNKNOWN_TEMP_ID"));
}

/** 把参数里所有已知的临时 id 换成真的（同步，界面上的乐观更新用） */
export function canonicalArgs<T>(value: T): T {
  if (isTemp(value)) return canonical(value);
  if (Array.isArray(value)) return value.map(canonicalArgs) as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, canonicalArgs(v)])) as T;
  }
  return value;
}

function collect(value: unknown, out: Set<string>) {
  if (isTemp(value)) out.add(value);
  else if (Array.isArray(value)) value.forEach((v) => collect(v, out));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => collect(v, out));
}

/** 发给服务器之前：等参数里的临时 id 都有了真 id，再换掉 */
export async function resolveArgs<T>(value: T): Promise<T> {
  const ids = new Set<string>();
  collect(value, ids);
  if (ids.size === 0) return value;
  await Promise.all([...ids].map(whenReal));
  return canonicalArgs(value);
}
