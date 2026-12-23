import { createHmac } from "node:crypto";
import { isLoopback } from "../../world/scenario.vibe";

/** @throws {never} */
export const signed = (key: string, seconds: number, body: string) =>
  "t=" + String(seconds) + ",v1=" + createHmac("sha256", key).update(String(seconds) + "." + body).digest("hex");

export async function postHook(url: string, headers: Record<string, string>, body: string) {
  if (!isLoopback(url)) throw new Error("Only this machine is notified");
  const response = await fetch(url, {
    method: "POST", body, redirect: "manual", signal: AbortSignal.timeout(5000),
    headers: { "content-type": "application/json", connection: "close", ...headers },
  });
  await response.body?.cancel();
  return response.status;
}
