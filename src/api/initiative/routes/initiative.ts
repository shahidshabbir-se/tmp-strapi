/**
 * initiative router
 *
 * The routes are generated, but no member or public role is granted an
 * initiative permission: portal reads use the server-side read token and apply
 * the Content audience rule in the website, and publishing stays in the Strapi
 * Admin Panel.
 */

import { factories } from '@strapi/strapi';

export default factories.createCoreRouter('api::initiative.initiative');
