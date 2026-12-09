import crypto from 'node:crypto';

import {
  ensureMeetingReminderDeliveryUniqueKey,
  registerMeetingReminderCron,
} from './api/meeting/meeting-reminder-runtime';
import { sampleArticles, sampleAuthors } from './seeds/articles';
import {
  ensureDefaultDiscussionSpaces,
  linkLegacyDiscussionThreads,
} from './seeds/discussions';
import {
  buildSampleCommitteeUpdates,
  buildSampleInitiatives,
} from './seeds/initiatives';
import { buildSampleMeetings } from './seeds/meetings';
import { articlesPageSeed, globalSeed, homePageSeed } from './seeds/pages';
import { sampleResources } from './seeds/resources';
import { samplePlaylists, sampleVideos } from './seeds/videos';

export const CORE_MEMBER_ROLES = [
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
] as const;

/**
 * Self-service account actions.
 *
 * These two routes edit the caller and only the caller, so they are safe to
 * grant to every signed-in member. The general users-permissions CRUD actions
 * are deliberately NOT granted: `user.update` would let a member target any
 * account, which is why the ordinary profile form could not work on a real CMS.
 */
export const SELF_SERVICE_ACCOUNT_ACTIONS = [
  'api::portal-account.portal-account.updateProfile',
  'api::portal-account.portal-account.changePassword',
];

export const CORE_MEMBER_PERMISSIONS: Record<string, string[]> = {
  member: [
    'plugin::users-permissions.user.me',
    ...SELF_SERVICE_ACCOUNT_ACTIONS,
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
    ...SELF_SERVICE_ACCOUNT_ACTIONS,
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
    ...SELF_SERVICE_ACCOUNT_ACTIONS,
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
    ...SELF_SERVICE_ACCOUNT_ACTIONS,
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

export const DISCUSSION_ACTIONS_TO_REVOKE: string[] =
  DISCUSSION_CONTENT_TYPES.flatMap((uid) =>
    ['find', 'findOne', 'create', 'update', 'delete'].map(
      (action) => `${uid}.${action}`,
    ),
  );

export const PUBLIC_PERMISSIONS: string[] = [
  'api::committee.committee.find',
  'api::committee.committee.findOne',
  'api::officer.officer.find',
  'api::officer.officer.findOne',
  'api::topic.topic.find',
  'api::topic.topic.findOne',
];

export interface UserLifecyclePayload {
  id?: number | string;
  email?: string;
  username?: string;
  resetPasswordToken?: string | null;
}

export interface EmailService {
  send?: (options: Record<string, unknown>) => Promise<unknown>;
}

export interface StrapiPluginWithEmail {
  services?: Record<string, EmailService>;
  service?: (name: string) => EmailService;
}

export interface StrapiAppContext {
  db?: {
    query?: (entity: string) => {
      findOne?: (params: unknown) => Promise<unknown>;
      create?: (params: unknown) => Promise<unknown>;
      update?: (params: unknown) => Promise<unknown>;
      deleteMany?: (params: unknown) => Promise<unknown>;
    };
    lifecycles?: {
      subscribe?: (subscriber: {
        models: string[];
        afterCreate?: (event: {
          result?: UserLifecyclePayload;
        }) => Promise<void>;
      }) => void;
    };
  };
  plugins?: Record<string, StrapiPluginWithEmail>;
  plugin?: (name: string) => StrapiPluginWithEmail | null;
  log?: {
    error?: (...args: unknown[]) => void;
    warn?: (...args: unknown[]) => void;
  };
}

export async function sendUserWelcomeEmail(
  strapi: StrapiAppContext,
  user: UserLifecyclePayload,
) {
  if (!user || !user.id || !user.email) {
    return;
  }

  const token =
    user.resetPasswordToken || crypto.randomBytes(64).toString('hex');

  if (!user.resetPasswordToken && strapi.db?.query) {
    await strapi.db.query('plugin::users-permissions.user').update?.({
      where: { id: user.id },
      data: { resetPasswordToken: token },
    });
  }

  const baseUrl =
    process.env.FRONTEND_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    'http://localhost:3000';
  const resetUrl = `${baseUrl.replace(/\/+$/, '')}/reset-password?code=${token}`;

  const emailPlugin =
    (typeof strapi.plugin === 'function' ? strapi.plugin('email') : null) ||
    strapi.plugins?.['email'];

  const emailService =
    (typeof emailPlugin?.service === 'function'
      ? emailPlugin.service('email')
      : null) || emailPlugin?.services?.email;

  if (emailService && typeof emailService.send === 'function') {
    try {
      await emailService.send({
        to: user.email,
        from:
          process.env.SMTP_DEFAULT_FROM ||
          'no-reply@diversityandleadership.org',
        subject:
          'Welcome to Diversity and Leadership Center - Activate Your Account',
        text: `Welcome to the Diversity and Leadership Center!\n\nPlease activate your account and set your password by visiting:\n${resetUrl}\n\nIf you did not request this account, please ignore this email.`,
        html: `<p>Welcome to the <strong>Diversity and Leadership Center</strong>!</p><p>Please activate your account and set your password by clicking the link below:</p><p><a href="${resetUrl}">Activate Account and Set Password</a></p><p>If you did not request this account, please ignore this email.</p>`,
      });
    } catch (err) {
      strapi.log?.error?.('Failed to send welcome email:', err);
    }
  } else {
    strapi.log?.warn?.(
      'Email service not available; welcome email was skipped.',
    );
  }
}

export async function seedInitialData(strapi: unknown) {
  const strapiAny = strapi as {
    db?: {
      query?: (entity: string) => {
        findOne?: (params: {
          where: Record<string, unknown>;
        }) => Promise<Record<string, unknown> | null>;
        create?: (params: {
          data: Record<string, unknown>;
        }) => Promise<Record<string, unknown>>;
        update?: (params: {
          where: Record<string, unknown>;
          data: Record<string, unknown>;
        }) => Promise<Record<string, unknown>>;
        count?: (params?: unknown) => Promise<number>;
      };
    };
    service?: (name: string) => Record<string, (...args: unknown[]) => unknown>;
    plugin?: (name: string) => {
      service?: (
        name: string,
      ) => Record<string, (...args: unknown[]) => unknown>;
      services?: Record<
        string,
        Record<string, (...args: unknown[]) => unknown>
      >;
    } | null;
    plugins?: Record<
      string,
      {
        service?: (
          name: string,
        ) => Record<string, (...args: unknown[]) => unknown>;
        services?: Record<
          string,
          Record<string, (...args: unknown[]) => unknown>
        >;
      }
    >;
    documents?: (uid: string) => {
      create?: (params: {
        data: Record<string, unknown>;
        status?: 'draft' | 'published';
      }) => Promise<Record<string, unknown> | null>;
      update?: (params: {
        documentId: string;
        data: Record<string, unknown>;
        status?: 'draft' | 'published';
      }) => Promise<Record<string, unknown> | null>;
    };
    log?: {
      info?: (...args: unknown[]) => void;
      warn?: (...args: unknown[]) => void;
    };
  };

  try {
    // Helper to hash password using admin::auth or users-permissions service
    const getHashedPassword = async (
      rawPassword: string,
    ): Promise<string | undefined> => {
      const adminAuthService = strapiAny.service?.('admin::auth');
      if (typeof adminAuthService?.hashPassword === 'function') {
        return (await adminAuthService.hashPassword(rawPassword)) as string;
      }
      const usersPlugin =
        (typeof strapiAny.plugin === 'function'
          ? strapiAny.plugin('users-permissions')
          : null) || strapiAny.plugins?.['users-permissions'];
      const userService =
        (typeof usersPlugin?.service === 'function'
          ? usersPlugin.service('user')
          : null) || usersPlugin?.services?.user;
      if (typeof userService?.ensureHashedPasswords === 'function') {
        const hashed = (await userService.ensureHashedPasswords({
          password: rawPassword,
        })) as { password?: string };
        return hashed?.password;
      }
      return undefined;
    };

    // 1. Seed Strapi Admin User if none exists
    const adminUserQuery = strapiAny.db?.query?.('admin::user');
    const adminRoleQuery = strapiAny.db?.query?.('admin::role');
    if (adminUserQuery && adminRoleQuery) {
      const existingAdmin = await adminUserQuery.findOne?.({
        where: { email: 'admin@dlc.org' },
      });

      if (!existingAdmin) {
        const superAdminRole = await adminRoleQuery.findOne?.({
          where: { code: 'strapi-super-admin' },
        });

        const passwordHash = await getHashedPassword('Password123!');

        if (passwordHash && superAdminRole?.id) {
          await adminUserQuery.create?.({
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
          });
          strapiAny.log?.info?.(
            '[Seed] Default Strapi Admin created: admin@dlc.org / Password123!',
          );
        }
      }
    }

    // 2. Seed Test Member Users in users-permissions
    const userQuery = strapiAny.db?.query?.('plugin::users-permissions.user');
    const roleQuery = strapiAny.db?.query?.('plugin::users-permissions.role');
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
        const existing = await userQuery.findOne?.({
          where: { email: u.email },
        });

        const passwordHash = await getHashedPassword(u.password);

        if (!existing) {
          const role = (await roleQuery.findOne?.({
            where: { type: u.roleType },
          })) as { id?: number } | null;

          if (role?.id && passwordHash) {
            // Membership categories are components. The raw query layer treats
            // nested objects as relation ids and rejects them, so the account is
            // written through the documents service, which also saves components.
            const documents = strapiAny.documents?.(
              'plugin::users-permissions.user',
            );
            if (!documents?.create) {
              throw new Error(
                'The Strapi documents service is required to seed member accounts',
              );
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
            strapiAny.log?.info?.(
              `[Seed] Test user created: ${u.email} / Password123!`,
            );
          }
        } else if (passwordHash && userQuery.update && existing.id) {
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
          strapiAny.log?.info?.(
            `[Seed] Updated test user password and provider: ${u.email} / Password123!`,
          );
        }
      }
    }

    // 3. Seed shared topics before the resources that reference them
    strapiAny.log?.info?.('[Seed] Seeding topics');
    const topicQuery = strapiAny.db?.query?.('api::topic.topic');
    const seededTopics: Record<string, number> = {};
    if (topicQuery) {
      const sampleTopics = [
        {
          name: 'Leadership',
          slug: 'leadership',
          description:
            'How leaders learn, decide, and hold themselves accountable across institutions.',
        },
        {
          name: 'Governance & Ethics',
          slug: 'governance-ethics',
          description:
            'Board stewardship, fiduciary duty, bylaws, and institutional ethics.',
        },
        {
          name: 'Diversity, Equity & Inclusion',
          slug: 'diversity-equity-inclusion',
          description:
            'Belonging, representation, and equitable outcomes in organizational life.',
        },
        {
          name: 'Community Engagement',
          slug: 'community-engagement',
          description:
            'Listening sessions, partnerships, and convening across lines of difference.',
        },
        {
          name: 'Research & Practice',
          slug: 'research-practice',
          description:
            'Working papers, evaluation methods, and scholarship that informs practice.',
        },
        {
          name: 'Convenings & Dialogue',
          slug: 'convenings-dialogue',
          description:
            'Summits, roundtables, and facilitated dialogue formats.',
        },
        {
          name: 'Faith & Public Life',
          slug: 'faith-public-life',
          description:
            'How faith commitments inform civic responsibility, pluralism, and public leadership.',
        },
        {
          name: 'Institutional Design',
          slug: 'institutional-design',
          description:
            'Structure, incentives, and accountability in organizations that serve the common good.',
        },
      ];

      for (const topic of sampleTopics) {
        let existing = (await topicQuery.findOne?.({
          where: { slug: topic.slug },
        })) as { id?: number } | null;
        if (!existing?.id) {
          existing = (await topicQuery.create?.({
            data: { ...topic, publishedAt: new Date().toISOString() },
          })) as { id?: number };
        }
        if (existing?.id) {
          seededTopics[topic.slug] = existing.id;
        }
      }
    }

    // 4. Seed Sample Private Resources
    strapiAny.log?.info?.('[Seed] Seeding private resources');
    const resourceQuery = strapiAny.db?.query?.(
      'api::private-resource.private-resource',
    );
    const resourceDocuments = strapiAny.documents?.(
      'api::private-resource.private-resource',
    );
    if (resourceQuery && resourceDocuments?.create) {
      // Sample resources carry no attachment (`file`) metadata: nothing is
      // uploaded in local development, and invented sizes or formats would be
      // presented to visitors as fact. Each record instead points `externalUrl`
      // at a real, stable public reference document, so "Open resource" opens
      // something real. These are stand-ins for local seeding only; they are
      // never production content.
      //
      // Content audiences are repeatable components, which the raw query layer
      // rejects, so records are written through the documents service.
      for (const res of sampleResources) {
        const existing = (await resourceQuery.findOne?.({
          where: { title: res.title },
        })) as { id?: number; documentId?: string; audience?: unknown } | null;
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
        if (
          existing.documentId &&
          resourceDocuments.update &&
          (existing.audience === null || existing.audience === undefined)
        ) {
          await resourceDocuments.update({
            documentId: existing.documentId,
            data: { audience: resourceData.audience },
          });
        }
      }
    }

    // 4b. Seed Sample Meetings
    strapiAny.log?.info?.('[Seed] Seeding meetings');
    const meetingQuery = strapiAny.db?.query?.('api::meeting.meeting');
    const meetingDocuments = strapiAny.documents?.('api::meeting.meeting');
    if (meetingQuery && meetingDocuments?.create && resourceQuery) {
      for (const sample of buildSampleMeetings()) {
        const existing = await meetingQuery.findOne?.({
          where: { slug: sample.slug },
        });
        if (existing) continue;

        const organizer = (await userQuery.findOne?.({
          where: { email: sample.organizerEmail },
        })) as { id?: number } | null;
        const materialIds: number[] = [];
        for (const title of sample.materialTitles) {
          const material = (await resourceQuery.findOne?.({
            where: { title },
          })) as { id?: number } | null;
          if (material?.id) materialIds.push(material.id);
        }

        await meetingDocuments.create({
          data: {
            title: sample.title,
            slug: sample.slug,
            audience: sample.audience.map((label) => ({ label })),
            ...(organizer?.id ? { organizer: organizer.id } : {}),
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
    strapiAny.log?.info?.('[Seed] Seeding committees and officers');
    const committeeQuery = strapiAny.db?.query?.('api::committee.committee');
    const officerQuery = strapiAny.db?.query?.('api::officer.officer');
    if (committeeQuery && officerQuery) {
      const sampleCommittees = [
        {
          name: 'Board of Trustees',
          slug: 'board-of-trustees',
          type: 'board_of_trustees',
          description:
            'The governing body responsible for institutional oversight, strategic direction, and fiduciary stewardship.',
          displayOrder: 1,
          publishedAt: new Date().toISOString(),
        },
        {
          name: 'Executive Committee',
          slug: 'executive-committee',
          type: 'standing_committee',
          description:
            'Strategic direction, emergency governance, and executive oversight.',
          displayOrder: 2,
          publishedAt: new Date().toISOString(),
        },
        {
          name: 'Audit, Risk & Finance',
          slug: 'audit-risk-finance',
          type: 'standing_committee',
          description:
            'Fiscal compliance, 990 filings, endowment stewardship, and internal controls.',
          displayOrder: 3,
          publishedAt: new Date().toISOString(),
        },
        {
          name: 'Governance & Nominations',
          slug: 'governance-nominations',
          type: 'standing_committee',
          description:
            'Bylaws maintenance, trustee vetting, board diversity, and conflict disclosures.',
          displayOrder: 4,
          publishedAt: new Date().toISOString(),
        },
        {
          name: 'Academic & Research Advisory',
          slug: 'academic-research-advisory',
          type: 'standing_committee',
          description:
            'Methodology validation, research partnerships, and public scholarship integrity.',
          displayOrder: 5,
          publishedAt: new Date().toISOString(),
        },
        {
          name: 'Executive Advisory Board',
          slug: 'executive-advisory-board',
          type: 'advisory_board',
          description:
            'External thought leaders providing non-fiduciary counsel on cross-sector leadership initiatives.',
          displayOrder: 6,
          publishedAt: new Date().toISOString(),
        },
      ];

      const createdCommittees: Record<string, { id: number }> = {};
      for (const comm of sampleCommittees) {
        let existing = (await committeeQuery.findOne?.({
          where: { slug: comm.slug },
        })) as { id: number } | null;
        if (!existing) {
          existing = (await committeeQuery.create?.({ data: comm })) as {
            id: number;
          };
        }
        if (existing?.id) {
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
        const existing = await officerQuery.findOne?.({
          where: { fullName: off.fullName },
        });
        if (!existing) {
          const committeeIds = off.committeeSlugs
            .map((slug) => createdCommittees[slug]?.id)
            .filter(Boolean);
          const { committeeSlugs: _, ...officerData } = off;
          await officerQuery.create?.({
            data: {
              ...officerData,
              committees: committeeIds,
            },
          });
        }
      }
    }

    // 5b. Seed sample initiatives and committee updates. Initiatives are portal
    // content with exactly one sponsoring Committee and an explicit Content
    // audience. Related meetings and resources keep their own access rules; the
    // website filters both before rendering them.
    strapiAny.log?.info?.('[Seed] Seeding initiatives and committee updates');
    const initiativeQuery = strapiAny.db?.query?.('api::initiative.initiative');
    const initiativeDocuments = strapiAny.documents?.(
      'api::initiative.initiative',
    );
    const committeeUpdateQuery = strapiAny.db?.query?.(
      'api::committee-update.committee-update',
    );
    const committeeUpdateDocuments = strapiAny.documents?.(
      'api::committee-update.committee-update',
    );
    if (
      initiativeQuery &&
      initiativeDocuments?.create &&
      committeeUpdateQuery &&
      committeeUpdateDocuments?.create
    ) {
      const resolveCommitteeId = async (
        slug: string,
      ): Promise<number | null> => {
        if (!committeeQuery) return null;
        const row = (await committeeQuery.findOne?.({
          where: { slug },
        })) as { id?: number } | null;
        return row?.id ?? null;
      };

      const resolveMeetingIds = async (titles: string[]): Promise<number[]> => {
        if (!meetingQuery) return [];
        const ids: number[] = [];
        for (const title of titles) {
          const row = (await meetingQuery.findOne?.({
            where: { title },
          })) as { id?: number } | null;
          if (row?.id) ids.push(row.id);
        }
        return ids;
      };

      const resolveResourceIds = async (
        titles: string[],
      ): Promise<number[]> => {
        if (!resourceQuery) return [];
        const ids: number[] = [];
        for (const title of titles) {
          const row = (await resourceQuery.findOne?.({
            where: { title },
          })) as { id?: number } | null;
          if (row?.id) ids.push(row.id);
        }
        return ids;
      };

      const initiativeIds: Record<string, number> = {};
      for (const sample of buildSampleInitiatives()) {
        const existing = (await initiativeQuery.findOne?.({
          where: { slug: sample.slug },
        })) as { id?: number } | null;
        if (existing?.id) {
          initiativeIds[sample.slug] = existing.id;
          continue;
        }

        const committeeId = await resolveCommitteeId(sample.committeeSlug);
        if (!committeeId) continue;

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
        })) as { id?: number } | null;
        if (created?.id) initiativeIds[sample.slug] = created.id;
      }

      for (const sample of buildSampleCommitteeUpdates()) {
        const existing = await committeeUpdateQuery.findOne?.({
          where: { slug: sample.slug },
        });
        if (existing) continue;

        const committeeId = await resolveCommitteeId(sample.committeeSlug);
        if (!committeeId) continue;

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
    strapiAny.log?.info?.('[Seed] Seeding videos and playlists');
    const videoQuery = strapiAny.db?.query?.('api::video.video');
    const playlistQuery = strapiAny.db?.query?.('api::playlist.playlist');
    if (videoQuery && playlistQuery) {
      const seededVideos: Record<string, number> = {};
      for (const video of sampleVideos) {
        const existing = (await videoQuery.findOne?.({
          where: { slug: video.slug },
        })) as { id?: number } | null;
        if (!existing?.id) {
          const { topicSlugs, ...videoData } = video;
          const topicIds = topicSlugs
            .map((slug) => seededTopics[slug])
            .filter(Boolean);
          const created = (await videoQuery.create?.({
            data: {
              ...videoData,
              publishedAt: video.Published,
              ...(topicIds.length > 0 ? { topics: topicIds } : {}),
            },
          })) as { id?: number } | null;
          if (created?.id) {
            seededVideos[video.slug] = created.id;
          }
        } else {
          seededVideos[video.slug] = existing.id;
        }
      }

      for (const playlist of samplePlaylists) {
        const videoIds = playlist.videoSlugs
          .map((slug) => seededVideos[slug])
          .filter((id): id is number => Boolean(id));
        const existing = await playlistQuery.findOne?.({
          where: { slug: playlist.slug },
        });

        if (existing?.id) {
          // Keep already-seeded playlists in sync with the sample video list.
          await playlistQuery.update?.({
            where: { id: existing.id },
            data: { videos: videoIds },
          });
          continue;
        }

        await playlistQuery.create?.({
          data: {
            title: playlist.title,
            slug: playlist.slug,
            description: playlist.description,
            publishedAt: new Date().toISOString(),
            ...(videoIds.length > 0 ? { videos: videoIds } : {}),
          },
        });
      }
    }

    // 7. Seed Authors and Articles
    const authorQuery = strapiAny.db?.query?.('api::author.author');
    const articleQuery = strapiAny.db?.query?.('api::article.article');
    if (authorQuery && articleQuery) {
      try {
        const seededAuthors: Record<string, number> = {};
        for (const author of sampleAuthors) {
          let existing = (await authorQuery.findOne?.({
            where: { slug: author.slug },
          })) as { id?: number } | null;
          if (!existing?.id) {
            existing = (await authorQuery.create?.({
              data: {
                ...author,
                publishedAt: new Date().toISOString(),
              },
            })) as { id?: number } | null;
          }
          if (existing?.id) {
            seededAuthors[author.slug] = existing.id;
          }
        }

        for (const article of sampleArticles) {
          const existing = await articleQuery.findOne?.({
            where: { Slug: article.Slug },
          });
          if (existing) continue;

          const {
            authorSlug,
            topicSlugs,
            body: _body,
            quote: _quote,
            ...articleData
          } = article;
          const authorId = seededAuthors[authorSlug];
          const topicIds = topicSlugs
            .map((slug) => seededTopics[slug])
            .filter(Boolean);
          const publishedAt = `${article.Published}T12:00:00.000Z`;

          await articleQuery.create?.({
            data: {
              ...articleData,
              publishedAt,
              ...(authorId ? { author: authorId } : {}),
              ...(topicIds.length > 0 ? { topics: topicIds } : {}),
            },
          });
        }
      } catch (err) {
        strapiAny.log?.warn?.('[Seed] Article seeding skipped:', err);
      }
    }

    // 8. Seed the page content the website reads from single types.
    try {
      const seedSingleType = async (
        uid: string,
        data: Record<string, unknown>,
      ) => {
        const query = strapiAny.db?.query?.(uid);
        if (!query?.findOne || !query?.create) return;
        const existing = await query.findOne({ where: {} });
        if (!existing) {
          await query.create({
            data: {
              ...data,
              publishedAt: new Date().toISOString(),
            },
          });
          strapiAny.log?.info?.(`[Seed] Created ${uid}`);
        }
      };

      await seedSingleType('api::global.global', globalSeed);
      await seedSingleType(
        'api::articles-page.articles-page',
        articlesPageSeed,
      );
      await seedSingleType('api::home-page.home-page', homePageSeed);
    } catch (err) {
      strapiAny.log?.warn?.('[Seed] Page content seeding skipped:', err);
    }

    // 9. Seed sample portal announcements, one per Content audience, so local
    // development can exercise audience-scoped lists and details. These are
    // stand-ins only and are never production content.
    strapiAny.log?.info?.('[Seed] Seeding announcements');
    const announcementQuery = strapiAny.db?.query?.(
      'api::announcement.announcement',
    );
    const announcementDocuments = strapiAny.documents?.(
      'api::announcement.announcement',
    );
    if (announcementQuery && announcementDocuments?.create) {
      const paragraph = (text: string) => ({
        type: 'paragraph',
        children: [{ type: 'text', text }],
      });
      const sampleAnnouncements = [
        {
          title: '2025 Annual Member Assembly & Plenary Registration',
          slug: '2025-annual-member-assembly',
          publishedOn: '2025-02-18',
          preview:
            'Registration is open for the hybrid Spring Assembly. Submit breakout proposals and review the collaborative priority briefs before the session.',
          body: [
            paragraph(
              'Registration is now open for the hybrid Spring Assembly. Members can join on site or online, and the plenary will be recorded for those who cannot attend live.',
            ),
            paragraph(
              'Breakout proposals are due two weeks before the session. Please review the collaborative priority briefs in the resource library and bring your questions to the plenary.',
            ),
          ],
          audience: ['All members'],
        },
        {
          title: 'Advisory Board Nominations Open for 2025',
          slug: 'advisory-board-nominations-2025',
          publishedOn: '2025-02-04',
          preview:
            'The Governance & Nominations Committee is accepting Advisory Board nominations through the end of the month.',
          body: [
            paragraph(
              'The Governance & Nominations Committee is accepting nominations for the Advisory Board through the end of the month.',
            ),
            paragraph(
              'Nominees should bring cross-sector experience and a commitment to collaborative leadership. Please send questions to the committee chair.',
            ),
          ],
          audience: ['Advisory Board'],
        },
        {
          title: 'Q1 Governance & Board Resolutions Published',
          slug: 'q1-governance-resolutions',
          publishedOn: '2025-01-22',
          preview:
            'The Board of Trustees has published ratified resolutions, committee appointment notices, and the updated assembly charter.',
          body: [
            paragraph(
              'The Board of Trustees has ratified the Q1 resolutions and published them with the committee appointment notices and the updated assembly charter.',
            ),
            paragraph(
              'Trustees can review the resolutions in the Board Room archive. Minutes will follow after the next quarterly meeting.',
            ),
          ],
          audience: ['Board of Trustees'],
        },
        {
          title: 'New Working Draft: Collaborative Public Health Leadership',
          slug: 'collaborative-public-health-leadership-draft',
          publishedOn: '2025-01-10',
          preview:
            'The health equity working group has released its initial findings for member consultation before the draft is finalized.',
          body: [
            paragraph(
              'The health equity working group has released its initial findings on collaborative public health leadership.',
            ),
            paragraph(
              'Members are invited to review the draft and join the consultation roundtables scheduled for next month.',
            ),
          ],
          audience: ['General Members'],
        },
      ];

      for (const announcement of sampleAnnouncements) {
        const existing = await announcementQuery.findOne?.({
          where: { slug: announcement.slug },
        });
        if (existing) continue;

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
  } catch (err) {
    strapiAny.log?.warn?.(
      '[Seed] Initial data seeding skipped:',
      err instanceof Error ? err.stack : err,
    );
  }
}

export default {
  register(/* { strapi }: { strapi: Core.Strapi } */) {},

  async bootstrap({ strapi }: { strapi: unknown }) {
    const strapiTyped = strapi as StrapiAppContext & {
      db: {
        query: (entity: string) => {
          findOne: (params: {
            where: { type?: string; action?: string; role?: number };
          }) => Promise<{ id: number } | null>;
          create: (params: { data: unknown }) => Promise<{ id: number }>;
          deleteMany: (params: {
            where: { role: number; action: { $in: string[] } };
          }) => Promise<{ count: number }>;
        };
      };
    };

    const roleIds = new Map<string, number>();

    for (const role of CORE_MEMBER_ROLES) {
      let existing = (await strapiTyped.db
        .query('plugin::users-permissions.role')
        .findOne({
          where: { type: role.type },
        })) as { id: number } | null;

      if (!existing) {
        existing = (await strapiTyped.db
          .query('plugin::users-permissions.role')
          .create({
            data: role,
          })) as { id: number };
      }

      if (existing?.id) {
        roleIds.set(role.type, existing.id);
        const actions = CORE_MEMBER_PERMISSIONS[role.type] ?? [];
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
    for (const roleType of ['member', 'board_member'] as const) {
      const roleId = roleIds.get(roleType);
      if (!roleId) continue;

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
            action: { $in: DISCUSSION_ACTIONS_TO_REVOKE },
          },
        });
    }

    const publicRole = (await strapiTyped.db
      .query('plugin::users-permissions.role')
      .findOne({
        where: { type: 'public' },
      })) as { id: number } | null;

    if (publicRole?.id) {
      // A manual grant on the public role must not expose member discussions.
      await strapiTyped.db
        .query('plugin::users-permissions.permission')
        .deleteMany({
          where: {
            role: publicRole.id,
            action: { $in: DISCUSSION_ACTIONS_TO_REVOKE },
          },
        });

      for (const action of PUBLIC_PERMISSIONS) {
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

    strapiTyped.db?.lifecycles?.subscribe?.({
      models: ['plugin::users-permissions.user'],
      async afterCreate(event: { result?: UserLifecyclePayload }) {
        if (event?.result) {
          await sendUserWelcomeEmail(
            strapi as unknown as StrapiAppContext,
            event.result,
          );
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
      ? await ensureMeetingReminderDeliveryUniqueKey(
          strapi as Parameters<
            typeof ensureMeetingReminderDeliveryUniqueKey
          >[0],
        )
      : false;
    const reminderCron =
      remindersEnabled && !ledgerReady
        ? { scheduled: false, reason: 'ledger-unavailable' as const }
        : registerMeetingReminderCron(
            strapi as Parameters<typeof registerMeetingReminderCron>[0],
            process.env,
          );
    if (reminderCron.scheduled) {
      (strapi as { log?: { info?: (...args: unknown[]) => void } }).log?.info?.(
        `[meeting-reminders] scheduled with cron "${reminderCron.expression}"`,
      );
    } else if (reminderCron.reason === 'cron-unavailable') {
      (strapi as { log?: { warn?: (...args: unknown[]) => void } }).log?.warn?.(
        '[meeting-reminders] enabled but the Strapi cron service is unavailable',
      );
    } else if (reminderCron.reason === 'ledger-unavailable') {
      (
        strapi as { log?: { error?: (...args: unknown[]) => void } }
      ).log?.error?.(
        '[meeting-reminders] enabled but the delivery ledger unique key could not be ensured (duplicate keys or a database error); the job was not scheduled and no ledger rows were changed. See the duplicate-ledger recovery steps in README.md',
      );
    }

    // The five legacy spaces are structural records, not development samples:
    // existing threads must keep their space on every deployment. Creation is
    // idempotent by slug and never overwrites an administrator's edits.
    await ensureDefaultDiscussionSpaces(strapi);
    await linkLegacyDiscussionThreads(strapi);

    // Seed initial admin, test member accounts, and sample private resources ONLY in development
    if (process.env.NODE_ENV === 'development') {
      await seedInitialData(strapi);
    }
  },
};
