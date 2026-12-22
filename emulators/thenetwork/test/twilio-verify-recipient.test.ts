import { afterEach, describe, expect, it } from "vitest";
import { buildMockServicesEnv, startMockServices, type MockServicesServer } from "../index.ts";
import { getLastTwilioOtp } from "../services/twilio.ts";
import { createTwilioVerifyTwin, type TwilioVerifyTwin } from "../twins/services/twilio-verify.ts";

describe("Twilio Verify recipient consistency", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it.each(["mounted", "standalone"] as const)(
    "rejects mismatched To against VerificationSid without consuming an attempt (%s)",
    async (mode) => {
      let serviceBase: string;
      let authHeader: string;
      let getOtp: (phone: string) => { code: string; attempts: number };

      if (mode === "standalone") {
        const twin: TwilioVerifyTwin = await createTwilioVerifyTwin();
        cleanups.push(() => twin.stop());
        serviceBase = `${twin.baseUrl}/v2/Services/${twin.serviceSid}`;
        authHeader = `Basic ${Buffer.from(`${twin.accountSid}:${twin.authToken}`).toString("base64")}`;
        getOtp = (phone) => {
          const rec = twin.latestVerification(phone)!;
          return { code: rec.code, attempts: rec.attempts };
        };
      } else {
        const mock: MockServicesServer = await startMockServices({ seed: 42 });
        cleanups.push(() => mock.stop(true));
        const env = buildMockServicesEnv(mock.url);
        serviceBase = `${env.TWILIO_VERIFY_BASE_URL}/v2/Services/${env.TWILIO_VERIFY_SERVICE_SID}`;
        authHeader = `Basic ${Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString("base64")}`;
        getOtp = (phone) => {
          const rec = getLastTwilioOtp(mock.registry.session("default"), phone)!;
          return { code: rec.code, attempts: rec.attempts };
        };
      }

      const headers = {
        authorization: authHeader,
        "content-type": "application/x-www-form-urlencoded",
      };
      const phone = "+12125550188";
      const wrongPhone = "+12125550187";

      const startRes = await fetch(`${serviceBase}/Verifications`, {
        method: "POST",
        headers,
        body: new URLSearchParams({ To: phone, Channel: "sms" }).toString(),
      });
      expect(startRes.status).toBe(201);
      const started = (await startRes.json()) as { sid: string };
      const otp = getOtp(phone);

      const mismatch = await fetch(`${serviceBase}/VerificationCheck`, {
        method: "POST",
        headers,
        body: new URLSearchParams({ VerificationSid: started.sid, To: wrongPhone, Code: otp.code }).toString(),
      });
      expect(mismatch.status).toBe(404);
      expect(await mismatch.json()).toMatchObject({ code: 20404 });
      expect(getOtp(phone).attempts).toBe(0);

      const match = await fetch(`${serviceBase}/VerificationCheck`, {
        method: "POST",
        headers,
        body: new URLSearchParams({ VerificationSid: started.sid, To: phone, Code: otp.code }).toString(),
      });
      expect(match.status).toBe(200);
      expect(await match.json()).toMatchObject({ status: "approved", valid: true, to: phone });
    },
  );
});
