import { Trans } from "@lingui/react/macro";
import { useConvex } from "convex/react";
import { useState, type ReactNode } from "react";
import { api } from "../../../convex/_generated/api";
import { todayString } from "@/features/tasks/model";

type State = "idle" | "busy" | "error";

/**
 * 「导出 JSON」：把当前账号能看到的全部数据下载成一个文件（格式见 docs/export-format.md）。
 * 数据只在点按钮时读一次，不订阅；权限由服务端 exportData.all 保证，cxuq 只会导出 EverHarvest。
 */
export function ExportButton({ className, icon }: { className?: string; icon?: ReactNode }) {
  const convex = useConvex();
  return <ExportButtonView className={className} icon={icon} load={() => convex.query(api.exportData.all, {})} />;
}

/** 按钮本身（不连 Convex），示例页传入样例数据 */
export function ExportButtonView({
  className,
  icon,
  load,
}: {
  className?: string;
  icon?: ReactNode;
  load: () => Promise<unknown>;
}) {
  const [state, setState] = useState<State>("idle");

  const run = async () => {
    setState("busy");
    try {
      const data = await load();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `tasktree-export-${todayString()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setState("idle");
    } catch {
      setState("error");
    }
  };

  return (
    <button type="button" onClick={() => void run()} disabled={state === "busy"} className={className}>
      {icon}
      {state === "busy" ? (
        <Trans>正在导出…</Trans>
      ) : state === "error" ? (
        <Trans>导出失败，再试一次</Trans>
      ) : (
        <Trans>导出 JSON</Trans>
      )}
    </button>
  );
}
