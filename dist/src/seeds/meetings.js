"use strict";
/**
 * Deterministic development meetings.
 *
 * Dates are relative to the first seed run so local browser checks always have
 * one upcoming meeting, one with a deadline, one board-only meeting that a
 * General Members account must not see, and one past meeting. These are sample
 * records only, never production content.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildSampleMeetings = void 0;
function atDaysFromNow(days, hourUtc, now) {
    const date = new Date(now);
    date.setUTCDate(date.getUTCDate() + days);
    date.setUTCHours(hourUtc, 0, 0, 0);
    return date.toISOString();
}
function buildSampleMeetings(now = new Date()) {
    return [
        {
            title: 'General Members Quarterly Call',
            slug: 'general-members-quarterly-call',
            audience: ['All members'],
            organizerEmail: 'editor@dlc.org',
            startsAt: atDaysFromNow(7, 17, now),
            timeZone: 'America/New_York',
            rsvpDeadline: atDaysFromNow(5, 17, now),
            location: 'Online',
            joinUrl: 'https://example.org/dlc/general-members-call',
            agenda: 'Welcome and introductions.\n\nProgramme update from the research team.\n\nOpen floor for member questions.\n\nClose and next steps.',
            materialTitles: ['Leadership Working Paper'],
        },
        {
            title: 'Board of Trustees Strategy Session',
            slug: 'board-of-trustees-strategy-session',
            audience: ['Board of Trustees'],
            organizerEmail: 'board@dlc.org',
            startsAt: atDaysFromNow(12, 14, now),
            timeZone: 'America/New_York',
            rsvpDeadline: null,
            location: 'Board room and video conference',
            joinUrl: 'https://example.org/dlc/trustee-strategy',
            agenda: 'Fiduciary review.\n\nMulti-year fellowship endowment.\n\nExecutive session.',
            materialTitles: [],
        },
        {
            title: 'Advisory Board Listening Session',
            slug: 'advisory-board-listening-session',
            audience: ['Advisory Board'],
            organizerEmail: 'board@dlc.org',
            startsAt: atDaysFromNow(3, 15, now),
            timeZone: 'America/New_York',
            rsvpDeadline: atDaysFromNow(1, 15, now),
            location: 'Online',
            joinUrl: 'https://example.org/dlc/advisory-listening',
            agenda: 'Purpose of the listening session.\n\nSmall-group discussion.\n\nReport back.',
            materialTitles: [],
        },
        {
            title: 'Spring Governance Briefing',
            slug: 'spring-governance-briefing',
            audience: ['All members'],
            organizerEmail: 'editor@dlc.org',
            startsAt: atDaysFromNow(-21, 17, now),
            timeZone: 'America/New_York',
            rsvpDeadline: null,
            location: 'Online',
            joinUrl: null,
            agenda: 'A review of the spring governance cycle and the decisions that followed.',
            materialTitles: [],
        },
    ];
}
exports.buildSampleMeetings = buildSampleMeetings;
