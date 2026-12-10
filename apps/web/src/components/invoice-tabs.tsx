import { Link } from '@tanstack/react-router'
import { TabNav, tabLink } from '@/components/tab-nav'

export function InvoiceTabs() {
  return (
    <TabNav label="Bagian invoice">
      <Link to="/invoice" activeOptions={{ exact: true, includeSearch: false }} className={tabLink}>
        Daftar invoice
      </Link>
      <Link to="/invoice/aging" className={tabLink}>
        Umur piutang
      </Link>
      <Link to="/invoice/faktur-pajak" className={tabLink}>
        Faktur pajak
      </Link>
    </TabNav>
  )
}
