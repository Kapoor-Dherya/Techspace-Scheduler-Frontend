import { CalendarEvent, MeetingFilterCategory } from '../types/calendar';

export interface MeetingFilterOption {
  id: MeetingFilterCategory;
  label: string;
}

export const REGULAR_MEETING_FILTERS: readonly MeetingFilterOption[] = [
  { id: 'all', label: 'All' },
  { id: 'core', label: 'Core Team' },
  { id: 'subclub', label: 'Sub Club' },
  { id: 'management', label: 'Management' },
] as const;

export function getMeetingFilterCategory(
  event: CalendarEvent
): 'core' | 'subclub' | 'management' | 'unknown' {
  if (event.unresolvedTeam) {
    return 'unknown';
  }
  if (event.backendType === 'ob') {
    return 'management';
  }
  if (event.backendType === 'core') {
    return 'core';
  }
  if (event.backendType === 'subclub') {
    return 'subclub';
  }
  if (event.meetingType === 'OB') {
    return 'management';
  }
  if (event.meetingType === 'Core Team') {
    return 'core';
  }
  if (event.meetingType === 'Sub-Club') {
    return 'subclub';
  }
  return 'unknown';
}

export function matchesMeetingCategoryFilter(
  event: CalendarEvent,
  filter: MeetingFilterCategory
): boolean {
  if (filter === 'all') {
    return true;
  }
  return getMeetingFilterCategory(event) === filter;
}

export function getEventTeamLabel(
  event: CalendarEvent,
  fallbackClubLabel?: string
): string {
  if (event.unresolvedTeam) {
    return 'Unresolved Team';
  }
  if (event.backendType === 'ob' || event.meetingType === 'OB') {
    return event.teamName || 'Management';
  }
  return event.teamName || fallbackClubLabel || 'Team';
}
