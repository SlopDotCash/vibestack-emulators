import { afterEach, describe, expect, it } from "vitest";
import { startMockServices, type MockServicesServer } from "../index.ts";

describe("Device ADB platform guard", () => {
  const servers: MockServicesServer[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      await servers.pop()!.stop(true);
    }
  });

  it("refuses ADB actions for the iOS twin without changing its state", async () => {
    const mock = await startMockServices({ seed: 42 });
    servers.push(mock);

    const launch = (serial: string) =>
      fetch(`${mock.url}/wda/adb/${serial}/action`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "launch_app", packageName: "example.synthetic" }),
      });
    const iosTelemetry = () =>
      fetch(`${mock.url}/_mock/devices/telemetry?serial=IOS-TWIN-0001`).then((res) => res.json());

    const before = await iosTelemetry();
    const iosRes = await launch("IOS-TWIN-0001");
    expect(iosRes.status).toBe(404);
    expect(await iosRes.json()).toMatchObject({ error: "ADB device IOS-TWIN-0001 not found" });
    expect(await iosTelemetry()).toEqual(before);

    const androidRes = await launch("ANDROID-TWIN-0001");
    expect(androidRes.status).toBe(200);
  });
});
