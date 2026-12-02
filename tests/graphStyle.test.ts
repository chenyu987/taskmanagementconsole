import { describe, expect, test } from "vitest";
import { assigneeOrder, DEFAULT_STYLE, edgeType, nodeColor, normalizeStyle, spaceOrder } from "../src/features/graph/style";
import type { OutlineNode } from "../src/features/outline/tree";

/** 图的样式设置：校验、连线类型、着色规则 */
const n = (extra: Partial<OutlineNode>): OutlineNode => ({ _id: "x", title: "x", type: "task", sortKey: "a0", workspaceId: "p", ...extra });

describe("graph style", () => {
  test("normalizeStyle：没有 / 不认识的值换成默认", () => {
    expect(normalizeStyle(null)).toEqual(DEFAULT_STYLE);
    expect(normalizeStyle({ colorBy: "status", shape: "hex", edge: "step" })).toEqual({ colorBy: "status", shape: "rounded", edge: "step", treeDir: "down" });
    expect(normalizeStyle({ treeDir: "up" }).treeDir).toBe("up");
    expect(normalizeStyle({ treeDir: "sideways" }).treeDir).toBe("down");
  });

  test("edgeType", () => {
    expect(edgeType({ ...DEFAULT_STYLE, edge: "curve" })).toBe("default");
    expect(edgeType({ ...DEFAULT_STYLE, edge: "step" })).toBe("smoothstep");
    expect(edgeType({ ...DEFAULT_STYLE, edge: "straight" })).toBe("straight");
  });

  test("nodeColor：默认不着色；状态用状态色；类型 / 空间用标记色，同一张图里的空间不撞色", () => {
    expect(nodeColor(n({ status: "done" }), DEFAULT_STYLE, [])).toBeNull();
    const byStatus = { ...DEFAULT_STYLE, colorBy: "status" as const };
    expect(nodeColor(n({ status: "blocked" }), byStatus, [])).toBe("var(--color-danger)");
    expect(nodeColor(n({ status: undefined }), byStatus, [])).toBeNull();
    const byType = { ...DEFAULT_STYLE, colorBy: "type" as const };
    expect(nodeColor(n({ type: "project" }), byType, [])).toBe("var(--color-mark-4)");
    expect(nodeColor(n({ type: "whatever" }), byType, [])).toMatch(/^var\(--color-mark-[1-6]\)$/);
    const bySpace = { ...DEFAULT_STYLE, colorBy: "workspace" as const };
    const spaces = spaceOrder([n({ workspaceId: "p" }), n({ workspaceId: "e" }), n({ workspaceId: "p" })]);
    expect(spaces).toEqual(["p", "e"]);
    expect(nodeColor(n({ workspaceId: "p" }), bySpace, spaces)).not.toBe(nodeColor(n({ workspaceId: "e" }), bySpace, spaces));
  });

  test("nodeColor 按负责人：没有负责人不着色；不同的人不撞色；顺序和节点先后无关", () => {
    const byWho = normalizeStyle({ colorBy: "assignee" });
    expect(byWho.colorBy).toBe("assignee");
    const who = assigneeOrder([n({ assigneeId: "u2" }), n({}), n({ assigneeId: "ai" }), n({ assigneeId: "u2" })]);
    expect(who).toEqual(["ai", "u2"]);
    expect(assigneeOrder([n({ assigneeId: "ai" }), n({ assigneeId: "u2" })])).toEqual(who);
    expect(nodeColor(n({}), byWho, [], who)).toBeNull();
    expect(nodeColor(n({ assigneeId: "ai" }), byWho, [], who)).not.toBe(nodeColor(n({ assigneeId: "u2" }), byWho, [], who));
  });
});
