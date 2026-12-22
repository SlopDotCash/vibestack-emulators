import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createTwinFetch, startMockServices, type MockServicesServer } from "../index.ts";

type RedditListing = {
  kind: string;
  data: {
    children: Array<{
      kind: string;
      data: {
        id: string;
        subreddit: string;
        title: string;
        score?: number;
        num_comments?: number;
      };
    }>;
    after: string | null;
    before: string | null;
    dist: number;
  };
};

async function getRedditNew(
  server: MockServicesServer,
  session: string,
  query: string,
): Promise<RedditListing> {
  const res = await fetch(`${server.url}/discovery/reddit/r/nycmeetups/new.json${query}`, {
    headers: { "x-mock-session": session },
  });
  expect(res.status).toBe(200);
  return (await res.json()) as RedditListing;
}

describe("Reddit discovery listing paging", () => {
  let server: MockServicesServer;

  beforeAll(async () => {
    server = await startMockServices({ seed: 42, startMs: Date.UTC(2026, 10, 18, 15, 0, 0) });
  });

  afterAll(async () => {
    await server?.stop(true);
  });

  test("page 1 returns the first slice with an after cursor", async () => {
    const page = await getRedditNew(server, "reddit-after-first", "?limit=2");
    expect(page.kind).toBe("Listing");
    expect(page.data.children).toHaveLength(2);
    expect(page.data.children.map((c) => c.data.id)).toEqual(["disc_rd_42_1", "disc_rd_42_2"]);
    expect(page.data.after).toBe("t3_disc_rd_42_2");
    expect(page.data.before).toBeNull();
    expect(page.data.dist).toBe(2);
  });

  test("after walks the whole listing once and then stops", async () => {
    const session = "reddit-after-walk";
    const seen = new Set<string>();
    let query = "?limit=2";
    let pages = 0;
    while (pages < 4) {
      const page = await getRedditNew(server, session, query);
      expect(page.data.children.length).toBeGreaterThan(0);
      expect(page.data.children.length).toBeLessThanOrEqual(2);
      expect(page.data.dist).toBe(page.data.children.length);
      for (const child of page.data.children) {
        expect(seen.has(child.data.id)).toBe(false);
        seen.add(child.data.id);
      }
      pages += 1;
      if (!page.data.after) break;
      query = `?limit=2&after=${encodeURIComponent(page.data.after)}`;
    }
    expect(pages).toBe(2);
    expect(seen.size).toBe(4);
    expect([...seen].sort()).toEqual(["disc_rd_42_1", "disc_rd_42_2", "disc_rd_42_3", "disc_rd_42_4"]);
  });

  test("the last page links back to the first one", async () => {
    const first = await getRedditNew(server, "reddit-after-last", "?limit=2");
    const second = await getRedditNew(
      server,
      "reddit-after-last",
      `?limit=2&after=${encodeURIComponent(first.data.after!)}`,
    );
    expect(second.data.children.map((c) => c.data.id)).toEqual(["disc_rd_42_3", "disc_rd_42_4"]);
    expect(second.data.after).toBeNull();
    expect(second.data.before).toBe("t3_disc_rd_42_3");
    const previous = await getRedditNew(server, "reddit-after-last", `?limit=2&before=${second.data.before}`);
    expect(previous.data).toEqual(first.data);
  });

  test("a middle page can be retrieved in either direction", async () => {
    const session = "reddit-roundtrip";
    const first = await getRedditNew(server, session, "?limit=1");
    const second = await getRedditNew(server, session, `?limit=1&after=${first.data.after}`);
    const third = await getRedditNew(server, session, `?limit=1&after=${second.data.after}`);
    const back = await getRedditNew(server, session, `?limit=1&before=${third.data.before}`);
    expect(back.data).toEqual(second.data);
  });

  test("an unknown after cursor restarts from the first page", async () => {
    const page = await getRedditNew(server, "reddit-after-unknown", "?limit=2&after=t3_nope_99");
    expect(page.data.children.map((c) => c.data.id)).toEqual(["disc_rd_42_1", "disc_rd_42_2"]);
    expect(page.data.after).toBe("t3_disc_rd_42_2");
  });

  test("a bare id after cursor advances the same way", async () => {
    const page = await getRedditNew(server, "reddit-after-bare", "?limit=2&after=disc_rd_42_2");
    expect(page.data.children.map((c) => c.data.id)).toEqual(["disc_rd_42_3", "disc_rd_42_4"]);
    expect(page.data.after).toBeNull();
  });

  test("serves /new without .json and routes oauth.reddit.com /r/<sub>/new to the same discovery feed", async () => {
    const session = "reddit-oauth-parity";
    const twinFetch = createTwinFetch({ mockBaseUrl: server.url, strict: true, env: { NODE_ENV: "test" } });

    const directNoJson = await fetch(`${server.url}/discovery/reddit/r/nyc/new?limit=2`, {
      headers: { "x-mock-session": session },
    });
    expect(directNoJson.status).toBe(200);
    const directPayload = (await directNoJson.json()) as RedditListing;

    const wwwRes = await twinFetch("https://www.reddit.com/r/nyc/new.json?limit=2", {
      headers: { "x-mock-session": session },
    });
    expect(wwwRes.status).toBe(200);
    const wwwPayload = (await wwwRes.json()) as RedditListing;

    const oauthRes = await twinFetch("https://oauth.reddit.com/r/nyc/new?limit=2", {
      headers: { authorization: "Bearer twin-reddit", "x-mock-session": session },
    });
    expect(oauthRes.status).toBe(200);
    const oauthPayload = (await oauthRes.json()) as RedditListing;

    expect(directPayload).toEqual(wwwPayload);
    expect(oauthPayload).toEqual(wwwPayload);
    expect(oauthPayload.data.children).toHaveLength(2);
    expect(oauthPayload.data.after).toBe("t3_disc_rd_42_2");

    // Non-listing oauth.reddit.com calls still route to /social/reddit
    const submitRes = await twinFetch("https://oauth.reddit.com/api/submit", {
      method: "POST",
      headers: {
        authorization: "Bearer twin-reddit",
        "content-type": "application/json",
        "x-mock-session": session,
      },
      body: JSON.stringify({ sr: "nyc", title: "Coffee walk", text: "Meet at Washington Square" }),
    });
    expect(submitRes.status).toBe(200);
  });

  test("a locked account is refused on /new like the other oauth.reddit.com listings", async () => {
    const twinFetch = createTwinFetch({ mockBaseUrl: server.url, strict: true, env: { NODE_ENV: "test" } });
    const read = (session: string, list: string) => twinFetch(`https://oauth.reddit.com/r/nyc/${list}`, {
      headers: { authorization: "Bearer twin-reddit", "x-mock-session": session },
    });
    const session = "reddit-locked";
    expect((await read(session, "new")).status).toBe(200);
    for (const account of server.registry.session(session).socialAccounts.values()) account.locked = true;
    expect((await read(session, "hot")).status).toBe(403);
    expect((await read(session, "new")).status).toBe(403);
  });

  test("excludes shadowbanned stateful Reddit posts and includes score and num_comments", async () => {
    const session = "reddit-stateful-posts";
    const state = server.registry.session(session);
    state.socialPosts.set("rd_visible", {
      id: "rd_visible",
      platform: "reddit",
      authorHandle: "visible_user",
      text: "Visible local meetup post",
      channelOrSubreddit: "nycmeetups",
      createdAtMs: Date.UTC(2026, 10, 18, 14, 0, 0),
      shadowbanned: false,
      impressions: 100,
      likes: 17,
      replies: 4,
      clicks: 3,
      shares: 1,
      status: "published",
      comments: [],
    });
    state.socialPosts.set("rd_hidden", {
      id: "rd_hidden",
      platform: "reddit",
      authorHandle: "hidden_user",
      text: "Shadowbanned post",
      channelOrSubreddit: "nycmeetups",
      createdAtMs: Date.UTC(2026, 10, 18, 14, 5, 0),
      shadowbanned: true,
      impressions: 0,
      likes: 0,
      replies: 0,
      clicks: 0,
      shares: 0,
      status: "published",
      comments: [],
    });

    const page = await getRedditNew(server, session, "?limit=10");
    const ids = page.data.children.map((c) => c.data.id);
    expect(ids).toContain("rd_visible");
    expect(ids).not.toContain("rd_hidden");
    const visible = page.data.children.find((c) => c.data.id === "rd_visible")!;
    expect(visible.data.score).toBe(17);
    expect(visible.data.num_comments).toBe(4);
  });
});
