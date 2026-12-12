import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, Outlet } from '@tanstack/react-router'
import { PageHeader } from '@/components/page-header'
import { TabNav, tabLink } from '@/components/tab-nav'
import { useCan } from '@/lib/me'
import { settingsQuery } from '@/lib/settings'

export const Route = createFileRoute('/_app/pengaturan')({
  loader: ({ context }) => context.queryClient.ensureQueryData(settingsQuery),
  component: SettingsLayout,
})

function SettingsLayout() {
  const { data } = useSuspenseQuery(settingsQuery)
  const can = useCan()
  return (
    <>
      <PageHeader
        title="Pengaturan"
        description="Data perusahaan dan aturan yang dipakai di semua dokumen."
      />
      <TabNav label="Bagian pengaturan">
        <Link to="/pengaturan" activeOptions={{ exact: true }} className={tabLink}>
          Profil perusahaan
        </Link>
        <Link to="/pengaturan/dokumen" className={tabLink}>
          Dokumen
        </Link>
        <Link to="/pengaturan/pengguna" className={tabLink}>
          Pengguna &amp; akses
        </Link>
        <Link to="/pengaturan/asisten" className={tabLink}>
          Asisten AI
        </Link>
        {can('billing.manage') ? (
          <Link to="/pengaturan/langganan" className={tabLink}>
            Langganan
          </Link>
        ) : null}
        {can('audit.view') ? (
          <Link to="/pengaturan/aktivitas" className={tabLink}>
            Log aktivitas
          </Link>
        ) : null}
      </TabNav>
      {data.canEdit ? null : (
        <p className="mb-4 rounded-lg bg-info-bg px-4 py-3 text-sm text-info">
          Kamu bisa melihat pengaturan ini, tapi hanya owner atau admin yang bisa mengubahnya.
        </p>
      )}
      <Outlet />
    </>
  )
}
