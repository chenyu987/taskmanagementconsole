import { httpRouter } from "convex/server";
import { authComponent, createAuth } from "./auth";
import { mcp, mcpOther } from "./mcp";

const http = httpRouter();

authComponent.registerRoutes(http, createAuth, { cors: true });

// MCP 服务器（阶段 4）：AI 客户端用 API token 读写任务，见 convex/mcp.ts
http.route({ path: "/mcp", method: "POST", handler: mcp });
http.route({ path: "/mcp", method: "GET", handler: mcpOther });
http.route({ path: "/mcp", method: "DELETE", handler: mcpOther });

export default http;
