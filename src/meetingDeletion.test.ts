import test from "node:test";
import assert from "node:assert/strict";

// Configure mocked browser & environment globals before importing services.
process.env.VITE_API_BASE_URL = "https://mock-backend.test";
(globalThis as any).document = { cookie: "techspace_auth_token=mock-jwt-token" };
(globalThis as any).window = {
  location: { protocol: "https:" },
  dispatchEvent: () => true,
};

const {
  cancelMeeting,
  deleteMeetingPermanently,
  fetchMeetings,
  isBackendConfigured,
  ApiServiceError,
} = await import("./services/calendarService");
const {
  executeMeetingCancel,
  executeMeetingDelete,
} = await import("./utils/meetingActions");
const {
  canCancelMeeting,
  canPermanentlyDeleteMeeting,
} = await import("./utils/permissions");
import type { CalendarEvent, CurrentUser } from "./types/calendar";

const obUser: CurrentUser = {
  id: "user-ob",
  name: "OB User",
  role: "ob",
  authorizedTeams: ["core-team", "web-dev"],
};

const facultyUser: CurrentUser = {
  id: "user-faculty",
  name: "Faculty User",
  role: "faculty",
  authorizedTeams: ["core-team", "web-dev"],
};

const teamLeadUser: CurrentUser = {
  id: "user-lead",
  name: "Team Lead User",
  role: "team_lead",
  authorizedTeams: ["web-dev"],
};

const memberUser: CurrentUser = {
  id: "user-member",
  name: "Member User",
  role: "member",
  authorizedTeams: [],
};

const sampleMeeting: CalendarEvent = {
  id: "mtg-123",
  title: "Weekly Sync",
  shortTitle: "Weekly Sync",
  meetingType: "Sub-Club",
  clubId: "web-dev",
  date: "2026-12-10",
  startTime: "17:00",
  endTime: "18:00",
  location: "Room 101",
  attendance: "Optional",
  organizer: "Team Lead User",
  createdById: "user-lead",
  description: "Sync",
};

function makeJsonResponse(status: number, body: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("backend configuration is detected from environment", () => {
  assert.equal(isBackendConfigured, true);
});

test("executeMeetingDelete sends DELETE request and removes state for OB and Faculty", async () => {
  const calls: { url: string; method?: string; auth?: string | null }[] = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({
      url: String(input),
      method: init?.method,
      auth: headers.get("Authorization"),
    });
    return makeJsonResponse(204, undefined);
  }) as typeof fetch;

  try {
    for (const user of [obUser, facultyUser]) {
      let eventsState = [sampleMeeting];
      let toastMessage = "";
      const ok = await executeMeetingDelete({
        eventId: "mtg-123",
        events: eventsState,
        currentUser: user,
        inFlightIds: new Set<string>(),
        onSuccessRemove: (id) => {
          eventsState = eventsState.filter((ev) => ev.id !== id);
        },
        onToast: (msg) => {
          toastMessage = msg;
        },
      });

      assert.equal(ok, true);
      assert.equal(eventsState.length, 0);
      assert.equal(toastMessage, 'Meeting "Weekly Sync" deleted.');
    }

    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0], {
      url: "https://mock-backend.test/api/v1/meetings/mtg-123",
      method: "DELETE",
      auth: "Bearer mock-jwt-token",
    });
    assert.deepEqual(calls[1], {
      url: "https://mock-backend.test/api/v1/meetings/mtg-123",
      method: "DELETE",
      auth: "Bearer mock-jwt-token",
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("executeMeetingCancel sends POST /cancel request and removes state for authorized team lead", async () => {
  const calls: { url: string; method?: string }[] = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method });
    return makeJsonResponse(200, { success: true, data: { status: "cancelled" } });
  }) as typeof fetch;

  try {
    let eventsState = [sampleMeeting];
    let toastMessage = "";
    const ok = await executeMeetingCancel({
      eventId: "mtg-123",
      events: eventsState,
      currentUser: teamLeadUser,
      inFlightIds: new Set<string>(),
      onSuccessRemove: (id) => {
        eventsState = eventsState.filter((ev) => ev.id !== id);
      },
      onToast: (msg) => {
        toastMessage = msg;
      },
    });

    assert.equal(ok, true);
    assert.equal(eventsState.length, 0);
    assert.equal(toastMessage, 'Meeting "Weekly Sync" cancelled.');
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], {
      url: "https://mock-backend.test/api/v1/meetings/mtg-123/cancel",
      method: "POST",
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("unauthorized delete and cancel actions are rejected without calling fetch", async () => {
  let fetchCalled = false;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async () => {
    fetchCalled = true;
    return makeJsonResponse(200, {});
  }) as typeof fetch;

  try {
    assert.equal(canPermanentlyDeleteMeeting(teamLeadUser), false);
    assert.equal(canPermanentlyDeleteMeeting(memberUser), false);
    assert.equal(canCancelMeeting(memberUser, sampleMeeting), false);

    let eventsState = [sampleMeeting];
    let toastMessage = "";
    const delOk = await executeMeetingDelete({
      eventId: "mtg-123",
      events: eventsState,
      currentUser: teamLeadUser,
      inFlightIds: new Set<string>(),
      onSuccessRemove: (id) => {
        eventsState = eventsState.filter((ev) => ev.id !== id);
      },
      onToast: (msg) => {
        toastMessage = msg;
      },
    });
    assert.equal(delOk, false);
    assert.equal(eventsState.length, 1);
    assert.equal(
      toastMessage,
      "You are not authorized to permanently delete meetings.",
    );

    const cancelOk = await executeMeetingCancel({
      eventId: "mtg-123",
      events: eventsState,
      currentUser: memberUser,
      inFlightIds: new Set<string>(),
      onSuccessRemove: (id) => {
        eventsState = eventsState.filter((ev) => ev.id !== id);
      },
      onToast: (msg) => {
        toastMessage = msg;
      },
    });
    assert.equal(cancelOk, false);
    assert.equal(eventsState.length, 1);
    assert.equal(toastMessage, "You are not authorized to cancel this meeting.");

    await assert.rejects(
      () => deleteMeetingPermanently("mtg-123", teamLeadUser),
      (err: unknown) =>
        err instanceof ApiServiceError && err.status === 403 && err.code === "FORBIDDEN",
    );

    await assert.rejects(
      () => cancelMeeting("mtg-123", [sampleMeeting], memberUser),
      (err: unknown) =>
        err instanceof ApiServiceError && err.status === 403 && err.code === "FORBIDDEN",
    );

    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("executeMeetingDelete preserves local UI state and surfaces toast on API failure", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    makeJsonResponse(500, {
      success: false,
      message: "Database error while deleting meeting",
    })) as typeof fetch;

  let eventsState: CalendarEvent[] = [sampleMeeting];
  let toastMessage: string | null = null;

  try {
    const ok = await executeMeetingDelete({
      eventId: "mtg-123",
      events: eventsState,
      currentUser: facultyUser,
      inFlightIds: new Set<string>(),
      onSuccessRemove: (id) => {
        eventsState = eventsState.filter((ev) => ev.id !== id);
      },
      onToast: (msg) => {
        toastMessage = msg;
      },
    });

    assert.equal(ok, false);
    assert.equal(eventsState.length, 1);
    assert.equal(eventsState[0].id, "mtg-123");
    assert.equal(toastMessage, "Database error while deleting meeting");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rapid repeated clicks do not trigger duplicate deletion or cancellation requests", async () => {
  let fetchCount = 0;
  let resolveFetch!: (res: Response) => void;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (() => {
    fetchCount += 1;
    return new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });
  }) as typeof fetch;

  try {
    let eventsState = [sampleMeeting];
    const inFlightIds = new Set<string>();

    const first = executeMeetingDelete({
      eventId: "mtg-123",
      events: eventsState,
      currentUser: facultyUser,
      inFlightIds,
      onSuccessRemove: (id) => {
        eventsState = eventsState.filter((ev) => ev.id !== id);
      },
      onToast: () => {},
    });

    const second = executeMeetingDelete({
      eventId: "mtg-123",
      events: eventsState,
      currentUser: facultyUser,
      inFlightIds,
      onSuccessRemove: (id) => {
        eventsState = eventsState.filter((ev) => ev.id !== id);
      },
      onToast: () => {},
    });

    assert.equal(fetchCount, 1);
    resolveFetch(makeJsonResponse(204, undefined));

    const [firstOk, secondOk] = await Promise.all([first, second]);
    assert.equal(firstOk, true);
    assert.equal(secondOk, false);
    assert.equal(eventsState.length, 0);
    assert.equal(inFlightIds.has("mtg-123"), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("fetchMeetings filters out cancelled meetings on refresh (single & chunked ranges)", async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/v1/teams")) {
      return makeJsonResponse(200, { success: true, data: { items: [] } });
    }
    return makeJsonResponse(200, {
      success: true,
      data: {
        items: [
          {
            id: "mtg-active",
            topic: "Active Meeting",
            date: "2026-12-10",
            startTime: "10:00",
            endTime: "11:00",
            status: "scheduled",
          },
          {
            id: "mtg-cancelled",
            topic: "Cancelled Meeting",
            date: "2026-12-11",
            startTime: "12:00",
            endTime: "13:00",
            status: "cancelled",
          },
          {
            id: "mtg-canceled-us",
            topic: "Canceled Meeting US",
            date: "2026-12-12",
            startTime: "14:00",
            endTime: "15:00",
            status: "canceled",
          },
        ],
      },
    });
  }) as typeof fetch;

  try {
    // Single request range (<= 60 days)
    const shortRange = await fetchMeetings("2026-12-01", "2026-12-31");
    assert.deepEqual(
      shortRange.map((m) => m.id),
      ["mtg-active"],
    );

    // Chunked range (> 60 days)
    const longRange = await fetchMeetings("2026-10-01", "2027-01-15");
    assert.deepEqual(
      longRange.map((m) => m.id),
      ["mtg-active"],
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
