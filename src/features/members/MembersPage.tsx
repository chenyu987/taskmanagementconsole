import { useMutation } from "@/lib/useMutation";
import { useQuery } from "@/lib/useQuery";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { errorCode } from "@/lib/errorCode";
import { MembersView, memberErrorText } from "./MembersView";

/** 空间与成员（真数据）。在设置页里（#/settings/spaces，#/members 也到这里） */
export function MembersPage({ onBack, embedded }: { onBack?: () => void; embedded?: boolean }) {
  const me = useQuery(api.viewer.me, {});
  const [picked, setPicked] = useState<string | null>(null);
  const selectedId = picked ?? me?.workspaces[0]?._id ?? null;
  const members = useQuery(
    api.members.list,
    selectedId ? { workspaceId: selectedId as Id<"workspaces"> } : "skip",
  );
  const invite = useMutation(api.members.invite);
  const remove = useMutation(api.members.remove);
  const setRole = useMutation(api.members.setRole);
  const createSpace = useMutation(api.workspaces.create);
  const renameSpace = useMutation(api.workspaces.rename);
  const deleteSpace = useMutation(api.workspaces.remove);
  // 空间的标记：先在界面上换掉
  const setMark = useMutation(api.workspaces.setMark).withOptimisticUpdate((store, { workspaceId, icon, color }) => {
    const cur = store.getQuery(api.viewer.me, {});
    if (!cur) return;
    store.setQuery(api.viewer.me, {}, {
      ...cur,
      workspaces: cur.workspaces.map((w) =>
        w._id === workspaceId
          ? { ...w, ...(icon !== undefined ? { icon: icon?.trim() || undefined } : {}), ...(color !== undefined ? { color: color ?? undefined } : {}) }
          : w,
      ),
    });
  });
  const restoreSpace = useMutation(api.workspaces.restore);
  const deletedSpaces = useQuery(api.workspaces.deleted, {});

  const attempt = async (fn: () => Promise<unknown>, action: "invite" | "remove" | "role" | "space") => {
    try {
      await fn();
      return null;
    } catch (e) {
      return memberErrorText(errorCode(e), action);
    }
  };

  return (
    <MembersView
      workspaces={me?.workspaces ?? []}
      selectedId={selectedId}
      onSelect={setPicked}
      members={members}
      onBack={onBack}
      embedded={embedded}
      onInvite={(email, role) =>
        attempt(
          () => invite({ workspaceId: selectedId as Id<"workspaces">, email, role }),
          "invite",
        )
      }
      onRemove={(id) =>
        attempt(() => remove({ membershipId: id as Id<"memberships"> }), "remove")
      }
      onSetRole={(id, role) =>
        attempt(() => setRole({ membershipId: id as Id<"memberships">, role }), "role")
      }
      onCreateSpace={(name) =>
        attempt(async () => {
          const { workspaceId } = await createSpace({ name });
          setPicked(workspaceId);
        }, "space")
      }
      onRenameSpace={(name) =>
        attempt(() => renameSpace({ workspaceId: selectedId as Id<"workspaces">, name }), "space")
      }
      onSetMark={(patch) => attempt(() => setMark({ workspaceId: selectedId as Id<"workspaces">, ...patch }), "space")}
      onDeleteSpace={() =>
        attempt(async () => {
          await deleteSpace({ workspaceId: selectedId as Id<"workspaces"> });
          setPicked(null);
        }, "space")
      }
      deletedSpaces={deletedSpaces}
      onRestoreSpace={(id) =>
        attempt(async () => {
          await restoreSpace({ workspaceId: id as Id<"workspaces"> });
          setPicked(id);
        }, "space")
      }
    />
  );
}
