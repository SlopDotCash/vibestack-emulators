import { readFileSync } from "node:fs";

const openingFixture = (name: string) => {
  if (!/^[a-z-]+\.(?:json|rss)$/.test(name)) throw new Error("Unknown opening fixture");
  return readFileSync(new URL("./fixtures/openings/" + name, import.meta.url));
};
export const openingFeed = (name: string): unknown => JSON.parse(openingFixture(name).toString("utf8"));
export const openingRss = (name: string) => openingFixture(name);

export const outreachCredentials = Object.freeze({
  luma: "luma-secret-api-key-12345",
  eventbrite: "eb-secret-token-67890",
  discord: "discord-bot-fixture-token-value-1234567890",
  discordHook: ["https://discord.com/api/webhooks", "123456789012345678", "TestFixtureWebhookToken0123456789012345"].join("/"),
  telegram: ["123456789", "AAH_fixture_telegram_token_123456789"].join(":"),
  slack: ["xoxb", "000000000000", "0000000000000", "testfixturetoken"].join("-"),
  slackHook: ["https://hooks.slack.com/services", "T00000000", "B00000000", "testfixturewebhook000000"].join("/"),
});

type Request = { method: "GET" | "POST"; url: string; headers: Record<string, string>; body?: string };
const routes = new Map([
  ["https://api.lu.ma", "/luma"],
  ["https://public-api.luma.com", "/luma"],
  ["https://www.eventbriteapi.com", "/eventbrite"],
  ["https://discord.com", "/discord"],
  ["https://api.telegram.org", "/telegram"],
  ["https://slack.com", "/slack"],
  ["https://hooks.slack.com", "/slack"],
]);
const keys = outreachCredentials;
const auth = new Set(["Bot " + keys.discord, "Bearer " + keys.eventbrite, "Bearer " + keys.slack]);

export function outreachTransport(origin: string) {
  const local = URL.parse(origin);
  if (!local || local.protocol !== "http:" || local.hostname !== "127.0.0.1" || local.origin !== origin ||
    Number(local.port) < 1024) throw new Error("Expected a loopback outreach emulator origin");
  return async (request: Request) => {
    const url = new URL(request.url);
    const prefix = routes.get(url.origin);
    if (!prefix || url.username || url.password || url.hash ||
      (prefix === "/telegram" && url.pathname !== "/bot" + keys.telegram + "/sendMessage") ||
      (url.pathname.includes("/webhooks/") && url.href !== keys.discordHook + "?wait=true") ||
      (url.hostname === "hooks.slack.com" && url.href !== keys.slackHook)) throw new Error("Unknown outreach fixture");
    const headers: Record<string, string> = {};
    for (const [field, value] of Object.entries(request.headers)) {
      const key = field.toLowerCase();
      if (key === "accept" || key === "content-type") headers[key] = value;
      else if (key === "user-agent" && prefix === "/discord" &&
        value === "DiscordBot (https://github.com/eliza-research/autogtm, 0.1.0)") headers[key] = value;
      else if (key === "authorization") headers[key] = auth.has(value) ? value : "invalid";
      else if (key === "x-luma-api-key") headers[key] = value === keys.luma ? value : "invalid";
      else throw new Error("Unexpected outreach fixture header");
    }
    const response = await fetch(origin + prefix + url.pathname + url.search, {
      method: request.method, headers, body: request.body, redirect: "error", signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() };
  };
}
