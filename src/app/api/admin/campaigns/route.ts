import { listCampaigns, parseCampaign, saveCampaign } from '@/app/lib/campaigns'
import { superAdmin } from '@/app/lib/super-admin-route'

// Emails written on Contacts. Super admin only.
export const dynamic = 'force-dynamic'

export const GET = () => superAdmin('load your emails', async () => ({ campaigns: await listCampaigns() }))

export const POST = (req: Request) =>
  superAdmin('save the email', async () => ({ campaign: await saveCampaign(parseCampaign(await req.json().catch(() => null))) }))
