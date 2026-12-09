/**
 * Self-service account writes for the signed-in member.
 *
 * The generated users-permissions surface is the wrong seam for this: letting
 * an ordinary member call `PUT /api/users/:id` means granting user CRUD to
 * every member role, and that grant cannot be narrowed to "only yourself".
 * This route is scoped by the authenticated identity instead. The handler never
 * reads a target user id from the request, so it can only ever edit the caller,
 * and the profile payload is a fixed whitelist that excludes email, role,
 * blocked/confirmed flags, membership categories and password.
 *
 * The route intentionally carries no target user id: Strapi scopes each
 * content-api route to its own action (`api::portal-account.portal-account.*`),
 * so the member role gets exactly these two actions instead of general user
 * CRUD. The users-permissions strategy still authenticates every request, so a
 * blocked, deleted or otherwise invalid account is rejected before this handler
 * runs (live revocation).
 */

const PROFILE_LIMITS = {
  fullName: 100,
  organization: 100,
  title: 100,
  bio: 1000,
} as const;

const PROFILE_FIELDS = ['fullName', 'organization', 'title', 'bio'] as const;

type ProfileField = (typeof PROFILE_FIELDS)[number];

const PROFILE_LABELS: Record<ProfileField, string> = {
  fullName: 'Full name',
  organization: 'Organization',
  title: 'Title',
  bio: 'Biography',
};

const PASSWORD_MIN_LENGTH = 6;

export interface PortalAccountContext {
  state?: { user?: { id?: number | string } | null };
  request?: { body?: unknown };
  status?: number;
  body?: unknown;
}

interface UserService {
  edit: (id: unknown, params: Record<string, unknown>) => Promise<unknown>;
  validatePassword: (password: string, hash: string) => Promise<boolean>;
}

interface PortalAccountStore {
  db: {
    query: (uid: string) => {
      findOne: (params: Record<string, unknown>) => Promise<unknown>;
    };
  };
  plugin: (name: string) => {
    service: (name: string) => UserService;
  };
}

interface AccountRow {
  id?: number | string;
  username?: string | null;
  email?: string | null;
  fullName?: string | null;
  organization?: string | null;
  title?: string | null;
  bio?: string | null;
  password?: string | null;
}

function store(): PortalAccountStore {
  return strapi as unknown as PortalAccountStore;
}

function userService(): UserService {
  return store().plugin('users-permissions').service('user');
}

function fail(
  ctx: PortalAccountContext,
  status: number,
  message: string,
): void {
  ctx.status = status;
  ctx.body = {
    data: null,
    error: {
      status,
      name: status === 401 ? 'UnauthorizedError' : 'ValidationError',
      message,
    },
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : null;
}

function requestBody(ctx: PortalAccountContext): Record<string, unknown> {
  const payload = asRecord(ctx.request?.body);
  if (!payload) return {};
  const nested = asRecord(payload.data);
  return nested ?? payload;
}

function currentUserId(ctx: PortalAccountContext): number | string | null {
  const id = ctx.state?.user?.id;
  return id === undefined || id === null ? null : id;
}

/** The response shape the profile page already renders, minus private data. */
function publicProfile(user: AccountRow | null): Record<string, unknown> {
  if (!user) return {};
  return {
    id: user.id,
    username: typeof user.username === 'string' ? user.username : '',
    email: typeof user.email === 'string' ? user.email : '',
    fullName: typeof user.fullName === 'string' ? user.fullName : null,
    organization:
      typeof user.organization === 'string' ? user.organization : null,
    title: typeof user.title === 'string' ? user.title : null,
    bio: typeof user.bio === 'string' ? user.bio : null,
  };
}

/**
 * Save the caller's institutional profile fields.
 *
 * Only the four editable fields are read from the body. Anything else — an id,
 * email, role, blocked flag, membership category or password — is ignored
 * rather than rejected, so a stale form can never turn into a privilege write.
 */
export default {
  async updateProfile(ctx: PortalAccountContext) {
    const userId = currentUserId(ctx);
    if (userId === null) {
      return fail(ctx, 401, 'Sign in to update your profile.');
    }

    const body = requestBody(ctx);
    const data: Partial<Record<ProfileField, string | null>> = {};
    const errors: string[] = [];

    for (const field of PROFILE_FIELDS) {
      const raw = body[field];
      if (raw === undefined) continue;

      if (raw !== null && typeof raw !== 'string') {
        errors.push(`${PROFILE_LABELS[field]} must be text.`);
        continue;
      }

      const value = typeof raw === 'string' ? raw.trim() : '';
      if (value.length > PROFILE_LIMITS[field]) {
        errors.push(
          `${PROFILE_LABELS[field]} cannot exceed ${PROFILE_LIMITS[field]} characters.`,
        );
        continue;
      }
      data[field] = value || null;
    }

    if (errors.length > 0) {
      return fail(ctx, 400, errors.join(' '));
    }

    try {
      const updated = (await userService().edit(
        userId,
        data,
      )) as AccountRow | null;
      ctx.body = publicProfile(updated);
    } catch {
      return fail(
        ctx,
        500,
        'Your profile could not be saved. Please try again.',
      );
    }
  },

  /**
   * Change the caller's password.
   *
   * The current password is required and verified, the confirmation must match
   * and the new value must differ, matching what the profile page promises.
   * The write goes through the plugin's user service so the password is hashed
   * by the same code the CMS itself uses.
   */
  async changePassword(ctx: PortalAccountContext) {
    const userId = currentUserId(ctx);
    if (userId === null) {
      return fail(ctx, 401, 'Sign in to change your password.');
    }

    const body = requestBody(ctx);
    const currentPassword =
      typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const passwordConfirmation =
      typeof body.passwordConfirmation === 'string'
        ? body.passwordConfirmation
        : '';

    if (!currentPassword) {
      return fail(ctx, 400, 'Your current password is required.');
    }
    if (!password) {
      return fail(ctx, 400, 'A new password is required.');
    }
    if (password.length < PASSWORD_MIN_LENGTH) {
      return fail(
        ctx,
        400,
        `New password must be at least ${PASSWORD_MIN_LENGTH} characters long.`,
      );
    }
    if (!passwordConfirmation) {
      return fail(ctx, 400, 'Confirm your new password.');
    }
    if (password !== passwordConfirmation) {
      return fail(ctx, 400, 'Passwords do not match.');
    }
    if (currentPassword === password) {
      return fail(
        ctx,
        400,
        'Your new password must be different than your current password.',
      );
    }

    let user: AccountRow | null;
    try {
      user = (await store()
        .db.query('plugin::users-permissions.user')
        .findOne({
          where: { id: userId },
          select: ['id', 'username', 'email', 'password'],
        })) as AccountRow | null;
    } catch {
      return fail(
        ctx,
        500,
        'Your password could not be changed. Please try again.',
      );
    }

    if (!user || typeof user.password !== 'string') {
      return fail(ctx, 401, 'Your account is no longer available.');
    }

    try {
      const valid = await userService().validatePassword(
        currentPassword,
        user.password,
      );
      if (!valid) {
        return fail(ctx, 400, 'The current password is invalid.');
      }

      const updated = (await userService().edit(userId, {
        password,
      })) as AccountRow | null;

      // The existing session token stays valid, so the response deliberately
      // does not mint a replacement JWT the browser would have to persist.
      ctx.body = { user: publicProfile(updated ?? user) };
    } catch {
      return fail(
        ctx,
        500,
        'Your password could not be changed. Please try again.',
      );
    }
  },
};
