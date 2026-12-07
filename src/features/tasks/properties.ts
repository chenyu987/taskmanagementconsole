import type { NumberFormat } from "./numberFormat";

/**
 * 自定义属性（像 Notion 的属性，convex/properties.ts）的前端纯函数：值的解读、比较、分组、筛选。
 * 表格里自定义属性的列 id 是 "p:<属性 id>"（PropKey），和内置列（title、status……）放在一起。
 * 改过类型的属性，旧值按新类型读不懂时当作没填（单选 ↔ 多选 ↔ 状态之间能读懂，选项还在就保留）。
 */
export type PropertyType = "text" | "number" | "select" | "multi_select" | "status" | "person" | "date" | "checkbox" | "url";
export const PROPERTY_TYPES: PropertyType[] = ["text", "number", "select", "multi_select", "status", "person", "date", "checkbox", "url"];
export type StatusGroup = "todo" | "doing" | "done";
export const STATUS_GROUPS: StatusGroup[] = ["todo", "doing", "done"];
export type PropOption = { id: string; name: string; group?: StatusGroup };
export type PropertyDef = { _id: string; workspaceId: string; name: string; type: PropertyType; options: PropOption[]; numberFormat?: NumberFormat };
export type PropDefs = ReadonlyMap<string, PropertyDef>;

export type PropKey = `p:${string}`;
export const propKey = (id: string): PropKey => `p:${id}`;
export const isPropKey = (s: unknown): s is PropKey => typeof s === "string" && s.startsWith("p:") && s.length > 2 && s.length <= 64;
export const propIdOf = (k: PropKey) => k.slice(2);

/** 有值的任务形状（只用到 props，避免和 model.ts 互相引用） */
type HasProps = { props?: Record<string, unknown> };

export type PropValue = string | number | boolean | string[];

/** 按属性当前的类型读出值；没填或读不懂是 undefined */
export function readProp(t: HasProps, def: PropertyDef): PropValue | undefined {
  const v = t.props?.[def._id];
  const ids = new Set(def.options.map((o) => o.id));
  switch (def.type) {
    case "text":
    case "url":
    case "person":
      return typeof v === "string" && v ? v : undefined;
    case "date":
      return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined;
    case "number":
      return typeof v === "number" && Number.isFinite(v) ? v : undefined;
    case "checkbox":
      return v === true ? true : undefined;
    case "select":
    case "status": {
      // 从多选改成单选：取第一个
      const x = Array.isArray(v) ? v[0] : v;
      return typeof x === "string" && ids.has(x) ? x : undefined;
    }
    case "multi_select": {
      // 从单选改成多选：一个值当作一项
      const arr = Array.isArray(v) ? v : [v];
      const xs = arr.filter((x): x is string => typeof x === "string" && ids.has(x));
      return xs.length ? xs : undefined;
    }
  }
}

/** 能按它分组的类型（单值、选项有限） */
export const GROUPABLE: ReadonlySet<PropertyType> = new Set(["select", "status", "person", "checkbox"]);

/** 分组键：选项 id / 人 id / "1"；没值 = "" */
export function propGroupKey(t: HasProps, def: PropertyDef): string {
  const v = readProp(t, def);
  if (v === undefined) return "";
  return v === true ? "1" : String(v);
}

/** 分组顺序：状态按「未开始 → 进行中 → 完成」，选项按设置里的顺序 */
export function propGroupOrder(def: PropertyDef): string[] | undefined {
  if (def.type === "status") return orderedStatus(def.options).map((o) => o.id);
  if (def.type === "select") return def.options.map((o) => o.id);
  if (def.type === "checkbox") return ["1"];
  return undefined;
}

export function orderedStatus(options: readonly PropOption[]): PropOption[] {
  return STATUS_GROUPS.flatMap((g) => options.filter((o) => (o.group ?? "todo") === g));
}

/** 升序比较（没填的由调用方放最后） */
export function compareProp(a: HasProps, b: HasProps, def: PropertyDef): number {
  const x = readProp(a, def);
  const y = readProp(b, def);
  if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1;
  if (def.type === "select" || def.type === "status") {
    const order = propGroupOrder(def)!;
    return order.indexOf(x as string) - order.indexOf(y as string);
  }
  if (def.type === "multi_select") {
    const name = (v: PropValue) => (v as string[]).map((id) => def.options.find((o) => o.id === id)?.name ?? "").join(",");
    return name(x).localeCompare(name(y));
  }
  if (typeof x === "number" && typeof y === "number") return x - y;
  return String(x).localeCompare(String(y));
}

/** 筛选用的文字（文字 / 链接属性的「包含」） */
export function propText(t: HasProps, def: PropertyDef): string {
  const v = readProp(t, def);
  if (v === undefined) return "";
  if (Array.isArray(v)) return v.join(",");
  return String(v);
}

/** 新选项的 id：短且在这个属性里不重复 */
export function newOptionId(options: readonly PropOption[]): string {
  const used = new Set(options.map((o) => o.id));
  for (let i = 0; ; i++) {
    const id = Math.random().toString(36).slice(2, 8) + (i || "");
    if (!used.has(id)) return id;
  }
}
