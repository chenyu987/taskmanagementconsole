// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, test } from "vitest";
import { isEnterKey, isImeComposing } from "../src/lib/keys";

/**
 * 中文输入法：打字时按回车是确认输入法里的英文 / 选字，不能当成「提交 / 新建 / 换行」。
 * LYC 2026-12-08：这个问题反复出现过好几次，以后不能再有。
 */
describe("isEnterKey", () => {
  test("普通回车", () => {
    expect(isEnterKey({ key: "Enter", keyCode: 13, nativeEvent: { isComposing: false, keyCode: 13 } })).toBe(true);
  });
  test("输入法选字中的回车（Chrome：isComposing = true）", () => {
    expect(isEnterKey({ key: "Enter", keyCode: 229, nativeEvent: { isComposing: true, keyCode: 229 } })).toBe(false);
  });
  test("Safari：compositionend 之后的那次回车 isComposing 已是 false，但 keyCode 是 229", () => {
    expect(isEnterKey({ key: "Enter", keyCode: 229, nativeEvent: { isComposing: false, keyCode: 229 } })).toBe(false);
  });
  test("原生 KeyboardEvent 也能用", () => {
    expect(isEnterKey({ key: "Enter", isComposing: true })).toBe(false);
    expect(isImeComposing({ key: "a", keyCode: 229 })).toBe(true);
    expect(isEnterKey({ key: "Enter" })).toBe(true);
  });
  test("别的键不是回车", () => {
    expect(isEnterKey({ key: "Tab" })).toBe(false);
  });
});

/** 守卫：src/ 里判断回车只能用 isEnterKey，不能直接写 e.key === "Enter"（ESLint 也拦一次）。 */
const SRC = join(__dirname, "..", "src");
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return walk(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

describe("判断回车都经过 isEnterKey", () => {
  for (const file of walk(SRC)) {
    const rel = relative(SRC, file).replaceAll("\\", "/");
    if (rel === "lib/keys.ts") continue;
    const src = readFileSync(file, "utf8");
    if (!src.includes("Enter")) continue;
    test(rel, () => {
      const bad = src
        .split("\n")
        .map((line, i) => ({ line, n: i + 1 }))
        .filter(({ line }) => /(===|!==|==|!=)\s*["'`]Enter["'`]|["'`]Enter["'`]\s*(===|!==|==|!=)|case\s+["'`]Enter["'`]/.test(line));
      expect(bad.map(({ n, line }) => `${n}: ${line.trim()}`)).toEqual([]);
    });
  }
});
