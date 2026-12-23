// spec/index.md, "Story: Enter a simulation"
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { apolloApiKey } from "../emulators/gtm/api/apollo-query.vibe";

function shape(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "[" + [...new Set(value.map(shape))].sort().join(" | ") + "]";
  if (typeof value !== "object") return typeof value;
  return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + shape(value[key])).join(",") + "}";
}
function payload(data, headers) {
  const type = headers["content-type"]?.split(";")[0];
  if (!data.length) return null;
  if (type === "application/json" || type === "application/problem+json") return shape(JSON.parse(data.toString("utf-8")));
  if (type === "application/x-www-form-urlencoded") return "form " + shape(Object.fromEntries(new URLSearchParams(data.toString("utf-8"))));
  if (type === "image/gif") {
    assert.equal(data.subarray(0, 6).toString(), "GIF89a");
    return type;
  }
  assert.ok(type === "video/mp4" || type === "application/octet-stream");
  assert.equal(data.subarray(4, 8).toString(), "ftyp");
  return "video/mp4";
}
const selected = ["content-type", "content-range", "x-upload-content-type", "x-upload-content-length", "x-local-site", "x-restli-protocol-version", "linkedin-version", "offset", "file_size"];
function fixtureValue(text) {
  return text.replace(/http:\/\/127\.0\.0\.1:\d+/g, "{service}")
    .replace(/([?&]upload_(?:id|token)=)[^&\s"\\]+/g, "$1{fixture}");
}

function exampleBody(bytes, headers) {
  if (!bytes.length) return null;
  const type = headers["content-type"]?.split(";")[0];
  if (type === "application/json" || type === "application/problem+json") return { json: JSON.parse(fixtureValue(bytes.toString("utf8"))) };
  if (type === "application/x-www-form-urlencoded") {
    const form = new URLSearchParams(bytes.toString("utf8"));
    return { form: [...form].map(([key, value]) => [key, fixtureValue(value)]) };
  }
  assert.ok(["video/mp4", "application/octet-stream", "image/gif"].includes(type));
  return { base64: bytes.toString("base64"), bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}

function exampleHeaders(headers, names) {
  return Object.fromEntries(names.filter(key => headers[key]).map(key => [key, fixtureValue(headers[key])]));
}

function describe(req, input, response, output) {
  const url = new URL(req.url, "http://127.0.0.1");
  const constants = new Set(["fields", "part", "metric", "tweet.fields", "mode", "format", "uploadType", "notifySubscribers", "content", "reveal_personal_emails", "reveal_phone_number", "run_waterfall_email", "run_waterfall_phone"]);
  const query = [...url.searchParams].map(([key, value]) => key + "=" + (constants.has(key) ? value : "<value>")).sort();
  const path = url.pathname.replace(/(urn%3Ali%3A(?:share|ugcPost)%3A)\d+/gi, "$1{id}").replace(/\/(?:\d{3,}(?:_\d+)?|[0-9a-f]{16})(?=\/|$)/g, "/{id}");
  const headers = selected.filter(key => req.headers[key]).map(key => key + "=" +
    (["content-range", "x-upload-content-length", "file_size"].includes(key) ? "<value>" : req.headers[key]));
  return {
    method: req.method, path: path + (query.length ? "?" + query.join("&") : ""),
    auth: Boolean(req.headers.authorization || req.headers["x-api-key"]), headers, request: payload(input, req.headers),
    status: response.statusCode, location: Boolean(response.headers.location), response: payload(output, response.headers),
  };
}
async function read(stream) {
  const parts = [];
  let length = 0;
  for await (const part of stream) {
    length += part.length;
    assert.ok(length <= 1048576);
    parts.push(part);
  }
  assert.ok(stream.complete);
  return Buffer.concat(parts);
}

export function createTrafficRecorder({ exporting = false } = {}) {
  const records = [];
  const examples = [];
  const probes = [];
  const cleanup = [];

  async function observe(service, create) {
    const target = await create();
    cleanup.push(target.close);
    const url = new URL(target.origin);
    assert.equal(target.origin, url.origin);
    assert.equal(url.hostname, "127.0.0.1");
    assert.equal(url.protocol, "http:");
    assert.ok(Number(url.port) >= 1024);
    let scenario;
    let source;
    const failures = [];
    const server = createServer((req, res) => {
      async function relay() {
        const auth = req.headers.authorization;
        assert.equal("http://" + req.headers.host, origin);
        assert.ok(!req.headers.origin && !req.headers.cookie);
        assert.equal(req.headers["x-api-key"], service === "apollo" && scenario !== "match/denied" ? apolloApiKey : undefined);
        if (service === "apollo") assert.equal(auth, undefined);
        assert.ok(!auth || auth === "OAuth rehearsal-page-reels" ||
          /^Bearer rehearsal-(gmail|gmail-send|youtube|tiktok|x|bluesky|facebook|instagram|mastodon|linkedin|threads|pinterest|page-reels)$/.test(auth));
        assert.ok(/^\/[^/]/.test(req.url) && new URL(req.url, origin).origin === origin);
        assert.ok(scenario);
        const input = await read(req);
        const upstream = request({
          hostname: url.hostname, port: url.port, method: req.method, path: req.url, agent: false,
          headers: { ...req.headers, host: url.host }, signal: AbortSignal.timeout(5000),
        });
        const pending = once(upstream, "response");
        upstream.end(input);
        const [response] = await pending;
        const output = await read(response);
        records.push({ service, scenario, ...describe(req, input, response, output) });
        if (exporting) examples.push({
          service, scenario, source,
          request: { method: req.method, path: fixtureValue(req.url), authenticated: Boolean(auth || req.headers["x-api-key"]),
            headers: exampleHeaders(req.headers, selected), body: exampleBody(input, req.headers) },
          response: { status: response.statusCode,
            headers: exampleHeaders(response.headers, ["content-type", "location", "x-restli-id"]), body: exampleBody(output, response.headers) },
        });
        const rewrite = value => value.replaceAll(target.origin, origin);
        const headers = { "cache-control": "no-store" };
        for (const key of ["content-type", "x-emulator-instance", "x-restli-id"]) {
          if (response.headers[key]) headers[key] = response.headers[key];
        }
        if (response.headers.location) {
          assert.equal(new URL(response.headers.location).origin, target.origin);
          headers.location = rewrite(response.headers.location);
        }
        res.writeHead(response.statusCode, headers);
        res.end(rewrite(output.toString("utf-8")));
      }
      relay().catch(error => {
        failures.push(error);
        res.destroy();
      });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = "http://127.0.0.1:" + server.address().port;
    cleanup.push(() => new Promise(resolve => server.close(resolve)));
    return {
      target, run: async (label, fn, driver = "client") => {
        assert.equal(scenario, undefined, "Run one scenario at a time per service");
        const before = records.length;
        scenario = label;
        source = driver;
        try {
          const result = await fn({ origin });
          if (failures.length) throw new AggregateError(failures, "Invalid " + service + " traffic");
          assert.ok(records.length > before, "No requests for " + label);
          return result;
        } finally {
          scenario = undefined;
        }
      },
    };
  }

  async function refused(service, scenario, path, expected, body, channel) {
    const before = records.length;
    await service.run(scenario, async ({ origin }) => {
      const response = await fetch(origin + path, {
        method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(5000),
        headers: { ...(body ? { "content-type": "application/json" } : {}),
          ...(channel === "apollo" ? { "x-api-key": apolloApiKey } :
            channel ? { authorization: "Bearer rehearsal-" + channel } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      assert.equal(response.status, expected);
      await response.arrayBuffer();
    }, "probe");
    assert.equal(records.length, before + 1);
    probes.push({ service: records[before].service, scenario });
  }

  function application(row, names, responseNames) {
    const { service, scenario, method, path, authenticated, headers, input, responseHeaders, status, output } = row;
    const selected = exampleHeaders(headers, names);
    records.push({
      service, scenario, method, path, auth: authenticated,
      headers: Object.entries(selected).map(([name, value]) => name + "=" + value), request: payload(input, headers),
      status, location: Boolean(responseHeaders.location), response: payload(output, responseHeaders),
    });
    if (exporting) examples.push({
      service, scenario, source: "application",
      request: { method, path, authenticated, headers: selected, body: exampleBody(input, headers) },
      response: { status, headers: exampleHeaders(responseHeaders, responseNames),
        body: exampleBody(output, responseHeaders) },
    });
  }

  async function close() {
    const results = await Promise.allSettled(cleanup.splice(0).reverse().map(stop => stop()));
    const errors = results.filter(result => result.status === "rejected").map(result => result.reason);
    if (errors.length) throw new AggregateError(errors, "Could not close all traffic fixtures");
  }

  return { observe, refused, application, records, examples, probes, close };
}
