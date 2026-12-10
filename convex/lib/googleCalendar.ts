/**
 * 用 Google 服务账号写日历（自动任务的「每日总结」用）。不走 OAuth：LYC 把自己的日历共享给服务账号的邮箱、
 * 给「更改活动」权限，服务账号就能往这个日历里写。密钥放在 Convex 环境变量 GOOGLE_SERVICE_ACCOUNT_JSON
 * （Google Cloud 下载的整份 JSON），页面上只显示服务账号的邮箱，不显示密钥。
 */
import { addDays } from "./schedule";

type ServiceAccount = { client_email: string; private_key: string };

export function serviceAccount(): ServiceAccount | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as Partial<ServiceAccount>;
    return j.client_email && j.private_key ? { client_email: j.client_email, private_key: j.private_key } : null;
  } catch {
    return null;
  }
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlText = (s: string) => b64url(new TextEncoder().encode(s));

async function accessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64urlText(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64urlText(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/calendar.events",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  )}`;
  const pem = sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned)));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${b64url(sig)}` }),
  });
  if (!res.ok) throw new Error(`token ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return ((await res.json()) as { access_token: string }).access_token;
}

/**
 * 写一条全天事件（空闲，不占时间）。有 eventId 就更新那一条（同一天再跑不重复建）；那条被删了就新建。返回事件 id。
 */
export async function upsertAllDayEvent(
  sa: ServiceAccount,
  calendarId: string,
  eventId: string | undefined,
  e: { date: string; title: string; description: string },
): Promise<string> {
  const token = await accessToken(sa);
  const base = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;
  const body = JSON.stringify({
    summary: e.title,
    description: e.description,
    start: { date: e.date },
    end: { date: addDays(e.date, 1) },
    transparency: "transparent",
  });
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  if (eventId) {
    const res = await fetch(`${base}/${encodeURIComponent(eventId)}`, { method: "PUT", headers, body });
    if (res.ok) return ((await res.json()) as { id: string }).id;
    if (res.status !== 404 && res.status !== 410) throw new Error(`calendar ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  const res = await fetch(base, { method: "POST", headers, body });
  if (!res.ok) throw new Error(`calendar ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return ((await res.json()) as { id: string }).id;
}
