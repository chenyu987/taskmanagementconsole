import { describe, expect, test } from "vitest";
import { fillFraction, formatNumber, normalizeNumberFormat } from "../src/features/tasks/numberFormat";
import { normalizeLayouts } from "../src/features/tasks/layout";

describe("数字的显示格式（numberFormat.ts）", () => {
  test("各种格式", () => {
    expect(formatNumber(12345.678, undefined)).toBe("12345.678");
    expect(formatNumber(12345.678, { decimals: 1 })).toBe("12345.7");
    expect(formatNumber(12345.6, { format: "comma" })).toBe("12,345.6");
    expect(formatNumber(0.425, { format: "percent" })).toBe("42.5%");
    expect(formatNumber(0.425, { format: "percent", decimals: 0 })).toBe("43%");
    expect(formatNumber(1234.5, { format: "usd" }, "en-US")).toBe("$1,234.50");
    expect(formatNumber(1234.5, { format: "cny", decimals: 0 }, "zh-CN")).toBe("¥1,235");
    expect(formatNumber(3, { decimals: 2 })).toBe("3.00");
  });

  test("条形 / 圆圈填多少：默认除以 100，百分比除以 1，超出按满", () => {
    expect(fillFraction(42, { display: "bar" })).toBeCloseTo(0.42);
    expect(fillFraction(0.42, { format: "percent", display: "ring" })).toBeCloseTo(0.42);
    expect(fillFraction(8, { display: "bar", divideBy: 10 })).toBeCloseTo(0.8);
    expect(fillFraction(300, { display: "bar" })).toBe(1);
    expect(fillFraction(-5, { display: "bar" })).toBe(0);
  });

  test("清理：去掉默认值和不认识的值；只有显示为条形 / 圆圈时才留除以和显示数字", () => {
    expect(normalizeNumberFormat({ format: "number", display: "number" })).toBeUndefined();
    expect(normalizeNumberFormat({ format: "yen", decimals: 9, divideBy: 10 })).toBeUndefined();
    expect(normalizeNumberFormat({ format: "usd", decimals: 2, display: "ring", divideBy: 8, showNumber: false })).toEqual({
      format: "usd",
      decimals: 2,
      display: "ring",
      divideBy: 8,
      showNumber: false,
    });
    expect(normalizeNumberFormat({ display: "bar", divideBy: -1, showNumber: true })).toEqual({ display: "bar" });
  });

  test("内置的预估 / 实际的格式存在 layouts 的 \"*\" 里；层级、标题这些列的格式丢掉", () => {
    const l = normalizeLayouts({ "*": { numberFormats: { estimate: { decimals: 1 }, depth: { decimals: 1 }, title: { format: "usd" } } } });
    expect(l["*"].numberFormats).toEqual({ estimate: { decimals: 1 } });
  });
});
