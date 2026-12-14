import { readFileSync } from "node:fs";
import { Schema as S } from "effect";
import { surfaces, type BrowserAction } from "./browser-surfaces.ts";

export const labStory = 'spec/engine/index.md, "Story: Rehearse the plan offline"';
export const channelActions = {
  like: "Like", save: "Save", rsvp: "Reserve a place",
  edit: "Save changes", archive: "Archive item",
  post: "Publish post", clip: "Publish video", send: "Submit test email", reel: "Share Reel", comment: "Post comment", message: "Send message",
  reply: "Send reply", draft: "Save draft", submit: "Submit for review", ad: "Place test ad",
  record: "Save record", generate: "Generate preview", match: "Match person", research: "Search",
};
type ChannelAction = keyof typeof channelActions;
export type Site<Action extends string = string> = {
  id: string; label: string; home: string; title: string; prompt: string; section: string;
  operations: Action[]; deliverables: readonly string[]; metrics: readonly string[];
};
const words = S.NonEmptyString;
const feed = S.Struct({
  id: words, slug: words, author: words, title: words, body: words, image: words, comments: S.Array(words),
  info: S.optionalKey(S.Struct({
    byline: words, age: words, likes: S.Int, shares: S.optionalKey(S.Int), location: S.optionalKey(words),
    duration: S.optionalKey(words), views: S.optionalKey(words), category: S.optionalKey(words),
  })),
});
export type Article = typeof feed.Type;

export type Attachment = {
  hash: string; type: "video/mp4" | "image/jpeg"; bytes: number; name: string; poster: string;
};
type Comment = { key: string; text: string; canReply: boolean; suppressed: boolean };
export type Packet = BrowserAction & { asset?: Attachment; comment?: Comment };
export type Entry = {
  packet: Packet;
  result: {
    state: "draft" | "confirmed" | "pending" | "rejected" | "uncertain" | "takeover";
    text: string; receipt?: string; reply?: string; preview?: string; comments?: readonly Comment[];
    metrics?: object; reel?: object; spend?: object;
  };
  refunded: boolean;
};

const decode = S.decodeUnknownSync(S.Struct({ feeds: S.Record(words, S.Array(feed)) }));
export const grace = new Map(Object.entries(decode(JSON.parse(readFileSync(new URL("./grace.json", import.meta.url), "utf8"))).feeds));

const decodeReferences = S.decodeUnknownSync(S.Struct({
  date: words, revision: words, method: words,
  sites: S.Array(S.Struct({ id: words, url: words, status: S.Int, scope: words, elements: S.Array(words) })),
}));
export const publicElements = decodeReferences(JSON.parse(readFileSync(new URL("./public-elements.json", import.meta.url), "utf8")));
export function referenceFor(site: Site) {
  const key = site.section === "Mail" ? "gmail" : site.id === "research" ? "google" : site.id;
  return publicElements.sites.find(row => row.id === key);
}

type Assignment = Pick<Site, "title" | "deliverables" | "metrics">;
export function channelSites(briefs: ReadonlyMap<string, Assignment> = new Map()) {
  const sites = new Map<string, Site<ChannelAction>>();
  function add(section: string, id: string, home: string, prompt: string, ...operations: ChannelAction[]) {
    const brief = briefs.get(id);
    const label = surfaces.get(id)?.label ?? new Map([
      ["greenhouse", "Greenhouse"], ["lever", "Lever"], ["ashby", "Ashby"], ["apollo", "Apollo"],
    ]).get(id);
    if (!label || sites.has(id) || !operations.length) throw new Error("Unexpected lab surface " + id);
    if (operations.includes("record") || (operations.includes("post") && section !== "Social")) operations.push("edit", "archive");
    if (operations.includes("ad")) operations.push("archive");
    if (grace.has(id)) operations.push("like", "save");
    if (id === "events" || id === "community") operations.push("rsvp");
    sites.set(id, { id, label, home, prompt, section, operations,
      title: brief?.title ?? prompt, deliverables: brief?.deliverables ?? [], metrics: brief?.metrics ?? [] });
  }

  add("Mail", "email", "mail/u/0", "Subject", "draft", "message", "reply", "send");
  for (const channel of ["press", "podcast", "partners", "referral", "creators", "vc", "sales"]) {
    add("Mail", channel, "mail/u/0", "Subject", "draft", "message", "reply");
  }
  add("Social", "linkedin", "feed", "Start a post", "post", "comment", "message", "reply");
  add("Social", "x", "home", "What’s happening?", "post", "clip", "comment", "message", "reply");
  add("Social", "instagram", "feed", "Write a caption…", "post", "reel", "comment", "message", "reply");
  add("Social", "facebook", "home", "What’s on your mind?", "post", "reel", "comment", "message", "reply");
  add("Social", "threads", "following", "What’s new?", "post", "comment", "message", "reply");
  add("Social", "bluesky", "home", "What’s up?", "post", "comment", "message", "reply");
  add("Social", "tiktok", "studio", "Video description", "post", "comment", "message", "reply");
  add("Social", "youtube", "channel/studio", "Description", "post", "comment", "reply");
  add("Social", "pinterest", "pin-creation-tool", "Pin description", "post", "comment", "message", "reply");
  add("Social", "mastodon", "home", "What’s on your mind?", "post", "comment", "message", "reply");
  add("Groups", "reddit", "r/fieldnotes", "Post body", "post", "comment", "message", "reply");
  add("Groups", "discord", "channels/studio/workshops", "Message #workshops", "message", "reply");
  add("Groups", "slack", "client/studio/community", "Message #community", "message", "reply");
  add("Groups", "whatsapp", "chats", "Type a message", "message", "reply");
  add("Groups", "telegram", "a", "Broadcast a message", "post", "message", "reply");
  add("Groups", "sms", "web/conversations", "Text message", "message", "reply");
  add("Groups", "github", "studio/field-notes/discussions", "Write a comment", "comment", "reply", "post");
  add("Publishing", "producthunt", "posts/new", "Tagline", "submit", "comment", "reply");
  add("Publishing", "newsletter", "publish/posts", "Newsletter body", "post", "comment", "reply");
  add("Publishing", "newswire", "releases", "Release text", "submit");
  add("Publishing", "directory", "listings", "Listing description", "submit");
  add("Publishing", "community", "workshops/events", "Event details", "submit", "comment", "reply");
  add("Publishing", "events", "manage/events", "Event overview", "submit", "message", "reply");
  add("Research", "hackernews", "newsguidelines.html", "Submission guidelines", "research");
  add("Research", "craigslist", "search", "Aggregate listings", "research");
  add("Research", "research", "search", "Search the web", "research");
  add("Research", "seo", "search-console", "Inspect a URL", "research");
  add("Research", "aeo", "answers", "Ask a question", "research");
  add("Research", "apollo", "people", "Search people", "research", "match");
  for (const id of ["greenhouse", "lever", "ashby"]) add("Research", id, "example/jobs", "Search open roles", "research");
  add("Creative", "chatgpt", "chat", "Ask anything", "generate");
  add("Creative", "image", "images", "Describe an image", "generate");
  add("Creative", "video", "videos", "Describe your video", "generate");
  add("Records", "crm", "contacts", "Notes", "record");
  add("Ads", "google-ads", "aw/campaigns", "Search ad description", "ad");
  add("Ads", "meta-ads", "adsmanager/manage/campaigns", "Primary text", "ad");
  add("Ads", "linkedin-ads", "campaignmanager", "Introductory text", "ad");
  add("Ads", "tiktok-ads", "i18n/campaign", "Ad text", "ad");
  add("Ads", "x-ads", "campaigns", "Promoted post", "ad");
  return sites;
}

export function inboxFor(site: Site) {
  switch (site.id) {
    case "instagram": return "direct/inbox";
    case "facebook": return "messages";
    case "youtube": return "channel/comments";
    case "linkedin": return "messaging";
    case "x": return "messages";
    default: return site.section === "Mail" ? "mail/u/0/inbox" : "inbox";
  }
}
