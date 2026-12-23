// spec/index.md, "Story: Enter a simulation / Only this machine reaches a site, by a loopback name or a hostname the catalog lists"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";


const targets = [
  ["apollo","apollo",200,"https://api.apollo.io/api/v1/auth/health"],
  ["apollo","apollo",422,"https://api.apollo.io/api/v1/users/api_profile"],
  ["mail","mail",401,"https://gmail.googleapis.com/gmail/v1/users/me/profile?fields=emailAddress"],
  ["mail","mail",401,"https://gmail.googleapis.com/gmail/v1/users/me/messages/example?format=metadata"],
  ["mail","mail",401,"https://gmail.googleapis.com/gmail/v1/users/me/messages/example?format=full"],
  ["mail","mail",401,"https://gmail.googleapis.com/gmail/v1/users/me/threads/example?format=metadata"],
  ["instantly","instantly",401,"https://api.instantly.ai/api/v2/emails?mode=emode_all&email_type=received&latest_of_thread=false&preview_only=false&limit=1"],
  ["page-reels","page-reels",400,"https://graph.facebook.com/v27.0/me?fields=id,category"],
  ["facebook","social",400,"https://graph.facebook.com/v27.0/me?fields=id"],
  ["instagram","social",400,"https://graph.facebook.com/v27.0/me?fields=instagram_business_account"],
  ["threads","threads",400,"https://graph.threads.com/v1.0/me?fields=id"],
  ["professional","professional",401,"https://api.linkedin.com/v2/me?projection=(id)"],
  ["pinterest","pinterest",401,"https://api.pinterest.com/v5/user_account"],
  ["x","social",401,"https://api.x.com/2/users/me"],
  ["youtube","social",403,"https://www.googleapis.com/youtube/v3/channels?part=id&mine=true"],
  ["community","community",403,"https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&videoId=M7lc1UVf-VE&maxResults=1&order=time&textFormat=plainText"],
  ["tiktokapis","social",401,"https://open.tiktokapis.com/v2/user/info/?fields=open_id"],
  ["bsky","social",401,"https://bsky.social/xrpc/com.atproto.server.getSession"],
  ["mastodon","social",401,"https://mastodon.social/api/v1/accounts/verify_credentials"],
  ["luma","outreach",400,"https://public-api.luma.com/v1/calendars/events/list","/luma"],
  ["luma","outreach",400,"https://public-api.luma.com/v1/calendar/list-events","/luma"],
  ["eventbriteapi","outreach",401,"https://www.eventbriteapi.com/v3/organizations/1234/events/?expand=venue&status=live","/eventbrite"],
  ["eventbriteapi","outreach",401,"https://www.eventbriteapi.com/v3/events/1234/?expand=venue","/eventbrite"],
];
const fixture = new URL("../emulators/gtm/fixtures/anonymous-reads.json", import.meta.url);
const names = new Set(("error errors details error_details suggestions context label header url deprecation fields sunset replacement changelog " +
  "healthy is_logged_in message code domain reason location locationType status statusCode @type metadata service method locale " +
  "type fbtrace_id title detail serviceErrorCode data log_id error_description status_code").split(" "));
const codes = new Set(["code","reason","status","statusCode","status_code","serviceErrorCode","healthy","is_logged_in"]);

function signature(value, name = "") {
  if (Array.isArray(value)) return value.map(item => signature(item));
  if (value === null) return null;
  if (typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map(key => {
    assert.ok(names.has(key), "Unreviewed response field");
    return [key, signature(value[key], key)];
  }));
  if (!codes.has(name)) return typeof value;
  assert.ok(typeof value !== "string" || /^[A-Za-z_.]{1,80}$/.test(value), "Unreviewed response code");
  return value;
}

async function inspect(url, status, service) {
  const response = await fetch(url, {
    method: "GET", redirect: "error", credentials: "omit", headers: { accept: "application/json" }, signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, status, "Unexpected HTTP status for " + new URL(url).pathname);
  const media = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  assert.equal(media, service === "x" ? "application/problem+json" : "application/json");
  if (["facebook", "instagram", "page-reels"].includes(service)) {
    assert.match(response.headers.get("www-authenticate") ?? "", /^OAuth\b/i);
  }
  let length = 0;
  const chunks = [];
  for await (const bytes of response.body) {
    length += bytes.byteLength;
    assert.ok(length < 65536);
    chunks.push(bytes);
  }
  return signature(JSON.parse(Buffer.concat(chunks).toString("utf8")));
}

export async function anonymousReads(args = []) {
  const live = args.length === 1 && args[0] === "--observe-public";
  if (!live && args.length) throw new Error("Usage: node qa/anonymous-reads.mjs [--observe-public]");
  const saved = live ? [] : JSON.parse(readFileSync(fixture, "utf8"));
  if (!live) assert.equal(saved.length, targets.length);
  const results = [];
  for (const [service, runner, status, url, prefix = ""] of targets) {
    const { pathname, search } = new URL(url);
    const path = prefix + pathname + search;
    const request = { service, runner, status, url, path };
    if (live) {
      const shape = await inspect(url, status, service);
      results.push({ ...request, observedAt: new Date().toISOString(), shape });
      continue;
    }
    const expected = saved[results.length];
    const { observedAt, shape, ...recorded } = expected;
    assert.equal(new Date(observedAt).toISOString(), observedAt);
    assert.ok(Date.parse(observedAt) <= Date.now());
    assert.deepEqual(recorded, request);
    const { startGtmService } = await import("../emulators/gtm/service.vibe");
    const server = await startGtmService(runner);
    try {
      const actual = await inspect(server.origin + path, status, service);
      assert.deepEqual(actual, shape, "Anonymous GET drift for " + service + " " + path);
      results.push({ ...request, observedAt, match: true, evidence: status === 200 ? "health-only" : "access-refusal" });
    } finally {
      await server.close();
    }
  }
  return results;
}

if (import.meta.main) process.stdout.write(JSON.stringify(await anonymousReads(process.argv.slice(2)), null, 2) + "\n");
