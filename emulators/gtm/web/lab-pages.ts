import { readFileSync } from "node:fs";
import { escapeHtml as html } from "vibestack/emulate";
import { inboxFor, labStory, type Article, type Attachment, type Entry, type Packet, type Site } from "./lab-catalog.ts";
import { activeVersion, detailPath, graceCard } from "./lab-feed.ts";
import { eventCard, mailFolder } from "./lab-listings.ts";

export const labStyles = readFileSync(new URL("./lab.css", import.meta.url), "utf8");
const target = "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M12 12h.01";
const gauge = "M4 20V10 M10 20V4 M16 20v-7 M22 20H2";
const glyph = (path: string) => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>`;
export const bind = (action: string) => `data-story="${html(labStory)}" data-quint="${action}"`;
const button = (text: string, action = "labCommit") => `<button type="submit" ${bind(action)}>${html(text)}</button>`;
export const link = (path: string, text: string, action = "labCommit") =>
  `<a class="pill" href="${html(path)}" ${bind(action)}>${html(text)}</a>`;
export const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${html(value)}">`;

export function form(site: Site, route: string, label: string, action: string, fields = "") {
  return `<form method="post" action="/${site.id}/${route}">${fields}${button(label, action)}</form>`;
}

type PageBindings<T extends Entry> = {
  actions: Readonly<Record<string, string>>;
  documentPage: (title: string, content: string) => string;
  charged: (entry: T) => number;
  paid: (site: Site, kind: string) => boolean;
  billing: (site: Site) => boolean;
  outcome: (entry: T) => string;
  pinAlt: string;
};

export function createLabPages<T extends Entry>({
  documentPage, actions, charged, paid, billing, outcome, pinAlt,
}: PageBindings<T>) {
  function accessPage(site: Site, phase: string, refused = false) {
    const [title, prompt, step, label] = phase === "challenge"
      ? ["Second factor", "Approve on your second device.", "verify", "Approve test challenge"]
      : phase === "consent"
      ? ["App authorization", "Read and update records in this workspace.", "allow", "Allow local access"]
      : ["Sign in to the lab", "Continue as the studio. No password needed.", "login", "Use fixture account"];
    return documentPage(title, `<section class="narrow sheet" data-phase="${phase}"><p class="pill">${html(site.label)}</p>
      <h1>${title}</h1><p>${prompt}</p>${refused ? '<p role="alert">Access denied or expired. Start again.</p>' : ""}
      <div class="row">${form(site, "access/" + step, label, "labAccess")}
      ${phase === "out" ? link("/", "All sites", "labAccess") : form(site, "access/deny", "Deny", "labAccess")}</div></section>`);
  }

  function workspacePage(site: Site, entries: T[], content: string) {
    const root = "/" + site.id + "/";
    const inbox = site.operations.includes("reply") ? link(root + inboxFor(site), "Inbox") : "";
    const amount = entries.reduce((total, entry) => total + charged(entry), 0);
    const drafts = entries.filter(entry => entry.result.state === "draft").length;
    return documentPage(site.label, `<div class="${site.id}"><h1>${html(site.label)}</h1><nav aria-label="Workspace">
      ${link(root + site.home, "Home")}${inbox}${link(root + "activity", "Activity")}
      ${site.operations.includes("save") ? link(root + "saved", "Saved") : ""}
      ${site.section === "Mail" ? `<div class="toolbar"><a class="pill" id="compose-btn" gh="cm" role="button" href="${root}compose/draft" ${bind("labCommit")}>Compose</a>
        <div class="nav-pills">${link(root + "drafts", "Drafts (" + drafts + ")")} ${link(root + "sent", "Sent")}</div></div>` : ""}
      ${billing(site) ? link(root + "billing", "Billing", "labCharge") : ""}
      ${form(site, "access/expire", "Sign out", "labAccess")}</nav>
      <div class="layout"><section>${content}</section>
      <aside><h2>${glyph(target)}${html(site.title)}</h2>
      <p>${html(site.deliverables.join(" · "))}</p>
      ${site.metrics.length ? `<h3>${glyph(gauge)}Measures</h3><p class="row">${site.metrics.map(name => `<span class="pill">${html(name)}</span>`).join("")}</p>` : ""}
      <p class="row"><span class="pill" title="Recorded attempts">${entries.length} attempts</span><output aria-label="Net test spend">${amount} cents</output></p></aside></div></div>`);
  }

  function composeLink(site: Site, kind: string, target = "", label = actions[kind]) {
    return link("/" + site.id + "/compose/" + kind + (target ? "?target=" + encodeURIComponent(target) : ""), label);
  }
  function card(site: Site, item: Article, detail: boolean, entries: T[]) {
    const base = "/" + site.id + "/";
    const href = base + detailPath(site, item);
    const controls = site.operations.includes("comment") ? composeLink(site, "comment", item.id, "Comment") : "";
    const comments = entries.toReversed().filter(entry => entry.packet.kind === "comment" && entry.packet.target === item.id && entry.result.state === "confirmed")
      .map(entry => entry.packet.body);
    const asset = detail ? entries.find(entry => entry.packet.id === item.id)?.packet.asset : undefined;
    const player = asset?.type === "video/mp4" ? showAsset(site, asset) : "";
    if (site.operations.includes("save")) return graceCard(site, item, detail, entries, comments, player);
    const heading = `<h3><a id="title-${html(item.slug)}" href="${href}" ${bind("labCommit")}>${html(item.title)}</a></h3>`;
    const thread = detail ? [...item.comments, ...comments].map(body => `<blockquote>${html(body)}</blockquote>`).join("") : "";
    if (site.operations.includes("rsvp")) return eventCard(site, item, entries, detail, heading, thread + controls);
    const listing = site.id === "craigslist" ? ` data-site="craigslist" data-listing-id="${html(item.id)}"` : "";
    return `<article data-post-id="${html(item.id)}" class="item"${listing}>
      <p class="quiet">${html(item.author)}</p>${player || (item.image ? `<img alt="${html(item.title)}" src="${html(item.image)}">` : "")}
      ${heading}<p class="copy">${html(item.body)}</p>${thread}
      <div class="row">${controls}${site.id === "apollo" ? composeLink(site, "match", item.id) : ""}</div></article>`;
  }

  function searchForm(site: Site, query: string) {
    const name = site.id === "instagram" ? "Search input" : site.id === "facebook" ? "Search Facebook" : "Search";
    const attrs = `name="q" maxlength="100" placeholder="${html(site.prompt)}" ${bind("labCommit")}`;
    const endpoint = `action="/${site.id}/${site.home}"`;
    if (site.id === "research") {
      return `<form role="search" ${endpoint}><label>Search
        <textarea role="combobox" aria-expanded="false" rows="1" ${attrs}>${html(query)}</textarea></label>
        <input role="button" type="submit" value="Search" ${bind("labCommit")}></form>`;
    }
    if (site.id === "youtube") {
      return `<ytd-masthead role="banner"><yt-searchbox role="search">
        <form ${endpoint}><label>Search<input role="combobox" aria-expanded="false" type="text" value="${html(query)}" ${attrs}></label>
        ${button("Search")}</form></yt-searchbox></ytd-masthead>`;
    }
    const kind = site.id === "craigslist" ? 'type="text" role="searchbox"' : 'type="search"';
    return `<form role="search" ${endpoint}><label>${name}
      <input ${kind} value="${html(query)}" ${attrs}></label>${button("Search")}</form>`;
  }

  function feedPage(site: Site, articles: readonly Article[], entries: T[], search: string, detail: boolean) {
    const matching = articles.filter(row => [row.author, row.title, row.body].join(" ").toLowerCase().includes(search.toLowerCase()));
    const tools = site.operations.filter(name => !["research", "reply", "match", "comment", "like", "save", "rsvp", "edit", "archive"].includes(name));
    const cards = matching.map(item => card(site, item, detail, entries)).join("") || '<p role="status">No matching records</p>';
    const feed = site.id === "youtube" && !detail ? `<ytd-browse page-subtype="home"><ytd-rich-grid-renderer>${cards}</ytd-rich-grid-renderer></ytd-browse>` : cards;
    return `${searchForm(site, search)}
      <nav>${tools.map(name => composeLink(site, name)).join("")}</nav>
      <section role="feed" aria-label="${html(site.label)} feed">${feed}</section>`;
  }

  function showAsset(site: Site, file?: Attachment) {
    if (!file) return "";
    const root = "/" + site.id + "/media/";
    const media = file.type === "image/jpeg"
      ? `<img alt="${html(pinAlt)}" src="${root + file.hash}">`
      : `<video aria-label="Field Notes preview" preload="metadata" controls muted playsinline poster="${root + file.poster}" src="${root + file.hash}"></video>`;
    return `<figure class="attachment" data-digest="${file.hash}">${media}<figcaption>${html(file.name)} · ${file.bytes} bytes<br>
      <small>SHA-256 ${file.hash}</small></figcaption></figure>`;
  }

  function composePage(site: Site, kind: string, target: string, asset?: Attachment, prior?: ReturnType<typeof activeVersion>) {
    if (prior) {
      const fields = hidden("target", target) + hidden("version", prior.id) +
        `<label>${kind === "edit" ? "Replacement" : "Reason for archive"}<textarea name="body" required maxlength="5000" ${bind("labCommit")}>${kind === "edit" ? html(prior.body) : ""}</textarea></label>`;
      return `<article><h2>${kind === "edit" ? "Edit item" : "Archive item"}</h2><p>Current version</p>
        <blockquote>${html(prior.body)}</blockquote>${form(site, "review/" + kind, "Review fixture", "labCommit", fields)}</article>`;
    }
    const mail = site.section === "Mail";
    const heading = kind === "comment" ? (site.id === "instagram" ? "Add a comment…" : "Add a comment") :
      kind === "reply" ? "Reply" : kind === "message" || kind === "send" ? "Message" : site.prompt;
    const copy = "The workshop starts at 10 on Saturday." + (mail ? "\n\nField Notes\n100 Example Plaza, Brooklyn NY 11201\nReply STOP to opt out." : "");
    const title = mail || (kind === "post" && ["youtube", "pinterest"].includes(site.id));
    const options = kind === "message" ? ["positive", "stop", "negative", "bounce", "silent", "reject", "timeout"] :
      kind === "send" ? ["silent", "positive", "stop"] : ["silent", "timeout"];
    const field = kind === "match" ? `<p class="pill" title="No personal email or phone enrichment">1 credit</p>` :
      `<label>${html(heading)}<textarea name="body" ${mail ? 'aria-label="Message Body" role="textbox"' : ""} id="${site.id === "youtube" && kind === "comment" ? "comment-input" : "copy"}" maxlength="5000" required>${html(copy)}</textarea></label>`;
    const destination = mail ? `<label>To<input type="text" name="target" readonly value="${html(target)}" aria-label="To recipients"></label>`
      : hidden("target", target) + (target ? `<p class="pill" title="Destination">${html(target)}</p>` : "");
    const fields = `${destination}
      ${title ? `<label>${mail ? "Subject" : "Title"}<input name="${mail ? "subjectbox" : "subject"}" maxlength="100" value="Market workshop" required></label>` : ""}
      ${asset ? hidden("asset", asset.hash) + showAsset(site, asset) : ""}
      ${asset && site.id === "pinterest" ? `<p>Board 501 · Field Notes · ${html(pinAlt)}</p>` : ""}
      ${asset && site.id === "tiktok" ? `<p class="pill" title="Only the video goes to the creator inbox. Add the caption during creator review.">Video only</p>` : ""}
      ${kind === "send" ? `<p class="pill ok" title="One pilot email to an opted-in recipient">Opted in</p>` : ""}
      ${field}${paid(site, kind) ? '<label>Maximum USD cents<input name="amount" value="500" type="number" min="1" max="100000" required></label>' : ""}
      ${kind === "message" || kind === "send" || paid(site, kind) ? `<label>Test response<select name="scenario">
      ${options.map(name => "<option>" + name + "</option>").join("")}</select></label>` : ""}`;
    return `<article ${mail ? 'role="dialog" aria-label="New Message" id="compose-host"' : ""}><h2>${actions[kind]}</h2>${form(site, "review/" + kind, "Review fixture", "labCommit", fields)}</article>`;
  }

  function reviewPage(site: Site, packet: Packet) {
    const amount = packet.amountCents ?? 0;
    const key = hidden("id", packet.id);
    const name = packet.kind === "rsvp" || packet.kind === "like" || packet.kind === "save" ? packet.body : actions[packet.kind];
    return `<article><h2>Review · ${html(name)}</h2><p>${html(packet.target)} · ${html(packet.subject ?? "")}</p>
      ${showAsset(site, packet.asset)}<p class="copy">${html(packet.body)}</p>
      ${amount ? `<p class="pill warn" title="Test balance. No money moves.">${amount} USD cents</p>` : ""}
      <div class="row">${form(site, "commit", amount ? "Pay with test balance" : name, amount ? "labCharge" : "labCommit", key)}
      ${amount ? form(site, "decline", "Simulate decline", "labCharge", key) : ""}
      ${form(site, "cancel", "Cancel", "labCommit", key)}</div></article>`;
  }

  function resultPage(site: Site, entry: T, entries: T[]) {
    const { packet, result, refunded } = entry;
    const key = hidden("id", packet.id);
    const preview = result.preview ? (result.preview.startsWith("data:image/") ?
      `<img src="${html(result.preview)}" alt="Generated fixture">` : `<video controls src="${html(result.preview)}"></video>`) : "";
    const changeable = site.operations.includes("archive") && ["ad", "post", "record"].includes(packet.kind) && result.state === "confirmed";
    const current = changeable ? activeVersion(entries, packet.id) : undefined;
    const changes = current ? `<nav aria-label="Manage item">
      ${site.operations.includes("edit") ? composeLink(site, "edit", packet.id, "Edit item") : ""}
      ${composeLink(site, "archive", packet.id)}</nav>` : changeable ? "<p>Archived · history retained</p>" : "";
    return `<article data-id="${html(packet.id)}" data-state="${result.state}"><h2>${actions[packet.kind]}</h2>
      <p role="status">${refunded ? "Refunded" : result.state} · ${html(result.text)}</p><p class="copy">${html(packet.body)}</p>
      ${site.section === "Mail" ? `<p>${html(packet.subject ?? "")} · ${html(packet.target)}</p>${result.reply ? `<blockquote>${html(result.reply)}</blockquote>` : ""}` : ""}
      ${outcome(entry)}
      ${showAsset(site, packet.asset)}${preview}<output aria-label="Receipt">${html(result.receipt ?? "")}</output>
      ${result.metrics || result.spend || result.reel ? `<p>${html(JSON.stringify(result.metrics ?? result.spend ?? result.reel))}</p>` : ""}
      ${result.state === "pending" ? form(site, "finish", "Confirm creator publication", "labCommit", key) : ""}
      ${result.state === "uncertain" && packet.scenario === "timeout" ? form(site, "lookup", "Look up receipt", "labCommit", key) : ""}
      ${changes}
      ${charged(entry) ? form(site, "refund", "Refund test purchase", "labCharge", key) : ""}</article>`;
  }

  function inboxPage(site: Site, entries: T[], stopped: boolean) {
    const rows = entries.flatMap(entry => {
      const { packet, result } = entry;
      const messages = result.reply ? [`<article><p>${html(result.reply)}</p>
        ${packet.scenario === "positive" && !stopped ? composeLink(site, "reply", packet.target, "Reply") : ""}</article>`] : [];
      for (const row of result.comments ?? []) {
        messages.push(`<article data-comment="${html(row.key)}"><p>${html(row.text)}</p>
          ${row.canReply && !row.suppressed ? composeLink(site, "reply", row.key, "Reply to comment") : '<span class="pill bad">Replies closed</span>'}</article>`);
      }
      if (packet.kind === "reply" && result.state === "confirmed") messages.push(`<article class="outgoing" aria-label="${packet.comment ? "Public reply" : "Direct reply"}"><p>${html(packet.body)}</p></article>`);
      return messages;
    });
    return `<section class="chat" aria-label="Inbox"><h2>Inbox</h2>
      ${site.section === "Mail" ? mailFolder(site, "inbox", entries) : ""}
      <article><p>Maya · Can you share the workshop time?</p>${stopped ? '<span class="pill bad">Replies closed</span>' : composeLink(site, "reply", "", "Reply to Maya")}</article>${rows.join("")}</section>`;
  }

  return { accessPage, workspacePage, composeLink, feedPage, composePage, reviewPage, resultPage, inboxPage };
}
