import { useMutation } from "@/lib/useMutation";
import { useQuery } from "@/lib/useQuery";
import { useMemo } from "react";
import { api } from "../../../convex/_generated/api";
import { normalizeStyle, type GraphStyle } from "./style";

/** 自己的图样式（graph.style）；改了立刻生效（乐观更新）再保存 */
export function useGraphStyle(): [GraphStyle, (style: GraphStyle) => void] {
  const raw = useQuery(api.graph.style, {});
  const save = useMutation(api.graph.saveStyle).withOptimisticUpdate((store, { style }) => {
    store.setQuery(api.graph.style, {}, style);
  });
  const style = useMemo(() => normalizeStyle(raw), [raw]);
  return [style, (next) => void save({ style: next })];
}
