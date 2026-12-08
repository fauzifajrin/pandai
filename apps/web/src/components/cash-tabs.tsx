import { Link } from '@tanstack/react-router'
import { TabNav, tabLink } from '@/components/tab-nav'

/** Sections of the cash book for members who manage it. */
export function CashTabs() {
  return (
    <TabNav label="Bagian kas">
      <Link to="/kas" activeOptions={{ exact: true, includeSearch: false }} className={tabLink}>
        Transaksi
      </Link>
      <Link to="/kas/akun" className={tabLink}>
        Akun
      </Link>
      <Link to="/kas/kategori" className={tabLink}>
        Kategori
      </Link>
    </TabNav>
  )
}
