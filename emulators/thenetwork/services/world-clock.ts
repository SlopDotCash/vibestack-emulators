// spec/index.md, "Story: Rehearse a market"
import type { ServiceContext } from "../http-helpers.ts";
import { getLayer2State } from "../seeds/index.ts";
import type { SocialPlatform } from "../state.ts";
import type { DispatchedWebhookResult } from "../webhooks.ts";
import type { WorldGmailRowInjection, WorldTickSummary, WorldWebhookEmission } from "../world/index.ts";
import {
  nextCitizenActionDueAt,
  runNextCitizenAction,
  type ExecutedCitizenAction,
} from "./citizens.ts";
import { applyWorldEmailOutcome } from "./email.ts";
import { recordInboundMail } from "./inbound-mail.ts";
import { syncWorldInvitations } from "./linkedin-invitations.ts";
import { classifyTwilioKeyword } from "./twilio.ts";

const WORLD_SOCIAL_PLATFORMS: readonly string[] = [
  "x", "instagram", "tiktok", "reddit", "linkedin", "discord", "youtube_shorts",
];

export interface SimulationDrain {
  readonly nowMs: number;
  readonly world: WorldTickSummary;
  readonly citizens: { readonly nowMs: number; readonly executedCount: number; readonly executed: ExecutedCitizenAction[] };
  readonly dispatchedWebhooks: DispatchedWebhookResult[];
}

function mirrorMail(ctx: ServiceContext, row: WorldGmailRowInjection): void {
  ctx.state.gmailWeb.rows.push({
    id: ctx.registry.nextId(ctx.state, "gmr"),
    bucket: row.bucket,
    fromEmail: row.fromEmail,
    fromName: row.fromName,
    subject: row.subject,
    snippet: row.snippet,
    threadId: row.threadId || ctx.registry.nextId(ctx.state, "thr"),
    receivedLabel: new Date(row.atMs).toUTCString(),
    ...(row.bouncedRecipient ? { bouncedRecipient: row.bouncedRecipient } : {}),
    kind: row.kind,
    ...(row.account ? { account: row.account } : {}),
    messageId: row.messageId,
    ...(row.inReplyTo ? { inReplyTo: row.inReplyTo } : {}),
    ...(row.references ? { references: [...row.references] } : {}),
    createdAtMs: row.atMs,
  });
  if (row.provider === "work_comms") return;
  const provider =
    row.provider === "sendgrid" || row.provider === "postmark" || row.provider === "agentmail" ? row.provider : "resend";
  const sent = [...ctx.state.emailMessages.values()].find((m) => m.messageId === row.inReplyTo);
  recordInboundMail(ctx, {
    provider,
    id: row.recordId,
    messageId: row.messageId,
    fromEmail: row.fromEmail,
    fromName: row.fromName,
    to: row.toEmail,
    subject: row.subject,
    text: row.snippet,
    status: row.kind === "bounce" ? "bounced" : row.kind === "soft_bounce" ? "soft_bounced" : row.kind === "stop" ? "unsubscribed" : "delivered",
    ...(sent ? { sentId: sent.id } : {}),
    ...(row.threadId ? { threadId: row.threadId } : {}),
    ...(row.references ? { references: row.references } : {}),
    ...(provider === "agentmail" ? { inboxId: row.toEmail } : {}),
  });
}

function mirrorWebhook(ctx: ServiceContext, em: WorldWebhookEmission): void {
  const { registry, state } = ctx;
  if (
    WORLD_SOCIAL_PLATFORMS.includes(em.service) &&
    (em.eventType === "dm_reply" || em.eventType === "stop" || em.eventType === "spam_report") &&
    typeof em.payload.body === "string"
  ) {
    const platform = em.service as SocialPlatform;
    const sender = em.payload.senderHandle ?? em.payload.from_handle;
    const fromHandle = typeof sender === "string" ? sender : em.personId;
    const asked = state.socialDms.findLast(
      (d) => d.platform === platform && d.toHandle.toLowerCase().includes(fromHandle.toLowerCase()),
    );
    state.socialDms.push({
      id: registry.nextId(state, `${platform}_in`),
      platform,
      fromHandle,
      toHandle: asked?.fromHandle ?? "ntwrk_official",
      text: em.payload.body,
      createdAtMs: em.atMs,
      delivered: true,
    });
    return;
  }
  if (em.service === "love") {
    const { loveMatches } = getLayer2State(state);
    const matchId = typeof em.payload.matchId === "string" ? em.payload.matchId : "";
    const match = loveMatches.get(matchId);
    if (!match) return;
    if (em.eventType === "message.received" && typeof em.payload.text === "string") {
      match.messages.push({
        id: registry.nextId(state, "dmsg"),
        sender: "prospect",
        text: em.payload.text,
        sentAtMs: em.atMs,
      });
    } else if (em.eventType === "match.reported") {
      loveMatches.set(matchId, { ...match, reported: true });
    } else if (em.eventType === "match.expired") {
      loveMatches.set(matchId, { ...match, unmatched: true });
    }
    return;
  }
  if (em.service === "twilio" && em.format === "form" && em.formParams) {
    const fromPhone = em.formParams.From ?? "";
    const smsBody = em.formParams.Body ?? "";
    if (fromPhone && (em.formParams.OptOutType === "STOP" || classifyTwilioKeyword(smsBody) === "opt_out")) {
      state.twilioOptedOut.add(fromPhone);
    }
    if (smsBody) {
      state.twilioMessages.push({
        sid: em.formParams.MessageSid ?? registry.nextId(state, "SM"),
        account_sid: em.formParams.AccountSid ?? "ACmock",
        from: fromPhone,
        to: em.formParams.To ?? "+14155550100",
        body: smsBody,
        direction: "inbound",
        status: "received",
        date_created: new Date(em.atMs).toUTCString(),
      });
    }
    return;
  }
  if (em.service === "dub" && em.eventType === "link.clicked") {
    const slug = typeof em.payload.key === "string" ? em.payload.key : typeof em.payload.slug === "string" ? em.payload.slug : "";
    const link = ctx.state.dubLinks.get(state.dubBySlug.get(slug) ?? "");
    if (link) {
      link.clicks += 1;
      link.updatedAtMs = em.atMs;
    }
  }
}

async function applyWorldEvents(ctx: ServiceContext, summary: WorldTickSummary): Promise<DispatchedWebhookResult[]> {
  syncWorldInvitations(ctx);
  for (const outcome of summary.emailOutcomes) applyWorldEmailOutcome(ctx, outcome);
  for (const row of summary.gmailInboxRows) mirrorMail(ctx, row);
  for (const follow of summary.followBacks) {
    const targetHandle = follow.targetHandle.toLowerCase();
    ctx.state.socialFollows.set(`${follow.platform}:${follow.handle.toLowerCase()}:${targetHandle}`, {
      platform: follow.platform,
      followerHandle: follow.handle,
      targetHandle,
      status: "following",
      createdAtMs: follow.atMs,
    });
  }
  const dispatched: DispatchedWebhookResult[] = [];
  for (const em of summary.webhooks) {
    mirrorWebhook(ctx, em);
    dispatched.push(
      ...(em.format === "form"
        ? await ctx.webhooks.dispatchForm(ctx.state, em.service, em.eventType, em.formParams ?? {}, em.callbackUrl)
        : em.format === "multipart"
          ? await ctx.webhooks.dispatchMultipart(ctx.state, em.service, em.eventType, em.formParams ?? {})
          : await ctx.webhooks.dispatch(ctx.state, em.service, em.eventType, em.payload)),
    );
  }
  return dispatched;
}

function mergeSummaries(parts: readonly WorldTickSummary[], last: WorldTickSummary): WorldTickSummary {
  const all = [...parts, last];
  const counts: Record<string, number> = {};
  for (const part of all) {
    for (const [key, value] of Object.entries(part.counts)) counts[key] = (counts[key] ?? 0) + value;
  }
  return {
    ...last,
    eventsProcessed: all.reduce((sum, part) => sum + part.eventsProcessed, 0),
    webhooks: all.flatMap((part) => part.webhooks),
    signupIntents: all.flatMap((part) => part.signupIntents),
    gmailInboxRows: all.flatMap((part) => part.gmailInboxRows),
    emailOutcomes: all.flatMap((part) => part.emailOutcomes),
    followBacks: all.flatMap((part) => part.followBacks),
    counts: { ...last.counts, ...counts },
  };
}

export async function drainSimulation(ctx: ServiceContext): Promise<SimulationDrain> {
  const nowMs = ctx.registry.clock.now();
  const engine = ctx.state.livingWorld;
  const parts: WorldTickSummary[] = [];
  const executed: ExecutedCitizenAction[] = [];
  const dispatchedWebhooks: DispatchedWebhookResult[] = [];
  for (;;) {
    const worldDue = engine.nextDueAtMs() ?? Number.POSITIVE_INFINITY;
    const citizenDue = nextCitizenActionDueAt(ctx.state) ?? Number.POSITIVE_INFINITY;
    const dueAtMs = Math.min(worldDue, citizenDue);
    if (dueAtMs > nowMs) break;
    const then: ServiceContext = { ...ctx, registry: ctx.registry.at(dueAtMs) };
    if (worldDue <= citizenDue) {
      const part = engine.drainDue(dueAtMs);
      parts.push(part);
      dispatchedWebhooks.push(...(await applyWorldEvents(then, part)));
    } else {
      const done = await runNextCitizenAction(then);
      if (done) executed.push(done);
    }
  }
  return {
    nowMs,
    world: mergeSummaries(parts, engine.drainDue(nowMs)),
    citizens: { nowMs, executedCount: executed.length, executed },
    dispatchedWebhooks,
  };
}

export async function advanceSimulation(
  ctx: ServiceContext,
  to: { readonly advanceMs?: number; readonly nowMs?: number } = {},
): Promise<SimulationDrain> {
  const { clock } = ctx.registry;
  if (typeof to.nowMs === "number" && Number.isFinite(to.nowMs)) clock.set(to.nowMs);
  else if (typeof to.advanceMs === "number" && Number.isFinite(to.advanceMs) && to.advanceMs !== 0) clock.advance(to.advanceMs);
  return drainSimulation(ctx);
}

export async function tickCitizens(
  ctx: ServiceContext,
  opts: { advanceMs?: number; nowMs?: number } = {},
): Promise<SimulationDrain["citizens"] & Pick<SimulationDrain, "world" | "dispatchedWebhooks">> {
  const { citizens, world, dispatchedWebhooks } = await advanceSimulation(ctx, {
    ...(opts.nowMs !== undefined ? { nowMs: opts.nowMs } : {}),
    ...(opts.advanceMs !== undefined && opts.advanceMs > 0 ? { advanceMs: opts.advanceMs } : {}),
  });
  return { ...citizens, world, dispatchedWebhooks };
}
