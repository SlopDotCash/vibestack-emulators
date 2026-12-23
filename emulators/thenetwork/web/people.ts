// spec/index.md, "Story: Rehearse a market"
import { parseFormBody, type ServiceContext, type ServiceResult } from "../http-helpers.ts";
import { getLayer2State, type WebSessionRecord } from "../seeds/index.ts";
import { onCitizenOutboundTouch, resolveCitizen } from "../services/citizens.ts";
import {
  GUEST_LINKEDIN_HANDLE,
  invitationsBetween,
  refuseInvitation,
  syncWorldInvitations,
  withdrawInvitation,
} from "../services/linkedin-invitations.ts";
import { followersOf, hasLiked, isFollowing, setFollow, setLike } from "../services/social-engagement.ts";
import type { WorldSocialPost } from "../world/index.ts";
import { escapeHtml, htmlResponse, redirectResponse, renderPage } from "./layout.ts";

type Network = "linkedin" | "x";

export interface NetworkPage {
  readonly network: Network;
  readonly session: WebSessionRecord | null;
  readonly navLinks: ReadonlyArray<{ href: string; label: string }>;
}

const BRANDS: Record<Network, string> = { linkedin: "LinkedIn Twin", x: "X Twin" };
const GUESTS: Record<Network, string> = { linkedin: GUEST_LINKEDIN_HANDLE, x: "ntwrk_bot" };

const profilePath = (network: Network, handle: string): string =>
  network === "x" ? `/web/x/u/${encodeURIComponent(handle)}` : `/web/linkedin/in/${encodeURIComponent(handle)}`;

const postPath = (network: Network, id: string): string =>
  network === "x" ? `/web/x/post/${encodeURIComponent(id)}` : `/web/linkedin/posts/${encodeURIComponent(id)}`;

export function viewerOf(page: Pick<NetworkPage, "network" | "session">): string {
  return (page.session?.handle ?? GUESTS[page.network]).toLowerCase();
}

function toggleForm(action: string, verb: string, label: string, name: string): string {
  return `<form method="POST" action="${escapeHtml(action)}" aria-label="${escapeHtml(`${label} ${name}`)}">
    <button type="submit" data-action="${verb}">${escapeHtml(label)}</button>
  </form>`;
}

export function followControl(ctx: ServiceContext, page: NetworkPage, handle: string, name: string): string {
  const following = isFollowing(ctx, page.network, viewerOf(page), handle);
  const base = profilePath(page.network, handle);
  return following
    ? `<p class="badge">Following</p>${toggleForm(`${base}/unfollow`, "unfollow", "Unfollow", name)}`
    : toggleForm(`${base}/follow`, "follow", "Follow", name);
}

export function likeControl(ctx: ServiceContext, page: NetworkPage, postId: string, author: string): string {
  const liked = hasLiked(ctx, page.network, viewerOf(page), postId);
  const base = postPath(page.network, postId);
  return liked
    ? toggleForm(`${base}/unlike`, "unlike", "Unlike", `post by ${author}`)
    : toggleForm(`${base}/like`, "like", "Like", `post by ${author}`);
}

function postCards(ctx: ServiceContext, page: NetworkPage, posts: readonly WorldSocialPost[]): string {
  return posts
    .map((p) => {
      const likes = ctx.state.socialPosts.get(p.id)?.likes ?? p.likes;
      const thread = page.network === "x" ? ` · <a href="${escapeHtml(postPath("x", p.id))}">Open thread</a>` : "";
      return `<article data-post-id="${escapeHtml(p.id)}">
        <p class="meta"><a href="${escapeHtml(profilePath(page.network, p.authorHandle))}">${escapeHtml(p.authorName)}</a> · ${escapeHtml(p.authorHeadline)}${thread}</p>
        <p>${escapeHtml(p.text)}</p>
        <p class="meta"><span data-likes="${likes}">${likes} likes</span></p>
        ${likeControl(ctx, page, p.id, p.authorName)}
      </article>`;
    })
    .join("\n");
}

function pageResult(
  page: NetworkPage,
  title: string,
  body: string,
  opts: { readonly status?: number; readonly statusBanner?: string; readonly alertBanner?: string } = {},
): ServiceResult {
  const { status = 200, ...banners } = opts;
  return {
    service: page.network,
    response: htmlResponse(
      renderPage({ title, brand: BRANDS[page.network], navLinks: page.navLinks, session: page.session, body, ...banners }),
      status,
    ),
  };
}

export async function handleNetworkEngagement(
  ctx: ServiceContext,
  req: Request,
  path: string,
  page: NetworkPage,
): Promise<ServiceResult | null> {
  const { network } = page;
  const viewer = viewerOf(page);
  const population = ctx.state.livingWorld.getPopulation();

  if (req.method === "GET" && path === `/web/${network}/followers`) {
    const cards = followersOf(ctx, network, viewer)
      .map((f) => {
        const person = population.resolveByAnyIdentifier(f.followerHandle);
        return `<article data-follower="${escapeHtml(f.followerHandle)}">
          <h2><a href="${escapeHtml(profilePath(network, f.followerHandle))}">${escapeHtml(person?.name ?? f.followerHandle)}</a></h2>
          <p class="meta">@${escapeHtml(f.followerHandle)}</p>
          ${followControl(ctx, page, f.followerHandle, person?.name ?? f.followerHandle)}
        </article>`;
      })
      .join("\n");
    return pageResult(page, "Followers", `<h1>Followers</h1><section aria-label="Followers">${cards || "<p>No followers yet.</p>"}</section>`);
  }

  if (req.method === "GET" && path === "/web/linkedin/feed" && network === "linkedin") {
    const posts = ctx.state.livingWorld.isEnabled() ? population.projectPosts("linkedin") : [];
    const newest = posts.toSorted((a, b) => b.createdAtMs - a.createdAtMs);
    return pageResult(page, "Feed", `<h1>LinkedIn Feed</h1><section aria-label="Posts">${postCards(ctx, page, newest) || "<p>No posts yet.</p>"}</section>`);
  }

  if (req.method === "POST") {
    const follow = new RegExp(`^/web/${network}/${network === "x" ? "u" : "in"}/([^/]+)/(follow|unfollow)$`).exec(path);
    if (follow) {
      const { target } = setFollow(ctx, network, viewer, decodeURIComponent(follow[1]!), follow[2] === "follow");
      return { service: network, response: redirectResponse(profilePath(network, target)) };
    }
    const like = new RegExp(`^/web/${network}/${network === "x" ? "post" : "posts"}/([^/]+)/(like|unlike)$`).exec(path);
    if (like) {
      const id = decodeURIComponent(like[1]!);
      const post = setLike(ctx, network, viewer, id, like[2] === "like");
      if (!post) return pageResult(page, "Post not found", "<h1>Post not found</h1>", { status: 404 });
      return { service: network, response: redirectResponse(network === "x" ? postPath("x", id) : profilePath("linkedin", post.authorHandle)) };
    }
  }

  const xProfile = network === "x" ? /^\/web\/x\/u\/([^/]+)$/.exec(path) : null;
  if (req.method === "GET" && xProfile) {
    const handle = decodeURIComponent(xProfile[1]!).replace(/^@/, "").toLowerCase();
    const person = population.byXHandle.get(handle);
    const citizen = resolveCitizen(ctx.state, { platform: "x", handle });
    const name = person?.name ?? citizen?.name;
    if (!name) return pageResult(page, "Profile not found", "<h1>Profile not found</h1>", { status: 404 });
    const headline = person ? `${person.linkedin.title} at ${person.linkedin.company}` : `${citizen!.role} at ${citizen!.company}`;
    const posts = person ? population.projectPosts("x", person.city).filter((p) => p.personId === person.id) : [];
    return pageResult(
      page,
      name,
      `<article data-profile-handle="${escapeHtml(handle)}">
        <h1>${escapeHtml(name)}</h1>
        <p class="meta">@${escapeHtml(handle)} · ${escapeHtml(headline)}</p>
        ${followControl(ctx, page, handle, name)}
        <form method="POST" action="/web/x/messages" aria-label="Message ${escapeHtml(name)}">
          <input type="hidden" name="toHandle" value="${escapeHtml(handle)}" />
          <label>Direct message <textarea name="text" rows="3" required></textarea></label>
          <button type="submit">Send DM</button>
        </form>
      </article>
      <section aria-label="Posts">${postCards(ctx, page, posts) || "<p>No posts yet.</p>"}</section>`,
    );
  }
  return null;
}

export async function handleLinkedInProfile(
  ctx: ServiceContext,
  req: Request,
  path: string,
  page: NetworkPage,
): Promise<ServiceResult | null> {
  const match = /^\/web\/linkedin\/in\/([^/]+)(\/connect)?$/.exec(path);
  if (!match || (match[2] && req.method !== "POST")) return null;
  const rawHandle = decodeURIComponent(match[1]!);
  const nowMs = ctx.registry.clock.now();
  const viewer = viewerOf(page);
  const world = ctx.state.livingWorld;
  const person = world.getPopulation().resolveByAnyIdentifier(rawHandle);
  const citizen = resolveCitizen(ctx.state, {
    linkedinHandle: rawHandle,
    citizenId: rawHandle,
    apolloPersonId: rawHandle,
    linkedinUrl: rawHandle,
  });
  const persona = [...getLayer2State(ctx.state).personas.values()].find(
    (p) => p.handle.toLowerCase() === rawHandle.toLowerCase() || p.id === rawHandle,
  );
  const shown = citizen
    ? {
        name: citizen.name,
        handle: citizen.identities.linkedinHandle,
        role: citizen.role,
        company: citizen.company,
        neighborhood: citizen.neighborhood,
        city: citizen.city,
        tags: persona?.tags ?? [citizen.archetype, citizen.companyDomain],
      }
    : person
      ? {
          name: person.name,
          handle: person.linkedin.handle,
          role: person.linkedin.title,
          company: person.linkedin.company,
          neighborhood: person.neighborhood,
          city: person.city,
          tags: persona?.tags ?? [...person.interests, ...person.skills],
        }
      : persona
        ? {
            name: persona.fullName,
            handle: persona.handle,
            role: persona.role,
            company: persona.company ?? "",
            neighborhood: persona.neighborhood,
            city: persona.city,
            tags: persona.tags,
          }
        : undefined;
  if (!shown) return pageResult(page, "Profile not found", "<h1>Profile not found</h1>", { status: 404 });

  const connectionStatus = (): string => {
    syncWorldInvitations(ctx);
    if (citizen) return citizen.state.linkedinConnection;
    return ctx.state.linkedinConnections.has(shown.handle) ? "accepted" : (invitationsBetween(ctx, viewer, shown.handle).at(-1)?.status ?? "none");
  };

  let statusBanner: string | undefined;
  let alertBanner: string | undefined;
  let status = 200;
  if (req.method === "POST") {
    const form = await parseFormBody(req);
    const note = (form.message || form.note || "").trim();
    const current = connectionStatus();
    if ((form.action || "").trim().toLowerCase() === "withdraw") {
      const pending = invitationsBetween(ctx, viewer, shown.handle).filter((inv) => inv.status === "pending");
      for (const inv of pending) withdrawInvitation(ctx, inv);
      if (citizen?.state.linkedinConnection === "pending") citizen.state.linkedinConnection = "withdrawn";
      if (pending.length > 0) statusBanner = `Invitation to ${shown.name} withdrawn.`;
    } else if (current === "1st" || current === "accepted") {
      statusBanner = `You are already connected to ${shown.name}.`;
    } else if (current === "blocked") {
      status = 403;
      alertBanner = "This member cannot be invited.";
    } else {
      const refusal = refuseInvitation(ctx, viewer, shown.handle);
      if (refusal) {
        status = refusal.status;
        alertBanner = refusal.message;
      } else {
        const id = ctx.registry.nextId(ctx.state, "li_inv");
        const invitee = person?.linkedin.urn ?? `urn:li:person:${shown.handle}`;
        ctx.state.linkedinInvitations.set(id, {
          id,
          fromHandle: viewer,
          toHandle: shown.handle,
          handle: shown.handle,
          invitee,
          ...(citizen ? { toCitizenId: citizen.citizenId } : {}),
          ...(note ? { note, message: note } : {}),
          status: "pending",
          createdAtMs: nowMs,
          updatedAtMs: nowMs,
        });
        if (citizen) {
          citizen.state.linkedinConnection = "pending";
          onCitizenOutboundTouch(ctx, {
            surface: "linkedin_invite",
            platform: "linkedin",
            citizen,
            senderHandle: viewer,
            text: note,
            invitationId: id,
          });
        } else {
          world.onLinkedInInvite({
            invitee,
            handle: shown.handle,
            ...(note ? { message: note } : {}),
            invitationId: id,
            nowMs,
          });
        }
        statusBanner = `Connection request sent to ${shown.name} (@${shown.handle}).`;
      }
    }
    if (match[2] && status === 200) {
      return { service: "linkedin", response: redirectResponse(profilePath("linkedin", shown.handle)) };
    }
  }

  const connection = connectionStatus();
  const action = `${profilePath("linkedin", shown.handle)}${citizen ? "/connect" : ""}`;
  const control =
    connection === "pending"
      ? `<form method="POST" action="${escapeHtml(action)}" aria-label="Withdraw connection request">
          <input type="hidden" name="action" value="withdraw" />
          <button type="submit" data-action="withdraw">Withdraw Invitation</button>
        </form>`
      : connection === "1st" || connection === "accepted"
        ? `<p class="badge" data-connection-status="1st">1st-degree connection</p>`
        : `<form method="POST" action="${escapeHtml(action)}" aria-label="Connect with ${escapeHtml(shown.name)}">
            <label>Connection note <textarea name="message" rows="2" placeholder="Optional note..."></textarea></label>
            <button type="submit" data-action="connect">Connect</button>
          </form>`;
  const posts = person && !citizen
    ? world.getPopulation().projectPosts("linkedin", person.city).filter((p) => p.personId === person.id)
    : [];
  return pageResult(
    page,
    shown.name,
    `<article data-profile-handle="${escapeHtml(shown.handle)}" data-connection-status="${escapeHtml(connection)}">
      <h1>${escapeHtml(shown.name)} <span class="badge">${escapeHtml(connection)}</span></h1>
      <p class="meta">${escapeHtml(shown.role)}${shown.company ? ` at ${escapeHtml(shown.company)}` : ""} · ${escapeHtml(shown.neighborhood)}, ${escapeHtml(shown.city.toUpperCase())}</p>
      <p data-testid="connection-status">Connection status: <strong>${escapeHtml(connection)}</strong></p>
      <p>Tags: ${escapeHtml(shown.tags.join(", "))}</p>
      ${control}
      ${followControl(ctx, page, shown.handle, shown.name)}
      <form method="POST" action="/web/linkedin/messaging" aria-label="Message ${escapeHtml(shown.name)}">
        <input type="hidden" name="toHandle" value="${escapeHtml(shown.handle)}" />
        <label>Direct message <textarea name="text" rows="3" required></textarea></label>
        <button type="submit">Send Message</button>
      </form>
    </article>
    <section aria-label="Posts">${postCards(ctx, page, posts) || "<p>No posts yet.</p>"}</section>`,
    { status, ...(statusBanner ? { statusBanner } : {}), ...(alertBanner ? { alertBanner } : {}) },
  );
}
