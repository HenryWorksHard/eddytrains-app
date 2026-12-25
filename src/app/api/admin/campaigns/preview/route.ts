import { parseCampaign, renderCampaign } from '@/app/lib/campaigns'
import { superAdmin } from '@/app/lib/super-admin-route'

// The email as it will look, without saving or sending anything.
export const POST = (req: Request) =>
  superAdmin('show the preview', async () => {
    const { subject, html } = renderCampaign(parseCampaign(await req.json().catch(() => null)), { firstName: 'Alex', token: 'preview' })
    return { subject, html }
  })
