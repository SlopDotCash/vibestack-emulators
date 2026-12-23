// spec/index.md, "Story: Rehearse a market"
export interface InboundMail {
  readonly id: string;
  readonly atMs: number;
  readonly fromEmail: string;
  readonly fromName: string;
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly messageId: string;
  readonly inReplyTo?: string;
  readonly references?: readonly string[];
  readonly headers?: Readonly<Record<string, string>>;
}

export interface InboundMailWebhook {
  readonly eventType: string;
  readonly format: "json" | "multipart";
  readonly payload: Record<string, unknown>;
  readonly formParams?: Record<string, string>;
}

export function bareAddress(raw: string): string {
  return (/<([^<>]+)>/.exec(raw)?.[1] ?? raw).trim().toLowerCase();
}

export function messageIdFor(id: string, sender: string): string {
  return `<${id}@${bareAddress(sender).split("@")[1] || "mail.example.test"}>`;
}

export function inboundMailHeaders(mail: InboundMail): Record<string, string> {
  return {
    from: `${mail.fromName} <${mail.fromEmail}>`,
    to: mail.to,
    subject: mail.subject,
    date: new Date(mail.atMs).toUTCString(),
    "message-id": mail.messageId,
    ...(mail.inReplyTo ? { "in-reply-to": mail.inReplyTo } : {}),
    ...(mail.references?.length ? { references: mail.references.join(" ") } : {}),
    "mime-version": "1.0",
    ...Object.fromEntries(Object.entries(mail.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])),
  };
}

export function resendReceivedSummary(mail: InboundMail): Record<string, unknown> {
  return {
    created_at: new Date(mail.atMs).toISOString(),
    from: mail.fromEmail,
    to: [mail.to],
    cc: [],
    bcc: [],
    received_for: [mail.to],
    message_id: mail.messageId,
    subject: mail.subject,
    attachments: [],
  };
}

export function inboundMailWebhook(
  provider: "resend" | "sendgrid" | "postmark",
  mail: InboundMail,
): InboundMailWebhook {
  const headers = inboundMailHeaders(mail);
  if (provider === "postmark") {
    return {
      eventType: "inbound",
      format: "json",
      payload: {
        FromName: mail.fromName,
        MessageStream: "inbound",
        From: mail.fromEmail,
        FromFull: { Email: mail.fromEmail, Name: mail.fromName, MailboxHash: "" },
        To: mail.to,
        ToFull: [{ Email: mail.to, Name: "", MailboxHash: "" }],
        Cc: "",
        CcFull: [],
        Bcc: "",
        BccFull: [],
        OriginalRecipient: mail.to,
        Subject: mail.subject,
        MessageID: mail.id,
        ReplyTo: "",
        MailboxHash: "",
        Date: headers.date,
        TextBody: mail.text,
        HtmlBody: "",
        StrippedTextReply: mail.text,
        Tag: "",
        Headers: Object.entries(headers).map(([Name, Value]) => ({ Name, Value })),
        Attachments: [],
      },
    };
  }
  if (provider === "sendgrid") {
    const formParams = {
      headers: Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join("\n"),
      dkim: `{@${mail.fromEmail.split("@")[1] ?? "example.test"} : pass}`,
      to: mail.to,
      text: mail.text,
      from: headers.from!,
      sender_ip: "192.0.2.25",
      envelope: JSON.stringify({ to: [mail.to], from: mail.fromEmail }),
      attachments: "0",
      subject: mail.subject,
      charsets: JSON.stringify({ to: "UTF-8", from: "UTF-8", subject: "UTF-8", text: "utf-8" }),
      SPF: "pass",
    };
    return { eventType: "inbound", format: "multipart", payload: { ...formParams }, formParams };
  }
  return {
    eventType: "email.received",
    format: "json",
    payload: {
      type: "email.received",
      created_at: new Date(mail.atMs).toISOString(),
      data: { email_id: mail.id, ...resendReceivedSummary(mail) },
    },
  };
}
