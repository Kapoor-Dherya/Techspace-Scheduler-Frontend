import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

process.env.VITE_API_BASE_URL = "https://mock-backend.test";
(globalThis as any).document = { cookie: "techspace_auth_token=mock-jwt-token" };
(globalThis as any).window = {
  location: { protocol: "https:" },
  dispatchEvent: () => true,
  matchMedia: () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }),
};

const {
  getAllowedAudiencesForRole,
  canCreateMeetingWithAudience,
  canEditMeeting,
  canPermanentlyDeleteMeeting,
  canManageUsers,
  canManageTeams,
  canPublishAnnouncement,
} = await import("./utils/permissions");
const {
  createMeeting,
  updateMeeting,
  fetchMeetings,
  ApiServiceError,
} = await import("./services/calendarService");
const { invalidateTeamsCache } = await import("./services/teamService");
const { EventModal } = await import("./components/EventModal");
const { THEME_TOKENS } = await import("./theme/calendarTheme");
const { CLUBS } = await import("./data/mockEvents");

import type { CalendarEvent, CurrentUser } from "./types/calendar";
import type { Team } from "./services/teamService";

const mockTeams: Team[] = [
  {
    id: "uuid-core-1",
    name: "Core Team",
    type: "core",
    description: "Core",
    leads: [],
    memberCount: 5,
  },
  {
    id: "uuid-sub-1",
    name: "Web Dev",
    type: "subclub",
    description: "Web",
    leads: [{ id: "u-tl", name: "Team Lead" }],
    memberCount: 10,
  },
];

const facultyUser: CurrentUser = {
  id: "u-fac",
  name: "Faculty",
  role: "faculty",
  authorizedTeams: ["core-team", "web-dev"],
  authorizedTeamIds: ["uuid-core-1", "uuid-sub-1"],
};

const obUser: CurrentUser = {
  id: "u-ob",
  name: "OB",
  role: "ob",
  authorizedTeams: ["core-team", "web-dev"],
  authorizedTeamIds: ["uuid-core-1", "uuid-sub-1"],
};

const execUser: CurrentUser = {
  id: "u-exec",
  name: "Executive",
  role: "executive",
  authorizedTeams: [],
  authorizedTeamIds: ["uuid-core-1", "uuid-sub-1"],
};

const tlUser: CurrentUser = {
  id: "u-tl",
  name: "Team Lead",
  role: "team_lead",
  authorizedTeams: ["web-dev"],
  authorizedTeamIds: ["uuid-sub-1"],
};

const memberUser: CurrentUser = {
  id: "u-mem",
  name: "Member",
  role: "member",
  authorizedTeams: [],
  authorizedTeamIds: [],
};

function makeJsonResponse(status: number, body: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("Role-based allowed audiences and team scope match techspace-backend-v2", () => {
  assert.deepEqual(getAllowedAudiencesForRole("faculty"), [
    "ob_only",
    "leads_only",
    "members",
    "team_specific",
  ]);
  assert.deepEqual(getAllowedAudiencesForRole("ob"), [
    "ob_only",
    "leads_only",
    "members",
    "team_specific",
  ]);
  assert.deepEqual(getAllowedAudiencesForRole("executive"), [
    "leads_only",
    "team_specific",
  ]);
  assert.deepEqual(getAllowedAudiencesForRole("team_lead"), ["team_specific"]);
  assert.deepEqual(getAllowedAudiencesForRole("member"), []);

  // Executive: leads_only (no team) and team_specific (any team), not ob_only/members
  assert.equal(canCreateMeetingWithAudience(execUser, "leads_only", null), true);
  assert.equal(
    canCreateMeetingWithAudience(execUser, "team_specific", "uuid-core-1"),
    true,
  );
  assert.equal(canCreateMeetingWithAudience(execUser, "ob_only", null), false);
  assert.equal(canCreateMeetingWithAudience(execUser, "members", null), false);

  // Team Lead: only led team with team_specific
  assert.equal(
    canCreateMeetingWithAudience(tlUser, "team_specific", "uuid-sub-1"),
    true,
  );
  assert.equal(
    canCreateMeetingWithAudience(tlUser, "team_specific", "uuid-core-1"),
    false,
  );
  assert.equal(canCreateMeetingWithAudience(tlUser, "leads_only", null), false);

  // Member: denied all
  assert.equal(canCreateMeetingWithAudience(memberUser, "members", null), false);
});

test("Executive can edit only own meetings and publish announcements; cannot delete permanently or manage users/teams", () => {
  const execOwnMeeting: CalendarEvent = {
    id: "m-exec-own",
    title: "Exec Sync",
    meetingType: "OB",
    audience: "leads_only",
    teamId: null,
    clubId: "core-team",
    date: "2099-12-20",
    startTime: "10:00",
    endTime: "11:00",
    location: "Room 1",
    attendance: "Optional",
    organizer: execUser.name,
    createdById: execUser.id,
    description: "",
  };
  const otherMeeting: CalendarEvent = {
    ...execOwnMeeting,
    id: "m-other",
    createdById: obUser.id,
    organizer: obUser.name,
  };

  assert.equal(canEditMeeting(execUser, execOwnMeeting), true);
  assert.equal(canEditMeeting(execUser, otherMeeting), false);
  assert.equal(canEditMeeting(facultyUser, execOwnMeeting), true);
  assert.equal(canEditMeeting(memberUser, otherMeeting), false);

  assert.equal(canPermanentlyDeleteMeeting(execUser), false);
  assert.equal(canManageUsers(execUser), false);
  assert.equal(canManageTeams(execUser), false);
  assert.equal(canPublishAnnouncement(execUser), true);
});

test("createMeeting and updateMeeting send audience payloads, enforce cross-field rules, and support audience transitions", async () => {
  const calls: { url: string; method?: string; body?: any }[] = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method: init?.method, body });

    if (url.includes("/api/v1/teams")) {
      return makeJsonResponse(200, { success: true, data: { items: mockTeams } });
    }
    if (url.includes("/api/v1/meetings") && (!init?.method || init.method === "GET")) {
      return makeJsonResponse(200, {
        success: true,
        data: {
          items: [
            {
              id: "m-fetched",
              topic: "Fetched Leads Meet",
              date: "2099-12-20",
              startTime: "10:00",
              endTime: "11:00",
              type: "ob",
              audience: "leads_only",
              team: null,
              status: "scheduled",
              createdBy: { id: execUser.id, name: execUser.name },
            },
          ],
        },
      });
    }
    return makeJsonResponse(200, {
      success: true,
      data: {
        id: "m-1",
        topic: body?.topic ?? "Test",
        date: body?.date ?? "2099-12-20",
        startTime: body?.startTime ?? "10:00",
        endTime: body?.endTime ?? "11:00",
        type: body?.teamId ? "core" : "ob",
        audience: body?.audience ?? "members",
        team: body?.teamId ? { id: body.teamId, name: "Core Team" } : null,
        status: "scheduled",
        createdBy: { id: execUser.id, name: execUser.name },
      },
    });
  }) as typeof fetch;

  try {
    invalidateTeamsCache();

    // 1. Executive creates leads_only meeting -> teamId: null
    const createdLeads = await createMeeting(
      {
        title: "Leadership Sync",
        meetingType: "OB",
        audience: "leads_only",
        teamId: null,
        clubId: "core-team",
        date: "2099-12-20",
        startTime: "10:00",
        endTime: "11:00",
        location: "Room 1",
        attendance: "Optional",
      },
      [],
      execUser,
    );
    assert.equal(createdLeads.audience, "leads_only");
    assert.equal(createdLeads.teamId, null);

    // 2. Reject Executive creating ob_only or members
    await assert.rejects(
      () =>
        createMeeting(
          {
            title: "OB Only",
            meetingType: "OB",
            audience: "ob_only",
            teamId: null,
            clubId: "core-team",
            date: "2099-12-20",
            startTime: "10:00",
            endTime: "11:00",
            location: "Room 1",
            attendance: "Optional",
          },
          [],
          execUser,
        ),
      (err: unknown) => err instanceof ApiServiceError && err.code === "FORBIDDEN",
    );

    // 3. Reject non-team_specific audience with non-null teamId
    await assert.rejects(
      () =>
        createMeeting(
          {
            title: "Invalid Combo",
            meetingType: "Core Team",
            audience: "members",
            teamId: "uuid-core-1",
            clubId: "core-team",
            date: "2099-12-20",
            startTime: "10:00",
            endTime: "11:00",
            location: "Room 1",
            attendance: "Optional",
          },
          [],
          facultyUser,
        ),
      (err: unknown) =>
        err instanceof ApiServiceError && err.code === "VALIDATION_ERROR",
    );

    // 4. Transition leads_only -> team_specific on update
    const updatedToTeam = await updateMeeting(
      {
        id: createdLeads.id,
        title: "Core Sync",
        meetingType: "Core Team",
        audience: "team_specific",
        teamId: "uuid-core-1",
        clubId: "core-team",
        date: "2099-12-20",
        startTime: "10:00",
        endTime: "11:00",
        location: "Room 1",
        attendance: "Optional",
      },
      [createdLeads],
      execUser,
    );
    assert.equal(updatedToTeam.audience, "team_specific");
    assert.equal(updatedToTeam.teamId, "uuid-core-1");

    // 5. Transition team_specific -> leads_only on update (clears teamId to null)
    const updatedToLeads = await updateMeeting(
      {
        id: createdLeads.id,
        title: "Back to Leads",
        meetingType: "OB",
        audience: "leads_only",
        teamId: null,
        clubId: "core-team",
        date: "2099-12-20",
        startTime: "10:00",
        endTime: "11:00",
        location: "Room 1",
        attendance: "Optional",
      },
      [updatedToTeam],
      execUser,
    );
    assert.equal(updatedToLeads.audience, "leads_only");
    assert.equal(updatedToLeads.teamId, null);

    // 6. fetchMeetings preserves backend audience
    const fetched = await fetchMeetings("2099-12-01", "2099-12-31");
    assert.equal(fetched[0].audience, "leads_only");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("EventModal renders role-scoped Audience options and hides team controls for non-team_specific audiences", () => {
  // Executive: only leads_only & team_specific
  const execHtml = renderToStaticMarkup(
    React.createElement(EventModal, {
      theme: "light",
      palette: THEME_TOKENS.light,
      currentUser: execUser,
      clubs: CLUBS,
      backendTeams: mockTeams,
      existingEvents: [],
      ghostRanges: [],
      defaultDateKey: "2099-12-20",
      onClose: () => {},
      onSubmitMeeting: async () => {},
      onSubmitGhostRange: async () => {},
      onSubmitAnnouncement: async () => {},
      onMarkGhostCoordinated: () => {},
    }),
  );
  assert.match(execHtml, /value="leads_only"[^>]*>Leadership</);
  assert.match(execHtml, /value="team_specific"[^>]*>Specific Team</);
  assert.equal(execHtml.includes('value="ob_only"'), false);
  assert.equal(execHtml.includes('value="members"'), false);

  // Team Lead: only team_specific
  const tlHtml = renderToStaticMarkup(
    React.createElement(EventModal, {
      theme: "light",
      palette: THEME_TOKENS.light,
      currentUser: tlUser,
      clubs: CLUBS,
      backendTeams: mockTeams,
      existingEvents: [],
      ghostRanges: [],
      defaultDateKey: "2099-12-20",
      onClose: () => {},
      onSubmitMeeting: async () => {},
      onSubmitGhostRange: async () => {},
      onSubmitAnnouncement: async () => {},
      onMarkGhostCoordinated: () => {},
    }),
  );
  assert.match(tlHtml, /value="team_specific"[^>]*>Specific Team</);
  assert.equal(tlHtml.includes('value="leads_only"'), false);
  assert.equal(tlHtml.includes('value="uuid-sub-1"'), true);
  assert.equal(tlHtml.includes('value="uuid-core-1"'), false);

  // Editing a leads_only meeting hides team controls
  const editLeadsHtml = renderToStaticMarkup(
    React.createElement(EventModal, {
      theme: "light",
      palette: THEME_TOKENS.light,
      currentUser: execUser,
      clubs: CLUBS,
      backendTeams: mockTeams,
      existingEvents: [],
      ghostRanges: [],
      defaultDateKey: "2099-12-20",
      editingEvent: {
        id: "m-exec-leads",
        title: "Leads Meet",
        meetingType: "OB",
        audience: "leads_only",
        teamId: null,
        clubId: "core-team",
        date: "2099-12-20",
        startTime: "10:00",
        endTime: "11:00",
        location: "Room 1",
        attendance: "Optional",
        organizer: execUser.name,
        createdById: execUser.id,
        description: "",
      },
      onClose: () => {},
      onSubmitMeeting: async () => {},
      onSubmitGhostRange: async () => {},
      onSubmitAnnouncement: async () => {},
      onMarkGhostCoordinated: () => {},
    }),
  );
  assert.equal(editLeadsHtml.includes('aria-label="Meeting Type"'), false);
  assert.equal(editLeadsHtml.includes('aria-label="Core Team"'), false);
  assert.equal(editLeadsHtml.includes('aria-label="Sub Club"'), false);
});
