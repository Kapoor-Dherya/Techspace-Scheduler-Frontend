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
  canViewAlerts,
  canAccessAdminControls,
  canPublishAnnouncement,
} = await import("./utils/permissions");
const { NavRail } = await import("./components/NavRail");
const { THEME_TOKENS } = await import("./theme/calendarTheme");
const { CLUBS } = await import("./data/mockEvents");

import type { Announcement, CalendarEvent, CurrentUser } from "./types/calendar";

const usersByRole: Record<CurrentUser["role"], CurrentUser> = {
  faculty: {
    id: "u-fac",
    name: "Dr. Priya Nair",
    role: "faculty",
    authorizedTeams: ["core-team", "web-dev"],
  },
  ob: {
    id: "u-ob",
    name: "Ananya Rao",
    role: "ob",
    authorizedTeams: ["core-team", "web-dev"],
  },
  executive: {
    id: "u-exec",
    name: "Rohan Mehta",
    role: "executive",
    authorizedTeams: [],
  },
  team_lead: {
    id: "u-tl",
    name: "Marcus Chen",
    role: "team_lead",
    authorizedTeams: ["web-dev"],
  },
  member: {
    id: "u-mem",
    name: "Samira Patel",
    role: "member",
    authorizedTeams: ["web-dev"],
  },
};

const sampleTodayEvent: CalendarEvent = {
  id: "evt-today-1",
  title: "Daily Standup",
  meetingType: "Sub-Club",
  clubId: "web-dev",
  date: "2026-12-05",
  startTime: "10:00",
  endTime: "10:30",
  location: "Lab 204",
  attendance: "Optional",
  organizer: "Marcus Chen",
  createdById: "u-tl",
  description: "Standup",
};

const sampleAnnouncement: Announcement = {
  id: "ann-1",
  clubId: "announcements",
  title: "General Notice",
  content: "Welcome to TechSpace",
  publisherName: "Ananya Rao",
  createdAt: "2026-12-05T00:00:00.000Z",
  isDemoOnly: false,
};

test("canViewAlerts allows all five authenticated roles without broadening admin permissions", () => {
  for (const [role, user] of Object.entries(usersByRole)) {
    assert.equal(canViewAlerts(user), true, `Expected canViewAlerts=true for ${role}`);
  }

  // Admin & announcement publish permissions remain unchanged for Member;
  // Executive can access meeting creation controls and publish announcements
  assert.equal(canAccessAdminControls(usersByRole.member), false);
  assert.equal(canPublishAnnouncement(usersByRole.member), false);
  assert.equal(canAccessAdminControls(usersByRole.executive), true);
  assert.equal(canPublishAnnouncement(usersByRole.executive), true);
});

test("NavRail renders Alerts bell button on both desktop and mobile for all five roles", () => {
  for (const themeMode of ["light", "dark"] as const) {
    for (const [role, user] of Object.entries(usersByRole)) {
      const html = renderToStaticMarkup(
        React.createElement(NavRail, {
          theme: themeMode,
          palette: THEME_TOKENS[themeMode],
          activeNav: "dashboard",
          onSelectNav: () => {},
          currentUser: user,
          onToggleTheme: () => {},
          todayEvents: [sampleTodayEvent],
          clubs: CLUBS,
          announcements: [sampleAnnouncement],
          dismissedAnnouncementIds: [],
          onDismissAnnouncement: () => {},
          notifications: [],
          onMarkNotificationRead: () => {},
          onDismissNotification: () => {},
          onSelectEventFromHeader: () => {},
          onLogout: () => {},
        }),
      );

      // Desktop rail + mobile nav = 2 Alerts bell buttons
      const bellMatches = html.match(/aria-label="Notifications and announcements"/g) || [];
      assert.equal(
        bellMatches.length,
        2,
        `Expected 2 Alerts bell buttons (desktop + mobile) for ${role} in ${themeMode} mode, got ${bellMatches.length}`,
      );

      // Management Portal remains Faculty-only
      const hasMgmtPortal = html.includes('aria-label="Management Portal"');
      assert.equal(
        hasMgmtPortal,
        role === "faculty",
        `Management Portal visibility mismatch for ${role}`,
      );
    }
  }
});
