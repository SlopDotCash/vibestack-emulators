import { afterEach, describe, expect, it } from "vitest";
import { buildMockServicesEnv, startMockServices } from "../index.ts";
import { SimClock } from "../primitives.ts";
import { createExternalRecsTwin } from "../twins/services/external-recs.ts";

describe("RentAHuman listing parity (401 auth, resolveCity, empty keyword misses)", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  const cityAliases: Array<[string, string]> = [
    ["nyc", "New York City"],
    ["sf", "San Francisco"],
    ["la", "Los Angeles"],
    ["chicago", "Chicago"],
    ["miami", "Miami"],
  ];

  it.each([
    ["mounted", "REST"],
    ["mounted", "MCP"],
    ["standalone", "REST"],
    ["standalone", "MCP"],
  ] as const)(
    "%s RentAHuman %s enforces REST auth, resolves city aliases, and returns empty on keyword miss",
    async (host, transport) => {
      const clock = new SimClock(Date.UTC(2026, 10, 18, 15, 0, 0));
      let origin: string;
      let apiKey: string;

      if (host === "mounted") {
        const mock = await startMockServices({ port: 0, clock, seed: 42 });
        cleanups.push(() => mock.stop(true));
        origin = mock.url;
        apiKey = buildMockServicesEnv(mock.url).RENTAHUMAN_API_KEY;
      } else {
        const twin = await createExternalRecsTwin({ clock });
        cleanups.push(() => twin.stop());
        origin = twin.server.origin;
        apiKey = buildMockServicesEnv(twin.server.origin).RENTAHUMAN_API_KEY;
      }

      const restUrl = `${origin}/ops/rentahuman/api/bounties`;
      const mcpUrl = `${origin}/ops/rentahuman/api/mcp`;

      if (transport === "REST") {
        const anon = await fetch(restUrl);
        expect(anon.status).toBe(401);
        expect(await anon.json()).toMatchObject({
          success: false,
          error: "Authentication required to list bounties",
        });

        const blankKey = await fetch(restUrl, { headers: { "x-api-key": "   " } });
        expect(blankKey.status).toBe(401);
      }

      const seenIds = new Set<string>();
      for (const [cityId, cityAlias] of cityAliases) {
        if (transport === "REST") {
          const hit = await fetch(`${restUrl}?city=${encodeURIComponent(cityAlias)}&limit=1`, {
            headers: { "x-api-key": apiKey },
          });
          expect(hit.status, cityId).toBe(200);
          const hitJson = (await hit.json()) as {
            bounties: Array<{ bountyId?: string; id?: string; city: string }>;
            total: number;
          };
          expect(hitJson.bounties, cityId).toHaveLength(1);
          expect(hitJson.bounties[0]!.city, cityId).toBe(cityId);
          seenIds.add(hitJson.bounties[0]!.bountyId ?? hitJson.bounties[0]!.id!);

          const miss = await fetch(
            `${restUrl}?city=${encodeURIComponent(cityAlias)}&keywords=absentgigtag`,
            { headers: { authorization: `Bearer ${apiKey}` } },
          );
          expect(miss.status, cityId).toBe(200);
          expect(await miss.json(), cityId).toMatchObject({ bounties: [], total: 0 });
        } else {
          const callMcp = async (args: Record<string, unknown>) => {
            const res = await fetch(mcpUrl, {
              method: "POST",
              headers: { "content-type": "application/json", "x-api-key": apiKey },
              body: JSON.stringify({
                jsonrpc: "2.0",
                id: `list-${cityId}`,
                method: "tools/call",
                params: { name: "list_bounties", arguments: args },
              }),
            });
            expect(res.status, cityId).toBe(200);
            const json = (await res.json()) as {
              result: {
                structuredContent: {
                  bounties: Array<{ bountyId?: string; id?: string; city: string }>;
                  total: number;
                  page: number;
                };
              };
            };
            return json.result.structuredContent;
          };

          const hit = await callMcp({ city: cityAlias, limit: 1 });
          expect(hit.bounties, cityId).toHaveLength(1);
          expect(hit.bounties[0]!.city, cityId).toBe(cityId);
          seenIds.add(hit.bounties[0]!.bountyId ?? hit.bounties[0]!.id!);

          const qualified = await callMcp({ city: `${cityId}, US`, limit: 1 });
          expect(qualified.bounties[0]?.city, cityId).toBe(cityId);

          const miss = await callMcp({ city: cityAlias, keywords: "absentgigtag" });
          expect(miss, cityId).toMatchObject({ bounties: [], total: 0 });
        }
      }

      expect(seenIds.size).toBe(cityAliases.length);
    },
  );
});
