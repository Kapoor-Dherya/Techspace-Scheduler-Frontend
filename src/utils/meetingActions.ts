import { CalendarEvent, CurrentUser } from "../types/calendar";
import {
  cancelMeeting,
  deleteMeetingPermanently,
} from "../services/calendarService";
import {
  canCancelMeeting,
  canPermanentlyDeleteMeeting,
} from "./permissions";

export interface MeetingActionContext {
  eventId: string;
  events: CalendarEvent[];
  currentUser: CurrentUser;
  inFlightIds: Set<string>;
  onSuccessRemove: (eventId: string) => void;
  onToast: (message: string) => void;
}

/**
 * Cancels a meeting via the backend API and removes it from local state only
 * after the request succeeds. Prevents duplicate requests for in-flight IDs.
 */
export async function executeMeetingCancel({
  eventId,
  events,
  currentUser,
  inFlightIds,
  onSuccessRemove,
  onToast,
}: MeetingActionContext): Promise<boolean> {
  if (inFlightIds.has(eventId)) return false;

  const target = events.find((ev) => ev.id === eventId);
  if (!target || !canCancelMeeting(currentUser, target)) {
    onToast("You are not authorized to cancel this meeting.");
    return false;
  }

  inFlightIds.add(eventId);
  try {
    await cancelMeeting(eventId, events, currentUser);
    onSuccessRemove(eventId);
    onToast(`Meeting "${target.title}" cancelled.`);
    return true;
  } catch (error) {
    console.error("Failed to cancel meeting:", error);
    onToast(
      error instanceof Error ? error.message : "Failed to cancel meeting.",
    );
    return false;
  } finally {
    inFlightIds.delete(eventId);
  }
}

/**
 * Permanently deletes a meeting via the backend API and removes it from local
 * state only after the request succeeds. Prevents duplicate requests for in-flight IDs.
 */
export async function executeMeetingDelete({
  eventId,
  events,
  currentUser,
  inFlightIds,
  onSuccessRemove,
  onToast,
}: MeetingActionContext): Promise<boolean> {
  if (inFlightIds.has(eventId)) return false;

  const target = events.find((ev) => ev.id === eventId);
  if (!target || !canPermanentlyDeleteMeeting(currentUser)) {
    onToast("You are not authorized to permanently delete meetings.");
    return false;
  }

  inFlightIds.add(eventId);
  try {
    await deleteMeetingPermanently(eventId, currentUser);
    onSuccessRemove(eventId);
    onToast(`Meeting "${target.title}" deleted.`);
    return true;
  } catch (error) {
    console.error("Failed to delete meeting:", error);
    onToast(
      error instanceof Error ? error.message : "Failed to delete meeting.",
    );
    return false;
  } finally {
    inFlightIds.delete(eventId);
  }
}
