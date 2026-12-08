import { agingBucketLabel, agingBuckets } from '@fabrikasi/core/invoicing'
import { formatRupiah } from '@fabrikasi/core/money'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ChevronDown, FileSpreadsheet } from 'lucide-react'
import { Fragment, useState } from 'react'
import { InvoiceTabs } from '@/components/invoice-tabs'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { downloadXlsx } from '@/lib/excel'
import { type InvoiceAging, invoiceAgingQuery, invoiceStatusMeta } from '@/lib/invoices'
import { formatDate } from '@/lib/quotes'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/invoice/aging')({
  loader: ({ context }) => context.queryClient.ensureQueryData(invoiceAgingQuery),
  component: AgingPage,
})

const th =
  'border-b border-divider px-4 py-2.5 text-right text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 first:text-left last:pr-5'
const td =
  'border-b border-divider px-4 py-3 text-right whitespace-nowrap tabular-nums first:pl-5 first:text-left last:pr-5'

/** Late columns get warmer as they age. */
const bucketTone = {
  current: '',
  d1_30: 'text-warn',
  d31_60: 'text-err',
  d61_90: 'text-err',
  d90_plus: 'text-err font-semibold',
} as const

const money = (value: string) => (Number(value) === 0 ? '—' : formatRupiah(value))

function AgingPage() {
  const { data } = useSuspenseQuery(invoiceAgingQuery)
  const [open, setOpen] = useState<string | null>(null)

  return (
    <>
      <PageHeader
        title="Invoice & piutang"
        description={`Umur piutang per ${formatDate(data.today)}, dihitung dari tanggal jatuh tempo.`}
        actions={
          <Button variant="ghost" onClick={() => void exportAging(data)}>
            <FileSpreadsheet aria-hidden="true" />
            Export Excel
          </Button>
        }
      />
      <InvoiceTabs />

      {data.customers.length === 0 ? (
        <Card className="px-5 py-10 text-center text-sm text-muted-foreground">
          Tidak ada piutang. Semua invoice yang terkirim sudah lunas.
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-sm">
              <thead>
                <tr>
                  <th scope="col" className={th}>
                    Customer
                  </th>
                  {agingBuckets.map((b) => (
                    <th key={b} scope="col" className={th}>
                      {b === 'current' ? agingBucketLabel[b] : `Lewat ${agingBucketLabel[b]}`}
                    </th>
                  ))}
                  <th scope="col" className={th}>
                    Total
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.customers.map((c) => {
                  const expanded = open === c.customerId
                  return (
                    <Fragment key={c.customerId}>
                      <tr className="hover:bg-subtle">
                        <td className={td}>
                          <button
                            type="button"
                            className="flex items-center gap-1.5 text-left font-medium text-foreground"
                            aria-expanded={expanded}
                            onClick={() => setOpen(expanded ? null : c.customerId)}
                          >
                            <ChevronDown
                              className={cn(
                                'size-4 text-faint transition-transform',
                                !expanded && '-rotate-90',
                              )}
                              aria-hidden="true"
                            />
                            {c.customerName}
                            <span className="text-xs font-normal text-faint">
                              {c.invoices.length} invoice
                            </span>
                          </button>
                        </td>
                        {agingBuckets.map((b) => (
                          <td
                            key={b}
                            className={cn(td, Number(c.buckets[b].amount) && bucketTone[b])}
                          >
                            {money(c.buckets[b].amount)}
                          </td>
                        ))}
                        <td className={cn(td, 'font-semibold text-foreground')}>
                          {formatRupiah(c.total)}
                        </td>
                      </tr>
                      {expanded
                        ? c.invoices.map((inv) => {
                            const meta = invoiceStatusMeta(inv.displayStatus, inv.daysOverdue)
                            return (
                              <tr key={inv.id} className="bg-subtle/60">
                                <td className={cn(td, 'pl-11 text-[13px]')}>
                                  <Link
                                    to="/invoice/$id"
                                    params={{ id: inv.id }}
                                    className="font-medium text-accent-foreground hover:underline"
                                  >
                                    {inv.number}
                                  </Link>
                                  <span className="ml-2 text-faint">
                                    jatuh tempo {formatDate(inv.dueDate)}
                                  </span>
                                </td>
                                <td colSpan={agingBuckets.length} className={cn(td, 'text-[13px]')}>
                                  <Badge tone={meta.tone}>{meta.label}</Badge>
                                </td>
                                <td className={cn(td, 'text-[13px]')}>
                                  {formatRupiah(inv.balance)}
                                </td>
                              </tr>
                            )
                          })
                        : null}
                    </Fragment>
                  )
                })}
              </tbody>
              <tfoot>
                <tr className="bg-subtle font-semibold">
                  <td className={cn(td, 'border-0')}>Total</td>
                  {agingBuckets.map((b) => (
                    <td key={b} className={cn(td, 'border-0')}>
                      {money(data.buckets[b].amount)}
                    </td>
                  ))}
                  <td className={cn(td, 'border-0')}>{formatRupiah(data.total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      )}
    </>
  )
}

function exportAging(data: InvoiceAging) {
  return downloadXlsx(
    `Umur piutang ${data.today}.xlsx`,
    [
      { header: 'Customer', width: 32 },
      ...agingBuckets.map((b) => ({
        header: b === 'current' ? agingBucketLabel[b] : `Lewat ${agingBucketLabel[b]}`,
        width: 18,
      })),
      { header: 'Total', width: 18 },
    ],
    data.customers.map((c) => [
      c.customerName,
      ...agingBuckets.map((b) => Number(c.buckets[b].amount)),
      Number(c.total),
    ]),
  )
}
