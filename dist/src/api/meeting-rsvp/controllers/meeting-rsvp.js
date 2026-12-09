"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const meeting_policy_1 = require("../../meeting/meeting-policy");
const meeting_store_1 = require("../../meeting/meeting-store");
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
                : status === 409
                    ? 'ConflictError'
                    : 'ValidationError',
            message,
        },
    };
}
function readResponse(body) {
    var _a, _b, _c;
    if (!body || typeof body !== 'object')
        return null;
    const payload = body;
    return (_c = (_b = (_a = payload.data) === null || _a === void 0 ? void 0 : _a.response) !== null && _b !== void 0 ? _b : payload.response) !== null && _c !== void 0 ? _c : null;
}
/**
 * Create or replace the signed-in member's current RSVP.
 *
 * Eligibility is re-read on every request, the meeting must still be published
 * and unstarted, and the optional deadline never blocks a late response. A
 * stable key plus the unique constraint keeps one current response even when
 * the client retries.
 */
exports.default = {
    async respond(ctx) {
        var _a, _b, _c, _d, _e, _f;
        const member = await (0, meeting_store_1.loadCurrentMember)(store(), ctx);
        if (!member)
            return fail(ctx, 401, 'Sign in to respond to a meeting.');
        const documentId = (_b = (_a = ctx.params) === null || _a === void 0 ? void 0 : _a.documentId) !== null && _b !== void 0 ? _b : '';
        const record = await (0, meeting_store_1.loadMeetingByDocumentId)(store(), documentId);
        const meeting = record;
        if (!meeting ||
            !meeting.documentId ||
            !(0, meeting_policy_1.isPublishedMeeting)(meeting) ||
            !(0, meeting_policy_1.matchesAudience)(member, meeting.audience)) {
            return fail(ctx, 404, 'Meeting not found.');
        }
        if ((0, meeting_policy_1.isCancelledMeeting)(meeting)) {
            // A cancelled meeting is closed even when its original start time is
            // still in the future: the status is re-read here, not trusted from the
            // page that submitted the form.
            return fail(ctx, 410, 'This meeting was cancelled, so responses are closed.');
        }
        if (!(0, meeting_policy_1.isRsvpOpen)(meeting)) {
            return fail(ctx, 409, 'This meeting has already started.');
        }
        const response = (0, meeting_policy_1.validateRsvpResponse)(readResponse((_c = ctx.request) === null || _c === void 0 ? void 0 : _c.body));
        if (!response) {
            return fail(ctx, 400, 'Choose Going, Tentative, or Not going for this meeting.');
        }
        const key = (0, meeting_policy_1.rsvpKey)(meeting, member);
        const respondedAt = new Date().toISOString();
        const query = store().db.query('api::meeting-rsvp.meeting-rsvp');
        const existing = (await query.findOne({
            where: { rsvpKey: key },
            select: ['id'],
        }));
        if (existing === null || existing === void 0 ? void 0 : existing.id) {
            await ((_d = query.update) === null || _d === void 0 ? void 0 : _d.call(query, {
                where: { id: existing.id },
                data: { response, respondedAt },
            }));
        }
        else {
            try {
                await ((_e = query.create) === null || _e === void 0 ? void 0 : _e.call(query, {
                    data: {
                        rsvpKey: key,
                        meeting: meeting.id,
                        member: member.id,
                        response,
                        respondedAt,
                    },
                }));
            }
            catch {
                // Two requests can race between the read and the insert. The unique key
                // rejects the loser; turn that into the same update instead of a 500.
                const raced = (await query.findOne({
                    where: { rsvpKey: key },
                    select: ['id'],
                }));
                if (!(raced === null || raced === void 0 ? void 0 : raced.id))
                    throw new Error('The RSVP could not be saved.');
                await ((_f = query.update) === null || _f === void 0 ? void 0 : _f.call(query, {
                    where: { id: raced.id },
                    data: { response, respondedAt },
                }));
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
