import { createTrafficRecorder } from "./gtm-traffic.mjs";
import { readSocialReceipt, startSocialReplay } from "./gtm-social.mjs";
import { marketProbes } from "./gtm-market.mjs";
import { verifyRequestLog } from "./request-log.mjs";
import { referenceCapture } from "../emulators/gtm/web/lab-reference.vibe";
import { icon as labIcon, labIconPaths } from "../emulators/gtm/web/lab-icons.vibe";
import { channelActions, channelSites } from "../emulators/gtm/web/lab-catalog.vibe";
import { mailFolder, workspaceExamples } from "../emulators/gtm/web/lab-listings.vibe";
import { createLabPages, labStyles } from "../emulators/gtm/web/lab-pages.vibe";
import { conversationPage } from "../emulators/gtm/web/lab-conversations.vibe";
import { esc as escapeHtml, icon as sharedIcon } from "../src/ui.vibe";
import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { listenFixture } from "../emulators/data/fixture-server.vibe";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gtmHealthPath, gtmServiceNames, startGtmService, startGtmSuite } from "../emulators/gtm/service.vibe";
import { linkedinExample, pinsExample, reelExample, socialExamples, threadsExample, xVideoExample } from "../emulators/gtm/api/social-fixtures.vibe";
import { apolloApiKey, apolloFilters, searchQuery } from "../emulators/gtm/api/apollo-query.vibe";
import { markers } from "../emulators/data/markers.vibe";
import { decodeFeed } from "../emulators/gtm/api/boards-feed.vibe";
import { startSocialEmulator } from "../emulators/gtm/api/social-emulator.vibe";
import { emulatorConnection, startMailEmulator } from "../emulators/gtm/api/mail-emulator.vibe";
import {
  startApolloProbe, startBoardScanProbe, startContainerProbe, startFeedProbe, startInstagramCursorProbe,
  startInstagramReplyProbe, startThreadsProbe, startUploadProbe, startXMetricsProbe, startXPostProbe,
  startYoutubeReplyProbe,
} from "../emulators/gtm/fixtures/provider-http.vibe";

// spec/index.md, "Story: Enter a simulation / Only this machine reaches a site, by a loopback name or a hostname the catalog lists"
async function checkFixtureListener() {
  const calls = []
  const service = await listenFixture((req,res) => {
    calls.push([req.method,req.url])
    req.pipe(res)
  })
  const { origin,close } = service
  const { port } = new URL(origin)
  const probe = (path,host,headers = {}) => new Promise((resolve,reject) => {
    const request = httpRequest(origin,{ path,headers:{ host,...headers },agent:false },res => {
      res.once("error",reject)
      res.once("end",() => resolve(res.statusCode))
      res.resume()
    })
    request.once("error",reject)
    request.end()
  })
  try {
    assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/)
    const response = await fetch(origin + "/submit",{ method:"POST",headers:{ origin,connection:"close" },body:"example=local" })
    assert.equal(response.status,200)
    assert.equal(await response.text(),"example=local")
    const local = "localhost:" + port
    assert.equal(await probe("/record?q=one",local,{ origin:"http://" + local }),200)
    assert.equal(await probe("/record",local),200)
    assert.equal(await probe("/record","example.test:" + port),400)
    assert.equal(await probe("/record","localhost:0"),400)
    assert.equal(await probe("/record",local,{ origin:"https://example.test" }),400)
    assert.equal(await probe("/record",local,{ origin }),400)
    assert.equal(await probe("/record",local,{ origin:"null" }),400)
    assert.equal(await probe("//example.test",local),400)
    assert.equal(await probe("http://example.test/test",local),400)
    assert.deepEqual(calls,[["POST","/submit"],["GET","/record?q=one"],["GET","/record"]])
    await assert.rejects(listenFixture(() => {},Number(port)),{code:"EADDRINUSE"})
  } finally { await close() }
  const reopened = await listenFixture((_req,res) => res.end("ready"),Number(port))
  try {
    assert.equal(reopened.origin,origin)
    assert.equal(await (await fetch(origin,{headers:{connection:"close"}})).text(),"ready")
  } finally { await reopened.close() }
  for (const port of [-1,65536,1.5,"bad"]) await assert.rejects(listenFixture(() => {},port),RangeError)
}

const token = name => "Bearer rehearsal-" + name;
const json = { "content-type": "application/json" };
const send = body => ({ method: "POST", headers: json, body: JSON.stringify(body) });
const form = fields => ({ method: "POST", body: new URLSearchParams(fields) });

function client(origin) {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  async function request(path, options = {}, expected = 200) {
    const url = new URL(path, origin);
    assert.equal(url.origin, origin);
    const response = await fetch(url, { ...options, redirect: expected === 307 ? "manual" : "error", signal: AbortSignal.timeout(10000) });
    assert.equal(response.status, expected, (options.method ?? "GET") + " " + path + " returned " + response.status);
    return response;
  }
  const api = async (...args) => (await request(...args)).json();
  const html = async (...args) => (await request(...args)).text();
  const as = (name, headers) => async (path, options = {}, expected) =>
    api(path, { ...options, headers: { authorization: token(name), ...headers, ...options.headers } }, expected);
  const state = async () => (await api("/__control/state")).state;
  return { origin, request, api, html, as, state };
}

async function apollo({ api, state }) {
  const apiKey = "sim-apollo-api-key";
  const keyed = key => ({ method: "POST", headers: { ...json, "x-api-key": key } });
  const post = keyed(apiKey);
  const search = "/api/v1/mixed_people/api_search?person_titles%5B%5D=Founder";
  const keyless = await api(search, { method: "POST", headers: json }, 401);
  assert.equal(keyless.error_details.code, "AUTH.AUTHENTICATION.CREDENTIALS_MISSING");
  assert.equal((await api(search, { method: "POST", headers: { ...json, authorization: "Bearer test-token" } }, 401)).error_details.code,
    "AUTH.AUTHENTICATION.ACCESS_TOKEN_INVALID");
  assert.equal((await api("/api/v1/organizations/enrich?domain=orbit.example", {}, 401)).error_details.code, "AUTH.AUTHENTICATION.CREDENTIALS_MISSING");
  assert.equal((await state()).searches, 0);
  const { people, total_entries } = await api(search, post);
  assert.equal(total_entries, 1);
  assert.equal(people[0].email, undefined);
  const match = "/api/v1/people/match?id=" + people[0].id +
    "&reveal_personal_emails=false&reveal_phone_number=false&run_waterfall_email=false&run_waterfall_phone=false";
  const required = await api(match.replace("phone=false", "phone=true"), post, 400);
  assert.equal(required.error_details.code, "SEARCH.VALIDATION.WEBHOOK_URL_REQUIRED");
  assert.equal((await state()).credits, 0);
  const before = await state();
  for (const id of [people[0].id,"000000000000000000000002"]) {
    await api(match,{ ...post,body:JSON.stringify({id}) },422);
  }
  await api("/api/v1/people/match?email=avery%40orbit.example",{ ...post,body:JSON.stringify({email:"sam@orbit.example"}) },422);
  assert.deepEqual(await state(),before);
  const { person, request_id_str } = await api(match, post);
  assert.equal(person.id, people[0].id);
  assert.equal(person.email, "avery@orbit.example");
  assert.deepEqual((await state()).receipts, [{ request_id_str, id: person.id, credits: 1 }]);
  const denied = await api("/api/v1/mixed_people/api_search", { ...keyed("live-key"), body: JSON.stringify({ person_titles: ["Founder"] }) }, 401);
  assert.equal(denied.error_details.code, "AUTH.AUTHENTICATION.API_KEY_INVALID");
  assert.doesNotMatch(JSON.stringify(denied), /live-key/);
  const body = { ...keyed(apiKey), body: JSON.stringify({ person_titles: ["Head of Sales"], person_locations: ["New York"], page: 1 }) };
  assert.equal((await api("/api/v1/mixed_people/api_search", body)).people[0].first_name, "Sam");
  await api("/api/v1/mixed_people/api_search", { ...keyed(apiKey), body: JSON.stringify({ person_titles: "Founder" }) }, 422);
  const matchBy = detail => api("/api/v1/people/match", { ...keyed(apiKey), body: JSON.stringify(detail) });
  assert.equal((await matchBy({ email: "SAM@orbit.example" })).person.id, "000000000000000000000002");
  assert.equal((await matchBy({ first_name: "Devin", last_name: "Vale", domain: "pine.example" })).person.organization.name, "Pine Labs");
  assert.equal((await matchBy({ name: "Avery Rowan", organization_name: "Orbit Tools", reveal_personal_emails: true })).person.personal_emails.length, 0);
  assert.equal((await matchBy({ linkedin_url: "https://www.linkedin.com/in/fixture-devin" })).person.last_name, "Vale");
  const hashed = createHash("md5").update("devin@pine.example").digest("hex");
  assert.equal((await matchBy({ hashed_email: hashed })).person.id, "000000000000000000000003");
  assert.equal((await matchBy({ name: "Avery Rowan" })).person, null);
  await api("/api/v1/people/match", { ...keyed(apiKey), body: JSON.stringify({ email: "not-an-email" }) }, 422);
  const bulk = details => ({ ...keyed(apiKey), body: JSON.stringify({ details }) });
  const found = await api("/api/v1/people/bulk_match?reveal_personal_emails=false", bulk([{ email: "avery@orbit.example" }, { email: "nobody@orbit.example" }]));
  assert.deepEqual([found.status, found.total_requested_enrichments, found.missing_records, found.credits_consumed], ["success", 2, 1, 1]);
  assert.deepEqual(found.matches.map(row => row?.id ?? null), ["000000000000000000000001", null]);
  const many = await api("/api/v1/people/bulk_match", bulk(Array.from({ length: 11 }, () => ({ email: "avery@orbit.example" }))), 400);
  assert.equal(many.error_code, "RECORD_LIMIT_EXCEEDED");
  assert.equal((await api("/api/v1/people/bulk_match", bulk([]), 400)).error_code, "INVALID_REQUEST");
  const enrich = "/api/v1/organizations/enrich";
  const read = { headers: { "x-api-key": apiKey } };
  assert.equal((await api(enrich + "?domain=orbit.example", read)).organization.primary_domain, "orbit.example");
  assert.deepEqual(await api(enrich + "?domain=unknown.example", read), {});
  const missing = await api(enrich, read, 422);
  assert.equal(missing.error_details.code, "ORGANIZATION.VALIDATION.ORGANIZATION_IDENTIFIER_REQUIRED");
  await api(enrich + "?domain=orbit.example", { headers: { "x-api-key": "live-key" } }, 401);
}

async function fixture(start, exercise) {
  const service = await start();
  try {
    await exercise(service, client(service.origin));
  } finally {
    await service.close();
  }
}

// spec/index.md, "Story: Find and select"
async function providerLookups() {
  const reads = [];
  await fixture(() => startBoardScanProbe(path => reads.push(path) !== 2), async (_, { api }) => {
    const first = "/v0/postings/paged?mode=json&skip=0&limit=50";
    const more = "/v0/postings/paged?mode=json&skip=50&limit=50";
    assert.equal((await api("/health")).service, "boards");
    const page = await api(first);
    assert.equal(page.length, 50);
    assert.deepEqual(await api(more, {}, 503), { error: "Scan interrupted" });
    const resumed = await api(more);
    assert.equal(resumed.length, 3);
    assert.equal(new Set([...page, ...resumed].map(row => row.id)).size, 53);
    assert.deepEqual(reads, [first, more, more]);
  });
  await fixture(startFeedProbe, async (_, { api, html }) => {
    for (const board of ["lever", "ashby", "greenhouse"]) {
      const data = await api("/" + board);
      const rows = data.jobs ?? data;
      assert.equal(rows.length, board === "ashby" ? 2 : 1);
      assert.equal(rows.filter(row => row.isListed !== false).length, 1);
      if (board === "ashby") assert.equal(rows[1].title, "Unpublished role");
    }
    await html("/other", {}, 404);
  });
  await fixture(startApolloProbe, async (service, { api, html, request }) => {
    const path = "/api/v1/people/match?id=000000000000000000000001";
    const post = { method: "POST", headers: { "x-api-key": apolloApiKey } };
    await html(path, { method: "POST", headers: { "x-api-key": "not-a-fixture" } }, 401);
    assert.equal(service.attempts, 1);
    assert.equal(service.requests.length, 0);
    assert.equal((await api(path, post)).person.name, "Avery Rowan");
    assert.equal(service.requests[0].size, 0);
    service.select("oversize");
    assert.ok((await html(path, post)).length > 2 * 1024 * 1024);
    service.select("malformed");
    assert.equal(await html(path, post), "{private");
    service.select("html");
    const response = await request(path, post);
    assert.equal(response.headers.get("content-type"), "text/html");
    await response.text();
  });
}

// spec/index.md, "Story: Participate on a site"
async function providerResponses() {
  await fixture(startXPostProbe, async (service, { request, html }) => {
    const post = { method: "POST", headers: { authorization: token("x") } };
    const path = "/2/tweets";
    for (const headers of [{ origin: "http://127.0.0.1" }, { cookie: "fixture=1" }]) {
      await html(path, { ...post, headers: { ...post.headers, ...headers } }, 403);
    }
    await html(path, { ...post, headers: { authorization: token("instagram") } }, 401);
    assert.equal(service.attempts, 3);
    assert.equal(service.requests.length, 0);
    assert.throws(() => service.select("toString"), /Unknown provider fixture/);
    for (const [mode, status] of Object.entries({
      redirect: 307, unauthorized: 401, forbidden: 403, limited: 429, timeout: 408, unavailable: 503,
      invalid: 422, partial: 201, conflict: 201, malformedId: 201, oversize: 201,
    })) {
      service.select(mode);
      const response = await request(path, post, status);
      const body = await response.text();
      if (mode === "redirect") assert.equal(response.headers.get("location"), "/unapproved");
      if (mode === "oversize") assert.ok(body.length > 262144);
      if (mode === "partial") assert.equal(body, "partial");
      if (mode === "conflict") assert.deepEqual(JSON.parse(body), { data: { id: "123" }, errors: ["private"] });
      if (mode === "malformedId") assert.equal(JSON.parse(body).data.id, "private");
      assert.equal(service.attempts, 1);
      assert.equal(service.requests.length, 1);
    }
    service.select("disconnect");
    await assert.rejects(request(path, post), TypeError);
    assert.equal(service.requests.length, 1);
  });
  await fixture(startXMetricsProbe, async (service, { as }) => {
    const x = as("x");
    const path = "/2/tweets/123?tweet.fields=attachments,author_id,public_metrics";
    service.select("otherAuthor");
    assert.equal((await x(path)).data.author_id, "102");
    service.select("video");
    assert.deepEqual((await x(path)).data.attachments.media_keys, ["13_123"]);
  });
  await fixture(startThreadsProbe, async (service, { as }) => {
    service.select("misdirected");
    assert.deepEqual(await as("threads")("/v1.0/" + threadsExample.accountId + "/threads", { method: "POST" }, 421), { id: "12" });
  });
  await fixture(startInstagramCursorProbe, async (service, { as }) => {
    service.select("repeated");
    for (const suffix of ["", "?after=25.case_1-a"]) {
      const page = await as("instagram")("/v27.0/710/comments" + suffix);
      assert.equal(page.paging.cursors.after, "25.case_1-a");
      assert.ok(page.paging.next.startsWith(service.origin + "/wrong?"));
    }
  });
  await fixture(startContainerProbe, async (_, { as }) => {
    assert.equal((await as("instagram")("/v27.0/100")).status_code, "IN_PROGRESS");
  });
  await fixture(startInstagramReplyProbe, async (service, { as }) => {
    const reply = () => as("instagram")("/v27.0/711/replies", { method: "POST" });
    assert.equal((await reply()).id, "715");
    service.select("parent");
    assert.equal((await reply()).id, "711");
  });
  await fixture(startYoutubeReplyProbe, async (service, { as }) => {
    const youtube = as("youtube");
    service.select("otherOwner");
    const list = await youtube("/youtube/v3/videos");
    assert.notEqual(list.items[0].snippet.channelId, socialExamples.youtube.accountId);
    service.select("wrongParent");
    const reply = await youtube("/youtube/v3/comments", { method: "POST" });
    assert.equal(reply.snippet.parentId, "UgThread");
  });
  await fixture(startUploadProbe, async (service, { request }) => {
    const path = "/upload/youtube/v3/videos";
    const headers = { authorization: token("youtube") };
    const session = await request(path, { method: "POST", headers });
    const target = new URL(session.headers.get("location"));
    await session.text();
    assert.equal(target.hostname, "127.0.0.1");
    assert.notEqual(target.origin, service.origin);
    service.select("redirect");
    const upload = await request(path, { method: "PUT", headers, body: "local" }, 307);
    assert.equal(upload.headers.get("location"), target.origin + "/redirect");
    await upload.text();
    assert.equal(service.escaped, 0);
    await client(target.origin).html(target.href, {}, 403);
    assert.equal(service.escaped, 1);
  });
}

async function boards({ api, state }) {
  const greenhouse = await api("/v1/boards/open/jobs?content=true");
  assert.equal(greenhouse.meta.total, 2);
  const lever = await api("/v0/postings/paged?mode=json&skip=50&limit=50");
  assert.equal(lever.length, 3);
  const ashby = await api("/posting-api/job-board/example");
  assert.deepEqual(ashby.jobs.map(job => job.isListed), [true, false]);
  assert.equal((await state()).reads, 3);
  await api("/__control/reset", send({}));
  assert.equal((await state()).reads, 0);
}

// spec/index.md, "Story: Participate on a site"
async function community({ as }) {
  const youtube = as("youtube");
  const post = { channel: "youtube", receipt: "local_00001" };
  assert.equal((await youtube("/__control/seed", send(post))).seeded, true);
  assert.equal((await youtube("/__control/seed", send(post))).seeded, false);
  const path = "/youtube/v3/commentThreads?videoId=" + post.receipt + "&part=snippet&order=time&textFormat=plainText&maxResults=10";
  const { items } = await youtube(path);
  const single = path.replace("maxResults=10", "maxResults=1");
  const beforeReply = await youtube(single);
  assert.ok(beforeReply.nextPageToken);
  const continuation = single + "&pageToken=" + encodeURIComponent(beforeReply.nextPageToken);
  const nextThread = await youtube(continuation);
  assert.deepEqual([...beforeReply.items, ...nextThread.items], items);
  assert.deepEqual(await youtube(continuation), nextThread);
  await youtube(continuation + "x", {}, 400);
  await youtube(continuation.replace("maxResults=1", "maxResults=2"), {}, 400);
  const [question, stop] = items.map(row => row.snippet.topLevelComment);
  assert.equal(stop.snippet.textDisplay, "STOP");
  const reply = (parentId, code) => youtube("/youtube/v3/comments?part=snippet",
    send({ snippet: { parentId, textOriginal: "The demo starts at noon." } }), code);
  await reply(stop.id, 400);
  await reply(question.id, 200);
  await reply(question.id, 400);
  assert.deepEqual((await youtube(path)).items.map(row => row.snippet.totalReplyCount), [1, 0]);
  const afterReply = await youtube(single);
  assert.notEqual(afterReply.etag, beforeReply.etag);
  await youtube(continuation, {}, 400);
  assert.ok(afterReply.nextPageToken);
  assert.notEqual(afterReply.nextPageToken, beforeReply.nextPageToken);
  const fresh = single + "&pageToken=" + encodeURIComponent(afterReply.nextPageToken);
  assert.deepEqual(await youtube(fresh), nextThread);
  const instagram = as("instagram");
  const owner = socialExamples.instagram.accountId;
  assert.deepEqual(await instagram("/v22.0/me?fields=id,username"), { id: owner, username: "workshop" });
  assert.equal((await instagram("/v19.0/" + owner + "?fields=account_type")).account_type, "BUSINESS");
  const unknown = (await instagram("/v21.0/999999?fields=id", {}, 400)).error;
  assert.deepEqual([unknown.type, unknown.code, unknown.error_subcode], ["GraphMethodException", 100, 33]);
  assert.equal((await instagram("/v99.0/me", {}, 400)).error.code, 2500);
  assert.equal((await instagram("/v22.0/me?fields=password", {}, 400)).error.type, "OAuthException");
  const profile = await instagram("/v22.0/" + owner + "?fields=profile_picture_url,biography,website,ig_id");
  assert.deepEqual(Object.keys(profile), ["profile_picture_url", "biography", "website", "ig_id"]);
  assert.equal(typeof profile.ig_id, "number");
  assert.match((await instagram("/v22.0/me?fields=id,favorite_color", {}, 400)).error.message, /nonexisting field \(favorite_color\) on node type/);
  const media = { channel: "instagram", receipt: "18000000000000001" };
  assert.equal((await instagram("/__control/seed", send(media))).seeded, true);
  const { data: comments } = await instagram("/v22.0/" + media.receipt + "/comments?fields=" +
    encodeURIComponent("id,from,user,text,timestamp,media,hidden,parent_id,replies.limit(1){id}") + "&limit=10");
  const first = "/v22.0/" + media.receipt + "/comments?fields=" +
    encodeURIComponent("id,from,user,text,timestamp,media,hidden,parent_id,replies.limit(1){id}") + "&limit=1";
  const page = await instagram(first);
  const { after } = page.paging.cursors;
  const next = new URL(page.paging.next);
  assert.equal(next.searchParams.get("after"), after);
  const second = await instagram(first + "&after=" + encodeURIComponent(after));
  assert.deepEqual([...page.data, ...second.data], comments);
  assert.equal(second.paging, undefined);
  await instagram(first + "&after=" + after + "x", {}, 400);
  await instagram(first + "&after=" + after + "&after=" + after, {}, 400);
  await instagram(first.replace("limit=1", "limit=2") + "&after=" + after, {}, 400);
  await instagram(first.replace("v22.0", "v21.0") + "&after=" + after, {}, 400);
  const dm = (body, code) => instagram("/v22.0/me/messages", send(body), code);
  const text = { text: "Thanks, see you on Saturday." };
  assert.equal((await dm({ recipient: { comment_id: comments[0].id }, message: text })).recipient_id, comments[0].from.id);
  assert.equal((await dm({ recipient: { comment_id: comments[0].id }, message: text }, 400)).error.error_subcode, 2018278);
  const sender = "17800000000000099";
  assert.equal((await dm({ recipient: { id: "17800000000000098" }, message: text }, 400)).error.error_subcode, 2018001);
  assert.equal((await instagram("/__control/seed", send({ channel: "instagram", sender }))).messages, 1);
  const sent = await dm({ recipient: { id: sender }, message: text, messaging_type: "RESPONSE" });
  assert.equal(sent.recipient_id, sender);
  assert.equal((await dm({ recipient: { id: sender }, message: { text: "x".repeat(1001) } }, 400)).error.code, 100);
  const inbox = await instagram("/v22.0/" + owner + "/conversations?platform=instagram&user_id=" + sender +
    "&fields=" + encodeURIComponent("participants,messages{id,message,from}"));
  assert.equal(inbox.data.length, 1);
  assert.deepEqual(inbox.data[0].messages.data.map(row => [row.id === sent.message_id, row.message, row.from.id]),
    [[true, text.text, owner], [false, "Is the workshop still open?", sender]]);
  assert.equal((await instagram("/v22.0/me/conversations?platform=messenger", {}, 400)).error.code, 100);
  const publicReply = await instagram("/v22.0/" + comments[0].id + "/replies", send({ message: "The demo starts at noon." }));
  await instagram(first + "&after=" + encodeURIComponent(after), {}, 400);
  const updated = await instagram(first);
  assert.deepEqual(updated.data[0].replies.data, [{ id: publicReply.id }]);
  assert.notEqual(updated.paging.cursors.after, after);
  assert.deepEqual(await instagram(first + "&after=" + encodeURIComponent(updated.paging.cursors.after)), second);
}

async function mail({ as }, service) {
  const gmail = as("gmail");
  const base = "/gmail/v1/users/me/";
  const before = await gmail(base + "profile");
  assert.equal(before.messagesTotal, 0);
  const raw = Buffer.from("To: example@studio.example\r\nSubject: Workshop\r\n\r\nDraft for local review.").toString("base64url");
  const draft = await gmail(base + "drafts", send({ message: { raw } }));
  assert.deepEqual(draft.message.labelIds, ["DRAFT"]);
  await gmail(base + "messages/send", send({ raw }), 404);
  const after = await gmail(base + "profile");
  assert.equal(after.threadsTotal, 1);
  assert.equal(after.messagesTotal, 1);
  assert.notEqual(after.historyId, before.historyId);
  const to = "example@studio.example";
  const remove = "List-Unsubscribe: <https://field-notes.example/unsubscribe/ab1234>";
  const submit = "List-Unsubscribe-Post: List-Unsubscribe=One-Click";
  const deliver = (list, code = 200) => {
    const headers = ["From: " + before.emailAddress, "To: " + to, "Date: Thu, 01 Oct 2026 12:00:00 GMT",
      "Message-ID: <demo@field-notes.example>", "Subject: Workshop", "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", ...list];
    const message = [...headers, "", Buffer.from("Workshop").toString("base64")].join("\r\n");
    return as("gmail-send")(base + "messages/send", send({ raw: Buffer.from(message).toString("base64url") }), code);
  };
  await deliver([remove], 400);
  await deliver([submit], 400);
  await deliver([remove.replace("https:", "http:"), submit], 400);
  await deliver([remove, submit + "x"], 400);
  await deliver([remove, submit, submit], 400);
  const sent = await deliver([remove, submit]);
  const record = await gmail(base + "messages/" + sent.id + "?format=full");
  assert.deepEqual(record.payload.headers.slice(-2).map(row => row.name + ": " + row.value), [remove, submit]);
  assert.equal((await gmail(base + "profile")).messagesTotal, 2);
  assert.throws(() => service.seedSentDraft(draft.id, "sent1"), /headers/);
  assert.throws(() => service.seedReply(draft.message.id, "reply1", "Hello"), /reply/);
  const source = Buffer.from(["From: " + before.emailAddress, "To: " + to, "Subject: Workshop",
    "Message-ID: <planned@studio.example>", "", "Draft for local review."].join("\r\n")).toString("base64url");
  const reviewed = await gmail(base + "drafts", send({ message: { raw: source } }));
  service.seedSentDraft(reviewed.id, "sent1");
  assert.throws(() => service.seedSentDraft(reviewed.id, "sent2"), /draft/);
  const next = await gmail(base + "drafts", send({ message: { raw } }));
  assert.notEqual(next.message.threadId, reviewed.message.threadId);
  service.seedReply("sent1", "reply1", "Yes, let's meet.");
  assert.throws(() => service.seedReply("sent1", "reply1", "Again"), /duplicate/);
  assert.throws(() => service.seedReply("reply1", "reply2", "Again"), /reply/);
  const thread = await gmail(base + "threads/" + reviewed.message.threadId + "?format=metadata");
  assert.deepEqual(thread.messages.map(row => [row.id, row.labelIds]), [["sent1", ["SENT"]], ["reply1", ["INBOX"]]]);
  const reply = await gmail(base + "messages/reply1?format=full");
  assert.equal(Buffer.from(reply.payload.body.data, "base64url").toString(), "Yes, let's meet.");
  assert.deepEqual(Object.fromEntries(reply.payload.headers.map(({ name, value }) => [name, value])), {
    From: to, To: before.emailAddress, Subject: "Re: Workshop", "In-Reply-To": "<planned@studio.example>",
    "Message-ID": "<reply1@studio.example>",
  });
  service.seedReply(sent.id, "stop", "STOP");
  const stop = await gmail(base + "messages/stop?format=full");
  assert.equal(stop.threadId, sent.threadId);
  assert.equal(Buffer.from(stop.payload.body.data, "base64url").toString(), "STOP");
}

async function marketing({ api, html, state }) {
  const path = "/action/email/message";
  const binding = escapeHtml('spec/index.md, "Story: Participate on a site"');
  assert.ok((await html(path)).includes('data-story="' + binding + '" data-quint="participate"'));
  const action = {
    productId: "demo", accountId: "operator", id: "first", target: "operator@studio.example",
    subject: "Workshop", body: "Would you like a local preview?", amountCents: "0",
  };
  await assert.rejects(html("https://outside.invalid/"), assert.AssertionError);
  const desk = await html("/");
  assert.match(desk, /<title>Campaign lab<\/title>[\s\S]*Campaign lab<\/strong>[\s\S]*<h1>Campaign lab<\/h1>/);
  for (const kind of ["Send message", "Search", "Run test ad"]) assert.match(desk, new RegExp(`<nav class="tiles" aria-label="${kind}">`));
  assert.match(await html(path, { ...form(action), headers: { origin: "https://outside.invalid" } }, 403), /Local requests only/);
  assert.equal((await state()).deliveries, 0);
  await html(path, form({ ...action, scenario: "stop" }), 400);
  await api("/__control/outcomes", send({ id: action.id, outcome: "stop" }));
  assert.match(await html(path, form(action)), /data-state="confirmed"/);
  assert.match(await html(path, form(action)), /data-replayed="true"/);
  assert.equal((await state()).replies, 0);
  assert.doesNotMatch(await html("/inbox"), /STOP/);
  await api("/__control/clock", send({ advance_ms: 7200000 }));
  assert.match(await html("/inbox"), /STOP/);
  assert.match(await html(path, form({ ...action, id: "later" }), 403), /Recipient unsubscribed/);
  const result = await state();
  assert.equal(result.deliveries, 1);
  assert.equal(result.replies, 1);
}

async function pageReels({ as, origin }) {
  const page = as("page-reels");
  const path = "/v27.0/me/video_reels";
  const { video_id, upload_url } = await page(path, form({ upload_phase: "start" }));
  assert.equal(upload_url, origin + "/video-upload/v27.0/" + video_id);
  const body = Buffer.from(socialExamples.youtube.videoBase64, "base64");
  const upload = {
    method: "POST", body, headers: {
      authorization: "OAuth rehearsal-page-reels", "content-type": "application/octet-stream",
      offset: "0", file_size: String(body.length),
    },
  };
  assert.equal((await page(upload_url, upload)).success, true);
  const description = "Local workshop preview";
  const finish = form({ upload_phase: "finish", video_state: "PUBLISHED", video_id, description });
  assert.equal((await page(path, finish)).success, true);
  const video = "/v27.0/" + video_id;
  const result = await page(video + "?fields=status,created_time,from,id,description");
  assert.equal(result.description, description);
  assert.equal(result.status.publishing_phase.publish_status, "published");
  assert.equal(result.rehearsal_video_sha256, createHash("sha256").update(body).digest("hex"));
  const metrics = await page(video + "/video_insights?metric=blue_reels_play_count");
  assert.equal(metrics.data[0].values[0].value, 83);
}

async function pinterest({ as }) {
  const pins = as("pinterest");
  const { boardId, title, text, altText, link, imageBase64 } = pinsExample;
  const { id } = await pins("/v5/pins", send({
    board_id: boardId, title, description: text, alt_text: altText, link,
    media_source: { source_type: "image_base64", content_type: "image/png", data: imageBase64 },
  }), 201);
  const pin = await pins("/v5/pins/" + id + "?pin_metrics=true");
  assert.equal(pin.title, title);
  assert.equal(pin.board_id, boardId);
  assert.equal(pin.pin_metrics.lifetime_metrics.comment, 3);
}

async function professional({ request, as }) {
  const now = new Date();
  const version = String(now.getUTCFullYear()) + String(now.getUTCMonth() + 1).padStart(2, "0");
  const headers = {
    authorization: token("linkedin"), "x-restli-protocol-version": "2.0.0", "linkedin-version": version,
  };
  const post = send({
    author: "urn:li:person:" + linkedinExample.accountId, commentary: linkedinExample.text,
    visibility: "PUBLIC", lifecycleState: "PUBLISHED", isReshareDisabledByAuthor: false,
    distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
  });
  const created = await request("/rest/posts", { ...post, headers: { ...headers, ...json } }, 201);
  const id = created.headers.get("x-restli-id");
  await created.body?.cancel();
  assert.match(id, /^urn:li:share:\d+$/);
  const linkedin = as("linkedin", headers);
  const published = await linkedin("/rest/posts/" + encodeURIComponent(id) + "?viewContext=READER");
  assert.equal(published.id, id);
  assert.equal(published.commentary, linkedinExample.text);
  const organization = "urn:li:organization:" + linkedinExample.organizationId;
  const minimal = { author: organization, commentary: linkedinExample.text, visibility: "PUBLIC", lifecycleState: "PUBLISHED",
    distribution: { feedDistribution: "MAIN_FEED" } };
  const write = (body, code) => request("/rest/posts", { ...send(body), headers: { ...headers, ...json } }, code);
  const second = await write(minimal, 201);
  const orgPost = second.headers.get("x-restli-id");
  await second.body?.cancel();
  const read = await linkedin("/rest/posts/" + encodeURIComponent(orgPost) + "?viewContext=READER");
  assert.deepEqual([read.author, read.isReshareDisabledByAuthor], [organization, false]);
  const listing = "/rest/posts?author=" + encodeURIComponent(organization) + "&q=author&count=1&fields=id,author";
  assert.deepEqual((await linkedin(listing)).elements, [{ id: orgPost, author: organization }]);
  const readBack = async body => {
    const response = await write(body, 201);
    await response.body?.cancel();
    return linkedin("/rest/posts/" + encodeURIComponent(response.headers.get("x-restli-id")) + "?viewContext=READER");
  };
  const options = { container: "urn:li:group:5000001", contentLandingPage: "https://workshop.example/rsvp", contentCallToActionLabel: "REGISTER" };
  const locked = await readBack({ ...minimal, visibility: "CONTAINER", isReshareDisabledByAuthor: true, ...options,
    lifecycleStateInfo: { isEditedByAuthor: false } });
  assert.deepEqual([locked.isReshareDisabledByAuthor, locked.visibility, locked.container, locked.contentLandingPage, locked.contentCallToActionLabel],
    [true, "CONTAINER", ...Object.values(options)]);
  const reshare = await readBack({ ...minimal, visibility: "CONNECTIONS", reshareContext: { parent: id } });
  assert.deepEqual([reshare.visibility, reshare.reshareContext], ["CONNECTIONS", { parent: id, root: id }]);
  assert.deepEqual((await readBack({ ...minimal, visibility: "LOGGED_IN", reshareContext: { parent: reshare.id } })).reshareContext,
    { parent: reshare.id, root: id });
  const refused = async (body, code) => (await write(body, code)).json();
  const unpermitted = await refused({ ...minimal, mood: "happy", distribution: { feedDistribution: "MAIN_FEED", audience: [] } }, 403);
  assert.deepEqual([unpermitted.status, unpermitted.serviceErrorCode], [403, 100]);
  assert.match(unpermitted.message, /Unpermitted fields present in REQUEST_BODY: .*\[\/mood, \/distribution\/audience\]$/);
  assert.equal((await refused({ ...minimal, visibility: "FRIENDS" }, 400)).code, "INVALID_VALUE_FOR_FIELD");
  assert.equal((await refused({ ...minimal, visibility: undefined }, 400)).code, "MISSING_FIELD");
  assert.equal((await refused({ ...minimal, commentary: "   " }, 400)).code, "INVALID_VALUE_BLANK_FIELD");
  assert.equal((await refused({ ...minimal, lifecycleState: "DRAFT" }, 400)).code, "INVALID_VALUE_FOR_FIELD");
  assert.equal((await refused({ ...minimal, visibility: "CONTAINER" }, 422)).code, "UNPROCESSABLE_ENTITY");
  assert.equal((await refused({ ...minimal, content: { media: { id: "urn:li:image:C1" } } }, 422)).message, "/content is not simulated");
  const foreign = await write({ ...minimal, author: "urn:li:organization:2000002" }, 403);
  assert.equal((await foreign.json()).code, "ACCESS_DENIED");
  const sunset = await linkedin("/rest/posts/" + encodeURIComponent(id) + "?viewContext=READER", { headers: { "linkedin-version": "202001" } }, 426);
  assert.equal(sunset.code, "NONEXISTENT_VERSION");
  const versionless = await request("/rest/posts/" + encodeURIComponent(id) + "?viewContext=READER",
    { headers: { authorization: headers.authorization, "x-restli-protocol-version": "2.0.0" } }, 400);
  assert.equal((await versionless.json()).code, "VERSION_MISSING");
}

// spec/index.md, "Story: Participate on a site"
async function social({ as, api, request, origin }) {
  const x = as("x");
  const { accountId, text } = socialExamples.x;
  await api("/2/tweets", send({ text }), 401);
  assert.equal((await api("/2/users/me", {}, 401)).title, "Unauthorized");
  const { data } = await x("/2/tweets", send({ text }), 201);
  assert.equal(data.text, text);
  const post = await x("/2/tweets/" + data.id + "?tweet.fields=author_id,public_metrics");
  assert.equal(post.data.text, text);
  assert.equal(post.data.author_id, accountId);
  assert.equal(post.data.public_metrics.impression_count, 83);
  const plain = await x("/2/tweets/" + data.id + "?tweet.fields=attachments,author_id,public_metrics");
  assert.deepEqual(plain.data, post.data);
  assert.ok(!Object.hasOwn(plain.data, "attachments"));
  await xReads(x, accountId, data.id);
  await xWrites(x, accountId);
  await youtubeUploads(as, origin, request);
  const tiktok = as("tiktok");
  const bytes = Buffer.from(socialExamples.tiktok.videoBase64, "base64");
  const start = await tiktok("/v2/post/publish/inbox/video/init/", send({
    source_info: { source: "FILE_UPLOAD", video_size: bytes.length, chunk_size: bytes.length, total_chunk_count: 1 },
  }));
  const { upload_url, publish_id } = start.data;
  await request(upload_url, { method: "PUT", body: bytes, headers: {
    "content-type": "video/mp4", "content-range": "bytes 0-" + (bytes.length - 1) + "/" + bytes.length,
  } }, 201);
  const published = await tiktok("/_rehearsal/publish", send({ receipt: "inbox:" + publish_id }));
  const query = async fields => {
    const result = await tiktok("/v2/video/query/?fields=" + fields, send({ filters: { video_ids: [published.id] } }));
    assert.equal(result.data.videos.length, 1);
    return result.data.videos[0];
  };
  const counters = "id,view_count,like_count,comment_count,share_count";
  const legacy = await query(counters);
  assert.equal(legacy.id, published.id);
  assert.ok(!Object.hasOwn(legacy, "create_time"));
  const { create_time, ...video } = await query(counters + ",create_time");
  assert.ok(Number.isSafeInteger(create_time) && create_time > 0 && create_time <= Math.floor(Date.now() / 1000));
  assert.deepEqual(video, legacy);
  await tiktokPosts(tiktok, request);
}

async function xReads(x, accountId, latest) {
  const me = await x("/2/users/me?user.fields=created_at,description,public_metrics,verified&expansions=most_recent_tweet_id&tweet.fields=created_at");
  assert.equal(me.data.username, "studio_rehearse");
  assert.equal(me.data.verified, false);
  assert.ok(me.data.public_metrics.followers_count > 0);
  assert.equal(me.includes.tweets[0].id, latest);
  const wrong = await x("/2/users/me?user.fields=favorite_color", {}, 400);
  assert.equal(wrong.title, "Invalid Request");
  assert.deepEqual(wrong.errors[0].parameters, { "user.fields": ["favorite_color"] });
  assert.equal((await x("/2/users/by/username/harbor_bakery?user.fields=description")).data.id, "2001");
  const some = await x("/2/users/by?usernames=riverside_books,nobody_here");
  assert.deepEqual(some.data.map(user => user.username), ["riverside_books"]);
  assert.equal(some.errors[0].detail, "Could not find user with usernames: [nobody_here].");
  assert.equal((await x("/2/users/2002")).data.username, "riverside_books");
  assert.deepEqual((await x("/2/users?ids=2001,2002")).data.map(user => user.id), ["2001", "2002"]);
  await x("/2/users/by/username/not-a-handle!", {}, 400);
  const thread = await x("/2/tweets/1860000000000000103?tweet.fields=conversation_id,in_reply_to_user_id,entities&expansions=author_id,referenced_tweets.id");
  assert.equal(thread.data.conversation_id, "1860000000000000102");
  assert.equal(thread.data.in_reply_to_user_id, "2002");
  assert.equal(thread.data.entities.hashtags[0].tag, "bakery");
  assert.equal(thread.includes.users[0].username, "harbor_bakery");
  assert.equal(thread.includes.tweets[0].id, "1860000000000000102");
  assert.equal((await x("/2/tweets/1999999999999999999")).errors[0].title, "Not Found Error");
  assert.equal((await x("/2/tweets/1860000000000000104")).errors[0].title, "Authorization Error");
  await x("/2/tweets/abc", {}, 400);
  assert.deepEqual((await x("/2/tweets?ids=1860000000000000101," + latest)).data.map(item => item.id), ["1860000000000000101", latest]);
  const search = query => x("/2/tweets/search/recent?query=" + encodeURIComponent(query) + "&tweet.fields=author_id");
  const bakery = await search("from:harbor_bakery #bakery -is:reply");
  assert.deepEqual(bakery.data.map(item => item.id), ["1860000000000000101"]);
  assert.equal(bakery.meta.result_count, 1);
  assert.deepEqual((await search('(sourdough OR "story time") -from:harbor_bakery')).data.map(item => item.id), ["1860000000000000106", "1860000000000000102"]);
  assert.deepEqual(await search("nothing_matches_this"), { meta: { result_count: 0 } });
  await x("/2/tweets/search/recent", {}, 400);
  await x("/2/tweets/search/recent?query=bakery&max_results=5", {}, 400);
  await x("/2/tweets/search/recent?query=color:blue", {}, 400);
  assert.deepEqual((await search("url:riverside-library")).data.map(item => item.id), ["1860000000000000102"]);
  assert.deepEqual((await search("in_reply_to_tweet_id:1860000000000000102")).data.map(item => item.id), ["1860000000000000103"]);
  assert.deepEqual((await search("#bakery -is:verified -is:nullcast -has:images")).data.length, 3);
  assert.deepEqual(await search("bakery (has:cashtags OR has:geo OR has:videos)"), { meta: { result_count: 0 } });
  const negated = await x("/2/tweets/search/recent?query=-bakery", {}, 400);
  assert.match(negated.errors[0].message, /non-negation term/);
  const day = 86_400_000;
  const [newest] = (await x("/2/tweets?ids=1860000000000000105&tweet.fields=created_at")).data;
  const since = time => "/2/tweets/search/recent?query=bakery&start_time=" + new Date(Date.parse(newest.created_at) + 4 * day / 24 - time).toISOString();
  assert.equal((await x(since(6 * day))).meta.result_count, 3);
  assert.match((await x(since(8 * day), {}, 400)).errors[0].message, /'start_time' must be on or after/);
  assert.equal((await x("/2/tweets/search/recent?query=bakery&since_id=1860000000000000101")).meta.result_count, 2);
  assert.match((await x("/2/tweets/search/recent?query=bakery&since_id=1", {}, 400)).errors[0].message, /'since_id' must be a tweet id/);
  assert.deepEqual((await x("/2/users/2001/tweets?max_results=5&exclude=replies")).data.map(item => item.id), ["1860000000000000101"]);
  const mentions = await x("/2/users/" + accountId + "/mentions?max_results=5");
  assert.deepEqual(mentions.data.map(item => item.id), ["1860000000000000105", "1860000000000000102"]);
  const paged = await x("/2/users/2002/tweets?max_results=5&since_id=1860000000000000102");
  assert.deepEqual(paged.data.map(item => item.id), ["1860000000000000106", "1860000000000000105"]);
  await x("/2/users/2002/tweets?pagination_token=bogus", {}, 400);
  assert.equal((await x("/2/users/2003/tweets")).errors[0].title, "Authorization Error");
}

async function xWrites(x, accountId) {
  const reply = await x("/2/tweets", send({ text: "Saturday at 10am in the studio.",
    reply: { in_reply_to_tweet_id: "1860000000000000105" }, reply_settings: "mentionedUsers" }), 201);
  assert.equal(reply.data.text, "Saturday at 10am in the studio.");
  const replied = await x("/2/tweets/" + reply.data.id + "?tweet.fields=in_reply_to_user_id,conversation_id,reply_settings,referenced_tweets");
  assert.equal(replied.data.in_reply_to_user_id, "2002");
  assert.equal(replied.data.reply_settings, "mentionedUsers");
  assert.deepEqual(replied.data.referenced_tweets, [{ type: "replied_to", id: "1860000000000000105" }]);
  const quote = await x("/2/tweets", send({ text: "Worth a visit.", quote_tweet_id: "1860000000000000101" }), 201);
  const duplicate = await x("/2/tweets", send({ text: "Worth a visit." }), 403);
  assert.equal(duplicate.detail, "You are not allowed to create a Tweet with duplicate content.");
  const quoted = await x("/2/tweets/1860000000000000101?tweet.fields=public_metrics");
  assert.equal(quoted.data.public_metrics.quote_count, 2);
  const unknown = await x("/2/tweets", send({ text: "Hello", reply: { in_reply_to_tweet_id: "1999999999999999999" } }), 403);
  assert.equal(unknown.detail, "You attempted to reply to a Tweet that is deleted or not visible to you.");
  const colour = await x("/2/tweets", send({ text: "Hello", colour: "blue" }), 400);
  assert.equal(colour.title, "Invalid Request");
  assert.equal(colour.errors[0].message, "$.colour: is not defined in the schema and the schema does not allow additional properties");
  assert.equal((await x("/2/tweets", send({ text: 7 }), 400)).errors[0].message, "$.text: integer found, string expected");
  await x("/2/tweets", send({}), 400);
  assert.equal((await x("/2/tweets", send({ text: "   " }), 400)).errors[0].message, "$.text: is missing but it is required");
  await x("/2/tweets", send({ text: "x".repeat(281) }), 403);
  await x("/2/tweets", send({ text: "\u65e5".repeat(141) }), 403);
  await x("/2/tweets", send({ text: "\u65e5".repeat(140) }), 201);
  await x("/2/tweets", send({ text: "\u{1f389}".repeat(141) }), 403);
  await x("/2/tweets", send({ text: "See https://example.com/" + "a".repeat(300) }), 201);
  const poll = await x("/2/tweets", send({ text: "Which day?", poll: { options: ["Friday", "Saturday"], duration_minutes: 60 } }), 201);
  const polled = await x("/2/tweets/" + poll.data.id + "?expansions=attachments.poll_ids&poll.fields=duration_minutes");
  assert.deepEqual(polled.includes.polls[0].options.map(option => option.label), ["Friday", "Saturday"]);
  await x("/2/tweets", send({ text: "Which day?", poll: { options: ["Only"], duration_minutes: 60 } }), 400);
  const both = await x("/2/tweets", send({ text: "Which one?", quote_tweet_id: "1860000000000000101",
    poll: { options: ["Friday", "Saturday"], duration_minutes: 60 } }), 400);
  assert.equal(both.errors[0].message, "$.quote_tweet_id: must not be present when $.poll is present");
  await xMedia(x);
  const users = "/2/users/" + accountId;
  assert.equal((await x(users + "/likes", send({ tweet_id: "1860000000000000101" }))).data.liked, true);
  assert.equal((await x("/2/tweets/1860000000000000101?tweet.fields=public_metrics")).data.public_metrics.like_count, 1);
  await x("/2/users/2001/likes", send({ tweet_id: "1860000000000000101" }), 403);
  assert.equal((await x(users + "/likes/1860000000000000101", { method: "DELETE" })).data.liked, false);
  const repost = await x(users + "/retweets", send({ tweet_id: "1860000000000000102" }));
  assert.equal(repost.data.retweeted, true);
  const reposts = await x("/2/tweets/search/recent?query=" + encodeURIComponent("retweets_of:riverside_books"));
  assert.deepEqual(reposts.data.map(item => item.id), [repost.data.id]);
  assert.equal((await x("/2/tweets/1860000000000000102?tweet.fields=public_metrics")).data.public_metrics.retweet_count, 1);
  await x(users + "/retweets", send({ tweet_id: "1860000000000000104" }), 403);
  assert.equal((await x(users + "/retweets/1860000000000000102", { method: "DELETE" })).data.retweeted, false);
  assert.deepEqual((await x(users + "/following", send({ target_user_id: "2001" }))).data, { following: true, pending_follow: false });
  assert.deepEqual((await x(users + "/following", send({ target_user_id: "2003" }))).data, { following: false, pending_follow: true });
  assert.deepEqual((await x("/2/users/2001?user.fields=connection_status")).data.connection_status, ["following"]);
  assert.equal((await x(users + "/following/2001", { method: "DELETE" })).data.following, false);
  assert.equal((await x("/2/tweets/" + quote.data.id, { method: "DELETE" })).data.deleted, true);
  assert.equal((await x("/2/tweets/" + quote.data.id)).errors[0].title, "Not Found Error");
  await x("/2/tweets", send({ text: "Worth a visit." }), 201);
  const dm = await x("/2/dm_conversations/with/2002/messages", send({ text: "Yes, three seats are open." }), 201);
  assert.equal(dm.data.dm_conversation_id, accountId + "-2002");
  const events = await x("/2/dm_events?dm_event.fields=sender_id,dm_conversation_id&expansions=sender_id");
  assert.deepEqual(events.data.map(event => event.text), ["Yes, three seats are open.", "Hi! Are there seats left for the Saturday workshop?"]);
  assert.equal(events.data[0].sender_id, accountId);
  assert.deepEqual(events.includes.users.map(user => user.id).sort(), [accountId, "2002"].sort());
  assert.equal((await x("/2/dm_conversations/with/2002/dm_events")).meta.result_count, 2);
  await x("/2/dm_conversations/with/2003/messages", send({ text: "Hello" }), 403);
  await x("/2/dm_conversations/with/2002/messages", send({}), 400);
  await x("/2/dm_events?event_types=Unknown", {}, 400);
}

async function xMedia(x) {
  const video = Buffer.from(xVideoExample.videoBase64, "base64");
  const upload = async () => {
    const { id } = (await x("/2/media/upload/initialize", send({ media_category: "tweet_video", media_type: "video/mp4", total_bytes: video.length }))).data;
    await x("/2/media/upload/" + id + "/append", send({ media: video.toString("base64"), segment_index: 0 }));
    await x("/2/media/upload/" + id + "/finalize", { method: "POST" });
    assert.equal((await x("/2/media/upload?command=STATUS&media_id=" + id)).data.processing_info.state, "succeeded");
    return id;
  };
  const media = await upload();
  const poll = { options: ["Friday", "Saturday"], duration_minutes: 60 };
  assert.equal((await x("/2/tweets", send({ media: { media_ids: [media] }, poll }), 400)).errors[0].message,
    "$.poll: must not be present when $.media is present");
  assert.equal((await x("/2/tweets", send({ media: { media_ids: [media, await upload()] } }), 400)).errors[0].message, "Your media IDs are invalid.");
  assert.equal((await x("/2/tweets", send({ media: { media_ids: ["1999999999999999999"] } }), 400)).errors[0].message, "Your media IDs are invalid.");
  const clip = await x("/2/tweets", send({ media: { media_ids: [media] } }), 201);
  const posted = await x("/2/tweets/" + clip.data.id + "?tweet.fields=attachments");
  assert.deepEqual(posted.data.attachments.media_keys, ["13_" + media]);
  const metrics = await x("/2/tweets/" + clip.data.id + "?tweet.fields=attachments,author_id,public_metrics");
  assert.deepEqual(metrics.data.attachments, posted.data.attachments);
  assert.equal(metrics.data.public_metrics.impression_count, 83);
  const spaced = await x("/2/tweets", send({ text: " Studio clip ", media: { media_ids: [await upload()] } }), 201);
  assert.equal(spaced.data.text, " Studio clip ");
  const videos = await x("/2/tweets/search/recent?query=" + encodeURIComponent("from:studio_rehearse has:videos"));
  assert.deepEqual(videos.data.map(item => item.id), [spaced.data.id, clip.data.id]);
}

function responseShape(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "[" + value.map(responseShape).join(",") + "]";
  if (typeof value !== "object") return typeof value;
  return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + responseShape(value[key])).join(",") + "}";
}

async function youtubeList(youtube, id) {
  const list = (query, expected) => youtube("/youtube/v3/videos?" + query, {}, expected);
  const full = (await list("id=" + id + "&part=snippet,status,statistics")).items[0];
  const rehearsalOf = item => Object.fromEntries(Object.entries(item).filter(([key]) => key.startsWith("rehearsal_")));
  const hashes = rehearsalOf(full);
  assert.deepEqual(hashes, rehearsalOf(await youtube("/_rehearsal/videos?id=" + id)));
  assert.notDeepEqual(hashes, {});
  const reordered = await list("part=status,snippet&id=" + id);
  assert.deepEqual(reordered.items, [{ kind: full.kind, etag: full.etag, id, ...hashes, snippet: full.snippet, status: full.status }]);
  assert.deepEqual((await list("part=id&id=" + id)).items, [{ kind: full.kind, etag: full.etag, id, ...hashes }]);
  assert.deepEqual((await list("part=statistics&id=missing0001," + id + "," + id)).items.map(item => item.id), [id]);
  const missing = await list("part=snippet&id=missing0001");
  assert.deepEqual([missing.kind, missing.items, missing.pageInfo], ["youtube#videoListResponse", [], { totalResults: 0, resultsPerPage: 0 }]);
  assert.deepEqual(await list("part=snippet&id=" + id + "&fields=items(id,snippet(title))"), { items: [{ id, snippet: { title: full.snippet.title } }] });
  assert.deepEqual(await list("part=snippet&id=" + id + "&fields=kind,items/snippet/channelId"),
    { kind: "youtube#videoListResponse", items: [{ snippet: { channelId: full.snippet.channelId } }] });
  const reason = async (query, code = 400) => (await list(query, code)).error.errors[0].reason;
  assert.equal(await reason("id=" + id), "required");
  assert.equal(await reason("part=snippet,bogus&id=" + id), "unknownPart");
  assert.equal(await reason("part=snippet"), "missingRequiredParameter");
  assert.equal(await reason("part=snippet&chart=trending"), "videoChartNotFound");
  assert.equal(await reason("part=snippet&id=" + Array(51).fill(id).join(",")), "badRequest");
  assert.deepEqual((await list("part=id&id=" + Array(50).fill(id).join(","))).items.map(item => item.id), [id]);
  assert.equal(await reason("part=snippet&id=" + id + "&fields=items("), "invalidParameter");
}

async function youtubeRecording(video) {
  const sample = socialExamples.youtube;
  const metadata = { snippet: { title: sample.title, description: sample.text }, status: { privacyStatus: sample.privacyStatus,
    selfDeclaredMadeForKids: sample.madeForKids, containsSyntheticMedia: sample.containsSyntheticMedia } };
  const { records } = JSON.parse(readFileSync(new URL("../emulators/gtm/fixtures/traffic.json", import.meta.url), "utf8"));
  const recorded = (scenario, method, path) => {
    const rows = records.filter(row => row.service === "social" && row.scenario === scenario && row.method === method && row.path === path);
    assert.equal(rows.length, 1, scenario + " " + method + " " + path);
    return rows[0];
  };
  const start = "/upload/youtube/v3/videos?notifySubscribers=false&part=snippet,status&uploadType=resumable";
  const read = "/youtube/v3/videos?id=<value>&part=snippet,status,statistics";
  assert.equal(recorded("youtube", "POST", start).request, responseShape(metadata));
  const session = async scenario => {
    const emulator = await startSocialEmulator(0, 100000, undefined, undefined, undefined, scenario);
    const { request, as } = client(emulator.origin);
    const auth = { authorization: token("youtube") };
    const started = await request(start, { method: "POST", body: JSON.stringify(metadata), headers: { ...auth,
      "content-type": "application/json; charset=UTF-8", "x-upload-content-type": "video/mp4", "x-upload-content-length": String(video.length) } });
    const stored = await request(started.headers.get("location"), { method: "PUT", body: video, headers: { ...auth, "content-type": "video/mp4" } }, 201);
    const resource = await stored.json();
    const youtube = as("youtube");
    const lookup = () => youtube(read.replace("<value>", resource.id));
    const publish = () => youtube("/_rehearsal/publish", send({ receipt: "upload:" + resource.id }));
    return { emulator, resource, youtube, lookup, publish };
  };
  const pending = await session("pending");
  try {
    assert.equal(responseShape(pending.resource), recorded("youtube", "PUT", "/upload/youtube/v3/videos?uploadType=resumable&upload_id=<value>").response);
    assert.equal(pending.resource.status.containsSyntheticMedia, sample.containsSyntheticMedia);
    assert.equal(pending.resource.status.selfDeclaredMadeForKids, sample.madeForKids);
    const first = await pending.lookup();
    assert.equal(first.items[0].snippet.publishedAt, undefined);
    assert.equal(Object.hasOwn(first.items[0].status, "containsSyntheticMedia"), false);
    assert.equal(responseShape(first), recorded("youtube", "GET", read).response);
    await pending.publish();
    const metrics = await pending.lookup();
    assert.ok(Number.isFinite(Date.parse(metrics.items[0].snippet.publishedAt)));
    assert.equal(responseShape(metrics), recorded("youtube/metrics", "GET", read).response);
  } finally { await pending.emulator.close(); }
  const wrong = await session("wrong-bytes");
  try {
    await wrong.publish();
    const wrongList = await wrong.lookup();
    assert.equal(responseShape(wrongList), recorded("youtube/wrong-bytes", "GET", read).response);
    assert.equal(wrongList.items[0].rehearsal_video_sha256, "0".repeat(64));
    assert.equal((await wrong.youtube("/_rehearsal/videos?id=" + wrong.resource.id)).rehearsal_video_sha256, "0".repeat(64));
  } finally { await wrong.emulator.close(); }
}

async function youtubeSynthetic(related) {
  const metadata = { snippet: { title: socialExamples.youtube.title }, status: { privacyStatus: "private", containsSyntheticMedia: true } };
  for (const [scenario, expected] of [["pending", true], ["wrong-synthetic", false], ["missing-synthetic", undefined]]) {
    const emulator = await startSocialEmulator(0, 100000, undefined, undefined, undefined, scenario);
    try {
      const youtube = client(emulator.origin).as("youtube");
      const inserted = await youtube("/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status", {
        method: "POST", body: related(metadata), headers: { "content-type": "multipart/related; boundary=part" },
      });
      assert.equal(inserted.status.containsSyntheticMedia, expected, scenario);
      assert.equal(Object.hasOwn(inserted.status, "containsSyntheticMedia"), expected !== undefined, scenario);
      const listed = await youtube("/youtube/v3/videos?part=status&id=" + inserted.id);
      assert.equal(Object.hasOwn(listed.items[0].status, "containsSyntheticMedia"), false, scenario);
    } finally { await emulator.close(); }
  }
}

async function youtubeUploads(as, origin, request) {
  const youtube = as("youtube");
  const video = Buffer.from(socialExamples.youtube.videoBase64, "base64");
  const { title } = socialExamples.youtube;
  const related = metadata => Buffer.concat([Buffer.from("--part\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" +
    JSON.stringify(metadata) + "\r\n--part\r\nContent-Type: video/mp4\r\n\r\n"), video, Buffer.from("\r\n--part--\r\n")]);
  const insert = (path, metadata, expected) => youtube(path, { method: "POST", body: related(metadata),
    headers: { "content-type": "multipart/related; boundary=part" } }, expected);
  const inserted = await insert("/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status",
    { snippet: { title }, status: { privacyStatus: "unlisted" } });
  assert.equal(inserted.kind, "youtube#video");
  assert.equal(inserted.snippet.title, title);
  assert.equal(inserted.status.privacyStatus, "unlisted");
  const listed = await youtube("/youtube/v3/videos?part=snippet,status,statistics&id=" + inserted.id);
  assert.equal(listed.kind, "youtube#videoListResponse");
  assert.deepEqual(listed.pageInfo, { totalResults: 1, resultsPerPage: 1 });
  assert.equal(listed.items[0].kind, "youtube#video");
  assert.equal(listed.items[0].etag, inserted.etag);
  assert.deepEqual(listed.items[0].snippet, inserted.snippet);
  assert.equal(listed.items[0].statistics.favoriteCount, "0");
  assert.equal(listed.items[0].rehearsal_video_sha256, createHash("sha256").update(video).digest("hex"));
  assert.equal((await youtube("/_rehearsal/videos?id=" + inserted.id)).rehearsal_video_sha256, createHash("sha256").update(video).digest("hex"));
  await youtube("/_rehearsal/videos?id=missing", {}, 404);
  await youtubeList(youtube, inserted.id);
  assert.equal(listed.items[0].snippet.title, title);
  assert.equal(listed.items[0].snippet.description, "");
  assert.equal(Object.hasOwn(listed.items[0].status, "selfDeclaredMadeForKids"), false);
  assert.equal(Object.hasOwn(listed.items[0].status, "containsSyntheticMedia"), false);
  const description = "A private rehearsal caption";
  const metadata = { snippet: { title, description },
    status: { privacyStatus: "unlisted", selfDeclaredMadeForKids: false, containsSyntheticMedia: true } };
  const rehearsal = await startSocialEmulator(0, 100000, undefined, undefined, undefined, "processed-published");
  try {
    const owner = client(rehearsal.origin).as("youtube");
    const posted = await owner("/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status", {
      method: "POST", body: related(metadata), headers: { "content-type": "multipart/related; boundary=part" },
    });
    assert.deepEqual(posted.status, { ...metadata.status, madeForKids: false, uploadStatus: "processed",
      license: "youtube", embeddable: true, publicStatsViewable: true });
    const path = "/youtube/v3/videos?part=snippet,status,statistics&id=" + posted.id;
    const proof = "/_rehearsal/videos?id=" + posted.id;
    const current = (await owner(path)).items[0];
    assert.equal(current.snippet.title, title);
    assert.equal(current.snippet.description, description);
    const { containsSyntheticMedia, ...listedStatus } = posted.status;
    assert.equal(containsSyntheticMedia, true);
    assert.deepEqual(current.status, listedStatus);
    const hashes = await owner(proof);
    assert.equal(Object.hasOwn(hashes, "rehearsal_redacted_snippet_sha256"), false);
    const checkpoint = rehearsal.snapshot();
    assert.equal(JSON.stringify(checkpoint).includes(title), false);
    assert.equal(JSON.stringify(checkpoint).includes(description), false);
    const restored = await startSocialEmulator(0, 100000, checkpoint);
    try {
      const reader = client(restored.origin).as("youtube");
      const after = (await reader(path)).items[0];
      const kept = await reader(proof);
      assert.equal(kept.rehearsal_request_sha256, hashes.rehearsal_request_sha256);
      assert.equal(kept.rehearsal_video_sha256, hashes.rehearsal_video_sha256);
      assert.equal(kept.rehearsal_redacted_snippet_sha256, createHash("sha256").update(JSON.stringify({ description, title })).digest("hex"));
      assert.deepEqual(after.status, current.status);
      assert.equal(Object.hasOwn(after.snippet, "title"), false);
      assert.equal(Object.hasOwn(after.snippet, "description"), false);
      assert.equal(after.snippet.publishedAt, current.snippet.publishedAt);
    } finally { await restored.close(); }
  } finally { await rehearsal.close(); }
  const pending = await startSocialEmulator();
  try {
    const review = client(pending.origin).as("youtube");
    const asset = await review("/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status", {
      method: "POST", body: related({ snippet: { title }, status: { privacyStatus: "private" } }),
      headers: { "content-type": "multipart/related; boundary=part" },
    });
    const lookup = async () => (await review("/youtube/v3/videos?part=snippet,status,statistics&id=" + asset.id)).items[0];
    const plain = { license: "youtube", embeddable: true, publicStatsViewable: true };
    assert.deepEqual((await lookup()).status, { privacyStatus: "private", uploadStatus: "uploaded", ...plain });
    const path = "/_rehearsal/publish";
    const body = send({ receipt: "upload:" + asset.id });
    await review(path, send({ receipt: "upload:unknown" }), 400);
    assert.equal((await lookup()).snippet.publishedAt, undefined);
    assert.deepEqual(await review(path, body), { id: asset.id });
    const verified = await lookup();
    assert.deepEqual(verified.status, { privacyStatus: "public", uploadStatus: "processed", ...plain });
    assert.ok(Number.isFinite(Date.parse(verified.snippet.publishedAt)));
    await review(path, body, 400);
    assert.deepEqual(await lookup(), verified);
  } finally { await pending.close(); }
  await youtubeRecording(video);
  await youtubeSynthetic(related);
  const invalid = await insert("/upload/youtube/v3/videos?uploadType=multipart&part=snippet", { snippet: { title: "<b>Tour</b>" } }, 400);
  assert.equal(invalid.error.errors[0].reason, "invalidTitle");
  const part = await insert("/upload/youtube/v3/videos?uploadType=multipart&part=snippet,fileDetails", { snippet: { title } }, 400);
  assert.equal(part.error.errors[0].reason, "unexpectedPart");
  const auth = { authorization: token("youtube") };
  const started = await request("/upload/youtube/v3/videos?uploadType=resumable&part=snippet",
    { method: "POST", headers: { ...auth, ...json }, body: JSON.stringify({ snippet: { title: "Studio tour" } }) });
  const location = started.headers.get("location");
  assert.ok(location.startsWith(origin + "/upload/youtube/v3/videos?uploadType=resumable&upload_id="));
  const put = (body, range) => fetch(location, { method: "PUT", body, redirect: "manual",
    headers: { ...auth, "content-type": "video/mp4", "content-range": range } });
  const half = 12;
  const partial = await put(video.subarray(0, half), "bytes 0-" + (half - 1) + "/*");
  assert.equal(partial.status, 308);
  assert.equal(partial.headers.get("range"), "bytes=0-" + (half - 1));
  assert.equal((await put(video.subarray(half), "bytes 0-" + (video.length - half - 1) + "/" + video.length)).status, 400);
  const done = await put(video.subarray(half), "bytes " + half + "-" + (video.length - 1) + "/" + video.length);
  assert.equal(done.status, 201);
  const resource = await done.json();
  assert.equal(resource.snippet.title, "Studio tour");
  assert.equal(resource.status.privacyStatus, "public");
  const finished = await put(Buffer.alloc(0), "bytes */" + video.length);
  assert.equal(finished.status, 200);
  assert.deepEqual(await finished.json(), resource);
  assert.equal(resource.snippet.publishedAt, undefined);
  const release = () => youtube("/_rehearsal/publish", { method: "POST", headers: json, body: JSON.stringify({ receipt: "upload:" + resource.id }) });
  assert.deepEqual(await release(), { id: resource.id });
  const released = await youtube("/youtube/v3/videos?part=snippet,status,statistics&id=" + resource.id);
  assert.ok(released.items[0].snippet.publishedAt);
  await assert.rejects(release());
  const lost = await fetch(location.replace(/upload_id=\w+/, "upload_id=missing"), { method: "PUT", headers: { ...auth, "content-range": "bytes */" + video.length } });
  assert.equal(lost.status, 404);
}

async function tiktokPosts(tiktok, request) {
  const status = (publish_id, expected) => tiktok("/v2/post/publish/status/fetch/", send({ publish_id }), expected);
  const creator = await tiktok("/v2/post/publish/creator_info/query/", { method: "POST" });
  assert.ok(creator.data.privacy_level_options.includes("SELF_ONLY"));
  const chunk = 5 * 1024 * 1024;
  const video = Buffer.alloc(2 * chunk + 3, 7);
  const source = { source: "FILE_UPLOAD", video_size: video.length, chunk_size: chunk, total_chunk_count: 2 };
  const direct = await tiktok("/v2/post/publish/video/init/", send({ post_info: { title: "Studio tour #workshop", privacy_level: "SELF_ONLY" }, source_info: source }));
  const { publish_id, upload_url } = direct.data;
  assert.match(publish_id, /^v_pub_file~v2\.\d+$/);
  assert.equal((await status(publish_id)).data.status, "PROCESSING_UPLOAD");
  const put = (from, to, expected) => request(upload_url, { method: "PUT", body: video.subarray(from, to + 1),
    headers: { "content-type": "video/mp4", "content-range": "bytes " + from + "-" + to + "/" + video.length } }, expected);
  await put(chunk, video.length - 1, 416);
  const first = await put(0, chunk - 1, 206);
  assert.equal(first.headers.get("content-range"), "bytes 0-" + (chunk - 1) + "/" + video.length);
  assert.equal((await status(publish_id)).data.uploaded_bytes, chunk);
  await put(chunk, video.length - 1, 201);
  const complete = await status(publish_id);
  assert.equal(complete.data.status, "PUBLISH_COMPLETE");
  assert.deepEqual(complete.data.publicaly_available_post_id, []);
  const small = video.subarray(0, 1024);
  const single = { source: "FILE_UPLOAD", video_size: small.length, chunk_size: small.length, total_chunk_count: 1 };
  const open = await tiktok("/v2/post/publish/video/init/", send({ post_info: { privacy_level: "PUBLIC_TO_EVERYONE" }, source_info: single }));
  await request(open.data.upload_url, { method: "PUT", body: small, headers: { "content-type": "video/mp4", "content-range": "bytes 0-1023/1024" } }, 201);
  assert.equal((await status(open.data.publish_id)).data.publicaly_available_post_id.length, 1);
  const refusal = async (path, body, code, expected) =>
    assert.equal((await tiktok(path, send(body), expected)).error.code, code);
  await refusal("/v2/post/publish/video/init/", { post_info: { privacy_level: "FOLLOWER_OF_CREATOR" }, source_info: source },
    "privacy_level_option_mismatch", 403);
  await refusal("/v2/post/publish/video/init/", { post_info: { privacy_level: "SELF_ONLY" },
    source_info: { ...source, total_chunk_count: 3 } }, "invalid_param", 400);
  const pull = { source: "PULL_FROM_URL", video_url: reelExample.videoUrl };
  const pulled = await tiktok("/v2/post/publish/video/init/", send({ post_info: { privacy_level: "PUBLIC_TO_EVERYONE" }, source_info: pull }));
  assert.match(pulled.data.publish_id, /^v_pub_url~v2\.\d+$/);
  assert.equal(pulled.data.upload_url, undefined);
  assert.deepEqual((await status(pulled.data.publish_id)).data, { publish_id: pulled.data.publish_id, status: "PROCESSING_DOWNLOAD",
    publicaly_available_post_id: [], downloaded_bytes: 0 });
  const live = await status(pulled.data.publish_id);
  assert.equal(live.data.status, "PUBLISH_COMPLETE");
  assert.equal(live.data.publicaly_available_post_id.length, 1);
  await refusal("/v2/post/publish/video/init/", { post_info: { privacy_level: "SELF_ONLY" },
    source_info: { source: "PULL_FROM_URL", video_url: "http://127.0.0.1/video.mp4" } }, "url_ownership_unverified", 403);
  const inbox = await tiktok("/v2/post/publish/inbox/video/init/", send({ source_info: pull }));
  assert.equal((await status(inbox.data.publish_id)).data.status, "PROCESSING_DOWNLOAD");
  assert.equal((await status(inbox.data.publish_id)).data.status, "SEND_TO_USER_INBOX");
  assert.equal((await status("v_pub_file~v2.1", 400)).error.code, "invalid_publish_id");
}

async function threads({ as }) {
  const client = as("threads");
  const { accountId, text } = threadsExample;
  const path = "/v1.0/" + accountId + "/threads";
  const container = await client(path, form({ media_type: "TEXT", text }));
  const status = async () => (await client("/v1.0/" + container.id + "?fields=id,status")).status;
  assert.equal(await status(), "FINISHED");
  const post = await client(path + "_publish", form({ creation_id: container.id }));
  assert.equal(await status(), "PUBLISHED");
  const view = await client("/v1.0/" + post.id + "?fields=id,owner,text,media_type,timestamp");
  assert.equal(view.text, text);
  assert.equal(view.owner.id, accountId);
}

function references() {
  const digest = text => createHash("sha256").update(text).digest("hex");
  const notice = "This form sends an email to the sample team.";
  const shell = (heading, dialog) => `<!doctype html><html lang="en"><head><title>${heading}</title></head><body><header>
    <button class="menu" aria-expanded="false" aria-controls="navigation" type="submit" form="lab-sections" name="view" value="menu" data-qa-nav="">Menu</button>
    <nav id="navigation" aria-label="Main"><a href="/sample-launch/reference?view=security" data-qa-nav="">Security</a></nav></header>
    <main><h1>${heading}</h1><p class="destination">Email <a href="/sample-launch/reference?view=inquiry" data-qa-nav="">us</a></p></main>
    <dialog aria-labelledby="${dialog}-title" id="${dialog}"><h2 id="${dialog}-title">${heading}</h2><p>${notice}</p></dialog></body></html>`;
  const page = (key, heading, dialog) => {
    const html = shell(heading, dialog);
    return { key, scene: key, title: heading, heading, html, hash: digest(html), tags: { main: 1, dialog: 1 } };
  };
  const capture = {
    date: "2026-01-01", inputs: { "/": digest("sample") },
    products: { "sample-launch": {
      source: "Fictional launch page", label: "Local prerender", style: "body{margin:0}", views: 2, url: "http://127.0.0.1/",
      input: "/", pages: [page("home", "Launch", "contact"), page("security", "Security", "data")],
      overlays: { menu: { page: "home", open: "navigation" }, inquiry: { page: "home", open: "contact" }, data: { page: "security", open: "data" } },
      inquiry: "enterprise", notice,
    } },
  };
  const { referencePage, sourceDetails } = referenceCapture(capture, new URL("./reference-scenes/", import.meta.url));
  assert.equal(sourceDetails("missing"), undefined);
  assert.throws(() => referencePage("missing", new URLSearchParams()), /Unknown reference/u);
  const { pages, hash } = sourceDetails("sample-launch");
  assert.equal(hash, capture.inputs["/"]);
  assert.deepEqual(pages.map(row => row.view), ["home", "security"]);
  for (const { view, sha256 } of pages) {
    const html = referencePage("sample-launch", new URLSearchParams({ view }));
    assert.ok(html.includes('data-reference="' + sha256 + '"'));
    assert.doesNotMatch(html, /<script\b|This form sends an email/iu);
  }
  const inquiry = referencePage("sample-launch", new URLSearchParams({ view: "inquiry" }));
  assert.match(inquiry, /href="\/sample-launch\/compose\/enterprise"/u);
  assert.match(inquiry, /No email will be sent/u);
  const binding = escapeHtml('spec/index.md, "Story: Participate on a site"');
  assert.ok(inquiry.includes('data-story="' + binding + '" data-quint="participate"'));
  assert.match(inquiry, /id="contact" open>/u);
  assert.match(inquiry, /<main inert/u);
  const menu = referencePage("sample-launch", new URLSearchParams({ view: "menu" }));
  assert.match(menu, /<nav class="open" id="navigation"/u);
  assert.match(menu, /aria-expanded="true"/u);
  assert.match(referencePage("sample-launch", new URLSearchParams({ view: "data" })), /id="data" open>/u);
  assert.throws(() => referencePage("sample-launch", new URLSearchParams({ view: "home", extra: "1" })), /one reference view/u);
}

function labPages() {
  for (const name of Object.keys(labIconPaths)) assert.equal(labIcon(name), sharedIcon(name), "lab icon " + name + " matches the shared set");
  const tokens = css => new Map([...css.matchAll(/(--[\w-]+):([^;}]+)/g)].map(([, name, value]) => [name, value.trim()]));
  const literal = value => { while (/^var\(--[\w-]+,.*\)$/.test(value)) value = value.replace(/^var\(--[\w-]+,(.*)\)$/, "$1"); return value; };
  const shared = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  assert.deepEqual(new Map([...tokens(labStyles.slice(0, labStyles.indexOf("}")))].map(([name, value]) => [name, literal(value)])),
    tokens(shared.slice(shared.indexOf(":root"), shared.indexOf("}", shared.indexOf(":root")))), "lab tokens match the shared set");
  const sites = channelSites();
  const pages = createLabPages({
    documentPage: (title, content) => content, actions: channelActions, charged: entry => entry.packet.amountCents ?? 0,
    paid: () => false, billing: () => true, outcome: () => "", pinAlt: "Pin",
  });
  const packet = { id: "first", productId: "demo", accountId: "operator", channel: "email", kind: "message", target: "maya@example.test", subject: "Workshop", body: "Saturday at 10." };
  const entry = { packet, result: { state: "confirmed", text: "Accepted", receipt: "sim-1", reply: "STOP", metrics: { impressions: 12500, clicks: 1, spentCents: 1650 } }, refunded: false };
  const email = sites.get("email");
  const linkedin = sites.get("linkedin");
  const x = sites.get("x");
  assert.match(pages.composePage(x, "post", ""), /The workshop starts at 10 on Saturday\./u);
  assert.match(pages.composePage(x, "clip", ""), /Watch the preview of Saturday’s workshop\./u);
  const rendered = [
    ...["out", "challenge", "consent"].map(phase => pages.accessPage(email, phase, phase === "challenge")),
    pages.workspacePage(email, [entry], pages.feedPage(email, workspaceExamples(email), [entry], "", false)),
    pages.composePage(email, "message", "maya@example.test"), pages.reviewPage(email, { ...packet, amountCents: 300 }),
    pages.resultPage(email, entry, [entry]), pages.inboxPage(email, [entry], true),
    conversationPage(linkedin, "web/linkedin/feed", new URLSearchParams(), workspaceExamples(linkedin), [], false),
  ];
  for (const html of rendered) {
    for (const [control, label, title] of html.matchAll(/<(?:a|button)[^>]*class="icon-btn"[^>]*?aria-label="([^"]*)" title="([^"]*)"[^>]*>/g)) {
      assert.equal(label, title, "tooltip equals the accessible name");
      assert.match(control, /data-story="spec\/index\.md, &quot;Story: [^"]+" data-quint="\w+"/);
    }
    assert.equal(html.match(/class="icon-btn"/g)?.length ?? 0, [...html.matchAll(/class="icon-btn"[^>]*aria-label=/g)].length, "every icon-only control has a name");
    assert.doesNotMatch(html, /class="pill (?:ok|warn|bad)"|No money moves|history retained|No password needed|Measures<\/h3>|Start again/);
    for (const svg of html.match(/<svg\b[^>]*>/g) ?? []) assert.match(svg, /class="icon"[^>]*aria-hidden="true"/);
  }
  const workspace = rendered[3];
  for (const name of ["Home", "Inbox", "Activity", "Billing", "Sign out"]) assert.match(workspace, new RegExp(`aria-label="${name}" title="${name}"`));
  assert.match(workspace, /<button type="submit" class="icon-btn" aria-label="Sign out" title="Sign out" data-story="[^"]+" data-quint="signOut">/);
  assert.match(workspace, /<span class="stat" title="Recorded attempts">.*1 attempt<\/span>/);
  assert.match(workspace, /title="Net test spend">.*\$0\.00 net spend<\/output>/);
  assert.match(workspace, /<aside class="brief"><h2>.*Brief<\/h2>\s*<p class="row">/);
  const briefed = channelSites(new Map([["email", { title: "Reach editors", deliverables: ["stage-evidence"], metrics: ["replyRate"],
    descriptions: { replyRate: "Replies divided by messages sent" } }]])).get("email");
  const assigned = pages.workspacePage(briefed, [], "");
  assert.match(assigned, /<h2>.*Brief<\/h2><p>Reach editors<\/p>/);
  assert.match(assigned, /<ul><li>Stage evidence<\/li><\/ul><ul class="metrics" aria-label="Measures"><li title="Replies divided by messages sent">.*Reply rate<\/li>/);
  const asset = { hash: "a".repeat(64), type: "image/jpeg", bytes: 1234, name: "pin.jpg", poster: "" };
  const pin = pages.composePage(sites.get("pinterest"), "post", "", asset);
  assert.match(pin, /<h2>.*New post<\/h2>/);
  assert.match(pin, /<span>1\.2 KB<\/span><code title="SHA-256 a{64}">a{12}<\/code>/);
  assert.match(pin, /title="Board">.*Board 501 · Field Notes<\/p>/);
  assert.match(rendered[4], /<h2>.*New message<\/h2>/);
  assert.match(rendered[5], /<h2>.*Review message<\/h2>/);
  assert.match(rendered[6], /<h2>.*Message<\/h2>/);
  for (const html of [rendered[4], rendered[5], rendered[6]]) assert.doesNotMatch(html, /<h2>.*Send message<\/h2>/);
  assert.match(rendered[1], /role="alert">.*Access denied or expired<\/p>/);
  assert.match(rendered[1], /Deny<\/button><\/form><form [^>]+><button type="submit" data-story="[^"]+Enter a simulation[^"]+" data-quint="verify">/);
  assert.match(rendered[0], /data-quint="signIn">.*Use fixture account<\/button>/);
  assert.match(rendered[0], /<a class="pill" href="\/" data-story="spec\/index\.md, &quot;Story: Find and select&quot;" data-quint="search">.*All sites<\/a>/);
  for (const pending of rendered.slice(1, 3)) assert.doesNotMatch(pending, /All sites/);
  assert.match(rendered[5], /action="\/email\/cancel">.*data-quint="search">.*action="\/email\/commit">.*data-quint="checkout">/s);
  assert.match(rendered[5], /class="stat warn" title="Test balance">.*\$3\.00/);
  assert.match(rendered[6], /class="state confirmed"><span class="glyph" role="img" aria-label="Confirmed" title="Confirmed"><svg [^>]+><path [^>]+\/><\/svg><\/span>Accepted<\/p>/);
  assert.match(rendered[6], /<dl class="metric" data-metrics="\{&quot;impressions&quot;:12500,&quot;clicks&quot;:1,&quot;spentCents&quot;:1650\}"><div><dt>Impressions<\/dt><dd>12,500<\/dd><\/div><div><dt>Clicks<\/dt><dd>1<\/dd><\/div><div><dt>Spent<\/dt><dd>\$16\.50<\/dd>/);
  assert.match(rendered[7], /class="stat bad">.*Replies closed/);
}

async function clientHelpers() {
  assert.deepEqual(markers.filter(marker => marker.service === "apollo").map(marker => marker.values), [[apolloApiKey]]);
  const query = searchQuery(apolloFilters({ person_titles: ["Founder", "Owner"], q_keywords: "bakery", page: 2, per_page: 10 }));
  assert.equal(query.toString(), "person_titles%5B%5D=Founder&person_titles%5B%5D=Owner&q_keywords=bakery&page=2&per_page=10");
  const feed = decodeFeed({ jobs: [{ id: 7, title: "Baker", absolute_url: "https://jobs.example/7" }] });
  assert.equal(feed._tag, "Some");
  assert.equal(decodeFeed({ jobs: "none" })._tag, "None");
  for (const [example, channel] of [[xVideoExample, "x"], [reelExample, "instagram"]]) {
    assert.equal(example.channel, channel);
    assert.equal(example.accountId, socialExamples[channel].accountId);
  }
  const digest = createHash("sha256").update(Buffer.from(xVideoExample.videoBase64, "base64")).digest("hex");
  assert.equal(xVideoExample.assetHash, digest);
  assert.equal(reelExample.videoUrl, "https://media.example.com/" + digest + ".mp4");
  const mail = await startMailEmulator();
  try { assert.equal(emulatorConnection(mail), undefined); } finally { await mail.close(); }
  const apolloProbe = await startApolloProbe();
  try {
    const res = await fetch(apolloProbe.origin + "/api/v1/mixed_people/api_search", {
      method: "POST", headers: { "x-api-key": apolloApiKey, "content-type": "application/json" }, body: "{}",
    });
    assert.equal(res.status, 200);
    assert.equal(apolloProbe.attempts, 1);
  } finally { await apolloProbe.close(); }
  for (const channel of ["bluesky", "mastodon"]) {
    const sample = readSocialReceipt(channel);
    await assert.rejects(startSocialReplay(channel, { ...sample, endpoint: "https://example.invalid" }));
    const { service, identity, status, accepts, rejects } = await startSocialReplay(channel);
    try {
      assert.equal(accepts.exactMetrics[0], "exact");
      const headers = { authorization: "Bearer rehearsal-" + channel };
      for (const path of [identity, status]) {
        const response = await fetch(service.origin + path, { headers });
        assert.equal(response.status, 200);
        const data = await response.json();
        if (path === status) assert.deepEqual(data, sample.projection);
      }
      assert.deepEqual(service.routes, [identity, status]);
      service.select(rejects.rejectedOtherOwner);
      const other = await fetch(service.origin + status, { headers });
      assert.equal(other.status, 200);
      assert.notDeepEqual(await other.json(), sample.projection);
    } finally { await service.close(); }
  }
}

// spec/index.md, "Story: Enter a simulation"
async function consumerSuite() {
  const kit = JSON.parse(readFileSync(new URL("./gtm-kit.json", import.meta.url), "utf8"));
  assert.deepEqual(Object.keys(kit.services).sort(), [...gtmServiceNames].sort());
  const alone = ["blooio", "google", "google-dns", "mail-server", "microsoft-graph"];
  const paths = Object.fromEntries(gtmServiceNames.map(name => [({ pinterest: "pins" }[name] ?? name).replaceAll("-", "_"), gtmHealthPath(name)]));
  const suite = await startGtmSuite();
  const trace = createTrafficRecorder({ exporting: true });
  try {
    assert.equal(new Set(Object.values(suite.endpoints)).size, gtmServiceNames.length - alone.length);
    assert.deepEqual([...Object.keys(suite.endpoints), ...alone.map(name => name.replaceAll("-", "_"))].sort(), Object.keys(paths).sort());
    for (const [name, origin] of Object.entries(suite.endpoints)) assert.equal((await fetch(origin + paths[name])).status, 200, name);
    const boards = await trace.observe("boards", () => startGtmService("boards"));
    await trace.refused(boards, "ashby/missing", "/posting-api/job-board/unknown", 404);
    assert.equal(trace.examples[0].source, "probe");
    assert.equal(trace.records[0].status, 404);
    const social = await trace.observe("social", () => startGtmService("social"));
    await social.run("x/identity", async ({ origin }) => {
      const response = await fetch(origin + "/2/users/me", { headers: { authorization: "Bearer rehearsal-x" } });
      assert.equal(response.status, 200);
      await response.json();
    });
    assert.equal(trace.records[1].auth, true);
    assert.doesNotMatch(JSON.stringify(trace.examples), /rehearsal-x|127\.0\.0\.1:/);
    await assert.rejects(trace.observe("external", async () => ({ origin: "https://example.invalid", close: async () => {} })));
  } finally {
    await Promise.all([trace.close(), suite.close()]);
  }
  await assert.rejects(fetch(suite.endpoints.mail + "/health"));
  await suite.close();
}

function deliveryNotices() {
  const site = channelSites().get("email");
  const target = "missing@studio.example";
  const packet = { id: "bounced", productId: "demo", accountId: "operator", channel: "email", kind: "send", target,
    subject: "Workshop", body: "Would you like a local preview?", scenario: "bounce" };
  const entries = [{ packet, result: { state: "confirmed", text: "Sent", reply: "Delivery failed." }, refunded: false }];
  const inbox = mailFolder(site, "inbox", entries);
  assert.match(inbox, /<span email="mailer-daemon@googlemail\.com">Mail Delivery Subsystem<\/span>/u);
  assert.match(inbox, /Delivery Status Notification \(Failure\)/u);
  assert.match(inbox, /wasn&#39;t delivered to missing@studio\.example/u);
  assert.match(inbox, /data-bounce-to="missing@studio\.example"/u);
  const sent = mailFolder(site, "sent", entries);
  assert.match(sent, /<span email="studio@field-notes\.example">Studio<\/span>/u);
  assert.doesNotMatch(sent, /mailer-daemon/u);
  assert.doesNotMatch(mailFolder(site, "inbox", [{ ...entries[0], packet: { ...packet, scenario: "positive" } }]), /mailer-daemon/u);
}

async function instantly({ as }) {
  const get = as("instantly");
  const query = "/api/v2/emails?mode=emode_all&email_type=received&latest_of_thread=false&eaccount=studio%40field-notes.example&limit=1";
  const first = await get(query);
  assert.equal(first.items[0].id, first.next_starting_after);
  const next = await get(query + "&starting_after=" + first.next_starting_after);
  assert.equal(next.next_starting_after, undefined);
  assert.match(next.items[0].body.text, /unsubscribe/);
  await get(query + "&limit=100", {}, 400);
}

async function engagement({ api }) {
  const headers = { authorization: "Bearer engagement-fixture", ...json };
  const key = "a".repeat(64);
  const item = { key, channel: "x", kind: "follow", product: "studio", account: "desk", profile: "@studio", target: "@host" };
  const action = { ...send(item), headers };
  const receipt = await api("/interactions", action, 201);
  await api("/interactions", action, 409);
  assert.deepEqual(await api("/interactions/" + key, { headers }), { ...receipt, interaction: item });
}

async function outreach({ api }) {
  const calendar = "/luma/calendar/get-items?calendar_api_id=";
  assert.equal((await api(calendar + "cal-nyc")).entries[0].api_id, "evt-nyc-1");
  await api(calendar + "cal-limited", {}, 429);
  assert.ok((await api("/remotive/api/remote-jobs")).jobs.length);
}

const contract = probe => ({ request }) => probe(async (path, { headers, body, method, status, format } = {}) => {
  const encoded = body && !(body instanceof URLSearchParams);
  const response = await request(path, { method: method ?? (body ? "POST" : "GET"), headers: { ...headers, ...(encoded && json) },
    body: encoded ? JSON.stringify(body) : body }, status);
  return format === "html" ? response.text() : response.json();
});
const scenarios = { ...Object.fromEntries(Object.entries(marketProbes).map(([name, probe]) => [name, contract(probe)])), apollo, boards, community, engagement, instantly, outreach, mail, marketing, "page-reels": pageReels, pinterest, professional, social, threads };

export async function runGtmSmoke() {
  await checkFixtureListener()
  await providerLookups();
  await providerResponses();
  assert.deepEqual(Object.keys(scenarios).sort(), [...gtmServiceNames].sort());
  await assert.rejects(startGtmService("constructor"), /Choose a GTM service/);
  await assert.rejects(startGtmService("boards", 443), /port/);
  references();
  labPages();
  deliveryNotices();
  await clientHelpers();
  await consumerSuite();
  const passed = [];
  for (const name of gtmServiceNames) {
    const service = await startGtmService(name);
    try {
      const local = client(service.origin);
      const route = gtmHealthPath(name);
      const health = await local.api(route);
      const identities = { marketing: "gtm-rehearsal", pinterest: "pins" };
      if (route === "/health") assert.equal(health.service, identities[name] ?? name);
      await scenarios[name](local, service);
      if (["apollo","boards","marketing"].includes(name)) await verifyRequestLog(service.origin);
      passed.push(name);
    } catch (cause) {
      throw new Error("GTM service smoke failed for " + name, { cause });
    } finally {
      await service.close();
    }
  }
  return passed;
}

if (import.meta.main) {
  const passed = await runGtmSmoke();
  process.stdout.write("Verified " + passed.length + " local GTM services · " + passed.join(", ") + "\n");
}
