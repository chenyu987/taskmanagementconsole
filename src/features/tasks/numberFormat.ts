/**
 * 数字属性怎么显示（像 Notion 表头菜单的「编辑属性」，LYC 2026-12-07）：数字格式、小数位数、显示为数字 / 条形 / 圆圈。
 * 自定义属性存在属性上（convex/properties.ts 的 numberFormat，这个空间的人看到的都一样）；
 * 内置的预估 / 实际工时存在自己的视图设置里（layouts 的 "*" 键的 numberFormats，只影响自己）。
 * 只改显示，值本身不动。纯函数，tests/numberFormat.test.ts。
 */
export type NumberStyle = "number" | "comma" | "percent" | "usd" | "cad" | "cny" | "eur";
export const NUMBER_STYLES: readonly NumberStyle[] = ["number", "comma", "percent", "usd", "cad", "cny", "eur"];
export type NumberDisplay = "number" | "bar" | "ring";
export const NUMBER_DISPLAYS: readonly NumberDisplay[] = ["number", "bar", "ring"];
export const DECIMAL_CHOICES = [0, 1, 2, 3, 4] as const;

export type NumberFormat = {
  /** 不设 = 数字 */
  format?: NumberStyle;
  /** 小数位数 0–6；不设 = 默认（有几位显示几位） */
  decimals?: number;
  /** 不设 = 数字 */
  display?: NumberDisplay;
  /** 条形 / 圆圈：值除以多少算满（不设 = 百分比 1，其他 100） */
  divideBy?: number;
  /** 条形 / 圆圈旁边显示数字；不设 = 显示 */
  showNumber?: boolean;
};

const CURRENCY: Partial<Record<NumberStyle, string>> = { usd: "USD", cad: "CAD", cny: "CNY", eur: "EUR" };

/** 存之前 / 读出来之后清理：去掉不认识的值和默认值；什么都没设就是 undefined */
export function normalizeNumberFormat(raw: unknown): NumberFormat | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const f: NumberFormat = {};
  if (NUMBER_STYLES.includes(o.format as NumberStyle) && o.format !== "number") f.format = o.format as NumberStyle;
  if (typeof o.decimals === "number" && Number.isInteger(o.decimals) && o.decimals >= 0 && o.decimals <= 6) f.decimals = o.decimals;
  if (NUMBER_DISPLAYS.includes(o.display as NumberDisplay) && o.display !== "number") f.display = o.display as NumberDisplay;
  if (f.display && typeof o.divideBy === "number" && Number.isFinite(o.divideBy) && o.divideBy > 0) f.divideBy = o.divideBy;
  if (f.display && o.showNumber === false) f.showNumber = false;
  return Object.keys(f).length ? f : undefined;
}

/** 按格式把数字写成字符串：12345.6 → "12,345.6" / "$12,345.60" / "50%"（0.5）…… */
export function formatNumber(n: number, fmt: NumberFormat | undefined, locale = "zh-CN"): string {
  const style = fmt?.format ?? "number";
  const d = fmt?.decimals;
  const digits = d === undefined ? {} : { minimumFractionDigits: d, maximumFractionDigits: d };
  if (style === "number") {
    // 纯数字不加千位分隔符（和 Notion 一样）；小数位数照样生效
    return new Intl.NumberFormat("en-US", { useGrouping: false, maximumFractionDigits: 6, ...digits }).format(n);
  }
  if (style === "comma") return new Intl.NumberFormat("en-US", { maximumFractionDigits: 6, ...digits }).format(n);
  if (style === "percent") return new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 6, ...digits }).format(n);
  const currency = CURRENCY[style]!;
  return new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay: "symbol", ...digits }).format(n);
}

/** 条形 / 圆圈填了多少（0–1） */
export function fillFraction(n: number, fmt: NumberFormat | undefined): number {
  const by = fmt?.divideBy ?? (fmt?.format === "percent" ? 1 : 100);
  const x = n / by;
  return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
}

/** 条形 / 圆圈默认除以多少（编辑框里的占位） */
export const defaultDivideBy = (fmt: NumberFormat | undefined) => (fmt?.format === "percent" ? 1 : 100);
