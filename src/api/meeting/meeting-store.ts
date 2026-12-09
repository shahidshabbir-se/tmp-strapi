import {
  type AttendanceStatus,
  type PortalMeeting,
  type PortalMember,
  type RsvpResponse,
  attendanceKey,
  meetingIdOf,
  validateRsvpResponse,
  visibleMaterials,
} from './meeting-policy';

/** Minimal Strapi surface the meeting controllers use, so tests can fake it. */
export interface MeetingStore {
  documents(uid: string): {
    findMany: (params: Record<string, unknown>) => Promise<unknown[]>;
    findOne: (params: Record<string, unknown>) => Promise<unknown | null>;
  };
  db: {
    query(uid: string): {
      findOne: (params: Record<string, unknown>) => Promise<unknown | null>;
      findMany: (params: Record<string, unknown>) => Promise<unknown[]>;
      create?: (params: Record<string, unknown>) => Promise<unknown>;
      update?: (params: Record<string, unknown>) => Promise<unknown>;
      delete?: (params: Record<string, unknown>) => Promise<unknown>;
    };
  };
}

export const MEETING_POPULATE = {
  audience: true,
  organizer: true,
  // Materials are private resources: their own Content audience and file
  // metadata must be populated so the material policy can decide on the row
  // rather than trusting a relation id alone. The document service requires
  // this object form; the array-with-object form is rejected at runtime.
  materials: { populate: ['audience', 'file'] },
};

interface StrapiRequestContext {
  state?: { user?: { id?: number | string } | null };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : null;
}

function toPortalMember(value: unknown): PortalMember | null {
  const user = asRecord(value);
  if (!user || user.id === undefined || user.id === null) return null;

  return {
    id: user.id as number | string,
    username: typeof user.username === 'string' ? user.username : null,
    email: typeof user.email === 'string' ? user.email : null,
    fullName: typeof user.fullName === 'string' ? user.fullName : null,
    blocked: user.blocked === true,
    membershipCategories: user.membershipCategories,
  };
}

async function loadMember(
  store: MeetingStore,
  where: Record<string, unknown>,
): Promise<PortalMember | null> {
  return toPortalMember(
    await store.db.query('plugin::users-permissions.user').findOne({
      where,
      populate: ['membershipCategories'],
      select: ['id', 'username', 'email', 'fullName', 'blocked'],
    }),
  );
}

/**
 * Read the signed-in account from Strapi for this request.
 *
 * The JWT identity is only a claim: categories and the blocked flag are read
 * again so a deactivated account or a removed category applies immediately.
 */
export async function loadCurrentMember(
  store: MeetingStore,
  ctx: StrapiRequestContext,
): Promise<PortalMember | null> {
  const id = ctx.state?.user?.id;
  if (id === undefined || id === null) return null;

  const user = await loadMember(store, { id });
  if (!user || user.blocked === true) return null;

  return user;
}

/** Resolve a roster member for an attendance write, from the live account. */
export async function loadMemberById(
  store: MeetingStore,
  memberId: unknown,
): Promise<PortalMember | null> {
  if (memberId === undefined || memberId === null || memberId === '') {
    return null;
  }

  return loadMember(store, { id: memberId });
}

export async function loadMeetingByDocumentId(
  store: MeetingStore,
  documentId: string,
): Promise<unknown | null> {
  if (!documentId) return null;

  return store.documents('api::meeting.meeting').findOne({
    documentId,
    status: 'published',
    populate: MEETING_POPULATE,
  });
}

export async function listPublishedMeetings(
  store: MeetingStore,
): Promise<unknown[]> {
  return store.documents('api::meeting.meeting').findMany({
    status: 'published',
    populate: MEETING_POPULATE,
    sort: ['startsAt:asc'],
  });
}

/** Current RSVP per meeting for one member, keyed by meeting id. */
export async function loadMemberResponses(
  store: MeetingStore,
  memberId: number | string,
): Promise<Map<string, RsvpResponse>> {
  const rows = await store.db.query('api::meeting-rsvp.meeting-rsvp').findMany({
    where: { member: memberId },
    populate: ['meeting'],
    select: ['id', 'response'],
  });

  const responses = new Map<string, RsvpResponse>();
  for (const row of rows) {
    const record = asRecord(row);
    const meetingId = meetingIdOf(record?.meeting);
    const response = validateRsvpResponse(record?.response);
    if (meetingId && response) responses.set(meetingId, response);
  }
  return responses;
}

export async function loadMeetingRsvps(
  store: MeetingStore,
  meetingId: number | string,
): Promise<unknown[]> {
  return store.db.query('api::meeting-rsvp.meeting-rsvp').findMany({
    where: { meeting: meetingId },
    populate: ['member'],
  });
}

/** Explicit attendance for one meeting; an empty result is Not recorded. */
export async function loadMeetingAttendance(
  store: MeetingStore,
  meetingId: number | string,
): Promise<unknown[]> {
  return store.db.query('api::meeting-attendance.meeting-attendance').findMany({
    where: { meeting: meetingId },
    populate: ['member'],
  });
}

/**
 * Create, replace or clear one member's explicit attendance.
 *
 * `null` records Not recorded by removing the row, so no status is ever
 * invented from the RSVP. The stable key plus the unique constraint keeps one
 * record per member and meeting when a request is retried.
 */
export async function saveMeetingAttendance(
  store: MeetingStore,
  options: {
    meeting: Pick<PortalMeeting, 'id'>;
    member: Pick<PortalMember, 'id'>;
    status: AttendanceStatus | null;
  },
): Promise<{ status: AttendanceStatus | null; recordedAt: string | null }> {
  const key = attendanceKey(options.meeting, options.member);
  const query = store.db.query('api::meeting-attendance.meeting-attendance');
  const existing = (await query.findOne({
    where: { attendanceKey: key },
    select: ['id'],
  })) as { id?: number | string } | null;

  if (options.status === null) {
    if (existing?.id) {
      await query.delete?.({ where: { id: existing.id } });
    }
    return { status: null, recordedAt: null };
  }

  const recordedAt = new Date().toISOString();

  if (existing?.id) {
    await query.update?.({
      where: { id: existing.id },
      data: { status: options.status, recordedAt },
    });
    return { status: options.status, recordedAt };
  }

  try {
    await query.create?.({
      data: {
        attendanceKey: key,
        meeting: options.meeting.id,
        member: options.member.id,
        status: options.status,
        recordedAt,
      },
    });
  } catch {
    // Two organizer requests can race between the read and the insert. The
    // unique key rejects the loser; turn that into the same update.
    const raced = (await query.findOne({
      where: { attendanceKey: key },
      select: ['id'],
    })) as { id?: number | string } | null;
    if (!raced?.id) throw new Error('The attendance could not be saved.');
    await query.update?.({
      where: { id: raced.id },
      data: { status: options.status, recordedAt },
    });
  }

  return { status: options.status, recordedAt };
}

export async function listMembers(
  store: MeetingStore,
): Promise<PortalMember[]> {
  const users = await store.db
    .query('plugin::users-permissions.user')
    .findMany({
      where: { blocked: false },
      populate: ['membershipCategories'],
      select: ['id', 'username', 'email', 'fullName', 'blocked'],
    });

  return users
    .map((user) => asRecord(user))
    .filter((user): user is Record<string, unknown> => Boolean(user))
    .map((user) => ({
      id: user.id as number | string,
      username: typeof user.username === 'string' ? user.username : null,
      email: typeof user.email === 'string' ? user.email : null,
      fullName: typeof user.fullName === 'string' ? user.fullName : null,
      blocked: user.blocked === true,
      membershipCategories: user.membershipCategories,
    }));
}

function safeOrganizer(value: unknown): unknown {
  const organizer = asRecord(value);
  if (!organizer) return null;
  return {
    id: organizer.id,
    username:
      typeof organizer.username === 'string' ? organizer.username : null,
    fullName:
      typeof organizer.fullName === 'string' ? organizer.fullName : null,
  };
}

/**
 * Material file metadata the portal renders.
 *
 * The upload URL is deliberately omitted: restricted bytes stay behind the
 * website's document proxy, so a meeting payload must never hand out a direct
 * media link that bypasses authorization.
 */
function safeMaterialFile(value: unknown): unknown {
  const file = asRecord(value);
  if (!file) return null;

  return {
    ext: typeof file.ext === 'string' ? file.ext : null,
    mime: typeof file.mime === 'string' ? file.mime : null,
    name: typeof file.name === 'string' ? file.name : null,
    size: typeof file.size === 'number' ? file.size : null,
  };
}

function safeMaterial(value: unknown): unknown {
  const material = asRecord(value);
  if (!material) return null;
  return {
    id: material.id,
    documentId: material.documentId,
    title: material.title,
    category: material.category,
    accessLevel: material.accessLevel,
    // The audience is returned so the website can apply the same document rule
    // again as defense in depth; it contains labels, not member data.
    audience: material.audience ?? null,
    file: safeMaterialFile(material.file),
    // An external target is fetched through the download proxy, never linked
    // directly from the portal: a restricted resource must not disclose (or
    // redirect to) its source address.
    external: Boolean(material.externalUrl),
  };
}

/**
 * Shape a meeting for the member-facing API.
 *
 * Only fields the portal renders are returned, and materials are filtered by
 * their own access rule so a meeting never becomes a side channel for a
 * restricted document title.
 */
export function toPortalMeeting(
  record: unknown,
  member: PortalMember,
  responses: Map<string, RsvpResponse>,
): (PortalMeeting & Record<string, unknown>) | null {
  const meeting = asRecord(record);
  if (!meeting || typeof meeting.documentId !== 'string') return null;

  const id = meeting.id as number | string;
  const materials = visibleMaterials(member, meeting.materials)
    .map(safeMaterial)
    .filter(Boolean);

  return {
    id,
    documentId: meeting.documentId,
    title: typeof meeting.title === 'string' ? meeting.title : '',
    slug: typeof meeting.slug === 'string' ? meeting.slug : null,
    startsAt: typeof meeting.startsAt === 'string' ? meeting.startsAt : '',
    timeZone: typeof meeting.timeZone === 'string' ? meeting.timeZone : 'UTC',
    rsvpDeadline:
      typeof meeting.rsvpDeadline === 'string' ? meeting.rsvpDeadline : null,
    // Cancellation is a state, not a deletion: the meeting keeps its roster,
    // attendance history and materials while the portal hides join and RSVP.
    cancelledAt:
      typeof meeting.cancelledAt === 'string' ? meeting.cancelledAt : null,
    location: typeof meeting.location === 'string' ? meeting.location : null,
    // A cancelled meeting is not joinable through the portal, so the join
    // address is not handed out even to an eligible reader. It stays in the
    // CMS for the organizer's record.
    joinUrl:
      meeting.cancelledAt || typeof meeting.joinUrl !== 'string'
        ? null
        : meeting.joinUrl,
    agenda: typeof meeting.agenda === 'string' ? meeting.agenda : null,
    audience: meeting.audience,
    organizer: safeOrganizer(meeting.organizer),
    materials,
    currentResponse: responses.get(String(id)) ?? null,
  };
}
