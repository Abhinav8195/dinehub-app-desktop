import { PageHeader } from '@/components/common/PageHeader'
import { PageShell } from '@/components/common/PageShell'
import { KitchenSettings } from '@/components/kitchen/KitchenSettings'

export default function KitchenSettingsPage() {
  return (
    <PageShell>
      <PageHeader title="Kitchen Output Settings" description="Configure KDS / KPS mode, printer, ticket layout, and field visibility." />
      <KitchenSettings compact={false} />
    </PageShell>
  )
}
