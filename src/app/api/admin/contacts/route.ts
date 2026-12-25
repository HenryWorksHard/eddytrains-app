import { loadContacts } from '@/app/lib/contacts'
import { superAdmin } from '@/app/lib/super-admin-route'

// Everyone CMPD can email, for /platform/contacts. Super admin only.
export const dynamic = 'force-dynamic'

export const GET = () => superAdmin('load your contacts', loadContacts)
