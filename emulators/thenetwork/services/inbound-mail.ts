// spec/index.md, "Story: Rehearse a market"
import type { ServiceContext } from "../http-helpers.ts";
import { inboundMailWebhook, messageIdFor, type InboundMail } from "../primitives/inbound-mail.ts";
import type { EmailMessageRecord } from "../state.ts";
import type { DispatchedWebhookResult } from "../webhooks.ts";

export interface InboundMailInput {
  readonly provider: EmailMessageRecord["provider"];
  readonly id?: string;
  readonly messageId?: string;
  readonly fromEmail: string;
  readonly fromName: string;
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly status?: EmailMessageRecord["status"];
  readonly sentId?: string;
  readonly threadId?: string;
  readonly references?: readonly string[];
  readonly headers?: Record<string, string>;
  readonly autoReply?: boolean;
  readonly inboxId?: string;
}

export function recordInboundMail(ctx: ServiceContext, input: InboundMailInput): EmailMessageRecord {
  const id = input.id ?? ctx.registry.nextId(ctx.state, "in");
  const record: EmailMessageRecord = {
    id,
    provider: input.provider,
    from: input.fromEmail,
    fromName: input.fromName,
    to: [input.to],
    subject: input.subject,
    text: input.text,
    status: input.status ?? "delivered",
    direction: "inbound",
    messageId: input.messageId ?? messageIdFor(id, input.fromEmail),
    ...(input.inboxId ? { inboxId: input.inboxId } : {}),
    ...(input.sentId ? { inReplyTo: input.sentId } : {}),
    ...(input.threadId ? { threadId: input.threadId } : {}),
    ...(input.references?.length ? { references: [...input.references] } : {}),
    ...(input.headers ? { headers: input.headers } : {}),
    ...(input.autoReply ? { autoReply: true } : {}),
    opened: false,
    clicked: false,
    createdAtMs: ctx.registry.clock.now(),
  };
  ctx.state.emailMessages.set(id, record);
  return record;
}

export function toInboundMail(record: EmailMessageRecord): InboundMail {
  const parent = record.references?.at(-1);
  return {
    id: record.id,
    atMs: record.createdAtMs,
    fromEmail: record.from,
    fromName: record.fromName ?? record.from,
    to: record.to[0] ?? "",
    subject: record.subject,
    text: record.text,
    messageId: record.messageId ?? messageIdFor(record.id, record.from),
    ...(parent ? { inReplyTo: parent, references: record.references } : {}),
    ...(record.headers ? { headers: record.headers } : {}),
  };
}

export async function dispatchInboundMail(
  ctx: ServiceContext,
  record: EmailMessageRecord,
): Promise<DispatchedWebhookResult[]> {
  const service = record.provider === "sendgrid" || record.provider === "postmark" ? record.provider : "resend";
  const hook = inboundMailWebhook(service, toInboundMail(record));
  return hook.formParams
    ? ctx.webhooks.dispatchMultipart(ctx.state, service, hook.eventType, hook.formParams)
    : ctx.webhooks.dispatch(ctx.state, service, hook.eventType, hook.payload);
}
