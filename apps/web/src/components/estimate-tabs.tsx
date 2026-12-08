import { Link } from '@tanstack/react-router'
import { TabNav, tabLink } from '@/components/tab-nav'

/** Sections of HPP costing. */
export function EstimateTabs() {
  return (
    <TabNav label="Bagian estimasi">
      <Link
        to="/estimasi"
        activeOptions={{ exact: true, includeSearch: false }}
        className={tabLink}
      >
        Estimasi
      </Link>
      <Link to="/estimasi/material" className={tabLink}>
        Katalog material
      </Link>
      <Link to="/estimasi/tarif" className={tabLink}>
        Tarif upah &amp; jasa
      </Link>
      <Link to="/estimasi/template" className={tabLink}>
        Template
      </Link>
    </TabNav>
  )
}
