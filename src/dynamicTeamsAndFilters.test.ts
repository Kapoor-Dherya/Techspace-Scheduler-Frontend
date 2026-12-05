import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Configure mocked browser & environment globals before importing services.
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
  createMeeting,
  updateMeeting,
  fetchMeetings,
  ApiServiceError,
} = await import("./services/calendarService");
const {
  fetchTeams,
  invalidateTeamsCache,
  subscribeTeamsChanged,
} = await import("./services/teamService");
const {
  REGULAR_MEETING_FILTERS,
  getMeetingFilterCategory,
  matchesMeetingCategoryFilter,
  getEventTeamLabel,
} = await import("./utils/meetingFilters");
const {
  canCreateMeeting,
  canCreateMeetingForTeamId,
  canCreateAnyMeeting,
} = await import("./utils/permissions");
const { LeftPanel } = await import("./components/LeftPanel");
const { RightPanel } = await import("./components/RightPanel");
const { AllMeetsView } = await import("./components/AllMeetsView");
const { EventModal } = await import("./components/EventModal");
const { THEME_TOKENS } = await import("./theme/calendarTheme");
const { CLUBS } = await import("./data/mockEvents");

import type { CalendarEvent, CurrentUser } from "./types/calendar";
import type { Team } from "./services/teamService";

const mockTeamsInitial: Team[] = [
  {
    id: "uuid-core-1",
    name: "Core Team",
    type: "core",
    description: "Main core",
    leads: [],
    memberCount: 5,
  },
  {
    id: "uuid-core-2",
    name: "Systems Core",
    type: "core",
    description: "Systems core",
    leads: [{ id: "user-tl-multi", name: "Multi Lead" }],
    memberCount: 4,
  },
  {
    id: "uuid-sub-1",
    name: "Web Dev",
    type: "subclub",
    description: "Web",
    leads: [{ id: "user-tl-multi", name: "Multi Lead" }],
    memberCount: 10,
  },
  {
    id: "uuid-sub-2",
    name: "AI Research Club",
    type: "subclub",
    description: "AI",
    leads: [],
    memberCount: 8,
  },
];

const facultyUser: CurrentUser = {
  id: "user-faculty-1",
  name: "Dr. Priya Nair",
  role: "faculty",
  authorizedTeams: ["core-team", "web-dev", "design", "operations", "announcements"],
  authorizedTeamIds: mockTeamsInitial.map((t) => t.id),
};

const obUser: CurrentUser = {
  id: "user-ob-1",
  name: "Ananya Rao",
  role: "ob",
  authorizedTeams: ["core-team", "web-dev", "design", "operations", "announcements"],
  authorizedTeamIds: mockTeamsInitial.map((t) => t.id),
};

const multiTeamLeadUser: CurrentUser = {
  id: "user-tl-multi",
  name: "Multi Lead",
  role: "team_lead",
  authorizedTeams: ["web-dev"],
  authorizedTeamIds: ["uuid-core-2", "uuid-sub-1"],
};

const executiveUser: CurrentUser = {
  id: "user-exec-1",
  name: "Rohan Mehta",
  role: "executive",
  authorizedTeams: [],
  authorizedTeamIds: [],
};

const memberUser: CurrentUser = {
  id: "user-member-1",
  name: "Samira Patel",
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

test("teamService cache invalidation notifies subscribers and fetches newly created/renamed/deleted teams", async () => {
  let currentTeams = [...mockTeamsInitial];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (String(input).includes("/api/v1/teams")) {
      return makeJsonResponse(200, { success: true, data: { items: currentTeams } });
    }
    return makeJsonResponse(404, {});
  }) as typeof fetch;

  let notified = 0;
  const unsub = subscribeTeamsChanged(() => {
    notified += 1;
  });

  try {
    invalidateTeamsCache();
    const first = await fetchTeams();
    assert.equal(first.length, 4);

    // Simulate creating a new Core Team + deleting AI Research Club + renaming Systems Core
    currentTeams = [
      currentTeams[0],
      { ...currentTeams[1], name: "Platform Core" },
      currentTeams[2],
      {
        id: "uuid-core-new",
        name: "Security Core",
        type: "core",
        description: "New core team",
        leads: [],
        memberCount: 1,
      },
    ];

    invalidateTeamsCache();
    assert.equal(notified, 2);

    const refreshed = await fetchTeams();
    assert.equal(refreshed.length, 4);
    assert.equal(refreshed.some((t) => t.id === "uuid-core-new" && t.name === "Security Core"), true);
    assert.equal(refreshed.some((t) => t.id === "uuid-core-2" && t.name === "Platform Core"), true);
    assert.equal(refreshed.some((t) => t.id === "uuid-sub-2"), false);
  } finally {
    unsub();
    globalThis.fetch = originalFetch;
  }
});

test("createMeeting and updateMeeting submit backend team UUIDs, null for OB, and reject missing/deleted teams", async () => {
  const calls: { url: string; method?: string; body?: any }[] = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method: init?.method, body });

    if (url.includes("/api/v1/teams")) {
      return makeJsonResponse(200, { success: true, data: { items: mockTeamsInitial } });
    }
    return makeJsonResponse(200, {
      success: true,
      data: {
        id: "mtg-saved",
        topic: body?.topic ?? "Saved",
        date: body?.date ?? "2099-12-20",
        startTime: body?.startTime ?? "10:00",
        endTime: body?.endTime ?? "11:00",
        type: body?.teamId ? "core" : "ob",
        team: body?.teamId ? { id: body.teamId, name: "Systems Core" } : null,
        location: body?.location ?? "Room 1",
        createdBy: { id: facultyUser.id, name: facultyUser.name },
        status: "scheduled",
      },
    });
  }) as typeof fetch;

  try {
    invalidateTeamsCache();

    // 1. Core Team meeting -> sends exact Core Team UUID
    const coreCreated = await createMeeting(
      {
        title: "Systems Sync",
        meetingType: "Core Team",
        teamId: "uuid-core-2",
        clubId: "core-team",
        date: "2099-12-20",
        startTime: "10:00",
        endTime: "11:00",
        location: "Room 101",
        attendance: "Mandatory",
      },
      [],
      multiTeamLeadUser,
    );
    assert.equal(coreCreated.teamId, "uuid-core-2");
    assert.equal(coreCreated.teamName, "Systems Core");

    // 2. OB Meet -> sends teamId: null
    await createMeeting(
      {
        title: "OB Sync",
        meetingType: "OB",
        teamId: null,
        clubId: "core-team",
        date: "2099-12-21",
        startTime: "10:00",
        endTime: "11:00",
        location: "Room 101",
        attendance: "Mandatory",
      },
      [],
      obUser,
    );

    // 3. Missing teamId for Core Team -> rejects with VALIDATION_ERROR (never silently null)
    await assert.rejects(
      () =>
        createMeeting(
          {
            title: "Missing Team",
            meetingType: "Core Team",
            teamId: "",
            clubId: "core-team",
            date: "2099-12-22",
            startTime: "10:00",
            endTime: "11:00",
            location: "Room 101",
            attendance: "Optional",
          },
          [],
          facultyUser,
        ),
      (err: unknown) => err instanceof ApiServiceError && err.code === "VALIDATION_ERROR",
    );

    // 4. Deleted / unknown teamId -> rejects with UNRESOLVED_TEAM
    await assert.rejects(
      () =>
        createMeeting(
          {
            title: "Deleted Team",
            meetingType: "Sub-Club",
            teamId: "uuid-deleted-999",
            clubId: "web-dev",
            date: "2099-12-22",
            startTime: "10:00",
            endTime: "11:00",
            location: "Room 101",
            attendance: "Optional",
          },
          [],
          facultyUser,
        ),
      (err: unknown) => err instanceof ApiServiceError && err.code === "UNRESOLVED_TEAM",
    );

    // 5. Update meeting preserves/updates team UUID
    await updateMeeting(
      {
        id: "mtg-saved",
        title: "Updated Systems Sync",
        meetingType: "Core Team",
        teamId: "uuid-core-1",
        clubId: "core-team",
        date: "2099-12-20",
        startTime: "10:00",
        endTime: "11:00",
        location: "Room 101",
        attendance: "Optional",
      },
      [coreCreated],
      facultyUser,
    );

    const postCalls = calls.filter((c) => c.method === "POST");
    assert.equal(postCalls.length, 2);
    assert.equal(postCalls[0].body.teamId, "uuid-core-2");
    assert.equal(postCalls[1].body.teamId, null);

    const patchCalls = calls.filter((c) => c.method === "PATCH");
    assert.equal(patchCalls.length, 1);
    assert.equal(patchCalls[0].body.teamId, "uuid-core-1");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("fetchMeetings preserves backend teamName, teamId, backendType, and flags unresolved non-OB meetings", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (String(input).includes("/api/v1/teams")) {
      return makeJsonResponse(200, { success: true, data: { items: mockTeamsInitial } });
    }
    return makeJsonResponse(200, {
      success: true,
      data: {
        items: [
          {
            id: "m-ai",
            topic: "AI Paper Reading",
            date: "2099-12-20",
            startTime: "10:00",
            endTime: "11:00",
            type: "subclub",
            team: { id: "uuid-sub-2", name: "AI Research Club" },
            status: "scheduled",
            createdBy: { id: obUser.id, name: obUser.name },
          },
          {
            id: "m-ob-fac",
            topic: "Faculty Review",
            date: "2099-12-21",
            startTime: "12:00",
            endTime: "13:00",
            type: "ob",
            team: null,
            status: "scheduled",
            createdBy: { id: facultyUser.id, name: facultyUser.name },
          },
          {
            id: "m-unresolved",
            topic: "Orphaned Team Meet",
            date: "2099-12-22",
            startTime: "14:00",
            endTime: "15:00",
            type: "core",
            team: null,
            status: "scheduled",
            createdBy: { id: facultyUser.id, name: facultyUser.name },
          },
        ],
      },
    });
  }) as typeof fetch;

  try {
    invalidateTeamsCache();
    const events = await fetchMeetings("2099-12-01", "2099-12-31");
    assert.equal(events.length, 3);
    assert.equal(events[0].teamName, "AI Research Club");
    assert.equal(events[0].teamId, "uuid-sub-2");
    assert.equal(events[0].backendType, "subclub");
    assert.equal(events[0].unresolvedTeam, false);

    assert.equal(events[1].backendType, "ob");
    assert.equal(events[1].teamId, null);
    assert.equal(getMeetingFilterCategory(events[1]), "management");

    assert.equal(events[2].unresolvedTeam, true);
    assert.equal(getMeetingFilterCategory(events[2]), "unknown");
    assert.equal(matchesMeetingCategoryFilter(events[2], "core"), false);
    assert.equal(matchesMeetingCategoryFilter(events[2], "management"), false);
    assert.equal(matchesMeetingCategoryFilter(events[2], "all"), true);
    assert.equal(getEventTeamLabel(events[2]), "Unresolved Team");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Exactly 4 regular meeting filters exist in order and classify all backend meeting types accurately", () => {
  assert.deepEqual(
    REGULAR_MEETING_FILTERS.map((f) => f.label),
    ["All", "Core Team", "Sub Club", "Management"],
  );

  const sampleEvents: CalendarEvent[] = [
    {
      id: "e-core-fac",
      title: "Faculty-created Core",
      meetingType: "Core Team",
      backendType: "core",
      teamId: "uuid-core-2",
      teamName: "Systems Core",
      clubId: "core-team",
      date: "2099-12-20",
      startTime: "10:00",
      endTime: "11:00",
      location: "R1",
      attendance: "Optional",
      organizer: facultyUser.name,
      createdById: facultyUser.id,
      description: "",
    },
    {
      id: "e-sub-ob",
      title: "OB-created Sub Club",
      meetingType: "Sub-Club",
      backendType: "subclub",
      teamId: "uuid-sub-2",
      teamName: "AI Research Club",
      clubId: "core-team",
      date: "2099-12-20",
      startTime: "11:00",
      endTime: "12:00",
      location: "R2",
      attendance: "Optional",
      organizer: obUser.name,
      createdById: obUser.id,
      description: "",
    },
    {
      id: "e-mgmt-fac",
      title: "Faculty Teamless OB",
      meetingType: "OB",
      backendType: "ob",
      teamId: null,
      teamName: null,
      clubId: "core-team",
      date: "2099-12-20",
      startTime: "12:00",
      endTime: "13:00",
      location: "R3",
      attendance: "Optional",
      organizer: facultyUser.name,
      createdById: facultyUser.id,
      description: "",
    },
    {
      id: "e-mgmt-ob",
      title: "OB Teamless OB",
      meetingType: "OB",
      backendType: "ob",
      teamId: null,
      teamName: null,
      clubId: "core-team",
      date: "2099-12-20",
      startTime: "13:00",
      endTime: "14:00",
      location: "R4",
      attendance: "Optional",
      organizer: obUser.name,
      createdById: obUser.id,
      description: "",
    },
  ];

  assert.equal(sampleEvents.filter((e) => matchesMeetingCategoryFilter(e, "all")).length, 4);
  assert.deepEqual(
    sampleEvents.filter((e) => matchesMeetingCategoryFilter(e, "core")).map((e) => e.id),
    ["e-core-fac"],
  );
  assert.deepEqual(
    sampleEvents.filter((e) => matchesMeetingCategoryFilter(e, "subclub")).map((e) => e.id),
    ["e-sub-ob"],
  );
  assert.deepEqual(
    sampleEvents.filter((e) => matchesMeetingCategoryFilter(e, "management")).map((e) => e.id),
    ["e-mgmt-fac", "e-mgmt-ob"],
  );
});

test("LeftPanel and AllMeetsView render exactly 4 mutually exclusive filters with All selected by default", () => {
  const leftHtml = renderToStaticMarkup(
    React.createElement(LeftPanel, {
      theme: "light",
      palette: THEME_TOKENS.light,
      miniYear: 2026,
      miniMonthIndex: 11,
      onPrevMiniMonth: () => {},
      onNextMiniMonth: () => {},
      selectedDateKey: null,
      todayDateKey: "2026-12-04",
      onSelectDate: () => {},
      events: [],
      ghostRanges: [],
      selectedDateMeetingCount: 0,
      clubs: CLUBS,
      activeMeetingFilter: "all",
      onSelectMeetingFilter: () => {},
    }),
  );

  assert.equal((leftHtml.match(/role="radio"/g) || []).length, 4);
  assert.equal((leftHtml.match(/aria-checked="true"/g) || []).length, 1);
  assert.equal(leftHtml.includes(">All<"), true);
  assert.equal(leftHtml.includes(">Core Team<"), true);
  assert.equal(leftHtml.includes(">Sub Club<"), true);
  assert.equal(leftHtml.includes(">Management<"), true);
  assert.equal(leftHtml.includes("All Clubs"), false);

  const allMeetsHtml = renderToStaticMarkup(
    React.createElement(AllMeetsView, {
      theme: "light",
      palette: THEME_TOKENS.light,
      currentUser: facultyUser,
      events: [],
      clubs: CLUBS,
      todayDateKey: "2026-12-04",
      onEditEvent: () => {},
      onDeleteEvent: () => {},
      onUpdateEventMom: () => {},
    }),
  );

  assert.equal((allMeetsHtml.match(/role="radio"/g) || []).length, 4);
  assert.equal((allMeetsHtml.match(/aria-checked="true"/g) || []).length, 1);
  assert.equal(allMeetsHtml.includes(">All<"), true);
  assert.equal(allMeetsHtml.includes(">Core Team<"), true);
  assert.equal(allMeetsHtml.includes(">Sub Club<"), true);
  assert.equal(allMeetsHtml.includes(">Management<"), true);
});

test("EventModal renders dynamic Core Team & Sub Club dropdowns per role and hides team dropdown for OB Meet", () => {
  // 1. Faculty / OB: Core Team shows both Core Teams with UUID values
  const facCoreHtml = renderToStaticMarkup(
    React.createElement(EventModal, {
      theme: "light",
      palette: THEME_TOKENS.light,
      currentUser: facultyUser,
      clubs: CLUBS,
      backendTeams: mockTeamsInitial,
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
  assert.equal(facCoreHtml.includes('aria-label="Audience"'), true);
  assert.match(facCoreHtml, /value="ob_only"[^>]*>OB Only</);
  assert.match(facCoreHtml, /value="leads_only"[^>]*>Leadership</);
  assert.match(facCoreHtml, /value="members"[^>]*>Society-wide</);
  assert.match(facCoreHtml, /value="team_specific"[^>]*>Specific Team</);
  assert.equal(facCoreHtml.includes('value="uuid-core-1"'), true);
  assert.equal(facCoreHtml.includes('value="uuid-core-2"'), true);
  assert.equal(facCoreHtml.includes(">Systems Core<"), true);

  // 2. Team Lead: no OB Meet option, sees only authorized Core Team (uuid-core-2)
  const tlHtml = renderToStaticMarkup(
    React.createElement(EventModal, {
      theme: "light",
      palette: THEME_TOKENS.light,
      currentUser: multiTeamLeadUser,
      clubs: CLUBS,
      backendTeams: mockTeamsInitial,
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
  assert.equal(tlHtml.includes('value="OB"'), false);
  assert.equal(tlHtml.includes('value="uuid-core-2"'), true);
  assert.equal(tlHtml.includes('value="uuid-core-1"'), false);

  // 3. Editing an OB Meet hides the second team dropdown
  const editObHtml = renderToStaticMarkup(
    React.createElement(EventModal, {
      theme: "light",
      palette: THEME_TOKENS.light,
      currentUser: obUser,
      clubs: CLUBS,
      backendTeams: mockTeamsInitial,
      existingEvents: [],
      ghostRanges: [],
      defaultDateKey: "2099-12-20",
      editingEvent: {
        id: "mtg-edit-ob",
        title: "OB Review",
        meetingType: "OB",
        backendType: "ob",
        teamId: null,
        clubId: "core-team",
        date: "2099-12-20",
        startTime: "10:00",
        endTime: "11:00",
        location: "Room 1",
        attendance: "Optional",
        organizer: obUser.name,
        createdById: obUser.id,
        description: "",
      },
      onClose: () => {},
      onSubmitMeeting: async () => {},
      onSubmitGhostRange: async () => {},
      onSubmitAnnouncement: async () => {},
      onMarkGhostCoordinated: () => {},
    }),
  );
  assert.equal(editObHtml.includes('aria-label="Core Team"'), false);
  assert.equal(editObHtml.includes('aria-label="Sub Club"'), false);

  // 4. Empty Core Team category shows empty state
  const emptyCoreHtml = renderToStaticMarkup(
    React.createElement(EventModal, {
      theme: "light",
      palette: THEME_TOKENS.light,
      currentUser: facultyUser,
      clubs: CLUBS,
      backendTeams: mockTeamsInitial.filter((t) => t.type === "subclub"),
      existingEvents: [],
      ghostRanges: [],
      defaultDateKey: "2099-12-20",
      editingEvent: {
        id: "mtg-empty-core",
        title: "Old Core",
        meetingType: "Core Team",
        backendType: "core",
        teamId: "uuid-deleted",
        clubId: "core-team",
        date: "2099-12-20",
        startTime: "10:00",
        endTime: "11:00",
        location: "Room 1",
        attendance: "Optional",
        organizer: facultyUser.name,
        createdById: facultyUser.id,
        description: "",
      },
      onClose: () => {},
      onSubmitMeeting: async () => {},
      onSubmitGhostRange: async () => {},
      onSubmitAnnouncement: async () => {},
      onMarkGhostCoordinated: () => {},
    }),
  );
  assert.equal(emptyCoreHtml.includes("No Core Teams available"), true);
});

test("RightPanel displays actual backend teamName and role-based team selection rules are enforced", () => {
  const aiEvent: CalendarEvent = {
    id: "mtg-ai",
    title: "AI Sync",
    meetingType: "Sub-Club",
    backendType: "subclub",
    teamId: "uuid-sub-2",
    teamName: "AI Research Club",
    clubId: "core-team",
    date: "2099-12-20",
    startTime: "10:00",
    endTime: "11:00",
    location: "Lab 1",
    attendance: "Optional",
    organizer: facultyUser.name,
    createdById: facultyUser.id,
    description: "AI discussion",
  };

  const rightHtml = renderToStaticMarkup(
    React.createElement(RightPanel, {
      theme: "light",
      palette: THEME_TOKENS.light,
      currentUser: memberUser,
      todayDateKey: "2026-12-04",
      selectedDateKey: "2099-12-20",
      dayEvents: [aiEvent],
      dayGhostRanges: [],
      upcomingEvents: [],
      selectedEvent: aiEvent,
      clubs: CLUBS,
      onSelectEvent: () => {},
      onSelectDate: () => {},
      onClosePanel: () => {},
      onOpenAdminModal: () => {},
      onEditEvent: () => {},
      onDeleteEvent: () => {},
      onUpdateEventMom: () => {},
      onEditGhostRange: () => {},
      onDeleteGhostRange: () => {},
      onConvertGhostRange: () => {},
    }),
  );
  assert.equal(rightHtml.includes("AI Research Club"), true);

  // Role-based team selection checks
  assert.equal(canCreateAnyMeeting(facultyUser), true);
  assert.equal(canCreateAnyMeeting(obUser), true);
  assert.equal(canCreateAnyMeeting(multiTeamLeadUser), false);
  assert.equal(canCreateMeetingForTeamId(multiTeamLeadUser, "uuid-core-2"), true);
  assert.equal(canCreateMeetingForTeamId(multiTeamLeadUser, "uuid-sub-1"), true);
  assert.equal(canCreateMeetingForTeamId(multiTeamLeadUser, "uuid-core-1"), false);
  assert.equal(canCreateMeeting(executiveUser), true);
  assert.equal(canCreateMeeting(memberUser), false);
});

test("AllMeetsView hides Period selector on Today tab, right-aligns date, shows only today meetings, and restores Period on Past/Upcoming", () => {
  const mixedEvents: CalendarEvent[] = [
    {
      id: "mtg-yesterday",
      title: "Yesterday Meet",
      meetingType: "Core Team",
      backendType: "core",
      teamId: "uuid-core-1",
      teamName: "Core Team",
      clubId: "core-team",
      date: "2026-12-03",
      startTime: "10:00",
      endTime: "11:00",
      location: "Room 1",
      attendance: "Optional",
      organizer: facultyUser.name,
      createdById: facultyUser.id,
      description: "",
    },
    {
      id: "mtg-today",
      title: "Today Standup",
      meetingType: "Sub-Club",
      backendType: "subclub",
      teamId: "uuid-sub-1",
      teamName: "Web Dev",
      clubId: "web-dev",
      date: "2026-12-04",
      startTime: "14:00",
      endTime: "15:00",
      location: "Lab 204",
      attendance: "Optional",
      organizer: facultyUser.name,
      createdById: facultyUser.id,
      description: "",
    },
    {
      id: "mtg-tomorrow",
      title: "Tomorrow Sync",
      meetingType: "OB",
      backendType: "ob",
      teamId: null,
      teamName: null,
      clubId: "core-team",
      date: "2026-12-05",
      startTime: "16:00",
      endTime: "17:00",
      location: "Room 2",
      attendance: "Optional",
      organizer: facultyUser.name,
      createdById: facultyUser.id,
      description: "",
    },
  ];

  // 1. Today tab (light & dark): no Period label/selector, right-aligned date, only today's meeting
  for (const themeMode of ["light", "dark"] as const) {
    const todayHtml = renderToStaticMarkup(
      React.createElement(AllMeetsView, {
        theme: themeMode,
        palette: THEME_TOKENS[themeMode],
        currentUser: facultyUser,
        events: mixedEvents,
        clubs: CLUBS,
        todayDateKey: "2026-12-04",
        initialTab: "today",
        onEditEvent: () => {},
        onDeleteEvent: () => {},
        onUpdateEventMom: () => {},
      }),
    );

    assert.equal(todayHtml.includes("Period:"), false);
    assert.equal(todayHtml.includes('aria-label="Time period subfilter"'), false);
    assert.equal(todayHtml.includes("justify-end"), true);
    assert.equal(todayHtml.includes("Friday, Dec 4"), true);
    assert.equal(todayHtml.includes("Today Standup"), true);
    assert.equal(todayHtml.includes("Yesterday Meet"), false);
    assert.equal(todayHtml.includes("Tomorrow Sync"), false);
  }

  // 2. Past Meets & Upcoming tabs: Period label & Day/Week/Month selector are visible
  for (const tab of ["past", "upcoming"] as const) {
    const tabHtml = renderToStaticMarkup(
      React.createElement(AllMeetsView, {
        theme: "light",
        palette: THEME_TOKENS.light,
        currentUser: facultyUser,
        events: mixedEvents,
        clubs: CLUBS,
        todayDateKey: "2026-12-04",
        initialTab: tab,
        onEditEvent: () => {},
        onDeleteEvent: () => {},
        onUpdateEventMom: () => {},
      }),
    );

    assert.equal(tabHtml.includes("Period:"), true);
    assert.equal(tabHtml.includes('aria-label="Time period subfilter"'), true);
    assert.equal(tabHtml.includes(">day<"), true);
    assert.equal(tabHtml.includes(">week<"), true);
    assert.equal(tabHtml.includes(">month<"), true);
  }
});
