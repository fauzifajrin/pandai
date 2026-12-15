import {
  aiProviderLabel,
  aiProviders,
  type ModelPrice,
  modelSpecPattern,
  parseModelSpec,
} from '@fabrikasi/core/assistant'
import { formatRupiah } from '@fabrikasi/core/money'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  type PlatformAssistant,
  platformAssistantQuery,
  savePlatformAssistant,
} from '@/lib/platform'
import { formatTimestamp } from '@/lib/quotes'

export const Route = createFileRoute('/admin/asisten')({
  loader: ({ context }) => context.queryClient.ensureQueryData(platformAssistantQuery),
  component: AssistantAdmin,
})

function AssistantAdmin() {
  const { data } = useSuspenseQuery(platformAssistantQuery)
  return (
    <>
      <PageHeader
        title="Asisten AI"
        description="Model yang menjawab, harga per model, dan pemakaian tiap tenant bulan ini."
      />
      <div className="grid gap-5">
        <ModelCard data={data} />
        <UsageCard data={data} />
      </div>
    </>
  )
}

type PriceRow = { key: number; model: string } & Record<keyof ModelPrice, string>
let nextRowKey = 0
const priceKeys: { key: keyof ModelPrice; label: string }[] = [
  { key: 'input', label: 'Input' },
  { key: 'output', label: 'Output' },
  { key: 'cacheRead', label: 'Baca cache' },
  { key: 'cacheWrite', label: 'Tulis cache' },
]

const toRow = (model: string, p: ModelPrice): PriceRow => ({
  key: nextRowKey++,
  model,
  input: String(p.input),
  output: String(p.output),
  cacheRead: String(p.cacheRead),
  cacheWrite: String(p.cacheWrite),
})

function ModelCard({ data }: { data: PlatformAssistant }) {
  const queryClient = useQueryClient()
  const [chatModel, setChatModel] = useState(data.config.chatModel)
  const [usdRate, setUsdRate] = useState(String(data.config.usdRate))
  const [rows, setRows] = useState<PriceRow[]>(() =>
    Object.entries(data.config.prices).map(([model, p]) => toRow(model, p)),
  )
  const [problem, setProblem] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: savePlatformAssistant,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: platformAssistantQuery.queryKey })
    },
  })

  const provider = parseModelSpec(chatModel)?.provider
  const keySet = provider ? data.keys[provider] : false
  const priced = rows.some((r) => r.model.trim() === chatModel.trim())

  const submit = () => {
    setProblem(null)
    const rate = Number(usdRate.replace(/\./g, '').replace(',', '.'))
    if (!modelSpecPattern.test(chatModel.trim()))
      return setProblem('Tulis model sebagai provider:model, misalnya anthropic:claude-opus-5-5.')
    if (!Number.isFinite(rate) || rate < 1000) return setProblem('Kurs USD tidak valid.')
    // Only prices that differ from the built-in list are saved.
    const prices: Record<string, ModelPrice> = {}
    for (const r of rows) {
      const model = r.model.trim()
      if (!model) continue
      if (!modelSpecPattern.test(model)) return setProblem(`Nama model "${model}" tidak valid.`)
      const p = Object.fromEntries(
        priceKeys.map(({ key }) => [key, Number(r[key].replace(',', '.'))]),
      ) as unknown as ModelPrice
      if (Object.values(p).some((v) => !Number.isFinite(v) || v < 0))
        return setProblem(`Harga untuk ${model} tidak valid.`)
      const builtIn = data.builtInPrices[model as keyof typeof data.builtInPrices] as
        | ModelPrice
        | undefined
      if (!builtIn || priceKeys.some(({ key }) => builtIn[key] !== p[key])) prices[model] = p
    }
    save.mutate({ chatModel: chatModel.trim(), prices, usdRate: rate })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Model jawaban</CardTitle>
        {data.config.updatedAt ? (
          <span className="text-xs text-faint">
            Diubah {formatTimestamp(data.config.updatedAt)}
          </span>
        ) : null}
      </CardHeader>
      <div className="grid gap-5 px-5 py-4 text-sm">
        <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_180px]">
          <div className="grid gap-1.5">
            <Label htmlFor="chat-model">Model (provider:model)</Label>
            <Input
              id="chat-model"
              list="chat-models"
              value={chatModel}
              onChange={(e) => setChatModel(e.target.value)}
              spellCheck={false}
            />
            <datalist id="chat-models">
              {rows.map((r) => (
                <option key={r.model} value={r.model} />
              ))}
            </datalist>
            <span className="text-xs text-muted-foreground">
              {provider ? aiProviderLabel[provider] : 'Provider tidak dikenal'} ·{' '}
              {keySet ? 'kunci API terpasang' : 'kunci API belum dipasang di server'}
              {priced ? '' : ' · belum ada harga, biaya tidak terhitung'}
            </span>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="usd-rate">Kurs USD (Rp)</Label>
            <Input
              id="usd-rate"
              inputMode="decimal"
              value={usdRate}
              onChange={(e) => setUsdRate(e.target.value)}
              className="tabular-nums"
            />
          </div>
        </div>

        <div className="grid gap-1.5">
          <span className="text-[13px] font-medium">Kunci API di server</span>
          <div className="flex flex-wrap gap-1.5">
            {aiProviders.map((p) => (
              <Badge key={p} tone={data.keys[p] ? 'ok' : 'neutral'}>
                {aiProviderLabel[p]}: {data.keys[p] ? 'ada' : 'belum'}
              </Badge>
            ))}
          </div>
          <span className="text-xs text-muted-foreground">
            Kunci dipasang lewat file .env server, bukan dari halaman ini.
          </span>
        </div>

        <div className="grid gap-2">
          <span className="text-[13px] font-medium">Harga per 1 juta token (USD)</span>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-[13px]">
              <thead className="text-muted-foreground">
                <tr>
                  <th className="py-1.5 pr-2 font-medium">Model</th>
                  {priceKeys.map((k) => (
                    <th key={k.key} className="w-24 px-1 py-1.5 font-medium">
                      {k.label}
                    </th>
                  ))}
                  <th className="w-9" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.key} className="border-t border-divider">
                    <td className="py-1.5 pr-2">
                      <Input
                        aria-label="Model"
                        value={r.model}
                        spellCheck={false}
                        onChange={(e) =>
                          setRows(
                            rows.map((x, j) => (j === i ? { ...x, model: e.target.value } : x)),
                          )
                        }
                      />
                    </td>
                    {priceKeys.map((k) => (
                      <td key={k.key} className="px-1 py-1.5">
                        <Input
                          aria-label={`${k.label} ${r.model}`}
                          inputMode="decimal"
                          value={r[k.key]}
                          className="tabular-nums"
                          onChange={(e) =>
                            setRows(
                              rows.map((x, j) => (j === i ? { ...x, [k.key]: e.target.value } : x)),
                            )
                          }
                        />
                      </td>
                    ))}
                    <td className="py-1.5 text-right">
                      <Button
                        variant="danger"
                        size="icon"
                        aria-label={`Hapus ${r.model}`}
                        onClick={() => setRows(rows.filter((_, j) => j !== i))}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <Button
              size="sm"
              onClick={() =>
                setRows([
                  ...rows,
                  { ...toRow('', { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }) },
                ])
              }
            >
              <Plus className="size-4" aria-hidden="true" />
              Tambah model
            </Button>
          </div>
          <span className="text-xs text-muted-foreground">
            Harga bawaan untuk model Claude sudah terisi. Model yang dihapus dari tabel tapi
            termasuk bawaan akan kembali ke harga bawaan.
          </span>
        </div>

        {problem || save.error ? (
          <p className="text-sm text-err">{problem ?? save.error?.message}</p>
        ) : null}
        {save.isSuccess && !problem ? <p className="text-sm text-ok">Tersimpan.</p> : null}
        <div>
          <Button variant="primary" onClick={submit} disabled={save.isPending}>
            {save.isPending ? 'Menyimpan…' : 'Simpan'}
          </Button>
        </div>
      </div>
    </Card>
  )
}

const tokens = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 })
const usdFormat = (digits: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: digits,
  })
const [usdCents, usdSmall] = [usdFormat(2), usdFormat(4)]
/** Dollars, with more decimals for the fractions of a cent one chat costs. */
const usd = { format: (v: number) => (v > 0 && v < 1 ? usdSmall : usdCents).format(v) }

function UsageCard({ data }: { data: PlatformAssistant }) {
  const total = data.usage.reduce(
    (t, r) => ({
      questions: t.questions + r.questions,
      costUsd: t.costUsd + r.costUsd,
      costIdr: t.costIdr + r.costIdr,
    }),
    { questions: 0, costUsd: 0, costIdr: 0 },
  )
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <CardTitle>Pemakaian bulan ini</CardTitle>
        <span className="text-[13px] text-muted-foreground tabular-nums">
          {total.questions} pertanyaan · {formatRupiah(total.costIdr)} ({usd.format(total.costUsd)})
        </span>
      </CardHeader>
      {data.usage.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-muted-foreground">
          Belum ada tenant yang bertanya bulan ini.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[13px]">
            <thead className="text-muted-foreground">
              <tr className="border-b border-divider">
                <th className="px-5 py-2 font-medium">Tenant</th>
                <th className="px-3 py-2 text-right font-medium">Pertanyaan</th>
                <th className="px-3 py-2 text-right font-medium">Token input</th>
                <th className="px-3 py-2 text-right font-medium">Dari cache</th>
                <th className="px-3 py-2 text-right font-medium">Token output</th>
                <th className="px-5 py-2 text-right font-medium">Biaya</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-divider tabular-nums">
              {data.usage.map((r) => (
                <tr key={r.tenantId}>
                  <td className="px-5 py-2 font-medium">{r.name}</td>
                  <td className="px-3 py-2 text-right">{r.questions}</td>
                  <td className="px-3 py-2 text-right">{tokens.format(r.inputTokens)}</td>
                  <td className="px-3 py-2 text-right">{tokens.format(r.cacheReadTokens)}</td>
                  <td className="px-3 py-2 text-right">{tokens.format(r.outputTokens)}</td>
                  <td className="px-5 py-2 text-right">
                    {formatRupiah(r.costIdr)}
                    <span className="block text-xs text-faint">{usd.format(r.costUsd)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}
