// spec/index.md, "Story: Enter a simulation"
import assert from "node:assert/strict";

export async function engagement(call) {
  const headers = { authorization: "Bearer engagement-fixture" };
  const path = "/interactions";
  const submit = (body, status) => call(path, { headers, body, status });
  const base = { product: "studio", account: "desk", profile: "@studio", target: "@organizer" };
  const follow = { ...base, channel: "x", kind: "follow", key: "a".repeat(64) };
  const like = { ...base, channel: "instagram", kind: "like", key: "b".repeat(64), post: "https://www.instagram.com/p/workshop/" };
  const comment = { ...base, channel: "tiktok", kind: "comment", key: "c".repeat(64),
    post: "https://www.tiktok.com/@organizer/video/735", body: "When does the workshop open?" };
  const connect = { ...base, channel: "linkedin", kind: "connect", key: "d".repeat(64) };
  await call(path, { body: follow, status: 401 });
  await call("/__control/state", { headers: { origin: "https://studio.example" }, status: 403, format: "headers" });
  await submit({ ...follow, target: "https://other@studio.example/member" }, 422);
  await submit({ ...follow, kind: "connect" }, 422);
  await submit({ ...follow, body: "Unexpected text" }, 422);
  await submit({ ...like, post: "http://example.org/post" }, 422);
  await submit({ ...comment, body: "" }, 422);
  await submit({ ...comment, body: "a".repeat(281) }, 422);
  await submit({ ...comment, unexpected: true }, 422);
  await submit({ ...connect, key: "missing" }, 422);
  const receipts = new Set();
  for (const item of [follow, like, comment, connect, { ...connect, channel: "facebook", key: "e".repeat(64) }]) {
    const lookup = path + "/" + item.key;
    await call(lookup, { headers, status: 404 });
    const result = await submit(item, 201);
    assert.equal(result.key, item.key);
    assert.match(result.receipt, /^[a-f0-9]{64}$/);
    receipts.add(result.receipt);
    await submit({ ...item, target: "@another" }, 409);
    await submit({ ...item, key: "f".repeat(64), account: "second", ...(item.body ? { body: "Edited" } : {}) }, 409);
    await call(lookup, { status: 401 });
    assert.deepEqual(await call(lookup, { headers }), { ...result, interaction: item });
  }
  assert.equal(receipts.size, 5);
  const second = { key: "f".repeat(64), account: "second", target: "@another" };
  await submit({ ...follow, ...second, target: "https://x.com/ORGANIZER/" }, 409);
  await submit({ ...connect, ...second, target: "https://www.linkedin.com/in/organizer/" }, 409);
  await submit({ ...like, ...second, post: "https://www.instagram.com/reel/workshop/" }, 409);
  await submit({ ...comment, ...second, post: "https://www.tiktok.com/@another/video/735" }, 409);
  for (const [key, channel, original, alias] of [
    ["1", "linkedin", "feed/update/urn:li:activity:123", "posts/label-activity-123-xyz"],
    ["2", "x", "organizer/status/123", "another/status/123"],
    ["3", "facebook", "organizer/posts/123", "another/posts/123"],
  ]) {
    const item = { ...like, channel, key: key.repeat(64), post: "https://" + channel + ".com/" + original };
    await submit(item, 201);
    await submit({ ...item, ...second, post: "https://" + channel + ".com/" + alias }, 409);
  }
  await call(path + "/" + "f".repeat(64), { headers, status: 404 });
  await submit({ ...follow, product: "other", key: "f".repeat(64) }, 201);
  const invite = { product: "market", account: "seller", profile: "@studio", channel: "linkedin", kind: "connect", target: "https://www.linkedin.com/in/fixture-avery" };
  const [first, again, stranger] = ["4", "5", "6"].map(key => key.repeat(64));
  await submit({ ...invite, key: first }, 201);
  assert.match((await submit({ ...invite, key: again }, 409)).error, /already pending/);
  await call(path + "/" + again, { headers, status: 404 });
  await submit({ ...invite, key: stranger, target: "https://www.linkedin.com/in/nobody-here" }, 201);
  await call("/accounts/seller/notifications", { status: 401 });
  assert.deepEqual(await call("/accounts/seller/notifications", { headers }), { items: [] });
}
