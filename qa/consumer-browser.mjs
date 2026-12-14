import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";

async function checkState(site, run, phase, query = "") {
  const response = await fetch(site.stateUrl, { redirect: "error", signal: AbortSignal.timeout(10_000) });
  assert.equal(response.status, 200, site.id + " state");
  const state = await response.json();
  assert.deepEqual([state.site, state.run, state.phase, state.query], [site.id, run, phase, query]);
}

async function submit(page, name, action, story, scope = "") {
  const button = await page.waitForSelector(scope + '::-p-aria([name="' + name + '"][role="button"])', { visible: true });
  const binding = await button.evaluate((node) => [node.tagName, node.dataset.quint, node.dataset.story]);
  assert.deepEqual(binding, ["BUTTON", action, 'spec/index.md, "Story: ' + story + '"']);
  const [result] = await Promise.all([page.waitForNavigation({ waitUntil: "domcontentloaded" }), button.click()]);
  assert.equal(result?.status(), 200, "Submitting " + name);
}

async function journey(page, site, origin, run) {
  const failures = [];
  page.on("pageerror", (error) => failures.push(error.message));
  await page.setBypassServiceWorker(true);
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin === origin || url.protocol === "data:") return request.continue();
    failures.push("Blocked off-site request to " + url.origin);
    return request.abort();
  });
  assert.equal((await page.goto(site.url, { waitUntil: "domcontentloaded" }))?.status(), 200, site.id);
  // spec/index.md, "Story: Enter a simulation"
  await checkState(site, run, "guest");
  await submit(page, "Sign in", "signIn", "Enter a simulation");
  await checkState(site, run, "challenge");
  await submit(page, "Verify", "verify", "Enter a simulation");
  await checkState(site, run, "active");
  // spec/index.md, "Story: Find and select"
  const query = "local QA";
  const input = `form[role="search"] [name="${site.search.field}"]`;
  assert.equal(await page.$eval(input, el => el.getAttribute("aria-label")),site.search.label);
  await page.locator(input).fill(query);
  await submit(page, "Search", "search", "Find and select", site.id === "cloudflare" ? "form[role=search] " : "");
  await checkState(site, run, "active", query);
  await page.reload({ waitUntil: "domcontentloaded" });
  assert.equal(await page.$eval(input, (field) => field.value), query);
  assert.deepEqual(failures, []);
}

export async function verifyWebsites({ origin, run, sites }) {
  const browser = await puppeteer.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" });
  try {
    for (const site of sites) {
      const context = await browser.createBrowserContext();
      try {
        await journey(await context.newPage(), site, origin, run);
      } catch (cause) {
        throw new Error(site.id + " browser check failed. " + cause.message, { cause });
      } finally {
        await context.close();
        const reset = await fetch(site.resetUrl, {
          method: "POST", headers: { "content-type": "application/json" }, body: "{}",
          redirect: "error", signal: AbortSignal.timeout(10_000),
        });
        assert.ok(reset.ok, site.id + " reset failed");
        await checkState(site, run, "guest");
      }
    }
    return sites.map((site) => site.id);
  } finally {
    await browser.close();
  }
}
