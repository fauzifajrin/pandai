import { appGuide } from '@fabrikasi/core/guide'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { Search, Sparkles } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Markdown } from '@/components/markdown'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { assistantQuery, openAssistant } from '@/lib/assistant'

export const Route = createFileRoute('/_app/bantuan')({
  component: HelpPage,
})

type Section = { id: string; title: string; body: string }

/** The guide split at its "## " headings. */
function sections(text: string): Section[] {
  return text
    .split(/\n(?=## )/)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.startsWith('## '))
    .map((chunk, i) => {
      const [first = '', ...rest] = chunk.split('\n')
      const title = first.replace(/^##\s+/, '').trim()
      return { id: `bagian-${i + 1}`, title, body: rest.join('\n').trim() }
    })
}

/** "Invoice (/invoice)" → "Invoice". */
const shortTitle = (title: string) => title.replace(/\s*\(\/[^)]*\)\s*$/, '')

function HelpPage() {
  const all = useMemo(() => sections(appGuide), [])
  const [query, setQuery] = useState('')
  const { data: assistant } = useQuery(assistantQuery)
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const shown = words.length
    ? all.filter((s) => {
        const text = `${s.title}\n${s.body}`.toLowerCase()
        return words.every((w) => text.includes(w))
      })
    : all

  return (
    <>
      <PageHeader title="Bantuan" description="Panduan cara pakai Fabrikasi, per menu." />
      {assistant?.enabled && assistant.available ? (
        <Card className="mb-6 flex flex-wrap items-center gap-3 px-5 py-4">
          <Sparkles className="size-5 text-primary" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-sm">
            Lebih gampang tanya langsung? Asisten bisa menjawab cara pakai dan soal data usahamu.
          </p>
          <Button variant="primary" onClick={() => openAssistant(query.trim() || undefined)}>
            Tanya asisten
          </Button>
        </Card>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="Isi panduan" className="hidden lg:block">
          <ul className="sticky top-20 grid gap-0.5 text-sm">
            {all.map((s) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className="block rounded-md px-2.5 py-1.5 text-ink-2 no-underline hover:bg-hover hover:text-foreground"
                >
                  {shortTitle(s.title)}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="grid min-w-0 content-start gap-4">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari di panduan, misalnya: termin, saldo minus, undang karyawan"
              aria-label="Cari di panduan"
              className="pl-9"
            />
          </div>
          {shown.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Tidak ketemu di panduan.
              {assistant?.enabled && assistant.available ? ' Coba tanya asisten.' : ''}
            </p>
          ) : null}
          {shown.map((s) => (
            <Card key={s.id} id={s.id} className="scroll-mt-20 px-5 py-4">
              <h2 className="mb-2 text-base font-semibold">{shortTitle(s.title)}</h2>
              <Markdown text={s.body} />
            </Card>
          ))}
        </div>
      </div>
    </>
  )
}
