"use strict";
/**
 * Meeting access rules shared by the meeting read controller and the RSVP
 * controller.
 *
 * This module is deliberately pure: request handlers resolve the current
 * account and pass it in. Keeping the policy independent of Strapi makes the
 * audience, time and organizer rules testable without booting the CMS.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.applyAttendance = exports.buildRoster = exports.visibleMaterials = exports.canViewMaterial = exports.MATERIAL_ACCESS_LEVELS = exports.meetingIdOf = exports.attendanceKey = exports.rsvpKey = exports.canManageMeeting = exports.canReadMeeting = exports.validateAttendanceStatus = exports.validateRsvpResponse = exports.isRsvpOpen = exports.isCancelledMeeting = exports.isPublishedMeeting = exports.matchesAudience = exports.isActiveMember = exports.parseAudienceLabels = exports.ATTENDANCE_STATUSES = exports.RSVP_RESPONSES = exports.MEMBERSHIP_CATEGORIES = void 0;
const domain_1 = require("@dlc/domain");
Object.defineProperty(exports, "MEMBERSHIP_CATEGORIES", { enumerable: true, get: function () { return domain_1.MEMBERSHIP_CATEGORIES; } });
exports.RSVP_RESPONSES = ['going', 'tentative', 'not_going'];
/**
 * Recorded attendance. "Not recorded" is the absence of a record, never a
 * stored guess derived from the RSVP.
 */
exports.ATTENDANCE_STATUSES = ['present', 'absent'];
/**
 * Display-oriented Content audience parse, shared with the website.
 *
 * Authorization never relies on this lenient result: `matchesAudience` uses the
 * strict matcher from the same shared contract.
 */
function parseAudienceLabels(value) {
    return (0, domain_1.parseAudienceLabels)(value);
}
exports.parseAudienceLabels = parseAudienceLabels;
function isActiveMember(member) {
    return Boolean(member) && (member === null || member === void 0 ? void 0 : member.blocked) !== true;
}
exports.isActiveMember = isActiveMember;
/** The live account state the shared matcher reads. Never a stored role. */
function audienceAccount(member) {
    if (!member)
        return null;
    return {
        active: isActiveMember(member),
        categories: (0, domain_1.parseMembershipCategories)(member.membershipCategories),
    };
}
/** All members reaches every active account; a category label needs a match. */
function matchesAudience(member, audience) {
    const account = audienceAccount(member);
    if (!(account === null || account === void 0 ? void 0 : account.active))
        return false;
    return (0, domain_1.matchesContentAudience)(account, audience);
}
exports.matchesAudience = matchesAudience;
function isPublishedMeeting(meeting) {
    return Boolean(meeting === null || meeting === void 0 ? void 0 : meeting.publishedAt);
}
exports.isPublishedMeeting = isPublishedMeeting;
/**
 * A cancelled meeting keeps its record, roster and attendance history, but is
 * no longer an event members can join or respond to.
 */
function isCancelledMeeting(meeting) {
    return Boolean(meeting === null || meeting === void 0 ? void 0 : meeting.cancelledAt);
}
exports.isCancelledMeeting = isCancelledMeeting;
/**
 * Responses stay open until the start; the optional deadline never blocks and a
 * cancelled meeting closes immediately so a forged request cannot slip a
 * response in before the original start time.
 */
function isRsvpOpen(meeting, now = new Date()) {
    if (isCancelledMeeting(meeting))
        return false;
    const start = Date.parse(meeting.startsAt);
    if (Number.isNaN(start))
        return false;
    return now.getTime() < start;
}
exports.isRsvpOpen = isRsvpOpen;
function validateRsvpResponse(value) {
    return typeof value === 'string' &&
        exports.RSVP_RESPONSES.includes(value)
        ? value
        : null;
}
exports.validateRsvpResponse = validateRsvpResponse;
function validateAttendanceStatus(value) {
    return typeof value === 'string' &&
        exports.ATTENDANCE_STATUSES.includes(value)
        ? value
        : null;
}
exports.validateAttendanceStatus = validateAttendanceStatus;
/**
 * Organizer authority is separate from category membership: a designated
 * organizer can read their own meeting even when they are outside its audience.
 * Everyone else still needs a matching Content audience.
 */
function canReadMeeting(member, meeting) {
    return (matchesAudience(member, meeting.audience) ||
        canManageMeeting(member, meeting));
}
exports.canReadMeeting = canReadMeeting;
/** Only the designated organizer can read the roster for this meeting. */
function canManageMeeting(member, meeting) {
    if (!member || !isActiveMember(member))
        return false;
    const organizer = meeting.organizer;
    const organizerId = organizer && typeof organizer === 'object' ? organizer.id : organizer;
    if (organizerId === undefined || organizerId === null)
        return false;
    return String(organizerId) === String(member.id);
}
exports.canManageMeeting = canManageMeeting;
/** One stable key per member and meeting backs the unique RSVP constraint. */
function rsvpKey(meeting, member) {
    return `${String(meeting.id)}:${String(member.id)}`;
}
exports.rsvpKey = rsvpKey;
/** The same stable per-member-per-meeting key for the separate attendance record. */
function attendanceKey(meeting, member) {
    return `${String(meeting.id)}:${String(member.id)}`;
}
exports.attendanceKey = attendanceKey;
function meetingIdOf(value) {
    if (typeof value === 'string' || typeof value === 'number') {
        return String(value);
    }
    if (value && typeof value === 'object' && 'id' in value) {
        const id = value.id;
        return typeof id === 'string' || typeof id === 'number' ? String(id) : null;
    }
    return null;
}
exports.meetingIdOf = meetingIdOf;
exports.MATERIAL_ACCESS_LEVELS = [
    'public',
    'member',
    'board_only',
];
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
function canViewMaterial(member, material) {
    const account = audienceAccount(member);
    if (!(account === null || account === void 0 ? void 0 : account.active))
        return false;
    if (!material || typeof material !== 'object')
        return false;
    return (0, domain_1.authorizeResource)(account, material).allowed;
}
exports.canViewMaterial = canViewMaterial;
function visibleMaterials(member, materials) {
    if (!Array.isArray(materials))
        return [];
    return materials.filter((material) => canViewMaterial(member, material));
}
exports.visibleMaterials = visibleMaterials;
function displayName(member) {
    const fullName = typeof member.fullName === 'string' ? member.fullName.trim() : '';
    if (fullName)
        return fullName;
    const username = typeof member.username === 'string' ? member.username.trim() : '';
    return username || 'Member';
}
/**
 * Merge eligible members with their current responses. A member who never
 * replied is listed with `response: null`, never as "Absent": absence is an
 * attendance record owned by the attendance slice.
 */
function buildRoster(members, rsvps, meeting) {
    const responses = new Map();
    for (const rsvp of rsvps) {
        const memberId = meetingIdOf(rsvp.member);
        if (memberId)
            responses.set(memberId, rsvp);
    }
    return members
        .filter((member) => matchesAudience(member, meeting.audience))
        .map((member) => {
        const rsvp = responses.get(String(member.id));
        const response = validateRsvpResponse(rsvp === null || rsvp === void 0 ? void 0 : rsvp.response);
        return {
            id: member.id,
            name: displayName(member),
            username: typeof member.username === 'string' ? member.username : '',
            response,
            respondedAt: response && typeof (rsvp === null || rsvp === void 0 ? void 0 : rsvp.respondedAt) === 'string'
                ? rsvp.respondedAt
                : null,
            attendance: null,
            recordedAt: null,
        };
    })
        .sort((a, b) => a.name.localeCompare(b.name));
}
exports.buildRoster = buildRoster;
/**
 * Attach explicit attendance records to an RSVP roster.
 *
 * Records are scoped to one meeting by the store, so only the member id is
 * matched here. A missing, malformed or unrecognized status stays Not recorded:
 * attendance is never inferred from the response.
 */
function applyAttendance(entries, records) {
    const attendance = new Map();
    for (const record of records) {
        const memberId = meetingIdOf(record.member);
        const status = validateAttendanceStatus(record.status);
        if (!memberId || !status)
            continue;
        attendance.set(memberId, {
            status,
            recordedAt: typeof record.recordedAt === 'string' ? record.recordedAt : null,
        });
    }
    return entries.map((entry) => {
        var _a, _b;
        const record = attendance.get(String(entry.id));
        return {
            ...entry,
            attendance: (_a = record === null || record === void 0 ? void 0 : record.status) !== null && _a !== void 0 ? _a : null,
            recordedAt: (_b = record === null || record === void 0 ? void 0 : record.recordedAt) !== null && _b !== void 0 ? _b : null,
        };
    });
}
exports.applyAttendance = applyAttendance;
