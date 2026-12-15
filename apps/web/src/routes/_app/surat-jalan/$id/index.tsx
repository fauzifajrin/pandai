import { formatQty } from '@fabrikasi/core/money'
import { todayIn } from '@fabrikasi/core/numbering'
import type { DeliveryStatusChange } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { PackageCheck, Pencil, Trash2, Truck } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Breadcrumb } from '@/components/breadcrumb'
import { FileAttachment, type UploadedFile } from '@/components/file-upload'
import { Field } from '@/components/form-field'
import { PageHeader } from '@/components/page-header'
import { PdfLink } from '@/components/pdf-link'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { client, ok } from '@/lib/api'
import { type DeliveryDetail, deliveryQuery, deliveryStatusMeta } from '@/lib/handovers'
import { useCan } from '@/lib/me'
import { formatDate } from '@/lib/quotes'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/surat-jalan/$id/')({
  loader: ({ context: { queryClient }, params }) =>
    queryClient.ensureQueryData(deliveryQuery(params.id)),
  component: DeliveryDetailPage,
})

const th =
  'border-b border-divider px-3 py-2.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5'
const td = 'border-b border-divider px-3 py-3 align-top first:pl-5 last:pr-5'

function DeliveryDetailPage() {
  const { id } = Route.useParams()
  const { data: order } = useSuspenseQuery(deliveryQuery(id))
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const can = useCan()
  const canEdit = can('documents.edit')
  const status = deliveryStatusMeta(order.status)

  const update = async (next: DeliveryDetail) => {
    queryClient.setQueryData(deliveryQuery(id).queryKey, next)
    await queryClient.invalidateQueries({
      predicate: (q) => q.queryKey[0] === 'handovers' && q.queryKey[1] !== 'delivery',
    })
    // The project may have moved to the delivery stage.
    await queryClient.invalidateQueries({ queryKey: ['projects'] })
  }
  const setStatus = useMutation({
    mutationFn: async (json: DeliveryStatusChange) =>
      (await ok(client.api.deliveries[':id'].status.$post({ param: { id }, json }))).json(),
    onSuccess: update,
  })
  const remove = useMutation({
    mutationFn: async () => ok(client.api.deliveries[':id'].$delete({ param: { id } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['handovers'] })
      await navigate({ to: '/proyek/$id', params: { id: order.project.id } })
    },
  })
  const pending = setStatus.isPending || remove.isPending
  const error = setStatus.error?.message ?? remove.error?.message
  const open = order.status === 'draft' || order.status === 'sent'

  const actions: ReactNode[] = [<PdfLink key="pdf" href={`/api/deliveries/${id}/pdf`} />]
  if (canEdit && order.status === 'draft') {
    actions.push(
      <Button
        key="delete"
        variant="danger"
        disabled={pending}
        onClick={() => window.confirm('Hapus draft surat jalan ini?') && remove.mutate()}
      >
        <Trash2 aria-hidden="true" />
        Hapus
      </Button>,
    )
  }
  if (canEdit && order.status === 'sent') {
    actions.push(
      <Button
        key="cancel"
        variant="ghost"
        disabled={pending}
        onClick={() => {
          const reason = window.prompt('Batalkan surat jalan ini? Tulis alasannya (opsional).')
          if (reason !== null) setStatus.mutate({ action: 'cancel', reason })
        }}
      >
        Batalkan
      </Button>,
    )
  }
  if (canEdit && open) {
    actions.push(
      <Link key="edit" to="/surat-jalan/$id/edit" params={{ id }} className={buttonVariants()}>
        <Pencil aria-hidden="true" />
        Ubah
      </Link>,
    )
  }
  if (canEdit && order.status === 'draft') {
    actions.push(
      <Button
        key="send"
        variant="primary"
        disabled={pending}
        onClick={() => setStatus.mutate({ action: 'send' })}
      >
        <Truck aria-hidden="true" />
        Tandai dikirim
      </Button>,
    )
  }

  return (
    <>
      <Breadcrumb items={[{ label: 'Surat jalan', to: '/surat-jalan' }, { label: order.number }]} />
      <PageHeader
        title={order.number}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge tone={status.tone}>{status.label}</Badge>
            <span>
              {order.project.number} · {order.project.name}
            </span>
          </span>
        }
        actions={actions.length > 0 ? actions : undefined}
      />

      {error ? (
        <p role="alert" className="mb-4 rounded-lg bg-err-bg px-4 py-3 text-sm text-err">
          {error}
        </p>
      ) : null}
      {order.status === 'cancelled' ? (
        <p className="mb-4 rounded-lg bg-subtle px-4 py-3 text-sm text-muted-foreground">
          Surat jalan ini dibatalkan{order.cancelReason ? `: ${order.cancelReason}` : '.'}
        </p>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle>Barang dikirim</CardTitle>
              <span className="text-[13px] text-muted-foreground">{order.items.length} baris</span>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] border-collapse text-sm [&_tr:last-child_td]:border-0">
                <thead>
                  <tr>
                    <th scope="col" className={cn(th, 'w-10')}>
                      No
                    </th>
                    <th scope="col" className={th}>
                      Uraian
                    </th>
                    <th scope="col" className={cn(th, 'text-right')}>
                      Qty
                    </th>
                    <th scope="col" className={th}>
                      Keterangan
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {order.items.map((item, i) => (
                    <tr key={item.id}>
                      <td className={cn(td, 'text-faint tabular-nums')}>{i + 1}</td>
                      <td className={cn(td, 'font-medium')}>{item.description}</td>
                      <td className={cn(td, 'text-right whitespace-nowrap tabular-nums')}>
                        {formatQty(item.qty)} {item.unit}
                      </td>
                      <td className={cn(td, 'text-muted-foreground')}>{item.notes ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {order.notes ? (
              <div className="border-t border-divider px-5 py-4 text-sm">
                <div className="text-xs font-medium text-muted-foreground">Catatan</div>
                <p className="mt-1 whitespace-pre-line">{order.notes}</p>
              </div>
            ) : null}
          </Card>

          {order.status !== 'cancelled' ? (
            <Receipt
              key={[order.status, order.receivedBy, order.receivedDate, order.signedFile?.id].join(
                '|',
              )}
              order={order}
              canEdit={canEdit}
              pending={pending}
              onSave={(change) => setStatus.mutate({ action: 'deliver', ...change })}
            />
          ) : null}
        </div>

        <aside className="flex flex-col gap-5">
          <Card>
            <CardHeader>
              <CardTitle>Detail</CardTitle>
            </CardHeader>
            <dl className="grid gap-3 px-5 py-4 text-sm">
              <Item label="Kepada">
                <div className="font-medium text-foreground">{order.customer.name}</div>
                <div className="whitespace-pre-line">{order.shipTo}</div>
              </Item>
              {order.recipientName || order.recipientPhone ? (
                <Item label="Penerima">
                  {[order.recipientName, order.recipientPhone].filter(Boolean).join(' · ')}
                </Item>
              ) : null}
              <Item label="Tanggal kirim">{formatDate(order.date)}</Item>
              {order.vehicle ? <Item label="Kendaraan">{order.vehicle}</Item> : null}
              {order.driverName ? <Item label="Sopir">{order.driverName}</Item> : null}
              <Item label="Proyek">
                <Link
                  to="/proyek/$id"
                  params={{ id: order.project.id }}
                  className="font-medium text-accent-foreground tabular-nums hover:underline"
                >
                  {order.project.number}
                </Link>{' '}
                · {order.project.name}
              </Item>
            </dl>
          </Card>
        </aside>
      </div>
    </>
  )
}

/** Who signed for the goods, and the signed copy. Filled once the goods arrive. */
function Receipt({
  order,
  canEdit,
  pending,
  onSave,
}: {
  order: DeliveryDetail
  canEdit: boolean
  pending: boolean
  onSave: (change: {
    receivedBy: string
    receivedDate: string
    signedFileId: string | null
  }) => void
}) {
  const delivered = order.status === 'delivered'
  const [editing, setEditing] = useState(false)
  const [receivedBy, setReceivedBy] = useState(order.receivedBy ?? order.recipientName ?? '')
  const [receivedDate, setReceivedDate] = useState(order.receivedDate ?? todayIn())
  const [file, setFile] = useState<Pick<UploadedFile, 'id' | 'name'> | null>(order.signedFile)
  const [problem, setProblem] = useState<string | null>(null)

  if (delivered && !editing) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Diterima</CardTitle>
          {canEdit ? (
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
              Ubah
            </Button>
          ) : null}
        </CardHeader>
        <dl className="grid gap-3 px-5 py-4 text-sm sm:grid-cols-3">
          <Item label="Diterima oleh">{order.receivedBy}</Item>
          <Item label="Tanggal terima">
            {order.receivedDate ? formatDate(order.receivedDate) : '—'}
          </Item>
          <Item label="Surat jalan bertanda tangan">
            {order.signedFile ? (
              <a
                href={`/api/files/${order.signedFile.id}`}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-accent-foreground hover:underline"
              >
                {order.signedFile.name}
              </a>
            ) : (
              'Belum diunggah'
            )}
          </Item>
        </dl>
      </Card>
    )
  }
  if (!canEdit) {
    return (
      <Card className="px-5 py-4 text-sm text-muted-foreground">
        {order.status === 'sent' ? 'Barang dalam perjalanan.' : 'Barang belum dikirim.'}
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Konfirmasi diterima</CardTitle>
      </CardHeader>
      <form
        className="grid gap-4 p-5 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!receivedBy.trim()) {
            setProblem('Isi nama yang menerima barang')
            return
          }
          setProblem(null)
          onSave({ receivedBy: receivedBy.trim(), receivedDate, signedFileId: file?.id ?? null })
        }}
      >
        <Field id="receivedBy" label="Diterima oleh" error={problem ?? undefined}>
          <Input
            id="receivedBy"
            value={receivedBy}
            aria-invalid={!!problem}
            onChange={(e) => setReceivedBy(e.target.value)}
          />
        </Field>
        <Field id="receivedDate" label="Tanggal terima">
          <Input
            id="receivedDate"
            type="date"
            value={receivedDate}
            onChange={(e) => setReceivedDate(e.target.value)}
          />
        </Field>
        <div className="grid gap-1.5 sm:col-span-2">
          <span className="text-[13px] font-medium text-muted-foreground">
            Surat jalan bertanda tangan
          </span>
          <FileAttachment
            kind="signed_document"
            value={file}
            onChange={setFile}
            emptyLabel="Unggah foto atau scan"
          />
          <p className="text-[13px] text-faint">Bisa diunggah belakangan.</p>
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" variant="primary" disabled={pending}>
            <PackageCheck aria-hidden="true" />
            {delivered ? 'Simpan' : 'Konfirmasi diterima'}
          </Button>
          {delivered ? (
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Batal
            </Button>
          ) : null}
        </div>
      </form>
    </Card>
  )
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-faint">{label}</dt>
      <dd className="mt-0.5 text-muted-foreground">{children}</dd>
    </div>
  )
}
