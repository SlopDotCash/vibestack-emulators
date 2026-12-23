// spec/index.md, "Story: Rehearse a market"
import { afterEach, describe, expect, it } from "vitest";
import { serveHttp, type HttpServer } from "../runtime/http.ts";
import { startMockServices, type ExternalCitizen, type MockServicesServer } from "../index.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const START_MS = Date.UTC(2026, 10, 2, 16, 0, 0);

interface Person {
  id: string;
  name: string;
  disposition: string;
  suppressed: boolean;
  linkedin: { handle: string; urn: string; connectionStatus: string };
  apollo: { email: string; emailStatus: string; companyName: string };
  social: { xHandle: string };
}
interface Row {
  bucket: string;
  kind?: string;
  fromEmail: string;
  subject: string;
  snippet: string;
  threadId: string;
  account?: string;
  messageId?: string;
  inReplyTo?: string;
  references?: string[];
  bouncedRecipient?: string;
  createdAtMs: number;
}
interface Hook { service: string; eventType: string }

const servers: Array<MockServicesServer | HttpServer> = [];
afterEach(async () => {
  while (servers.length > 0) await servers.pop()!.stop(true);
});

async function twin(seed = 7) {
  const mock = await startMockServices({ seed, startMs: START_MS });
  servers.push(mock);
  const get = async <T>(path: string): Promise<T> => (await (await fetch(mock.url + path)).json()) as T;
  const text = async (path: string): Promise<string> => (await fetch(mock.url + path)).text();
  const send = async <T>(path: string, body: unknown, method = "POST"): Promise<{ status: number; json: T }> => {
    const res = await fetch(mock.url + path, {
      method,
      headers: { "content-type": "application/json", "x-api-key": "twin" },
      body: JSON.stringify(body),
    });
    const raw = await res.text();
    return { status: res.status, json: (raw ? JSON.parse(raw) : {}) as T };
  };
  const form = async (path: string, fields: Record<string, string>): Promise<{ status: number; html: string }> => {
    const res = await fetch(mock.url + path, { method: "POST", body: new URLSearchParams(fields) });
    return { status: res.status, html: await res.text() };
  };
  const people = async (query = ""): Promise<Person[]> =>
    (await get<{ people: Person[] }>(`/_mock/world/people?limit=500${query}`)).people;
  const citizens = async (archetype: string): Promise<ExternalCitizen[]> =>
    (await get<{ citizens: ExternalCitizen[] }>(`/__control/citizens?limit=500&archetype=${archetype}`)).citizens;
  const rows = async (query = ""): Promise<Row[]> => (await get<{ rows: Row[] }>(`/gmail/api/rows${query}`)).rows;
  const clock = async (advanceMs: number) => (await send<Record<string, unknown>>("/_mock/clock", { advanceMs })).json;
  const gmail = async (slot: string, to: string, subject: string, bodyText: string) =>
    (await send<{ threadId: string; record: { messageId: string } }>("/gmail/api/mock-sent", { slot, to: [to], subject, bodyText })).json;
  return { mock, get, text, send, form, people, citizens, rows, clock, gmail };
}

async function sink() {
  const events: Array<{ path: string; type: string; raw: string; json?: Record<string, unknown> }> = [];
  const srv = await serveHttp({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (req) => {
      const type = req.headers.get("content-type") ?? "";
      const raw = await req.text();
      events.push({
        path: new URL(req.url).pathname,
        type,
        raw,
        ...(type.includes("json") ? { json: JSON.parse(raw) as Record<string, unknown> } : {}),
      });
      return new Response("ok");
    },
  });
  servers.push(srv);
  return { url: srv.url.toString().replace(/\/$/, ""), events };
}

describe("a rehearsed market behaves like real people and providers", () => {
  it("draws people and outcomes from the seed with the scenario's weights", async () => {
    const t = await twin();
    const enable = async (body: Record<string, unknown>) => {
      await t.send("/_mock/world/enable", body);
      return t.people();
    };
    const one = await enable({ seed: 1 });
    const other = await enable({ seed: 99 });
    const again = await enable({ seed: 1 });
    expect(again.map((p) => p.name)).toEqual(one.map((p) => p.name));
    const same = one.filter((p, i) => p.name === other[i]!.name && p.disposition === other[i]!.disposition);
    expect(same.length).toBeLessThan(one.length / 4);
    expect(one.map((p) => p.apollo.companyName)).not.toEqual(other.map((p) => p.apollo.companyName));
    const mix = (list: Person[]) =>
      JSON.stringify(Object.entries(Object.groupBy(list, (p) => p.disposition)).map(([k, v]) => [k, v!.length]).sort());
    const mixes = new Set<string>();
    for (const seed of [1, 2, 3, 99]) mixes.add(mix(await enable({ seed })));
    expect(mixes.size).toBeGreaterThan(2);

    const quiet = await enable({ seed: 1, weights: { silent_ignorer: 1 } });
    const usual = await enable({ seed: 1, weights: { enthusiastic_converter: 1 } });
    const count = (list: Person[], d: string) => list.filter((p) => p.disposition === d).length;
    expect(count(quiet, "silent_ignorer")).toBeGreaterThan(count(usual, "silent_ignorer"));
    expect(count(usual, "enthusiastic_converter")).toBeGreaterThan(count(quiet, "enthusiastic_converter"));
  });

  it("lets Apollo be wrong: only real statuses, and a small share of verified addresses bounce", async () => {
    const t = await twin();
    let verified = 0;
    let verifiedAndDead = 0;
    for (const seed of [1, 2, 3, 4]) {
      await t.send("/_mock/world/enable", { seed });
      const people = await t.people();
      const reported = new Map<string, string>();
      const pages = Array.from({ length: Math.ceil(people.length / 10) }, (_, i) => people.slice(i * 10, i * 10 + 10));
      const answers = await Promise.all(pages.map((page) =>
        t.send<{ matches: Array<{ email: string; email_status: string }> }>(
          "/apollo/api/v1/people/bulk_match",
          { details: page.map((p) => ({ email: p.apollo.email })) },
        )));
      for (const m of answers.flatMap((res) => res.json.matches)) reported.set(m.email, m.email_status);
      expect(reported.size).toBe(people.length);
      for (const status of reported.values()) expect(["verified", "unverified", "extrapolated", "unavailable"]).toContain(status);
      for (const p of people) {
        expect(p.apollo.email).not.toContain("former-invalid");
        if (reported.get(p.apollo.email) !== "verified") continue;
        verified += 1;
        if (p.apollo.emailStatus === "hard_bounce") verifiedAndDead += 1;
      }
    }
    expect(verifiedAndDead).toBeGreaterThan(0);
    expect(verifiedAndDead / verified).toBeLessThan(0.15);
  });

  it("files replies, bounces and automatic replies in the thread they answer", async () => {
    const t = await twin();
    await t.send("/_mock/world/enable", { cities: ["nyc"] });
    const converter = (await t.people("&disposition=enthusiastic_converter"))[0]!;
    const dead = (await t.people("&disposition=hard_bounce_invalid"))[0]!;
    const away = (await t.citizens("out_of_office_auto"))[0]!;
    for (const [email, subject] of [
      [converter.apollo.email, "Table on Thursday"],
      [dead.apollo.email, "Old address"],
      [away.identities.email, "Are you around"],
    ] as const) {
      const sent = await t.gmail("1", email, subject, "A small coffee table for neighbors this Thursday, no pitch.");
      await t.clock(2 * DAY);
      const answers = (await t.rows()).filter((r) => r.bucket !== "sent" && r.subject.includes(subject));
      expect(answers.length, subject).toBe(1);
      const answer = answers[0]!;
      expect(answer.threadId, subject).toBe(sent.threadId);
      expect(sent.record.messageId, subject).toMatch(/^<[^<>@\s]+@[^<>@\s]+>$/);
      expect(answer.inReplyTo, subject).toBe(sent.record.messageId);
      expect(answer.references, subject).toContain(sent.record.messageId);
      expect(answer.messageId, subject).not.toBe(sent.record.messageId);
    }
  });

  it("keeps each Gmail account to its own mail", async () => {
    const t = await twin();
    await t.send("/_mock/world/enable", { cities: ["nyc"] });
    const [first, second] = await t.people("&disposition=enthusiastic_converter");
    await t.gmail("1", first!.apollo.email, "From slot one", "A small coffee table for neighbors, no pitch.");
    await t.gmail("2", second!.apollo.email, "From slot two", "A small coffee table for neighbors, no pitch.");
    await t.clock(2 * DAY);
    for (const [slot, mine, theirs] of [["1", "From slot one", "From slot two"], ["2", "From slot two", "From slot one"]] as const) {
      const subjects = (await t.rows(`?slot=${slot}`)).map((r) => r.subject);
      expect(subjects).toContain(mine);
      expect(subjects).toContain(`Re: ${mine}`);
      expect(subjects.some((s) => s.includes(theirs))).toBe(false);
      const page = await t.text(`/gmail/mail/u/${slot}/`);
      expect(page).toContain(mine);
      expect(page).not.toContain(theirs);
    }
    expect((await t.rows()).length).toBe(4);
  });

  it("drains one queue whichever way the clock moves", async () => {
    for (const path of ["/_mock/clock", "/_mock/world/tick", "/_mock/tick", "/_mock/citizens/tick"]) {
      const t = await twin();
      await t.send("/_mock/world/enable", { cities: ["nyc"] });
      const converter = (await t.people("&disposition=enthusiastic_converter"))[0]!;
      const away = (await t.citizens("out_of_office_auto"))[0]!;
      const full = (await t.citizens("soft_bounce_then_deliver"))[0]!;
      await t.gmail("1", converter.apollo.email, "World mail", "A small coffee table for neighbors, no pitch.");
      const away1 = await t.gmail("1", away.identities.email, "Citizen mail", "Hello there.");
      const queued = await t.send<{ id: string }>("/email/resend/emails", {
        from: "host@market.example", to: [full.identities.email], subject: "Full mailbox", text: "Hello there.",
      });
      await t.send(path, { advanceMs: 2 * DAY, hours: 48 });
      const inbox = (await t.rows()).filter((r) => r.bucket === "inbox");
      expect(inbox.filter((r) => r.subject === "Re: World mail"), path).toHaveLength(1);
      const auto = inbox.filter((r) => r.threadId === away1.threadId);
      expect(auto, path).toHaveLength(1);
      expect(auto[0]!.createdAtMs, path).toBe(START_MS + 5 * 60_000);
      const status = await t.get<{ last_event: string }>(`/email/resend/emails/${queued.json.id}`);
      expect(status.last_event, path).toBe("delivered");
      expect((await t.get<{ nowMs: number }>("/_mock/clock")).nowMs, path).toBe(START_MS + 2 * DAY);
      const before = (await t.rows()).length;
      await t.send(path, { advanceMs: HOUR, hours: 1 });
      expect((await t.rows()).length, path).toBe(before);
    }
  });

  it("applies a bounce storm to world people and to the sender's reputation", async () => {
    const t = await twin();
    await t.send("/_mock/world/enable", {});
    const people = await t.people("&disposition=enthusiastic_converter");
    const reputation = async (domain: string) =>
      (await t.get<{ domains: Array<{ domain: string; reputationScore: number; bouncedCount: number }> }>("/_mock/state/email"))
        .domains.find((d) => d.domain === domain);
    const post = (to: string, from: string) =>
      t.send("/email/resend/emails", { from, to: [to], subject: "Hello", text: "A small coffee table for neighbors." });
    for (const p of people.slice(0, 4)) await post(p.apollo.email, "host@calm.example");
    await t.clock(HOUR);
    expect((await reputation("calm.example"))?.reputationScore).toBe(100);

    await t.send("/_mock/chaos", {
      id: "storm", service: "resend", probability: 1,
      fault: { kind: "email_bounce_storm", hardBounceRate: 1, spamComplaintRate: 0 },
    }, "PUT");
    for (const p of people.slice(4, 8)) await post(p.apollo.email, "host@storm.example");
    await t.clock(HOUR);
    const hit = await reputation("storm.example");
    expect(hit?.bouncedCount).toBe(4);
    expect(hit?.reputationScore).toBeLessThan(50);
    const storm = (await t.rows("?bucket=bounce")).map((r) => r.bouncedRecipient);
    for (const p of people.slice(4, 8)) expect(storm).toContain(p.apollo.email);
  });

  it("retries a full mailbox, then delivers or gives up in the same thread", async () => {
    const outcomes = new Set<string>();
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const t = await twin(seed);
      await t.send("/_mock/world/enable", { seed, cities: ["sf"] });
      const full = (await t.people("&disposition=soft_bounce_temp"))[0]!;
      const sent = await t.gmail("1", full.apollo.email, "Mailbox check", "A small coffee table for neighbors, no pitch.");
      await t.clock(HOUR);
      const first = (await t.rows()).filter((r) => r.threadId === sent.threadId && r.bucket !== "sent");
      expect(first).toHaveLength(1);
      expect(first[0]!.subject).toContain("(Delay)");
      await t.clock(5 * DAY);
      const later = (await t.rows()).filter((r) => r.threadId === sent.threadId && r.bucket !== "sent").slice(1);
      expect(later).toHaveLength(1);
      outcomes.add(later[0]!.bucket);
      if (later[0]!.bucket === "bounce") expect(later[0]!.subject).toContain("(Failure)");
      expect((await t.people("&disposition=soft_bounce_temp"))[0]!.suppressed).toBe(false);
    }
    expect([...outcomes].sort()).toEqual(["bounce", "inbox"]);
  });

  it("refuses a second LinkedIn invitation, a full week and a quick retry after withdrawing", async () => {
    const t = await twin();
    await t.send("/_mock/world/enable", {});
    await t.send("/_mock/linkedin/config", { weeklyInviteLimit: 3, withdrawalCooldownDays: 21 });
    const [a, b, c, d] = await t.people("&disposition=enthusiastic_converter");
    const citizen = (await t.citizens("enthusiastic_responder"))[0]!;
    const invite = (handle: string) =>
      t.send<{ id: string; error?: string }>("/social/linkedin/v2/invitations", { invitee: handle, handle });
    const page = `/web/linkedin/in/${a!.linkedin.handle}`;

    const first = await invite(a!.linkedin.handle);
    expect(first.status).toBe(201);
    const repeat = await invite(a!.linkedin.handle);
    expect(repeat.status).toBe(409);
    expect(repeat.json.error).toBe("invitation_pending");
    const refused = await t.form(page, { message: "again" });
    expect(refused.status).toBe(409);
    expect(refused.html).toContain('role="alert"');
    expect(refused.html).not.toContain("Resend");
    expect(refused.html).toContain('data-action="withdraw"');

    const withdrawn = await t.form(page, { action: "withdraw" });
    expect(withdrawn.html).toContain("Connection status: <strong>withdrawn</strong>");
    await t.clock(2 * DAY);
    const listed = await t.get<{ elements: Array<{ id: string; status: string }> }>("/social/linkedin/v2/invitations");
    expect(listed.elements.find((i) => i.id === first.json.id)?.status).toBe("withdrawn");
    expect((await invite(a!.linkedin.handle)).json.error).toBe("invitation_cooldown");

    expect((await invite(b!.linkedin.handle)).status).toBe(201);
    expect((await invite(citizen.identities.linkedinHandle)).status).toBe(201);
    expect((await invite(citizen.identities.linkedinHandle)).json.error).toBe("invitation_pending");
    const capped = await invite(c!.linkedin.handle);
    expect(capped.status).toBe(429);
    expect(capped.json.error).toBe("invitation_weekly_limit");
    const status = await t.get<{ violations: Record<string, number> }>("/_mock/world/status");
    expect(status.violations).toMatchObject({ duplicateInvites: 3, inviteCooldownViolations: 1, inviteCapViolations: 1 });

    await t.clock(22 * DAY);
    expect((await invite(d!.linkedin.handle)).status).toBe(201);
    expect((await invite(a!.linkedin.handle)).status).toBe(201);
  });

  it("judges a LinkedIn invitation by its own sender and waits as long after a refusal as after a withdrawal", async () => {
    const t = await twin();
    await t.send("/_mock/linkedin/config", { withdrawalCooldownDays: 21 });
    const path = "/social/linkedin/v2/invitations";
    const invite = (fromHandle: string, handle: string) => t.send<{ id: string; error?: string }>(path, { invitee: handle, handle, fromHandle });
    const ends = [["decline", "ada-norwick"], ["withdraw", "hugo-wetherley"]] as const;
    for (const [ending, handle] of ends) {
      const first = await invite("desk-one", handle);
      expect(first.status).toBe(201);
      expect((await invite("desk-one", handle)).json.error).toBe("invitation_pending");
      expect((await invite("desk-two", handle)).status).toBe(201);
      expect((await t.send(`${path}/${first.json.id}/${ending}`, {})).status).toBe(200);
      const again = await invite("desk-one", handle);
      expect([again.status, again.json.error]).toEqual([409, "invitation_cooldown"]);
    }
    await t.clock(22 * DAY);
    for (const [, handle] of ends) expect((await invite("desk-one", handle)).status).toBe(201);
  });

  it("lets a person follow, like and message on LinkedIn and X, and people react", async () => {
    const t = await twin();
    await t.send("/_mock/world/enable", { cities: ["nyc"] });
    const people = await t.people("&disposition=enthusiastic_converter");
    const first = people[0]!;
    const li = `/web/linkedin/in/${first.linkedin.handle}`;
    expect(await t.text("/web/linkedin/people?city=nyc&q=" + encodeURIComponent(first.name))).toContain(first.linkedin.handle);
    const profile = await t.text(li);
    expect(profile).toContain('data-action="follow"');
    const post = /data-post-id="([^"]+)"/.exec(profile)?.[1];
    expect(post).toBeTruthy();
    expect((await t.form(`${li}/follow`, {})).html).toContain('data-action="unfollow"');
    const liked = await t.form(`/web/linkedin/posts/${encodeURIComponent(post!)}/like`, {});
    expect(liked.html).toMatch(/data-action="unlike"/);
    expect(await t.text("/web/linkedin/feed")).toContain(first.name);

    const x = `/web/x/u/${first.social.xHandle}`;
    expect(await t.text("/web/x/search?q=" + encodeURIComponent(first.name))).toContain(x);
    const xPage = await t.text(x);
    const xPost = /data-post-id="([^"]+)"/.exec(xPage)![1]!;
    for (const person of people) await t.form(`/web/x/u/${person.social.xHandle}/follow`, {});
    expect((await t.form(`/web/x/post/${encodeURIComponent(xPost)}/like`, {})).html).toContain('data-action="unlike"');
    await t.form("/web/x/messages", { toHandle: first.social.xHandle, text: "A small coffee table for neighbors this Thursday, no pitch." });
    await t.clock(4 * DAY);
    const messages = await t.text("/web/x/messages");
    expect(messages).toMatch(new RegExp(`@${first.social.xHandle} (?:→|&rarr;) @ntwrk_bot`));
    const followers = await t.text("/web/x/followers");
    expect(people.some((p) => followers.includes(`@${p.social.xHandle}`))).toBe(true);
  });

  it("undoes follows and likes, and counts API likes on the same post", async () => {
    const t = await twin();
    await t.send("/_mock/world/enable", { cities: ["nyc"] });
    const person = (await t.people("&disposition=enthusiastic_converter"))[0]!;
    for (const [profile, posts, api] of [
      [`/web/linkedin/in/${person.linkedin.handle}`, "/web/linkedin/posts", "linkedin"],
      [`/web/x/u/${person.social.xHandle}`, "/web/x/post", "x"],
    ] as const) {
      const id = /data-post-id="([^"]+)"/.exec(await t.text(profile))![1]!;
      const likes = async () => Number(new RegExp(`data-post-id="${id}"[\\s\\S]*?data-likes="(\\d+)"`).exec(await t.text(profile))![1]);
      const before = await likes();
      await t.form(`${profile}/follow`, {});
      expect((await t.form(`${profile}/unfollow`, {})).html, api).toContain('data-action="follow"');
      await t.form(`${posts}/${id}/like`, {});
      await t.form(`${posts}/${id}/like`, {});
      expect(await likes(), api).toBe(before + 1);
      await t.form(`${posts}/${id}/unlike`, {});
      expect(await likes(), api).toBe(before);
      const like = (postId: string) => api === "x"
        ? t.send("/social/x/2/users/me/likes", { tweet_id: postId })
        : t.send(`/social/linkedin/v2/socialActions/${encodeURIComponent(`urn:li:share:${postId}`)}/likes`, { actor: "urn:li:person:host" });
      expect((await like(id)).status, api).toBe(api === "x" ? 200 : 201);
      expect(await likes(), api).toBe(before + 1);
      expect((await like("missing")).status, api).toBe(404);
      expect((await t.form(`${posts}/missing/like`, {})).status, api).toBe(404);
    }
  });

  it("keeps a follow-up sent with In-Reply-To in the person's thread", async () => {
    const t = await twin();
    await t.send("/_mock/world/enable", { cities: ["nyc"] });
    const person = (await t.people("&disposition=enthusiastic_converter"))[0]!;
    const send = (subject: string, headers: Record<string, string> = {}) =>
      t.send("/email/resend/emails", { from: "host@market.example", to: [person.apollo.email], subject, text: "A small coffee table for neighbors.", headers });
    await send("Thursday table");
    await t.clock(2 * DAY);
    const reply = (await t.rows()).find((r) => r.subject === "Re: Thursday table")!;
    await send("Re: Thursday table", { "In-Reply-To": reply.messageId! });
    const followUp = (await t.rows("?bucket=sent")).at(-1)!;
    expect(followUp.threadId).toBe(reply.threadId);
    expect(followUp.inReplyTo).toBe(reply.messageId);
    expect(followUp.references).toEqual([...reply.references!, reply.messageId]);
  });

  it("delivers replies in each provider's documented inbound format", async () => {
    const t = await twin();
    const hooks = await sink();
    await t.send("/_mock/world/enable", {
      cities: ["nyc"],
      webhookTargets: ["resend", "postmark", "sendgrid"].map((service) => ({ service, url: `${hooks.url}/${service}`, secret: "s" })),
    });
    const people = await t.people();
    const pick = (d: string) => people.filter((p) => p.disposition === d);
    const from = "host@market.example";
    const text = "A small coffee table for neighbors this Thursday, no pitch.";
    const recipients = [
      pick("enthusiastic_converter")[0]!.apollo.email,
      pick("polite_refusal_stop")[0]!.apollo.email,
      (await t.citizens("out_of_office_auto"))[0]!.identities.email,
      (await t.citizens("hard_stop_optout"))[0]!.identities.email,
    ];
    for (const to of recipients) await t.send("/email/resend/emails", { from, to: [to], subject: "Hello", text });
    await t.send("/email/postmark/email", { From: from, To: pick("already_member_dedup")[0]!.apollo.email, Subject: "Hello", TextBody: text });
    await t.send("/email/sendgrid/v3/mail/send", {
      from: { email: from }, personalizations: [{ to: [{ email: pick("ghost_after_turn_1")[0]!.apollo.email }] }],
      subject: "Hello", content: [{ type: "text/plain", value: text }],
    });
    const tick = await t.send<{ dispatchedWebhooks: Hook[] }>("/_mock/world/tick", { advanceMs: 3 * DAY });
    expect(tick.json.dispatchedWebhooks.length).toBeGreaterThan(0);

    const resend = hooks.events.filter((e) => e.path === "/resend").map((e) => e.json!);
    const types = new Set(resend.map((e) => e.type));
    for (const invented of ["email.replied", "email.unsubscribed", "email.ooo"]) expect(types).not.toContain(invented);
    const received = resend.filter((e) => e.type === "email.received").map((e) => e.data as Record<string, unknown>);
    expect(received.map((r) => r.from).sort()).toEqual([...recipients].sort());
    for (const mail of received) {
      expect(Object.keys(mail).sort()).toEqual([
        "attachments", "bcc", "cc", "created_at", "email_id", "from", "message_id", "received_for", "subject", "to",
      ]);
      expect(mail.to).toEqual([from]);
      const full = await t.get<{ id: string; text: string; message_id: string; headers: Record<string, string> }>(
        `/email/resend/emails/receiving/${String(mail.email_id)}`,
      );
      expect(full.id).toBe(mail.email_id);
      expect(full.message_id).toBe(mail.message_id);
      expect(full.text.length).toBeGreaterThan(5);
      expect(full.headers["in-reply-to"]).toMatch(/^<.+@market\.example>$/);
    }
    const listed = await t.get<{ object: string; data: unknown[] }>("/email/resend/emails/receiving");
    expect(listed.object).toBe("list");
    expect(listed.data).toHaveLength(4);

    const postmark = hooks.events.filter((e) => e.path === "/postmark").map((e) => e.json!).filter((e) => !e.RecordType);
    expect(postmark).toHaveLength(1);
    expect(postmark[0]).toMatchObject({ OriginalRecipient: from, MessageStream: "inbound", Tag: "" });
    expect(String(postmark[0]!.TextBody)).toContain("already");
    const parsed = hooks.events.filter((e) => e.path === "/sendgrid" && e.type.startsWith("multipart/form-data"));
    expect(parsed).toHaveLength(1);
    for (const field of ["headers", "from", "to", "subject", "text", "envelope", "charsets"]) expect(parsed[0]!.raw).toContain(`name="${field}"`);
    const events = hooks.events.filter((e) => e.path === "/sendgrid" && e.json).flatMap((e) => e.json as unknown as Array<{ event: string }>);
    expect(events.map((e) => e.event)).not.toContain("reply");
  });
});
