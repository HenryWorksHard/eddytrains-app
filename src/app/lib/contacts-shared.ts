// What a contact is and who is in each group. No server code in here, so the
// Contacts pages and the sender use the same rules and always agree on who an
// email goes to.

export type ContactTopic = 'tips' | 'offers' | 'news'

export const TOPIC_INFO: Record<ContactTopic, { label: string; detail: string }> = {
  tips: { label: 'Training tips', detail: 'Advice, exercises, new free guides' },
  offers: { label: 'Offers', detail: 'New programs, discounts, coaching spots' },
  news: { label: 'App news', detail: 'What is new in the CMPD app. Clients only' },
}

export const GUIDE_LABELS: Record<string, string> = {
  knee: 'Knee',
  shoulder: 'Shoulder',
  'lower-back': 'Lower back',
  hip: 'Hip',
  neck: 'Neck',
  return: 'Return to training',
}

export type Contact = {
  email: string
  name: string | null
  firstName: string | null
  /** The client account behind this address, if there is one. */
  userId: string | null
  client: 'current' | 'past' | null
  buyer: boolean
  guides: { guide: string; at: string }[]
  /** Still getting the free guide follow-ups, so left out of other emails. */
  inGuideEmails: boolean
  enquiry: { id: string; at: string; status: string } | null
  /** When we first heard of them. */
  since: string
  prefs: Record<ContactTopic, boolean>
  /** They turned something off themselves, so it stays off. */
  lockedByPerson: boolean
  /** Our own addresses, for trying an email on ourselves first. */
  onTestList: boolean
}

const TOPICS = Object.keys(TOPIC_INFO) as ContactTopic[]

/**
 * Has this person given us a reason to send them this kind of email? A client
 * account or a free guide counts. An injury form on its own does not: they
 * asked for help with an injury, not for marketing, and the privacy policy says
 * health details are never used to advertise.
 */
export function eligible(c: Contact, topic: ContactTopic): boolean {
  if (topic === 'news') return c.userId !== null
  return c.userId !== null || c.guides.length > 0
}

/** Nothing left that we may send them, because it has all been turned off. */
export function unsubscribed(c: Contact): boolean {
  if (TOPICS.every((t) => !c.prefs[t])) return true
  const theirs = TOPICS.filter((t) => eligible(c, t))
  return theirs.length > 0 && theirs.every((t) => !c.prefs[t])
}

/** `sendable: false` is for looking at, never for emailing. */
export type Group = { value: string; label: string; match: (c: Contact) => boolean; sendable?: false }

// Unsubscribing takes someone off every email list at once. They stay on record
// under Unsubscribed, because that record is what keeps them from being added back.
const list = (value: string, label: string, match: (c: Contact) => boolean): Group => ({
  value, label, match: (c) => match(c) && !unsubscribed(c),
})

export const TEST_LIST = 'test'

export const GROUPS: Group[] = [
  list('everyone', 'Everyone', () => true),
  list('clients', 'Clients', (c) => c.client === 'current'),
  list('guides', 'Free guides', (c) => c.guides.length > 0),
  list('buyers', 'Buyers', (c) => c.buyer),
  { value: 'enquiries', label: 'Enquiries', match: (c) => c.enquiry !== null, sendable: false },
  list('past', 'Past and paused', (c) => c.client === 'past'),
  list(TEST_LIST, 'Test list', (c) => c.onTestList),
  { value: 'unsubscribed', label: 'Unsubscribed', match: unsubscribed, sendable: false },
]

export const GUIDE_GROUPS: Group[] = Object.entries(GUIDE_LABELS).map(([slug, label]) =>
  list(`guide:${slug}`, `${label} guide`, (c) => c.guides.some((g) => g.guide === slug)),
)

export const findGroup = (value: string): Group | null => [...GROUPS, ...GUIDE_GROUPS].find((g) => g.value === value) ?? null

export type Audience = { send: Contact[]; optedOut: number; inGuideEmails: number; notAgreed: number }

export function audienceFor(contacts: Contact[], group: Group, topic: ContactTopic): Audience {
  const a: Audience = { send: [], optedOut: 0, inGuideEmails: 0, notAgreed: 0 }
  // Our own addresses get it whatever else they are getting. Turning it off still counts.
  const test = group.value === TEST_LIST
  for (const c of contacts) {
    if (!group.match(c)) continue
    if (!test && !eligible(c, topic)) a.notAgreed++
    else if (!c.prefs[topic]) a.optedOut++
    else if (!test && c.inGuideEmails) a.inGuideEmails++
    else a.send.push(c)
  }
  return a
}
