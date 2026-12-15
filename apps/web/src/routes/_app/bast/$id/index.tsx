import { bastOpening, bastStatement } from '@fabrikasi/core/handover'
import { formatLongDate } from '@fabrikasi/core/invoicing'
import type { BastStatusChange } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Pencil, PenLine, Trash2 } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Breadcrumb } from '@/components/breadcrumb'
import { FileAttachment, fileUrl, type UploadedFile } from '@/components/file-upload'
import { PageHeader } from '@/components/page-header'
import { PdfLink } from '@/components/pdf-link'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { client, ok } from '@/lib/api'
import { type BastDetail, bastQuery, bastStatusMeta } from '@/lib/handovers'
import { invoiceStatusMeta } from '@/lib/invoices'
import { useCan } from '@/lib/me'
import { formatDate } from '@/lib/quotes'

export const Route = createFileRoute('/_app/bast/$id/')({
  loader: ({ context: { queryClient }, params }) =>
    queryClient.ensureQueryData(bastQuery(params.id)),
  component: BastDetailPage,
})

function BastDetailPage() {
  const { id } = Route.useParams()
  const { data: bast } = useSuspenseQuery(bastQuery(id))
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const can = useCan()
  const canEdit = can('documents.edit')
  const status = bastStatusMeta(bast.status)

  const update = async (next: BastDetail) => {
    queryClient.setQueryData(bastQuery(id).queryKey, next)
    await queryClient.invalidateQueries({
      predicate: (q) => q.queryKey[0] === 'handovers' && q.queryKey[1] !== 'bast',
    })
    // Signing a 100% BAST completes the project; billing shows the termin as ready.
    await queryClient.invalidateQueries({ queryKey: ['projects'] })
    await queryClient.invalidateQueries({ queryKey: ['invoices'] })
  }
  const setStatus = useMutation({
    mutationFn: async (json: BastStatusChange) =>
      (await ok(client.api.basts[':id'].status.$post({ param: { id }, json }))).json(),
    onSuccess: update,
  })
  const remove = useMutation({
    mutationFn: async () => ok(client.api.basts[':id'].$delete({ param: { id } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['handovers'] })
      await navigate({ to: '/proyek/$id', params: { id: bast.project.id } })
    },
  })
  const pending = setStatus.isPending || remove.isPending
  const error = setStatus.error?.message ?? remove.error?.message

  const actions: ReactNode[] = [<PdfLink key="pdf" href={`/api/basts/${id}/pdf`} />]
  if (canEdit && bast.status === 'draft') {
    actions.push(
      <Button
        key="delete"
        variant="danger"
        disabled={pending}
        onClick={() => window.confirm('Hapus draft BAST ini?') && remove.mutate()}
      >
        <Trash2 aria-hidden="true" />
        Hapus
      </Button>,
      <Link key="edit" to="/bast/$id/edit" params={{ id }} className={buttonVariants()}>
        <Pencil aria-hidden="true" />
        Ubah
      </Link>,
    )
  }
  if (canEdit && bast.status === 'signed') {
    actions.push(
      <Button
        key="cancel"
        variant="ghost"
        disabled={pending}
        onClick={() => {
          const reason = window.prompt('Batalkan BAST ini? Tulis alasannya (opsional).')
          if (reason !== null) setStatus.mutate({ action: 'cancel', reason })
        }}
      >
        Batalkan
      </Button>,
    )
  }

  return (
    <>
      <Breadcrumb items={[{ label: 'BAST', to: '/bast' }, { label: bast.number }]} />
      <PageHeader
        title={bast.number}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge tone={status.tone}>{status.label}</Badge>
            <span>
              {bast.scopeOfWork} · {bast.progress}%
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
      {bast.status === 'cancelled' ? (
        <p className="mb-4 rounded-lg bg-subtle px-4 py-3 text-sm text-muted-foreground">
          BAST ini dibatalkan{bast.cancelReason ? `: ${bast.cancelReason}` : '.'}
        </p>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="min-w-0 px-5 py-6 text-sm leading-relaxed sm:px-8">
          <h2 className="text-center text-[15px] font-semibold tracking-wide underline underline-offset-4">
            BERITA ACARA SERAH TERIMA
          </h2>
          <dl className="mt-5 grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-x-3 gap-y-1">
            <dt className="text-muted-foreground">Proyek</dt>
            <dd>{bast.project.name}</dd>
            <dt className="text-muted-foreground">Pekerjaan</dt>
            <dd>{bast.scopeOfWork}</dd>
            <dt className="text-muted-foreground">Pelaksana</dt>
            <dd>{bast.party2Company}</dd>
            <dt className="text-muted-foreground">No. referensi</dt>
            <dd className="tabular-nums">{bast.reference || bast.number}</dd>
          </dl>
          <p className="mt-5">{bastOpening(bast.date)}, kami yang bertanda tangan di bawah ini:</p>
          <ol className="mt-3 grid gap-3 pl-1">
            <Party
              n={1}
              name={bast.party1Name}
              title={bast.party1Title}
              company={bast.party1Company}
              address={bast.party1Address}
              party="PIHAK PERTAMA"
            />
            <Party
              n={2}
              name={bast.party2Name}
              title={bast.party2Title}
              company={bast.party2Company}
              address={bast.party2Address}
              party="PIHAK KEDUA"
            />
          </ol>
          <p className="mt-4 text-justify">{bastStatement(bast)}</p>
          {bast.notes ? <p className="mt-3 whitespace-pre-line">{bast.notes}</p> : null}
          <p className="mt-3">
            Demikian Berita Acara ini dibuat untuk dapat dipergunakan sebagaimana mestinya.
          </p>
          <p className="mt-6 text-right">
            {bast.location}, {formatLongDate(bast.date)}
          </p>
          <div className="mt-4 grid grid-cols-2 gap-6 text-center">
            <Signature
              party="PIHAK PERTAMA"
              verb="Disetujui oleh,"
              company={bast.party1Company}
              name={bast.party1Name}
            />
            <Signature
              party="PIHAK KEDUA"
              verb="Dibuat oleh,"
              company={bast.party2Company}
              name={bast.party2Name}
            />
          </div>
        </Card>

        <aside className="flex flex-col gap-5">
          {bast.status !== 'cancelled' ? (
            <SignCard
              key={[bast.status, bast.signedFile?.id].join('|')}
              bast={bast}
              canEdit={canEdit}
              pending={pending}
              onSign={(signedFileId) => setStatus.mutate({ action: 'sign', signedFileId })}
            />
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Proyek</CardTitle>
            </CardHeader>
            <div className="px-5 py-4 text-sm text-muted-foreground">
              <Link
                to="/proyek/$id"
                params={{ id: bast.project.id }}
                className="font-medium text-accent-foreground tabular-nums hover:underline"
              >
                {bast.project.number}
              </Link>{' '}
              · {bast.project.name}
            </div>
          </Card>

          {bast.invoices.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Dilampirkan di invoice</CardTitle>
              </CardHeader>
              <ul className="divide-y divide-divider text-sm">
                {bast.invoices.map((inv) => {
                  const meta = invoiceStatusMeta(inv.status)
                  return (
                    <li key={inv.id} className="flex items-center justify-between gap-3 px-5 py-3">
                      {can('invoices.view') ? (
                        <Link
                          to="/invoice/$id"
                          params={{ id: inv.id }}
                          className="font-medium text-accent-foreground tabular-nums hover:underline"
                        >
                          {inv.number}
                        </Link>
                      ) : (
                        <span className="tabular-nums">{inv.number}</span>
                      )}
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </li>
                  )
                })}
              </ul>
            </Card>
          ) : null}
        </aside>
      </div>
    </>
  )
}

function Party({
  n,
  name,
  title,
  company,
  address,
  party,
}: {
  n: number
  name: string
  title: string | null
  company: string
  address: string
  party: string
}) {
  return (
    <li className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-1">
      <span>{n}.</span>
      <div>
        <div>
          <span className="font-medium">{name}</span>
          {title ? `, ${title}` : ''}
        </div>
        <div className="whitespace-pre-line text-muted-foreground">{address}</div>
        <div>
          Selaku wakil dari {company}, dalam hal ini disebut <strong>{party}</strong>.
        </div>
      </div>
    </li>
  )
}

function Signature({
  party,
  verb,
  company,
  name,
}: {
  party: string
  verb: string
  company: string
  name: string
}) {
  return (
    <div className="grid content-start gap-0.5">
      <div className="font-medium">{party}</div>
      <div className="text-muted-foreground">{verb}</div>
      <div className="text-muted-foreground">{company}</div>
      <div className="mt-14 font-semibold underline underline-offset-2">( {name} )</div>
    </div>
  )
}

function SignCard({
  bast,
  canEdit,
  pending,
  onSign,
}: {
  bast: BastDetail
  canEdit: boolean
  pending: boolean
  onSign: (signedFileId: string | null) => void
}) {
  const signed = bast.status === 'signed'
  const [file, setFile] = useState<Pick<UploadedFile, 'id' | 'name'> | null>(bast.signedFile)
  const changed = (file?.id ?? null) !== (bast.signedFile?.id ?? null)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tanda tangan</CardTitle>
      </CardHeader>
      <div className="grid gap-3 px-5 py-4 text-sm">
        {signed ? (
          <p className="text-muted-foreground">
            Ditandatangani
            {bast.signedAt ? ` ${formatDate(bast.signedAt.slice(0, 10))}` : ''}.
            {bast.progress === 100 ? ' Termin yang perlu BAST sudah bisa ditagih.' : ''}
          </p>
        ) : (
          <p className="text-muted-foreground">
            Cetak, minta tanda tangan kedua pihak, lalu tandai di sini. Setelah itu BAST bisa
            dilampirkan ke invoice termin.
          </p>
        )}
        {canEdit ? (
          <>
            <FileAttachment
              kind="signed_document"
              value={file}
              onChange={setFile}
              emptyLabel="Unggah scan bertanda tangan"
            />
            {!signed || changed ? (
              <Button
                variant={signed ? 'default' : 'primary'}
                className="justify-self-start"
                disabled={pending}
                onClick={() => onSign(file?.id ?? null)}
              >
                <PenLine aria-hidden="true" />
                {signed ? 'Simpan scan' : 'Tandai ditandatangani'}
              </Button>
            ) : null}
          </>
        ) : bast.signedFile ? (
          <a
            href={fileUrl(bast.signedFile.id)}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-accent-foreground hover:underline"
          >
            {bast.signedFile.name}
          </a>
        ) : null}
      </div>
    </Card>
  )
}
