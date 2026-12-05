import test from "node:test";
import assert from "node:assert/strict";

// Configure mocked browser & environment globals before importing services.
process.env.VITE_API_BASE_URL = "https://mock-backend.test";
(globalThis as any).document = { cookie: "techspace_auth_token=mock-jwt-token" };
(globalThis as any).window = {
  location: { protocol: "https:" },
  dispatchEvent: () => true,
};

const { canEditMeeting } = await import("./utils/permissions");
const { updateMeeting, ApiServiceError } = await import(
  "./services/calendarService"
);
import type { CalendarEvent, CurrentUser } from "./types/calendar";

const facultyUser: CurrentUser = {
  id: "user-faculty-1",
  name: "Dr. Priya Nair",
  role: "faculty",
  authorizedTeams: ["core-team", "web-dev", "design", "operations"],
};

const obUser1: CurrentUser = {
  id: "user-ob-1",
  name: "Ananya Rao",
  role: "ob",
  authorizedTeams: ["core-team", "web-dev", "design", "operations"],
};

const obUser2SameName: CurrentUser = {
  id: "user-ob-2",
  name: "Ananya Rao",
  role: "ob",
  authorizedTeams: ["core-team", "web-dev", "design", "operations"],
};

const teamLeadWebDev: CurrentUser = {
  id: "user-tl-webdev-1",
  name: "Marcus Chen",
  role: "team_lead",
  authorizedTeams: ["web-dev"],
};

const teamLeadWebDev2SameName: CurrentUser = {
  id: "user-tl-webdev-2",
  name: "Marcus Chen",
  role: "team_lead",
  authorizedTeams: ["web-dev"],
};

const executiveUser: CurrentUser = {
  id: "user-exec-1",
  name: "Rohan Mehta",
  role: "executive",
  authorizedTeams: ["core-team", "web-dev", "design", "operations"],
};

const memberUser: CurrentUser = {
  id: "user-member-1",
  name: "Samira Patel",
  role: "member",
  authorizedTeams: ["web-dev"],
};

function makeMeeting(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: "mtg-100",
    title: "Weekly Sync",
    shortTitle: "Weekly Sync",
    meetingType: "Sub-Club",
    clubId: "web-dev",
    date: "2026-12-20",
    startTime: "17:00",
    endTime: "18:00",
    location: "Lab 204",
    attendance: "Optional",
    organizer: "Marcus Chen",
    createdById: "user-tl-webdev-1",
    description: "Sync",
    ...overrides,
  };
}

function makeJsonResponse(status: number, body: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("Faculty can edit their own meeting and any other user's meeting (including missing creator ID)", () => {
  const ownMeeting = makeMeeting({
    id: "mtg-fac-own",
    createdById: facultyUser.id,
    organizer: facultyUser.name,
  });
  const otherMeeting = makeMeeting({
    id: "mtg-fac-other",
    createdById: teamLeadWebDev.id,
    organizer: teamLeadWebDev.name,
  });
  const missingCreatorMeeting = makeMeeting({
    id: "mtg-fac-missing",
    createdById: undefined,
    organizer: "Unknown",
  });

  assert.equal(canEditMeeting(facultyUser, ownMeeting), true);
  assert.equal(canEditMeeting(facultyUser, otherMeeting), true);
  assert.equal(canEditMeeting(facultyUser, missingCreatorMeeting), true);
});

test("OB can edit only meetings they personally created", () => {
  const ownMeeting = makeMeeting({
    id: "mtg-ob-own",
    meetingType: "OB",
    clubId: "core-team",
    createdById: obUser1.id,
    organizer: obUser1.name,
  });
  const otherObMeeting = makeMeeting({
    id: "mtg-ob-other",
    meetingType: "OB",
    clubId: "core-team",
    createdById: "user-ob-other",
    organizer: "Other OB",
  });

  assert.equal(canEditMeeting(obUser1, ownMeeting), true);
  assert.equal(canEditMeeting(obUser1, otherObMeeting), false);
});

test("Team Lead can edit only meetings they personally created, not other meetings in their own team or other teams", () => {
  const ownTeamOwnMeeting = makeMeeting({
    id: "mtg-tl-own",
    clubId: "web-dev",
    createdById: teamLeadWebDev.id,
    organizer: teamLeadWebDev.name,
  });
  const ownTeamOtherUserMeeting = makeMeeting({
    id: "mtg-tl-same-team-other",
    clubId: "web-dev",
    createdById: obUser1.id,
    organizer: obUser1.name,
  });
  const otherTeamMeeting = makeMeeting({
    id: "mtg-tl-other-team",
    clubId: "design",
    createdById: "user-tl-design",
    organizer: "Elena Vance",
  });

  assert.equal(canEditMeeting(teamLeadWebDev, ownTeamOwnMeeting), true);
  assert.equal(
    canEditMeeting(teamLeadWebDev, ownTeamOtherUserMeeting),
    false,
  );
  assert.equal(canEditMeeting(teamLeadWebDev, otherTeamMeeting), false);
});

test("Executive can edit only own meetings; Member cannot edit any meeting (even if createdById matches)", () => {
  const meetingForExec = makeMeeting({
    createdById: executiveUser.id,
    organizer: executiveUser.name,
  });
  const otherMeetingForExec = makeMeeting({
    createdById: obUser1.id,
    organizer: obUser1.name,
  });
  const meetingForMember = makeMeeting({
    createdById: memberUser.id,
    organizer: memberUser.name,
  });

  assert.equal(canEditMeeting(executiveUser, meetingForExec), true);
  assert.equal(canEditMeeting(executiveUser, otherMeetingForExec), false);
  assert.equal(canEditMeeting(memberUser, meetingForMember), false);
});

test("Two different users with identical display names cannot edit each other's meetings", () => {
  const ob1Meeting = makeMeeting({
    id: "mtg-dup-ob",
    meetingType: "OB",
    clubId: "core-team",
    createdById: obUser1.id,
    organizer: obUser1.name,
  });
  const tl1Meeting = makeMeeting({
    id: "mtg-dup-tl",
    clubId: "web-dev",
    createdById: teamLeadWebDev.id,
    organizer: teamLeadWebDev.name,
  });

  assert.equal(canEditMeeting(obUser2SameName, ob1Meeting), false);
  assert.equal(canEditMeeting(teamLeadWebDev2SameName, tl1Meeting), false);
});

test("Missing creator ID denies owner-only editing for OB and Team Lead even if organizer name matches", () => {
  const missingCreatorOb = makeMeeting({
    createdById: undefined,
    organizer: obUser1.name,
  });
  const emptyCreatorTl = makeMeeting({
    createdById: "",
    organizer: teamLeadWebDev.name,
  });

  assert.equal(canEditMeeting(obUser1, missingCreatorOb), false);
  assert.equal(canEditMeeting(teamLeadWebDev, emptyCreatorTl), false);
});

test("updateMeeting rejects unauthorized edits with 403 FORBIDDEN without calling fetch", async () => {
  let fetchCalled = false;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async () => {
    fetchCalled = true;
    return makeJsonResponse(200, {});
  }) as typeof fetch;

  const targetMeeting = makeMeeting({
    id: "mtg-protected",
    clubId: "web-dev",
    createdById: obUser1.id,
    organizer: obUser1.name,
  });

  const payload = {
    id: targetMeeting.id,
    title: "Unauthorized Edit",
    meetingType: "Sub-Club" as const,
    clubId: "web-dev" as const,
    date: "2026-12-20",
    startTime: "17:00",
    endTime: "18:00",
    location: "Lab 204",
    attendance: "Optional" as const,
  };

  try {
    for (const unauthorizedUser of [
      teamLeadWebDev,
      obUser2SameName,
      executiveUser,
      memberUser,
    ]) {
      await assert.rejects(
        () => updateMeeting(payload, [targetMeeting], unauthorizedUser),
        (err: unknown) =>
          err instanceof ApiServiceError &&
          err.status === 403 &&
          err.code === "FORBIDDEN",
      );
    }
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("updateMeeting sends PATCH request when authorized (Faculty or creator)", async () => {
  const calls: { url: string; method?: string }[] = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, method: init?.method });
    if (url.includes("/api/v1/teams")) {
      return makeJsonResponse(200, {
        success: true,
        data: {
          items: [{ id: "team-webdev-uuid", name: "Web Dev", type: "subclub" }],
        },
      });
    }
    return makeJsonResponse(200, {
      success: true,
      data: {
        id: "mtg-owned",
        topic: "Updated Sync",
        date: "2026-12-20",
        startTime: "17:00",
        endTime: "18:00",
        type: "subclub",
        team: { id: "team-webdev-uuid", name: "Web Dev" },
        location: "Lab 204",
        createdBy: { id: teamLeadWebDev.id, name: teamLeadWebDev.name },
        status: "scheduled",
      },
    });
  }) as typeof fetch;

  const ownedMeeting = makeMeeting({
    id: "mtg-owned",
    clubId: "web-dev",
    createdById: teamLeadWebDev.id,
    organizer: teamLeadWebDev.name,
  });

  const payload = {
    id: ownedMeeting.id,
    title: "Updated Sync",
    meetingType: "Sub-Club" as const,
    clubId: "web-dev" as const,
    date: "2026-12-20",
    startTime: "17:00",
    endTime: "18:00",
    location: "Lab 204",
    attendance: "Optional" as const,
  };

  try {
    const resTl = await updateMeeting(payload, [ownedMeeting], teamLeadWebDev);
    assert.equal(resTl.title, "Updated Sync");

    const resFac = await updateMeeting(payload, [ownedMeeting], facultyUser);
    assert.equal(resFac.title, "Updated Sync");

    const patchCalls = calls.filter((c) => c.method === "PATCH");
    assert.equal(patchCalls.length, 2);
    assert.equal(
      patchCalls[0].url,
      "https://mock-backend.test/api/v1/meetings/mtg-owned",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
