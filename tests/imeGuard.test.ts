// @vitest-environment node
import { describe, expect, test } from "vitest";
import { installImeEnterGuard } from "../src/lib/keys";

/**
 * 全站兜底（LYC 2026-12-09，笔记编辑器里输入法回车被当成换行）：输入法确认选字的回车，
 * 后面的监听器（我们的 onKeyDown、BlockNote / ProseMirror 等第三方编辑器）都收不到。
 */
function key(init: { key: string; keyCode?: number; isComposing?: boolean }) {
  const e = new Event("keydown", { bubbles: true, cancelable: true });
  Object.assign(e, { keyCode: 13, isComposing: false, ...init });
  return e;
}

function setup() {
  const target = new EventTarget();
  const uninstall = installImeEnterGuard(target);
  const seen: string[] = [];
  target.addEventListener("keydown", (e) => seen.push((e as KeyboardEvent).key));
  let submitted = 0;
  target.addEventListener("submit", () => (submitted += 1));
  return { target, uninstall, seen, submitted: () => submitted };
}

describe("installImeEnterGuard", () => {
  test("Safari：确认选字的回车（isComposing = false，keyCode = 229）谁都收不到，也不 preventDefault", () => {
    const { target, seen } = setup();
    const e = key({ key: "Enter", keyCode: 229 });
    target.dispatchEvent(e);
    expect(seen).toEqual([]);
    expect(e.defaultPrevented).toBe(false);
  });
  test("Chrome：选字中的回车（isComposing = true）也拦下", () => {
    const { target, seen } = setup();
    target.dispatchEvent(key({ key: "Enter", keyCode: 229, isComposing: true }));
    expect(seen).toEqual([]);
  });
  test("选字时的 Esc 只取消输入法，不关抽屉", () => {
    const { target, seen } = setup();
    target.dispatchEvent(key({ key: "Escape", keyCode: 229, isComposing: true }));
    target.dispatchEvent(key({ key: "Escape", keyCode: 27 }));
    expect(seen).toEqual(["Escape"]);
  });
  test("普通回车、输入法里的其他键照常传下去", () => {
    const { target, seen } = setup();
    target.dispatchEvent(key({ key: "Enter" }));
    target.dispatchEvent(key({ key: "a", keyCode: 229, isComposing: true }));
    expect(seen).toEqual(["Enter", "a"]);
  });
  test("紧跟着输入法回车的表单提交被拦下，普通提交不拦", () => {
    const { target, submitted } = setup();
    target.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(submitted()).toBe(1);
    target.dispatchEvent(key({ key: "Enter", keyCode: 229 }));
    const s = new Event("submit", { cancelable: true });
    target.dispatchEvent(s);
    expect(submitted()).toBe(1);
    expect(s.defaultPrevented).toBe(true);
  });
  test("main.tsx 一启动就装上", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/main.tsx", "utf8")).toMatch(/^installImeEnterGuard\(\);$/m);
  });
});
