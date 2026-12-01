import { defineApp } from "convex/server";
import betterAuth from "@convex-dev/better-auth/convex.config";
import prosemirrorSync from "@convex-dev/prosemirror-sync/convex.config";

const app = defineApp();
app.use(betterAuth);
// 长笔记（BlockNote 协同编辑），文档 id = 节点 id，见 convex/notes.ts
app.use(prosemirrorSync);

export default app;
