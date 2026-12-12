import { ASSISTANT_RETENTION_DAYS } from '@fabrikasi/core/assistant'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { assistantQuery, openAssistant, setAssistantEnabled } from '@/lib/assistant'
import { formatTimestamp } from '@/lib/quotes'

export const Route = createFileRoute('/_app/pengaturan/asisten')({
  loader: ({ context }) => context.queryClient.ensureQueryData(assistantQuery),
  component: AssistantSettings,
})

function AssistantSettings() {
  const { data } = useSuspenseQuery(assistantQuery)
  const queryClient = useQueryClient()
  const [agreed, setAgreed] = useState(false)
  const toggle = useMutation({
    mutationFn: setAssistantEnabled,
    onSuccess: async () => {
      setAgreed(false)
      await queryClient.invalidateQueries({ queryKey: assistantQuery.queryKey })
    },
  })
  const provider = data.providerLabel ?? 'penyedia AI'

  return (
    <div className="grid max-w-2xl gap-5">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" aria-hidden="true" />
            Asisten AI
          </CardTitle>
          <Badge tone={data.enabled ? 'ok' : 'neutral'}>{data.enabled ? 'Aktif' : 'Mati'}</Badge>
        </CardHeader>
        <div className="grid gap-4 px-5 py-4 text-sm">
          <p>
            Tombol <strong>Tanya</strong> di pojok kanan bawah membantu tim bertanya pakai bahasa
            sehari-hari: cara pakai aplikasi, atau soal data usaha seperti tagihan yang belum
            dibayar, pengeluaran bulan ini, dan proyek yang mendekati target.
          </p>
          <ul className="grid list-disc gap-1 pl-5 text-muted-foreground">
            <li>
              Asisten hanya membaca. Ia tidak bisa menyimpan, mengubah, mengirim atau menghapus apa
              pun. Ia bisa menyiapkan draft penawaran, tapi yang menyimpannya tetap orangnya,
              setelah dicek di form.
            </li>
            <li>
              Tiap orang hanya mendapat jawaban dari data yang boleh ia lihat sesuai perannya.
            </li>
            <li>
              Riwayat chat hanya bisa dilihat pemiliknya dan dihapus otomatis setelah{' '}
              {ASSISTANT_RETENTION_DAYS} hari tidak dipakai.
            </li>
            <li>
              Kuota bulan ini: {data.quota.used} dari {data.quota.limit} pertanyaan terpakai.
            </li>
          </ul>

          {!data.available ? (
            <p className="rounded-lg bg-warn-bg px-3 py-2 text-warn">
              {data.unavailableMessage ?? 'Asisten AI belum tersedia.'}
            </p>
          ) : data.enabled ? (
            <div className="grid gap-3">
              <p className="text-muted-foreground">
                Dinyalakan{data.enabledByName ? ` oleh ${data.enabledByName}` : ''}
                {data.enabledAt ? ` pada ${formatTimestamp(data.enabledAt)}` : ''}.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" onClick={() => openAssistant()}>
                  Coba tanya sekarang
                </Button>
                {data.canManage ? (
                  <Button disabled={toggle.isPending} onClick={() => toggle.mutate(false)}>
                    Matikan asisten
                  </Button>
                ) : null}
              </div>
            </div>
          ) : data.canManage ? (
            <div className="grid gap-3 rounded-lg border border-chrome p-4">
              <p className="font-medium">Sebelum menyalakan</p>
              <p className="text-muted-foreground">
                Untuk menjawab, pertanyaan tim beserta data yang dibutuhkan (misalnya daftar
                invoice, transaksi kas atau proyek yang ditanyakan), nama dan peran penanya, dan
                halaman yang sedang dibuka dikirim ke {provider}, penyedia AI yang dipakai
                Fabrikasi. Data itu dipakai hanya untuk menjawab, tidak untuk melatih model.
              </p>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-primary"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                />
                <span>
                  Saya setuju data usaha ini diproses oleh {provider} untuk menjawab pertanyaan.
                </span>
              </label>
              <div>
                <Button
                  variant="primary"
                  disabled={!agreed || toggle.isPending}
                  onClick={() => toggle.mutate(true)}
                >
                  Nyalakan asisten
                </Button>
              </div>
              {toggle.error ? <p className="text-err">{toggle.error.message}</p> : null}
            </div>
          ) : (
            <p className="text-muted-foreground">
              Asisten belum dinyalakan. Owner atau admin bisa menyalakannya di halaman ini.
            </p>
          )}
        </div>
      </Card>
      <p className="text-sm text-muted-foreground">
        Mau baca caranya sendiri? Buka{' '}
        <Link to="/bantuan" className="text-primary underline underline-offset-2">
          Panduan Fabrikasi
        </Link>
        .
      </p>
    </div>
  )
}
