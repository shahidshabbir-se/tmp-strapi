"use strict";
/**
 * committee-update router
 *
 * The routes are generated, but no member or public role is granted an update
 * permission: portal reads use the server-side read token and apply the Content
 * audience rule in the website, and publishing stays in the Strapi Admin Panel.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const strapi_1 = require("@strapi/strapi");
exports.default = strapi_1.factories.createCoreRouter('api::committee-update.committee-update');
