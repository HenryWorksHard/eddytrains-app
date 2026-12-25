'use client'

import { Pills } from '@/components/admin/ui'

export type TabType = 'overview' | 'programs' | 'progress' | 'profile' | 'nutrition' | 'schedule'

interface ClientTabsProps {
  activeTab: TabType
  setActiveTab: (tab: TabType) => void
}

const tabs = [
  { id: 'profile' as TabType, label: 'Profile' },
  { id: 'overview' as TabType, label: 'Overview' },
  { id: 'programs' as TabType, label: 'Programs' },
  { id: 'progress' as TabType, label: 'Progress' },
  { id: 'nutrition' as TabType, label: 'Nutrition' },
  { id: 'schedule' as TabType, label: 'Schedule' },
]

export default function ClientTabs({ activeTab, setActiveTab }: ClientTabsProps) {
  return (
    <div className="mb-5">
      <Pills options={tabs.map((t) => ({ value: t.id, label: t.label }))} value={activeTab} onChange={setActiveTab} />
    </div>
  )
}
