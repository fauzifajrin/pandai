import { Link } from '@tanstack/react-router'
import { TabNav, tabLink } from '@/components/tab-nav'

export function StockTabs() {
  return (
    <TabNav label="Bagian stok">
      <Link to="/stok" activeOptions={{ exact: true, includeSearch: false }} className={tabLink}>
        Stok gudang
      </Link>
      <Link to="/stok/sisa" className={tabLink}>
        Sisa potongan
      </Link>
    </TabNav>
  )
}
