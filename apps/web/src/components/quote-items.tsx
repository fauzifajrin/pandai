import { formatQty, formatRupiah } from '@fabrikasi/core/money'
import { cn } from '@/lib/utils'

type Item = {
  position: number
  description: string
  details: string | null
  qty: string
  unit: string
  unitPrice: string
  discount: string
  amount: string
}

const th =
  'border-b border-divider px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground'
const td = 'border-b border-divider px-4 py-3 align-top'

/**
 * Quote lines: stacked on phones, a table from `sm` up. `wide` lines the edges
 * up with a document padded like the public quote page.
 */
export function QuoteItems({ items, wide = false }: { items: Item[]; wide?: boolean }) {
  const edge = wide ? 'sm:first:pl-8 sm:last:pr-8' : ''
  return (
    <>
      <ol className="divide-y divide-divider border-b border-divider sm:hidden">
        {items.map((item) => (
          <li key={item.position} className={cn('py-3 text-sm', wide ? 'px-5' : 'px-4')}>
            <div className="font-medium">{item.description}</div>
            {item.details ? (
              <div className="mt-0.5 text-[13px] whitespace-pre-line text-muted-foreground">
                {item.details}
              </div>
            ) : null}
            <div className="mt-1 flex items-baseline justify-between gap-3 tabular-nums">
              <span className="text-[13px] text-muted-foreground">
                {formatQty(item.qty)} {item.unit} × {formatRupiah(item.unitPrice)}
                {Number(item.discount) ? ` − ${formatRupiah(item.discount)}` : ''}
              </span>
              <span className="whitespace-nowrap">{formatRupiah(item.amount)}</span>
            </div>
          </li>
        ))}
      </ol>
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <thead>
            <tr>
              <th scope="col" className={cn(th, edge, 'w-10')}>
                No
              </th>
              <th scope="col" className={cn(th, edge)}>
                Uraian
              </th>
              <th scope="col" className={cn(th, edge, 'text-right')}>
                Qty
              </th>
              <th scope="col" className={cn(th, edge, 'text-right')}>
                Harga satuan
              </th>
              <th scope="col" className={cn(th, edge, 'text-right')}>
                Jumlah
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, i) => (
              <tr key={item.position}>
                <td className={cn(td, edge, 'text-muted-foreground tabular-nums')}>{i + 1}</td>
                <td className={cn(td, edge)}>
                  <div className="font-medium">{item.description}</div>
                  {item.details ? (
                    <div className="mt-0.5 text-[13px] whitespace-pre-line text-muted-foreground">
                      {item.details}
                    </div>
                  ) : null}
                </td>
                <td className={cn(td, edge, 'text-right whitespace-nowrap tabular-nums')}>
                  {formatQty(item.qty)} {item.unit}
                </td>
                <td className={cn(td, edge, 'text-right whitespace-nowrap tabular-nums')}>
                  {formatRupiah(item.unitPrice)}
                  {Number(item.discount) ? (
                    <div className="text-xs text-muted-foreground">
                      diskon {formatRupiah(item.discount)}
                    </div>
                  ) : null}
                </td>
                <td className={cn(td, edge, 'text-right whitespace-nowrap tabular-nums')}>
                  {formatRupiah(item.amount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
