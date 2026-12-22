import { afterEach, describe, expect, it } from "vitest";
import { SIGNATURE_HEADER, signBlooioPayload } from "../contracts/blooio.ts";
import { sha256Hex } from "../http-helpers.ts";
import { setBlooioDeferredDelivery, startMockServices, type MockServicesServer } from "../index.ts";
import { SimClock } from "../primitives.ts";
import { serveHttp, type HttpServer } from "../runtime/http.ts";
import { createBlooioTwin, type BlooioTwin } from "../twins/services/blooio.ts";

describe("Blooio signed delivery receipts", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  async function startWebhookReceiver() {
    const received: Array<{ headers: Record<string, string>; rawBody: string }> = [];
    const server: HttpServer = await serveHttp({
      hostname: "127.0.0.1",
      port: 0,
      fetch: async (req) => {
        const rawBody = await req.text();
        const headers: Record<string, string> = {};
        req.headers.forEach((value, key) => {
          headers[key.toLowerCase()] = value;
        });
        received.push({ headers, rawBody });
        return new Response("ok", { status: 200 });
      },
    });
    cleanups.push(() => server.stop(true));
    return { url: `${server.url}/webhooks/blooio`, received };
  }

  function expectValidSignature(secret: string, header: string | undefined, rawBody: string, expectedTsSec: number) {
    expect(header).toBe(signBlooioPayload(secret, rawBody, expectedTsSec));
  }

  it.each(["mounted", "standalone"] as const)(
    "emits 17-field signed outbound text receipts across status transitions (%s)",
    async (mode) => {
      const clock = new SimClock(Date.UTC(2026, 10, 18, 15, 0, 0));
      const webhookSecret = "synthetic-status-secret";
      const receiver = await startWebhookReceiver();

      let mock: MockServicesServer | undefined;
      let twin: BlooioTwin | undefined;
      let baseUrl: string;
      let apiKey: string;
      let from: string;

      if (mode === "standalone") {
        twin = await createBlooioTwin({ clock, webhookSecret });
        cleanups.push(() => twin!.stop());
        baseUrl = twin.baseUrl;
        apiKey = twin.apiKey;
        from = twin.defaultLine;
      } else {
        mock = await startMockServices({ seed: 42, clock });
        cleanups.push(() => mock!.stop(true));
        setBlooioDeferredDelivery(mock.registry.session("default"), true);
        const reg = await fetch(`${mock.url}/_mock/webhooks/register`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ service: "blooio", url: receiver.url, secret: webhookSecret }),
        });
        expect(reg.status).toBe(201);
        baseUrl = `${mock.url}/blooio/v4`;
        apiKey = "blooio_test_key";
        from = "+14155550100";
      }

      const to = "+12125550107";
      const sendRes = await fetch(`${baseUrl}/messages`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
          "idempotency-key": "tn:outbound-stop",
        },
        body: JSON.stringify({ to, text: "STOP" }),
      });
      expect(sendRes.status).toBe(201);
      const sendJson = (await sendRes.json()) as { data: { message_id: string; chat_id: string } };
      const messageId = sendJson.data.message_id;
      const chatId = sendJson.data.chat_id;
      expect(receiver.received).toHaveLength(0);

      for (const status of ["queued", "sent", "delivered"] as const) {
        if (twin) {
          await twin.advanceMessageStatus(messageId, status, { webhookUrl: receiver.url });
        } else {
          const advance = await fetch(`${mock!.url}/_mock/blooio/messages/${messageId}/status`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ status }),
          });
          expect(advance.ok).toBe(true);
        }

        expect(receiver.received).toHaveLength(1);
        const hook = receiver.received.shift()!;
        expectValidSignature(webhookSecret, hook.headers[SIGNATURE_HEADER], hook.rawBody, Math.floor(clock.now() / 1000));
        const parsed = JSON.parse(hook.rawBody) as {
          type: string;
          api_version: string;
          data: Record<string, unknown>;
        };
        expect(parsed).toMatchObject({
          type: `message.${status}`,
          api_version: "2026-10-01",
          data: {
            kind: status,
            status,
            message_id: messageId,
            chat_id: chatId,
            protocol: "imessage",
            direction: "outbound",
            text: "STOP",
            message_type: "text",
            sender: from,
            recipient: to,
            channel_id: "ch_1",
            channel_address: from,
            channel_type: "blooio",
            group: null,
            contact: {
              name: null,
              contact_id: `ct_${sha256Hex(to).slice(0, 16)}`,
              identifier: to,
            },
            reply_to_message_id: null,
            attachments: [],
          },
        });
        expect(Object.keys(parsed.data)).toHaveLength(17);
      }
    },
  );

  it("includes outbound text and direction on immediate mounted delivery webhooks", async () => {
    const clock = new SimClock(Date.UTC(2026, 10, 18, 16, 0, 0));
    const webhookSecret = "immediate-delivery-secret";
    const receiver = await startWebhookReceiver();
    const mock = await startMockServices({ seed: 42, clock });
    cleanups.push(() => mock.stop(true));

    const reg = await fetch(`${mock.url}/_mock/webhooks/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ service: "blooio", url: receiver.url, secret: webhookSecret }),
    });
    expect(reg.status).toBe(201);

    const sendRes = await fetch(`${mock.url}/blooio/v4/messages`, {
      method: "POST",
      headers: {
        authorization: "Bearer blooio_test_key",
        "content-type": "application/json",
      },
      body: JSON.stringify({ to: "+12125550101", text: "Hey, want to grab coffee?" }),
    });
    expect(sendRes.status).toBe(201);
    expect(receiver.received).toHaveLength(1);
    const hook = receiver.received.shift()!;
    expectValidSignature(webhookSecret, hook.headers[SIGNATURE_HEADER], hook.rawBody, Math.floor(clock.now() / 1000));
    const parsed = JSON.parse(hook.rawBody) as { type: string; data: Record<string, unknown> };
    expect(parsed.type).toBe("message.delivered");
    expect(parsed.data).toMatchObject({
      direction: "outbound",
      sender: "+14155550100",
      recipient: "+12125550101",
      text: "Hey, want to grab coffee?",
      status: "delivered",
      kind: "delivered",
    });
    expect(Object.keys(parsed.data)).toHaveLength(17);
  });
});
