/**
 * portal-account router
 *
 * The two self-service account writes are separate from the generated
 * users-permissions CRUD surface. Neither route takes a user id: the handler
 * resolves the caller from the authenticated request, so there is no path from
 * an ordinary member to another account and no reason to grant general user
 * update permissions to a member role.
 */

export default {
  routes: [
    {
      method: 'POST',
      path: '/portal-account/profile',
      handler: 'portal-account.updateProfile',
      config: { policies: [] },
    },
    {
      method: 'POST',
      path: '/portal-account/password',
      handler: 'portal-account.changePassword',
      config: { policies: [] },
    },
  ],
};
