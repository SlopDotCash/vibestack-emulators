// spec/index.md, "Story: Find and select"
import { expect, test } from "vitest";
import { startOutreachEmulator } from "../emulators/gtm/api/outreach-emulator.vibe";
import { inspectOpeningRss, openingsParity, replayOpening, validateOpeningReplay } from "../qa/openings-parity.mjs";

test("replays six posting API shapes and the RSS envelope with observed item fields", async () => {
  const report = await openingsParity();
  expect(report).toMatchObject({
    credentialed: false, registryUpdated: false,
    results: ["smartrecruiters", "workable", "remoteok", "remotive", "himalayas", "jobicy", "weworkremotely"].map(service => ({
      service, evidence: "offline-shape-replay", match: true, issues: [],
    })),
  });
  expect(report.results.at(-1).elements).toMatchObject({ optionalMedia: true, item: expect.arrayContaining(["guid", "expires_at"]) });
});

test("refuses unknown routes, redirected sources, unreviewed fields, retained values and incomplete XML", async () => {
  await expect(openingsParity(["--capture-public", "https://untrusted.example"])).rejects.toThrow("Usage:");
  expect(() => replayOpening("../unlisted")).toThrow("Unsupported service");
  const saved = replayOpening("jobicy");
  const validate = value => validateOpeningReplay("jobicy", value);
  expect(() => validate({ ...saved, request: { ...saved.request, url: "https://untrusted.example" } })).toThrow();
  expect(() => validate({ ...saved, response: { ...saved.response, body: "unreviewed" } })).toThrow();
  saved.shape.body.fields.jobs.item.fields.id.value = "unreviewed";
  expect(() => validate(saved)).toThrow();
  const other = replayOpening("jobicy");
  other.shape.body.fields.unknown = { kind: "string" };
  expect(() => validate(other)).toThrow("Unreviewed field");
  expect(() => inspectOpeningRss('<rss version="2.0"><channel><item></item></channel></rss>')).toThrow();
});

test("uses scoped cursors, refuses altered filters and returns descriptions only on request", async () => {
  const server = await startOutreachEmulator();
  try {
    const get = async (route, status = 200) => {
      const response = await fetch(server.origin + route, { redirect: "error", credentials: "omit" });
      expect(response.status).toBe(status);
      return response.json();
    };
    const jobs = "/jobicy/api/jobs?count=50";
    const first = await get(jobs);
    expect(first).toMatchObject({ hasMore: true, jobCount: 1, jobs: [{ salaryPeriod: "yearly" }] });
    const cursor = "&cursor=" + encodeURIComponent(first.nextCursor);
    const second = await get(jobs + cursor);
    expect(second).toMatchObject({ hasMore: false, nextCursor: null, jobCount: 1, appliedFilters: { count: 50, cursor: first.nextCursor } });
    expect(second.jobs[0].id).not.toBe(first.jobs[0].id);
    await get(jobs + "&tag=other" + cursor, 400);
    await get(jobs + cursor + cursor, 400);
    const page = "/himalayas/jobs/api?limit=20";
    const initial = await get(page);
    const after = "&cursor=" + encodeURIComponent(initial.nextCursor);
    expect((await get(page + after)).jobs).toMatchObject([{ salaryPeriod: "hourly" }]);
    expect(await get(page + after)).not.toHaveProperty("nextCursor");
    await get(page + after + "&offset=2", 400);
    await get(page + cursor, 400);
    const account = "/workable/api/v1/widget/accounts/exampleworks";
    expect((await get(account)).jobs[0]).not.toHaveProperty("description");
    expect((await get(account + "?details=true")).jobs[0].description).toContain("Shape the brand");
    await get(account + "?details=true&details=false", 400);
    server.retireRemotive(2001);
    expect(await get("/remotive/api/remote-jobs")).toMatchObject({ "job-count": 1, "total-job-count": 1, jobs: [{ id: 2002 }] });
  } finally {
    await server.close();
  }
});
