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
}

export type Group = { value: string; label: string; match: (c: Contact) => boolean }

export const GROUPS: Group[] = [
  { value: 'everyone', label: 'Everyone', match: () => true },
  { value: 'clients', label: 'Clients', match: (c) => c.client === 'current' },
  { value: 'guides', label: 'Free guides', match: (c) => c.guides.length > 0 },
  { value: 'buyers', label: 'Buyers', match: (c) => c.buyer },
  { value: 'enquiries', label: 'Enquiries', match: (c) => c.enquiry !== null },
  { value: 'past', label: 'Past and paused', match: (c) => c.client === 'past' },
]

export const GUIDE_GROUPS: Group[] = Object.entries(GUIDE_LABELS).map(([slug, label]) => ({
  value: `guide:${slug}`,
  label: `${label} guide`,
  match: (c) => c.guides.some((g) => g.guide === slug),
}))

export const findGroup = (value: string): Group | null => [...GROUPS, ...GUIDE_GROUPS].find((g) => g.value === value) ?? null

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

export type Audience = { send: Contact[]; optedOut: number; inGuideEmails: number; notAgreed: number }

export function audienceFor(contacts: Contact[], group: Group, topic: ContactTopic): Audience {
  const a: Audience = { send: [], optedOut: 0, inGuideEmails: 0, notAgreed: 0 }
  for (const c of contacts) {
    if (!group.match(c)) continue
    if (!eligible(c, topic)) a.notAgreed++
    else if (!c.prefs[topic]) a.optedOut++
    else if (c.inGuideEmails) a.inGuideEmails++
    else a.send.push(c)
  }
  return a
}
