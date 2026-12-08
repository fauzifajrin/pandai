import { createFileRoute, Link } from '@tanstack/react-router'
import { FolderKanban, Users } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { authClient } from '@/lib/auth'
import { useCan } from '@/lib/me'

export const Route = createFileRoute('/_app/')({
  component: Dashboard,
})

function Dashboard() {
  const { data: org } = authClient.useActiveOrganization()
  const can = useCan()

  return (
    <>
      <PageHeader title="Dashboard" description={org?.name} />
      {can('customers.view') ? (
        <Card className="p-6">
          <h2 className="text-[15px] font-semibold">Mulai dari data pelanggan</h2>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            Penawaran, proyek, dan invoice akan memakai data pelanggan ini. Ringkasan piutang, kas,
            dan papan produksi muncul di sini setelah modulnya aktif.
          </p>
          <Link
            to="/pelanggan"
            className={buttonVariants({ variant: 'primary', className: 'mt-4' })}
          >
            <Users aria-hidden="true" />
            Buka pelanggan
          </Link>
        </Card>
      ) : (
        <Card className="p-6">
          <h2 className="text-[15px] font-semibold">Pekerjaan di lapangan</h2>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            Lihat proyek yang sedang berjalan dan pindahkan tahapnya saat pekerjaan maju.
          </p>
          <Link to="/proyek" className={buttonVariants({ variant: 'primary', className: 'mt-4' })}>
            <FolderKanban aria-hidden="true" />
            Buka proyek
          </Link>
        </Card>
      )}
    </>
  )
}
