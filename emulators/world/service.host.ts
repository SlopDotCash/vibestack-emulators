import { isLoopback } from "./scenario.vibe";

export async function visit(url: string, userAgent: string, body?: string) {
  if (!isLoopback(url)) throw new Error("Only this machine is fetched");
  const response = await fetch(url, { redirect: "manual", method: body === undefined ? "GET" : "POST", body,
    headers: { "user-agent": userAgent, connection: "close", ...(body === undefined ? {} : { "content-type": "application/json" }) }, signal: AbortSignal.timeout(5000) });
  await response.body?.cancel();
  return response.status;
}
