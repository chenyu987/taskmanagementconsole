import { describe, expect, test } from "vitest";
import type { Task } from "../src/features/tasks/model";
import { addEdit, applyEdits, resolveEdit, type OfflineEdits } from "../src/lib/offlineEdits";

const task = (extra: Partial<Task>) => ({ _id: "t1", title: "买雪票", workspaceId: "w", status: "pending", ...extra }) as unknown as Task;
const empty: OfflineEdits = { userId: "u", edits: [] };

describe("离线改任务字段（offlineEdits）", () => {
  test("同一个任务的修改合成一条；base 只记第一次改之前的值；改回原值就不用同步", () => {
    const t = task({ dueDate: "2026-12-05" });
    let s = addEdit(empty, t, { status: "in_progress" }, 1);
    s = addEdit(s, t, { status: "done", dueDate: null }, 2);
    expect(s.edits).toEqual([{ nodeId: "t1", patch: { status: "done", dueDate: null }, base: { status: "pending", dueDate: "2026-12-05" }, at: 2 }]);
    s = addEdit(s, t, { dueDate: "2026-12-05" }, 3);
    expect(s.edits[0].patch).toEqual({ status: "done" });
    s = addEdit(s, t, { status: "pending" }, 4);
    expect(s.edits).toEqual([]);
    // 不认识的字段不进队列
    expect(addEdit(empty, t, { foo: 1 } as never).edits).toEqual([]);
  });

  test("离线页面显示套上修改后的值；null = 清空", () => {
    const s = addEdit(empty, task({ dueDate: "2026-12-05" }), { status: "done", dueDate: null });
    const [shown] = applyEdits([task({ dueDate: "2026-12-05" })], s.edits);
    expect(shown.status).toBe("done");
    expect(shown.dueDate).toBeUndefined();
  });

  test("联网后：没人动过的字段写回；已经一样的跳过；别人改过的以服务器为准", () => {
    const s = addEdit(empty, task({ dueDate: "2026-12-05", priority: "p1" }), { status: "done", dueDate: null, priority: "p0", title: "新标题" });
    const r = resolveEdit(s.edits[0], { status: "pending", dueDate: "2026-12-09", priority: "p0", title: "买雪票" });
    expect(r.patch).toEqual({ status: "done", title: "新标题" });
    expect(r.conflicts).toEqual(["dueDate"]);
  });
});
