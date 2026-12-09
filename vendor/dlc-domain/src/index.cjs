"use strict";

/**
 * The member-portal domain contract shared by the website and the CMS.
 *
 * Both runtimes must answer two questions identically:
 *
 * 1. May this live account read an item carrying this Content audience?
 * 2. May this live account read this resource, given its legacy access tier and
 *    its Content audience?
 *
 * Keeping the membership labels, the audience parser and the authorization rule
 * in one module is what stops Strapi from granting something the website denies
 * (or the reverse). Each runtime keeps a thin adapter for its own account shape;
 * the decision itself lives here.
 *
 * This module is plain CommonJS because the CMS compiles to CommonJS while the
 * website bundles ESM. `src/index.d.ts` declares the public types and the
 * `check:types` script type-checks this file from its JSDoc, so there is one
 * implementation and one declaration surface.
 */

/** The predefined organizational affiliations a member account may hold. */
const MEMBERSHIP_CATEGORIES = Object.freeze([
	"Board of Trustees",
	"Advisory Board",
	"Board of Directors",
	"General Members",
]);

/** The special Content audience label that reaches every active signed-in member. */
const ALL_MEMBERS = "All members";

/** Every label a Portal administrator can select for an item's Content audience. */
const CONTENT_AUDIENCE_LABELS = Object.freeze([...MEMBERSHIP_CATEGORIES, ALL_MEMBERS]);

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isMembershipCategory(value) {
	return typeof value === "string" && MEMBERSHIP_CATEGORIES.includes(value);
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isContentAudienceLabel(value) {
	return typeof value === "string" && CONTENT_AUDIENCE_LABELS.includes(value);
}

/**
 * Read the category out of one persisted membership row.
 *
 * Accepts the repeatable-component rows Strapi returns (`[{ category }]`) and
 * bare values. A `label` field is deliberately not read here: an account's
 * categories are stored in `membership.category`, and treating another shape as
 * a category could widen access.
 *
 * @param {unknown} row
 * @returns {string | null}
 */
function categoryFromRow(row) {
	if (typeof row === "string") return row;
	if (row && typeof row === "object" && "category" in row) {
		const value = /** @type {{ category?: unknown }} */ (row).category;
		return typeof value === "string" ? value : null;
	}
	return null;
}

/**
 * Read one audience label out of a persisted row.
 *
 * Accepts the current `[{ label }]` component, the older `[{ category }]` shape,
 * and bare label strings. Anything else yields null and denies the audience.
 *
 * @param {unknown} row
 * @returns {string | null}
 */
function audienceLabelFromRow(row) {
	if (typeof row === "string") return row;
	if (!row || typeof row !== "object") return null;

	const record = /** @type {{ label?: unknown, category?: unknown }} */ (row);
	if (typeof record.label === "string") return record.label;
	if (typeof record.category === "string") return record.category;
	return null;
}

/**
 * Normalize the categories the CMS reports for one account.
 *
 * Unknown and duplicate values are dropped: an unrecognized category must never
 * widen access.
 *
 * @param {unknown} value
 * @returns {string[]}
 */
function parseMembershipCategories(value) {
	const rows = Array.isArray(value) ? value : value == null ? [] : [value];
	/** @type {string[]} */
	const categories = [];

	for (const row of rows) {
		const category = categoryFromRow(row);
		if (typeof category === "string" && isMembershipCategory(category) && !categories.includes(category)) {
			categories.push(category);
		}
	}

	return categories;
}

/**
 * Display-oriented audience parse: known labels only, duplicates dropped.
 *
 * Authorization never relies on this lenient result; use
 * `matchesContentAudience`, which rejects a malformed audience as a whole.
 *
 * @param {unknown} value
 * @returns {string[]}
 */
function parseAudienceLabels(value) {
	const rows = Array.isArray(value) ? value : value == null ? [] : [value];
	/** @type {string[]} */
	const labels = [];

	for (const row of rows) {
		const label = audienceLabelFromRow(row);
		if (typeof label === "string" && isContentAudienceLabel(label) && !labels.includes(label)) {
			labels.push(label);
		}
	}

	return labels;
}

/**
 * Strict audience read used for authorization.
 *
 * A non-empty array is required and every row must produce a string; the caller
 * then checks that each string is a known label. One malformed row rejects the
 * whole audience, because a partially recognized value must not grant access.
 *
 * @param {unknown} audience
 * @returns {string[] | null}
 */
function audienceLabels(audience) {
	if (!Array.isArray(audience) || audience.length === 0) return null;

	/** @type {string[]} */
	const labels = [];
	for (const row of audience) {
		const label = audienceLabelFromRow(row);
		if (typeof label !== "string") return null;
		labels.push(label);
	}

	return labels;
}

/**
 * Whether a live account may read an item carrying this Content audience.
 *
 * Fails closed: an inactive account, a missing or empty audience, and any
 * unrecognized label all deny the item. All members content does not override an
 * inactive account.
 *
 * @param {{ active: boolean, categories: readonly string[] } | null | undefined} account
 * @param {unknown} audience
 * @returns {boolean}
 */
function matchesContentAudience(account, audience) {
	if (!account || !account.active) return false;

	const labels = audienceLabels(audience);
	if (!labels) return false;
	if (!labels.every(isContentAudienceLabel)) return false;

	if (labels.includes(ALL_MEMBERS)) return true;

	const categories = Array.isArray(account.categories) ? account.categories : [];
	return categories.some((category) => labels.includes(category));
}

/**
 * The record's legacy access tier, normalized to the known tiers.
 *
 * A missing or unexpected value is treated as the member tier rather than
 * public, so a malformed record can never become anonymously readable.
 *
 * @param {{ accessLevel?: unknown }} resource
 * @returns {"public" | "member" | "board_only"}
 */
function readResourceAccessLevel(resource) {
	if (resource.accessLevel === "public" || resource.accessLevel === "board_only") {
		return resource.accessLevel;
	}
	return "member";
}

/**
 * True when the record carries no audience at all (`null`, `undefined` or `[]`).
 *
 * A malformed audience is deliberately not "missing": it reaches the strict
 * matcher, which denies it, so bad data cannot fall back to the legacy rule.
 *
 * @param {unknown} audience
 * @returns {boolean}
 */
function isMissingAudience(audience) {
	return audience === null || audience === undefined || (Array.isArray(audience) && audience.length === 0);
}

/** @type {readonly { label: string }[]} */
const LEGACY_MEMBER_AUDIENCE = Object.freeze([{ label: ALL_MEMBERS }]);

/**
 * Authorize one resource against the account's current state.
 *
 * - `public` tier: anonymous access, as before.
 * - explicit Content audience: the member's live categories must intersect it.
 * - legacy `member` tier with no audience: equivalent to **All members** for an
 *   active signed-in member, which is what that tier always meant.
 * - legacy `board_only` tier with no audience: held out until an administrator
 *   reviews the record and assigns explicit audiences. Membership in a board
 *   category alone is not a substitute for that review.
 *
 * @param {{ active: boolean, categories: readonly string[] } | null | undefined} account
 * @param {{ accessLevel?: unknown, audience?: unknown }} resource
 * @returns {{ allowed: boolean, public: boolean, reason: "signed-out" | "account-inactive" | "audience" | "unreviewed" | null }}
 */
function authorizeResource(account, resource) {
	const level = readResourceAccessLevel(resource);

	if (level === "public") {
		return { allowed: true, public: true, reason: null };
	}

	if (!account) {
		return { allowed: false, public: false, reason: "signed-out" };
	}

	if (!account.active) {
		return { allowed: false, public: false, reason: "account-inactive" };
	}

	if (isMissingAudience(resource.audience)) {
		if (level === "member") {
			return matchesContentAudience(account, LEGACY_MEMBER_AUDIENCE)
				? { allowed: true, public: false, reason: null }
				: { allowed: false, public: false, reason: "audience" };
		}
		return { allowed: false, public: false, reason: "unreviewed" };
	}

	return matchesContentAudience(account, resource.audience)
		? { allowed: true, public: false, reason: null }
		: { allowed: false, public: false, reason: "audience" };
}

module.exports = {
	ALL_MEMBERS,
	CONTENT_AUDIENCE_LABELS,
	MEMBERSHIP_CATEGORIES,
	authorizeResource,
	isContentAudienceLabel,
	isMembershipCategory,
	matchesContentAudience,
	parseAudienceLabels,
	parseMembershipCategories,
	readResourceAccessLevel,
};
