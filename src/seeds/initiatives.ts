/**
 * Deterministic development initiatives and committee updates.
 *
 * Every row is sample data for local browser checks, never production
 * governance content. The fixtures intentionally cover all four Content
 * audiences, a General Members-visible initiative, and related meetings and
 * resources whose own permissions must still be applied.
 */

export interface SeedContentAudience {
  label: string;
}

export interface SampleInitiative {
  title: string;
  slug: string;
  purpose: string;
  lead: string;
  status: string;
  audience: SeedContentAudience[];
  committeeSlug: string;
  meetingTitles: string[];
  resourceTitles: string[];
}

export interface SampleCommitteeUpdate {
  title: string;
  slug: string;
  publishedOn: string;
  preview: string;
  body: Array<{
    type: 'paragraph';
    children: Array<{ type: 'text'; text: string }>;
  }>;
  audience: SeedContentAudience[];
  committeeSlug: string;
  initiativeSlug?: string;
  meetingTitles: string[];
  resourceTitles: string[];
}

function audience(...labels: string[]): SeedContentAudience[] {
  return labels.map((label) => ({ label }));
}

function paragraph(text: string): SampleCommitteeUpdate['body'][number] {
  return { type: 'paragraph', children: [{ type: 'text', text }] };
}

export function buildSampleInitiatives(): SampleInitiative[] {
  return [
    {
      title: 'Collaborative Leadership Research',
      slug: 'collaborative-leadership-research',
      purpose:
        'Examine how collaborative leadership develops across institutions and publish practical guidance for partners.',
      lead: 'Prof. Maya Sen',
      status: 'In progress',
      audience: audience('All members'),
      committeeSlug: 'academic-research-advisory',
      meetingTitles: ['General Members Quarterly Call'],
      resourceTitles: [
        'Ethical Leadership in Institutional Governance (Working Draft)',
      ],
    },
    {
      title: 'Trustee Governance Renewal',
      slug: 'trustee-governance-renewal',
      purpose:
        'Review board composition, conflict-of-interest practice, and the next governance transition.',
      lead: 'Elena Rostova, J.D.',
      status: 'Active',
      audience: audience('Board of Trustees'),
      committeeSlug: 'governance-nominations',
      meetingTitles: ['Board of Trustees Strategy Session'],
      resourceTitles: ['Board Conflict-of-Interest Policy'],
    },
    {
      title: 'Advisory Board Outreach',
      slug: 'advisory-board-outreach',
      purpose:
        "Strengthen the Advisory Board's cross-sector counsel and plan the next listening cycle.",
      lead: 'Marcus Holloway',
      status: 'Planning',
      audience: audience('Advisory Board'),
      committeeSlug: 'executive-advisory-board',
      meetingTitles: ['Advisory Board Listening Session'],
      resourceTitles: ['Framework for Principled Stakeholder Consultation'],
    },
    {
      title: 'General Members Community Dialogues',
      slug: 'general-members-community-dialogues',
      purpose:
        'Host a recurring dialogue series for General Members on trust, belonging, and shared responsibility.',
      lead: 'Marcus Holloway',
      status: 'Active',
      audience: audience('General Members'),
      committeeSlug: 'executive-committee',
      meetingTitles: ['General Members Quarterly Call'],
      resourceTitles: ['Community Listening Session Design Toolkit'],
    },
  ];
}

export function buildSampleCommitteeUpdates(): SampleCommitteeUpdate[] {
  return [
    {
      title: 'Research initiative enters consultation',
      slug: 'research-initiative-enters-consultation',
      publishedOn: '2025-02-20',
      preview:
        'The Collaborative Leadership Research initiative has entered its member consultation phase.',
      body: [
        paragraph(
          'The Collaborative Leadership Research initiative has entered its consultation phase. The working group is testing its preliminary framework with members and partners.',
        ),
        paragraph(
          'Comments from the consultation will shape the final guidance. The related working draft and the next quarterly call are linked below where your membership can access them.',
        ),
      ],
      audience: audience('All members'),
      committeeSlug: 'academic-research-advisory',
      initiativeSlug: 'collaborative-leadership-research',
      meetingTitles: ['General Members Quarterly Call'],
      resourceTitles: [
        'Ethical Leadership in Institutional Governance (Working Draft)',
      ],
    },
    {
      title: 'Trustee governance review schedule',
      slug: 'trustee-governance-review-schedule',
      publishedOn: '2025-02-12',
      preview:
        'The Governance & Nominations Committee has set the schedule for the trustee governance review.',
      body: [
        paragraph(
          'The Governance & Nominations Committee has set the schedule for the trustee governance review. The review will cover composition, conflict-of-interest practice, and succession planning.',
        ),
        paragraph(
          'Trustees can review the conflict-of-interest policy and the strategy session materials before the next meeting.',
        ),
      ],
      audience: audience('Board of Trustees'),
      committeeSlug: 'governance-nominations',
      initiativeSlug: 'trustee-governance-renewal',
      meetingTitles: ['Board of Trustees Strategy Session'],
      resourceTitles: ['Board Conflict-of-Interest Policy'],
    },
    {
      title: 'Advisory Board outreach plan',
      slug: 'advisory-board-outreach-plan',
      publishedOn: '2025-02-08',
      preview:
        'The Executive Advisory Board has published its outreach plan for the next listening cycle.',
      body: [
        paragraph(
          'The Executive Advisory Board has published its outreach plan for the next listening cycle. The plan pairs cross-sector counsel with a shorter, more focused listening session.',
        ),
        paragraph(
          'Advisory Board members can open the listening session details and the stakeholder consultation framework from this update.',
        ),
      ],
      audience: audience('Advisory Board'),
      committeeSlug: 'executive-advisory-board',
      initiativeSlug: 'advisory-board-outreach',
      meetingTitles: ['Advisory Board Listening Session'],
      resourceTitles: ['Framework for Principled Stakeholder Consultation'],
    },
    {
      title: 'Community dialogue series opens',
      slug: 'community-dialogue-series-opens',
      publishedOn: '2025-02-02',
      preview:
        'General Members are invited to the first session of the community dialogue series.',
      body: [
        paragraph(
          'General Members are invited to the first session of the community dialogue series. Each session focuses on one question about trust, belonging, and shared responsibility.',
        ),
        paragraph(
          'The listening session design toolkit is available to help members host a follow-up conversation in their own organizations.',
        ),
      ],
      audience: audience('General Members'),
      committeeSlug: 'executive-committee',
      initiativeSlug: 'general-members-community-dialogues',
      meetingTitles: ['General Members Quarterly Call'],
      resourceTitles: ['Community Listening Session Design Toolkit'],
    },
  ];
}
