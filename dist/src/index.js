"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.seedInitialData = exports.sendUserWelcomeEmail = exports.PUBLIC_PERMISSIONS = exports.DISCUSSION_ACTIONS_TO_REVOKE = exports.CORE_MEMBER_PERMISSIONS = exports.SELF_SERVICE_ACCOUNT_ACTIONS = exports.CORE_MEMBER_ROLES = void 0;
const node_crypto_1 = __importDefault(require("node:crypto"));
const meeting_reminder_runtime_1 = require("./api/meeting/meeting-reminder-runtime");
const articles_1 = require("./seeds/articles");
const discussions_1 = require("./seeds/discussions");
const initiatives_1 = require("./seeds/initiatives");
const meetings_1 = require("./seeds/meetings");
const pages_1 = require("./seeds/pages");
const resources_1 = require("./seeds/resources");
const videos_1 = require("./seeds/videos");
exports.CORE_MEMBER_ROLES = [
    {
        name: 'Member',
        type: 'member',
        description: 'Standard member / collaborative partner',
    },
    {
        name: 'Board Member',
        type: 'board_member',
        description: 'Board of Trustees, Directors, Advisory Board',
    },
    {
        name: 'Editor',
        type: 'editor',
        description: 'Content editor',
    },
    {
        name: 'Admin',
        type: 'admin',
        description: 'Administrator',
    },
];
/**
 * Self-service account actions.
 *
 * These two routes edit the caller and only the caller, so they are safe to
 * grant to every signed-in member. The general users-permissions CRUD actions
 * are deliberately NOT granted: `user.update` would let a member target any
 * account, which is why the ordinary profile form could not work on a real CMS.
 */
exports.SELF_SERVICE_ACCOUNT_ACTIONS = [
    'api::portal-account.portal-account.updateProfile',
    'api::portal-account.portal-account.changePassword',
];
exports.CORE_MEMBER_PERMISSIONS = {
    member: [
        'plugin::users-permissions.user.me',
        ...exports.SELF_SERVICE_ACCOUNT_ACTIONS,
        'plugin::users-permissions.role.find',
        'api::meeting.meeting.find',
        'api::meeting.meeting.findOne',
        'api::meeting.meeting.roster',
        'api::meeting.meeting.recordAttendance',
        'api::meeting-rsvp.meeting-rsvp.respond',
        'api::committee.committee.find',
        'api::committee.committee.findOne',
        'api::officer.officer.find',
        'api::officer.officer.findOne',
    ],
    board_member: [
        'plugin::users-permissions.user.me',
        ...exports.SELF_SERVICE_ACCOUNT_ACTIONS,
        'plugin::users-permissions.role.find',
        'api::meeting.meeting.find',
        'api::meeting.meeting.findOne',
        'api::meeting.meeting.roster',
        'api::meeting.meeting.recordAttendance',
        'api::meeting-rsvp.meeting-rsvp.respond',
        'api::committee.committee.find',
        'api::committee.committee.findOne',
        'api::officer.officer.find',
        'api::officer.officer.findOne',
    ],
    editor: [
        'plugin::users-permissions.user.me',
        ...exports.SELF_SERVICE_ACCOUNT_ACTIONS,
        'plugin::users-permissions.role.find',
        'api::meeting.meeting.find',
        'api::meeting.meeting.findOne',
        'api::meeting.meeting.roster',
        'api::meeting.meeting.recordAttendance',
        'api::meeting-rsvp.meeting-rsvp.respond',
        'api::private-resource.private-resource.find',
        'api::private-resource.private-resource.findOne',
        'api::private-resource.private-resource.create',
        'api::private-resource.private-resource.update',
        'api::private-resource.private-resource.delete',
        'api::committee.committee.find',
        'api::committee.committee.findOne',
        'api::committee.committee.create',
        'api::committee.committee.update',
        'api::committee.committee.delete',
        'api::officer.officer.find',
        'api::officer.officer.findOne',
        'api::officer.officer.create',
        'api::officer.officer.update',
        'api::officer.officer.delete',
    ],
    admin: [
        'plugin::users-permissions.user.me',
        ...exports.SELF_SERVICE_ACCOUNT_ACTIONS,
        'plugin::users-permissions.role.find',
        'api::meeting.meeting.find',
        'api::meeting.meeting.findOne',
        'api::meeting.meeting.roster',
        'api::meeting.meeting.recordAttendance',
        'api::meeting-rsvp.meeting-rsvp.respond',
        'api::private-resource.private-resource.find',
        'api::private-resource.private-resource.findOne',
        'api::private-resource.private-resource.create',
        'api::private-resource.private-resource.update',
        'api::private-resource.private-resource.delete',
        'api::committee.committee.find',
        'api::committee.committee.findOne',
        'api::committee.committee.create',
        'api::committee.committee.update',
        'api::committee.committee.delete',
        'api::officer.officer.find',
        'api::officer.officer.findOne',
        'api::officer.officer.create',
        'api::officer.officer.update',
        'api::officer.officer.delete',
    ],
};
/** Stale grants to remove from member roles so the CMS cannot disclose resources. */
const PRIVATE_RESOURCE_READ_ACTIONS = [
    'api::private-resource.private-resource.find',
    'api::private-resource.private-resource.findOne',
];
/**
 * General user CRUD is never a member permission.
 *
 * The self-service profile and password routes replace it. Removing any direct
 * grant on every bootstrap keeps a previously over-broad member role from
 * regaining the ability to edit another account.
 */
const GENERAL_USER_CRUD_ACTIONS = [
    'plugin::users-permissions.user.find',
    'plugin::users-permissions.user.findOne',
    'plugin::users-permissions.user.create',
    'plugin::users-permissions.user.update',
    'plugin::users-permissions.user.delete',
];
/**
 * Discussion content is served only through the Next.js policy, which reads the
 * live account and the published space before answering. A member-facing or
 * public role must never reach the CMS collection directly, because the CMS
 * cannot express "selected account OR membership category". Bootstrap removes
 * any stale grant left by a manual change.
 */
const DISCUSSION_CONTENT_TYPES = [
    'api::discussion-space.discussion-space',
    'api::discussion-thread.discussion-thread',
    'api::discussion-reply.discussion-reply',
    'api::discussion-read-state.discussion-read-state',
];
exports.DISCUSSION_ACTIONS_TO_REVOKE = DISCUSSION_CONTENT_TYPES.flatMap((uid) => ['find', 'findOne', 'create', 'update', 'delete'].map((action) => `${uid}.${action}`));
exports.PUBLIC_PERMISSIONS = [
    'api::committee.committee.find',
    'api::committee.committee.findOne',
    'api::officer.officer.find',
    'api::officer.officer.findOne',
    'api::topic.topic.find',
    'api::topic.topic.findOne',
];
async function sendUserWelcomeEmail(strapi, user) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j;
    if (!user || !user.id || !user.email) {
        return;
    }
    const token = user.resetPasswordToken || node_crypto_1.default.randomBytes(64).toString('hex');
    if (!user.resetPasswordToken && ((_a = strapi.db) === null || _a === void 0 ? void 0 : _a.query)) {
        await ((_c = (_b = strapi.db.query('plugin::users-permissions.user')).update) === null || _c === void 0 ? void 0 : _c.call(_b, {
            where: { id: user.id },
            data: { resetPasswordToken: token },
        }));
    }
    const baseUrl = process.env.FRONTEND_URL ||
        process.env.NEXT_PUBLIC_SITE_URL ||
        'http://localhost:3000';
    const resetUrl = `${baseUrl.replace(/\/+$/, '')}/reset-password?code=${token}`;
    const emailPlugin = (typeof strapi.plugin === 'function' ? strapi.plugin('email') : null) ||
        ((_d = strapi.plugins) === null || _d === void 0 ? void 0 : _d['email']);
    const emailService = (typeof (emailPlugin === null || emailPlugin === void 0 ? void 0 : emailPlugin.service) === 'function'
        ? emailPlugin.service('email')
        : null) || ((_e = emailPlugin === null || emailPlugin === void 0 ? void 0 : emailPlugin.services) === null || _e === void 0 ? void 0 : _e.email);
    if (emailService && typeof emailService.send === 'function') {
        try {
            await emailService.send({
                to: user.email,
                from: process.env.SMTP_DEFAULT_FROM ||
                    'no-reply@diversityandleadership.org',
                subject: 'Welcome to Diversity and Leadership Center - Activate Your Account',
                text: `Welcome to the Diversity and Leadership Center!\n\nPlease activate your account and set your password by visiting:\n${resetUrl}\n\nIf you did not request this account, please ignore this email.`,
                html: `<p>Welcome to the <strong>Diversity and Leadership Center</strong>!</p><p>Please activate your account and set your password by clicking the link below:</p><p><a href="${resetUrl}">Activate Account and Set Password</a></p><p>If you did not request this account, please ignore this email.</p>`,
            });
        }
        catch (err) {
            (_g = (_f = strapi.log) === null || _f === void 0 ? void 0 : _f.error) === null || _g === void 0 ? void 0 : _g.call(_f, 'Failed to send welcome email:', err);
        }
    }
    else {
        (_j = (_h = strapi.log) === null || _h === void 0 ? void 0 : _h.warn) === null || _j === void 0 ? void 0 : _j.call(_h, 'Email service not available; welcome email was skipped.');
    }
}
exports.sendUserWelcomeEmail = sendUserWelcomeEmail;
async function seedInitialData(strapi) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v, _w, _x, _y, _z, _0, _1, _2, _3, _4, _5, _6, _7, _8, _9, _10, _11, _12, _13, _14, _15, _16, _17, _18, _19, _20, _21, _22, _23, _24, _25, _26, _27, _28, _29, _30, _31, _32, _33, _34, _35, _36, _37, _38, _39, _40, _41, _42, _43, _44, _45, _46, _47, _48, _49, _50, _51, _52, _53, _54, _55, _56, _57, _58, _59, _60, _61, _62, _63, _64, _65, _66;
    const strapiAny = strapi;
    try {
        // Helper to hash password using admin::auth or users-permissions service
        const getHashedPassword = async (rawPassword) => {
            var _a, _b, _c;
            const adminAuthService = (_a = strapiAny.service) === null || _a === void 0 ? void 0 : _a.call(strapiAny, 'admin::auth');
            if (typeof (adminAuthService === null || adminAuthService === void 0 ? void 0 : adminAuthService.hashPassword) === 'function') {
                return (await adminAuthService.hashPassword(rawPassword));
            }
            const usersPlugin = (typeof strapiAny.plugin === 'function'
                ? strapiAny.plugin('users-permissions')
                : null) || ((_b = strapiAny.plugins) === null || _b === void 0 ? void 0 : _b['users-permissions']);
            const userService = (typeof (usersPlugin === null || usersPlugin === void 0 ? void 0 : usersPlugin.service) === 'function'
                ? usersPlugin.service('user')
                : null) || ((_c = usersPlugin === null || usersPlugin === void 0 ? void 0 : usersPlugin.services) === null || _c === void 0 ? void 0 : _c.user);
            if (typeof (userService === null || userService === void 0 ? void 0 : userService.ensureHashedPasswords) === 'function') {
                const hashed = (await userService.ensureHashedPasswords({
                    password: rawPassword,
                }));
                return hashed === null || hashed === void 0 ? void 0 : hashed.password;
            }
            return undefined;
        };
        // 1. Seed Strapi Admin User if none exists
        const adminUserQuery = (_b = (_a = strapiAny.db) === null || _a === void 0 ? void 0 : _a.query) === null || _b === void 0 ? void 0 : _b.call(_a, 'admin::user');
        const adminRoleQuery = (_d = (_c = strapiAny.db) === null || _c === void 0 ? void 0 : _c.query) === null || _d === void 0 ? void 0 : _d.call(_c, 'admin::role');
        if (adminUserQuery && adminRoleQuery) {
            const existingAdmin = await ((_e = adminUserQuery.findOne) === null || _e === void 0 ? void 0 : _e.call(adminUserQuery, {
                where: { email: 'admin@dlc.org' },
            }));
            if (!existingAdmin) {
                const superAdminRole = await ((_f = adminRoleQuery.findOne) === null || _f === void 0 ? void 0 : _f.call(adminRoleQuery, {
                    where: { code: 'strapi-super-admin' },
                }));
                const passwordHash = await getHashedPassword('Password123!');
                if (passwordHash && (superAdminRole === null || superAdminRole === void 0 ? void 0 : superAdminRole.id)) {
                    await ((_g = adminUserQuery.create) === null || _g === void 0 ? void 0 : _g.call(adminUserQuery, {
                        data: {
                            firstname: 'Admin',
                            lastname: 'DLC',
                            username: 'admin',
                            email: 'admin@dlc.org',
                            password: passwordHash,
                            isActive: true,
                            blocked: false,
                            roles: [superAdminRole.id],
                        },
                    }));
                    (_j = (_h = strapiAny.log) === null || _h === void 0 ? void 0 : _h.info) === null || _j === void 0 ? void 0 : _j.call(_h, '[Seed] Default Strapi Admin created: admin@dlc.org / Password123!');
                }
            }
        }
        // 2. Seed Test Member Users in users-permissions
        const userQuery = (_l = (_k = strapiAny.db) === null || _k === void 0 ? void 0 : _k.query) === null || _l === void 0 ? void 0 : _l.call(_k, 'plugin::users-permissions.user');
        const roleQuery = (_o = (_m = strapiAny.db) === null || _m === void 0 ? void 0 : _m.query) === null || _o === void 0 ? void 0 : _o.call(_m, 'plugin::users-permissions.role');
        if (userQuery && roleQuery) {
            const testUsers = [
                {
                    username: 'boardmember',
                    email: 'board@dlc.org',
                    password: 'Password123!',
                    roleType: 'board_member',
                    fullName: 'Dr. Eleanor Vance',
                    organization: 'Diversity & Leadership Council',
                    title: 'Trustee & Board Chair',
                    bio: 'Dedicated to institutional moral leadership and fiduciary stewardship.',
                    categories: ['Board of Trustees'],
                },
                {
                    username: 'member',
                    email: 'member@dlc.org',
                    password: 'Password123!',
                    roleType: 'member',
                    fullName: 'Marcus Holloway',
                    organization: 'Pacific Institute of Governance',
                    title: 'Collaborative Research Fellow',
                    bio: 'Fellow focused on interdisciplinary leadership ethics and collaborative dialogues.',
                    categories: ['General Members'],
                },
                {
                    username: 'editor',
                    email: 'editor@dlc.org',
                    password: 'Password123!',
                    roleType: 'editor',
                    fullName: 'Sarah Jenkins',
                    organization: 'Center for Public Integrity',
                    title: 'Senior Content Editor',
                    bio: 'Editor managing publications, convening briefs, and digital archives.',
                    categories: ['General Members'],
                },
            ];
            for (const u of testUsers) {
                const existing = await ((_p = userQuery.findOne) === null || _p === void 0 ? void 0 : _p.call(userQuery, {
                    where: { email: u.email },
                }));
                const passwordHash = await getHashedPassword(u.password);
                if (!existing) {
                    const role = (await ((_q = roleQuery.findOne) === null || _q === void 0 ? void 0 : _q.call(roleQuery, {
                        where: { type: u.roleType },
                    })));
                    if ((role === null || role === void 0 ? void 0 : role.id) && passwordHash) {
                        // Membership categories are components. The raw query layer treats
                        // nested objects as relation ids and rejects them, so the account is
                        // written through the documents service, which also saves components.
                        const documents = (_r = strapiAny.documents) === null || _r === void 0 ? void 0 : _r.call(strapiAny, 'plugin::users-permissions.user');
                        if (!(documents === null || documents === void 0 ? void 0 : documents.create)) {
                            throw new Error('The Strapi documents service is required to seed member accounts');
                        }
                        await documents.create({
                            data: {
                                username: u.username,
                                email: u.email,
                                password: passwordHash,
                                provider: 'local',
                                role: role.id,
                                confirmed: true,
                                blocked: false,
                                fullName: u.fullName,
                                organization: u.organization,
                                title: u.title,
                                bio: u.bio,
                                // Membership categories gate portal access (see
                                // apps/web/lib/portal/access.ts); a member may hold several.
                                membershipCategories: u.categories.map((category) => ({
                                    category,
                                })),
                            },
                        });
                        (_t = (_s = strapiAny.log) === null || _s === void 0 ? void 0 : _s.info) === null || _t === void 0 ? void 0 : _t.call(_s, `[Seed] Test user created: ${u.email} / Password123!`);
                    }
                }
                else if (passwordHash && userQuery.update && existing.id) {
                    // If user exists from previous run without password or provider, update them
                    await userQuery.update({
                        where: { id: existing.id },
                        data: {
                            provider: 'local',
                            password: passwordHash,
                            confirmed: true,
                            blocked: false,
                        },
                    });
                    (_v = (_u = strapiAny.log) === null || _u === void 0 ? void 0 : _u.info) === null || _v === void 0 ? void 0 : _v.call(_u, `[Seed] Updated test user password and provider: ${u.email} / Password123!`);
                }
            }
        }
        // 3. Seed shared topics before the resources that reference them
        (_x = (_w = strapiAny.log) === null || _w === void 0 ? void 0 : _w.info) === null || _x === void 0 ? void 0 : _x.call(_w, '[Seed] Seeding topics');
        const topicQuery = (_z = (_y = strapiAny.db) === null || _y === void 0 ? void 0 : _y.query) === null || _z === void 0 ? void 0 : _z.call(_y, 'api::topic.topic');
        const seededTopics = {};
        if (topicQuery) {
            const sampleTopics = [
                {
                    name: 'Leadership',
                    slug: 'leadership',
                    description: 'How leaders learn, decide, and hold themselves accountable across institutions.',
                },
                {
                    name: 'Governance & Ethics',
                    slug: 'governance-ethics',
                    description: 'Board stewardship, fiduciary duty, bylaws, and institutional ethics.',
                },
                {
                    name: 'Diversity, Equity & Inclusion',
                    slug: 'diversity-equity-inclusion',
                    description: 'Belonging, representation, and equitable outcomes in organizational life.',
                },
                {
                    name: 'Community Engagement',
                    slug: 'community-engagement',
                    description: 'Listening sessions, partnerships, and convening across lines of difference.',
                },
                {
                    name: 'Research & Practice',
                    slug: 'research-practice',
                    description: 'Working papers, evaluation methods, and scholarship that informs practice.',
                },
                {
                    name: 'Convenings & Dialogue',
                    slug: 'convenings-dialogue',
                    description: 'Summits, roundtables, and facilitated dialogue formats.',
                },
                {
                    name: 'Faith & Public Life',
                    slug: 'faith-public-life',
                    description: 'How faith commitments inform civic responsibility, pluralism, and public leadership.',
                },
                {
                    name: 'Institutional Design',
                    slug: 'institutional-design',
                    description: 'Structure, incentives, and accountability in organizations that serve the common good.',
                },
            ];
            for (const topic of sampleTopics) {
                let existing = (await ((_0 = topicQuery.findOne) === null || _0 === void 0 ? void 0 : _0.call(topicQuery, {
                    where: { slug: topic.slug },
                })));
                if (!(existing === null || existing === void 0 ? void 0 : existing.id)) {
                    existing = (await ((_1 = topicQuery.create) === null || _1 === void 0 ? void 0 : _1.call(topicQuery, {
                        data: { ...topic, publishedAt: new Date().toISOString() },
                    })));
                }
                if (existing === null || existing === void 0 ? void 0 : existing.id) {
                    seededTopics[topic.slug] = existing.id;
                }
            }
        }
        // 4. Seed Sample Private Resources
        (_3 = (_2 = strapiAny.log) === null || _2 === void 0 ? void 0 : _2.info) === null || _3 === void 0 ? void 0 : _3.call(_2, '[Seed] Seeding private resources');
        const resourceQuery = (_5 = (_4 = strapiAny.db) === null || _4 === void 0 ? void 0 : _4.query) === null || _5 === void 0 ? void 0 : _5.call(_4, 'api::private-resource.private-resource');
        const resourceDocuments = (_6 = strapiAny.documents) === null || _6 === void 0 ? void 0 : _6.call(strapiAny, 'api::private-resource.private-resource');
        if (resourceQuery && (resourceDocuments === null || resourceDocuments === void 0 ? void 0 : resourceDocuments.create)) {
            // Sample resources carry no attachment (`file`) metadata: nothing is
            // uploaded in local development, and invented sizes or formats would be
            // presented to visitors as fact. Each record instead points `externalUrl`
            // at a real, stable public reference document, so "Open resource" opens
            // something real. These are stand-ins for local seeding only; they are
            // never production content.
            //
            // Content audiences are repeatable components, which the raw query layer
            // rejects, so records are written through the documents service.
            for (const res of resources_1.sampleResources) {
                const existing = (await ((_7 = resourceQuery.findOne) === null || _7 === void 0 ? void 0 : _7.call(resourceQuery, {
                    where: { title: res.title },
                })));
                const { topicSlugs, ...resourceData } = res;
                const topicIds = topicSlugs
                    .map((slug) => seededTopics[slug])
                    .filter(Boolean);
                if (!existing) {
                    await resourceDocuments.create({
                        data: {
                            ...resourceData,
                            ...(topicIds.length > 0 ? { topics: topicIds } : {}),
                        },
                        status: 'published',
                    });
                    continue;
                }
                // Development-only legacy backfill, mirroring the production runbook:
                // a seeded record that predates Content audiences receives the audience
                // its reviewed fixture describes. Nothing is overwritten once an
                // administrator has set one.
                if (existing.documentId &&
                    resourceDocuments.update &&
                    (existing.audience === null || existing.audience === undefined)) {
                    await resourceDocuments.update({
                        documentId: existing.documentId,
                        data: { audience: resourceData.audience },
                    });
                }
            }
        }
        // 4b. Seed Sample Meetings
        (_9 = (_8 = strapiAny.log) === null || _8 === void 0 ? void 0 : _8.info) === null || _9 === void 0 ? void 0 : _9.call(_8, '[Seed] Seeding meetings');
        const meetingQuery = (_11 = (_10 = strapiAny.db) === null || _10 === void 0 ? void 0 : _10.query) === null || _11 === void 0 ? void 0 : _11.call(_10, 'api::meeting.meeting');
        const meetingDocuments = (_12 = strapiAny.documents) === null || _12 === void 0 ? void 0 : _12.call(strapiAny, 'api::meeting.meeting');
        if (meetingQuery && (meetingDocuments === null || meetingDocuments === void 0 ? void 0 : meetingDocuments.create) && resourceQuery) {
            for (const sample of (0, meetings_1.buildSampleMeetings)()) {
                const existing = await ((_13 = meetingQuery.findOne) === null || _13 === void 0 ? void 0 : _13.call(meetingQuery, {
                    where: { slug: sample.slug },
                }));
                if (existing)
                    continue;
                const organizer = (await ((_14 = userQuery.findOne) === null || _14 === void 0 ? void 0 : _14.call(userQuery, {
                    where: { email: sample.organizerEmail },
                })));
                const materialIds = [];
                for (const title of sample.materialTitles) {
                    const material = (await ((_15 = resourceQuery.findOne) === null || _15 === void 0 ? void 0 : _15.call(resourceQuery, {
                        where: { title },
                    })));
                    if (material === null || material === void 0 ? void 0 : material.id)
                        materialIds.push(material.id);
                }
                await meetingDocuments.create({
                    data: {
                        title: sample.title,
                        slug: sample.slug,
                        audience: sample.audience.map((label) => ({ label })),
                        ...((organizer === null || organizer === void 0 ? void 0 : organizer.id) ? { organizer: organizer.id } : {}),
                        startsAt: sample.startsAt,
                        timeZone: sample.timeZone,
                        rsvpDeadline: sample.rsvpDeadline,
                        location: sample.location,
                        joinUrl: sample.joinUrl,
                        agenda: sample.agenda,
                        ...(materialIds.length > 0 ? { materials: materialIds } : {}),
                    },
                    status: 'published',
                });
            }
        }
        // 5. Seed Sample Committees and Officers
        (_17 = (_16 = strapiAny.log) === null || _16 === void 0 ? void 0 : _16.info) === null || _17 === void 0 ? void 0 : _17.call(_16, '[Seed] Seeding committees and officers');
        const committeeQuery = (_19 = (_18 = strapiAny.db) === null || _18 === void 0 ? void 0 : _18.query) === null || _19 === void 0 ? void 0 : _19.call(_18, 'api::committee.committee');
        const officerQuery = (_21 = (_20 = strapiAny.db) === null || _20 === void 0 ? void 0 : _20.query) === null || _21 === void 0 ? void 0 : _21.call(_20, 'api::officer.officer');
        if (committeeQuery && officerQuery) {
            const sampleCommittees = [
                {
                    name: 'Board of Trustees',
                    slug: 'board-of-trustees',
                    type: 'board_of_trustees',
                    description: 'The governing body responsible for institutional oversight, strategic direction, and fiduciary stewardship.',
                    displayOrder: 1,
                    publishedAt: new Date().toISOString(),
                },
                {
                    name: 'Executive Committee',
                    slug: 'executive-committee',
                    type: 'standing_committee',
                    description: 'Strategic direction, emergency governance, and executive oversight.',
                    displayOrder: 2,
                    publishedAt: new Date().toISOString(),
                },
                {
                    name: 'Audit, Risk & Finance',
                    slug: 'audit-risk-finance',
                    type: 'standing_committee',
                    description: 'Fiscal compliance, 990 filings, endowment stewardship, and internal controls.',
                    displayOrder: 3,
                    publishedAt: new Date().toISOString(),
                },
                {
                    name: 'Governance & Nominations',
                    slug: 'governance-nominations',
                    type: 'standing_committee',
                    description: 'Bylaws maintenance, trustee vetting, board diversity, and conflict disclosures.',
                    displayOrder: 4,
                    publishedAt: new Date().toISOString(),
                },
                {
                    name: 'Academic & Research Advisory',
                    slug: 'academic-research-advisory',
                    type: 'standing_committee',
                    description: 'Methodology validation, research partnerships, and public scholarship integrity.',
                    displayOrder: 5,
                    publishedAt: new Date().toISOString(),
                },
                {
                    name: 'Executive Advisory Board',
                    slug: 'executive-advisory-board',
                    type: 'advisory_board',
                    description: 'External thought leaders providing non-fiduciary counsel on cross-sector leadership initiatives.',
                    displayOrder: 6,
                    publishedAt: new Date().toISOString(),
                },
            ];
            const createdCommittees = {};
            for (const comm of sampleCommittees) {
                let existing = (await ((_22 = committeeQuery.findOne) === null || _22 === void 0 ? void 0 : _22.call(committeeQuery, {
                    where: { slug: comm.slug },
                })));
                if (!existing) {
                    existing = (await ((_23 = committeeQuery.create) === null || _23 === void 0 ? void 0 : _23.call(committeeQuery, { data: comm })));
                }
                if (existing === null || existing === void 0 ? void 0 : existing.id) {
                    createdCommittees[comm.slug] = existing;
                }
            }
            const sampleOfficers = [
                {
                    fullName: 'Dr. Aris Thorne',
                    role: 'Trustee Chair & President',
                    bio: 'Leading institutional strategy and moral leadership across collaborative research initiatives.',
                    isOfficer: true,
                    isChair: true,
                    displayOrder: 1,
                    committeeSlugs: ['board-of-trustees', 'executive-committee'],
                    publishedAt: new Date().toISOString(),
                },
                {
                    fullName: 'Prof. Maya Sen',
                    role: 'Vice Chair & Research Director',
                    bio: 'Directing collaborative academic research and public scholarship integrity frameworks.',
                    isOfficer: true,
                    isChair: true,
                    displayOrder: 2,
                    committeeSlugs: ['board-of-trustees', 'academic-research-advisory'],
                    publishedAt: new Date().toISOString(),
                },
                {
                    fullName: 'Marcus Vance, CPA',
                    role: 'Treasurer & Finance Chair',
                    bio: 'Overseeing fiscal compliance, audit governance, and endowment stewardship.',
                    isOfficer: true,
                    isChair: true,
                    displayOrder: 3,
                    committeeSlugs: ['board-of-trustees', 'audit-risk-finance'],
                    publishedAt: new Date().toISOString(),
                },
                {
                    fullName: 'Elena Rostova, J.D.',
                    role: 'Secretary & Governance Chair',
                    bio: 'Managing bylaws adherence, trustee vetting, conflict disclosures, and organizational ethics.',
                    isOfficer: true,
                    isChair: true,
                    displayOrder: 4,
                    committeeSlugs: ['board-of-trustees', 'governance-nominations'],
                    publishedAt: new Date().toISOString(),
                },
                {
                    fullName: 'Dr. Eleanor Vance',
                    role: 'Trustee',
                    bio: 'Dedicated to institutional moral leadership and fiduciary stewardship across healthcare initiatives.',
                    isOfficer: false,
                    isChair: false,
                    displayOrder: 5,
                    committeeSlugs: ['board-of-trustees', 'audit-risk-finance'],
                    publishedAt: new Date().toISOString(),
                },
                {
                    fullName: 'Marcus Holloway',
                    role: 'Advisory Fellow',
                    bio: 'Fellow focused on interdisciplinary leadership ethics and collaborative community dialogues.',
                    isOfficer: false,
                    isChair: false,
                    displayOrder: 6,
                    committeeSlugs: [
                        'executive-advisory-board',
                        'academic-research-advisory',
                    ],
                    publishedAt: new Date().toISOString(),
                },
            ];
            for (const off of sampleOfficers) {
                const existing = await ((_24 = officerQuery.findOne) === null || _24 === void 0 ? void 0 : _24.call(officerQuery, {
                    where: { fullName: off.fullName },
                }));
                if (!existing) {
                    const committeeIds = off.committeeSlugs
                        .map((slug) => { var _a; return (_a = createdCommittees[slug]) === null || _a === void 0 ? void 0 : _a.id; })
                        .filter(Boolean);
                    const { committeeSlugs: _, ...officerData } = off;
                    await ((_25 = officerQuery.create) === null || _25 === void 0 ? void 0 : _25.call(officerQuery, {
                        data: {
                            ...officerData,
                            committees: committeeIds,
                        },
                    }));
                }
            }
        }
        // 5b. Seed sample initiatives and committee updates. Initiatives are portal
        // content with exactly one sponsoring Committee and an explicit Content
        // audience. Related meetings and resources keep their own access rules; the
        // website filters both before rendering them.
        (_27 = (_26 = strapiAny.log) === null || _26 === void 0 ? void 0 : _26.info) === null || _27 === void 0 ? void 0 : _27.call(_26, '[Seed] Seeding initiatives and committee updates');
        const initiativeQuery = (_29 = (_28 = strapiAny.db) === null || _28 === void 0 ? void 0 : _28.query) === null || _29 === void 0 ? void 0 : _29.call(_28, 'api::initiative.initiative');
        const initiativeDocuments = (_30 = strapiAny.documents) === null || _30 === void 0 ? void 0 : _30.call(strapiAny, 'api::initiative.initiative');
        const committeeUpdateQuery = (_32 = (_31 = strapiAny.db) === null || _31 === void 0 ? void 0 : _31.query) === null || _32 === void 0 ? void 0 : _32.call(_31, 'api::committee-update.committee-update');
        const committeeUpdateDocuments = (_33 = strapiAny.documents) === null || _33 === void 0 ? void 0 : _33.call(strapiAny, 'api::committee-update.committee-update');
        if (initiativeQuery &&
            (initiativeDocuments === null || initiativeDocuments === void 0 ? void 0 : initiativeDocuments.create) &&
            committeeUpdateQuery &&
            (committeeUpdateDocuments === null || committeeUpdateDocuments === void 0 ? void 0 : committeeUpdateDocuments.create)) {
            const resolveCommitteeId = async (slug) => {
                var _a, _b;
                if (!committeeQuery)
                    return null;
                const row = (await ((_a = committeeQuery.findOne) === null || _a === void 0 ? void 0 : _a.call(committeeQuery, {
                    where: { slug },
                })));
                return (_b = row === null || row === void 0 ? void 0 : row.id) !== null && _b !== void 0 ? _b : null;
            };
            const resolveMeetingIds = async (titles) => {
                var _a;
                if (!meetingQuery)
                    return [];
                const ids = [];
                for (const title of titles) {
                    const row = (await ((_a = meetingQuery.findOne) === null || _a === void 0 ? void 0 : _a.call(meetingQuery, {
                        where: { title },
                    })));
                    if (row === null || row === void 0 ? void 0 : row.id)
                        ids.push(row.id);
                }
                return ids;
            };
            const resolveResourceIds = async (titles) => {
                var _a;
                if (!resourceQuery)
                    return [];
                const ids = [];
                for (const title of titles) {
                    const row = (await ((_a = resourceQuery.findOne) === null || _a === void 0 ? void 0 : _a.call(resourceQuery, {
                        where: { title },
                    })));
                    if (row === null || row === void 0 ? void 0 : row.id)
                        ids.push(row.id);
                }
                return ids;
            };
            const initiativeIds = {};
            for (const sample of (0, initiatives_1.buildSampleInitiatives)()) {
                const existing = (await ((_34 = initiativeQuery.findOne) === null || _34 === void 0 ? void 0 : _34.call(initiativeQuery, {
                    where: { slug: sample.slug },
                })));
                if (existing === null || existing === void 0 ? void 0 : existing.id) {
                    initiativeIds[sample.slug] = existing.id;
                    continue;
                }
                const committeeId = await resolveCommitteeId(sample.committeeSlug);
                if (!committeeId)
                    continue;
                const [meetingIds, resourceIds] = await Promise.all([
                    resolveMeetingIds(sample.meetingTitles),
                    resolveResourceIds(sample.resourceTitles),
                ]);
                const created = (await initiativeDocuments.create({
                    data: {
                        title: sample.title,
                        slug: sample.slug,
                        purpose: sample.purpose,
                        lead: sample.lead,
                        status: sample.status,
                        audience: sample.audience,
                        committee: committeeId,
                        ...(meetingIds.length > 0 ? { meetings: meetingIds } : {}),
                        ...(resourceIds.length > 0 ? { resources: resourceIds } : {}),
                    },
                    status: 'published',
                }));
                if (created === null || created === void 0 ? void 0 : created.id)
                    initiativeIds[sample.slug] = created.id;
            }
            for (const sample of (0, initiatives_1.buildSampleCommitteeUpdates)()) {
                const existing = await ((_35 = committeeUpdateQuery.findOne) === null || _35 === void 0 ? void 0 : _35.call(committeeUpdateQuery, {
                    where: { slug: sample.slug },
                }));
                if (existing)
                    continue;
                const committeeId = await resolveCommitteeId(sample.committeeSlug);
                if (!committeeId)
                    continue;
                const [meetingIds, resourceIds] = await Promise.all([
                    resolveMeetingIds(sample.meetingTitles),
                    resolveResourceIds(sample.resourceTitles),
                ]);
                const initiativeId = sample.initiativeSlug
                    ? initiativeIds[sample.initiativeSlug]
                    : undefined;
                await committeeUpdateDocuments.create({
                    data: {
                        title: sample.title,
                        slug: sample.slug,
                        publishedOn: sample.publishedOn,
                        preview: sample.preview,
                        body: sample.body,
                        audience: sample.audience,
                        committee: committeeId,
                        ...(initiativeId ? { initiative: initiativeId } : {}),
                        ...(meetingIds.length > 0 ? { meetings: meetingIds } : {}),
                        ...(resourceIds.length > 0 ? { resources: resourceIds } : {}),
                    },
                    status: 'published',
                });
            }
        }
        // 6. Seed Sample Videos and Playlists
        (_37 = (_36 = strapiAny.log) === null || _36 === void 0 ? void 0 : _36.info) === null || _37 === void 0 ? void 0 : _37.call(_36, '[Seed] Seeding videos and playlists');
        const videoQuery = (_39 = (_38 = strapiAny.db) === null || _38 === void 0 ? void 0 : _38.query) === null || _39 === void 0 ? void 0 : _39.call(_38, 'api::video.video');
        const playlistQuery = (_41 = (_40 = strapiAny.db) === null || _40 === void 0 ? void 0 : _40.query) === null || _41 === void 0 ? void 0 : _41.call(_40, 'api::playlist.playlist');
        if (videoQuery && playlistQuery) {
            const seededVideos = {};
            for (const video of videos_1.sampleVideos) {
                const existing = (await ((_42 = videoQuery.findOne) === null || _42 === void 0 ? void 0 : _42.call(videoQuery, {
                    where: { slug: video.slug },
                })));
                if (!(existing === null || existing === void 0 ? void 0 : existing.id)) {
                    const { topicSlugs, ...videoData } = video;
                    const topicIds = topicSlugs
                        .map((slug) => seededTopics[slug])
                        .filter(Boolean);
                    const created = (await ((_43 = videoQuery.create) === null || _43 === void 0 ? void 0 : _43.call(videoQuery, {
                        data: {
                            ...videoData,
                            publishedAt: video.Published,
                            ...(topicIds.length > 0 ? { topics: topicIds } : {}),
                        },
                    })));
                    if (created === null || created === void 0 ? void 0 : created.id) {
                        seededVideos[video.slug] = created.id;
                    }
                }
                else {
                    seededVideos[video.slug] = existing.id;
                }
            }
            for (const playlist of videos_1.samplePlaylists) {
                const videoIds = playlist.videoSlugs
                    .map((slug) => seededVideos[slug])
                    .filter((id) => Boolean(id));
                const existing = await ((_44 = playlistQuery.findOne) === null || _44 === void 0 ? void 0 : _44.call(playlistQuery, {
                    where: { slug: playlist.slug },
                }));
                if (existing === null || existing === void 0 ? void 0 : existing.id) {
                    // Keep already-seeded playlists in sync with the sample video list.
                    await ((_45 = playlistQuery.update) === null || _45 === void 0 ? void 0 : _45.call(playlistQuery, {
                        where: { id: existing.id },
                        data: { videos: videoIds },
                    }));
                    continue;
                }
                await ((_46 = playlistQuery.create) === null || _46 === void 0 ? void 0 : _46.call(playlistQuery, {
                    data: {
                        title: playlist.title,
                        slug: playlist.slug,
                        description: playlist.description,
                        publishedAt: new Date().toISOString(),
                        ...(videoIds.length > 0 ? { videos: videoIds } : {}),
                    },
                }));
            }
        }
        // 7. Seed Authors and Articles
        const authorQuery = (_48 = (_47 = strapiAny.db) === null || _47 === void 0 ? void 0 : _47.query) === null || _48 === void 0 ? void 0 : _48.call(_47, 'api::author.author');
        const articleQuery = (_50 = (_49 = strapiAny.db) === null || _49 === void 0 ? void 0 : _49.query) === null || _50 === void 0 ? void 0 : _50.call(_49, 'api::article.article');
        if (authorQuery && articleQuery) {
            try {
                const seededAuthors = {};
                for (const author of articles_1.sampleAuthors) {
                    let existing = (await ((_51 = authorQuery.findOne) === null || _51 === void 0 ? void 0 : _51.call(authorQuery, {
                        where: { slug: author.slug },
                    })));
                    if (!(existing === null || existing === void 0 ? void 0 : existing.id)) {
                        existing = (await ((_52 = authorQuery.create) === null || _52 === void 0 ? void 0 : _52.call(authorQuery, {
                            data: {
                                ...author,
                                publishedAt: new Date().toISOString(),
                            },
                        })));
                    }
                    if (existing === null || existing === void 0 ? void 0 : existing.id) {
                        seededAuthors[author.slug] = existing.id;
                    }
                }
                for (const article of articles_1.sampleArticles) {
                    const existing = await ((_53 = articleQuery.findOne) === null || _53 === void 0 ? void 0 : _53.call(articleQuery, {
                        where: { Slug: article.Slug },
                    }));
                    if (existing)
                        continue;
                    const { authorSlug, topicSlugs, body: _body, quote: _quote, ...articleData } = article;
                    const authorId = seededAuthors[authorSlug];
                    const topicIds = topicSlugs
                        .map((slug) => seededTopics[slug])
                        .filter(Boolean);
                    const publishedAt = `${article.Published}T12:00:00.000Z`;
                    await ((_54 = articleQuery.create) === null || _54 === void 0 ? void 0 : _54.call(articleQuery, {
                        data: {
                            ...articleData,
                            publishedAt,
                            ...(authorId ? { author: authorId } : {}),
                            ...(topicIds.length > 0 ? { topics: topicIds } : {}),
                        },
                    }));
                }
            }
            catch (err) {
                (_56 = (_55 = strapiAny.log) === null || _55 === void 0 ? void 0 : _55.warn) === null || _56 === void 0 ? void 0 : _56.call(_55, '[Seed] Article seeding skipped:', err);
            }
        }
        // 8. Seed the page content the website reads from single types.
        try {
            const seedSingleType = async (uid, data) => {
                var _a, _b, _c, _d;
                const query = (_b = (_a = strapiAny.db) === null || _a === void 0 ? void 0 : _a.query) === null || _b === void 0 ? void 0 : _b.call(_a, uid);
                if (!(query === null || query === void 0 ? void 0 : query.findOne) || !(query === null || query === void 0 ? void 0 : query.create))
                    return;
                const existing = await query.findOne({ where: {} });
                if (!existing) {
                    await query.create({
                        data: {
                            ...data,
                            publishedAt: new Date().toISOString(),
                        },
                    });
                    (_d = (_c = strapiAny.log) === null || _c === void 0 ? void 0 : _c.info) === null || _d === void 0 ? void 0 : _d.call(_c, `[Seed] Created ${uid}`);
                }
            };
            await seedSingleType('api::global.global', pages_1.globalSeed);
            await seedSingleType('api::articles-page.articles-page', pages_1.articlesPageSeed);
            await seedSingleType('api::home-page.home-page', pages_1.homePageSeed);
        }
        catch (err) {
            (_58 = (_57 = strapiAny.log) === null || _57 === void 0 ? void 0 : _57.warn) === null || _58 === void 0 ? void 0 : _58.call(_57, '[Seed] Page content seeding skipped:', err);
        }
        // 9. Seed sample portal announcements, one per Content audience, so local
        // development can exercise audience-scoped lists and details. These are
        // stand-ins only and are never production content.
        (_60 = (_59 = strapiAny.log) === null || _59 === void 0 ? void 0 : _59.info) === null || _60 === void 0 ? void 0 : _60.call(_59, '[Seed] Seeding announcements');
        const announcementQuery = (_62 = (_61 = strapiAny.db) === null || _61 === void 0 ? void 0 : _61.query) === null || _62 === void 0 ? void 0 : _62.call(_61, 'api::announcement.announcement');
        const announcementDocuments = (_63 = strapiAny.documents) === null || _63 === void 0 ? void 0 : _63.call(strapiAny, 'api::announcement.announcement');
        if (announcementQuery && (announcementDocuments === null || announcementDocuments === void 0 ? void 0 : announcementDocuments.create)) {
            const paragraph = (text) => ({
                type: 'paragraph',
                children: [{ type: 'text', text }],
            });
            const sampleAnnouncements = [
                {
                    title: '2025 Annual Member Assembly & Plenary Registration',
                    slug: '2025-annual-member-assembly',
                    publishedOn: '2025-02-18',
                    preview: 'Registration is open for the hybrid Spring Assembly. Submit breakout proposals and review the collaborative priority briefs before the session.',
                    body: [
                        paragraph('Registration is now open for the hybrid Spring Assembly. Members can join on site or online, and the plenary will be recorded for those who cannot attend live.'),
                        paragraph('Breakout proposals are due two weeks before the session. Please review the collaborative priority briefs in the resource library and bring your questions to the plenary.'),
                    ],
                    audience: ['All members'],
                },
                {
                    title: 'Advisory Board Nominations Open for 2025',
                    slug: 'advisory-board-nominations-2025',
                    publishedOn: '2025-02-04',
                    preview: 'The Governance & Nominations Committee is accepting Advisory Board nominations through the end of the month.',
                    body: [
                        paragraph('The Governance & Nominations Committee is accepting nominations for the Advisory Board through the end of the month.'),
                        paragraph('Nominees should bring cross-sector experience and a commitment to collaborative leadership. Please send questions to the committee chair.'),
                    ],
                    audience: ['Advisory Board'],
                },
                {
                    title: 'Q1 Governance & Board Resolutions Published',
                    slug: 'q1-governance-resolutions',
                    publishedOn: '2025-01-22',
                    preview: 'The Board of Trustees has published ratified resolutions, committee appointment notices, and the updated assembly charter.',
                    body: [
                        paragraph('The Board of Trustees has ratified the Q1 resolutions and published them with the committee appointment notices and the updated assembly charter.'),
                        paragraph('Trustees can review the resolutions in the Board Room archive. Minutes will follow after the next quarterly meeting.'),
                    ],
                    audience: ['Board of Trustees'],
                },
                {
                    title: 'New Working Draft: Collaborative Public Health Leadership',
                    slug: 'collaborative-public-health-leadership-draft',
                    publishedOn: '2025-01-10',
                    preview: 'The health equity working group has released its initial findings for member consultation before the draft is finalized.',
                    body: [
                        paragraph('The health equity working group has released its initial findings on collaborative public health leadership.'),
                        paragraph('Members are invited to review the draft and join the consultation roundtables scheduled for next month.'),
                    ],
                    audience: ['General Members'],
                },
            ];
            for (const announcement of sampleAnnouncements) {
                const existing = await ((_64 = announcementQuery.findOne) === null || _64 === void 0 ? void 0 : _64.call(announcementQuery, {
                    where: { slug: announcement.slug },
                }));
                if (existing)
                    continue;
                await announcementDocuments.create({
                    data: {
                        ...announcement,
                        // Content audiences are components; the documents service saves
                        // them, the raw query layer would treat the rows as relation ids.
                        audience: announcement.audience.map((label) => ({ label })),
                    },
                    status: 'published',
                });
            }
        }
    }
    catch (err) {
        (_66 = (_65 = strapiAny.log) === null || _65 === void 0 ? void 0 : _65.warn) === null || _66 === void 0 ? void 0 : _66.call(_65, '[Seed] Initial data seeding skipped:', err instanceof Error ? err.stack : err);
    }
}
exports.seedInitialData = seedInitialData;
exports.default = {
    register( /* { strapi }: { strapi: Core.Strapi } */) { },
    async bootstrap({ strapi }) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k;
        const strapiTyped = strapi;
        const roleIds = new Map();
        for (const role of exports.CORE_MEMBER_ROLES) {
            let existing = (await strapiTyped.db
                .query('plugin::users-permissions.role')
                .findOne({
                where: { type: role.type },
            }));
            if (!existing) {
                existing = (await strapiTyped.db
                    .query('plugin::users-permissions.role')
                    .create({
                    data: role,
                }));
            }
            if (existing === null || existing === void 0 ? void 0 : existing.id) {
                roleIds.set(role.type, existing.id);
                const actions = (_a = exports.CORE_MEMBER_PERMISSIONS[role.type]) !== null && _a !== void 0 ? _a : [];
                for (const action of actions) {
                    const existingPermission = await strapiTyped.db
                        .query('plugin::users-permissions.permission')
                        .findOne({
                        where: {
                            action,
                            role: existing.id,
                        },
                    });
                    if (!existingPermission) {
                        await strapiTyped.db
                            .query('plugin::users-permissions.permission')
                            .create({
                            data: {
                                action,
                                role: existing.id,
                            },
                        });
                    }
                }
            }
        }
        // Existing deployments may already carry direct read grants from the old
        // role-based model. Removing them on every bootstrap is narrow and
        // idempotent: editorial and administrative roles keep their access.
        for (const roleType of ['member', 'board_member']) {
            const roleId = roleIds.get(roleType);
            if (!roleId)
                continue;
            await strapiTyped.db
                .query('plugin::users-permissions.permission')
                .deleteMany({
                where: {
                    role: roleId,
                    action: { $in: PRIVATE_RESOURCE_READ_ACTIONS },
                },
            });
            // Self-service account writes are the only account actions a member
            // needs; no member role keeps general user CRUD.
            await strapiTyped.db
                .query('plugin::users-permissions.permission')
                .deleteMany({
                where: {
                    role: roleId,
                    action: { $in: GENERAL_USER_CRUD_ACTIONS },
                },
            });
            // Discussion content is enforced by the website against the live account
            // and the published space, never by a member role in the CMS.
            await strapiTyped.db
                .query('plugin::users-permissions.permission')
                .deleteMany({
                where: {
                    role: roleId,
                    action: { $in: exports.DISCUSSION_ACTIONS_TO_REVOKE },
                },
            });
        }
        const publicRole = (await strapiTyped.db
            .query('plugin::users-permissions.role')
            .findOne({
            where: { type: 'public' },
        }));
        if (publicRole === null || publicRole === void 0 ? void 0 : publicRole.id) {
            // A manual grant on the public role must not expose member discussions.
            await strapiTyped.db
                .query('plugin::users-permissions.permission')
                .deleteMany({
                where: {
                    role: publicRole.id,
                    action: { $in: exports.DISCUSSION_ACTIONS_TO_REVOKE },
                },
            });
            for (const action of exports.PUBLIC_PERMISSIONS) {
                const existingPermission = await strapiTyped.db
                    .query('plugin::users-permissions.permission')
                    .findOne({
                    where: {
                        action,
                        role: publicRole.id,
                    },
                });
                if (!existingPermission) {
                    await strapiTyped.db
                        .query('plugin::users-permissions.permission')
                        .create({
                        data: {
                            action,
                            role: publicRole.id,
                        },
                    });
                }
            }
        }
        (_d = (_c = (_b = strapiTyped.db) === null || _b === void 0 ? void 0 : _b.lifecycles) === null || _c === void 0 ? void 0 : _c.subscribe) === null || _d === void 0 ? void 0 : _d.call(_c, {
            models: ['plugin::users-permissions.user'],
            async afterCreate(event) {
                if (event === null || event === void 0 ? void 0 : event.result) {
                    await sendUserWelcomeEmail(strapi, event.result);
                }
            },
        });
        // Fixed 24-hour meeting email offsets run only when an operator opts in.
        // The default is off so a deployment cannot mail members before SMTP and a
        // non-production transport are deliberately configured. The unique ledger
        // index is verified before scheduling: without it, two processes could
        // both claim and send the same message.
        const remindersEnabled = process.env.MEETING_REMINDERS_ENABLED === 'true';
        const ledgerReady = remindersEnabled
            ? await (0, meeting_reminder_runtime_1.ensureMeetingReminderDeliveryUniqueKey)(strapi)
            : false;
        const reminderCron = remindersEnabled && !ledgerReady
            ? { scheduled: false, reason: 'ledger-unavailable' }
            : (0, meeting_reminder_runtime_1.registerMeetingReminderCron)(strapi, process.env);
        if (reminderCron.scheduled) {
            (_f = (_e = strapi.log) === null || _e === void 0 ? void 0 : _e.info) === null || _f === void 0 ? void 0 : _f.call(_e, `[meeting-reminders] scheduled with cron "${reminderCron.expression}"`);
        }
        else if (reminderCron.reason === 'cron-unavailable') {
            (_h = (_g = strapi.log) === null || _g === void 0 ? void 0 : _g.warn) === null || _h === void 0 ? void 0 : _h.call(_g, '[meeting-reminders] enabled but the Strapi cron service is unavailable');
        }
        else if (reminderCron.reason === 'ledger-unavailable') {
            (_k = (_j = strapi.log) === null || _j === void 0 ? void 0 : _j.error) === null || _k === void 0 ? void 0 : _k.call(_j, '[meeting-reminders] enabled but the delivery ledger unique key could not be ensured (duplicate keys or a database error); the job was not scheduled and no ledger rows were changed. See the duplicate-ledger recovery steps in README.md');
        }
        // The five legacy spaces are structural records, not development samples:
        // existing threads must keep their space on every deployment. Creation is
        // idempotent by slug and never overwrites an administrator's edits.
        await (0, discussions_1.ensureDefaultDiscussionSpaces)(strapi);
        await (0, discussions_1.linkLegacyDiscussionThreads)(strapi);
        // Seed initial admin, test member accounts, and sample private resources ONLY in development
        if (process.env.NODE_ENV === 'development') {
            await seedInitialData(strapi);
        }
    },
};
