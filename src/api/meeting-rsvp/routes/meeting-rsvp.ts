/**
 * meeting-rsvp router
 *
 * Only the custom response route is exposed. The generated CRUD routes are not
 * registered, so a direct request cannot create a second RSVP or write one for
 * another member.
 */

export default {
  routes: [
    {
      method: 'PUT',
      path: '/meetings/:documentId/rsvp',
      handler: 'meeting-rsvp.respond',
      config: { policies: [] },
    },
  ],
};
