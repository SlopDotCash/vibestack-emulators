import { afterEach, describe, expect, it } from "vitest";
import { startMockServices } from "../index.ts";
import { SimClock } from "../primitives.ts";
import { createVenuesTwin } from "../twins/services/venues.ts";

describe("Yelp MCP venue question trailing punctuation", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it.each(["mounted", "standalone"] as const)(
    "keeps %s Yelp natural-language questions tied to the requested venue regardless of trailing punctuation",
    async (mode) => {
      const clock = new SimClock(Date.UTC(2026, 10, 18, 15, 0, 0));
      let url: string;
      let apiKey: string;
      let venueName: string;
      let expectedReviews: number;

      if (mode === "standalone") {
        const twin = await createVenuesTwin({ clock });
        cleanups.push(() => twin.stop());
        url = twin.yelpMcpUrl;
        apiKey = twin.yelpApiKey;
        venueName = "Bleecker Twin Espresso";
        expectedReviews = 342;
      } else {
        const mock = await startMockServices({ port: 0, clock, seed: 42 });
        cleanups.push(() => mock.stop(true));
        url = `${mock.url}/mcp/yelp`;
        apiKey = "twin-yelp-fusion-api-key";
        venueName = "Bleecker Roasters";
        expectedReviews = 412;
      }

      const ask = async (name: string, city: string, ending: string) => {
        const query = `Provide noise level, vegetarian/vegan/halal/gluten-free options, and whether ${name} in West Village, ${city} is a bar or alcohol-centric${ending}`;
        const response = await fetch(url, {
          method: "POST",
          headers: {
            authorization: `Bearer ${apiKey}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name: "yelp_agent", arguments: { natural_language_query: query } },
          }),
        });
        expect(response.status).toBe(200);
        return (await response.json()) as Record<string, unknown>;
      };

      expect.soft(await ask(`${venueName} Annex`, "nyc", "")).toMatchObject({ error: { code: -32602 } });
      expect.soft(await ask(venueName, "sf", "?")).toMatchObject({ error: { code: -32602 } });
      for (const ending of ["", ".", "?", "!"]) {
        expect.soft(await ask(venueName, "nyc", ending), `ending=${JSON.stringify(ending)}`).toMatchObject({
          result: { structuredContent: { reviewCount: expectedReviews } },
        });
      }
    },
  );
});
