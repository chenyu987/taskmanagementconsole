/**
 * 秒开（LYC 2026-12-08「打开的时候秒开」）：把每个 Convex query 最近一次的结果存在这台设备上（IndexedDB），
 * 下次打开 App 先显示这份，同时在后台连服务器，新数据回来再换上（stale-while-revalidate）。
 *
 * - 启动时（main.tsx，渲染之前）一次读进内存，之后组件同步取，第一帧就有内容。
 * - 只存当前账号自己能看到的数据（就是页面上显示过的），按账号分开：换账号、退出登录时清掉。
 * - 写入是攒一下再写（约 1 秒），页面藏到后台时立刻写，不拖慢操作。
 * - 条目有上限，最久没用的先丢。
 */

const DB_NAME = "tasktree-cache";
const STORE = "queries";
const USER_KEY = "tasktree.cacheUser";
/** Convex 的通行证（JWT），src/lib/ConvexAuth.tsx 用；退出登录时一起清 */
export const TOKEN_KEY = "tasktree.convexToken";
const MAX_ENTRIES = 80;
const FLUSH_DELAY = 1000;

type Entry = { key: string; value: unknown; at: number };

const mem = new Map<string, Entry>();
const dirty = new Set<string>();
let user: string | null = readUser();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
/** 退出登录之后、下一个账号确认之前不收：上一个账号的页面还没卸下时还会有结果回来 */
let blocked = false;
let dbPromise: Promise<IDBDatabase | null> | null = null;

function readUser(): string | null {
  try {
    return localStorage.getItem(USER_KEY);
  } catch {
    return null;
  }
}

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "key" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

/** 启动时读进内存。最多等 400ms：IndexedDB 卡住也不挡着打开 App。 */
export async function loadQueryCache(): Promise<void> {
  if (!user) return;
  const load = (async () => {
    const db = await openDb();
    if (!db) return;
    const entries = await new Promise<Entry[]>((resolve) => {
      try {
        const req = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
        req.onsuccess = () => resolve(req.result as Entry[]);
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
    for (const e of entries) if (!mem.has(e.key)) mem.set(e.key, e);
  })();
  await Promise.race([load, new Promise((r) => setTimeout(r, 400))]);
}

export function cacheKey(name: string, args: unknown): string {
  return `${name}|${JSON.stringify(args ?? {})}`;
}

export function readCached(key: string): unknown {
  return mem.get(key)?.value;
}

/** 记下一个 query 的最新结果（内存立刻有，磁盘稍后写） */
export function writeCached(key: string, value: unknown) {
  if (blocked) return;
  if (mem.get(key)?.value === value) return;
  mem.set(key, { key, value, at: Date.now() });
  if (!user) return; // 还不知道是谁：先只放内存，知道了再写（setCacheUser）
  dirty.add(key);
  scheduleFlush();
}

/**
 * 登录后知道是谁了（viewer.me）：换了账号就把上一个账号的缓存清掉。
 * 第一次登录时内存里已经有的结果一起写下去。
 */
export function setCacheUser(userId: string) {
  if (user === userId && !blocked) return;
  if (user !== null || blocked) {
    // 换了账号：上一个账号的数据一条都不留
    mem.clear();
    dirty.clear();
    void clearDisk();
  } else {
    for (const k of mem.keys()) dirty.add(k);
  }
  user = userId;
  blocked = false;
  try {
    localStorage.setItem(USER_KEY, userId);
  } catch {
    /* 记不住也不影响：下次打开只是没有缓存 */
  }
  scheduleFlush();
}

/** 退出登录：内存和磁盘都清掉 */
export function clearQueryCache() {
  mem.clear();
  dirty.clear();
  user = null;
  blocked = true;
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = null;
  try {
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* 同上 */
  }
  void clearDisk();
}

async function clearDisk() {
  const db = await openDb();
  if (!db) return;
  try {
    db.transaction(STORE, "readwrite").objectStore(STORE).clear();
  } catch {
    /* 清不掉下次换账号时会再清 */
  }
}

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => void flush(), FLUSH_DELAY);
}

async function flush() {
  flushTimer = null;
  if (!user || dirty.size === 0) return;
  const keys = [...dirty];
  dirty.clear();
  // 超过上限：最久没更新的先丢
  const drop: string[] = [];
  if (mem.size > MAX_ENTRIES) {
    const old = [...mem.values()].sort((a, b) => a.at - b.at).slice(0, mem.size - MAX_ENTRIES);
    for (const e of old) {
      mem.delete(e.key);
      drop.push(e.key);
    }
  }
  const db = await openDb();
  if (!db) return;
  try {
    const store = db.transaction(STORE, "readwrite").objectStore(STORE);
    for (const k of keys) {
      const e = mem.get(k);
      if (e) store.put(e);
    }
    for (const k of drop) store.delete(k);
  } catch {
    /* 存不下（隐私模式、空间满）：只是下次没有缓存 */
  }
}

// 页面藏到后台（切 App、锁屏）时立刻写，不等定时器
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void flush();
  });
}
