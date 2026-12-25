import { CampaignError, sendTest } from '@/app/lib/campaigns'
import { superAdmin } from '@/app/lib/super-admin-route'
import { getSupabaseAdmin } from '@/lib/supabase-admin'

// Sends the saved email to the signed-in super admin only.
export const POST = (_: Request, { params }: { params: Promise<{ id: string }> }) =>
  superAdmin('send the test', async (ctx) => {
    const { data } = await getSupabaseAdmin().from('profiles').select('email, full_name').eq('id', ctx.userId).single()
    const email = ctx.email ?? data?.email
    if (!email) throw new CampaignError('Your account has no email address to send a test to.')
    await sendTest((await params).id, { email, firstName: data?.full_name?.trim().split(/\s+/)[0] ?? null })
    return { to: email }
  })
