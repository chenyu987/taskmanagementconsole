/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as activity from "../activity.js";
import type * as admin from "../admin.js";
import type * as apiTokens from "../apiTokens.js";
import type * as archive from "../archive.js";
import type * as areas from "../areas.js";
import type * as auth from "../auth.js";
import type * as automationRuns from "../automationRuns.js";
import type * as automations from "../automations.js";
import type * as comments from "../comments.js";
import type * as crons from "../crons.js";
import type * as exportData from "../exportData.js";
import type * as graph from "../graph.js";
import type * as http from "../http.js";
import type * as invites from "../invites.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_activity from "../lib/activity.js";
import type * as lib_aiSummary from "../lib/aiSummary.js";
import type * as lib_apiTokens from "../lib/apiTokens.js";
import type * as lib_automation from "../lib/automation.js";
import type * as lib_changeEmail from "../lib/changeEmail.js";
import type * as lib_dailySummary from "../lib/dailySummary.js";
import type * as lib_email from "../lib/email.js";
import type * as lib_functions from "../lib/functions.js";
import type * as lib_googleCalendar from "../lib/googleCalendar.js";
import type * as lib_noteText from "../lib/noteText.js";
import type * as lib_order from "../lib/order.js";
import type * as lib_repeat from "../lib/repeat.js";
import type * as lib_rollup from "../lib/rollup.js";
import type * as lib_schedule from "../lib/schedule.js";
import type * as lib_status from "../lib/status.js";
import type * as lib_tree from "../lib/tree.js";
import type * as links from "../links.js";
import type * as mcp from "../mcp.js";
import type * as members from "../members.js";
import type * as memberships from "../memberships.js";
import type * as nodes from "../nodes.js";
import type * as notes from "../notes.js";
import type * as notionImport from "../notionImport.js";
import type * as prefs from "../prefs.js";
import type * as profile from "../profile.js";
import type * as properties from "../properties.js";
import type * as repeat from "../repeat.js";
import type * as savedViews from "../savedViews.js";
import type * as search from "../search.js";
import type * as spaceImport from "../spaceImport.js";
import type * as statuses from "../statuses.js";
import type * as tasks from "../tasks.js";
import type * as today from "../today.js";
import type * as viewer from "../viewer.js";
import type * as workspaces from "../workspaces.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  activity: typeof activity;
  admin: typeof admin;
  apiTokens: typeof apiTokens;
  archive: typeof archive;
  areas: typeof areas;
  auth: typeof auth;
  automationRuns: typeof automationRuns;
  automations: typeof automations;
  comments: typeof comments;
  crons: typeof crons;
  exportData: typeof exportData;
  graph: typeof graph;
  http: typeof http;
  invites: typeof invites;
  "lib/access": typeof lib_access;
  "lib/activity": typeof lib_activity;
  "lib/aiSummary": typeof lib_aiSummary;
  "lib/apiTokens": typeof lib_apiTokens;
  "lib/automation": typeof lib_automation;
  "lib/changeEmail": typeof lib_changeEmail;
  "lib/dailySummary": typeof lib_dailySummary;
  "lib/email": typeof lib_email;
  "lib/functions": typeof lib_functions;
  "lib/googleCalendar": typeof lib_googleCalendar;
  "lib/noteText": typeof lib_noteText;
  "lib/order": typeof lib_order;
  "lib/repeat": typeof lib_repeat;
  "lib/rollup": typeof lib_rollup;
  "lib/schedule": typeof lib_schedule;
  "lib/status": typeof lib_status;
  "lib/tree": typeof lib_tree;
  links: typeof links;
  mcp: typeof mcp;
  members: typeof members;
  memberships: typeof memberships;
  nodes: typeof nodes;
  notes: typeof notes;
  notionImport: typeof notionImport;
  prefs: typeof prefs;
  profile: typeof profile;
  properties: typeof properties;
  repeat: typeof repeat;
  savedViews: typeof savedViews;
  search: typeof search;
  spaceImport: typeof spaceImport;
  statuses: typeof statuses;
  tasks: typeof tasks;
  today: typeof today;
  viewer: typeof viewer;
  workspaces: typeof workspaces;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  betterAuth: import("@convex-dev/better-auth/_generated/component.js").ComponentApi<"betterAuth">;
  prosemirrorSync: import("@convex-dev/prosemirror-sync/_generated/component.js").ComponentApi<"prosemirrorSync">;
};
