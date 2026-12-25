'use client'
import { getVerifiedUser } from '@/app/lib/auth-claims'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/app/lib/supabase/client'
import AdminShell from '@/components/AdminShell'
import AppLoading from '@/components/AppLoading'

export default function PlatformLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const router = useRouter()
  const supabase = createClient()
  const [loading, setLoading] = useState(true)
  const [isSuperAdmin, setIsSuperAdmin] = useState(false)

  useEffect(() => {
    async function checkAccess() {
      const user = await getVerifiedUser(supabase)
      if (!user) {
        router.push('/login')
        return
      }

      const { data: profile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .single()

      if (profile?.role !== 'super_admin') {
        router.push('/dashboard')
        return
      }

      setIsSuperAdmin(true)
      setLoading(false)
    }

    checkAccess()
  }, [router, supabase])

  if (loading) {
    return <AppLoading />
  }

  if (!isSuperAdmin) return null

  return <AdminShell>{children}</AdminShell>
}
