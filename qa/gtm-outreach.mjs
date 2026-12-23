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
  await call("/luma/v1/calendar/list-events", { status: 401 });
  assert.deepEqual(await call("/luma/v1/calendar/list-events", { headers: { "x-luma-api-key": keys.luma } }), events);
  const route = "/eventbrite/v3/organizations/org-nyc/events/?expand=venue&status=live";
  await call(route, { status: 401 });
  const read = { headers: { authorization: "Bearer " + keys.eventbrite } };
  const results = await call(route, read);
  assert.deepEqual(await call("/eventbrite/v3/events/eb-9001/?expand=venue", read), results.events[0]);

  const channel = "111222333444555666";
  const post = "/discord/api/v10/channels/" + channel + "/messages";
  const headers = { authorization: "Bot " + keys.discord };
  const body = { content: "Workshop starts at noon.", allowed_mentions: { parse: [] } };
  await call(post, { body, status: 401 });
  await call(post, { headers, body: { ...body, allowed_mentions: { parse: ["everyone"] } }, status: 400 });
  const sent = await call(post, { headers, body });
  assert.equal(sent.channel_id, channel);
  assert.equal(sent.content, body.content);
  assert.deepEqual(await call(post + "/" + sent.id, { headers }), sent);
  await call(post.replace(channel, "211222333444555666") + "/" + sent.id, { headers, status: 404 });
  const webhook = "/discord" + new URL(keys.discordHook).pathname;
  await call(webhook, { body, status: 400 });
  assert.notEqual((await call(webhook + "?wait=true", { body })).id, sent.id);
  const send = "/telegram/bot" + keys.telegram + "/sendMessage";
  const note = { chat_id: "-10099887766", text: "Workshop alert", disable_web_page_preview: true };
  const reply = (await call(send, { body: note })).result;
  assert.equal(String(reply.chat.id), note.chat_id);
  assert.equal(reply.text, note.text);
  assert.equal((await call(send, { body: { ...note, chat_id: "-100123456" }, status: 429 })).parameters.retry_after, 42);
  const slack = "/slack/api/chat.postMessage";
  const payload = { channel: "C0123456789", text: "Doors open", unfurl_links: false, unfurl_media: false };
  await call(slack, { body: payload, status: 401 });
  const accepted = await call(slack, { headers: { authorization: "Bearer " + keys.slack }, body: payload });
  assert.equal(accepted.channel, payload.channel);
  assert.match(accepted.ts, /^\d{10}\.\d{6}$/);
  const ack = await call("/slack" + new URL(keys.slackHook).pathname, { body: { text: "Doors open" }, format: "headers" });
  assert.equal(ack["x-slack-req-id"].length, 1);
  const state = (await call("/__control/state")).state;
  assert.equal(state.discord.length, 2);
  assert.equal(state.telegram, 1);
  assert.equal(state.slack, 2);
}
