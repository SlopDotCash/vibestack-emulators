// spec/index.md, "Story: Enter a simulation"
// spec/index.md, "Story: Find and select"
// spec/index.md, "Story: Exchange messages"
import assert from "node:assert/strict";
import { outreachCredentials as keys } from "../emulators/gtm/api/outreach-emulator.vibe";

export async function outreach(call) {
  await call("/__control/state", { headers: { origin: "https://studio.example" }, status: 403, format: "headers" });
  const openings = "/smartrecruiters/v1/companies/examplestudio/postings?limit=100&offset=";
  const first = await call(openings + "0");
  assert.equal(first.content.length, 2);
  const last = await call(openings + "2");
  assert.equal(new Set([...first.content, ...last.content].map(job => job.id)).size, first.totalFound);
  await call(openings + "0", { as: "forbidden", status: 400 });
  await call("/remotive/api/remote-jobs", { body: {}, status: 405 });
  const form = "/forms/employer.example/jobs/designer";
  assert.match(await call(form, { format: "html" }), /Submit application/);
  assert.match(await call(form, { format: "html", body: new URLSearchParams({ first_name: "Alex" }) }), /Thank you for applying/);

  const publicList = "/luma/calendar/get-items?calendar_api_id=cal-nyc";
  const events = await call(publicList);
  assert.equal(events.entries[0].event.api_id, "evt-nyc-1");
  await call(publicList, { body: {}, status: 405 });
  const calendarRoute = "/luma/v1/calendars/events/list";
  const lumaKey = { headers: { "x-luma-api-key": keys.luma } };
  for (const path of [calendarRoute, "/luma/v1/calendar/list-events"]) {
    assert.deepEqual(await call(path, { status: 400 }), { message: "Please provide an API key.", code: null });
  }
  await call(publicList, { ...lumaKey, status: 401 });
  await call(calendarRoute + "?calendar_api_id=cal-nyc", { ...lumaKey, status: 400 });
  const managed = await call(calendarRoute, lumaKey);
  assert.equal(managed.entries[0].id, events.entries[0].event.api_id);
  assert.equal(managed.entries[0].calendar_id, "cal-nyc");
  assert.equal(managed.has_more, true);
  const cursor = "?pagination_cursor=" + encodeURIComponent(managed.next_cursor);
  const second = await call(calendarRoute + cursor, lumaKey);
  assert.equal(second.has_more, false);
  assert.equal(second.entries[0].location_type, "zoom");
  await call(calendarRoute + cursor + "&pagination_cursor=page%2F2", { ...lumaKey, status: 400 });
  assert.equal((await call(publicList + "&pagination_cursor=" + encodeURIComponent(events.next_cursor))).has_more, false);
  assert.deepEqual(await call("/luma/v1/calendar/list-events", { headers: { "x-luma-api-key": keys.luma } }), events);
  const route = "/eventbrite/v3/organizations/org-nyc/events/?expand=venue&status=live";
  for (const path of [route, "/eventbrite/v3/events/eb-9001/?expand=venue"]) {
    assert.deepEqual(await call(path, { status: 401 }), {
      error: "NO_AUTH", error_description: "An OAuth token is required for all requests", status_code: 401,
    });
  }
  const read = { headers: { authorization: "Bearer " + keys.eventbrite } };
  const results = await call(route, read);
  assert.equal(results.pagination.has_more_items, true);
  const more = await call(route + "&continuation=" + encodeURIComponent(results.pagination.continuation), read);
  assert.equal(more.pagination.has_more_items, false);
  assert.equal(more.pagination.page_number, 2);
  await call(route + "&continuation=invalid", { ...read, status: 400 });
  assert.deepEqual(await call("/eventbrite/v3/events/eb-9001/?expand=venue", read), results.events[0]);

  const channel = "111222333444555666";
  const post = "/discord/api/v10/channels/" + channel + "/messages";
  const agent = { "user-agent": "DiscordBot (https://github.com/eliza-research/autogtm, 0.1.0)" };
  const headers = { ...agent, authorization: "Bot " + keys.discord };
  const body = { content: "Workshop starts at noon.", allowed_mentions: { parse: [] } };
  await call(post, { body, status: 401 });
  await call(post, { headers: { authorization: headers.authorization }, body, status: 400 });
  await call(post, { headers, body: { ...body, allowed_mentions: { parse: ["everyone"] } }, status: 400 });
  const sent = await call(post, { headers, body });
  assert.equal(sent.channel_id, channel);
  assert.equal(sent.content, body.content);
  assert.deepEqual(await call(post + "/" + sent.id, { headers }), sent);
  await call(post.replace(channel, "211222333444555666") + "/" + sent.id, { headers, status: 404 });
  const webhook = "/discord" + new URL(keys.discordHook).pathname;
  await call(webhook, { headers: agent, body, status: 400 });
  assert.notEqual((await call(webhook + "?wait=true", { headers: agent, body })).id, sent.id);
  const send = "/telegram/bot" + keys.telegram + "/sendMessage";
  const note = { chat_id: -10099887766, text: "Workshop alert", link_preview_options: { is_disabled: true } };
  await call(send, { body: { ...note, link_preview_options: { is_disabled: false } }, status: 400 });
  await call(send, { body: { ...note, chat_id: 2 ** 52 }, status: 400 });
  const reply = (await call(send, { body: note })).result;
  assert.equal(reply.chat.id, note.chat_id);
  assert.equal(reply.chat.type, "channel");
  assert.deepEqual(reply.link_preview_options, note.link_preview_options);
  assert.equal(reply.text, note.text);
  assert.equal((await call(send, { body: { ...note, chat_id: -100123456 }, status: 429 })).parameters.retry_after, 42);
  const slack = "/slack/api/chat.postMessage";
  const payload = { channel: "C0123456789", text: "Doors open", unfurl_links: false, unfurl_media: false };
  await call(slack, { body: payload, status: 401 });
  assert.deepEqual(await call(slack, { headers: { authorization: "Bearer invalid" }, body: payload }),
    { ok: false, error: "invalid_auth" });
  const accepted = await call(slack, { headers: { authorization: "Bearer " + keys.slack }, body: payload });
  assert.equal(accepted.channel, payload.channel);
  assert.deepEqual(accepted.message, { type: "message", ts: accepted.ts, text: payload.text });
  assert.match(accepted.ts, /^\d{10}\.\d{6}$/);
  const ack = await call("/slack" + new URL(keys.slackHook).pathname, { body: { text: "Doors open" }, format: "headers" });
  assert.equal(ack["x-slack-req-id"].length, 1);
  const state = (await call("/__control/state")).state;
  assert.equal(state.discord.length, 2);
  assert.equal(state.telegram, 1);
  assert.equal(state.slack, 2);
}
