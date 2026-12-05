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
  canPublishAnnouncement,
  canPublishAnnouncementForTeamId,
  canEditAnnouncement,
  canDeleteAnnouncement,
} = await import("./utils/permissions");
const {
  publishAnnouncement,
  fetchAnnouncements,
  ApiServiceError,
} = await import("./services/calendarService");
const { EventModal } = await import("./components/EventModal");
const { NavRail } = await import("./components/NavRail");
const { THEME_TOKENS } = await import("./theme/calendarTheme");
const { CLUBS } = await import("./data/mockEvents");

import type { Announcement, CurrentUser } from "./types/calendar";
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
  name: "Dr. Priya Nair",
  role: "faculty",
  authorizedTeams: ["core-team", "web-dev"],
  authorizedTeamIds: ["uuid-core-1", "uuid-sub-1"],
};

const obUser: CurrentUser = {
  id: "u-ob",
  name: "Ananya Rao",
  role: "ob",
  authorizedTeams: ["core-team", "web-dev"],
  authorizedTeamIds: ["uuid-core-1", "uuid-sub-1"],
};

const execUser: CurrentUser = {
  id: "u-exec",
  name: "Rohan Mehta",
  role: "executive",
  authorizedTeams: [],
  authorizedTeamIds: ["uuid-core-1", "uuid-sub-1"],
};

const tlUser: CurrentUser = {
  id: "u-tl",
  name: "Marcus Chen",
  role: "team_lead",
  authorizedTeams: ["web-dev"],
  authorizedTeamIds: ["uuid-sub-1"],
};

const memberUser: CurrentUser = {
  id: "u-mem",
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

test("Announcement publishing & edit/delete permissions match techspace-backend-v2 across all 5 roles", () => {
  // Publishing allowed for Faculty, OB, Executive, Team Lead; denied for Member
  assert.equal(canPublishAnnouncement(facultyUser), true);
  assert.equal(canPublishAnnouncement(obUser), true);
  assert.equal(canPublishAnnouncement(execUser), true);
  assert.equal(canPublishAnnouncement(tlUser), true);
  assert.equal(canPublishAnnouncement(memberUser), false);

  // Society-wide (null teamId): Faculty, OB, Executive allowed; Team Lead & Member denied
  assert.equal(canPublishAnnouncementForTeamId(facultyUser, null), true);
  assert.equal(canPublishAnnouncementForTeamId(obUser, null), true);
  assert.equal(canPublishAnnouncementForTeamId(execUser, null), true);
  assert.equal(canPublishAnnouncementForTeamId(tlUser, null), false);
  assert.equal(canPublishAnnouncementForTeamId(memberUser, null), false);

  // Team-specific: Team Lead only for authorizedTeamIds
  assert.equal(canPublishAnnouncementForTeamId(tlUser, "uuid-sub-1"), true);
  assert.equal(canPublishAnnouncementForTeamId(tlUser, "uuid-core-1"), false);
  assert.equal(canPublishAnnouncementForTeamId(execUser, "uuid-core-1"), true);

  // Executive cannot edit/delete announcements (matches backend permissions.js L77/L82)
  const execOwnedAnn: Announcement = {
    id: "ann-exec",
    clubId: "announcements",
    title: "Exec Notice",
    content: "Details",
    publisherName: execUser.name,
    createdById: execUser.id,
    createdAt: "2026-12-05T00:00:00.000Z",
    isDemoOnly: false,
  };
  assert.equal(canEditAnnouncement(execUser, execOwnedAnn), false);
  assert.equal(canDeleteAnnouncement(execUser, execOwnedAnn), false);
  assert.equal(canEditAnnouncement(facultyUser, execOwnedAnn), true);
  assert.equal(canDeleteAnnouncement(facultyUser, execOwnedAnn), true);
});

test("publishAnnouncement sends backend-compatible payloads and enforces validation & role scope", async () => {
  const calls: { url: string; method?: string; body?: any }[] = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method: init?.method, body });

    if (url.includes("/api/v1/teams")) {
      return makeJsonResponse(200, { success: true, data: { items: mockTeams } });
    }
    if (url.includes("/api/v1/announcements") && init?.method === "POST") {
      return makeJsonResponse(201, {
        success: true,
        data: {
          id: "ann-new-1",
          type: body.teamId ? "team" : "society",
          title: body.title,
          content: body.content,
          priority: body.priority,
          isPinned: body.isPinned,
          team:
            body.teamId === "uuid-sub-1"
              ? { id: "uuid-sub-1", name: "Web Dev" }
              : null,
          createdBy: { id: "u-exec", name: "Rohan Mehta", role: "executive" },
          createdAt: "2026-12-05T10:00:00.000Z",
          updatedAt: "2026-12-05T10:00:00.000Z",
        },
      });
    }

    return makeJsonResponse(404, { success: false, message: "Not found" });
  }) as typeof fetch;

  try {
    // Executive publishes Society-wide announcement
    const societyAnn = await publishAnnouncement(
      {
        title: "Hackathon Registration Open",
        content: "Register by Friday.",
        priority: "urgent",
        isPinned: true,
        teamId: null,
      },
      execUser
    );
    const postCalls = calls.filter((c) => c.method === "POST");
    assert.equal(postCalls.length, 1);
    assert.deepEqual(postCalls[0].body, {
      title: "Hackathon Registration Open",
      content: "Register by Friday.",
      priority: "urgent",
      isPinned: true,
      teamId: null,
    });
    assert.equal(societyAnn.priority, "urgent");
    assert.equal(societyAnn.isPinned, true);
    assert.equal(societyAnn.teamId, null);

    // Team Lead publishes to led team
    const teamAnn = await publishAnnouncement(
      {
        title: "Web Dev Sprint",
        content: "Bring laptops.",
        priority: "normal",
        isPinned: false,
        teamId: "uuid-sub-1",
      },
      tlUser
    );
    assert.equal(teamAnn.teamId, "uuid-sub-1");
    assert.equal(teamAnn.teamName, "Web Dev");

    // Team Lead rejected for Society-wide (teamId: null) or unled team
    await assert.rejects(
      () =>
        publishAnnouncement(
          { title: "Invalid", content: "No team", teamId: null },
          tlUser
        ),
      (err: any) => err instanceof ApiServiceError && err.status === 403
    );
    await assert.rejects(
      () =>
        publishAnnouncement(
          { title: "Invalid", content: "Other team", teamId: "uuid-core-1" },
          tlUser
        ),
      (err: any) => err instanceof ApiServiceError && err.status === 403
    );

    // Member rejected
    await assert.rejects(
      () =>
        publishAnnouncement(
          { title: "Invalid", content: "Member", teamId: null },
          memberUser
        ),
      (err: any) => err instanceof ApiServiceError && err.status === 403
    );

    // Title > 150 chars rejected
    await assert.rejects(
      () =>
        publishAnnouncement(
          { title: "a".repeat(151), content: "Too long", teamId: null },
          facultyUser
        ),
      (err: any) => err instanceof ApiServiceError && err.status === 400
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("fetchAnnouncements preserves type, teamId, teamName, priority, isPinned, updatedAt", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    makeJsonResponse(200, {
      success: true,
      data: {
        items: [
          {
            id: "ann-99",
            title: "Server Maintenance",
            content: "Downtime at midnight.",
            type: "team",
            team: { id: "uuid-sub-1", name: "Web Dev" },
            priority: "urgent",
            isPinned: true,
            createdBy: { id: "u-fac", name: "Dr. Priya Nair", role: "faculty" },
            createdAt: "2026-12-05T08:00:00.000Z",
            updatedAt: "2026-12-05T09:00:00.000Z",
          },
        ],
      },
    })) as typeof fetch;

  try {
    const items = await fetchAnnouncements();
    assert.equal(items.length, 1);
    const mapped = items[0];
    assert.equal(mapped.type, "team");
    assert.equal(mapped.teamId, "uuid-sub-1");
    assert.equal(mapped.teamName, "Web Dev");
    assert.equal(mapped.priority, "urgent");
    assert.equal(mapped.isPinned, true);
    assert.equal(mapped.updatedAt, "2026-12-05T09:00:00.000Z");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("EventModal renders dynamic announcement form for Faculty, Executive, and Team Lead (and hides for Member)", () => {
  const baseProps = {
    theme: "light" as const,
    palette: THEME_TOKENS.light,
    clubs: CLUBS,
    backendTeams: mockTeams,
    existingEvents: [],
    ghostRanges: [],
    defaultDateKey: "2026-12-05",
    initialTab: "announcement" as const,
    onClose: () => {},
    onSubmitMeeting: async () => {},
    onSubmitGhostRange: async () => {},
    onSubmitAnnouncement: async () => {},
    onMarkGhostCoordinated: () => {},
  };

  const facultyHtml = renderToStaticMarkup(
    React.createElement(EventModal, { ...baseProps, currentUser: facultyUser })
  );
  assert.match(facultyHtml, /Announcement Audience/);
  assert.match(facultyHtml, /Society-wide/);
  assert.match(facultyHtml, /Specific Team/);
  assert.match(facultyHtml, /Priority/);
  assert.match(facultyHtml, /Pin announcement/);

  const execHtml = renderToStaticMarkup(
    React.createElement(EventModal, { ...baseProps, currentUser: execUser })
  );
  assert.match(execHtml, /Announcement Audience/);
  assert.match(execHtml, /Society-wide/);

  const tlHtml = renderToStaticMarkup(
    React.createElement(EventModal, { ...baseProps, currentUser: tlUser })
  );
  assert.doesNotMatch(tlHtml, />Society-wide</);
  assert.match(tlHtml, /Web Dev/);
  assert.match(
    tlHtml,
    /Selecting a team categorizes this announcement, but all authenticated users can view all announcements\./
  );

  const memberHtml = renderToStaticMarkup(
    React.createElement(EventModal, { ...baseProps, currentUser: memberUser })
  );
  assert.doesNotMatch(memberHtml, /Announcement Audience/);
});

test("NavRail renders Urgent, Pinned, and teamName/Society-wide labels on announcement cards", () => {
  const announcements: Announcement[] = [
    {
      id: "ann-urgent-pin",
      clubId: "announcements",
      title: "Critical Room Change",
      content: "Moved to Auditorium",
      priority: "urgent",
      isPinned: true,
      teamId: "uuid-sub-1",
      teamName: "Web Dev",
      publisherName: "Marcus Chen",
      createdAt: "2026-12-05T08:00:00.000Z",
      isDemoOnly: false,
    },
    {
      id: "ann-society",
      clubId: "announcements",
      title: "General Meeting",
      content: "All welcome",
      priority: "normal",
      isPinned: false,
      teamId: null,
      teamName: null,
      publisherName: "Ananya Rao",
      createdAt: "2026-12-05T07:00:00.000Z",
      isDemoOnly: false,
    },
  ];

  const html = renderToStaticMarkup(
    React.createElement(NavRail, {
      theme: "light",
      palette: THEME_TOKENS.light,
      activeNav: "calendar",
      onSelectNav: () => {},
      currentUser: memberUser,
      onToggleTheme: () => {},
      todayEvents: [],
      clubs: CLUBS,
      announcements,
      dismissedAnnouncementIds: [],
      onDismissAnnouncement: () => {},
      notifications: [],
      onMarkNotificationRead: () => {},
      onDismissNotification: () => {},
      onSelectEventFromHeader: () => {},
      onLogout: () => {},
      initialBellOpen: true,
    })
  );

  assert.match(html, /Web Dev/);
  assert.match(html, /Urgent/);
  assert.match(html, /Pinned/);
  assert.match(html, /Society-wide/);
});
