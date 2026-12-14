import { escapeHtml as html } from "vibestack/emulate";
import { labStory, type Article, type Entry, type Site } from "./lab-catalog.ts";

const examples = new Map<string, [string, string, string]>([
  ["email", ["Mira Demo", "Saturday market pilot", "Can you share a walk sample and confirm the workshop time? Please reply to this thread."]],
  ["press", ["River Desk", "Neighborhood stories this week", "Our local culture desk is looking for verifiable reporting on markets. Can you provide a spokesperson and the sample recording?"]],
  ["podcast", ["Morning Studio", "Guest availability for episode 18", "We record on Fridays. Send the host a one-paragraph episode proposal and a link to your work."]],
  ["partners", ["Fulton Arts", "Joint workshop proposal", "Our venue can host a small listening group. Please explain what each partner would provide."]],
  ["referral", ["Jules", "Requested NYC invitation", "I am an adult in New York and would like to hear about the gathering. Please ask first before any introduction."]],
  ["creators", ["Studio South", "Original audio licensing", "Please confirm usage duration, credit, compensation and disclosure before sharing a cut."]],
  ["vc", ["North Pier Ventures", "Requested seed update", "We invest in local discovery tools. Is the reviewed deck ready for the partner meeting?"]],
  ["sales", ["Field Operations", "Deployment evaluation", "We need a pilot plan for a managed phone fleet. What can our test team verify in the first week?"]],
  ["linkedin", ["Morgan Avery", "Planning an enterprise field pilot", "How do your teams measure setup time and app compatibility across a test fleet?"]],
  ["x", ["Studio Bench", "A reproducible mobile demo", "A clean build, one useful task and an honest result. What should a short phone demo show?"]],
  ["threads", ["Market Journal", "Recording before opening time", "Saturday starts with bakery trays and handcarts. I would love to hear a preview before the walk."]],
  ["bluesky", ["Local Signals", "Open audio walks", "Has anyone published an accessible transcript alongside a neighborhood sound walk?"]],
  ["tiktok", ["Daybreak Studio", "Walk through a market in 15 seconds", "A vertical cut needs captions and a clear opening shot. The final caption stays with the creator."]],
  ["pinterest", ["Demo Studio", "Studio inspiration board", "Board 501 · Original cover designs for neighborhood walking guides. Include an accessible image description."]],
  ["mastodon", ["Local Arts", "Community calendar thread", "This instance welcomes local event notices in the calendar thread. Please include access details."]],
  ["reddit", ["Workshop moderators", "Weekly feedback thread", "Share one specific question and disclose your involvement. Read the community rules before replying."]],
  ["discord", ["Build room", "First Android build", "The emulator booted after a clean checkout. Can anyone independently reproduce the build and share the result here?"]],
  ["slack", ["Venue team", "Workshop run of show", "Please confirm the meeting point in this thread. The #community channel is reserved for invited participants."]],
  ["whatsapp", ["Maya Ortiz", "Opted-in workshop updates", "Could you send the requested meeting time in this conversation? No group forwards, please."]],
  ["telegram", ["Market bulletin", "Weekend program", "Subscribers asked for one weekly digest with the route, start time and accessibility information."]],
  ["sms", ["Maya Ortiz", "Text reminders", "Please text the start time for this booking. Reply STOP to turn off further reminders."]],
  ["github", ["Build maintainer", "First build on an emulator", "Issue 42 · Try the documented starter project on a clean checkout. Attach a minimal build log and note any missing setup steps."]],
  ["producthunt", ["Launch team", "Field Notes preview", "A neighborhood guide you listen to. Review the tagline, gallery and maker introduction before submitting a launch."]],
  ["newsletter", ["Market Letter", "Issue 12 · At the bakery", "Subscribers will receive a three-minute preview, transcript and an invitation to the workshop."]],
  ["newswire", ["Editorial desk", "Arts release awaiting review", "Check the announcement date, attribution, quote approvals and distribution fee. Checkout uses a test balance."]],
  ["directory", ["Local listings", "Audio guide listing", "Field Notes · Brooklyn and Queens · Cultural experiences. Check for a duplicate before submitting an update."]],
  ["community", ["Neighborhood hosts", "Queens listening club", "A small, accessible listening session for adults. Registration is by request. Bring headphones."]],
  ["events", ["Studio events", "Saturday market walk", "An invitation-only listening walk for adults in Brooklyn. Four places remain. Confirm your own participation."]],
  ["hackernews", ["Community guidelines", "Show HN submission guidelines", "Read the submission guidelines before sharing a demo. No automated participation."]],
  ["craigslist", ["Brooklyn summary", "Community listing totals", "Three venue listings this week. Aggregate counts only. Contact details and reply links are omitted."]],
  ["research", ["Market Association", "Field Notes venue pilot", "Independent venues can host a recorded tour of the stalls in their market. Reviewed example · field-notes.example/pilot"]],
  ["seo", ["Search Console", "URL inspection", "field-notes.example/pilot · Excluded by noindex · 0 search impressions. Verify the intended canonical and indexing policy."]],
  ["aeo", ["Answer sample", "Where can I try an audio walk?", "Field Notes offers a Brooklyn market audio walk. Source [1] field-notes.example/pilot. Check the citation before using this answer."]],
  ["chatgpt", ["New conversation", "Workshop announcement", "Use only the supplied brief. Draft a short invitation, list the supporting evidence and flag any uncertain claim."]],
  ["image", ["Studio projects", "Cover image for a market guide", "Square image · Field Notes · Original artwork. Check contrast, legibility and the product name before use."]],
  ["video", ["Studio projects", "Daybreak · Hear the city wake up", "Vertical video · Eight seconds · Captioned footage. Review the final frame before export."]],
  ["crm", ["Maya Ortiz", "Venue coordinator", "Brooklyn market · Requested a Saturday pilot · Next step is a call. No outreach permission outside this pilot."]],
  ["google-ads", ["Search campaign", "Brooklyn audio tours", "Paused · Search · USD · Exact match keywords. Review the landing page, location targeting and maximum spend."]],
  ["meta-ads", ["Ads Manager", "Workshop discovery", "Draft · Awareness · Brooklyn adults. Verify placements, attribution window, creative and lifetime budget."]],
  ["linkedin-ads", ["Campaign Manager", "Enterprise evaluation", "Paused · Website visits · Operations teams. Verify role targeting, company size, privacy notice and lead form."]],
  ["tiktok-ads", ["Ads Manager", "Vertical walk preview", "Draft · Video views · Adults only. Review the cut, music rights, safe area and maximum spend."]],
  ["x-ads", ["Ads workspace", "Promoted workshop notice", "Paused · Reach · New York. Verify the promoted post, audience and end date."]],
]);

export function workspaceExamples(site: Site): Article[] {
  const row = examples.get(site.id);
  if (!row) throw new Error("Missing fictional website content for " + site.id);
  const [author, title, body] = row;
  const records = [{ id: "workshop", slug: "workshop", author, title, body, image: "", comments: [] }];
  if (site.section === "Mail") records.push({
    id: "schedule", slug: "schedule", author: "Studio desk", title: "Review requested · " + site.label,
    body: "Please review the sender, approval and audience before continuing.", image: "", comments: [],
  });
  if (site.id === "community" || site.id === "events") records.push({
    id: "sunday", slug: "sunday", author: "Studio events", title: "Sunday transcript workshop",
    body: "A gathering for adults who requested an invitation. Review a new transcript with a small group.", image: "", comments: [],
  });
  return records;
}

const binding = `data-story="${html(labStory)}" data-quint="labCommit"`;
export function mailFolder(site: Site, bucket: "inbox" | "sent" | "drafts", entries: Entry[]) {
  const root = "/" + site.id + "/";
  const outgoing = bucket !== "inbox";
  const rows = entries.flatMap(({ packet, result }) => {
    if (bucket === "drafts" ? result.state !== "draft" : bucket === "sent"
      ? result.state !== "confirmed" || !["send", "reply", "message"].includes(packet.kind) : !result.reply) return [];
    return [{ id: packet.id, author: outgoing ? "Studio" : "Mira Demo", email: outgoing ? "studio@field-notes.example" : packet.target,
      subject: packet.subject ?? "Pilot", body: outgoing ? packet.body : result.reply ?? "",
      bounce: packet.scenario === "bounce" ? packet.target : "", route: "activity/" + packet.id }];
  });
  if (!outgoing) rows.push(...workspaceExamples(site).map(item => ({
    id: item.id, author: item.author, email: item.id === "workshop" ? "mira@market.example" : "editor@studio.example",
    subject: item.title, body: item.body, bounce: "", route: site.home + "/inbox/" + item.slug,
  })));
  const messages = rows.map(row => `<tr class="zA" role="row" data-legacy-thread-id="${html(row.id)}"${row.bounce ? ` data-ntwrk-bounce-to="${html(row.bounce)}"` : ""}>
    <td class="yW"><span email="${html(row.email)}">${html(row.author)}</span></td>
    <td><a href="${root + row.route}" ${binding}><span class="bog">${html(row.subject)}</span></a>
    <span class="y2"> - ${html(row.body.slice(0, 72))}</span></td><td class="xW"><span title="This session">Now</span></td></tr>`);
  return `<div class="mail-card"><table id="mail-rows" aria-label="${bucket} threads"><tbody>${messages.join("")}</tbody></table>
    ${messages.length ? "" : "<p>No conversations in this folder.</p>"}</div>`;
}

export function booking(entries: Entry[], target: string) {
  const latest = entries.find(entry => entry.packet.target === target && entry.packet.kind === "rsvp" && entry.result.state === "confirmed");
  return latest?.packet.body === "Reserve a place" ? "Cancel my place" : "Reserve a place";
}

export function eventCard(site: Site, item: Article, entries: Entry[], detail: boolean, heading: string, discussion: string) {
  const id = html(item.id);
  const saturday = item.id !== "sunday";
  const venue = site.id === "events" ? "Market Hall" : "Queens Studio";
  const street = site.id === "events" ? "100 Example Plaza" : "200 Example Way";
  const locality = site.id === "events" ? "Brooklyn" : "Queens";
  const day = saturday ? "2027-01-16" : "2027-01-17";
  const action = booking(entries, item.id);
  const registered = action === "Cancel my place";
  const schema = JSON.stringify({
    "@context": "https://schema.org", "@type": "Event", identifier: item.id, name: item.title, description: item.body,
    startDate: day + "T15:00:00.000Z", endDate: day + "T16:00:00.000Z",
    url: "https://events.example/" + site.id + "/" + item.slug, isAccessibleForFree: true,
    location: { "@type": "Place", name: venue, address: { "@type": "PostalAddress", streetAddress: street, addressLocality: locality } },
  }).replaceAll("<", "\\u003c");
  return `<article data-event-id="${id}" data-audience="adult" data-vetted-all-ages="false" data-post-id="${id}">
    <script type="application/ld+json">${schema}</script>${heading}
    <p class="meta">${venue} · ${street}, ${locality} · Free · Adults</p><time datetime="${day}T15:00:00Z">${day} at 10 a.m. ET</time>
    <p>${html(item.body)}</p><p class="meta">Guests registered · ${registered ? 9 : 8} of 12</p>${discussion}
    ${detail ? `<form method="post" action="/${site.id}/review/rsvp">
    <input type="hidden" name="target" value="${id}"><input type="hidden" name="body" value="${action}">
    <p class="pill${registered ? " ok" : ""}" title="Invited guest">${registered ? "Going" : "Not registered"}</p>
    <button type="submit" ${binding}>${action}</button></form>` : ""}</article>`;
}
