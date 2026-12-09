"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.toPortalMeeting = exports.listMembers = exports.saveMeetingAttendance = exports.loadMeetingAttendance = exports.loadMeetingRsvps = exports.loadMemberResponses = exports.listPublishedMeetings = exports.loadMeetingByDocumentId = exports.loadMemberById = exports.loadCurrentMember = exports.MEETING_POPULATE = void 0;
const meeting_policy_1 = require("./meeting-policy");
exports.MEETING_POPULATE = {
    audience: true,
    organizer: true,
    // Materials are private resources: their own Content audience and file
    // metadata must be populated so the material policy can decide on the row
    // rather than trusting a relation id alone. The document service requires
    // this object form; the array-with-object form is rejected at runtime.
    materials: { populate: ['audience', 'file'] },
};
function asRecord(value) {
    return value && typeof value === 'object'
        ? value
        : null;
}
function toPortalMember(value) {
    const user = asRecord(value);
    if (!user || user.id === undefined || user.id === null)
        return null;
    return {
        id: user.id,
        username: typeof user.username === 'string' ? user.username : null,
        email: typeof user.email === 'string' ? user.email : null,
        fullName: typeof user.fullName === 'string' ? user.fullName : null,
        blocked: user.blocked === true,
        membershipCategories: user.membershipCategories,
    };
}
async function loadMember(store, where) {
    return toPortalMember(await store.db.query('plugin::users-permissions.user').findOne({
        where,
        populate: ['membershipCategories'],
        select: ['id', 'username', 'email', 'fullName', 'blocked'],
    }));
}
/**
 * Read the signed-in account from Strapi for this request.
 *
 * The JWT identity is only a claim: categories and the blocked flag are read
 * again so a deactivated account or a removed category applies immediately.
 */
async function loadCurrentMember(store, ctx) {
    var _a, _b;
    const id = (_b = (_a = ctx.state) === null || _a === void 0 ? void 0 : _a.user) === null || _b === void 0 ? void 0 : _b.id;
    if (id === undefined || id === null)
        return null;
    const user = await loadMember(store, { id });
    if (!user || user.blocked === true)
        return null;
    return user;
}
exports.loadCurrentMember = loadCurrentMember;
/** Resolve a roster member for an attendance write, from the live account. */
async function loadMemberById(store, memberId) {
    if (memberId === undefined || memberId === null || memberId === '') {
        return null;
    }
    return loadMember(store, { id: memberId });
}
exports.loadMemberById = loadMemberById;
async function loadMeetingByDocumentId(store, documentId) {
    if (!documentId)
        return null;
    return store.documents('api::meeting.meeting').findOne({
        documentId,
        status: 'published',
        populate: exports.MEETING_POPULATE,
    });
}
exports.loadMeetingByDocumentId = loadMeetingByDocumentId;
async function listPublishedMeetings(store) {
    return store.documents('api::meeting.meeting').findMany({
        status: 'published',
        populate: exports.MEETING_POPULATE,
        sort: ['startsAt:asc'],
    });
}
exports.listPublishedMeetings = listPublishedMeetings;
/** Current RSVP per meeting for one member, keyed by meeting id. */
async function loadMemberResponses(store, memberId) {
    const rows = await store.db.query('api::meeting-rsvp.meeting-rsvp').findMany({
        where: { member: memberId },
        populate: ['meeting'],
        select: ['id', 'response'],
    });
    const responses = new Map();
    for (const row of rows) {
        const record = asRecord(row);
        const meetingId = (0, meeting_policy_1.meetingIdOf)(record === null || record === void 0 ? void 0 : record.meeting);
        const response = (0, meeting_policy_1.validateRsvpResponse)(record === null || record === void 0 ? void 0 : record.response);
        if (meetingId && response)
            responses.set(meetingId, response);
    }
    return responses;
}
exports.loadMemberResponses = loadMemberResponses;
async function loadMeetingRsvps(store, meetingId) {
    return store.db.query('api::meeting-rsvp.meeting-rsvp').findMany({
        where: { meeting: meetingId },
        populate: ['member'],
    });
}
exports.loadMeetingRsvps = loadMeetingRsvps;
/** Explicit attendance for one meeting; an empty result is Not recorded. */
async function loadMeetingAttendance(store, meetingId) {
    return store.db.query('api::meeting-attendance.meeting-attendance').findMany({
        where: { meeting: meetingId },
        populate: ['member'],
    });
}
exports.loadMeetingAttendance = loadMeetingAttendance;
/**
 * Create, replace or clear one member's explicit attendance.
 *
 * `null` records Not recorded by removing the row, so no status is ever
 * invented from the RSVP. The stable key plus the unique constraint keeps one
 * record per member and meeting when a request is retried.
 */
async function saveMeetingAttendance(store, options) {
    var _a, _b, _c, _d;
    const key = (0, meeting_policy_1.attendanceKey)(options.meeting, options.member);
    const query = store.db.query('api::meeting-attendance.meeting-attendance');
    const existing = (await query.findOne({
        where: { attendanceKey: key },
        select: ['id'],
    }));
    if (options.status === null) {
        if (existing === null || existing === void 0 ? void 0 : existing.id) {
            await ((_a = query.delete) === null || _a === void 0 ? void 0 : _a.call(query, { where: { id: existing.id } }));
        }
        return { status: null, recordedAt: null };
    }
    const recordedAt = new Date().toISOString();
    if (existing === null || existing === void 0 ? void 0 : existing.id) {
        await ((_b = query.update) === null || _b === void 0 ? void 0 : _b.call(query, {
            where: { id: existing.id },
            data: { status: options.status, recordedAt },
        }));
        return { status: options.status, recordedAt };
    }
    try {
        await ((_c = query.create) === null || _c === void 0 ? void 0 : _c.call(query, {
            data: {
                attendanceKey: key,
                meeting: options.meeting.id,
                member: options.member.id,
                status: options.status,
                recordedAt,
            },
        }));
    }
    catch {
        // Two organizer requests can race between the read and the insert. The
        // unique key rejects the loser; turn that into the same update.
        const raced = (await query.findOne({
            where: { attendanceKey: key },
            select: ['id'],
        }));
        if (!(raced === null || raced === void 0 ? void 0 : raced.id))
            throw new Error('The attendance could not be saved.');
        await ((_d = query.update) === null || _d === void 0 ? void 0 : _d.call(query, {
            where: { id: raced.id },
            data: { status: options.status, recordedAt },
        }));
    }
    return { status: options.status, recordedAt };
}
exports.saveMeetingAttendance = saveMeetingAttendance;
async function listMembers(store) {
    const users = await store.db
        .query('plugin::users-permissions.user')
        .findMany({
        where: { blocked: false },
        populate: ['membershipCategories'],
        select: ['id', 'username', 'email', 'fullName', 'blocked'],
    });
    return users
        .map((user) => asRecord(user))
        .filter((user) => Boolean(user))
        .map((user) => ({
        id: user.id,
        username: typeof user.username === 'string' ? user.username : null,
        email: typeof user.email === 'string' ? user.email : null,
        fullName: typeof user.fullName === 'string' ? user.fullName : null,
        blocked: user.blocked === true,
        membershipCategories: user.membershipCategories,
    }));
}
exports.listMembers = listMembers;
function safeOrganizer(value) {
    const organizer = asRecord(value);
    if (!organizer)
        return null;
    return {
        id: organizer.id,
        username: typeof organizer.username === 'string' ? organizer.username : null,
        fullName: typeof organizer.fullName === 'string' ? organizer.fullName : null,
    };
}
/**
 * Material file metadata the portal renders.
 *
 * The upload URL is deliberately omitted: restricted bytes stay behind the
 * website's document proxy, so a meeting payload must never hand out a direct
 * media link that bypasses authorization.
 */
function safeMaterialFile(value) {
    const file = asRecord(value);
    if (!file)
        return null;
    return {
        ext: typeof file.ext === 'string' ? file.ext : null,
        mime: typeof file.mime === 'string' ? file.mime : null,
        name: typeof file.name === 'string' ? file.name : null,
        size: typeof file.size === 'number' ? file.size : null,
    };
}
function safeMaterial(value) {
    var _a;
    const material = asRecord(value);
    if (!material)
        return null;
    return {
        id: material.id,
        documentId: material.documentId,
        title: material.title,
        category: material.category,
        accessLevel: material.accessLevel,
        // The audience is returned so the website can apply the same document rule
        // again as defense in depth; it contains labels, not member data.
        audience: (_a = material.audience) !== null && _a !== void 0 ? _a : null,
        file: safeMaterialFile(material.file),
        // An external target is fetched through the download proxy, never linked
        // directly from the portal: a restricted resource must not disclose (or
        // redirect to) its source address.
        external: Boolean(material.externalUrl),
    };
}
/**
 * Shape a meeting for the member-facing API.
 *
 * Only fields the portal renders are returned, and materials are filtered by
 * their own access rule so a meeting never becomes a side channel for a
 * restricted document title.
 */
function toPortalMeeting(record, member, responses) {
    var _a;
    const meeting = asRecord(record);
    if (!meeting || typeof meeting.documentId !== 'string')
        return null;
    const id = meeting.id;
    const materials = (0, meeting_policy_1.visibleMaterials)(member, meeting.materials)
        .map(safeMaterial)
        .filter(Boolean);
    return {
        id,
        documentId: meeting.documentId,
        title: typeof meeting.title === 'string' ? meeting.title : '',
        slug: typeof meeting.slug === 'string' ? meeting.slug : null,
        startsAt: typeof meeting.startsAt === 'string' ? meeting.startsAt : '',
        timeZone: typeof meeting.timeZone === 'string' ? meeting.timeZone : 'UTC',
        rsvpDeadline: typeof meeting.rsvpDeadline === 'string' ? meeting.rsvpDeadline : null,
        // Cancellation is a state, not a deletion: the meeting keeps its roster,
        // attendance history and materials while the portal hides join and RSVP.
        cancelledAt: typeof meeting.cancelledAt === 'string' ? meeting.cancelledAt : null,
        location: typeof meeting.location === 'string' ? meeting.location : null,
        // A cancelled meeting is not joinable through the portal, so the join
        // address is not handed out even to an eligible reader. It stays in the
        // CMS for the organizer's record.
        joinUrl: meeting.cancelledAt || typeof meeting.joinUrl !== 'string'
            ? null
            : meeting.joinUrl,
        agenda: typeof meeting.agenda === 'string' ? meeting.agenda : null,
        audience: meeting.audience,
        organizer: safeOrganizer(meeting.organizer),
        materials,
        currentResponse: (_a = responses.get(String(id))) !== null && _a !== void 0 ? _a : null,
    };
}
exports.toPortalMeeting = toPortalMeeting;
