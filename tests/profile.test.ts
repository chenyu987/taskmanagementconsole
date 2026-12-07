import { describe, expect, test } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { CXUQ, LYC, setup } from "./fixtures";

describe("profile（设置页：我的账号）", () => {
  test("只读到自己的邮箱和显示名", async () => {
    const { t } = await setup();
    const me = await t.withIdentity(CXUQ).query(api.profile.get, {});
    expect(me.email).toBe(CXUQ.email);
    expect(me.fallbackName).toBe("cxuq");
    expect(JSON.stringify(me)).not.toContain(LYC.email);
  });

  test("改显示名只改自己的全部成员资格，空字符串恢复默认", async () => {
    const { t } = await setup();
    await t.withIdentity(LYC).mutation(api.profile.setDisplayName, { name: "  Lucas  " });
    const rows = await t.run((ctx) => ctx.db.query("memberships").collect());
    for (const m of rows) expect(m.displayName).toBe(m.userId === LYC.subject ? "Lucas" : undefined);
    expect((await t.withIdentity(LYC).query(api.profile.get, {})).displayName).toBe("Lucas");

    await t.withIdentity(LYC).mutation(api.profile.setDisplayName, { name: " " });
    expect((await t.withIdentity(LYC).query(api.profile.get, {})).displayName).toBeNull();
  });

  test("太长的名字拒绝", async () => {
    const { t } = await setup();
    await expect(t.withIdentity(LYC).mutation(api.profile.setDisplayName, { name: "x".repeat(41) })).rejects.toThrow(/INVALID_VALUE/);
  });

  test("改邮箱：别人在用的邮箱算被占用；改完自己全部成员资格的 email 都换成新的", async () => {
    const { t } = await setup();
    expect(await t.query(internal.profile.emailTakenByOthers, { userId: LYC.subject, email: CXUQ.email })).toBe(true);
    expect(await t.query(internal.profile.emailTakenByOthers, { userId: LYC.subject, email: " LYC@example.com " })).toBe(false);
    expect(await t.query(internal.profile.emailTakenByOthers, { userId: LYC.subject, email: "new@example.com" })).toBe(false);

    const n = await t.mutation(internal.profile.changeMemberEmail, { userId: LYC.subject, email: " New@Example.com" });
    expect(n).toBeGreaterThan(0);
    const rows = await t.run((ctx) => ctx.db.query("memberships").collect());
    for (const m of rows) expect(m.email).toBe(m.userId === LYC.subject ? "new@example.com" : CXUQ.email);
    expect((await t.withIdentity(LYC).query(api.profile.get, {})).email).toBe("new@example.com");
  });
});
