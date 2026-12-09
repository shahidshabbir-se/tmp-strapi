import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import portalAccountController from './controllers/portal-account';

/**
 * The self-service account path.
 *
 * An ordinary member must be able to save their own profile and change their
 * own password on a real CMS. The narrow route is scoped by the authenticated
 * identity alone: it never accepts a target user id, never writes email, role,
 * blocked, membership categories or password through the profile action, and
 * the password action needs the current password.
 */

interface FakeUser {
  id: number;
  username: string;
  email: string;
  fullName?: string | null;
  organization?: string | null;
  title?: string | null;
  bio?: string | null;
  role?: unknown;
  blocked?: boolean;
  confirmed?: boolean;
  membershipCategories?: unknown[];
  passwordHash: string;
}

interface FakeStrapi {
  db: {
    query: (uid: string) => {
      findOne: (params: { where: { id?: unknown } }) => Promise<unknown>;
      update?: (params: {
        where: { id: unknown };
        data: Record<string, unknown>;
      }) => Promise<unknown>;
    };
  };
  plugin: (name: string) => {
    service: (name: string) => {
      edit: (id: unknown, params: Record<string, unknown>) => Promise<unknown>;
      validatePassword: (password: string, hash: string) => Promise<boolean>;
    };
  };
}

interface AccountContext {
  state?: { user?: { id?: number | string } | null };
  request?: { body?: unknown };
  status?: number;
  body?: unknown;
}

function makeStore(users: FakeUser[]) {
  const profileWrites: Array<{
    id: unknown;
    data: Record<string, unknown>;
  }> = [];
  const passwordWrites: Array<{
    id: unknown;
    data: Record<string, unknown>;
  }> = [];

  const store: FakeStrapi = {
    db: {
      query: (uid: string) => {
        assert.strictEqual(uid, 'plugin::users-permissions.user');
        return {
          findOne: async ({ where }: { where: { id?: unknown } }) => {
            const found =
              users.find((user) => String(user.id) === String(where.id)) ??
              null;
            // The real user model stores the bcrypt hash on `password`.
            return found ? { ...found, password: found.passwordHash } : null;
          },
        };
      },
    },
    plugin: (name: string) => {
      assert.strictEqual(name, 'users-permissions');
      return {
        service: (service: string) => {
          assert.strictEqual(service, 'user');
          return {
            edit: async (id: unknown, params: Record<string, unknown>) => {
              const target = users.find(
                (user) => String(user.id) === String(id),
              );
              if (!target) return null;
              if ('password' in params) {
                passwordWrites.push({ id, data: params });
                target.passwordHash = `hashed:${String(params.password)}`;
              } else {
                profileWrites.push({ id, data: params });
                Object.assign(target, params);
              }
              return target;
            },
            validatePassword: async (password: string, hash: string) =>
              hash === `hashed:${password}`,
          };
        },
      };
    },
  };

  (globalThis as unknown as { strapi: FakeStrapi }).strapi = store;
  return { store, users, profileWrites, passwordWrites };
}

const member: FakeUser = {
  id: 42,
  username: 'member42',
  email: 'member42@example.org',
  fullName: 'Member Forty-Two',
  organization: 'Old Org',
  title: 'Fellow',
  bio: 'Old bio',
  blocked: false,
  membershipCategories: [{ category: 'General Members' }],
  passwordHash: 'hashed:CurrentPass123!',
};

function context(
  userId: number | string | null,
  body?: unknown,
): AccountContext {
  return {
    state: { user: userId === null ? null : { id: userId } },
    request: { body },
  };
}

describe('Portal account profile write', () => {
  it('saves the signed-in member’s own whitelisted profile fields', async () => {
    const { users, profileWrites } = makeStore([{ ...member }]);

    const ctx = context(42, {
      fullName: '  Member Forty-Two  ',
      organization: ' New Org ',
      title: ' Senior Fellow ',
      bio: ' Updated bio. ',
    });
    await portalAccountController.updateProfile(ctx);

    assert.strictEqual(ctx.status, undefined);
    assert.strictEqual(profileWrites.length, 1);
    assert.deepStrictEqual(profileWrites[0], {
      id: 42,
      data: {
        fullName: 'Member Forty-Two',
        organization: 'New Org',
        title: 'Senior Fellow',
        bio: 'Updated bio.',
      },
    });
    assert.strictEqual(users[0]?.organization, 'New Org');

    const body = ctx.body as Record<string, unknown>;
    assert.strictEqual(body.id, 42);
    assert.strictEqual(body.organization, 'New Org');
  });

  it('ignores a target user id in the body and never edits another account', async () => {
    const other: FakeUser = {
      ...member,
      id: 99,
      username: 'other',
      email: 'other@example.org',
      organization: 'Other Org',
    };
    const { users, profileWrites } = makeStore([{ ...member }, other]);

    const ctx = context(42, {
      id: 99,
      userId: 99,
      documentId: 'other-document',
      fullName: 'Hijacked Name',
    });
    await portalAccountController.updateProfile(ctx);

    assert.strictEqual(profileWrites.length, 1);
    assert.strictEqual(profileWrites[0]?.id, 42);
    assert.strictEqual(users[0]?.fullName, 'Hijacked Name');
    assert.strictEqual(users[1]?.fullName, 'Member Forty-Two');
    assert.strictEqual(users[1]?.organization, 'Other Org');
  });

  it('never writes email, role, privileges, membership categories or password', async () => {
    const { profileWrites, passwordWrites, users } = makeStore([{ ...member }]);

    const ctx = context(42, {
      fullName: 'Member Forty-Two',
      organization: 'Member Org',
      title: 'Member Title',
      bio: 'Member bio',
      email: 'attacker@example.org',
      role: 1,
      blocked: false,
      confirmed: true,
      provider: 'local',
      membershipCategories: [{ category: 'Board of Trustees' }],
      password: 'InjectedPass123!',
    });
    await portalAccountController.updateProfile(ctx);

    const data = profileWrites[0]?.data ?? {};
    assert.deepStrictEqual(Object.keys(data).sort(), [
      'bio',
      'fullName',
      'organization',
      'title',
    ]);
    assert.strictEqual(passwordWrites.length, 0);
    assert.strictEqual(users[0]?.email, 'member42@example.org');
    assert.deepStrictEqual(users[0]?.membershipCategories, [
      { category: 'General Members' },
    ]);
    assert.strictEqual(users[0]?.passwordHash, 'hashed:CurrentPass123!');
  });

  it('rejects a signed-out request without reading or writing an account', async () => {
    const { profileWrites } = makeStore([{ ...member }]);

    const ctx = context(null, { fullName: 'Anonymous' });
    await portalAccountController.updateProfile(ctx);

    assert.strictEqual(ctx.status, 401);
    assert.strictEqual(profileWrites.length, 0);
  });

  it('rejects a body that exceeds the field limits', async () => {
    const { profileWrites } = makeStore([{ ...member }]);

    const ctx = context(42, {
      fullName: 'x'.repeat(101),
      bio: 'y'.repeat(1001),
    });
    await portalAccountController.updateProfile(ctx);

    assert.strictEqual(ctx.status, 400);
    assert.strictEqual(profileWrites.length, 0);
    const body = ctx.body as {
      error?: { message?: string };
    };
    assert.match(body.error?.message ?? '', /100 characters/);
  });

  it('clears a profile field when the form sends an empty value', async () => {
    const { profileWrites } = makeStore([{ ...member }]);

    const ctx = context(42, {
      fullName: '',
      organization: '',
      title: '',
      bio: '',
    });
    await portalAccountController.updateProfile(ctx);

    assert.deepStrictEqual(profileWrites[0]?.data, {
      fullName: null,
      organization: null,
      title: null,
      bio: null,
    });
  });
});

describe('Portal account password write', () => {
  it('changes only the signed-in member’s password after checking the current one', async () => {
    const { passwordWrites, profileWrites } = makeStore([{ ...member }]);

    const ctx = context(42, {
      currentPassword: 'CurrentPass123!',
      password: 'BrandNewPass456!',
      passwordConfirmation: 'BrandNewPass456!',
    });
    await portalAccountController.changePassword(ctx);

    assert.strictEqual(ctx.status, undefined);
    assert.strictEqual(profileWrites.length, 0);
    assert.strictEqual(passwordWrites.length, 1);
    assert.deepStrictEqual(passwordWrites[0], {
      id: 42,
      data: { password: 'BrandNewPass456!' },
    });
  });

  it('ignores a target user id in the body and never resets another account', async () => {
    const other: FakeUser = {
      ...member,
      id: 99,
      username: 'other',
      email: 'other@example.org',
      passwordHash: 'hashed:OtherPass123!',
    };
    const { users, passwordWrites } = makeStore([{ ...member }, other]);

    const ctx = context(42, {
      id: 99,
      userId: 99,
      currentPassword: 'CurrentPass123!',
      password: 'BrandNewPass456!',
      passwordConfirmation: 'BrandNewPass456!',
    });
    await portalAccountController.changePassword(ctx);

    assert.strictEqual(passwordWrites.length, 1);
    assert.strictEqual(passwordWrites[0]?.id, 42);
    assert.strictEqual(users[1]?.passwordHash, 'hashed:OtherPass123!');
  });

  it('rejects an incorrect current password without writing', async () => {
    const { passwordWrites } = makeStore([{ ...member }]);

    const ctx = context(42, {
      currentPassword: 'WrongPass123!',
      password: 'BrandNewPass456!',
      passwordConfirmation: 'BrandNewPass456!',
    });
    await portalAccountController.changePassword(ctx);

    assert.strictEqual(ctx.status, 400);
    assert.strictEqual(passwordWrites.length, 0);
    const body = ctx.body as { error?: { message?: string } };
    assert.match(body.error?.message ?? '', /current password/i);
  });

  it('rejects a mismatched or too-short new password without writing', async () => {
    const { passwordWrites } = makeStore([{ ...member }]);

    const mismatched = context(42, {
      currentPassword: 'CurrentPass123!',
      password: 'BrandNewPass456!',
      passwordConfirmation: 'DifferentPass789!',
    });
    await portalAccountController.changePassword(mismatched);
    assert.strictEqual(mismatched.status, 400);

    const tooShort = context(42, {
      currentPassword: 'CurrentPass123!',
      password: 'short',
      passwordConfirmation: 'short',
    });
    await portalAccountController.changePassword(tooShort);
    assert.strictEqual(tooShort.status, 400);

    assert.strictEqual(passwordWrites.length, 0);
  });

  it('rejects reusing the current password', async () => {
    const { passwordWrites } = makeStore([{ ...member }]);

    const ctx = context(42, {
      currentPassword: 'CurrentPass123!',
      password: 'CurrentPass123!',
      passwordConfirmation: 'CurrentPass123!',
    });
    await portalAccountController.changePassword(ctx);

    assert.strictEqual(ctx.status, 400);
    assert.strictEqual(passwordWrites.length, 0);
  });

  it('rejects a signed-out request without touching any account', async () => {
    const { passwordWrites } = makeStore([{ ...member }]);

    const ctx = context(null, {
      currentPassword: 'CurrentPass123!',
      password: 'BrandNewPass456!',
      passwordConfirmation: 'BrandNewPass456!',
    });
    await portalAccountController.changePassword(ctx);

    assert.strictEqual(ctx.status, 401);
    assert.strictEqual(passwordWrites.length, 0);
  });
});
