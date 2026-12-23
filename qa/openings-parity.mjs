// spec/index.md, "Story: Find and select"
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { assertNoSecrets, captureExchange, saveCapture, validateCapturedExchange, verifyEmulatorParity } from "vibestack/emulate";
import { startOutreachEmulator } from "../emulators/gtm/api/outreach-emulator.vibe";

const probes = [
  ["smartrecruiters", "https://api.smartrecruiters.com/v1/companies/SmartRecruiters/postings?limit=100&offset=0",
    "id name company location releasedDate", "SmartRecruiters", "examplestudio"],
  ["workable", "https://apply.workable.com/api/v1/widget/accounts/empatica?details=true",
    "title shortcode url published_on description", "empatica", "exampleworks"],
  ["remoteok", "https://remoteok.com/api", "legal id company position url description"],
  ["remotive", "https://remotive.com/api/remote-jobs", "id title company_name url description"],
  ["himalayas", "https://himalayas.app/jobs/api?limit=20", "guid title companyName applicationLink salaryPeriod"],
  ["jobicy", "https://jobicy.com/api/jobs?count=50", "id jobTitle companyName url jobDescription"],
  ["weworkremotely", "https://weworkremotely.com/categories/remote-design-jobs.rss", ""],
].map(([service, url, fields, original, fixture]) => {
  const { pathname, search } = new URL(url);
  const local = "/" + service + (original ? pathname.replace(original, fixture) : pathname) + search;
  const rss = service === "weworkremotely";
  return { service, url, local, rss, required: fields.split(" "), media: rss ? "application/rss+xml" : "application/json" };
});
export const openingRoutes = probes.map(({ service, local }) => ({ service, local }));
const root = resolve(import.meta.dirname, "..");
const options = { stripVolatileKeys: false };
const names = new Set(`
0-legal-notice 00-warning apiVersion applicationLink application_url appliedFilters apply_url
candidate_required_location categories category city code comments company companyLogo companyName companySlug
company_logo company_logo_url company_name content count country countryCode created_at currency customField date
defaultJobAd department description documentationUrl education employmentType employment_type epoch excerpt
experience experienceLevel expiryDate fieldId fieldLabel friendlyNotice fullLocation function guid hasMore hidden
hybrid id identifier industry job-count jobAdId jobCount jobDescription jobExcerpt jobGeo jobIndustry jobLevel
jobLevelSlugs jobSlug jobTitle jobType jobTypeSlugs job_type jobs label labelNative language lastUpdate
last_updated legal limit location locationRestrictions locations logo maxSalary minSalary name nextCursor offset
original parentCategories position pubDate publication_date published_on ref refNumber region releasedDate remote
salary salaryCurrency salaryMax salaryMin salaryPeriod salary_max salary_min seniority shortcode shortlink slug
state statusCode success tags telecommuting timezoneRestrictions title total-job-count totalCount totalFound
typeOfEmployment unifiedEndpoint updatedAt url uuid valueId valueLabel verified visibility
`.trim().split(/\s+/));
const itemFields = "category country description expires_at guid link pubDate region skills state title type".split(" ");
const channelFields = "description language link title ttl".split(" ");

class Refusal extends Error {}
function check(value, message) {
  if (!value) throw new Refusal(message);
}

function lookup(service) {
  const probe = probes.find(candidate => candidate.service === service);
  check(probe, "Unsupported service");
  return probe;
}

export function openingCapturePath(service) {
  return "emulators/gtm/fixtures/captures/" + lookup(service).service + "/public-jobs.json";
}

export function inspectOpeningRss(text) {
  const xml = text.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");
  check(!/<!/i.test(xml) && /<rss\s[^>]*version="2\.0"/.test(xml) && /<\/channel>\s*<\/rss>\s*$/.test(xml), "Unexpected RSS envelope");
  const fields = block => [...block.matchAll(/<([\w:]+)\b[^>]*>/g)].map(match => match[1]).sort();
  const channel = xml.split("<channel>")[1]?.split("<item>")[0];
  check(channel && isDeepStrictEqual(fields(channel), channelFields), "Unexpected RSS channel");
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)];
  check(items.length > 0 && items.length === xml.split("<item>").length - 1, "Missing RSS items");
  const media = new Set();
  for (const [, item] of items) {
    const tags = fields(item);
    check(isDeepStrictEqual(tags.filter(key => key !== "media:content"), itemFields) &&
      itemFields.every(key => item.includes("</" + key + ">") || item.includes("<" + key + "/>")), "Unexpected RSS item");
    media.add(tags.includes("media:content"));
  }
  return { channel: channelFields, item: itemFields, optionalMedia: media.size === 2 };
}

function checkNode(node) {
  const { kind, volatile } = node;
  if (kind === "object") {
    const fields = Object.fromEntries(Object.entries(node.fields).map(([name, value]) => {
      check(names.has(name), "Unreviewed field in job feed");
      return [name, checkNode(value)];
    }));
    return { kind, fields };
  }
  if (kind === "union") {
    check(node.variants.length > 1, "Incomplete union");
    return { kind, variants: node.variants.map(checkNode) };
  }
  if (kind === "array") {
    if (node.empty) return { kind, empty: true, item: { kind: "unknown" } };
    return { kind, item: checkNode(node.item) };
  }
  check(["number", "string", "null", "boolean"].includes(kind) &&
    (!volatile || ["uuid", "iso-date", "unix-timestamp"].includes(volatile)), "Unexpected primitive");
  return { kind, ...(volatile ? { volatile } : {}) };
}

function validateShape(probe, shape) {
  const { body } = shape;
  check(shape.status === 200 && shape.contentType === probe.media, "Unexpected feed response");
  check(isDeepStrictEqual(shape, { status: 200, contentType: probe.media, body: checkNode(body) }), "Only response shapes may be retained");
  if (probe.rss) return check(body.kind === "string", "Expected RSS text");
  const rows = probe.service === "remoteok" ? body : body.fields?.[probe.service === "smartrecruiters" ? "content" : "jobs"];
  check(rows?.kind === "array" && rows.item.kind === "object" &&
    probe.required.every(key => Object.hasOwn(rows.item.fields, key)), "Missing posting fields");
}

export function validateOpeningReplay(service, stored) {
  const probe = lookup(service);
  validateCapturedExchange(stored);
  const { capturedAt, shape } = stored;
  check(new Date(capturedAt).toISOString() === capturedAt && Date.parse(capturedAt) <= Date.now(), "Invalid capture timestamp");
  validateShape(probe, shape);
  const minimized = {
    version: 1, capturedAt, request: { method: "GET", url: probe.url, headers: {} },
    response: { status: 200, contentType: probe.media, headers: {} }, shape,
    ...(probe.rss ? { elements: { channel: channelFields, item: itemFields, optionalMedia: true } } : {}),
  };
  check(isDeepStrictEqual(stored, minimized), "Expected a shape-only capture for the selected public GET");
  assertNoSecrets(minimized, service);
  return minimized;
}

export function replayOpening(service) {
  const text = readFileSync(resolve(root, openingCapturePath(service)), "utf8");
  check(text.length <= 65536, "Oversize capture");
  return validateOpeningReplay(service, JSON.parse(text));
}

function getOnly(url, accept) {
  return async (target, init) => {
    check(target === url && init.method === "GET" && init.body === undefined, "Unexpected request");
    return fetch(url, { method: "GET", headers: { accept }, credentials: "omit", redirect: "error", signal: init.signal });
  };
}

async function capturePublic(probe) {
  const { url, service, media, rss } = probe;
  const { capturedAt, response, shape } = await captureExchange({
    url, method: "GET", extractOptions: options, fetchImpl: getOnly(url, media), maxBodyBytes: 32 * 1024 * 1024,
  });
  return validateOpeningReplay(service, {
    version: 1, capturedAt, request: { method: "GET", url, headers: {} },
    response: { status: response.status, contentType: shape.contentType, headers: {} }, shape,
    ...(rss ? { elements: inspectOpeningRss(response.body) } : {}),
  });
}

async function compare(probe, origin, live, outputRoot) {
  const { service, url, local, media } = probe;
  const capture = live ? await capturePublic(probe) : replayOpening(service);
  const fetchImpl = getOnly(origin + local, media);
  const result = await verifyEmulatorParity({
    realCapture: capture, emulatorOrigin: origin, method: "GET", path: local, diffOptions: options,
    fetchImpl, timeoutMs: 5000, maxBodyBytes: 1024 * 1024,
  });
  validateShape(probe, result.actualShape);
  if (probe.rss) {
    const localFeed = await captureExchange({ url: origin + local, method: "GET", fetchImpl, timeoutMs: 5000, maxBodyBytes: 1024 * 1024 });
    check(isDeepStrictEqual(inspectOpeningRss(localFeed.response.body), capture.elements), "RSS elements changed");
  }
  const issues = result.issues.map(({ kind, path }) => ({ kind, path }));
  const saved = live && result.ok ? ".cache/gtm/captures/" + service + "/public-jobs.json" : undefined;
  if (saved) saveCapture(resolve(outputRoot, saved), capture);
  return {
    service, evidence: live ? "anonymous-public-get" : "offline-shape-replay", request: url, local,
    capturedAt: capture.capturedAt, comparedAt: result.verifiedAt, match: result.ok, issues,
    shapeSha256: createHash("sha256").update(JSON.stringify(capture.shape)).digest("hex"),
    ...(probe.rss ? { elements: capture.elements } : {}), ...(saved ? { saved } : {}),
  };
}

export async function openingsParity(args = [], outputRoot = root) {
  const live = args.length === 2 && args[0] === "--capture-public" && probes.some(row => row.service === args[1]);
  check(live || args.length === 0, "Usage: node --import vibelang/register qa/openings-parity.mjs [--capture-public SERVICE]");
  const server = await startOutreachEmulator();
  const results = [];
  try {
    const url = new URL(server.origin);
    check(url.protocol === "http:" && url.hostname === "127.0.0.1" && Number(url.port) >= 1024 && url.origin === server.origin,
      "Expected loopback emulator");
    for (const probe of probes) {
      try {
        results.push(await compare(probe, server.origin, live && probe.service === args[1], outputRoot));
      } catch (error) {
        results.push({ service: probe.service, match: false, error: error instanceof Refusal ? error.message : "Capture or validation failed" });
      }
    }
  } finally {
    await server.close();
  }
  return { scope: "First public GET response structure only", credentialed: false, registryUpdated: false, results };
}

if (import.meta.main) {
  const report = await openingsParity(process.argv.slice(2));
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  if (report.results.some(row => !row.match)) process.exitCode = 1;
}
