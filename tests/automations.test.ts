import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { buildSummary } from "../convex/lib/dailySummary";
import { addDays, dayRange, localDate, nextRunAt, summaryDate, zonedTime } from "../convex/lib/schedule";
import { CXUQ, LYC, expectError, expectNoPrivateData, setup } from "./fixtures";

describe("时区计算", () => {
  test("某个时刻在不同时区是哪一天", () => {
    const t = Date.UTC(2026, 11, 10, 18, 18); // UTC 12-10 18:18 = 上海 12-11 02:18 = 纽约 12-10 13:18
    expect(localDate(t, "Asia/Shanghai")).toBe("2026-12-11");
    expect(localDate(t, "America/New_York")).toBe("2026-12-10");
  });
  test("某时区某天几点 → 时刻；一天的范围", () => {
    expect(zonedTime("2026-12-11", 2, 15, "Asia/Shanghai")).toBe(Date.UTC(2026, 11, 10, 18, 15));
    expect(zonedTime("2026-07-01", 0, 0, "America/New_York")).toBe(Date.UTC(2026, 6, 1, 4, 0)); // 夏令时 -4
    const [s, e] = dayRange("2026-12-10", "America/New_York");
    expect(e - s).toBe(86_400_000);
    // 夏令时切换那天只有 23 小时
    const [s2, e2] = dayRange("2026-03-08", "America/New_York");
    expect(e2 - s2).toBe(23 * 3_600_000);
  });
  test("下次运行时间、总结哪一天", () => {
    const now = Date.UTC(2026, 11, 10, 18, 0); // 上海 12-11 02:00
    expect(nextRunAt(2, 15, "Asia/Shanghai", now)).toBe(Date.UTC(2026, 11, 10, 18, 15));
    expect(nextRunAt(1, 0, "Asia/Shanghai", now)).toBe(Date.UTC(2026, 11, 11, 17, 0));
    expect(summaryDate("yesterday", "Asia/Shanghai", now)).toBe("2026-12-10");
    expect(summaryDate("today", "Asia/Shanghai", now)).toBe("2026-12-11");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("总结文字", () => {
  test("标题连成一句，描述按人分组", () => {
    const r = buildSummary(
      [
        { title: "A", person: "LYC" },
        { title: "B", person: "cxuq" },
        { title: "C", person: "LYC" },
        { title: "D", person: null },
      ],
      { prefix: "📝", noAssignee: "没有负责人", source: "来源：TaskTree" },
    );
    expect(r.title).toBe("📝 A、B、C、D");
    expect(r.description).toBe("【LYC】\n▸ A\n▸ C\n\n【cxuq】\n▸ B\n\n【没有负责人】\n▸ D\n\n来源：TaskTree");
  });
  test("标题太长截断", () => {
    const r = buildSummary([{ title: "字".repeat(500), person: null }], { prefix: "", noAssignee: "-", source: "-" });
    expect(r.title.length).toBe(200);
  });
});

async function completeAt(t: Awaited<ReturnType<typeof setup>>["t"], id: Id<"nodes">, at: number, assigneeId?: string) {
  await t.run((ctx) => ctx.db.patch(id, { status: "done", completedAt: at, assigneeId }));
}

describe("自动任务", () => {
  afterEach(() => {
    vi.useRealTimers();
    delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  });

  test("只有主人看得到、改得了；别人一律 NOT_FOUND", async () => {
    const { lyc, cxuq } = await setup();
    const id = await lyc.mutation(api.automations.create, { name: "每日总结", timeZone: "Asia/Shanghai" });
    expect((await lyc.query(api.automations.list, {})).map((a) => a._id)).toEqual([id]);
    expect(await cxuq.query(api.automations.list, {})).toEqual([]);
    await expectError(cxuq.query(api.automations.runs, { automationId: id }), "NOT_FOUND");
    await expectError(cxuq.query(api.automations.preview, { automationId: id }), "NOT_FOUND");
    await expectError(cxuq.mutation(api.automations.update, { automationId: id, enabled: true }), "NOT_FOUND");
    await expectError(cxuq.mutation(api.automations.runNow, { automationId: id }), "NOT_FOUND");
    await expectError(cxuq.mutation(api.automations.remove, { automationId: id }), "NOT_FOUND");
  });

  test("预览按时区取那天完成的任务，按人分组；打开后算出下次运行时间", async () => {
    const { t, lyc, ids } = await setup();
    const id = await lyc.mutation(api.automations.create, { name: "x", timeZone: "Asia/Shanghai" });
    await completeAt(t, ids.teamChild, Date.UTC(2026, 11, 10, 3, 0), CXUQ.subject); // 上海 12-10 11:00
    await completeAt(t, ids.personalChild, Date.UTC(2026, 11, 10, 17, 0), LYC.subject); // 上海 12-11 01:00，不算 10 号
    const p = await lyc.query(api.automations.preview, { automationId: id, date: "2026-12-10" });
    expect(p.tasks.map((x) => x.title)).toEqual(["雪票采购"]);
    expect(p.description).toContain("【cxuq】\n▸ 雪票采购");
    await lyc.mutation(api.automations.update, { automationId: id, enabled: true, hour: 2, minute: 15 });
    const a = (await lyc.query(api.automations.list, {}))[0];
    expect(a.nextRunAt).toBeGreaterThan(Date.now() - 1);
  });

  test("cxuq 的自动任务：勾不了私人空间，预览里也没有私人内容", async () => {
    vi.useFakeTimers();
    const { t, cxuq, ids } = await setup();
    const id = await cxuq.mutation(api.automations.create, { name: "x", timeZone: "Asia/Shanghai" });
    await expectError(cxuq.mutation(api.automations.update, { automationId: id, workspaceIds: [ids.personalWs] }), "NOT_FOUND");
    const at = Date.UTC(2026, 11, 10, 3, 0);
    await completeAt(t, ids.teamChild, at);
    await completeAt(t, ids.personalChild, at, LYC.subject);
    const p = await cxuq.query(api.automations.preview, { automationId: id, date: "2026-12-10" });
    expect(p.tasks.map((x) => x.title)).toEqual(["雪票采购"]);
    expectNoPrivateData(p, [ids.personalWs, ids.personalRoot, ids.personalChild]);
    const runId = await cxuq.mutation(api.automations.runNow, { automationId: id, date: "2026-12-10" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const runs = await cxuq.query(api.automations.runs, { automationId: id });
    expect(runs[0]._id).toBe(runId);
    expectNoPrivateData(runs, [ids.personalWs, ids.personalRoot, ids.personalChild]);
  });

  test("没接上日历：记成 NO_CALENDAR，不勾已写入日历；没有完成的任务：NO_TASKS", async () => {
    vi.useFakeTimers();
    const { t, lyc, ids } = await setup();
    const id = await lyc.mutation(api.automations.create, { name: "x", timeZone: "Asia/Shanghai" });
    await completeAt(t, ids.teamChild, Date.UTC(2026, 11, 10, 3, 0));
    await lyc.mutation(api.automations.runNow, { automationId: id, date: "2026-12-10" });
    await lyc.mutation(api.automations.runNow, { automationId: id, date: "2026-12-01" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const runs = await lyc.query(api.automations.runs, { automationId: id });
    expect(runs.map((r) => [r.date, r.code]).sort()).toEqual([["2026-12-01", "NO_TASKS"], ["2026-12-10", "NO_CALENDAR"]]);
    expect((await t.run((ctx) => ctx.db.get(ids.teamChild)))!.logged).toBeUndefined();
  });

  test("写进日历成功：勾上已写入日历；同一天再跑更新同一条事件", async () => {
    vi.useFakeTimers();
    const { t, lyc, ids } = await setup();
    const { privateKey } = await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["sign", "verify"],
    );
    const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", privateKey));
    const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der))}\n-----END PRIVATE KEY-----\n`;
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: "bot@x.iam.gserviceaccount.com", private_key: pem });
    const calls: { method: string; url: string }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ method: init.method ?? "GET", url });
      if (url.includes("oauth2")) return new Response(JSON.stringify({ access_token: "tok" }));
      return new Response(JSON.stringify({ id: "evt1" }));
    });
    const id = await lyc.mutation(api.automations.create, { name: "x", timeZone: "Asia/Shanghai" });
    await lyc.mutation(api.automations.update, { automationId: id, calendarId: LYC.email });
    await completeAt(t, ids.teamChild, Date.UTC(2026, 11, 10, 3, 0));
    await lyc.mutation(api.automations.runNow, { automationId: id, date: "2026-12-10" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    await lyc.mutation(api.automations.runNow, { automationId: id, date: "2026-12-10" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    vi.unstubAllGlobals();
    const runs = await lyc.query(api.automations.runs, { automationId: id });
    expect(runs.map((r) => r.code)).toEqual(["OK", "OK"]);
    expect(calls.filter((c) => c.url.includes("calendar")).map((c) => c.method)).toEqual(["POST", "PUT"]);
    expect((await t.run((ctx) => ctx.db.get(ids.teamChild)))!.logged).toBe(true);
    // 只有服务账号邮箱给前端，没有密钥
    const status = await lyc.query(api.automations.calendarStatus, {});
    expect(status).toEqual({ configured: true, serviceAccountEmail: "bot@x.iam.gserviceaccount.com", myEmail: LYC.email });
  });

  test("每个自动任务跟着自己的账号：只能写进自己的日历，cxuq 填 LYC 的邮箱被拒绝", async () => {
    const { lyc, cxuq } = await setup();
    const mine = await lyc.mutation(api.automations.create, { name: "x", timeZone: "Asia/Shanghai" });
    const theirs = await cxuq.mutation(api.automations.create, { name: "y", timeZone: "Asia/Shanghai" });
    await expectError(cxuq.mutation(api.automations.update, { automationId: theirs, calendarId: LYC.email }), "CALENDAR_NOT_YOURS");
    await cxuq.mutation(api.automations.update, { automationId: theirs, calendarId: CXUQ.email.toUpperCase() });
    expect((await cxuq.query(api.automations.list, {}))[0].config.calendarId).toBe(CXUQ.email);
    expect((await cxuq.query(api.automations.calendarStatus, {})).myEmail).toBe(CXUQ.email);
    // 各看各的
    expect((await lyc.query(api.automations.list, {})).map((a) => a._id)).toEqual([mine]);
    expect((await cxuq.query(api.automations.list, {})).map((a) => a._id)).toEqual([theirs]);
  });

  test("调度员：到点的打开着的才跑，跑完排到下一天", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 10, 18, 0)); // 上海 12-11 02:00
    const { t, lyc } = await setup();
    const on = await lyc.mutation(api.automations.create, { name: "on", timeZone: "Asia/Shanghai" });
    const off = await lyc.mutation(api.automations.create, { name: "off", timeZone: "Asia/Shanghai" });
    await lyc.mutation(api.automations.update, { automationId: on, enabled: true, hour: 2, minute: 15 });
    await t.mutation(internal.automationRuns.tick, {});
    expect(await lyc.query(api.automations.runs, { automationId: on })).toEqual([]);
    vi.setSystemTime(Date.UTC(2026, 11, 10, 18, 16));
    await t.mutation(internal.automationRuns.tick, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const runs = await lyc.query(api.automations.runs, { automationId: on });
    expect(runs.map((r) => [r.trigger, r.date])).toEqual([["schedule", "2026-12-10"]]);
    expect(await lyc.query(api.automations.runs, { automationId: off })).toEqual([]);
    const a = (await lyc.query(api.automations.list, {})).find((x) => x._id === on)!;
    expect(a.nextRunAt).toBe(Date.UTC(2026, 11, 11, 18, 15));
  });
});
