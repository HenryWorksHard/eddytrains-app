import { deleteDraft, getCampaign, isTested, parseCampaign, saveCampaign } from '@/app/lib/campaigns'
import { superAdmin } from '@/app/lib/super-admin-route'

type Ctx = { params: Promise<{ id: string }> }

export const GET = (_: Request, { params }: Ctx) =>
  superAdmin('load the email', async () => {
    const campaign = await getCampaign((await params).id)
    return { campaign, tested: isTested(campaign) }
  })

export const PUT = (req: Request, { params }: Ctx) =>
  superAdmin('save the email', async () => ({ campaign: await saveCampaign(parseCampaign(await req.json().catch(() => null)), (await params).id) }))

export const DELETE = (_: Request, { params }: Ctx) =>
  superAdmin('delete the draft', async () => {
    await deleteDraft((await params).id)
    return { ok: true }
  })
