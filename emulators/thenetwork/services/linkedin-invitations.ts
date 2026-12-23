// spec/index.md, "Story: Rehearse a market"
import type { ServiceContext } from "../http-helpers.ts";
import type { LinkedInInvitationRecord } from "../state.ts";
import { normalizeLinkedInSlug } from "../world/population.ts";
import { resolveCitizen } from "./citizens.ts";

const DAY_MS = 24 * 3_600_000;
export const GUEST_LINKEDIN_HANDLE = "ntwrk_official";

export interface InvitationRefusal {
  readonly status: 409 | 429;
  readonly error: "invitation_pending" | "invitation_cooldown" | "invitation_weekly_limit";
  readonly message: string;
  readonly invitationId?: string;
  readonly retryAtMs?: number;
}

export function configureLinkedInLimits(ctx: ServiceContext, body: Record<string, unknown>): Record<string, number> {
  const { linkedinLimits } = ctx.state;
  const read = (key: string) => (typeof body[key] === "number" && Number.isFinite(body[key]) ? Math.max(0, body[key]) : undefined);
  linkedinLimits.weeklyInviteLimit = Math.floor(read("weeklyInviteLimit") ?? linkedinLimits.weeklyInviteLimit);
  linkedinLimits.withdrawalCooldownDays = read("withdrawalCooldownDays") ?? linkedinLimits.withdrawalCooldownDays;
  return { ...linkedinLimits };
}

export function invitationsBetween(ctx: ServiceContext, fromHandle: string, handle: string): LinkedInInvitationRecord[] {
  const target = normalizeLinkedInSlug(handle);
  return [...ctx.state.linkedinInvitations.values()].filter(
    (inv) => (inv.fromHandle ?? GUEST_LINKEDIN_HANDLE) === fromHandle && normalizeLinkedInSlug(inv.handle ?? inv.toHandle ?? "") === target,
  );
}

export function refuseInvitation(ctx: ServiceContext, fromHandle: string, toHandle: string): InvitationRefusal | null {
  const nowMs = ctx.registry.clock.now();
  const { weeklyInviteLimit, withdrawalCooldownDays } = ctx.state.linkedinLimits;
  const world = ctx.state.livingWorld;
  syncWorldInvitations(ctx);
  const earlier = invitationsBetween(ctx, fromHandle, toHandle);
  const pending = earlier.find((inv) => inv.status === "pending");
  if (pending) {
    world.recordInviteViolation("duplicateInvites");
    return {
      status: 409,
      error: "invitation_pending",
      message: "An invitation to this member is still waiting for an answer.",
      invitationId: pending.id,
    };
  }
  const last = earlier.filter((inv) => inv.status === "withdrawn" || inv.status === "declined").sort((a, b) => a.updatedAtMs - b.updatedAtMs).at(-1);
  const retryAtMs = (last?.updatedAtMs ?? -Infinity) + withdrawalCooldownDays * DAY_MS;
  if (nowMs < retryAtMs) {
    world.recordInviteViolation("inviteCooldownViolations");
    return {
      status: 409,
      error: "invitation_cooldown",
      message: `${last?.status === "declined" ? "This member declined your invitation." : "You withdrew an invitation to this member."} You can invite them again after ${withdrawalCooldownDays} days.`,
      retryAtMs,
    };
  }
  const thisWeek = [...ctx.state.linkedinInvitations.values()].filter(
    (inv) => (inv.fromHandle ?? GUEST_LINKEDIN_HANDLE) === fromHandle && inv.createdAtMs > nowMs - 7 * DAY_MS,
  );
  if (thisWeek.length >= weeklyInviteLimit) {
    world.recordInviteViolation("inviteCapViolations");
    return {
      status: 429,
      error: "invitation_weekly_limit",
      message: "You have reached the weekly invitation limit.",
      ...(thisWeek[0] ? { retryAtMs: Math.min(...thisWeek.map((inv) => inv.createdAtMs)) + 7 * DAY_MS } : {}),
    };
  }
  return null;
}

export function withdrawInvitation(ctx: ServiceContext, inv: LinkedInInvitationRecord): void {
  const nowMs = ctx.registry.clock.now();
  inv.status = "withdrawn";
  inv.updatedAtMs = nowMs;
  ctx.state.livingWorld.withdrawLinkedInInvite(inv.id, nowMs);
  const citizen = inv.toCitizenId ? resolveCitizen(ctx.state, { citizenId: inv.toCitizenId }) : undefined;
  if (citizen?.state.linkedinConnection === "pending") citizen.state.linkedinConnection = "withdrawn";
}

export function syncWorldInvitations(ctx: ServiceContext): void {
  if (!ctx.state.livingWorld.isEnabled()) return;
  for (const inv of ctx.state.linkedinInvitations.values()) {
    const decided = ctx.state.livingWorld.getInvitation(inv.id);
    if (inv.status !== "pending" || !decided || decided.status === "none" || decided.status === "pending") continue;
    inv.status = decided.status;
    inv.updatedAtMs = Math.max(inv.updatedAtMs, decided.respondedAtMs ?? 0);
    const handle = inv.handle ?? inv.toHandle ?? "";
    if (inv.status === "accepted" && handle) {
      ctx.state.linkedinConnections.set(handle, {
        id: inv.id,
        handle,
        invitee: inv.invitee ?? `urn:li:person:${handle}`,
        status: "accepted",
        updatedAtMs: inv.updatedAtMs,
      });
    }
  }
}
