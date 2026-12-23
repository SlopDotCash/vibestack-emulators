// spec/index.md, "Story: Find and select"
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { assertNoSecrets, captureExchange, saveCapture, validateCapturedExchange, verifyEmulatorParity } from "vibestack/emulate";
import { startSocialEmulator } from "../emulators/gtm/api/social-emulator.vibe";
import { readSocialReceipt } from "./gtm-social.mjs";

const root = resolve(import.meta.dirname, "..");
const options = { stripVolatileKeys: false };
const actor = "did:plc:abcdefghijklmnopqrstuvwx";
const record = "at://" + actor + "/app.bsky.feed.post/3zzzzzzzzzzzz";
const routes = ["bsky", "mastodon"].flatMap(service => {
  const bluesky = service === "bsky";
  const { endpoint, projection } = readSocialReceipt(bluesky ? "bluesky" : "mastodon");
  const owner = bluesky ? projection.posts[0].author.did : projection.account.id;
  const profile = id => bluesky ? "/xrpc/app.bsky.actor.getProfile?actor=" + encodeURIComponent(id) : "/api/v1/accounts/" + id;
  const post = bluesky ? "/xrpc/app.bsky.feed.getPosts?uris=" + encodeURIComponent(record) : "/api/v1/statuses/9000000000000001";
  return [
    { kind: "post", url: endpoint, local: post },
    { kind: "profile", url: new URL(profile(owner), endpoint).href, local: profile(bluesky ? actor : "104") },
  ].map(route => ({
    ...route, service, owner, receipt: bluesky ? projection.posts[0].uri : projection.id,
    capture: "emulators/gtm/fixtures/captures/" + service + "/public-" + route.kind + ".json",
  }));
});

export const postRoutes = routes.map(({ service, kind, local, capture }) => ({ service, kind, local, capture }));

function requireThat(value) {
  if (!value) throw new Error("Invalid public social capture");
}

function minimized(probe, value) {
  validateCapturedExchange(value);
  const { capturedAt, shape } = value;
  requireThat(value.request.method === "GET" && value.request.url === probe.url);
  requireThat(new Date(capturedAt).toISOString() === capturedAt && Date.parse(capturedAt) <= Date.now());
  requireThat(shape.status === 200 && shape.contentType === "application/json" && shape.body.kind === "object");
  const capture = {
    version: 1, capturedAt,
    request: { method: "GET", url: probe.url, headers: {} },
    response: { status: 200, contentType: "application/json", headers: {} }, shape,
  };
  assertNoSecrets(capture, "public post shape");
  return capture;
}

export function validatePostReplay(service, kind, value) {
  const probe = routes.find(route => route.service === service && route.kind === kind);
  requireThat(probe);
  const capture = minimized(probe, value);
  requireThat(isDeepStrictEqual(capture, value));
  return capture;
}

function getOnly(expected) {
  return async (url, init) => {
    requireThat(url === expected && init.method === "GET" && init.body === undefined);
    return fetch(expected, {
      method: "GET", headers: { Accept: "application/json" }, credentials: "omit", redirect: "error", signal: init.signal,
    });
  };
}

async function observe(probe) {
  const value = await captureExchange({
    url: probe.url, method: "GET", fetchImpl: getOnly(probe.url), extractOptions: options,
    maxBodyBytes: 262144, timeoutMs: 12000,
  });
  const data = value.response.body;
  const bluesky = probe.service === "bsky";
  if (probe.kind === "profile") requireThat((bluesky ? data.did : data.id) === probe.owner);
  else if (bluesky) requireThat(data.posts.length === 1 && data.posts[0].author.did === probe.owner && data.posts[0].uri === probe.receipt);
  else requireThat(data.visibility === "public" && data.id === probe.receipt && data.account.id === probe.owner);
  return minimized(probe, value);
}

async function compare(probe, origin, live, outputRoot) {
  const { service, kind, local, capture } = probe;
  const realCapture = live ? await observe(probe) :
    validatePostReplay(service, kind, JSON.parse(readFileSync(resolve(root, capture), "utf8")));
  const parity = await verifyEmulatorParity({
    realCapture, emulatorOrigin: origin, path: local, method: "GET", diffOptions: options,
    fetchImpl: getOnly(origin + local), timeoutMs: 5000, maxBodyBytes: 262144,
  });
  const match = parity.ok && isDeepStrictEqual(parity.expectedShape, parity.actualShape);
  const saved = live && match ? ".cache/gtm/captures/" + service + "/public-" + kind + ".json" : undefined;
  if (saved) saveCapture(resolve(outputRoot, saved), realCapture);
  return {
    service, kind, local, capture, match, capturedAt: realCapture.capturedAt, comparedAt: parity.verifiedAt,
    evidence: live ? "anonymous-public-get" : "offline-shape-replay", request: probe.url,
    issues: parity.issues.map(issue => issue.kind), ...(saved ? { saved } : {}),
  };
}

export async function postsParity(args = [], outputRoot = root) {
  const live = args[0] === "--capture-public" && (args.length === 1 ||
    args.length === 2 && routes.some(route => route.service === args[1]));
  if (!live && args.length) throw new Error("Usage: node qa/posts-parity.mjs [--capture-public [bsky|mastodon]]");
  const server = await startSocialEmulator();
  const results = [];
  try {
    const url = new URL(server.origin);
    requireThat(url.protocol === "http:" && url.hostname === "127.0.0.1" && Number(url.port) >= 1024 && url.origin === server.origin);
    for (const probe of routes) {
      try {
        results.push(await compare(probe, server.origin, live && (!args[1] || args[1] === probe.service), outputRoot));
      } catch {
        results.push({ service: probe.service, kind: probe.kind, match: false, error: "Capture or validation failed" });
      }
    }
  } finally {
    await server.close();
  }
  return { scope: "Public profile and post GET response structures only", credentialed: false, registryUpdated: false, results };
}

if (import.meta.main) {
  const report = await postsParity(process.argv.slice(2));
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  if (report.results.some(row => !row.match)) process.exitCode = 1;
}
