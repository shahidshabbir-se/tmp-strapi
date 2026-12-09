"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const meeting_policy_1 = require("../meeting-policy");
const meeting_store_1 = require("../meeting-store");
function store() {
    return strapi;
}
function fail(ctx, status, message) {
    ctx.status = status;
    ctx.body = {
        data: null,
        error: {
            status,
            name: status === 401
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
function readAttendance(body) {
    var _a, _b, _c, _d;
    if (!body || typeof body !== 'object') {
        return { memberId: undefined, status: undefined };
    }
    const payload = body;
    return {
        memberId: (_b = (_a = payload.data) === null || _a === void 0 ? void 0 : _a.memberId) !== null && _b !== void 0 ? _b : payload.memberId,
        status: (_d = (_c = payload.data) === null || _c === void 0 ? void 0 : _c.status) !== null && _d !== void 0 ? _d : payload.status,
    };
}
/**
 * Meeting reads are filtered by the member's current Content audience.
 *
 * A member filtering the collection, following a direct link, or paginating
 * cannot see an ineligible meeting; the core REST query is not trusted.
 */
exports.default = {
    async find(ctx) {
        const member = await (0, meeting_store_1.loadCurrentMember)(store(), ctx);
        if (!member)
            return fail(ctx, 401, 'Sign in to view meetings.');
        const records = await (0, meeting_store_1.listPublishedMeetings)(store());
        const responses = await (0, meeting_store_1.loadMemberResponses)(store(), member.id);
        const meetings = records
            .map((record) => record)
            .filter((record) => record.documentId &&
            (0, meeting_policy_1.isPublishedMeeting)(record) &&
            (0, meeting_policy_1.canReadMeeting)(member, record))
            .map((record) => (0, meeting_store_1.toPortalMeeting)(record, member, responses))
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
    async findOne(ctx) {
        var _a, _b, _c, _d;
        const member = await (0, meeting_store_1.loadCurrentMember)(store(), ctx);
        if (!member)
            return fail(ctx, 401, 'Sign in to view meetings.');
        const documentId = (_d = (_b = (_a = ctx.params) === null || _a === void 0 ? void 0 : _a.id) !== null && _b !== void 0 ? _b : (_c = ctx.params) === null || _c === void 0 ? void 0 : _c.documentId) !== null && _d !== void 0 ? _d : '';
        const record = await (0, meeting_store_1.loadMeetingByDocumentId)(store(), documentId);
        const meeting = record;
        if (!meeting ||
            !meeting.documentId ||
            !(0, meeting_policy_1.isPublishedMeeting)(meeting) ||
            !(0, meeting_policy_1.canReadMeeting)(member, meeting)) {
            // The same not-found answer whether the meeting is restricted or absent:
            // neither outcome may reveal a restricted meeting's identity.
            return fail(ctx, 404, 'Meeting not found.');
        }
        const responses = await (0, meeting_store_1.loadMemberResponses)(store(), member.id);
        const data = (0, meeting_store_1.toPortalMeeting)(meeting, member, responses);
        if (!data)
            return fail(ctx, 404, 'Meeting not found.');
        ctx.body = { data };
    },
    /**
     * Organizer roster seam for the attendance slice: only the designated
     * organizer can read the RSVP roster and the separate attendance record.
     */
    async roster(ctx) {
        var _a, _b, _c, _d, _e;
        const member = await (0, meeting_store_1.loadCurrentMember)(store(), ctx);
        if (!member)
            return fail(ctx, 401, 'Sign in to view the roster.');
        const documentId = (_d = (_b = (_a = ctx.params) === null || _a === void 0 ? void 0 : _a.documentId) !== null && _b !== void 0 ? _b : (_c = ctx.params) === null || _c === void 0 ? void 0 : _c.id) !== null && _d !== void 0 ? _d : '';
        const record = await (0, meeting_store_1.loadMeetingByDocumentId)(store(), documentId);
        const meeting = record;
        if (!meeting || !meeting.documentId || !(0, meeting_policy_1.isPublishedMeeting)(meeting)) {
            return fail(ctx, 404, 'Meeting not found.');
        }
        if (!(0, meeting_policy_1.canManageMeeting)(member, meeting)) {
            // Someone outside the audience learns nothing about the meeting; an
            // eligible reader may know it exists, but the roster stays organizer-only.
            return fail(ctx, (0, meeting_policy_1.canReadMeeting)(member, meeting) ? 403 : 404, (0, meeting_policy_1.canReadMeeting)(member, meeting)
                ? 'Only this meeting organizer can view the roster.'
                : 'Meeting not found.');
        }
        const [members, rsvps, attendance] = await Promise.all([
            (0, meeting_store_1.listMembers)(store()),
            (0, meeting_store_1.loadMeetingRsvps)(store(), meeting.id),
            (0, meeting_store_1.loadMeetingAttendance)(store(), meeting.id),
        ]);
        ctx.body = {
            data: {
                meeting: {
                    documentId: meeting.documentId,
                    title: (_e = meeting.title) !== null && _e !== void 0 ? _e : '',
                },
                // The RSVP roster and the separate attendance record are merged here
                // for the organizer only. Attendance starts as null (Not recorded).
                members: (0, meeting_policy_1.applyAttendance)((0, meeting_policy_1.buildRoster)(members, rsvps, meeting), attendance),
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
    async recordAttendance(ctx) {
        var _a, _b, _c, _d, _e;
        const organizer = await (0, meeting_store_1.loadCurrentMember)(store(), ctx);
        if (!organizer)
            return fail(ctx, 401, 'Sign in to record attendance.');
        const documentId = (_d = (_b = (_a = ctx.params) === null || _a === void 0 ? void 0 : _a.documentId) !== null && _b !== void 0 ? _b : (_c = ctx.params) === null || _c === void 0 ? void 0 : _c.id) !== null && _d !== void 0 ? _d : '';
        const record = await (0, meeting_store_1.loadMeetingByDocumentId)(store(), documentId);
        const meeting = record;
        if (!meeting || !meeting.documentId || !(0, meeting_policy_1.isPublishedMeeting)(meeting)) {
            return fail(ctx, 404, 'Meeting not found.');
        }
        if (!(0, meeting_policy_1.canManageMeeting)(organizer, meeting)) {
            return fail(ctx, (0, meeting_policy_1.canReadMeeting)(organizer, meeting) ? 403 : 404, (0, meeting_policy_1.canReadMeeting)(organizer, meeting)
                ? 'Only this meeting organizer can record attendance.'
                : 'Meeting not found.');
        }
        const { memberId, status: rawStatus } = readAttendance((_e = ctx.request) === null || _e === void 0 ? void 0 : _e.body);
        const clearing = rawStatus === 'not_recorded';
        const status = clearing ? null : (0, meeting_policy_1.validateAttendanceStatus)(rawStatus);
        if (!clearing && !status) {
            return fail(ctx, 400, 'Choose Present, Absent, or Not recorded for this member.');
        }
        if (memberId === undefined ||
            memberId === null ||
            String(memberId).trim() === '') {
            return fail(ctx, 400, 'Choose a member in this meeting’s roster.');
        }
        const target = await (0, meeting_store_1.loadMemberById)(store(), memberId);
        if (!target ||
            target.blocked === true ||
            !(0, meeting_policy_1.matchesAudience)(target, meeting.audience)) {
            // The member may exist in another audience; this meeting's organizer
            // learns nothing about accounts outside its own roster.
            return fail(ctx, 404, 'Member not found in this meeting’s roster.');
        }
        const saved = await (0, meeting_store_1.saveMeetingAttendance)(store(), {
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
