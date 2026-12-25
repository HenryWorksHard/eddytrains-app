import { CampaignError, retryFailed, sendNext, startCampaign } from '@/app/lib/campaigns'
import { superAdmin } from '@/app/lib/super-admin-route'

// Sends a saved, tested email to its group, one batch per call. The page calls
// it until nothing is left in the queue.
export const maxDuration = 60

export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  superAdmin('send the email', async () => {
    const { id } = await params
    const { step, people } = await req.json().catch(() => ({}))
    if (step === 'start') {
      if (!Number.isInteger(people)) throw new CampaignError('Check who it goes to, then press Send again.')
      await startCampaign(id, people)
    } else if (step === 'retry') {
      await retryFailed(id)
    }
    return { progress: await sendNext(id) }
  })
