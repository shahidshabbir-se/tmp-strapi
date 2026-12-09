import type { StrapiControllerContext } from '../../meeting/controllers/meeting';
import {
  isCancelledMeeting,
  isPublishedMeeting,
  isRsvpOpen,
  matchesAudience,
  rsvpKey,
  validateRsvpResponse,
} from '../../meeting/meeting-policy';
import {
  type MeetingStore,
  loadCurrentMember,
  loadMeetingByDocumentId,
} from '../../meeting/meeting-store';

type PublishedMeeting = {
  id: number | string;
  documentId: string;
  audience?: unknown;
  startsAt: string;
  publishedAt?: string | null;
  cancelledAt?: string | null;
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
          : status === 409
            ? 'ConflictError'
            : 'ValidationError',
      message,
    },
  };
}

function readResponse(body: unknown): unknown {
  if (!body || typeof body !== 'object') return null;
  const payload = body as { response?: unknown; data?: { response?: unknown } };
  return payload.data?.response ?? payload.response ?? null;
}

/**
 * Create or replace the signed-in member's current RSVP.
 *
 * Eligibility is re-read on every request, the meeting must still be published
 * and unstarted, and the optional deadline never blocks a late response. A
 * stable key plus the unique constraint keeps one current response even when
 * the client retries.
 */
export default {
  async respond(ctx: StrapiControllerContext) {
    const member = await loadCurrentMember(store(), ctx);
    if (!member) return fail(ctx, 401, 'Sign in to respond to a meeting.');

    const documentId = ctx.params?.documentId ?? '';
    const record = await loadMeetingByDocumentId(store(), documentId);
    const meeting = record as PublishedMeeting | null;

    if (
      !meeting ||
      !meeting.documentId ||
      !isPublishedMeeting(meeting) ||
      !matchesAudience(member, meeting.audience)
    ) {
      return fail(ctx, 404, 'Meeting not found.');
    }

    if (isCancelledMeeting(meeting)) {
      // A cancelled meeting is closed even when its original start time is
      // still in the future: the status is re-read here, not trusted from the
      // page that submitted the form.
      return fail(
        ctx,
        410,
        'This meeting was cancelled, so responses are closed.',
      );
    }

    if (!isRsvpOpen(meeting)) {
      return fail(ctx, 409, 'This meeting has already started.');
    }

    const response = validateRsvpResponse(readResponse(ctx.request?.body));
    if (!response) {
      return fail(
        ctx,
        400,
        'Choose Going, Tentative, or Not going for this meeting.',
      );
    }

    const key = rsvpKey(meeting, member);
    const respondedAt = new Date().toISOString();
    const query = store().db.query('api::meeting-rsvp.meeting-rsvp');
    const existing = (await query.findOne({
      where: { rsvpKey: key },
      select: ['id'],
    })) as { id?: number | string } | null;

    if (existing?.id) {
      await query.update?.({
        where: { id: existing.id },
        data: { response, respondedAt },
      });
    } else {
      try {
        await query.create?.({
          data: {
            rsvpKey: key,
            meeting: meeting.id,
            member: member.id,
            response,
            respondedAt,
          },
        });
      } catch {
        // Two requests can race between the read and the insert. The unique key
        // rejects the loser; turn that into the same update instead of a 500.
        const raced = (await query.findOne({
          where: { rsvpKey: key },
          select: ['id'],
        })) as { id?: number | string } | null;
        if (!raced?.id) throw new Error('The RSVP could not be saved.');
        await query.update?.({
          where: { id: raced.id },
          data: { response, respondedAt },
        });
      }
    }

    ctx.body = {
      data: {
        meetingDocumentId: meeting.documentId,
        response,
        respondedAt,
      },
    };
  },
};
