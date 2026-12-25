import { CampaignError } from '@/app/lib/campaigns'
import { ensurePreferences, isTopic, setPreferences, stopMarketing } from '@/app/lib/email-preferences'
import { superAdmin } from '@/app/lib/super-admin-route'

// Turn one kind of email off (or back on) for one person, for when somebody
// replies asking to stop. Super admin only.
export const PATCH = (req: Request) =>
  superAdmin('save that', async () => {
    const { email, topic, on } = await req.json().catch(() => ({}))
    // "Please take me off your list": everything off, and it counts as their choice.
    if (typeof email === 'string' && email.includes('@') && topic === 'all' && on === false) {
      const all = await stopMarketing(email)
      return { prefs: { tips: all.tips, offers: all.offers, news: all.news }, lockedByPerson: true }
    }
    if (typeof email !== 'string' || !email.includes('@') || !isTopic(topic) || typeof on !== 'boolean') {
      throw new CampaignError('That change did not make sense.')
    }
    const address = email.trim().toLowerCase()
    const now = (await ensurePreferences([address])).get(address)
    // What they turned off themselves is theirs to turn back on (Spam Act).
    if (on && now?.changed_by === 'person') throw new CampaignError('They turned this off themselves, so only they can turn it back on.', 409)
    // Turning more off keeps their own choice on record as theirs.
    const row = await setPreferences(address, { [topic]: on }, now?.changed_by === 'person' ? 'person' : 'admin')
    return { prefs: { tips: row.tips, offers: row.offers, news: row.news }, lockedByPerson: row.changed_by === 'person' }
  })
