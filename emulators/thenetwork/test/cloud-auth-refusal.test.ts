import { afterEach, describe, expect, it } from "vitest";
import { startMockServices } from "../index.ts";
import { SimClock } from "../primitives.ts";
import { createElizaCloudTwin } from "../twins/services/eliza-cloud.ts";

describe("Eliza Cloud sign-in refusal handling", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it("returns access_denied without a code for trimmed and repeated decision fields on both servers", async () => {
    const clock = new SimClock(Date.UTC(2026, 10, 18, 15, 0, 0));
    const standalone = await createElizaCloudTwin({ clock });
    cleanups.push(() => standalone.stop());
    const mock = await startMockServices({ port: 0, clock });
    cleanups.push(() => mock.stop(true));

    const state = "5".repeat(64);
    for (const origin of [standalone.origin, mock.url]) {
      for (const decisions of [["deny"], [" DeNy\t"], ["approve", "deny"]]) {
        const body = new URLSearchParams({
          app: "ntwrk",
          realm: "canonical",
          state,
          challenge: "a".repeat(64),
        });
        for (const decision of decisions) {
          body.append("decision", decision);
        }
        const response = await fetch(`${origin}/network/sign-in`, {
          method: "POST",
          redirect: "manual",
          body,
        });
        expect(response.status).toBe(302);
        const callback = new URL(response.headers.get("location")!);
        expect(callback.origin + callback.pathname).toBe("https://ntwrk.party/api/auth/cloud/callback");
        expect(callback.searchParams.get("state")).toBe(state);
        expect(callback.searchParams.get("error")).toBe("access_denied");
        expect(callback.searchParams.has("code")).toBe(false);
      }
    }
  });
});
