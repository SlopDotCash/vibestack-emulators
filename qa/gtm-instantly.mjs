// spec/index.md, "Story: Enter a simulation"
import assert from "node:assert/strict";

export async function instantly(call) {
  const path = "/api/v2/emails";
  const inbox = path + "?eaccount=studio%40field-notes.example&campaign_id=10000000-0000-4000-8000-000000000001" +
    "&mode=emode_all&email_type=received&latest_of_thread=false&preview_only=false&limit=1";
  const read = (route, status = 200) => call(route, { as: "instantly", status });
  await call(inbox, { status: 401 });
  await call("/__control/state", { headers: { origin: "https://studio.example" }, status: 403, format: "headers" });
  await call(inbox, { as: "wrong", status: 401 });
  await call(path, { as: "instantly", body: {}, status: 405 });
  for (const invalid of ["&limit=1", "&eaccount=other%40example.test", "&starting_after=bad", "&extra=secret"]) {
    await read(inbox + invalid, 400);
  }
  await read(inbox.replace("limit=1", "limit=101"), 400);
  await read(inbox.replace("limit=1", "limit=0"), 400);
  await read(inbox.replace("emode_all", "emode_focused"), 400);
  await read(inbox.replace("latest_of_thread=false", "latest_of_thread=true"), 400);
  assert.deepEqual(await read(inbox.replace("studio%40", "another%40")), { items: [] });
  assert.deepEqual(await read(inbox.replace("10000000-", "10000001-")), { items: [] });
  await call("/__control/fault", { body: { method: "GET", path, status: 429, remaining: 1 } });
  await read(inbox, 429);
  const first = await read(inbox);
  assert.equal(first.items.length, 1);
  const row = first.items[0];
  assert.equal(row.id, first.next_starting_after);
  assert.equal(row.eaccount, "studio@field-notes.example");
  assert.equal(row.to_address_email_list, row.eaccount);
  assert.equal(row.from_address_email, "avery@orbit.example");
  assert.equal(row.lead, row.from_address_email);
  assert.equal(row.ue_type, 2);
  assert.equal(row.is_auto_reply, 0);
  assert.equal(row.organization_id, "20000000-0000-4000-8000-000000000001");
  assert.equal(row.campaign_id, "10000000-0000-4000-8000-000000000001");
  assert.deepEqual(await read(inbox), first);
  assert.deepEqual(await read(inbox + "&search=thread%3A" + row.thread_id), { items: first.items });
  const next = inbox + "&starting_after=" + first.next_starting_after;
  await read(next.replace("studio%40", "another%40"), 400);
  const arm = mode => call("/__control/second-page", { body: { mode } });
  await arm("throttle");
  assert.deepEqual(await read(inbox), first);
  await read(next, 429);
  await arm("fallback");
  assert.equal((await read(next)).items[0].body_fallback_reason, "unavailable");
  await arm("malformed");
  assert.equal((await read(next)).items[0].message_id, undefined);
  const last = await read(next);
  assert.equal(last.items.length, 1);
  assert.equal(last.next_starting_after, undefined);
  assert.notEqual(last.items[0].id, row.id);
  assert.notEqual(last.items[0].message_id, row.message_id);
  assert.match(last.items[0].body.text, /unsubscribe/);
  assert.deepEqual(await read(next), last);
  assert.deepEqual(await read(inbox.replace("limit=1", "limit=100")), { items: [...first.items, ...last.items] });
}
