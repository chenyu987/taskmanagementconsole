// 产品 2026-12-04 从 LifeOS 改名 TaskTree：本机存的设置（当前空间、撤销记录、依赖图手动加的任务……）
// 键名从 `lifeos.` 改成 `tasktree.`。第一次打开新版时搬过去，已经有新键的不覆盖。
const OLD = "lifeos.";
const NEW = "tasktree.";

export function migrateStorageKeys(storage?: Storage) {
  try {
    storage ??= localStorage;
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k?.startsWith(OLD)) keys.push(k);
    }
    for (const k of keys) {
      const next = NEW + k.slice(OLD.length);
      const v = storage.getItem(k);
      if (v !== null && storage.getItem(next) === null) storage.setItem(next, v);
      storage.removeItem(k);
    }
  } catch {
    // 隐私模式等拿不到 localStorage 时不影响启动
  }
}

migrateStorageKeys();
