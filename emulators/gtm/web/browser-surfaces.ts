import { createHash } from "node:crypto";

export type BrowserScenario = "positive" | "negative" | "stop" | "bounce" | "silent" | "timeout" | "takeover" | "reject";
export type AccountState = "ready" | "expired" | "challenge" | "locked" | "throttled";

export type BrowserAction = {
  id: string;
  productId: string;
  accountId: string;
  channel: string;
  kind: string;
  target: string;
  body: string;
  subject?: string;
  amountCents?: number;
  scenario?: BrowserScenario;
};

export type BrowserReply = { id: string; actionId: string; body: string; from: string };
export type Creative = { mediaType: "image/png" | "video/webm"; data: string };
export type BrowserOutcome = {
  state: "confirmed" | "rejected" | "uncertain" | "takeover";
  receipt?: string;
  text: string;
  replayed: boolean;
  metrics?: { spentCents: number; impressions: number; clicks: number };
  artifact?: Creative;
};

export const story = 'spec/engine/index.md, "Story: Rehearse a channel in the browser"';
export const scenarios: readonly BrowserScenario[] = ["silent", "positive", "negative", "stop", "bounce", "timeout", "takeover", "reject"];
export const accountStates: readonly AccountState[] = ["ready", "expired", "challenge", "locked", "throttled"];

type Surface = { label: string; url: string; instructions: string };
const email = "https://mail.google.com/mail/#drafts";
const assistant = "https://chatgpt.com/";
const checkpoint = "Check the audience, geography, creative, account, currency, campaign lifetime cap and stop date. Leave the campaign paused until a person approves spend.";
const surface = (label: string, url: string, instructions: string): Surface => ({ label, url, instructions });

export const surfaces = new Map<string, Surface>([
  ["email", surface("Gmail", email, "Verify the sending account, recipient and exact subject in Drafts. Check the suppression list and opt-out footer.")],
  ["linkedin", surface("LinkedIn", "https://www.linkedin.com/feed/", "Use LinkedIn yourself. Check the relationship and write a personal note only where invited.")],
  ["x", surface("X", "https://x.com/home", "Use X yourself. Check the original thread and avoid unsolicited messages and repeated copy.")],
  ["instagram", surface("Instagram", "https://www.instagram.com/", "Confirm the account, asset rights, caption, alt text, disclosures and comment context.")],
  ["facebook", surface("Facebook", "https://www.facebook.com/", "Confirm the page identity and group promotion rules. Review the audience before publishing.")],
  ["threads", surface("Threads", "https://www.threads.com/", "Read the conversation, check attribution and respond in your own voice.")],
  ["bluesky", surface("Bluesky", "https://bsky.app/", "Check the handle, language, alt text, content labels and thread context.")],
  ["tiktok", surface("TikTok", "https://www.tiktok.com/studio", "Review video rights, music, captions, audience, disclosures and AI labeling in Studio.")],
  ["youtube", surface("YouTube Studio", "https://studio.youtube.com/", "Review title, thumbnail, captions, permissions and audience. Preview as private first.")],
  ["reddit", surface("Reddit", "https://www.reddit.com/", "Read the community rules and original thread. Disclose any affiliation and respect moderator decisions.")],
  ["discord", surface("Discord", "https://discord.com/channels/@me", "Check server permissions. Use only an invited channel and respect moderator decisions.")],
  ["slack", surface("Slack", "https://app.slack.com/", "Confirm the workspace, designated channel, discussion context and member permission.")],
  ["whatsapp", surface("WhatsApp", "https://web.whatsapp.com/", "Verify the recipient and explicit opt-in for this use. Stop on any unsubscribe or objection.")],
  ["telegram", surface("Telegram", "https://web.telegram.org/", "Confirm channel ownership or member permission and check the conversation before responding.")],
  ["sms", surface("Google Messages", "https://messages.google.com/web/", "Verify the paired device, local time and documented SMS opt-in. Check STOP status.")],
  ["pinterest", surface("Pinterest", "https://www.pinterest.com/", "Check board ownership, asset attribution, accessibility text and destination.")],
  ["mastodon", surface("Mastodon", "https://joinmastodon.org/servers", "Use your own instance. Check its rules and choose the intended visibility before sharing.")],
  ["github", surface("GitHub", "https://github.com/notifications", "Use the relevant project discussion only with maintainer permission. Include reproducible evidence.")],
  ["producthunt", surface("Product Hunt", "https://www.producthunt.com/", "Check launch ownership, maker attribution, positioning and schedule. Avoid requests for votes.")],
  ["hackernews", surface("Hacker News", "https://news.ycombinator.com/newsguidelines.html", "Read the guidelines only. Never post generated content or automate interaction on Hacker News.")],
  ["newsletter", surface("Newsletter", "https://substack.com/", "Verify the subscription audience and unsubscribe flow. Preview subject, body and sponsor disclosures.")],
  ["podcast", surface("Podcast pitch", email, "Review one relevant episode and confirm guest criteria, fit, host address and a specific pitch.")],
  ["press", surface("Press pitch", email, "Verify the writer’s beat, submission policy, evidence, pronouns and embargo terms.")],
  ["newswire", surface("PR Newswire", "https://www.prnewswire.com/", "Review factual claims, quotes, release date, distribution rights, regions and price. Obtain explicit purchase approval.")],
  ["directory", surface("Directory", "https://www.producthunt.com/", "Choose the approved directory in your campaign. Check for an existing listing and verify the canonical URL and fees.")],
  ["community", surface("Community", "https://www.meetup.com/", "Use the campaign’s approved community and obtain organizer permission before sharing.")],
  ["events", surface("Events", "https://www.eventbrite.com/", "Verify organizer identity, venue, dates, capacity, accessibility and consent for follow-up.")],
  ["partners", surface("Partnership", email, "Confirm the partner contact, mutual benefit, commercial terms and requested introduction.")],
  ["referral", surface("Referral", email, "Confirm opt-in and incentive disclosures. Check for duplicates and remove any unapproved reward claim.")],
  ["creators", surface("Creator brief", email, "Check commercial rights, releases, sponsorship disclosure, terms, audience fit and proof of work.")],
  ["vc", surface("Investor introduction", email, "Review the fund thesis, stage, check fit and relationship history. Confirm the founder approved this specific introduction.")],
  ["sales", surface("Sales", email, "Check prior contact and objections, relevant need, permission, approved offer and next step.")],
  ["seo", surface("Search Console", "https://search.google.com/search-console", "Select the verified property. Inspect the canonical page, indexing, query impressions and clicks.")],
  ["aeo", surface("Answer visibility", assistant, "Use a clean conversation with a public query. Record the answer, cited sources, date and any factual errors.")],
  ["google-ads", surface("Google Ads", "https://ads.google.com/", checkpoint)],
  ["meta-ads", surface("Meta Ads", "https://adsmanager.facebook.com/", checkpoint)],
  ["linkedin-ads", surface("LinkedIn Campaign Manager", "https://www.linkedin.com/campaignmanager/", checkpoint)],
  ["tiktok-ads", surface("TikTok Ads", "https://ads.tiktok.com/", checkpoint)],
  ["x-ads", surface("X Ads", "https://ads.x.com/", checkpoint)],
  ["chatgpt", surface("ChatGPT", assistant, "Use a redacted brief and verify every claim and citation. Treat the response as a draft.")],
  ["image", surface("Image studio", assistant, "Use an approved visual brief. Review rights, disclosure, legibility, alt text and brand fit.")],
  ["video", surface("Video studio", "https://www.canva.com/videos/", "Preview scenes, captions and audio. Verify releases, accessible captions and commercial rights before export.")],
  ["research", surface("Search", "https://www.google.com/", "Search public sources. Save evidence URLs, observation dates and uncertainty. Avoid restricted or private data.")],
  ["crm", surface("CRM", "https://app.hubspot.com/", "Choose the correct workspace and canonical record. Check consent, owner, evidence and next action before updating.")],
  ["craigslist", surface("Craigslist", "https://www.craigslist.org/", "Read public listings only. Outbound actions are disabled.")],
]);

export const forms = new Map([
  ["research", ["Search", "Research topic", "Search terms"]],
  ["generate", ["Generate draft", "Audience", "Creative brief"]],
  ["message", ["Send message", "Recipient", "Message"]],
  ["post", ["Publish post", "Audience", "Post"]],
  ["reply", ["Send reply", "Conversation", "Reply"]],
  ["comment", ["Post comment", "Thread", "Comment"]],
  ["edit", ["Save changes", "Original receipt or action ID", "Replacement"]],
  ["archive", ["Archive", "Original receipt or action ID", "Reason"]],
  ["submit", ["Submit for review", "Destination", "Submission"]],
  ["ad", ["Run test ad", "Target audience", "Creative"]],
  ["record", ["Save record", "Record", "Notes"]],
]);

export function digest(values: readonly unknown[]): string {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

export function actionDigest(action: BrowserAction): string {
  return digest([action.id, action.productId, action.accountId, action.channel, action.kind, action.target, action.subject ?? "",
    action.body.replaceAll(/\r\n?/g, "\n"), action.amountCents ?? 0]);
}

export function validateAction(action: BrowserAction): string | undefined {
  if (!surfaces.has(action.channel) || !forms.has(action.kind)) return "Unknown channel or action";
  if (action.channel === "craigslist" && action.kind !== "research") return "Craigslist is read-only";
  if (action.channel === "hackernews" && action.kind !== "research") return "Hacker News is read-only";
  if (![action.id, action.productId, action.accountId, action.target].every(field =>
    typeof field === "string" && field.trim() && field.length <= 512 && !/[\p{Cc}\p{Cs}]/u.test(field))) return "Invalid identity or target";
  if (typeof action.body !== "string" || !action.body.trim() || action.body.length > 24000 || action.body.includes("\0") || /\p{Cs}/u.test(action.body)) return "Invalid action copy";
  if (action.subject !== undefined && (typeof action.subject !== "string" || action.subject.length > 512 || /[\p{Cc}\p{Cs}]/u.test(action.subject))) return "Invalid subject";
  if (action.scenario !== undefined && !scenarios.includes(action.scenario)) return "Unknown rehearsal scenario";
  const amount = action.amountCents ?? 0;
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > 9_000_000_000_000) return "Invalid amount in cents";
  if (action.kind === "ad" && (!action.channel.endsWith("-ads") || amount < 1)) return "An ad needs an advertising channel and a positive test budget";
  return undefined;
}
