/** The predefined organizational affiliations a member account may hold. */
export declare const MEMBERSHIP_CATEGORIES: readonly [
	"Board of Trustees",
	"Advisory Board",
	"Board of Directors",
	"General Members",
];

export type MembershipCategory = (typeof MEMBERSHIP_CATEGORIES)[number];

/** The special Content audience label that reaches every active signed-in member. */
export declare const ALL_MEMBERS: "All members";

/** Every label a Portal administrator can select for an item's Content audience. */
export declare const CONTENT_AUDIENCE_LABELS: readonly [
	"All members",
	"Board of Trustees",
	"Advisory Board",
	"Board of Directors",
	"General Members",
];

export type ContentAudienceLabel = MembershipCategory | typeof ALL_MEMBERS;

/** The account state an authorization decision may read. Never a stored role. */
export interface AudienceAccount {
	active: boolean;
	categories: readonly MembershipCategory[];
}

/**
 * Normalize the categories the CMS reports for one account. Unknown and
 * duplicate values are dropped.
 */
export declare function parseMembershipCategories(value: unknown): MembershipCategory[];

/** Display-oriented audience parse: known labels only, duplicates dropped. */
export declare function parseAudienceLabels(value: unknown): ContentAudienceLabel[];

/**
 * Whether a live account may read an item carrying this Content audience.
 * Fails closed on an inactive account, a missing audience, or an unknown label.
 */
export declare function matchesContentAudience(account: AudienceAccount | null | undefined, audience: unknown): boolean;

export type ResourceAccessLevel = "public" | "member" | "board_only";

export type ResourceDenialReason = "signed-out" | "account-inactive" | "audience" | "unreviewed";

export interface ResourceAuthorization {
	allowed: boolean;
	/** Public documents are served anonymously, without a member session. */
	public: boolean;
	reason: ResourceDenialReason | null;
}

/** The record's legacy access tier; a missing value is the member tier. */
export declare function readResourceAccessLevel(resource: { accessLevel?: unknown }): ResourceAccessLevel;

/** Authorize one resource against the live account and its Content audience. */
export declare function authorizeResource(
	account: AudienceAccount | null | undefined,
	resource: { accessLevel?: unknown; audience?: unknown },
): ResourceAuthorization;

export declare function isMembershipCategory(value: unknown): value is MembershipCategory;

export declare function isContentAudienceLabel(value: unknown): value is ContentAudienceLabel;
