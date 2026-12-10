import { featurePlans, type PlanFeature, planFeatureLabel } from '@fabrikasi/core/plans'
import { Link } from '@tanstack/react-router'
import { useCan } from '@/lib/me'
import { cn } from '@/lib/utils'

/** A module the tenant's plan leaves out: what was made before stays readable. */
export function PlanNotice({ feature, className }: { feature: PlanFeature; className?: string }) {
  const can = useCan()
  return (
    <p className={cn('mb-4 rounded-lg bg-info-bg px-4 py-3 text-sm text-info', className)}>
      {planFeatureLabel[feature]} ada di paket {featurePlans(feature)}.
      {feature === 'handovers' ? ' Dokumen yang sudah ada tetap bisa dibuka.' : ''}{' '}
      {can('billing.manage') ? (
        <Link to="/pengaturan/langganan" className="font-semibold underline underline-offset-2">
          Upgrade paket
        </Link>
      ) : (
        'Hubungi owner untuk upgrade paket.'
      )}
    </p>
  )
}
