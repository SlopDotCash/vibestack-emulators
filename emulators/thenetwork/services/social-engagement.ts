// spec/index.md, "Story: Rehearse a market"
import type { ServiceContext } from "../http-helpers.ts";
import type { SocialFollowRecord, SocialPlatform, SocialPostRecord } from "../state.ts";

const cleanHandle = (raw: string): string => raw.trim().replace(/^@/, "").toLowerCase();

export function setFollow(
  ctx: ServiceContext,
  platform: SocialPlatform,
  followerHandle: string,
  target: string,
  following: boolean,
): { readonly target: string; readonly changed: boolean } {
  const wanted = cleanHandle(target);
  const byId = [...ctx.state.socialAccounts.values()].find((a) => a.platform === platform && a.userId === target);
  const targetHandle = byId?.handle ?? wanted;
  const key = `${platform}:${followerHandle}:${targetHandle}`;
  const nowMs = ctx.registry.clock.now();
  const before = ctx.state.socialFollows.get(key)?.status === "following";
  if (following) {
    ctx.state.socialFollows.set(key, { platform, followerHandle, targetHandle, status: "following", createdAtMs: nowMs });
  } else {
    ctx.state.socialFollows.delete(key);
  }
  ctx.state.livingWorld.onSocialEngagement({
    platform,
    kind: following ? "follow" : "unfollow",
    toHandle: targetHandle,
    fromHandle: followerHandle,
    nowMs,
  });
  return { target: targetHandle, changed: before !== following };
}

export function isFollowing(ctx: ServiceContext, platform: SocialPlatform, follower: string, target: string): boolean {
  return ctx.state.socialFollows.get(`${platform}:${follower}:${cleanHandle(target)}`)?.status === "following";
}

export function followersOf(ctx: ServiceContext, platform: SocialPlatform, handle: string): SocialFollowRecord[] {
  return [...ctx.state.socialFollows.values()].filter(
    (f) => f.platform === platform && f.status === "following" && f.targetHandle === cleanHandle(handle),
  );
}

export function findPost(ctx: ServiceContext, platform: "linkedin" | "x", id: string): SocialPostRecord | undefined {
  const saved = ctx.state.socialPosts.get(id);
  if (saved) return saved.platform === platform ? saved : undefined;
  const post = ctx.state.livingWorld.getPopulation().projectPosts(platform).find((p) => p.id === id);
  if (!post) return undefined;
  const record: SocialPostRecord = {
    id,
    platform,
    authorHandle: post.authorHandle,
    text: post.text,
    createdAtMs: post.createdAtMs,
    shadowbanned: false,
    impressions: post.likes * 20,
    likes: post.likes,
    replies: 0,
    clicks: 0,
    shares: 0,
    status: "published",
    comments: [],
  };
  ctx.state.socialPosts.set(id, record);
  return record;
}

export function hasLiked(ctx: ServiceContext, platform: SocialPlatform, handle: string, postId: string): boolean {
  return ctx.state.socialLikes.has(`${platform}:${handle}:${postId}`);
}

export function setLike(
  ctx: ServiceContext,
  platform: "linkedin" | "x",
  handle: string,
  postId: string,
  liked: boolean,
): SocialPostRecord | undefined {
  const post = findPost(ctx, platform, postId);
  if (!post) return undefined;
  if (hasLiked(ctx, platform, handle, postId) === liked) return post;
  const nowMs = ctx.registry.clock.now();
  const key = `${platform}:${handle}:${postId}`;
  if (liked) ctx.state.socialLikes.set(key, { platform, handle, postId, createdAtMs: nowMs });
  else ctx.state.socialLikes.delete(key);
  post.likes = Math.max(0, post.likes + (liked ? 1 : -1));
  ctx.state.livingWorld.onSocialEngagement({
    platform,
    kind: liked ? "like" : "unlike",
    toHandle: post.authorHandle,
    fromHandle: handle,
    postId,
    nowMs,
  });
  return post;
}
