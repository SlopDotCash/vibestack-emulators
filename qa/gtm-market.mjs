// spec/index.md, "Story: Enter a simulation"
import assert from "node:assert/strict";
import { clayTablePath, clayWebhookToken, peopleDataLabsKey } from "../emulators/gtm/api/enrichment-emulator.vibe";
import { hunterKey, zeroBounceKey } from "../emulators/gtm/api/verifier-emulator.vibe";

const buyer = "avery@orbit.example";
const hour = 3600000;

// spec/index.md, "Story: Rehearse a market"
async function smartlead(call) {
  const key = "?api_key=rehearsal-smartlead";
  const api = (path, options) => call("/api/v1" + path + key, options);
  await call("/api/v1/campaigns", { status: 401 });
  assert.deepEqual(await api("/campaigns"), []);
  const { id } = await api("/campaigns/create", { body: { name: "Contract workshop" } });
  const path = "/campaigns/" + id;
  await api(path + "/status", { body: { status: "START" }, status: 400 });
  await api(path + "/sequences", { body: { sequences: [{ seq_number: 1, seq_delay_details: { delay_in_days: 1 },
    subject: "Open workshop", email_body: "Hello {{first_name}}. Reply STOP to opt out." }] } });
  await api(path + "/schedule", { body: { timezone: "America/New_York", days_of_the_week: [0, 1, 2, 3, 4, 5, 6], start_hour: "00:00",
    end_hour: "23:59", min_time_btw_emails: 10, max_new_leads_per_day: 5 } });
  const [account] = await api("/email-accounts");
  await api(path + "/email-accounts", { body: { email_account_ids: [account.id] } });
  const added = await api(path + "/leads", { body: { lead_list: [{ email: "sam@orbit.example", first_name: "Sam", company_name: "Orbit Tools" }] } });
  assert.equal(added.upload_count, 1);
  await api(path + "/status", { body: { status: "START" } });
  const history = async () => {
    const { data: [{ lead }] } = await api(path + "/leads");
    return (await api(path + "/leads/" + lead.id + "/message-history")).history;
  };
  assert.deepEqual(await history(), []);
  await call("/__control/clock", { body: { advance_ms: hour } });
  assert.deepEqual((await history()).map(row => row.type), ["SENT"]);
  await api(path + "/webhooks", { body: { name: "Away", webhook_url: "https://studio.example/hook", event_types: ["EMAIL_SENT"] }, status: 400 });
}

async function verifier(call) {
  const zero = "/v2/validate?ip_address=&email=" + encodeURIComponent(buyer) + "&api_key=";
  await call(zero + "wrong", { status: 400 });
  const row = await call(zero + zeroBounceKey);
  assert.deepEqual([row.address, row.status, row.mx_record], [buyer, "valid", "mx.orbit.example"]);
  await call("/v2/account", { status: 401 });
  const hunter = path => call(path, { headers: { "x-api-key": hunterKey } });
  const { data } = await hunter("/v2/domain-search?domain=orbit.example");
  assert.equal(data.organization, "Orbit Tools");
  assert.ok(data.emails.some(email => email.value === buyer));
  await call("/__control/quota", { body: { provider: "hunter", credits: 0 } });
  await call("/v2/email-verifier?email=" + buyer, { headers: { "x-api-key": hunterKey }, status: 429 });
}

async function enrichment(call) {
  const headers = { "x-api-key": peopleDataLabsKey };
  const company = "/v5/company/enrich?website=";
  await call(company + "orbit.example", { status: 401 });
  assert.equal((await call(company + "orbit.example", { headers })).display_name, "Orbit Tools");
  await call(company + "nobody.example", { headers, status: 404 });
  const body = { company: "Orbit Tools" };
  await call(clayTablePath, { body, status: 401 });
  const clay = { "x-clay-webhook-auth": clayWebhookToken };
  assert.deepEqual(await call(clayTablePath, { body, headers: clay }), { success: true });
  await call(clayTablePath, { body: { ...body, callback_url: "https://studio.example/hook" }, headers: clay, status: 400 });
}

async function booking(call) {
  const headers = { authorization: "Bearer rehearsal-calendly" };
  await call("/users/me", { status: 401 });
  const { resource: user } = await call("/users/me", { headers });
  const { collection: [type] } = await call("/event_types?user=" + encodeURIComponent(user.uri), { headers });
  const { now_ms: now } = await call("/__control/clock");
  const at = days => new Date(now + days * 24 * hour).toISOString();
  const { collection: [slot] } = await call("/event_type_available_times?event_type=" + encodeURIComponent(type.uri) +
    "&start_time=" + at(1) + "&end_time=" + at(5), { headers });
  const body = { event_type: type.uri, start_time: slot.start_time, invitee: { name: "Avery Rowan", email: buyer, timezone: "America/New_York" } };
  await call("/invitees", { body, status: 401 });
  const { resource: guest } = await call("/invitees", { headers, body, status: 201 });
  assert.equal(guest.email, buyer);
  await call("/invitees", { headers, body, status: 400 });
  const { resource: event } = await call(new URL(guest.event).pathname, { headers });
  assert.deepEqual([event.start_time, event.status], [slot.start_time, "active"]);
}

async function discoveryPages(call) {
  assert.match(await call("/crunchbase?q=orbit", { format: "html" }), /href="\/crunchbase\/organization\/orbit-tools"/);
  const page = await call("/crunchbase/organization/orbit-tools", { format: "html" });
  assert.match(page, /Orbit Tools/);
  assert.doesNotMatch(page, /@orbit\.example/);
  await call("/crunchbase/organization/nobody", { format: "html", status: 404 });
  await call("/crunchbase", { format: "html", body: {}, status: 405 });
}

// spec/index.md, "Story: Rehearse a market"
async function world(call) {
  const { now_ms: now } = await call("/__control/clock");
  await call("/__control/clock", { body: { advance_ms: -1 }, status: 400 });
  const moved = await call("/__control/clock", { body: { advance_ms: hour } });
  assert.deepEqual(moved, { now_ms: now + hour, events: [], fetches: [] });
  assert.deepEqual(await call("/__control/violations"), { violations: [] });
  const { fault } = await call("/__control/faults", { body: { kind: "throttle" } });
  assert.equal(fault.kind, "throttle");
  const people = async () => (await call("/__control/truth")).people.map(row => row.id);
  const first = await people();
  assert.equal((await call("/__control/reset", { body: { seed: 7 } })).seed, 7);
  assert.notDeepEqual(await people(), first);
  await call("/__control/reset", { body: { seed: 7, unknown: true }, status: 400 });
}

async function blooio(call) {
  const headers = { authorization: "Bearer sim-blooio-api-key" };
  await call("/v4/me", { status: 401 });
  const { data: [line] } = await call("/v4/channels", { headers });
  const body = { channel_id: line.id, to: "+12065550199", text: "Doors open at 10." };
  const sent = await call("/v4/messages", { headers, body, status: 201 });
  assert.deepEqual([sent.status, sent.to, sent.text, sent.channel_type], ["queued", body.to, body.text, "blooio"]);
}

async function discord(call) {
  const headers = { authorization: "Bot MTEwMDAwMDAwMDAwMDAwMDAwMQ.GsimDc.sim-discord-bot-token-000000000000000000" };
  await call("/api/v10/users/@me", { status: 401 });
  const [guild] = await call("/api/v10/users/@me/guilds", { headers });
  const channel = (await call("/api/v10/guilds/" + guild.id + "/channels", { headers })).find(row => row.name === "general");
  const path = "/api/v10/channels/" + channel.id + "/messages";
  const sent = await call(path, { headers, body: { content: "Doors open at 10." } });
  assert.equal((await call(path + "/" + sent.id, { headers })).content, "Doors open at 10.");
}

async function telegram(call) {
  const bot = "/bot7000000001:AAEsimTelegramBotToken-Example12345/";
  await call("/bot1:wrong/getMe", { status: 401 });
  assert.equal((await call(bot + "getMe")).result.is_bot, true);
  const { result } = await call(bot + "sendMessage", { body: { chat_id: -1001000000001, text: "Doors open at 10." } });
  assert.deepEqual([result.chat.title, result.text], ["Example Workshop", "Doors open at 10."]);
  await call(bot + "sendMessage", { body: { chat_id: 1, text: "Hello" }, status: 400 });
}

async function reddit(call) {
  const path = "/r/exampleworkshop/new.json?limit=";
  await call(path + "2", { headers: { "user-agent": "curl/8.0" }, status: 429 });
  const read = (route, status) => call(route, { headers: { "user-agent": "contract-check/1.0 (by /u/sim_reader)" }, status });
  const first = await read(path + "2");
  assert.deepEqual([first.kind, first.data.children.length], ["Listing", 2]);
  const next = await read(path + "2&after=" + first.data.after);
  assert.ok(!first.data.children.some(row => row.data.name === next.data.children[0].data.name));
}

async function google(call) {
  await call("/gmail/v1/users/me/profile", { status: 401 });
  const grant = new URLSearchParams({ grant_type: "refresh_token", client_id: "sim-google-client-id.apps.googleusercontent.com",
    client_secret: "sim-google-client-secret", refresh_token: "1//sim-google-refresh-token" });
  const { access_token: token } = await call("/token", { body: grant });
  const headers = { authorization: "Bearer " + token };
  const events = "/calendar/v3/calendars/primary/events";
  const made = await call(events, { headers, body: { summary: "Workshop review",
    start: { dateTime: "2027-01-12T15:00:00Z" }, end: { dateTime: "2027-01-12T15:30:00Z" } } });
  assert.equal((await call(events + "/" + made.id, { headers })).summary, "Workshop review");
}

async function googleDns(call) {
  const resolve = (name, type) => call("/resolve?name=" + name + "&type=" + type);
  assert.deepEqual((await resolve("example.test", "MX")).Answer.map(row => row.data), ["10 mail.example.test.", "20 backup-mail.example.test."]);
  assert.match((await resolve("example.test", "TXT")).Answer[0].data, /^v=spf1 /);
  const missing = await resolve("missing.invalid", "MX");
  assert.deepEqual([missing.Status, missing.Answer], [3, undefined]);
}

async function mailServer(call) {
  const { servers } = (await call("/__control/state")).state;
  assert.equal(servers.host, "127.0.0.1");
  assert.notEqual(servers.imap, servers.smtp);
  assert.deepEqual((await call("/__control/messages")).messages, []);
}

async function graph(call) {
  await call("/v1.0/me", { status: 401 });
  const headers = { authorization: "Bearer sim-graph-access-token" };
  assert.equal((await call("/v1.0/me", { headers })).mail, "avery.quinn@example.com");
  assert.equal((await call("/v1.0/me/messages?$top=1", { headers })).value.length, 1);
}

async function discovery(call) {
  const headers = { "x-luma-api-key": "sim-luma-api-key" };
  const { entries: [{ event }] } = await call("/events/luma/v1/calendar/list-events", { headers });
  assert.equal(event.api_id, "luma-nyc-1");
  const guest = "/events/luma/v1/events/guests/get?event_id=luma-sf-1&id=guest1@example.com";
  await call(guest, { status: 401 });
  assert.equal((await call(guest, { headers })).approval_status, "approved");
  assert.ok((await call("/discovery/hn/api/v1/search?query=demo")).hits.length);
}

export const marketProbes = { smartlead, verifier, enrichment, booking, "discovery-pages": discoveryPages, world,
  blooio, discord, telegram, reddit, google, "google-dns": googleDns, "mail-server": mailServer, "microsoft-graph": graph, discovery };
