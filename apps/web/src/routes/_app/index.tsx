import { createFileRoute, Link } from '@tanstack/react-router'
import { Users } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { authClient } from '@/lib/auth'

export const Route = createFileRoute('/_app/')({
  component: Dashboard,
})

function Dashboard() {
  const { data: org } = authClient.useActiveOrganization()

  return (
    <>
      <PageHeader title="Dashboard" description={org?.name} />
      <Card className="p-6">
        <h2 className="text-[15px] font-semibold">Mulai dari data pelanggan</h2>
        <p className="mt-1 max-w-prose text-sm text-muted-foreground">
          Penawaran, proyek, dan invoice akan memakai data pelanggan ini. Ringkasan piutang, kas,
          dan papan produksi muncul di sini setelah modulnya aktif.
        </p>
        <Link to="/pelanggan" className={buttonVariants({ variant: 'primary', className: 'mt-4' })}>
          <Users aria-hidden="true" />
          Buka pelanggan
        </Link>
      </Card>
    </>
  )
}
