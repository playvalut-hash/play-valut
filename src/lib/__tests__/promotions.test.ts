import { describe, expect, it } from "vitest";

import {
  chipAdminLabel,
  chipText,
  chunk,
  emailEligible,
  eventForObservation,
  filterAudience,
  normalizeChannels,
  firstName,
  parseChip,
  personalize,
  planBatches,
  promoDayGuard,
  reducePermissionEvents,
  statusAfterEvent,
  summarizeRecipients,
  type AudiencePlayer,
} from "../promotions";

function player(over: Partial<AudiencePlayer> = {}): AudiencePlayer {
  return {
    id: "p1",
    displayName: "Ahmed Khan",
    email: "ahmed@example.com",
    isBlocked: false,
    notifyStatus: "unknown",
    pwaInstalled: false,
    emailUnsubscribed: false,
    hasAccount: false,
    hasDeposit: false,
    hasChatted: false,
    lastSeenAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    ...over,
  };
}

describe("personalize", () => {
  it("replaces {name} with the first name, every time", () => {
    expect(personalize("Hi {name}, bonus for {name}!", "Ahmed Khan")).toBe(
      "Hi Ahmed, bonus for Ahmed!",
    );
  });
  it("is case/space tolerant and leaves unknown placeholders visible", () => {
    expect(personalize("{ Name } {bonus}", "Bilal")).toBe("Bilal {bonus}");
  });
  it("falls back for blank names", () => {
    expect(firstName("")).toBe("friend");
    expect(firstName(null)).toBe("friend");
    expect(personalize("Hi {name}", "  ")).toBe("Hi friend");
  });
});

describe("filterAudience", () => {
  const now = Date.parse("2026-12-26T12:00:00Z");
  const players = [
    player({ id: "reg" }),
    player({ id: "guest", email: null }),
    player({ id: "regular", hasAccount: true }),
    player({ id: "depositor", hasDeposit: true }),
    player({
      id: "inactive",
      lastSeenAt: "2026-12-10T12:00:00Z",
    }),
    player({ id: "notify", notifyStatus: "granted", email: null }),
    player({ id: "blocked", isBlocked: true, notifyStatus: "granted", hasAccount: true }),
  ];
  const ids = (a: Parameters<typeof filterAudience>[1]) =>
    filterAudience(players, a, now).map((p) => p.id);

  it("all_registered excludes guests and blocked", () => {
    expect(ids("all_registered")).toEqual([
      "reg",
      "regular",
      "depositor",
      "inactive",
    ]);
  });
  it("regulars = account or deposit", () => {
    expect(ids("regulars")).toEqual(["regular", "depositor"]);
  });
  it("inactive_7d uses last seen", () => {
    expect(ids("inactive_7d")).toEqual(["inactive"]);
  });
  it("notify_on includes granted guests, never blocked", () => {
    expect(ids("notify_on")).toEqual(["notify"]);
  });
});

describe("emailEligible", () => {
  it("needs registered + chatted + not unsubscribed", () => {
    expect(emailEligible(player({ hasChatted: true }))).toBe(true);
    expect(emailEligible(player({ hasChatted: false }))).toBe(false);
    expect(emailEligible(player({ hasChatted: true, email: null }))).toBe(false);
    expect(
      emailEligible(player({ hasChatted: true, emailUnsubscribed: true })),
    ).toBe(false);
    expect(emailEligible(player({ hasChatted: true, isBlocked: true }))).toBe(false);
  });
});

describe("planBatches / chunk", () => {
  it("plans throttled batches for 500", () => {
    const plans = planBatches(500, 50, 60_000);
    expect(plans).toHaveLength(10);
    expect(plans[0]).toMatchObject({ start: 0, end: 50, delayBeforeMs: 0 });
    expect(plans[9]).toMatchObject({ start: 450, end: 500, delayBeforeMs: 60_000 });
  });
  it("handles remainder and zero", () => {
    expect(planBatches(0)).toEqual([]);
    expect(planBatches(51, 50).map((p) => p.size)).toEqual([50, 1]);
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});

describe("promoDayGuard", () => {
  const now = Date.parse("2026-12-26T12:00:00Z");
  it("blocks a second promotion within 24h", () => {
    const g = promoDayGuard("2026-12-26T01:00:00Z", now);
    expect(g.allowed).toBe(false);
    expect(g.reason).toMatch(/24 hours/);
  });
  it("allows after 24h, with no history, and on override", () => {
    expect(promoDayGuard("2026-12-25T11:00:00Z", now).allowed).toBe(true);
    expect(promoDayGuard(null, now).allowed).toBe(true);
    expect(promoDayGuard("2026-12-26T11:00:00Z", now, true).allowed).toBe(true);
  });
});

describe("permission events", () => {
  it("reduces full history with counts", () => {
    const s = reducePermissionEvents([
      { type: "granted", createdAt: "2026-12-01T00:00:00Z" },
      { type: "installed", createdAt: "2026-12-02T00:00:00Z" },
      { type: "off", createdAt: "2026-12-05T00:00:00Z" },
      { type: "on", createdAt: "2026-12-06T00:00:00Z" },
      { type: "off", createdAt: "2026-12-07T00:00:00Z" },
      { type: "install_dismissed", createdAt: "2026-12-08T00:00:00Z" },
    ]);
    expect(s.status).toBe("off");
    expect(s.installed).toBe(true);
    expect(s.onCount).toBe(2);
    expect(s.offCount).toBe(2);
    expect(s.lastOnAt).toBe("2026-12-06T00:00:00Z");
    expect(s.lastOffAt).toBe("2026-12-07T00:00:00Z");
    expect(s.totalEvents).toBe(6);
  });
  it("empty history is unknown", () => {
    const s = reducePermissionEvents([]);
    expect(s.status).toBe("unknown");
    expect(s.onCount).toBe(0);
  });
  it("observation → event mapping detects off/on without spam", () => {
    expect(eventForObservation("unknown", "granted")).toBe("granted");
    expect(eventForObservation("granted", "granted")).toBeNull();
    expect(eventForObservation("granted", "denied")).toBe("off");
    expect(eventForObservation("granted", "default")).toBe("off");
    expect(eventForObservation("off", "granted")).toBe("on");
    expect(eventForObservation("denied", "granted")).toBe("on");
    expect(eventForObservation("unknown", "denied")).toBe("denied");
    expect(eventForObservation("denied", "denied")).toBeNull();
    expect(eventForObservation("unknown", "default")).toBeNull();
  });
  it("statusAfterEvent", () => {
    expect(statusAfterEvent("unknown", "granted")).toBe("granted");
    expect(statusAfterEvent("granted", "off")).toBe("off");
    expect(statusAfterEvent("granted", "installed")).toBe("granted");
  });
});

describe("chips", () => {
  it("round-trips and labels", () => {
    expect(parseChip(chipText("notify"))).toBe("notify");
    expect(parseChip(chipText("install"))).toBe("install");
    expect(parseChip("hello")).toBeNull();
    expect(parseChip(null)).toBeNull();
    expect(chipAdminLabel("notify")).toMatch(/Turn on notifications/);
  });
});

describe("summarizeRecipients", () => {
  it("counts channels and stats", () => {
    const s = summarizeRecipients([
      { status: "sent", push_status: "sent", email_status: "sent" },
      {
        status: "opened",
        push_status: "failed",
        email_status: "queued",
        opened_at: "2026-12-26T00:00:00Z",
      },
      {
        status: "chatted",
        email_status: "failed",
        opened_at: "2026-12-26T00:00:00Z",
        chatted_at: "2026-12-26T01:00:00Z",
      },
      { status: "unsubscribed", email_status: "unsubscribed" },
    ]);
    expect(s).toMatchObject({
      total: 4,
      pushSent: 1,
      pushFailed: 1,
      emailSent: 1,
      emailQueued: 1,
      emailFailed: 1,
      opened: 2,
      chatted: 1,
      unsubscribed: 1,
    });
  });
});

describe("normalizeChannels", () => {
  it("forces inbox on so promotion shows in every chat, both sides", () => {
    expect(normalizeChannels({ inbox: false, push: true, email: false })).toEqual({
      inbox: true, push: true, email: false,
    });
    expect(normalizeChannels({ inbox: false, push: false, email: false }).inbox).toBe(true);
  });
});
