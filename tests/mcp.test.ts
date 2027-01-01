import { describe, expect, test } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { CXUQ, LYC, SECRET, expectError, expectNoPrivateData, setup } from "./fixtures";

/** MCP 服务器（convex/mcp.ts）：用 API token 走同一批公开函数，权限和本人完全一样 */
async function withTokens() {
  const s = await setup();
  const lycToken = (await s.t.action(internal.apiTokens.issue, { email: LYC.email, name: "test" })).token;
  const cxuqToken = (await s.t.action(internal.apiTokens.issue, { email: CXUQ.email, name: "test" })).token;
  let n = 0;
  const rpc = async (token: string | null, method: string, params?: unknown) => {
    const res = await s.t.fetch("/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method, params }),
    });
    return { status: res.status, body: res.status === 202 ? null : await res.json() };
  };
  const call = async (token: string, name: string, args: Record<string, unknown> = {}) => {
    const { body } = await rpc(token, "tools/call", { name, arguments: args });
    const r = body.result;
    return { error: r.isError ? (r.content[0].text as string) : null, data: r.isError ? null : JSON.parse(r.content[0].text) };
  };
  return { ...s, lycToken, cxuqToken, rpc, call };
}

describe("MCP 服务器", () => {
  test("没有 token、错的 token、吊销的 token 一律 401", async () => {
    const { t, rpc } = await withTokens();
    expect((await rpc(null, "tools/list")).status).toBe(401);
    expect((await rpc("tmc_fake", "tools/list")).status).toBe(401);
    const { token, tokenId } = await t.action(internal.apiTokens.issue, { email: LYC.email, name: "x" });
    expect((await rpc(token, "tools/list")).status).toBe(200);
    await t.mutation(internal.apiTokens.revoke, { tokenId: tokenId as never });
    expect((await rpc(token, "tools/list")).status).toBe(401);
  });

  test("握手：initialize、tools/list、不认识的方法", async () => {
    const { rpc, lycToken } = await withTokens();
    const init = await rpc(lycToken, "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "0" } });
    expect(init.body.result).toMatchObject({ protocolVersion: "2025-03-26", serverInfo: { name: "tasktree" }, capabilities: { tools: {} } });
    const tools = (await rpc(lycToken, "tools/list")).body.result.tools.map((x: { name: string }) => x.name);
    expect(tools).toEqual(expect.arrayContaining(["list_tasks", "today", "get_node", "create_task", "update_node", "link"]));
    expect(tools).not.toContain("delete_node");
    expect((await rpc(lycToken, "nope")).body.error.code).toBe(-32601);
  });

  test("通知没有 id：回 202，不回内容", async () => {
    const { t, lycToken } = await withTokens();
    const res = await t.fetch("/mcp", {
      method: "POST",
      headers: { Authorization: `Bearer ${lycToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    });
    expect(res.status).toBe(202);
  });

  test("新建、修改、评论、连线：和网页上一样生效，变更记录里记成 AI", async () => {
    const { lyc, call, lycToken, ids } = await withTokens();
    const created = await call(lycToken, "create_task", { title: "AI 建的任务", space: "EverHarvest", due_date: "2026-12-10", assignee: "me" });
    expect(created.error).toBeNull();
    const id = created.data.id;
    // 没传状态就不填状态
    let node = await lyc.query(api.nodes.get, { nodeId: id });
    expect(node).toMatchObject({ title: "AI 建的任务", type: "task", dueDate: "2026-12-10", assigneeId: LYC.subject });
    expect(node.status).toBeUndefined();

    expect((await call(lycToken, "update_node", { id, status: "in_progress", priority: "p1", due_date: null })).error).toBeNull();
    node = await lyc.query(api.nodes.get, { nodeId: id });
    expect(node).toMatchObject({ status: "in_progress", priority: "p1" });
    expect(node.dueDate).toBeUndefined();

    expect((await call(lycToken, "add_comment", { id, body: "进度不错" })).error).toBeNull();
    const link = await call(lycToken, "link", { from_id: id, to_id: ids.teamChild, kind: "depends_on" });
    expect(link.data.link_id).toBeTruthy();

    const found = await call(lycToken, "search", { query: "AI 建的任务" });
    expect(found.data[0]).toMatchObject({ id, space: "EverHarvest", type: "task" });

    const listed = await call(lycToken, "list_tasks", { query: "AI 建的" });
    expect(listed.data.tasks[0]).toMatchObject({ id, status: "in_progress", space: "EverHarvest", assignee: expect.any(String) });
    expect(listed.data.tasks[0].depends_on[0].id).toBe(ids.teamChild);

    const log = await lyc.query(api.activity.forNode, { nodeId: id });
    expect(log.length).toBeGreaterThan(0);
    expect(log.every((x) => x.actorKind === "ai")).toBe(true);

    // 错误作为工具结果返回（isError），不是协议错误
    expect((await call(lycToken, "update_node", { id, status: "nope" })).error).toMatch(/status/);
    expect((await call(lycToken, "get_node", { id: "not-an-id" })).error).toMatch(/NOT_FOUND/);
  });

  test("新加的状态：list_spaces 列出来，update_node / create_task 按名字设，list_tasks 返回 status_label", async () => {
    const { lyc, call, lycToken, ids } = await withTokens();
    const builtin = (["backlog", "pending", "in_progress", "blocked", "done", "cancelled"] as const).map((id) => ({ id, base: id }));
    await lyc.mutation(api.statuses.save, { workspaceId: ids.teamWs, options: [...builtin, { id: "s_verify", base: "in_progress", name: "待验证" }] });
    const spaces = await call(lycToken, "list_spaces");
    const team = spaces.data.find((w: { name: string }) => w.name === "EverHarvest");
    expect(team.statuses).toEqual(expect.arrayContaining([{ value: "待验证", name: "待验证", counts_as: "in_progress" }]));

    expect((await call(lycToken, "update_node", { id: ids.teamChild, status: "待验证" })).error).toBeNull();
    const listed = await call(lycToken, "list_tasks", { space: "EverHarvest" });
    expect(listed.data.tasks.find((x: { id: string }) => x.id === ids.teamChild)).toMatchObject({ status: "in_progress", status_label: "待验证" });

    const created = await call(lycToken, "create_task", { title: "要验证的", space: "EverHarvest", status: "待验证" });
    expect(await lyc.query(api.nodes.get, { nodeId: created.data.id })).toMatchObject({ status: "in_progress" });
    // 私人空间没有这个状态
    expect((await call(lycToken, "update_node", { id: ids.personalChild, status: "待验证" })).error).toMatch(/status/);
  });

  test("cxuq 的 token 读不到私人内容，也写不进私人节点", async () => {
    const { call, cxuqToken, ids } = await withTokens();
    const privateIds = [ids.personalWs, ids.personalRoot, ids.personalChild];
    for (const [name, args] of [
      ["list_spaces", {}],
      ["list_tasks", { include_done: true, limit: 500 }],
      ["today", { date: "2026-12-03" }],
      ["get_node", { id: ids.teamRoot }],
      ["search", { query: SECRET }],
      ["search", { query: "健康" }],
    ] as const) {
      const r = await call(cxuqToken, name, args);
      expect(r.error, name).toBeNull();
      expectNoPrivateData(r.data, privateIds);
      expect(JSON.stringify(r.data)).not.toContain(SECRET);
    }
    // 私人节点：不存在和无权一样，都是 NOT_FOUND
    expect((await call(cxuqToken, "get_node", { id: ids.personalChild })).error).toMatch(/NOT_FOUND/);
    expect((await call(cxuqToken, "update_node", { id: ids.personalChild, title: "x" })).error).toMatch(/NOT_FOUND/);
    expect((await call(cxuqToken, "create_task", { title: "x", parent_id: ids.personalRoot })).error).toMatch(/NOT_FOUND/);
    expect((await call(cxuqToken, "create_task", { title: "x", space: "私人" })).error).toMatch(/找不到空间/);
    expect((await call(cxuqToken, "link", { from_id: ids.teamChild, to_id: ids.personalChild, kind: "serves" })).error).toMatch(/NOT_FOUND/);
  });

  test("网页上的函数不带 token 时照旧要登录", async () => {
    const { t } = await withTokens();
    await expectError(t.query(api.tasks.list, {}), "UNAUTHENTICATED");
    await expectError(t.query(api.tasks.list, { apiToken: "tmc_fake" }), "UNAUTHENTICATED");
  });
});
