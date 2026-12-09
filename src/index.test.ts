import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';

import strapiConfig, {
  CORE_MEMBER_PERMISSIONS,
  seedInitialData,
  sendUserWelcomeEmail,
} from './index';

type BootstrapStrapi = Parameters<typeof strapiConfig.bootstrap>[0]['strapi'];

describe('Strapi bootstrap', () => {
  it('creates missing core roles and permissions without duplicating existing ones', async () => {
    const rolesInDb: Array<{ id: number; name: string; type: string }> = [
      { id: 1, name: 'Member', type: 'member' },
    ];
    const permissionsInDb: Array<{ id: number; action: string; role: number }> =
      [];

    let nextRoleId = 2;
    let nextPermId = 1;

    const roleFindOneMock = mock.fn(
      async ({ where }: { where: { type: string } }) => {
        return rolesInDb.find((r) => r.type === where.type) ?? null;
      },
    );

    const roleCreateMock = mock.fn(
      async ({ data }: { data: { name: string; type: string } }) => {
        const newRole = { id: nextRoleId++, ...data };
        rolesInDb.push(newRole);
        return newRole;
      },
    );

    const permissionFindOneMock = mock.fn(
      async ({ where }: { where: { action: string; role: number } }) => {
        return (
          permissionsInDb.find(
            (p) => p.action === where.action && p.role === where.role,
          ) ?? null
        );
      },
    );

    const permissionCreateMock = mock.fn(
      async ({ data }: { data: { action: string; role: number } }) => {
        const newPerm = { id: nextPermId++, ...data };
        permissionsInDb.push(newPerm);
        return newPerm;
      },
    );

    const permissionDeleteManyMock = mock.fn(async () => ({ count: 0 }));

    let registeredSubscriber: Record<string, unknown> | null = null;
    const subscribeMock = mock.fn((subscriber: Record<string, unknown>) => {
      registeredSubscriber = subscriber;
    });

    const fakeStrapi = {
      db: {
        query: mock.fn((entity: string) => {
          if (entity === 'plugin::users-permissions.role') {
            return {
              findOne: roleFindOneMock,
              create: roleCreateMock,
            };
          }
          if (entity === 'plugin::users-permissions.permission') {
            return {
              findOne: permissionFindOneMock,
              create: permissionCreateMock,
              deleteMany: permissionDeleteManyMock,
            };
          }
          throw new Error(`Unexpected entity: ${entity}`);
        }),
        lifecycles: {
          subscribe: subscribeMock,
        },
      },
    };

    await strapiConfig.bootstrap({
      strapi: fakeStrapi as unknown as BootstrapStrapi,
    });

    // Should have checked roles 4 + 1 (for public) = 5 times
    assert.strictEqual(roleFindOneMock.mock.callCount(), 5);
    // 'member' was already in DB, so 3 roles created
    assert.strictEqual(roleCreateMock.mock.callCount(), 3);
    assert.strictEqual(rolesInDb.length, 4);

    // Verify lifecycle hook registration
    assert.strictEqual(subscribeMock.mock.callCount(), 1);
    assert.deepStrictEqual(registeredSubscriber?.models, [
      'plugin::users-permissions.user',
    ]);
    assert.strictEqual(typeof registeredSubscriber?.afterCreate, 'function');

    // Calculate total expected permissions:
    // member: 11, board_member: 11, editor: 22, admin: 22
    // Members deliberately have no direct read on the private-resource
    // collection: the website reads documents with its own server token and
    // applies the Content audience rule, so a member JWT cannot pull restricted
    // records or their media URLs straight from the CMS.
    const totalExpectedPerms = Object.values(CORE_MEMBER_PERMISSIONS).reduce(
      (sum, perms) => sum + perms.length,
      0,
    );
    assert.strictEqual(permissionsInDb.length, totalExpectedPerms);
    assert.strictEqual(
      permissionCreateMock.mock.callCount(),
      totalExpectedPerms,
    );

    // Verify member permissions
    const memberRole = rolesInDb.find((r) => r.type === 'member');
    assert.ok(memberRole);
    const memberPerms = permissionsInDb
      .filter((p) => p.role === memberRole.id)
      .map((p) => p.action);
    assert.deepStrictEqual(memberPerms, [
      'plugin::users-permissions.user.me',
      'api::portal-account.portal-account.updateProfile',
      'api::portal-account.portal-account.changePassword',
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
    ]);

    // Verify admin permissions
    const adminRole = rolesInDb.find((r) => r.type === 'admin');
    assert.ok(adminRole);
    const adminPerms = permissionsInDb
      .filter((p) => p.role === adminRole.id)
      .map((p) => p.action);
    assert.deepStrictEqual(adminPerms, [
      'plugin::users-permissions.user.me',
      'api::portal-account.portal-account.updateProfile',
      'api::portal-account.portal-account.changePassword',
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
    ]);

    // Second bootstrap run (idempotency check)
    roleFindOneMock.mock.resetCalls();
    roleCreateMock.mock.resetCalls();
    permissionFindOneMock.mock.resetCalls();
    permissionCreateMock.mock.resetCalls();

    await strapiConfig.bootstrap({
      strapi: fakeStrapi as unknown as BootstrapStrapi,
    });

    // Should have checked roles 4 + 1 (for public) = 5 times
    assert.strictEqual(roleFindOneMock.mock.callCount(), 5);
    assert.strictEqual(roleCreateMock.mock.callCount(), 0);
    assert.strictEqual(rolesInDb.length, 4);

    assert.strictEqual(
      permissionFindOneMock.mock.callCount(),
      totalExpectedPerms,
    );
    assert.strictEqual(permissionCreateMock.mock.callCount(), 0);
    assert.strictEqual(permissionsInDb.length, totalExpectedPerms);
  });

  it('revokes stale member and board read grants on the private-resource collection', async () => {
    const rolesInDb = [
      { id: 1, name: 'Member', type: 'member' },
      { id: 2, name: 'Board Member', type: 'board_member' },
      { id: 3, name: 'Editor', type: 'editor' },
      { id: 4, name: 'Admin', type: 'admin' },
      { id: 5, name: 'Public', type: 'public' },
    ];
    const permissionsInDb: Array<{ id: number; action: string; role: number }> =
      [
        {
          id: 1,
          action: 'api::private-resource.private-resource.find',
          role: 1,
        },
        {
          id: 2,
          action: 'api::private-resource.private-resource.findOne',
          role: 1,
        },
        {
          id: 3,
          action: 'api::private-resource.private-resource.find',
          role: 2,
        },
        {
          id: 4,
          action: 'api::private-resource.private-resource.findOne',
          role: 2,
        },
        {
          id: 5,
          action: 'api::private-resource.private-resource.find',
          role: 3,
        },
        {
          id: 6,
          action: 'api::private-resource.private-resource.find',
          role: 4,
        },
        {
          id: 7,
          action: 'api::private-resource.private-resource.findOne',
          role: 4,
        },
        {
          id: 8,
          action: 'plugin::users-permissions.user.update',
          role: 1,
        },
        {
          id: 9,
          action: 'plugin::users-permissions.user.find',
          role: 2,
        },
        {
          id: 10,
          action: 'api::discussion-thread.discussion-thread.find',
          role: 1,
        },
        {
          id: 11,
          action: 'api::discussion-space.discussion-space.find',
          role: 5,
        },
      ];
    let nextPermId = 12;

    const roleFindOneMock = mock.fn(
      async ({ where }: { where: { type: string } }) =>
        rolesInDb.find((role) => role.type === where.type) ?? null,
    );
    const permissionFindOneMock = mock.fn(
      async ({ where }: { where: { action: string; role: number } }) =>
        permissionsInDb.find(
          (permission) =>
            permission.action === where.action &&
            permission.role === where.role,
        ) ?? null,
    );
    const permissionCreateMock = mock.fn(
      async ({ data }: { data: { action: string; role: number } }) => {
        const permission = { id: nextPermId++, ...data };
        permissionsInDb.push(permission);
        return permission;
      },
    );
    const deletedCounts: number[] = [];
    const permissionDeleteManyMock = mock.fn(
      async ({
        where,
      }: {
        where: { role: number; action: { $in: string[] } };
      }) => {
        const before = permissionsInDb.length;
        for (let index = permissionsInDb.length - 1; index >= 0; index--) {
          const permission = permissionsInDb[index];
          if (
            permission &&
            permission.role === where.role &&
            where.action.$in.includes(permission.action)
          ) {
            permissionsInDb.splice(index, 1);
          }
        }
        const count = before - permissionsInDb.length;
        deletedCounts.push(count);
        return { count };
      },
    );

    const fakeStrapi = {
      db: {
        query: mock.fn((entity: string) => {
          if (entity === 'plugin::users-permissions.role') {
            return {
              findOne: roleFindOneMock,
              create: mock.fn(async () => ({ id: 99 })),
            };
          }
          if (entity === 'plugin::users-permissions.permission') {
            return {
              findOne: permissionFindOneMock,
              create: permissionCreateMock,
              deleteMany: permissionDeleteManyMock,
            };
          }
          throw new Error(`Unexpected entity: ${entity}`);
        }),
        lifecycles: {
          subscribe: mock.fn(() => {}),
        },
      },
    };

    await strapiConfig.bootstrap({
      strapi: fakeStrapi as unknown as BootstrapStrapi,
    });

    const privateResourceReads = [
      'api::private-resource.private-resource.find',
      'api::private-resource.private-resource.findOne',
    ];
    const grantsFor = (roleId: number) =>
      permissionsInDb
        .filter((permission) => permission.role === roleId)
        .map((permission) => permission.action)
        .filter((action) => privateResourceReads.includes(action));

    assert.deepStrictEqual(grantsFor(1), [], 'Member read grants are revoked');
    assert.deepStrictEqual(
      grantsFor(2),
      [],
      'Board Member read grants are revoked',
    );
    assert.deepStrictEqual(grantsFor(3), privateResourceReads);
    assert.deepStrictEqual(grantsFor(4), privateResourceReads);
    assert.strictEqual(permissionDeleteManyMock.mock.callCount(), 7);
    assert.deepStrictEqual(deletedCounts, [2, 1, 1, 2, 1, 0, 1]);

    assert.ok(
      permissionsInDb.every(
        (permission) => !permission.action.includes('discussion'),
      ),
      'stale discussion grants are removed from member and public roles',
    );

    // The broad account grants are gone; the self-scoped account actions are
    // what a member actually keeps.
    const accountActionsFor = (roleId: number) =>
      permissionsInDb
        .filter((permission) => permission.role === roleId)
        .map((permission) => permission.action)
        .filter((action) =>
          action.startsWith('plugin::users-permissions.user.'),
        )
        .sort();
    assert.deepStrictEqual(accountActionsFor(1), [
      'plugin::users-permissions.user.me',
    ]);
    assert.deepStrictEqual(accountActionsFor(2), [
      'plugin::users-permissions.user.me',
    ]);
    assert.ok(
      permissionsInDb.some(
        (permission) =>
          permission.role === 1 &&
          permission.action ===
            'api::portal-account.portal-account.updateProfile',
      ),
      'Member keeps the self-scoped profile action',
    );

    // Re-running bootstrap is idempotent and does not report new deletions.
    await strapiConfig.bootstrap({
      strapi: fakeStrapi as unknown as BootstrapStrapi,
    });

    assert.strictEqual(permissionDeleteManyMock.mock.callCount(), 14);
    assert.deepStrictEqual(
      deletedCounts,
      [2, 1, 1, 2, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0],
    );
    assert.deepStrictEqual(grantsFor(1), []);
    assert.deepStrictEqual(grantsFor(2), []);
  });
});

describe('User Welcome & Password Activation Email Hook', () => {
  it('generates token, updates user, and dispatches activation email', async () => {
    let updatedPayload: Record<string, unknown> | null = null;
    const updateMock = mock.fn(
      async ({
        where,
        data,
      }: {
        where: { id: number | string };
        data: Record<string, unknown>;
      }) => {
        assert.strictEqual(where.id, 42);
        updatedPayload = data;
        return { id: 42, ...data };
      },
    );

    let sentEmail: Record<string, unknown> | null = null;
    const sendMock = mock.fn(async (emailOptions: Record<string, unknown>) => {
      sentEmail = emailOptions;
    });

    const fakeStrapi = {
      db: {
        query: mock.fn((entity: string) => {
          assert.strictEqual(entity, 'plugin::users-permissions.user');
          return { update: updateMock };
        }),
      },
      plugins: {
        email: {
          services: {
            email: {
              send: sendMock,
            },
          },
        },
      },
      plugin: (name: string) => {
        if (name === 'email') {
          return { service: () => ({ send: sendMock }) };
        }
        return null;
      },
    };

    await sendUserWelcomeEmail(fakeStrapi, {
      id: 42,
      email: 'newmember@example.com',
      username: 'newmember',
    });

    assert.strictEqual(updateMock.mock.callCount(), 1);
    assert.ok(updatedPayload?.resetPasswordToken);
    assert.strictEqual(typeof updatedPayload.resetPasswordToken, 'string');
    assert.strictEqual(updatedPayload.resetPasswordToken.length, 128); // 64 hex bytes

    assert.strictEqual(sendMock.mock.callCount(), 1);
    assert.strictEqual(sentEmail?.to, 'newmember@example.com');
    assert.ok(sentEmail?.subject.includes('Activate Your Account'));
    assert.ok(
      sentEmail?.text.includes(
        `/reset-password?code=${updatedPayload.resetPasswordToken}`,
      ),
    );
    assert.ok(
      sentEmail?.html.includes(
        `/reset-password?code=${updatedPayload.resetPasswordToken}`,
      ),
    );
  });

  it('uses existing resetPasswordToken without re-updating DB if already provided', async () => {
    const updateMock = mock.fn(async () => {});
    let sentEmail: Record<string, unknown> | null = null;
    const sendMock = mock.fn(async (emailOptions: Record<string, unknown>) => {
      sentEmail = emailOptions;
    });

    const fakeStrapi = {
      db: {
        query: mock.fn(() => ({ update: updateMock })),
      },
      plugins: {
        email: {
          services: {
            email: {
              send: sendMock,
            },
          },
        },
      },
    };

    await sendUserWelcomeEmail(fakeStrapi, {
      id: 99,
      email: 'existing-token@example.com',
      resetPasswordToken: 'pre-existing-token-abc',
    });

    assert.strictEqual(updateMock.mock.callCount(), 0);
    assert.strictEqual(sendMock.mock.callCount(), 1);
    assert.ok(
      sentEmail?.text.includes('/reset-password?code=pre-existing-token-abc'),
    );
  });

  it('ignores invalid or incomplete user payloads without throwing', async () => {
    const updateMock = mock.fn(async () => {});
    const sendMock = mock.fn(async () => {});

    const fakeStrapi = {
      db: {
        query: mock.fn(() => ({ update: updateMock })),
      },
      plugins: {
        email: {
          services: { email: { send: sendMock } },
        },
      },
    };

    await sendUserWelcomeEmail(
      fakeStrapi,
      null as unknown as Parameters<typeof sendUserWelcomeEmail>[1],
    );
    await sendUserWelcomeEmail(
      fakeStrapi,
      {} as unknown as Parameters<typeof sendUserWelcomeEmail>[1],
    );
    await sendUserWelcomeEmail(fakeStrapi, { id: 1 } as unknown as Parameters<
      typeof sendUserWelcomeEmail
    >[1]);
    await sendUserWelcomeEmail(fakeStrapi, {
      email: 'missing-id@example.com',
    } as unknown as Parameters<typeof sendUserWelcomeEmail>[1]);

    assert.strictEqual(updateMock.mock.callCount(), 0);
    assert.strictEqual(sendMock.mock.callCount(), 0);
  });

  it('handles email send error safely by logging without throwing uncaught exceptions', async () => {
    let loggedError: { msg: string; err: unknown } | null = null;
    const updateMock = mock.fn(async () => ({}));
    const sendMock = mock.fn(async () => {
      throw new Error('SMTP connection refused');
    });

    const fakeStrapi = {
      db: {
        query: mock.fn(() => ({ update: updateMock })),
      },
      plugins: {
        email: {
          services: { email: { send: sendMock } },
        },
      },
      log: {
        error: mock.fn((msg: string, err: unknown) => {
          loggedError = { msg, err };
        }),
        warn: mock.fn(() => {}),
      },
    };

    await assert.doesNotReject(async () => {
      await sendUserWelcomeEmail(fakeStrapi, {
        id: 10,
        email: 'fail-email@example.com',
      });
    });

    assert.strictEqual(updateMock.mock.callCount(), 1);
    assert.strictEqual(sendMock.mock.callCount(), 1);
    assert.ok(loggedError);
    assert.strictEqual(loggedError.msg, 'Failed to send welcome email:');
    assert.strictEqual(loggedError.err.message, 'SMTP connection refused');
  });
});

describe('Member Account Schema & Seed Data', () => {
  it('assigns predefined membership categories through a repeatable component', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const userSchema = require('./extensions/users-permissions/content-types/user/schema.json');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const categoryComponent = require('./components/membership/category.json');

    assert.strictEqual(
      categoryComponent.attributes.category.type,
      'enumeration',
    );
    assert.deepStrictEqual(categoryComponent.attributes.category.enum, [
      'Board of Trustees',
      'Advisory Board',
      'Board of Directors',
      'General Members',
    ]);
    assert.strictEqual(
      userSchema.attributes.membershipCategories.type,
      'component',
    );
    assert.strictEqual(
      userSchema.attributes.membershipCategories.repeatable,
      true,
    );
    assert.strictEqual(
      userSchema.attributes.membershipCategories.component,
      'membership.category',
    );
  });

  it('leaves account deactivation to the users-permissions blocked flag', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const userSchema = require('./extensions/users-permissions/content-types/user/schema.json');

    // No parallel "active" field: Strapi's blocked flag is the single deactivation
    // control, so an administrator cannot deactivate in one place and not another.
    assert.strictEqual(userSchema.attributes.active, undefined);
    assert.strictEqual(userSchema.attributes.blocked.default, false);
  });

  it('seeds sample members with their membership categories', async () => {
    const seededUsers: Array<Record<string, unknown>> = [];
    const fakeStrapi = {
      db: {
        query: mock.fn((entity: string) => {
          if (entity === 'plugin::users-permissions.user') {
            return {
              findOne: mock.fn(async () => null),
              create: mock.fn(async () => ({ id: 1 })),
            };
          }
          if (entity === 'plugin::users-permissions.role') {
            return {
              findOne: mock.fn(
                async ({ where }: { where: { type: string } }) => ({
                  id: where.type === 'member' ? 1 : 2,
                }),
              ),
              create: mock.fn(async () => ({ id: 99 })),
            };
          }
          return {
            findOne: mock.fn(async () => null),
            create: mock.fn(async () => ({ id: 1 })),
          };
        }),
      },
      service: mock.fn(() => ({
        hashPassword: mock.fn(async () => 'hashed_pw'),
      })),
      // Components cannot be written through the raw query layer, so seeded
      // accounts go through the documents service.
      documents: mock.fn(() => ({
        create: mock.fn(async ({ data }: { data: Record<string, unknown> }) => {
          seededUsers.push(data);
          return { id: seededUsers.length, ...data };
        }),
      })),
      log: {
        info: mock.fn(() => {}),
        warn: mock.fn(() => {}),
      },
    };

    await seedInitialData(fakeStrapi);

    const boardMember = seededUsers.find((u) => u.email === 'board@dlc.org');
    const generalMember = seededUsers.find((u) => u.email === 'member@dlc.org');

    assert.deepStrictEqual(boardMember?.membershipCategories, [
      { category: 'Board of Trustees' },
    ]);
    assert.deepStrictEqual(generalMember?.membershipCategories, [
      { category: 'General Members' },
    ]);
  });
});

describe('Private Resource Schema & Seed Data', () => {
  it('validates that private-resource schema contains public, member, and board_only access levels', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const schema = require('./api/private-resource/content-types/private-resource/schema.json');
    assert.strictEqual(schema.options.draftAndPublish, true);
    assert.strictEqual(schema.attributes.title.required, true);
    assert.strictEqual(schema.attributes.category.required, true);
    assert.deepStrictEqual(schema.attributes.accessLevel.enum, [
      'public',
      'member',
      'board_only',
    ]);
  });

  it('seeds sample resources including public, member, and board_only tiers', async () => {
    const seededResources: Array<Record<string, unknown>> = [];
    const seededStatuses: Array<string | undefined> = [];
    const fakeStrapi = {
      db: {
        query: mock.fn((entity: string) => {
          if (entity === 'api::private-resource.private-resource') {
            return {
              findOne: mock.fn(async () => null),
              create: mock.fn(async () => ({ id: 1 })),
            };
          }
          return {
            findOne: mock.fn(async () => null),
            create: mock.fn(async () => ({ id: 1 })),
          };
        }),
      },
      // Content audiences are repeatable components, which the raw query layer
      // rejects, so the fixtures must be written through the documents service.
      documents: mock.fn((uid: string) => {
        if (uid !== 'api::private-resource.private-resource') {
          return { create: mock.fn(async () => ({ id: 1 })) };
        }
        return {
          create: mock.fn(
            async ({
              data,
              status,
            }: {
              data: Record<string, unknown>;
              status?: string;
            }) => {
              seededResources.push(data);
              seededStatuses.push(status);
              return { id: seededResources.length, ...data };
            },
          ),
          update: mock.fn(async () => ({ id: 1 })),
        };
      }),
      service: mock.fn(() => ({
        hashPassword: mock.fn(async () => 'hashed_pw'),
      })),
      log: {
        info: mock.fn(() => {}),
        warn: mock.fn(() => {}),
      },
    };

    await seedInitialData(fakeStrapi);

    const publicRes = seededResources.find((r) => r.accessLevel === 'public');
    const memberRes = seededResources.find((r) => r.accessLevel === 'member');
    const boardRes = seededResources.find(
      (r) => r.accessLevel === 'board_only',
    );

    assert.ok(publicRes, 'Expected at least one public resource to be seeded');
    assert.ok(memberRes, 'Expected at least one member resource to be seeded');
    assert.ok(
      boardRes,
      'Expected at least one board_only resource to be seeded',
    );

    // Every seeded fixture is in the reviewed state: it carries an explicit
    // Content audience, so no seeded board record relies on the legacy tier.
    for (const resource of seededResources) {
      assert.ok(
        Array.isArray(resource.audience) && resource.audience.length > 0,
        `${String(resource.title)} must carry a Content audience`,
      );
    }

    assert.deepStrictEqual(publicRes?.audience, [{ label: 'All members' }]);
    assert.deepStrictEqual(memberRes?.audience, [{ label: 'All members' }]);
    assert.deepStrictEqual(boardRes?.audience, [
      { label: 'Board of Trustees' },
    ]);
    assert.ok(
      seededStatuses.every((status) => status === 'published'),
      'Seeded resources must be published so the portal can list them',
    );
  });

  it('backfills a legacy seeded resource that has no Content audience', async () => {
    const updates: Array<{
      documentId: string;
      data: Record<string, unknown>;
    }> = [];
    const fakeStrapi = {
      db: {
        query: mock.fn((entity: string) => {
          if (entity === 'api::private-resource.private-resource') {
            return {
              findOne: mock.fn(async () => ({
                id: 7,
                documentId: 'legacy-resource',
                audience: null,
              })),
              create: mock.fn(async () => ({ id: 1 })),
            };
          }
          return {
            findOne: mock.fn(async () => null),
            create: mock.fn(async () => ({ id: 1 })),
          };
        }),
      },
      documents: mock.fn((uid: string) =>
        uid === 'api::private-resource.private-resource'
          ? {
              create: mock.fn(async () => ({ id: 1 })),
              update: mock.fn(
                async (params: {
                  documentId: string;
                  data: Record<string, unknown>;
                }) => {
                  updates.push(params);
                  return { id: 1 };
                },
              ),
            }
          : { create: mock.fn(async () => ({ id: 1 })) },
      ),
      service: mock.fn(() => ({
        hashPassword: mock.fn(async () => 'hashed_pw'),
      })),
      log: {
        info: mock.fn(() => {}),
        warn: mock.fn(() => {}),
      },
    };

    await seedInitialData(fakeStrapi);

    assert.ok(
      updates.length > 0,
      'Expected the legacy record to be backfilled',
    );
    assert.ok(
      updates.every(
        (update) =>
          update.documentId === 'legacy-resource' &&
          Array.isArray(update.data.audience),
      ),
    );
  });

  it('seeds sample videos and playlists wired to topics', async () => {
    const seededVideos: Array<Record<string, unknown>> = [];
    const seededPlaylists: Array<Record<string, unknown>> = [];

    const fakeStrapi = {
      db: {
        query: mock.fn((entity: string) => {
          if (entity === 'api::video.video') {
            return {
              findOne: mock.fn(async () => null),
              create: mock.fn(
                async ({ data }: { data: Record<string, unknown> }) => {
                  seededVideos.push(data);
                  return { id: seededVideos.length, ...data };
                },
              ),
            };
          }
          if (entity === 'api::playlist.playlist') {
            return {
              findOne: mock.fn(async () => null),
              create: mock.fn(
                async ({ data }: { data: Record<string, unknown> }) => {
                  seededPlaylists.push(data);
                  return { id: seededPlaylists.length, ...data };
                },
              ),
            };
          }
          let counter = 0;
          return {
            findOne: mock.fn(async () => null),
            create: mock.fn(async () => ({ id: ++counter })),
          };
        }),
      },
      service: mock.fn(() => ({
        hashPassword: mock.fn(async () => 'hashed_pw'),
      })),
      log: {
        info: mock.fn(() => {}),
        warn: mock.fn(() => {}),
      },
    };

    await seedInitialData(fakeStrapi);

    assert.ok(
      seededVideos.length >= 3,
      `Expected several videos to be seeded, got ${seededVideos.length}`,
    );
    assert.ok(
      seededPlaylists.length >= 1,
      `Expected at least one playlist to be seeded, got ${seededPlaylists.length}`,
    );

    for (const video of seededVideos) {
      assert.ok(video.Title, 'Seeded video should have a Title');
      assert.ok(video.slug, 'Seeded video should have a slug');
      assert.ok(video.Description, 'Seeded video should have a Description');
      assert.ok(video.Published, 'Seeded video should have a Published date');
      assert.ok(
        video.externalUrl,
        'Seeded video should carry an externalUrl so the theater can resolve a source',
      );
      assert.ok(
        Array.isArray(video.topics) && video.topics.length > 0,
        'Seeded video should be linked to at least one topic',
      );
    }

    for (const playlist of seededPlaylists) {
      assert.ok(playlist.title, 'Seeded playlist should have a title');
      assert.ok(playlist.slug, 'Seeded playlist should have a slug');
      assert.ok(
        Array.isArray(playlist.videos) && playlist.videos.length > 0,
        'Seeded playlist should contain videos',
      );
    }
  });
});
