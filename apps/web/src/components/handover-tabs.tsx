import { Link } from '@tanstack/react-router'
import { TabNav, tabLink } from '@/components/tab-nav'

export function HandoverTabs() {
  return (
    <TabNav label="Bagian dokumen">
      <Link
        to="/surat-jalan"
        activeOptions={{ exact: true, includeSearch: false }}
        className={tabLink}
      >
        Surat jalan
      </Link>
      <Link to="/bast" activeOptions={{ exact: true, includeSearch: false }} className={tabLink}>
        BAST
      </Link>
    </TabNav>
  )
}
