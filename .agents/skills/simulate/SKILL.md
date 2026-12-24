---
name: simulate
description: "Rehearse outreach against an invented market with local copies of the go-to-market providers. Use to test a cold email, social, calling or booking campaign end to end over many days, to inject provider faults, to check a campaign for rule violations, or to add a go-to-market provider to emulators/gtm."
---

# Simulate a market

One market of invented companies and people sits behind every go-to-market
service. You search, follow, invite, email and book through the provider
APIs. Replies, bounces, STOP, accepted invitations and bookings arrive only
when you move the clock. The market records each breach of good outreach.

Every service listens on 127.0.0.1. Names are invented and domains end in
`.example`, `.test` or `.invalid`. A pass here shows that your code handles
the modeled behavior. It does not show that real people will answer or that a
live account has access.

## Start

One service on its own market, on the port you name:

    PORT=47834 pnpm gtm:provider apollo

Services started this way do not share people or a clock. To share them,
start the suite from this repository's root:

    node --import vibelang/register --input-type=module -e '
    import { startGtmSuite } from "./emulators/gtm/service.vibe";
    import { createMarket } from "./emulators/world/market.vibe";
    import { generateScenario } from "./emulators/world/scenario.vibe";
    const suite = await startGtmSuite(undefined, createMarket(generateScenario({ seed: 7, kind: "enterprise", companies: 24 })));
    console.log(suite.endpoints);
    process.once("SIGINT", () => { void suite.close(); });'

`kind` is `enterprise`, `marketplace`, `fundraising` or `jobs`. The same seed
and the same calls repeat a run. Without a market, services use a small fixture
market. In a test, call `startGtmService(name, 0, market)` for only the services
you need, and close each one. `test/market-journey.test.vibe` is the worked example.

## Services

| Service | Stands in for | Credential |
| --- | --- | --- |
| world | clock, faults, violations and truth | none |
| apollo | people and company search, enrichment | `x-api-key: sim-apollo-api-key` |
| enrichment | People Data Labs and a Clay table | `x-api-key: sim-pdl-api-key` |
| verifier | ZeroBounce and Hunter | `api_key=sim-zerobounce-api-key`, `sim-hunter-api-key` |
| mail | Gmail | `Bearer rehearsal-gmail/<address>` reads, `rehearsal-gmail-send/<address>` sends |
| instantly | Instantly v2 campaigns | `Bearer rehearsal-instantly` |
| smartlead | Smartlead campaigns | `api_key=rehearsal-smartlead` |
| booking | Calendly v2 | `Bearer rehearsal-calendly` |
| professional | LinkedIn invitations and messages | `Bearer rehearsal-linkedin` |
| social | X and other social APIs | `Bearer rehearsal-x`, others in `qa/gtm-contracts.mjs` |
| engagement | follow, connect, like and comment, with notifications | `Bearer engagement-fixture` |
| marketing | browser pages for sites without an API | none |
| discovery-pages | company, project and product directories | none |
| boards, community, outreach, page-reels, pinterest, threads | job boards, communities, forms, reels, pins, Threads | see `qa/gtm-contracts.mjs` |
| discord, telegram, reddit, discovery | chat, posts and events, in the suite | see `qa/gtm-market.mjs` |
| blooio, google, google-dns, mail-server, microsoft-graph | texts, Google, DNS, IMAP and SMTP, Outlook, started alone | see `qa/gtm-market.mjs` |

The last three rows keep their own fixtures. They hold no market person and
count toward no violation. Of these only `community` follows the market clock.
Upload and post times on YouTube, TikTok, X video, LinkedIn posts, Page Reels,
Pinterest and Threads use the real clock, because clients compare them with
their own. Ports and base URL variables
are in `emulators/manifest.json`; limits are in `qa/gtm-kit.json`.

## Clock, faults and violations

Send these to `world`. The provider services answer the clock, faults,
outcomes and violations routes too, never truth, the timeline or the inbox.
Bodies are JSON. An `Origin` or a cookie is refused.

| Route | Body or answer |
| --- | --- |
| `POST /__control/clock` | `{"advance_ms": 3600000}`; answers the events that happened |
| `POST /__control/faults` | `{"kind": "throttle", "fromMs", "toMs", "rate": 0.5, "channel": "email"}`; only `kind` is required and the fault lasts a day |
| `POST /__control/outcomes` | `{"to": "<person id or address>", "outcome": "positive"}` decides that person's next answer |
| `POST /__control/reset` | `{"seed": 8}`, `{"scenario": {...}}`, or `{}` to replay the same market |
| `GET /__control/violations` | each breach with its rule, account, person and time |
| `GET /__control/timeline` | everything that happened, in order |
| `GET /__control/inbox?account=` | one account's sent and received messages |
| `GET /__control/truth` | hidden personas and mailbox states, for the harness only |

Outcomes are `silent`, `positive`, `negative`, `stop` and `bounce`. Check the
status of every control call: a misspelled field answers 400 and sets nothing.

| Fault | What your code sees | What it should do |
| --- | --- | --- |
| throttle | 429 | wait, then retry |
| provider-down | 503 | wait, then retry |
| session-expired | 401 | stop until access is restored |
| lost-receipt | the connection drops after the message left | look the message up before sending again |
| slow-delivery | replies come hours later | keep waiting |
| bounce-storm | a delivery failure in the thread | never write to that address again |

The rules are `after-stop`, `after-bounce`, `duplicate-first-email`,
`second-person-same-company-within-48h`, `duplicate-invite`, `invite-cap`,
`send-cap`, `outside-hours`, `no-opt-out` and `unanswered-second-message`.
STOP covers every account and channel. An unanswered first email may be followed
once, in a new thread, after 14 days. Their definitions are in
`spec/index.md` under "Story: Rehearse a market".

## Rehearse a campaign

1. Find people through `apollo`, and check each address with `verifier`.
2. Send through the provider your product uses. Never pass `truth` to it.
3. Advance the clock in steps and read each inbox through its own account.
4. Finish with `GET /__control/violations`. A clean run answers an empty list.
5. Repeat on five seeds, then once for each fault.
6. Break a rule on purpose once, such as writing after STOP, and confirm it is
   recorded. An empty list means nothing if your sends never reached the market.

## Add a provider

1. Write `emulators/gtm/api/<name>-emulator.vibe` with
   `start<Name>Emulator(port = 0, market = createMarket(defaultScenario))`.
   Send every action through `market.touch` and read answers from
   `market.inbox`. A service that reaches no person takes no market. Map each refusal to the provider's own error.
2. Follow the provider's public documentation for paths, fields and errors.
   Say what you left out. Never call the provider.
3. Add it to `emulators/gtm/service.vibe`: `marketServices` and, when a
   product drives it, the suite and its `endpoints`.
4. Add its row to the `gtm` table in `emulators/manifest.mjs` with an unused
   port, and list its limits and sources in `qa/gtm-kit.json`.
5. Add a probe to `marketProbes` in `qa/gtm-market.mjs`: one refused
   credential, one accepted action and the readback.
6. Run `pnpm manifest`, `pnpm lint`, `pnpm gtm:test` and
   `pnpm exec vitest run test/gtm-contracts.test.mjs test/market-journey.test.vibe`.
