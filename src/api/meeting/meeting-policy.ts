/**
 * Meeting access rules shared by the meeting read controller and the RSVP
 * controller.
 *
 * This module is deliberately pure: request handlers resolve the current
 * account and pass it in. Keeping the policy independent of Strapi makes the
 * audience, time and organizer rules testable without booting the CMS.
 */

import {
  MEMBERSHIP_CATEGORIES,
  authorizeResource,
  matchesContentAudience,
  parseAudienceLabels as parseSharedAudienceLabels,
  parseMembershipCategories,
} from '@dlc/domain';
import type { MembershipCategory } from '@dlc/domain';

export { MEMBERSHIP_CATEGORIES };
export type { MembershipCategory };

export const RSVP_RESPONSES = ['going', 'tentative', 'not_going'] as const;

export type RsvpResponse = (typeof RSVP_RESPONSES)[number];

/**
 * Recorded attendance. "Not recorded" is the absence of a record, never a
 * stored guess derived from the RSVP.
 */
export const ATTENDANCE_STATUSES = ['present', 'absent'] as const;

export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export interface PortalMember {
  id: number | string;
  username?: string | null;
  email?: string | null;
  fullName?: string | null;
  blocked?: boolean | null;
  membershipCategories?: unknown;
}

export interface PortalMeeting {
  id: number | string;
  documentId: string;
  title: string;
  slug?: string | null;
  startsAt: string;
  timeZone: string;
  rsvpDeadline?: string | null;
  cancelledAt?: string | null;
  location?: string | null;
  joinUrl?: string | null;
  agenda?: string | null;
  audience?: unknown;
  organizer?: unknown;
  materials?: unknown;
}

export interface RsvpRecord {
  id?: number | string;
  meeting?: unknown;
  member?: unknown;
  response?: unknown;
  respondedAt?: string | null;
}

export interface AttendanceRecord {
  id?: number | string;
  meeting?: unknown;
  member?: unknown;
  status?: unknown;
  recordedAt?: string | null;
}

export interface RosterEntry {
  id: number | string;
  name: string;
  username: string;
  response: RsvpResponse | null;
  respondedAt: string | null;
  attendance: AttendanceStatus | null;
  recordedAt: string | null;
}

/**
 * Display-oriented Content audience parse, shared with the website.
 *
 * Authorization never relies on this lenient result: `matchesAudience` uses the
 * strict matcher from the same shared contract.
 */
export function parseAudienceLabels(value: unknown) {
  return parseSharedAudienceLabels(value);
}

export function isActiveMember(
  member: PortalMember | null | undefined,
): boolean {
  return Boolean(member) && member?.blocked !== true;
}

/** The live account state the shared matcher reads. Never a stored role. */
function audienceAccount(
  member: PortalMember | null | undefined,
): { active: boolean; categories: MembershipCategory[] } | null {
  if (!member) return null;
  return {
    active: isActiveMember(member),
    categories: parseMembershipCategories(member.membershipCategories),
  };
}

/** All members reaches every active account; a category label needs a match. */
export function matchesAudience(
  member: PortalMember | null | undefined,
  audience: unknown,
): boolean {
  const account = audienceAccount(member);
  if (!account?.active) return false;
  return matchesContentAudience(account, audience);
}

export function isPublishedMeeting(meeting: {
  publishedAt?: string | null;
}): boolean {
  return Boolean(meeting?.publishedAt);
}

/**
 * A cancelled meeting keeps its record, roster and attendance history, but is
 * no longer an event members can join or respond to.
 */
export function isCancelledMeeting(meeting: {
  cancelledAt?: string | null;
}): boolean {
  return Boolean(meeting?.cancelledAt);
}

/**
 * Responses stay open until the start; the optional deadline never blocks and a
 * cancelled meeting closes immediately so a forged request cannot slip a
 * response in before the original start time.
 */
export function isRsvpOpen(
  meeting: Pick<PortalMeeting, 'startsAt' | 'cancelledAt'>,
  now: Date = new Date(),
): boolean {
  if (isCancelledMeeting(meeting)) return false;
  const start = Date.parse(meeting.startsAt);
  if (Number.isNaN(start)) return false;
  return now.getTime() < start;
}

export function validateRsvpResponse(value: unknown): RsvpResponse | null {
  return typeof value === 'string' &&
    (RSVP_RESPONSES as readonly string[]).includes(value)
    ? (value as RsvpResponse)
    : null;
}

export function validateAttendanceStatus(
  value: unknown,
): AttendanceStatus | null {
  return typeof value === 'string' &&
    (ATTENDANCE_STATUSES as readonly string[]).includes(value)
    ? (value as AttendanceStatus)
    : null;
}

/**
 * Organizer authority is separate from category membership: a designated
 * organizer can read their own meeting even when they are outside its audience.
 * Everyone else still needs a matching Content audience.
 */
export function canReadMeeting(
  member: PortalMember | null | undefined,
  meeting: Pick<PortalMeeting, 'audience' | 'organizer'>,
): boolean {
  return (
    matchesAudience(member, meeting.audience) ||
    canManageMeeting(member, meeting)
  );
}

/** Only the designated organizer can read the roster for this meeting. */
export function canManageMeeting(
  member: PortalMember | null | undefined,
  meeting: Pick<PortalMeeting, 'organizer'>,
): boolean {
  if (!member || !isActiveMember(member)) return false;

  const organizer = meeting.organizer as { id?: unknown } | null | undefined;
  const organizerId =
    organizer && typeof organizer === 'object' ? organizer.id : organizer;
  if (organizerId === undefined || organizerId === null) return false;

  return String(organizerId) === String(member.id);
}

/** One stable key per member and meeting backs the unique RSVP constraint. */
export function rsvpKey(
  meeting: Pick<PortalMeeting, 'id'>,
  member: Pick<PortalMember, 'id'>,
): string {
  return `${String(meeting.id)}:${String(member.id)}`;
}

/** The same stable per-member-per-meeting key for the separate attendance record. */
export function attendanceKey(
  meeting: Pick<PortalMeeting, 'id'>,
  member: Pick<PortalMember, 'id'>,
): string {
  return `${String(meeting.id)}:${String(member.id)}`;
}

export function meetingIdOf(value: unknown): string | null {
  if (typeof value === 'string' || typeof value === 'number') {
    return String(value);
  }
  if (value && typeof value === 'object' && 'id' in value) {
    const id = (value as { id?: unknown }).id;
    return typeof id === 'string' || typeof id === 'number' ? String(id) : null;
  }
  return null;
}

export const MATERIAL_ACCESS_LEVELS = [
  'public',
  'member',
  'board_only',
] as const;

export type MaterialAccessLevel = (typeof MATERIAL_ACCESS_LEVELS)[number];

/**
 * Materials follow the shared Content-audience and legacy fail-closed rule
 * (`@dlc/domain`, ADR 0010), which the website's document library and download
 * proxy use too:
 *
 * - `public`: readable by the signed-in member viewing the meeting.
 * - explicit Content audience: the member's live categories must intersect it.
 * - legacy `member` tier with no audience: equivalent to **All members**.
 * - legacy `board_only` tier with no audience: unreviewed, so held out even from
 *   a board member until an administrator assigns explicit audiences.
 *
 * Organizer status never widens this: an organizer outside the audience still
 * sees only the materials their own categories allow. A public material still
 * requires an active member here, because this decision is for a signed-in
 * meeting page; the website's proxy keeps public bytes anonymous.
 */
export function canViewMaterial(
  member: PortalMember | null | undefined,
  material: unknown,
): boolean {
  const account = audienceAccount(member);
  if (!account?.active) return false;
  if (!material || typeof material !== 'object') return false;

  return authorizeResource(
    account,
    material as { accessLevel?: unknown; audience?: unknown },
  ).allowed;
}

export function visibleMaterials(
  member: PortalMember | null | undefined,
  materials: unknown,
): unknown[] {
  if (!Array.isArray(materials)) return [];
  return materials.filter((material) => canViewMaterial(member, material));
}

function displayName(member: PortalMember): string {
  const fullName =
    typeof member.fullName === 'string' ? member.fullName.trim() : '';
  if (fullName) return fullName;
  const username =
    typeof member.username === 'string' ? member.username.trim() : '';
  return username || 'Member';
}

/**
 * Merge eligible members with their current responses. A member who never
 * replied is listed with `response: null`, never as "Absent": absence is an
 * attendance record owned by the attendance slice.
 */
export function buildRoster(
  members: readonly PortalMember[],
  rsvps: readonly RsvpRecord[],
  meeting: Pick<PortalMeeting, 'audience'>,
): RosterEntry[] {
  const responses = new Map<string, RsvpRecord>();
  for (const rsvp of rsvps) {
    const memberId = meetingIdOf(rsvp.member);
    if (memberId) responses.set(memberId, rsvp);
  }

  return members
    .filter((member) => matchesAudience(member, meeting.audience))
    .map((member) => {
      const rsvp = responses.get(String(member.id));
      const response = validateRsvpResponse(rsvp?.response);
      return {
        id: member.id,
        name: displayName(member),
        username: typeof member.username === 'string' ? member.username : '',
        response,
        respondedAt:
          response && typeof rsvp?.respondedAt === 'string'
            ? rsvp.respondedAt
            : null,
        attendance: null,
        recordedAt: null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Attach explicit attendance records to an RSVP roster.
 *
 * Records are scoped to one meeting by the store, so only the member id is
 * matched here. A missing, malformed or unrecognized status stays Not recorded:
 * attendance is never inferred from the response.
 */
export function applyAttendance(
  entries: readonly RosterEntry[],
  records: readonly AttendanceRecord[],
): RosterEntry[] {
  const attendance = new Map<
    string,
    { status: AttendanceStatus; recordedAt: string | null }
  >();

  for (const record of records) {
    const memberId = meetingIdOf(record.member);
    const status = validateAttendanceStatus(record.status);
    if (!memberId || !status) continue;
    attendance.set(memberId, {
      status,
      recordedAt:
        typeof record.recordedAt === 'string' ? record.recordedAt : null,
    });
  }

  return entries.map((entry) => {
    const record = attendance.get(String(entry.id));
    return {
      ...entry,
      attendance: record?.status ?? null,
      recordedAt: record?.recordedAt ?? null,
    };
  });
}
