import {
  applyAttendance,
  buildRoster,
  canManageMeeting,
  canReadMeeting,
  isPublishedMeeting,
  matchesAudience,
  validateAttendanceStatus,
} from '../meeting-policy';
import {
  type MeetingStore,
  listMembers,
  listPublishedMeetings,
  loadCurrentMember,
  loadMeetingAttendance,
  loadMeetingByDocumentId,
  loadMeetingRsvps,
  loadMemberById,
  loadMemberResponses,
  saveMeetingAttendance,
  toPortalMeeting,
} from '../meeting-store';

export interface StrapiControllerContext {
  state?: { user?: { id?: number | string } | null };
  params?: Record<string, string | undefined>;
  request?: { body?: unknown };
  status?: number;
  body?: unknown;
}

type PublishedMeeting = {
  id: number | string;
  documentId: string;
  audience?: unknown;
  organizer?: unknown;
  publishedAt?: string | null;
};

function store(): MeetingStore {
  return strapi as unknown as MeetingStore;
}

function fail(
  ctx: StrapiControllerContext,
  status: number,
  message: string,
): void {
  ctx.status = status;
  ctx.body = {
    data: null,
    error: {
      status,
      name:
        status === 401
          ? 'UnauthorizedError'
          : status === 403
            ? 'ForbiddenError'
            : status === 404
              ? 'NotFoundError'
              : 'ValidationError',
      message,
    },
  };
}

function readAttendance(body: unknown): {
  memberId: unknown;
  status: unknown;
} {
  if (!body || typeof body !== 'object') {
    return { memberId: undefined, status: undefined };
  }
  const payload = body as {
    memberId?: unknown;
    status?: unknown;
    data?: { memberId?: unknown; status?: unknown };
  };
  return {
    memberId: payload.data?.memberId ?? payload.memberId,
    status: payload.data?.status ?? payload.status,
  };
}

/**
 * Meeting reads are filtered by the member's current Content audience.
 *
 * A member filtering the collection, following a direct link, or paginating
 * cannot see an ineligible meeting; the core REST query is not trusted.
 */
export default {
  async find(ctx: StrapiControllerContext) {
    const member = await loadCurrentMember(store(), ctx);
    if (!member) return fail(ctx, 401, 'Sign in to view meetings.');

    const records = await listPublishedMeetings(store());
    const responses = await loadMemberResponses(store(), member.id);

    const meetings = records
      .map((record) => record as PublishedMeeting)
      .filter(
        (record) =>
          record.documentId &&
          isPublishedMeeting(record) &&
          canReadMeeting(member, record),
      )
      .map((record) => toPortalMeeting(record, member, responses))
      .filter(Boolean);

    ctx.body = {
      data: meetings,
      meta: {
        pagination: {
          page: 1,
          pageSize: meetings.length,
          pageCount: 1,
          total: meetings.length,
        },
      },
    };
  },

  async findOne(ctx: StrapiControllerContext) {
    const member = await loadCurrentMember(store(), ctx);
    if (!member) return fail(ctx, 401, 'Sign in to view meetings.');

    const documentId = ctx.params?.id ?? ctx.params?.documentId ?? '';
    const record = await loadMeetingByDocumentId(store(), documentId);
    const meeting = record as PublishedMeeting | null;

    if (
      !meeting ||
      !meeting.documentId ||
      !isPublishedMeeting(meeting) ||
      !canReadMeeting(member, meeting)
    ) {
      // The same not-found answer whether the meeting is restricted or absent:
      // neither outcome may reveal a restricted meeting's identity.
      return fail(ctx, 404, 'Meeting not found.');
    }

    const responses = await loadMemberResponses(store(), member.id);
    const data = toPortalMeeting(meeting, member, responses);
    if (!data) return fail(ctx, 404, 'Meeting not found.');

    ctx.body = { data };
  },

  /**
   * Organizer roster seam for the attendance slice: only the designated
   * organizer can read the RSVP roster and the separate attendance record.
   */
  async roster(ctx: StrapiControllerContext) {
    const member = await loadCurrentMember(store(), ctx);
    if (!member) return fail(ctx, 401, 'Sign in to view the roster.');

    const documentId = ctx.params?.documentId ?? ctx.params?.id ?? '';
    const record = await loadMeetingByDocumentId(store(), documentId);
    const meeting = record as PublishedMeeting | null;

    if (!meeting || !meeting.documentId || !isPublishedMeeting(meeting)) {
      return fail(ctx, 404, 'Meeting not found.');
    }

    if (!canManageMeeting(member, meeting)) {
      // Someone outside the audience learns nothing about the meeting; an
      // eligible reader may know it exists, but the roster stays organizer-only.
      return fail(
        ctx,
        canReadMeeting(member, meeting) ? 403 : 404,
        canReadMeeting(member, meeting)
          ? 'Only this meeting organizer can view the roster.'
          : 'Meeting not found.',
      );
    }

    const [members, rsvps, attendance] = await Promise.all([
      listMembers(store()),
      loadMeetingRsvps(store(), meeting.id),
      loadMeetingAttendance(store(), meeting.id),
    ]);

    ctx.body = {
      data: {
        meeting: {
          documentId: meeting.documentId,
          title: (meeting as unknown as { title?: string }).title ?? '',
        },
        // The RSVP roster and the separate attendance record are merged here
        // for the organizer only. Attendance starts as null (Not recorded).
        members: applyAttendance(
          buildRoster(members, rsvps, meeting),
          attendance,
        ),
      },
    };
  },

  /**
   * Record explicit attendance for one eligible member of this meeting.
   *
   * Only the designated organizer may write, the status is Present or Absent
   * (never derived from the RSVP), and `not_recorded` clears the record. The
   * target member is re-read and must still be in the meeting audience.
   */
  async recordAttendance(ctx: StrapiControllerContext) {
    const organizer = await loadCurrentMember(store(), ctx);
    if (!organizer) return fail(ctx, 401, 'Sign in to record attendance.');

    const documentId = ctx.params?.documentId ?? ctx.params?.id ?? '';
    const record = await loadMeetingByDocumentId(store(), documentId);
    const meeting = record as PublishedMeeting | null;

    if (!meeting || !meeting.documentId || !isPublishedMeeting(meeting)) {
      return fail(ctx, 404, 'Meeting not found.');
    }

    if (!canManageMeeting(organizer, meeting)) {
      return fail(
        ctx,
        canReadMeeting(organizer, meeting) ? 403 : 404,
        canReadMeeting(organizer, meeting)
          ? 'Only this meeting organizer can record attendance.'
          : 'Meeting not found.',
      );
    }

    const { memberId, status: rawStatus } = readAttendance(ctx.request?.body);
    const clearing = rawStatus === 'not_recorded';
    const status = clearing ? null : validateAttendanceStatus(rawStatus);

    if (!clearing && !status) {
      return fail(
        ctx,
        400,
        'Choose Present, Absent, or Not recorded for this member.',
      );
    }

    if (
      memberId === undefined ||
      memberId === null ||
      String(memberId).trim() === ''
    ) {
      return fail(ctx, 400, 'Choose a member in this meeting’s roster.');
    }

    const target = await loadMemberById(store(), memberId);
    if (
      !target ||
      target.blocked === true ||
      !matchesAudience(target, meeting.audience)
    ) {
      // The member may exist in another audience; this meeting's organizer
      // learns nothing about accounts outside its own roster.
      return fail(ctx, 404, 'Member not found in this meeting’s roster.');
    }

    const saved = await saveMeetingAttendance(store(), {
      meeting,
      member: target,
      status,
    });

    ctx.body = {
      data: {
        meetingDocumentId: meeting.documentId,
        memberId: target.id,
        status: saved.status,
        recordedAt: saved.recordedAt,
      },
    };
  },
};
