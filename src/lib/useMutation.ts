import { useMutation as useConvexMutation } from "convex/react";
import type { FunctionReference, FunctionReturnType } from "convex/server";
import { useMemo } from "react";
import { addPending, reportBackgroundError, type Updater } from "./pending";
import { failTemp, newTempId, resolveArgs, resolveTemp } from "./tempIds";

/**
 * 和 convex/react 的 useMutation 写法一样（包括 .withOptimisticUpdate），区别：
 * - 乐观更新放进 src/lib/pending.ts，刚打开还没连上服务器、显示的是缓存数据时也立刻生效；
 * - 参数里有临时 id（刚新建、服务器还没确认的节点）时，等真 id 有了再发。
 * 前端一律从这里导入 useMutation（ESLint 会拦直接从 convex/react 导入）。
 */
export type Mutation<M extends FunctionReference<"mutation">> = ((args: M["_args"]) => Promise<FunctionReturnType<M>>) & {
  withOptimisticUpdate: (updater: Updater<M["_args"]>) => Mutation<M>;
  /**
   * 新建类的修改（返回新 id 的）：马上返回一个临时 id，界面按 makeUpdater(临时 id) 先显示出来，
   * 不等服务器。服务器建好后临时 id 换成真的；失败了界面退回去并报给 BackgroundErrors。
   */
  withTempId: (makeUpdater: (tempId: string) => Updater<M["_args"]>) => (args: M["_args"]) => string;
  /** 不等服务器：界面先改，失败了退回去并报给 BackgroundErrors（调用的地方不用 await / catch） */
  fire: (args: M["_args"]) => void;
};

type Send = (args: unknown) => Promise<unknown>;

export function wrapMutation<M extends FunctionReference<"mutation">>(send: Send, updater: Updater<M["_args"]> | null): Mutation<M> {
  const call = (async (args: M["_args"]) => {
    const done = updater ? addPending(updater, args) : null;
    try {
      return await send(await resolveArgs(args));
    } finally {
      done?.();
    }
  }) as Mutation<M>;
  call.withOptimisticUpdate = (u) => wrapMutation<M>(send, u);
  call.withTempId = (makeUpdater) => (args) => {
    const tempId = newTempId();
    const done = addPending(makeUpdater(tempId), args);
    void resolveArgs(args)
      .then((a) => send(a))
      .then(
        (realId) => {
          // 同一拍里换 id、去掉乐观更新：服务器的结果里已经有这个真 id 了，不闪
          resolveTemp(tempId, realId as string);
          done();
        },
        (e) => {
          failTemp(tempId, e);
          done();
          reportBackgroundError(e);
        },
      );
    return tempId;
  };
  call.fire = (args) => {
    call(args).catch(reportBackgroundError);
  };
  return call;
}

export function useMutation<M extends FunctionReference<"mutation">>(fn: M): Mutation<M> {
  const mut = useConvexMutation(fn);
  return useMemo(() => wrapMutation<M>((a) => (mut as unknown as Send)(a), null), [mut]);
}
