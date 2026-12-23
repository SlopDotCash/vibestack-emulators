// spec/index.md, "Story: Find and select"
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { startSocialEmulator } from "../emulators/gtm/api/social-emulator.vibe";
import { postRoutes, postsParity, validatePostReplay } from "../qa/posts-parity.mjs";

test("replays only the public post and profile GET shapes and refuses extra data", async () => {
  await expect(postsParity(["--capture-public", "other"])).rejects.toThrow("Usage:");
  await expect(postsParity(["--url", "https://example.invalid/"])).rejects.toThrow("Usage:");
  const saved = JSON.parse(readFileSync(new URL("../" + postRoutes[0].capture, import.meta.url), "utf8"));
  expect(() => validatePostReplay("bsky", "profile", saved)).toThrow();
  expect(() => validatePostReplay("mastodon", "post", saved)).toThrow();
  expect(() => validatePostReplay("bsky", "post", { ...saved, response: { ...saved.response, body: {} } })).toThrow();
  expect(() => validatePostReplay("bsky", "post", { ...saved, request: { ...saved.request, method: "POST" } })).toThrow();
  expect(await postsParity()).toMatchObject({
    credentialed: false, registryUpdated: false,
    results: ["bsky", "mastodon"].flatMap(service => ["post", "profile"].map(kind => ({
      service, kind, match: true, issues: [], evidence: "offline-shape-replay",
    }))),
  });
});

test("anonymous public readbacks bind a fictional author and post without authenticating any account", async () => {
  const service = await startSocialEmulator();
  try {
    const before = service.snapshot();
    const read = async (path, status = 200, options = {}) => {
      const response = await fetch(service.origin + path, { redirect: "error", ...options });
      expect(response.status).toBe(status);
      return response.json();
    };
    const [post, profile, status, account] = await Promise.all(postRoutes.map(route => read(route.local)));
    expect(post.posts).toHaveLength(1);
    expect(post.posts[0].author.did).toBe(profile.did);
    expect(post.posts[0].uri).toBe(profile.pinnedPost.uri);
    expect(status.account).toEqual(account);
    expect(status.visibility).toBe("public");
    expect(await read("/api/v1/accounts/verify_credentials", 401)).toEqual({ error: "The access token is invalid" });
    expect(await read("/xrpc/com.atproto.server.getSession", 401)).toEqual({ error: "AuthMissing", message: "Authentication Required" });
    await read(postRoutes[0].local + "&uris=extra", 401);
    await read(postRoutes[2].local, 401, { headers: { Authorization: "Bearer invalid" } });
    await read(postRoutes[2].local, 401, { method: "POST" });
    expect(service.snapshot()).toEqual(before);
  } finally {
    await service.close();
  }
});
