import { formatRupiah } from '@fabrikasi/core/money'
import { addons } from '@fabrikasi/core/plans'
import {
  type WebsiteContent,
  type WebsiteInput,
  type WebsiteProject,
  websiteInput,
} from '@fabrikasi/core/website'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ExternalLink, Globe, Plus } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { useBottomBar } from '@/components/assistant/assistant-launcher'
import { Field } from '@/components/form-field'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import {
  ChipsInput,
  LinesInput,
  ListEditor,
  PhotoList,
  PhotoSlot,
  VideoSlot,
} from '@/components/website-fields'
import { client, ok } from '@/lib/api'
import { requireCan, useCan } from '@/lib/me'
import { type SourceProject, websiteQuery, websiteSourcesQuery, websiteUrl } from '@/lib/website'

export const Route = createFileRoute('/_app/website/')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'settings.edit'),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(websiteQuery),
      context.queryClient.ensureQueryData(websiteSourcesQuery),
    ]),
  component: WebsitePage,
})

type Errors = Record<string, string>

function Section({
  title,
  description,
  children,
}: {
  title: string
  description?: ReactNode
  children: ReactNode
}) {
  return (
    <Card>
      <CardHeader className="block">
        <CardTitle>{title}</CardTitle>
        {description ? (
          <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>
        ) : null}
      </CardHeader>
      <div className="grid gap-4 p-5 [&>*]:min-w-0">{children}</div>
    </Card>
  )
}

const yearOf = (p: SourceProject) =>
  (p.targetDate ?? (p.statusChangedAt ? String(p.statusChangedAt) : '')).slice(0, 4)

const fromProject = (p: SourceProject): WebsiteProject => ({
  projectId: p.id,
  title: p.name.slice(0, 80),
  description: '',
  category: '',
  year: /^\d{4}$/.test(yearOf(p)) ? yearOf(p) : '',
  client: p.customerName.slice(0, 80),
  location: (p.location ?? '').slice(0, 80),
  scope: '',
  material: '',
  photoIds: p.photoIds.slice(0, 8),
})

const emptyProject = (): WebsiteProject => ({
  projectId: null,
  title: '',
  description: '',
  category: '',
  year: '',
  client: '',
  location: '',
  scope: '',
  material: '',
  photoIds: [],
})

function WebsitePage() {
  const { data: site } = useSuspenseQuery(websiteQuery)
  const { data: sources } = useSuspenseQuery(websiteSourcesQuery)
  const queryClient = useQueryClient()
  const can = useCan()
  const bottomBar = useBottomBar()
  const [draft, setDraft] = useState<WebsiteInput>({ slug: site.slug, content: site.content })
  const [errors, setErrors] = useState<Errors>({})
  const [notice, setNotice] = useState<string | null>(null)
  const savedJson = JSON.stringify({ slug: site.slug, content: site.content })
  const dirty = !site.saved || JSON.stringify(draft) !== savedJson
  const c = draft.content
  const set = (patch: Partial<WebsiteContent>) => {
    setNotice(null)
    setDraft((d) => ({ ...d, content: { ...d.content, ...patch } }))
  }
  const err = (path: string) => errors[path]

  const save = useMutation({
    mutationFn: async (json: WebsiteInput) => (await ok(client.api.website.$put({ json }))).json(),
    onSuccess: (saved) => {
      queryClient.setQueryData(websiteQuery.queryKey, { ...site, ...saved })
      setDraft({ slug: saved.slug, content: saved.content })
      setNotice('Website tersimpan.')
    },
  })
  const publish = useMutation({
    mutationFn: async (published: boolean) =>
      (await ok(client.api.website.publish.$post({ json: { published } }))).json(),
    onSuccess: (saved) => {
      queryClient.setQueryData(websiteQuery.queryKey, { ...site, ...saved })
      setNotice(
        saved.published ? 'Website sudah terbit.' : 'Website disembunyikan dari pengunjung.',
      )
    },
  })

  /** Checks the draft like the server will; returns it parsed, or shows the errors. */
  const validDraft = () => {
    const parsed = websiteInput.safeParse(draft)
    if (parsed.success) {
      setErrors({})
      return parsed.data
    }
    const next: Errors = {}
    for (const issue of parsed.error.issues) {
      const path = issue.path.join('.')
      next[path] ??= issue.message
    }
    setErrors(next)
    setNotice('Ada isian yang perlu diperbaiki.')
    requestAnimationFrame(() =>
      document.querySelector('[aria-invalid=true]')?.scrollIntoView({ block: 'center' }),
    )
    return null
  }
  const onSave = () => {
    const data = validDraft()
    if (data) save.mutate(data)
  }
  const onPublish = async (published: boolean) => {
    if (published && dirty) {
      const data = validDraft()
      if (!data) return
      await save.mutateAsync(data)
    }
    publish.mutate(published)
  }

  const live = site.published && site.addonActive
  const busy = save.isPending || publish.isPending
  const error = (save.error ?? publish.error)?.message
  const addable = sources.projects.filter((p) => !c.projects.some((x) => x.projectId === p.id))
  const [pick, setPick] = useState('')

  const text = (
    key: keyof WebsiteContent,
    label: string,
    props: { maxLength: number; placeholder?: string; hint?: ReactNode; className?: string },
  ) => (
    <Field
      id={`w-${key}`}
      label={label}
      hint={props.hint}
      error={err(`content.${key}`)}
      className={props.className}
    >
      <Input
        id={`w-${key}`}
        value={c[key] as string}
        maxLength={props.maxLength}
        placeholder={props.placeholder}
        aria-invalid={!!err(`content.${key}`)}
        onChange={(e) => set({ [key]: e.target.value } as Partial<WebsiteContent>)}
      />
    </Field>
  )
  const area = (
    key: keyof WebsiteContent,
    label: string,
    props: { maxLength: number; rows?: number; placeholder?: string; hint?: ReactNode },
  ) => (
    <Field id={`w-${key}`} label={label} hint={props.hint} error={err(`content.${key}`)}>
      <Textarea
        id={`w-${key}`}
        rows={props.rows ?? 3}
        value={c[key] as string}
        maxLength={props.maxLength}
        placeholder={props.placeholder}
        aria-invalid={!!err(`content.${key}`)}
        onChange={(e) => set({ [key]: e.target.value } as Partial<WebsiteContent>)}
      />
    </Field>
  )

  return (
    <div className="mx-auto max-w-[920px] pb-24">
      <PageHeader
        title="Website"
        description="Company profile dari data proyekmu: foto lapangan, layanan, dan form penawaran yang masuk ke Leads."
        actions={
          <>
            {site.saved ? (
              <a
                href={site.home && live ? '/' : `/w/${site.slug}`}
                target="_blank"
                rel="noopener"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-input bg-card px-3.5 text-sm font-medium shadow-btn hover:bg-background"
              >
                <ExternalLink className="size-4" aria-hidden="true" />
                {live ? 'Lihat website' : 'Pratinjau'}
              </a>
            ) : null}
            {site.published ? (
              <Button disabled={busy} onClick={() => onPublish(false)}>
                Sembunyikan
              </Button>
            ) : (
              <Button
                variant="primary"
                disabled={busy || !site.addonActive}
                onClick={() => onPublish(true)}
              >
                <Globe aria-hidden="true" />
                Terbitkan
              </Button>
            )}
          </>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-2 text-sm">
        {live ? (
          <Badge tone="ok">Terbit</Badge>
        ) : site.published ? (
          <Badge tone="warn">Offline · add-on tidak aktif</Badge>
        ) : (
          <Badge>Draf</Badge>
        )}
        {site.saved ? (
          <span className="text-muted-foreground">
            {live ? 'Bisa dibuka siapa saja di ' : 'Alamatnya nanti '}
            <span className="font-medium text-foreground">
              {site.home ? `${location.origin}/` : websiteUrl(site.slug)}
            </span>
            {site.home ? ' (halaman utama domain ini)' : null}
          </span>
        ) : (
          <span className="text-muted-foreground">
            Belum disimpan. Ini draf awal, ubah lalu simpan.
          </span>
        )}
      </div>

      {!site.addonActive ? (
        <p className="mb-6 rounded-lg bg-info-bg px-4 py-3 text-sm text-info">
          {addons.website.name} adalah add-on {formatRupiah(addons.website.monthlyPrice)}/bulan.
          Pratinjau tetap bisa dibuka; untuk menyimpan dan menerbitkan, aktifkan add-on.{' '}
          {can('billing.manage') ? (
            <Link to="/pengaturan/langganan" className="font-semibold underline underline-offset-2">
              Aktifkan di Langganan
            </Link>
          ) : (
            'Minta owner mengaktifkannya.'
          )}
        </p>
      ) : site.trial ? (
        <p className="mb-6 rounded-lg bg-info-bg px-4 py-3 text-sm text-info">
          Termasuk selama masa coba. Setelahnya website tetap online kalau add-on{' '}
          {addons.website.name} ({formatRupiah(addons.website.monthlyPrice)}/bulan) ikut dibayar.
        </p>
      ) : null}

      <fieldset disabled={!site.addonActive} className="grid min-w-0 grid-cols-1 gap-6">
        <Section
          title="Alamat & kontak"
          description={
            <>
              Nama, logo, alamat workshop, dan email diambil dari{' '}
              <Link
                to="/pengaturan"
                className="font-medium text-primary underline-offset-2 hover:underline"
              >
                Pengaturan → Profil perusahaan
              </Link>
              .
            </>
          }
        >
          <Field
            id="w-slug"
            label="Alamat website"
            hint="Huruf kecil, angka, dan tanda minus."
            error={err('slug')}
          >
            <div className="flex min-w-0 items-center rounded-lg border border-input bg-card focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15">
              <span
                className="max-w-[55%] min-w-0 shrink truncate pl-3 text-sm whitespace-nowrap text-faint"
                title={`${location.host}/w/`}
              >
                {location.host}/w/
              </span>
              <input
                id="w-slug"
                value={draft.slug}
                maxLength={40}
                aria-invalid={!!err('slug')}
                onChange={(e) => {
                  setNotice(null)
                  setDraft((d) => ({ ...d, slug: e.target.value.toLowerCase() }))
                }}
                className="h-9 min-w-0 flex-1 bg-transparent pr-3 text-sm outline-none"
              />
            </div>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
            {text('whatsapp', 'Nomor WhatsApp', {
              maxLength: 20,
              placeholder: '0812-3456-7890',
              hint: 'Tombol chat dan form penawaran membuka chat ke nomor ini.',
            })}
            {text('whatsappName', 'Nama yang membalas', {
              maxLength: 40,
              placeholder: 'mis. Pak Rudi',
            })}
          </div>
          <Field id="w-areas" label="Area survey & pemasangan" error={err('content.areas')}>
            <ChipsInput
              id="w-areas"
              value={c.areas}
              onChange={(areas) => set({ areas })}
              max={10}
              maxLength={30}
              placeholder="Ketik kota lalu Enter"
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
            {text('mapsQuery', 'Lokasi di Google Maps', {
              maxLength: 200,
              placeholder: 'Kosongkan untuk pakai alamat workshop',
            })}
            {text('replyNote', 'Keterangan balasan', {
              maxLength: 60,
              placeholder: 'Biasanya membalas di jam kerja',
            })}
          </div>
          {area('about', 'Tentang perusahaan (footer)', { maxLength: 300, rows: 2 })}
        </Section>

        <Section
          title="Bagian atas"
          description="Yang pertama dilihat pengunjung. Foto utama membesar memenuhi layar saat halaman digulir."
        >
          <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
            {text('city', 'Kota', { maxLength: 30, placeholder: 'Bekasi' })}
            {text('pill', 'Label singkat', {
              maxLength: 80,
              placeholder: 'Workshop fabrikasi baja & stainless',
            })}
          </div>
          {area('headline', 'Judul utama', {
            maxLength: 120,
            rows: 3,
            hint: 'Maksimal 3 baris. Baris ke-2 diberi warna aksen.',
          })}
          {area('subheadline', 'Kalimat pembuka', { maxLength: 400, rows: 3 })}
          <Field id="w-checks" label="Poin di bawah tombol" error={err('content.checks')}>
            <LinesInput
              id="w-checks"
              count={3}
              maxLength={60}
              value={c.checks}
              onChange={(checks) => set({ checks })}
              placeholders={[
                'Survey & ukur di lokasi',
                'Penawaran tertulis',
                'Serah terima dengan BAST',
              ]}
            />
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <PhotoSlot
              label="Foto utama"
              value={c.heroPhotoId}
              onChange={(heroPhotoId) => set({ heroPhotoId })}
              projects={sources.projects}
              hint="Foto tegak hasil pemasangan paling bagus. Tanpa foto, bagian atas hanya teks."
            />
            <VideoSlot value={c.heroVideoId} onChange={(heroVideoId) => set({ heroVideoId })} />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            {text('heroKicker', 'Keterangan foto: label', {
              maxLength: 40,
              placeholder: 'Proyek 2026',
            })}
            {text('heroCaption', 'Keterangan foto: judul', {
              maxLength: 80,
              placeholder: 'Tangga & railing pabrik',
            })}
            {text('heroPlace', 'Keterangan foto: lokasi', {
              maxLength: 60,
              placeholder: 'Cikarang, Jawa Barat',
            })}
          </div>
          {c.heroVideoId
            ? text('heroVideoLabel', 'Label video', { maxLength: 30, placeholder: 'Dari lapangan' })
            : null}
          <Field id="w-materials" label="Material yang dikerjakan" error={err('content.materials')}>
            <ChipsInput
              id="w-materials"
              value={c.materials}
              onChange={(materials) => set({ materials })}
              max={6}
              maxLength={24}
              placeholder="mis. SUS 304"
            />
          </Field>
          <Field
            id="w-clients"
            label="Klien (berjalan di bawah foto)"
            hint="Tulis hanya klien yang boleh disebut."
            error={err('content.clients')}
          >
            <ChipsInput
              id="w-clients"
              value={c.clients}
              onChange={(clients) => set({ clients })}
              max={16}
              maxLength={40}
              placeholder="Nama perusahaan klien"
            />
          </Field>
          {sources.clients.length > 0 ? (
            <div className="-mt-2 flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">
              Dari pelanggan proyek selesai:
              {sources.clients
                .filter((name) => !c.clients.includes(name.slice(0, 40)))
                .slice(0, 12)
                .map((name) => (
                  <button
                    key={name}
                    type="button"
                    disabled={c.clients.length >= 16}
                    onClick={() => set({ clients: [...c.clients, name.slice(0, 40)] })}
                    className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-dashed border-input px-2 hover:border-primary hover:text-foreground"
                  >
                    <Plus className="size-3" aria-hidden="true" />
                    {name}
                  </button>
                ))}
            </div>
          ) : null}
          <Field
            id="w-intro"
            label="Tiga kalimat di atas foto layar penuh"
            error={err('content.introLines')}
          >
            <LinesInput
              id="w-intro"
              count={3}
              maxLength={40}
              value={c.introLines}
              onChange={(introLines) => set({ introLines })}
              placeholders={[
                'Diukur di lokasi.',
                'Dibuat di workshop sendiri.',
                'Dipasang sampai serah terima.',
              ]}
            />
          </Field>
        </Section>

        <Section title="Layanan" description="Kartu layanan. Yang pertama tampil paling besar.">
          {text('servicesTitle', 'Judul', { maxLength: 100 })}
          {area('servicesIntro', 'Keterangan', { maxLength: 300, rows: 2 })}
          <ListEditor
            items={c.services}
            onChange={(services) => set({ services })}
            max={8}
            addLabel="Tambah layanan"
            title={(s) => s.title || 'Layanan baru'}
            make={() => ({ title: '', description: '', tags: [], photoId: null })}
            render={(s, update, i) => (
              <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                <div className="grid gap-3">
                  <Field
                    id={`w-svc-${i}`}
                    label="Nama layanan"
                    error={err(`content.services.${i}.title`)}
                  >
                    <Input
                      id={`w-svc-${i}`}
                      value={s.title}
                      maxLength={60}
                      aria-invalid={!!err(`content.services.${i}.title`)}
                      onChange={(e) => update({ ...s, title: e.target.value })}
                    />
                  </Field>
                  <Field id={`w-svc-${i}-d`} label="Keterangan">
                    <Textarea
                      id={`w-svc-${i}-d`}
                      rows={2}
                      value={s.description}
                      maxLength={240}
                      onChange={(e) => update({ ...s, description: e.target.value })}
                    />
                  </Field>
                  <Field id={`w-svc-${i}-t`} label="Label kecil">
                    <ChipsInput
                      id={`w-svc-${i}-t`}
                      value={s.tags}
                      onChange={(tags) => update({ ...s, tags })}
                      max={4}
                      maxLength={24}
                      placeholder="mis. SUS 304"
                    />
                  </Field>
                </div>
                <PhotoSlot
                  label="Foto"
                  value={s.photoId}
                  onChange={(photoId) => update({ ...s, photoId })}
                  projects={sources.projects}
                />
              </div>
            )}
          />
          {area('statement', 'Prinsip kerja (kalimat besar setelah layanan)', {
            maxLength: 400,
            rows: 3,
          })}
        </Section>

        <Section
          title="Proyek"
          description="Ambil dari proyek di aplikasi: nama, klien, lokasi, dan foto laporan lapangan langsung terisi. Proyek pertama jadi proyek unggulan."
        >
          <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
            {text('projectsTitle', 'Judul', { maxLength: 100 })}
            {text('projectsIntro', 'Keterangan', { maxLength: 300 })}
          </div>
          <div className="grid gap-2 rounded-lg border border-border p-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={c.showStats}
                onChange={(e) => set({ showStats: e.target.checked })}
                className="size-4 accent-[var(--color-primary)]"
              />
              Tampilkan angka dari aplikasi
            </label>
            <p className="text-[13px] text-muted-foreground">
              Sekarang: {sources.stats.finishedProjects} proyek selesai · {sources.stats.customers}{' '}
              pelanggan. Dihitung otomatis, angka 0 tidak ditampilkan.
            </p>
            <div className="max-w-[200px]">
              {text('foundedYear', 'Tahun berdiri (opsional)', {
                maxLength: 4,
                placeholder: '2012',
              })}
            </div>
          </div>
          {c.projects.length < 6 ? (
            <div className="flex flex-wrap items-end gap-2">
              <Field id="w-pick" label="Tambah dari proyek" className="min-w-0 flex-1">
                <Select id="w-pick" value={pick} onChange={(e) => setPick(e.target.value)}>
                  <option value="">Pilih proyek…</option>
                  {addable.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.number} · {p.name} — {p.customerName}
                      {p.finished ? ' (selesai)' : ''}
                      {p.photoIds.length ? ` · ${p.photoIds.length} foto` : ''}
                    </option>
                  ))}
                </Select>
              </Field>
              <Button
                disabled={!pick}
                onClick={() => {
                  const p = sources.projects.find((x) => x.id === pick)
                  if (p) set({ projects: [...c.projects, fromProject(p)] })
                  setPick('')
                }}
              >
                <Plus aria-hidden="true" />
                Tambah
              </Button>
            </div>
          ) : null}
          <ListEditor
            items={c.projects}
            onChange={(projects) => set({ projects })}
            max={6}
            addLabel="Tambah proyek manual"
            title={(p, i) => `${p.title || 'Proyek baru'}${i === 0 ? ' · unggulan' : ''}`}
            make={emptyProject}
            render={(p, update, i) => {
              const f = (key: keyof WebsiteProject, label: string, max: number, ph?: string) => (
                <Field
                  id={`w-p${i}-${key}`}
                  label={label}
                  error={err(`content.projects.${i}.${key}`)}
                >
                  <Input
                    id={`w-p${i}-${key}`}
                    value={p[key] as string}
                    maxLength={max}
                    placeholder={ph}
                    aria-invalid={!!err(`content.projects.${i}.${key}`)}
                    onChange={(e) => update({ ...p, [key]: e.target.value })}
                  />
                </Field>
              )
              return (
                <div className="grid gap-3">
                  <div className="grid gap-3 sm:grid-cols-[1fr_140px_100px]">
                    {f('title', 'Judul', 80)}
                    {f('category', 'Kategori', 30, 'Industri')}
                    {f('year', 'Tahun', 4)}
                  </div>
                  <Field id={`w-p${i}-desc`} label="Cerita singkat">
                    <Textarea
                      id={`w-p${i}-desc`}
                      rows={2}
                      value={p.description}
                      maxLength={400}
                      onChange={(e) => update({ ...p, description: e.target.value })}
                    />
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {f('client', 'Klien', 80)}
                    {f('location', 'Lokasi', 80)}
                    {f('scope', 'Lingkup', 120, 'Fabrikasi, pengecatan, pemasangan')}
                    {f('material', 'Material', 120)}
                  </div>
                  {p.client ? (
                    <p className="-mt-1 text-[13px] text-faint">
                      Nama klien tampil di website. Hapus kalau belum minta izin.
                    </p>
                  ) : null}
                  <div>
                    <p className="mb-1.5 text-[13px] font-medium text-muted-foreground">Foto</p>
                    <PhotoList
                      value={p.photoIds}
                      onChange={(photoIds) => update({ ...p, photoIds })}
                      max={8}
                      projects={sources.projects}
                      projectId={p.projectId}
                    />
                  </div>
                </div>
              )
            }}
          />
        </Section>

        <Section
          title="Contoh pekerjaan"
          description="Daftar pekerjaan dengan ukuran asli dari penawaranmu, mis. Railing SUS 304 — pipa 2&quot; t=1,2 mm."
        >
          <ListEditor
            items={c.specs}
            onChange={(specs) => set({ specs })}
            max={8}
            addLabel="Tambah contoh"
            title={(s) => s.title || 'Contoh baru'}
            make={() => ({ title: '', spec: '' })}
            render={(s, update, i) => (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field id={`w-spec-${i}`} label="Pekerjaan" error={err(`content.specs.${i}.title`)}>
                  <Input
                    id={`w-spec-${i}`}
                    value={s.title}
                    maxLength={60}
                    aria-invalid={!!err(`content.specs.${i}.title`)}
                    onChange={(e) => update({ ...s, title: e.target.value })}
                  />
                </Field>
                <Field id={`w-spec-${i}-s`} label="Ukuran / spesifikasi">
                  <Input
                    id={`w-spec-${i}-s`}
                    value={s.spec}
                    maxLength={60}
                    onChange={(e) => update({ ...s, spec: e.target.value })}
                  />
                </Field>
              </div>
            )}
          />
        </Section>

        <Section title="Pertanyaan umum" description="Pertanyaan yang sering masuk lewat WhatsApp.">
          <ListEditor
            items={c.faq}
            onChange={(faq) => set({ faq })}
            max={10}
            addLabel="Tambah pertanyaan"
            title={(q) => q.question || 'Pertanyaan baru'}
            make={() => ({ question: '', answer: '' })}
            render={(q, update, i) => (
              <div className="grid gap-3">
                <Field
                  id={`w-faq-${i}`}
                  label="Pertanyaan"
                  error={err(`content.faq.${i}.question`)}
                >
                  <Input
                    id={`w-faq-${i}`}
                    value={q.question}
                    maxLength={160}
                    aria-invalid={!!err(`content.faq.${i}.question`)}
                    onChange={(e) => update({ ...q, question: e.target.value })}
                  />
                </Field>
                <Field id={`w-faq-${i}-a`} label="Jawaban" error={err(`content.faq.${i}.answer`)}>
                  <Textarea
                    id={`w-faq-${i}-a`}
                    rows={3}
                    value={q.answer}
                    maxLength={800}
                    aria-invalid={!!err(`content.faq.${i}.answer`)}
                    onChange={(e) => update({ ...q, answer: e.target.value })}
                  />
                </Field>
              </div>
            )}
          />
        </Section>
      </fieldset>

      <div
        ref={bottomBar}
        className="fixed inset-x-0 bottom-0 z-20 border-t border-chrome bg-card/95 backdrop-blur md:left-[232px]"
      >
        <div className="mx-auto flex max-w-[920px] flex-wrap items-center justify-end gap-3 px-4 py-3">
          <p
            aria-live="polite"
            className={`mr-auto text-sm ${error || Object.keys(errors).length ? 'text-err' : 'text-ok'}`}
          >
            {error ?? notice ?? (dirty && site.saved ? 'Ada perubahan yang belum disimpan.' : '')}
          </p>
          {dirty && site.saved ? (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setDraft({ slug: site.slug, content: site.content })
                setErrors({})
                setNotice(null)
              }}
            >
              Batalkan
            </Button>
          ) : null}
          <Button variant="primary" disabled={!dirty || busy || !site.addonActive} onClick={onSave}>
            {save.isPending ? 'Menyimpan…' : 'Simpan'}
          </Button>
        </div>
      </div>
    </div>
  )
}
