import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { discoverWebsiteTwins, websiteCommand } from "./consumer.mjs";

async function request(url, payload) {
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
    ...(payload ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) } : {}),
  });
  if (!response.ok) throw new Error("Local rehearsal returned HTTP " + response.status);
  if (payload) return response.body?.cancel();
  return response.json();
}

async function check(site, run, phase, query = "") {
  const state = await request(site.stateUrl);
  assert.deepEqual([state.site, state.run, state.phase, state.query], [site.id, run, phase, query]);
}

export async function rehearseWebsiteTwins({ baseUrl, sites, exercise, readOnlySites }) {
  if (typeof exercise !== "function") throw new TypeError("A browser exercise is required.");
  const run = "agent-" + randomUUID();
  const catalog = await discoverWebsiteTwins({ baseUrl, sites, run, readOnlySites });
  const verified = [];
  for (const site of catalog.sites) {
    const { id, title, url } = site;
    const query = "orchid " + randomUUID().slice(0, 8);
    await check(site, run, "guest");
    try {
      // spec/index.md, "Story: Enter a simulation"
      await request(site.actionsUrl, { action: "signIn" });
      await check(site, run, "challenge");
      await request(site.actionsUrl, { action: "verify", approved: true });
      await check(site, run, "active");
      // spec/index.md, "Story: Find and select"
      const observed = await exercise({ id, title, url, query, searchLabel:site.search.label, searchName:site.search.field });
      assert.equal(observed, query, "The browser must observe the exact query on the resulting page.");
      await check(site, run, "active", query);
      verified.push(id);
    } catch (cause) {
      throw new Error(id + " agent check failed. " + cause.message, { cause });
    } finally {
      await request(site.resetUrl, {});
      await check(site, run, "guest");
    }
  }
  return verified;
}

async function searchWithWalkthrough(page, { id, url, query, searchLabel, searchName }, walkthrough) {
  const allowedOrigins = [new URL(url).origin];
  const transport = walkthrough.createPlaywrightWalkthroughTransport(page, {
    allowedOrigins, allowSameSiteSubdomains: false, allowNewTabFollow: false, maxConsequence: "stage",
  });
  try {
    const engine = walkthrough.createWalkthroughEngine({
      goal: {
        instruction: "Search for " + query + " and quote the search term from the results.",
        allowedOrigins, maxSteps: 5, requireApprovalForCommit: true, autoDismissBlockers: false,
      },
      transport,
      ports: {
        async issueCommitGrant({ actionKind, targetLabel, targetSelector }) {
          if (actionKind !== "click" || targetLabel !== "Search" || !targetSelector || page.url() !== url) return { approved: false };
          const button = page.getByRole("search").getByRole("button", { name: "Search", exact: true });
          const matches = await button.evaluate((node, expected) => {
            if (document.querySelector(expected.selector) !== node || !node.form ||
                new URL(node.form.getAttribute("action"), document.baseURI).href !== expected.url ||
                node.form.method !== "post" || node.dataset.quint !== "search" ||
                node.dataset.story !== 'spec/index.md, "Story: Find and select"') return false;
            const data = new FormData(node.form);
            return data.get("operation") === "search" && data.get(expected.searchName) === expected.query;
          }, { selector: targetSelector, query, url, searchName });
          if (!matches) return { approved: false };
          return { approved: true, commitGrant: { selector: targetSelector, grantId: randomUUID(), expiresAt: Date.now() + 10_000 } };
        },
      },
      planner: {
        async plan({ observation }) {
          if (observation.textExcerpt.includes(query)) {
            return { action: { kind: "complete", summary: "Observed the search result", quotes: [query] } };
          }
          const search = observation.controls.filter((item) => !item.disabled);
          const field = search.find((item) => item.label === searchLabel && (item.tag === "input" || item.tag === "textarea"));
          const submit = search.find((item) => item.label === "Search" && item.tag === "button" &&
            (id !== "cloudflare" || item.type === "submit"));
          if (!field || !submit || field.sensitive || field.readOnly) {
            return { action: { kind: "block", reason: "No available search form." } };
          }
          return { action: field.hasInput
            ? { kind: "click", ref: submit.ref, reason: "Submit the search" }
            : { kind: "fill", ref: field.ref, text: query, reason: "Enter the search term" } };
        },
      },
    });
    const result = await engine.run();
    if (result.status !== "completed" || !result.quotesVerified) {
      throw new Error("Walkthrough " + result.status + " (" + (result.handoff?.kind ?? result.reason ?? "missing evidence") + ")");
    }
    return result.quotes[0];
  } finally {
    transport.dispose();
  }
}

async function drive(browser, driver, task) {
  const { origin } = new URL(task.url);
  const context = await browser.newContext({ acceptDownloads: false, serviceWorkers: "block" });
  try {
    context.setDefaultTimeout(10_000);
    const failures = [];
    await context.routeWebSocket("**/*", (socket) => socket.close());
    await context.route("**/*", async (route) => {
      const incoming = route.request();
      const target = new URL(incoming.url());
      if (target.origin !== origin || target.username || target.password) {
        failures.push("Off-site request");
        return route.abort("blockedbyclient");
      }
      if (incoming.method() !== "GET") {
        const data = new URLSearchParams(incoming.postData() ?? "");
        if (incoming.method() !== "POST" || target.href !== task.url || data.get("operation") !== "search" ||
            data.get(task.searchName) !== task.query || data.size !== 3 || !data.has("version")) {
          failures.push("Unexpected website action");
          return route.abort("blockedbyclient");
        }
      }
      const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 });
      try {
        const location = response.headers().location;
        if (location && new URL(location, target).origin !== origin) {
          failures.push("Off-site redirect");
          return await route.abort("blockedbyclient");
        }
        return await route.fulfill({ response });
      } finally {
        await response.dispose();
      }
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => failures.push(error.message));
    assert.equal((await page.goto(task.url, { waitUntil: "domcontentloaded" }))?.status(), 200);
    const result = driver.walkthrough
      ? await searchWithWalkthrough(page, task, driver.walkthrough)
      : await driver.search(page, task);
    assert.equal(new URL(page.url()).origin, origin);
    assert.deepEqual(failures, []);
    return result;
  } finally {
    await context.close();
  }
}

const taskSetup = "Agent handoff needs /api/tasks. Update your vibestack-emulators checkout or bundle, restart the local server and retry.";

async function agentLinks({ baseUrl, run, sites, readOnlySites }) {
  const result = await websiteCommand({ baseUrl, run, sites, tasks: true, readOnlySites }).catch((cause) => {
    if (cause instanceof Error && /practice tasks|unexpected task for/i.test(cause.message)) {
      throw new Error(taskSetup, { cause });
    }
    throw cause;
  });
  if (!Array.isArray(result.data.tasks)) throw new Error(taskSetup);
  const restricted = new Set(result.data.sites.filter(site => site.readOnly).map(site => site.id));
  const blocked = result.data.tasks.filter((task) => restricted.has(task.id));
  if (!blocked.length) return result;
  const readOnly = blocked.map(({ id, url }) => ({
    id, url, prompt: "Open " + url + " in the local test browser for read-only research. Stay on " + result.data.origin +
      ". Use only the demo account. Search and read. Do not publish, reply or contact anyone.",
  }));
  const data = { ...result.data, tasks: result.data.tasks.filter((task) => !restricted.has(task.id)), readOnly };
  const lines = result.lines.filter((line) => !blocked.some((task) => line.includes(task.prompt)));
  return { ok: true, data, lines: [...lines, ...readOnly.map((item) => "[read-only] " + item.prompt)] };
}

export const runPolicyVersion = 1;

export async function websiteAgentCommand({ baseUrl, run, sites, driver, readOnlySites = [] }) {
  const result = await agentLinks({ baseUrl, run, sites, readOnlySites });
  if (!driver) return result;
  const client = await driver();
  const browser = await client.chromium.launch({ headless: true });
  try {
    const verified = await rehearseWebsiteTwins({
      baseUrl: result.data.origin, sites: result.data.sites.map((row) => row.id),
      readOnlySites: result.data.sites.filter(site => site.readOnly).map(site => site.id),
      exercise: (task) => drive(browser, client, task),
    });
    return {
      ok: true,
      data: { ...result.data, verified },
      lines: [...result.lines, "Verified browser search and reset for " + verified.join(", ") + "."],
    };
  } finally {
    await browser.close();
  }
}
