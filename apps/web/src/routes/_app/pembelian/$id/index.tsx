import { formatDecimalInput, formatQty, formatRupiah } from '@fabrikasi/core/money'
import { todayIn } from '@fabrikasi/core/numbering'
import type { PurchasePaymentInput, PurchaseReceiveInput } from '@fabrikasi/core/schemas'
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { MessageCircle, PackageCheck, Pencil, Send, Trash2, Wallet } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Breadcrumb } from '@/components/breadcrumb'
import { FileAttachment, fileUrl, type UploadedFile } from '@/components/file-upload'
import { Field } from '@/components/form-field'
import { PageHeader } from '@/components/page-header'
import { PdfLink } from '@/components/pdf-link'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { client, ok } from '@/lib/api'
import { cashAccountsQuery, cashCategoriesQuery } from '@/lib/cash'
import { requireCan, useCan } from '@/lib/me'
import { type PurchaseDetail, purchaseQuery, purchaseStatusMeta } from '@/lib/purchases'
import { formatDate } from '@/lib/quotes'
import { notStocked } from '@/lib/stock'
import { cn, whatsappUrl } from '@/lib/utils'

export const Route = createFileRoute('/_app/pembelian/$id/')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'purchases.view'),
  loader: ({ context: { queryClient }, params }) =>
    queryClient.ensureQueryData(purchaseQuery(params.id)),
  component: PurchaseDetailPage,
})

const th =
  'border-b border-divider px-3 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-3 py-3 align-top first:pl-5 last:pr-5'

function PurchaseDetailPage() {
  const { id } = Route.useParams()
  const { data: po } = useSuspenseQuery(purchaseQuery(id))
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const can = useCan()
  const canEdit = can('purchases.edit')
  const status = purchaseStatusMeta[po.status]

  const update = async (next: PurchaseDetail) => {
    queryClient.setQueryData(purchaseQuery(id).queryKey, next)
    await queryClient.invalidateQueries({ queryKey: ['purchases', 'list'] })
    await queryClient.invalidateQueries({ queryKey: ['vendors'] })
    // Goods received (or a receipt undone) for the warehouse change stock levels.
    await queryClient.invalidateQueries({ queryKey: ['stock'] })
  }
  const order = useMutation({
    mutationFn: async () =>
      (await ok(client.api.purchases[':id'].order.$post({ param: { id } }))).json(),
    onSuccess: update,
  })
  const cancel = useMutation({
    mutationFn: async (reason: string) =>
      (
        await ok(client.api.purchases[':id'].cancel.$post({ param: { id }, json: { reason } }))
      ).json(),
    onSuccess: update,
  })
  const remove = useMutation({
    mutationFn: async () => ok(client.api.purchases[':id'].$delete({ param: { id } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['purchases', 'list'] })
      await navigate({ to: '/pembelian' })
    },
  })
  const pending = order.isPending || cancel.isPending || remove.isPending
  const error = order.error?.message ?? cancel.error?.message ?? remove.error?.message
  const receiving = po.status === 'ordered' || po.status === 'partial'
  const owing = po.status !== 'draft' && po.status !== 'cancelled'

  const vendorPhone = po.vendorSnapshot.phone
  const actions: ReactNode[] = [<PdfLink key="pdf" href={`/api/purchases/${id}/pdf`} />]
  if (vendorPhone && owing) {
    actions.push(
      <a
        key="wa"
        href={whatsappUrl(
          `Halo ${po.vendorSnapshot.contactName || po.vendorSnapshot.name}, kami kirim PO ${po.number} senilai ${formatRupiah(po.total)}. PDF-nya kami lampirkan. Mohon dikonfirmasi jadwal kirimnya, terima kasih.`,
          vendorPhone,
        )}
        target="_blank"
        rel="noreferrer"
        className={buttonVariants()}
      >
        <MessageCircle aria-hidden="true" />
        WhatsApp
      </a>,
    )
  }
  if (canEdit && po.status === 'draft') {
    actions.push(
      <Button
        key="delete"
        variant="danger"
        disabled={pending}
        onClick={() => window.confirm('Hapus draft PO ini?') && remove.mutate()}
      >
        <Trash2 aria-hidden="true" />
        Hapus
      </Button>,
      <Link key="edit" to="/pembelian/$id/edit" params={{ id }} className={buttonVariants()}>
        <Pencil aria-hidden="true" />
        Ubah
      </Link>,
      <Button key="order" variant="primary" disabled={pending} onClick={() => order.mutate()}>
        <Send aria-hidden="true" />
        Tandai dipesan
      </Button>,
    )
  }
  if (canEdit && po.status === 'ordered' && po.payments.length === 0) {
    actions.push(
      <Button
        key="cancel"
        variant="ghost"
        disabled={pending}
        onClick={() => {
          const reason = window.prompt('Batalkan PO ini? Tulis alasannya (opsional).')
          if (reason !== null) cancel.mutate(reason)
        }}
      >
        Batalkan
      </Button>,
    )
  }

  return (
    <>
      <Breadcrumb items={[{ label: 'Pembelian', to: '/pembelian' }, { label: po.number }]} />
      <PageHeader
        title={po.number}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge tone={status.tone}>{status.label}</Badge>
            <span>{po.vendorSnapshot.name}</span>
          </span>
        }
        actions={actions}
      />

      {error ? (
        <p role="alert" className="mb-4 rounded-lg bg-err-bg px-4 py-3 text-sm text-err">
          {error}
        </p>
      ) : null}
      {po.status === 'cancelled' ? (
        <p className="mb-4 rounded-lg bg-subtle px-4 py-3 text-sm text-muted-foreground">
          PO ini dibatalkan{po.cancelReason ? `: ${po.cancelReason}` : '.'}
        </p>
      ) : po.status === 'draft' ? (
        <p className="mb-4 rounded-lg bg-subtle px-4 py-3 text-sm text-muted-foreground">
          Masih draft. Cek isinya, lalu <strong className="font-medium">Tandai dipesan</strong>{' '}
          waktu PDF-nya dikirim ke vendor. Setelah itu barang datang dan pembayaran bisa dicatat.
        </p>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Items po={po} />
          {owing ? (
            <Receipts po={po} canAdd={canEdit && receiving} canUndo={canEdit} onChange={update} />
          ) : null}
        </div>
        <aside className="flex flex-col gap-5">
          {owing ? (
            <Payments po={po} canPay={canEdit && can('cash.edit')} onChange={update} />
          ) : null}
          <Info po={po} />
        </aside>
      </div>
    </>
  )
}

function Items({ po }: { po: PurchaseDetail }) {
  const showReceived = po.status !== 'draft' && po.status !== 'cancelled'
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <CardTitle>Barang dipesan</CardTitle>
        <span className="text-[13px] text-muted-foreground">{po.items.length} baris</span>
      </CardHeader>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th scope="col" className={th}>
                Barang
              </th>
              <th scope="col" className={cn(th, 'text-right')}>
                Qty
              </th>
              <th scope="col" className={cn(th, 'text-right')}>
                Harga
              </th>
              <th scope="col" className={cn(th, 'text-right')}>
                Jumlah
              </th>
            </tr>
          </thead>
          <tbody>
            {po.items.map((item) => {
              const done = Number(item.receivedQty) >= Number(item.qty)
              return (
                <tr key={item.id}>
                  <td className={td}>
                    <div className="font-medium">{item.description}</div>
                    {item.basis === 'kg' ? (
                      <div className="text-[13px] text-faint">
                        {formatQty(item.weightPerUnit ?? '0')} kg per {item.unit}
                      </div>
                    ) : null}
                  </td>
                  <td className={cn(td, 'text-right whitespace-nowrap tabular-nums')}>
                    {formatQty(item.qty)} {item.unit}
                    {showReceived ? (
                      <div
                        className={cn(
                          'text-[13px]',
                          done
                            ? 'text-ok'
                            : Number(item.receivedQty) > 0
                              ? 'text-warn'
                              : 'text-faint',
                        )}
                      >
                        {done ? 'Lengkap' : `Datang ${formatQty(item.receivedQty)}`}
                      </div>
                    ) : null}
                  </td>
                  <td className={cn(td, 'text-right whitespace-nowrap tabular-nums')}>
                    {formatRupiah(item.unitPrice)}
                    <div className="text-[13px] text-faint">
                      per {item.basis === 'kg' ? 'kg' : item.unit}
                    </div>
                  </td>
                  <td className={cn(td, 'text-right whitespace-nowrap tabular-nums')}>
                    {formatRupiah(item.amount)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <dl className="grid gap-1.5 px-5 py-4 text-sm sm:ml-auto sm:w-80">
        {Number(po.tax) > 0 ? (
          <>
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Subtotal</dt>
              <dd className="tabular-nums">{formatRupiah(po.subtotal)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">PPN {formatQty(po.taxRate)}%</dt>
              <dd className="tabular-nums">{formatRupiah(po.tax)}</dd>
            </div>
          </>
        ) : null}
        <div className="flex justify-between gap-4 font-semibold">
          <dt>Total</dt>
          <dd className="tabular-nums">{formatRupiah(po.total)}</dd>
        </div>
      </dl>
    </Card>
  )
}

function Receipts({
  po,
  canAdd,
  canUndo,
  onChange,
}: {
  po: PurchaseDetail
  canAdd: boolean
  canUndo: boolean
  onChange: (next: PurchaseDetail) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const remaining = po.items.map((i) => ({
    item: i,
    left: Math.max(Number(i.qty) - Number(i.receivedQty), 0),
  }))
  // A PO without a project buys for the warehouse, so what arrives can go into stock.
  const forStock = !po.project
  const [form, setForm] = useState<PurchaseReceiveInput>(() => blank())
  const [file, setFile] = useState<UploadedFile | null>(null)
  function blank(): PurchaseReceiveInput {
    return {
      date: todayIn(),
      reference: '',
      notes: '',
      fileId: null,
      items: remaining.map((r) => ({
        itemId: r.item.id,
        qty: formatDecimalInput(r.left),
        toStock: forStock && !notStocked(r.item.unit),
      })),
    }
  }

  const receive = useMutation({
    mutationFn: async (json: PurchaseReceiveInput) =>
      (await ok(client.api.purchases[':id'].receipts.$post({ param: { id: po.id }, json }))).json(),
    onSuccess: async ({ purchase }) => {
      await onChange(purchase)
      setOpen(false)
      setFile(null)
    },
  })
  const undo = useMutation({
    mutationFn: async (receiptId: string) =>
      (
        await ok(
          client.api.purchases[':id'].receipts[':receiptId'].$delete({
            param: { id: po.id, receiptId },
          }),
        )
      ).json(),
    onSuccess: onChange,
  })

  const itemName = (itemId: string) => {
    const item = po.items.find((i) => i.id === itemId)
    return item ? { name: item.description, unit: item.unit } : { name: '—', unit: '' }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Barang datang</CardTitle>
        {canAdd && !open ? (
          <Button
            size="sm"
            onClick={() => {
              setForm(blank())
              setOpen(true)
            }}
          >
            <PackageCheck aria-hidden="true" />
            Catat barang datang
          </Button>
        ) : null}
      </CardHeader>

      {open ? (
        <form
          noValidate
          className="grid gap-4 border-b border-divider p-5"
          onSubmit={(e) => {
            e.preventDefault()
            receive.mutate({ ...form, fileId: file?.id ?? null })
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="receiptDate" label="Tanggal datang">
              <Input
                id="receiptDate"
                type="date"
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
              />
            </Field>
            <Field id="receiptReference" label="No. surat jalan vendor">
              <Input
                id="receiptReference"
                value={form.reference ?? ''}
                onChange={(e) => setForm({ ...form, reference: e.target.value })}
              />
            </Field>
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-[13px] font-medium text-muted-foreground">
              Jumlah yang datang
            </legend>
            {remaining.map(({ item, left }, i) => (
              <div
                key={item.id}
                className={cn(
                  'grid items-center gap-3 text-sm',
                  forStock
                    ? 'grid-cols-[minmax(0,1fr)_6rem_auto]'
                    : 'grid-cols-[minmax(0,1fr)_6rem]',
                )}
              >
                <label htmlFor={`recv-${item.id}`} className="min-w-0">
                  <span className="block truncate">{item.description}</span>
                  <span className="text-[13px] text-faint">
                    Sisa {formatQty(left)} {item.unit}
                  </span>
                </label>
                <Input
                  id={`recv-${item.id}`}
                  inputMode="decimal"
                  className="text-right tabular-nums"
                  disabled={left === 0}
                  value={form.items[i]?.qty ?? ''}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      items: form.items.map((row, j) =>
                        j === i ? { ...row, qty: e.target.value } : row,
                      ),
                    })
                  }
                />
                {forStock ? (
                  <label className="flex items-center gap-1.5 text-[13px] whitespace-nowrap text-muted-foreground">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      disabled={left === 0}
                      checked={form.items[i]?.toStock ?? false}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          items: form.items.map((row, j) =>
                            j === i ? { ...row, toStock: e.target.checked } : row,
                          ),
                        })
                      }
                    />
                    Masuk stok
                  </label>
                ) : null}
              </div>
            ))}
          </fieldset>
          <div className="grid gap-1.5">
            <span className="text-[13px] font-medium text-muted-foreground">
              Foto surat jalan / barang
            </span>
            <FileAttachment
              kind="attachment"
              value={file}
              onChange={setFile}
              emptyLabel="Lampirkan foto"
            />
          </div>
          {receive.error ? (
            <p role="alert" className="text-sm text-err">
              {receive.error.message}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Batal
            </Button>
            <Button type="submit" variant="primary" disabled={receive.isPending}>
              {receive.isPending ? 'Menyimpan…' : 'Simpan'}
            </Button>
          </div>
        </form>
      ) : null}

      {po.receipts.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted-foreground">Belum ada barang yang datang.</p>
      ) : (
        <ul className="divide-y divide-divider">
          {po.receipts.map((r) => (
            <li key={r.id} className="grid gap-1.5 px-5 py-3.5 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium">{formatDate(r.date)}</span>
                {r.reference ? <span className="text-faint">SJ {r.reference}</span> : null}
                {r.stocked ? <Badge tone="info">Masuk stok</Badge> : null}
                {r.file ? (
                  <a
                    href={fileUrl(r.file.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-accent-foreground hover:underline"
                  >
                    Foto
                  </a>
                ) : null}
                {canUndo ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-auto"
                    disabled={undo.isPending}
                    onClick={() =>
                      window.confirm('Hapus catatan barang datang ini?') && undo.mutate(r.id)
                    }
                  >
                    Hapus
                  </Button>
                ) : null}
              </div>
              <ul className="grid gap-0.5 text-muted-foreground">
                {r.lines.map((l) => {
                  const item = itemName(l.itemId)
                  return (
                    <li key={l.itemId} className="flex justify-between gap-3">
                      <span className="min-w-0 truncate">{item.name}</span>
                      <span className="whitespace-nowrap tabular-nums">
                        {formatQty(l.qty)} {item.unit}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {undo.error ? <p className="px-5 pb-3 text-sm text-err">{undo.error.message}</p> : null}
    </Card>
  )
}

function Payments({
  po,
  canPay,
  onChange,
}: {
  po: PurchaseDetail
  canPay: boolean
  onChange: (next: PurchaseDetail) => Promise<void>
}) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const accounts = useQuery({ ...cashAccountsQuery, enabled: canPay })
  const categories = useQuery({ ...cashCategoriesQuery, enabled: canPay })
  const usableAccounts = (accounts.data ?? []).filter((a) => !a.archived)
  const outCategories = (categories.data ?? []).filter((c) => c.direction === 'out' && !c.archived)
  const [form, setForm] = useState<PurchasePaymentInput>({
    accountId: '',
    categoryId: '',
    date: todayIn(),
    amount: '',
    receiptFileId: null,
  })
  const [receipt, setReceipt] = useState<UploadedFile | null>(null)

  const pay = useMutation({
    mutationFn: async (json: PurchasePaymentInput) =>
      (await ok(client.api.purchases[':id'].payments.$post({ param: { id: po.id }, json }))).json(),
    onSuccess: async (next) => {
      await onChange(next)
      await queryClient.invalidateQueries({ queryKey: ['cash'] })
      await queryClient.invalidateQueries({ queryKey: ['projects'] })
      setOpen(false)
      setReceipt(null)
    },
  })
  const outstanding = Number(po.outstanding)

  const start = () => {
    setForm({
      accountId: usableAccounts[0]?.id ?? '',
      categoryId:
        outCategories.find((c) => c.name === 'Material')?.id ?? outCategories[0]?.id ?? '',
      date: todayIn(),
      amount: formatDecimalInput(po.outstanding),
      receiptFileId: null,
    })
    setOpen(true)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Pembayaran</CardTitle>
        {outstanding === 0 ? <Badge tone="ok">Lunas</Badge> : null}
      </CardHeader>
      <dl className="grid gap-1.5 px-5 py-4 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Total PO</dt>
          <dd className="tabular-nums">{formatRupiah(po.total)}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Sudah dibayar</dt>
          <dd className="tabular-nums">{formatRupiah(po.paid)}</dd>
        </div>
        <div className="flex justify-between gap-4 border-t border-divider pt-2 font-semibold">
          <dt>Sisa hutang</dt>
          <dd className="tabular-nums">{formatRupiah(po.outstanding)}</dd>
        </div>
      </dl>
      {po.payments.length > 0 ? (
        <ul className="divide-y divide-divider border-t border-divider text-sm">
          {po.payments.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
              <Link
                to="/kas/$id"
                params={{ id: p.id }}
                className="min-w-0 truncate text-foreground no-underline hover:underline"
              >
                {formatDate(p.date)}
                <span className="text-faint"> · {p.accountName}</span>
              </Link>
              <span className="whitespace-nowrap tabular-nums">{formatRupiah(p.amount)}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {canPay && outstanding > 0 && !open ? (
        <div className="border-t border-divider px-5 py-3">
          <Button size="sm" className="w-full" onClick={start}>
            <Wallet aria-hidden="true" />
            Catat pembayaran
          </Button>
        </div>
      ) : null}

      {open ? (
        <form
          noValidate
          className="grid gap-3 border-t border-divider p-5"
          onSubmit={(e) => {
            e.preventDefault()
            pay.mutate({ ...form, receiptFileId: receipt?.id ?? null })
          }}
        >
          <Field id="payAmount" label="Jumlah">
            <Input
              id="payAmount"
              inputMode="decimal"
              className="text-right tabular-nums"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
            />
          </Field>
          <Field id="payDate" label="Tanggal">
            <Input
              id="payDate"
              type="date"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
            />
          </Field>
          <Field id="payAccount" label="Dari akun">
            <Select
              id="payAccount"
              value={form.accountId}
              onChange={(e) => setForm({ ...form, accountId: e.target.value })}
            >
              {usableAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="payCategory" label="Kategori">
            <Select
              id="payCategory"
              value={form.categoryId}
              onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
            >
              {outCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-1.5">
            <span className="text-[13px] font-medium text-muted-foreground">Bukti transfer</span>
            <FileAttachment
              kind="receipt"
              value={receipt}
              onChange={setReceipt}
              emptyLabel="Lampirkan bukti"
            />
          </div>
          {pay.error ? (
            <p role="alert" className="text-sm text-err">
              {pay.error.message}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Batal
            </Button>
            <Button type="submit" variant="primary" disabled={pay.isPending}>
              {pay.isPending ? 'Menyimpan…' : 'Simpan'}
            </Button>
          </div>
          <p className="text-xs text-faint">
            Tercatat sebagai uang keluar di Kas
            {po.project ? ', biaya material proyek ini' : ''}.
          </p>
        </form>
      ) : null}
    </Card>
  )
}

function Info({ po }: { po: PurchaseDetail }) {
  const v = po.vendorSnapshot
  return (
    <Card>
      <CardHeader>
        <CardTitle>Vendor</CardTitle>
      </CardHeader>
      <div className="grid gap-1 px-5 pt-4 text-sm">
        <div className="font-medium">{v.name}</div>
        {v.contactName ? <div className="text-muted-foreground">{v.contactName}</div> : null}
        {v.phone ? <div className="text-muted-foreground tabular-nums">{v.phone}</div> : null}
        {v.address ? (
          <div className="whitespace-pre-line text-muted-foreground">{v.address}</div>
        ) : null}
      </div>
      <dl className="grid gap-2 p-5 text-sm">
        <InfoRow label="Tanggal PO">{formatDate(po.issueDate)}</InfoRow>
        {po.expectedDate ? (
          <InfoRow label="Dikirim paling lambat">{formatDate(po.expectedDate)}</InfoRow>
        ) : null}
        <InfoRow label="Proyek">
          {po.project ? (
            <Link
              to="/proyek/$id"
              params={{ id: po.project.id }}
              className="text-accent-foreground hover:underline"
            >
              {po.project.number} · {po.project.name}
            </Link>
          ) : (
            'Stok gudang'
          )}
        </InfoRow>
        {po.terms ? (
          <div className="grid gap-0.5">
            <dt className="text-[13px] text-faint">Ketentuan</dt>
            <dd className="whitespace-pre-line text-muted-foreground">{po.terms}</dd>
          </div>
        ) : null}
        {po.notes ? (
          <div className="grid gap-0.5">
            <dt className="text-[13px] text-faint">Catatan</dt>
            <dd className="whitespace-pre-line text-muted-foreground">{po.notes}</dd>
          </div>
        ) : null}
      </dl>
    </Card>
  )
}

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-[13px] text-faint">{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}
