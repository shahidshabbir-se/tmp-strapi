"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
const PROFILE_LIMITS = {
    fullName: 100,
    organization: 100,
    title: 100,
    bio: 1000,
};
const PROFILE_FIELDS = ['fullName', 'organization', 'title', 'bio'];
const PROFILE_LABELS = {
    fullName: 'Full name',
    organization: 'Organization',
    title: 'Title',
    bio: 'Biography',
};
const PASSWORD_MIN_LENGTH = 6;
function store() {
    return strapi;
}
function userService() {
    return store().plugin('users-permissions').service('user');
}
function fail(ctx, status, message) {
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
function asRecord(value) {
    return value && typeof value === 'object'
        ? value
        : null;
}
function requestBody(ctx) {
    var _a;
    const payload = asRecord((_a = ctx.request) === null || _a === void 0 ? void 0 : _a.body);
    if (!payload)
        return {};
    const nested = asRecord(payload.data);
    return nested !== null && nested !== void 0 ? nested : payload;
}
function currentUserId(ctx) {
    var _a, _b;
    const id = (_b = (_a = ctx.state) === null || _a === void 0 ? void 0 : _a.user) === null || _b === void 0 ? void 0 : _b.id;
    return id === undefined || id === null ? null : id;
}
/** The response shape the profile page already renders, minus private data. */
function publicProfile(user) {
    if (!user)
        return {};
    return {
        id: user.id,
        username: typeof user.username === 'string' ? user.username : '',
        email: typeof user.email === 'string' ? user.email : '',
        fullName: typeof user.fullName === 'string' ? user.fullName : null,
        organization: typeof user.organization === 'string' ? user.organization : null,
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
exports.default = {
    async updateProfile(ctx) {
        const userId = currentUserId(ctx);
        if (userId === null) {
            return fail(ctx, 401, 'Sign in to update your profile.');
        }
        const body = requestBody(ctx);
        const data = {};
        const errors = [];
        for (const field of PROFILE_FIELDS) {
            const raw = body[field];
            if (raw === undefined)
                continue;
            if (raw !== null && typeof raw !== 'string') {
                errors.push(`${PROFILE_LABELS[field]} must be text.`);
                continue;
            }
            const value = typeof raw === 'string' ? raw.trim() : '';
            if (value.length > PROFILE_LIMITS[field]) {
                errors.push(`${PROFILE_LABELS[field]} cannot exceed ${PROFILE_LIMITS[field]} characters.`);
                continue;
            }
            data[field] = value || null;
        }
        if (errors.length > 0) {
            return fail(ctx, 400, errors.join(' '));
        }
        try {
            const updated = (await userService().edit(userId, data));
            ctx.body = publicProfile(updated);
        }
        catch {
            return fail(ctx, 500, 'Your profile could not be saved. Please try again.');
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
    async changePassword(ctx) {
        const userId = currentUserId(ctx);
        if (userId === null) {
            return fail(ctx, 401, 'Sign in to change your password.');
        }
        const body = requestBody(ctx);
        const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
        const password = typeof body.password === 'string' ? body.password : '';
        const passwordConfirmation = typeof body.passwordConfirmation === 'string'
            ? body.passwordConfirmation
            : '';
        if (!currentPassword) {
            return fail(ctx, 400, 'Your current password is required.');
        }
        if (!password) {
            return fail(ctx, 400, 'A new password is required.');
        }
        if (password.length < PASSWORD_MIN_LENGTH) {
            return fail(ctx, 400, `New password must be at least ${PASSWORD_MIN_LENGTH} characters long.`);
        }
        if (!passwordConfirmation) {
            return fail(ctx, 400, 'Confirm your new password.');
        }
        if (password !== passwordConfirmation) {
            return fail(ctx, 400, 'Passwords do not match.');
        }
        if (currentPassword === password) {
            return fail(ctx, 400, 'Your new password must be different than your current password.');
        }
        let user;
        try {
            user = (await store()
                .db.query('plugin::users-permissions.user')
                .findOne({
                where: { id: userId },
                select: ['id', 'username', 'email', 'password'],
            }));
        }
        catch {
            return fail(ctx, 500, 'Your password could not be changed. Please try again.');
        }
        if (!user || typeof user.password !== 'string') {
            return fail(ctx, 401, 'Your account is no longer available.');
        }
        try {
            const valid = await userService().validatePassword(currentPassword, user.password);
            if (!valid) {
                return fail(ctx, 400, 'The current password is invalid.');
            }
            const updated = (await userService().edit(userId, {
                password,
            }));
            // The existing session token stays valid, so the response deliberately
            // does not mint a replacement JWT the browser would have to persist.
            ctx.body = { user: publicProfile(updated !== null && updated !== void 0 ? updated : user) };
        }
        catch {
            return fail(ctx, 500, 'Your password could not be changed. Please try again.');
        }
    },
};
