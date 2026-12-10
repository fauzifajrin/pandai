import { Link } from '@tanstack/react-router'
import { TabNav, tabLink } from '@/components/tab-nav'
import { useCan } from '@/lib/me'

/** Sections of the cash book: accounts and categories for who keeps it, the export for the accountant too. */
export function CashTabs() {
  const can = useCan()
  const edit = can('cash.edit')
  const reports = can('reports.view')
  if (!edit && !reports) return null
  return (
    <TabNav label="Bagian kas">
      <Link to="/kas" activeOptions={{ exact: true, includeSearch: false }} className={tabLink}>
        Transaksi
      </Link>
      {edit ? (
        <>
          <Link to="/kas/akun" className={tabLink}>
            Akun
          </Link>
          <Link to="/kas/kategori" className={tabLink}>
            Kategori
          </Link>
        </>
      ) : null}
      {reports ? (
        <Link to="/kas/akuntansi" className={tabLink}>
          Ekspor akuntansi
        </Link>
      ) : null}
    </TabNav>
  )
}
