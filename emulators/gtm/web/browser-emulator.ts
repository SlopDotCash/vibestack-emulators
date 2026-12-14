import { createFixtureServer } from "../../data/fixture-server.ts";
import type { ServerResponse } from "node:http";
import { escapeHtml as html, sendHtml, sendJson, type ParsedRequest } from "vibestack/emulate";
import {
  accountStates, actionDigest, digest, forms, scenarios, story, surfaces, validateAction,
  type AccountState, type BrowserAction, type BrowserOutcome, type BrowserReply,
} from "./browser-surfaces.ts";

type Delivery = {
  scope: string;
  channel: string;
  kind: string;
  id: string;
  hash: string;
  receipt: string;
  text: string;
  metrics?: BrowserOutcome["metrics"];
  revision: number;
  archived: boolean;
};

function newState() {
  return {
    accounts: new Map<string, AccountState>(),
    deliveries: new Map<string, Delivery>(),
    inboxes: new Map<string, BrowserReply[]>(),
    stopped: new Set<string>(),
  };
}

type State = ReturnType<typeof newState>;
const demoScope = digest(["demo", "operator"]);
const bind = `data-story="${html(story)}" data-quint="rehearse"`;
const page = (res: ServerResponse, status: number, content: string) => {
  sendHtml(res, status, `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>AutoGTM rehearsal</title>
  <meta name="viewport" content="width=device-width, initial-scale=1"><style>
  :root{--background:#f6f7fb;--card:#fff;--foreground:#191b30;--quiet:#62677e;--border:#e3e5ee;--primary:#5044d9;--accent:#eeedff}
  body{background:var(--background);color:var(--foreground);font:.9rem/1.5 ui-sans-serif,system-ui,sans-serif;margin:auto;max-width:48rem;padding:1.5rem}
  nav,form,article{background:var(--card);padding:1.5rem;border:1px solid var(--border);border-radius:1rem;margin-top:1rem}
  nav{display:flex;gap:.8rem;flex-wrap:wrap}label{display:block;margin-bottom:1rem;font-weight:600}button,input,textarea,select{box-sizing:border-box;font:inherit;padding:.55rem .75rem;width:100%;border:1px solid var(--border);border-radius:.6rem}
  textarea{min-height:10rem}button{background:var(--primary);border-color:var(--primary);color:#fff;font-weight:600;cursor:pointer}a{color:var(--primary)}p{overflow-wrap:anywhere;white-space:pre-wrap}
  header strong{font-size:1.25rem;letter-spacing:-.05em}.pill{display:inline-block;margin-left:.5rem;padding:.2rem .6rem;border-radius:2rem;background:var(--accent);color:var(--primary);font-size:.78rem;font-weight:600}
  </style></head><body><header><strong>AutoGTM</strong><span class="pill">Rehearsal</span></header><main ${bind}>${content}</main></body></html>`, {
    "cache-control": "no-store",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    "access-control-allow-origin": "http://127.0.0.1:" + String(res.socket?.localPort),
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin",
  });
};

function outcome(res: ServerResponse, state: BrowserOutcome["state"], text: string, delivery?: Delivery, replayed = false, status = 200) {
  const metrics = delivery?.metrics;
  const stats = metrics ? `<p data-spend="${metrics.spentCents}" data-clicks="${metrics.clicks}" data-impressions="${metrics.impressions}">${metrics.impressions} impressions · ${metrics.clicks} clicks · ${metrics.spentCents} cents</p>` : "";
  page(res, status, `<h1>${state}</h1><article role="status" data-state="${state}" data-hash="${delivery?.hash ?? ""}" data-replayed="${replayed}">
    <p data-text>${html(text)}</p><output aria-label="Receipt">${delivery?.receipt ?? ""}</output>${stats}</article>`);
}

function session(req: ParsedRequest, res: ServerResponse, state: State, key: string) {
  if (req.method === "POST") {
    const account = accountStates.find(value => value === req.params.status);
    if (!account) return outcome(res, "rejected", "Invalid account state", undefined, false, 400);
    state.accounts.set(key, account);
  }
  const current = state.accounts.get(key) ?? "ready";
  page(res, 200, `<h1>Test account</h1><p role="status">${current}</p><form method="post">
    <label>Session state<select name="status">${accountStates.map(value => `<option${value === current ? " selected" : ""}>${value}</option>`).join("")}</select></label>
    <button ${bind}>Update test account</button></form>`);
}

function inbox(res: ServerResponse, rows: BrowserReply[]) {
  const entries = rows.map(reply => `<article data-id="${html(reply.id)}" data-action="${html(reply.actionId)}">
    <h2>${html(reply.from)}</h2><p>${html(reply.body)}</p></article>`).join("");
  page(res, 200, `<h1>Inbox</h1><section aria-label="Responses">${entries || "<p>No responses yet.</p>"}</section>`);
}

function samples(channel: string, kind: string, fields: string[], scope: string) {
  const [submit, target, body] = fields;
  const demo = scope === demoScope;
  return `<h1>${html(surfaces.get(channel)?.label ?? "")} · ${submit}</h1>
    <form method="post" aria-label="Rehearsal" data-scope="${scope}" data-channel="${channel}" data-kind="${kind}">
      <label>Product<input name="productId" required value="${demo ? "demo" : ""}"></label>
      <label>Account<input name="accountId" required value="${demo ? "operator" : ""}"></label>
      <label>Action ID<input name="id" required></label>
      <label>${target}<input name="target" required></label>
      <label>Subject or title<input name="subject"></label>
      <label>${body}<textarea name="body" required></textarea></label>
      <label>Budget in cents<input name="amountCents" type="number" min="0" value="0"></label>
      <label>Test response<select name="scenario">${scenarios.map(value => `<option>${value}</option>`).join("")}</select></label>
      <button type="submit" ${bind}>${submit}</button>
    </form>`;
}

function parseAction(req: ParsedRequest, channel: string, kind: string): BrowserAction | undefined {
  const { productId, accountId, id, target, subject, body, amountCents, scenario: raw } = req.params;
  const scenario = scenarios.find(value => value === raw);
  if (typeof productId !== "string" || typeof accountId !== "string" || typeof id !== "string" ||
    typeof target !== "string" || typeof subject !== "string" || typeof body !== "string" ||
    typeof amountCents !== "string" || !/^\d+$/.test(amountCents) || !scenario) return;
  return { productId, accountId, id, channel, kind, target, subject, body, amountCents: Number(amountCents), scenario };
}

function testMetrics(action: BrowserAction) {
  const costs = new Map([["google-ads", 1650], ["meta-ads", 1150], ["x-ads", 1050], ["linkedin-ads", 2800], ["tiktok-ads", 850]]);
  const spentCents = action.amountCents ?? 0;
  const impressions = Math.floor(spentCents / (costs.get(action.channel) ?? 1500) * 1000);
  const clicks = Math.floor(impressions * (action.channel === "google-ads" ? 0.032 : 0.016));
  return { spentCents, impressions, clicks };
}

function resultText(action: BrowserAction) {
  const topic = action.target.slice(0, 120);
  switch (action.kind) {
    case "research": return `Synthetic lead for ${topic} · Example Manufacturing · Operations director · https://example.test/research/${action.channel}. Validate the buying trigger with an interview.`;
    case "generate": return action.channel === "image" || action.channel === "video"
      ? `Local ${action.channel} preview prepared for ${topic}. Check rights, disclosures and accessibility before publishing.`
      : `Draft for ${topic}\n${action.body.trim().slice(0, 240)}\nWhat would make a short pilot worth your time?`;
    case "ad": return "Test ad delivered to a synthetic audience";
    case "record": return "CRM activity saved";
    case "post": return "Post published to the test feed";
    case "reply": return "Reply added to the conversation";
    case "comment": return "Comment added to the thread";
    case "submit": return "Submission queued for editorial review";
    case "edit": return "Revision saved";
    case "archive": return "Archived";
    default: return "Message accepted into the test outbox";
  }
}

function responseBody(action: BrowserAction) {
  if (!["message", "post", "reply", "comment", "submit"].includes(action.kind)) return;
  switch (action.scenario) {
    case "stop": return "STOP. Please unsubscribe me and do not contact me again.";
    case "bounce": return "Delivery failed. 550 5.1.1 Recipient address rejected.";
    case "negative": return "No thanks, we are not interested. Please close this out.";
    case "positive":
      if (action.channel === "vc") return "Yes, this fits our thesis. Could you share the deck and meet next week?";
      if (action.channel === "press") return "Yes, I cover this beat. Could you share the original data and a spokesperson?";
      if (action.kind === "post") return "Sounds interesting. Can you show a practical example for a small team?";
      return "I am interested. Can we set up a short call next week?";
    case "silent":
    case "reject":
    case "takeover":
    case "timeout":
    case undefined: return;
  }
}

function perform(req: ParsedRequest, res: ServerResponse, state: State, channel: string, kind: string, scope: string) {
  const action = parseAction(req, channel, kind);
  if (!action || digest([action.productId, action.accountId]) !== scope) return outcome(res, "rejected", "Invalid test account", undefined, false, 400);
  const invalid = validateAction(action);
  if (invalid) return outcome(res, "rejected", invalid, undefined, false, 422);
  const key = digest([scope, action.id]);
  const hash = actionDigest(action);
  const prior = state.deliveries.get(key);
  if (prior) {
    if (prior.hash !== hash) return outcome(res, "rejected", "Action ID already used for different content", undefined, false, 409);
    return outcome(res, "confirmed", prior.text, prior, true);
  }
  const contact = digest([scope, channel, action.target.trim().toLowerCase()]);
  if (action.scenario === "takeover") return outcome(res, "takeover", "A person must verify the test account", undefined, false, 403);
  if (action.scenario === "reject") return outcome(res, "rejected", "Provider declined the request", undefined, false, 422);
  if (state.stopped.has(contact) && ["message", "reply"].includes(kind)) return outcome(res, "rejected", "Recipient unsubscribed", undefined, false, 403);
  if (state.deliveries.size >= 10_000) return outcome(res, "rejected", "Reset this rehearsal before adding more test data", undefined, false, 429);
  if (kind === "edit" || kind === "archive") {
    const current = state.deliveries.get(digest([scope, action.target])) ??
      [...state.deliveries.values()].find(item => item.scope === scope && item.receipt === action.target);
    if (!current || current.channel !== channel || current.archived || !["post", "ad", "record", "submit", "comment"].includes(current.kind)) {
      return outcome(res, "rejected", "No active item for this channel and account", undefined, false, 404);
    }
    current.revision += 1;
    current.archived = kind === "archive";
  }
  const delivery: Delivery = {
    scope, channel, kind, id: action.id, hash, receipt: `sim-${channel}-${hash.slice(0, 24)}`, text: resultText(action),
    ...(kind === "ad" ? { metrics: testMetrics(action) } : {}), revision: 1, archived: false,
  };
  state.deliveries.set(key, delivery);
  const body = responseBody(action);
  if (body) {
    const rows = state.inboxes.get(scope) ?? [];
    rows.push({ id: `reply-${delivery.receipt}`, actionId: action.id, from: action.target, body });
    state.inboxes.set(scope, rows);
    if (action.scenario === "stop" || action.scenario === "bounce") state.stopped.add(contact);
  }
  if (action.scenario === "timeout") {
    res.destroy();
    return;
  }
  outcome(res, "confirmed", delivery.text, delivery);
}

function serve(req: ParsedRequest, res: ServerResponse, state: State) {
  if (req.headers.host !== "127.0.0.1:" + String(res.socket?.localPort)) return outcome(res, "rejected", "Unknown rehearsal host", undefined, false, 403);
  if (req.pathname === "/health" && req.method === "GET") return sendJson(res, 200, { service: "autogtm-rehearsal", version: 1 });
  if (req.method !== "GET" && req.method !== "POST") return outcome(res, "rejected", "Invalid method", undefined, false, 405);
  if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return outcome(res, "rejected", "Local requests only", undefined, false, 403);
  if (req.pathname === "/" && req.method === "GET") {
    const navigation = [...surfaces].map(([id, info]) => {
      const kind = id.endsWith("-ads") ? "ad" : ["image", "video", "chatgpt"].includes(id) ? "generate" :
        ["research", "seo", "aeo", "craigslist", "hackernews"].includes(id) ? "research" : id === "crm" ? "record" :
        ["press", "directory", "newswire"].includes(id) ? "submit" : "message";
      return `<a href="/action/${id}/${kind}">${html(info.label)}</a>`;
    });
    return page(res, 200, `<h1>Channel lab</h1><a href="/inbox">Open inbox</a><nav>${navigation.join("")}</nav>`);
  }
  const scope = req.query.scope ?? demoScope;
  if (!/^[a-f0-9]{64}$/.test(scope)) return outcome(res, "rejected", "Invalid scope", undefined, false, 400);
  if (req.pathname === "/receipt" && req.method === "GET") {
    const found = state.deliveries.get(req.query.key);
    if (!found || found.scope !== scope) return outcome(res, "uncertain", "No matching receipt available", undefined, false, 404);
    if (found.hash !== req.query.hash) return outcome(res, "rejected", "Receipt belongs to different content", undefined, false, 409);
    return outcome(res, "confirmed", found.text, found, true);
  }
  if (req.pathname === "/inbox" && req.method === "GET") return inbox(res, state.inboxes.get(scope) ?? []);
  const [, route, channel, kind, ...extra] = req.pathname.split("/");
  const key = digest([scope, channel]);
  if (route === "session" && surfaces.has(channel) && !kind) return session(req, res, state, key);
  const fields = forms.get(kind);
  if (route !== "action" || !surfaces.has(channel) || !fields || extra.length) return outcome(res, "rejected", "Unknown workflow", undefined, false, 404);
  const status = state.accounts.get(key) ?? "ready";
  if (status === "throttled") {
    res.setHeader("Retry-After", "60");
    return outcome(res, "rejected", "Test account throttled", undefined, false, 429);
  }
  if (status !== "ready" || req.query.challenge === "1") {
    return outcome(res, "takeover", status === "expired" ? "Session expired" : "Account requires human verification", undefined, false, 403);
  }
  if (req.method === "GET") return page(res, 200, samples(channel, kind, fields, scope));
  perform(req, res, state, channel, kind, scope);
}

export function startBrowserEmulator(port = 0) {
  return createFixtureServer({
    options: { host: "127.0.0.1", port, maxBodyBytes: 256 * 1024, maxRequestLog: 1 },
    createInitial: newState,
    serializeState: state => ({
      deliveries: state.deliveries.size,
      replies: [...state.inboxes.values()].reduce((sum, rows) => sum + rows.length, 0),
      revisions: [...state.deliveries.values()].reduce((sum, item) => sum + item.revision - 1, 0),
      archived: [...state.deliveries.values()].filter(item => item.archived).length,
      spentCents: [...state.deliveries.values()].reduce((sum, item) => sum + (item.metrics?.spentCents ?? 0), 0),
    }),
    onRequest(req, res, ctx) {
      ctx.requests.clear();
      serve(req, res, ctx.getState(req.namespace));
    },
  });
}
