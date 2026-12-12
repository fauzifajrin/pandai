import { useRouter } from '@tanstack/react-router'
import { Fragment, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * The little markdown the assistant and the guide write: headings, lists,
 * **bold** and links to pages in the app. Never HTML: everything else stays text,
 * and links leaving the app are shown as plain text.
 */
export function Markdown({ text, className }: { text: string; className?: string }) {
  const blocks = parse(text)
  return (
    <div className={cn('grid gap-2 text-sm leading-relaxed', className)}>
      {blocks.map((b, i) => {
        const key = `${b.kind}-${i}`
        if (b.kind === 'h2') {
          return (
            <h2 key={key} className="mt-3 text-base font-semibold first:mt-0">
              <Inline text={b.text} />
            </h2>
          )
        }
        if (b.kind === 'h3') {
          return (
            <h3 key={key} className="mt-2 font-semibold">
              <Inline text={b.text} />
            </h3>
          )
        }
        if (b.kind === 'ul' || b.kind === 'ol') {
          const List = b.kind
          return (
            <List
              key={key}
              className={cn('grid gap-1 pl-5', b.kind === 'ul' ? 'list-disc' : 'list-decimal')}
            >
              {b.items.map((item, j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: items have no identity
                <li key={j}>
                  <Inline text={item} />
                </li>
              ))}
            </List>
          )
        }
        return (
          <p key={key} className="whitespace-pre-line">
            <Inline text={'text' in b ? b.text : ''} />
          </p>
        )
      })}
    </div>
  )
}

type Block = { kind: 'p' | 'h2' | 'h3'; text: string } | { kind: 'ul' | 'ol'; items: string[] }

const bullet = /^\s*[-*•]\s+/
const numbered = /^\s*\d+[.)]\s+/

function parse(text: string): Block[] {
  const blocks: Block[] = []
  let paragraph: string[] = []
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: 'p', text: paragraph.join('\n') })
    paragraph = []
  }
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const last = blocks.at(-1)
    if (!line.trim()) {
      flush()
      continue
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line)
    if (heading) {
      flush()
      blocks.push({ kind: (heading[1]?.length ?? 2) <= 2 ? 'h2' : 'h3', text: heading[2] ?? '' })
      continue
    }
    const kind = bullet.test(line) ? 'ul' : numbered.test(line) ? 'ol' : null
    if (kind) {
      flush()
      const item = line.replace(kind === 'ul' ? bullet : numbered, '')
      if (last && last.kind === kind) last.items.push(item)
      else blocks.push({ kind, items: [item] })
      continue
    }
    // An indented line continues the list item above it.
    if (
      !paragraph.length &&
      last &&
      (last.kind === 'ul' || last.kind === 'ol') &&
      /^\s+/.test(line)
    ) {
      last.items[last.items.length - 1] += ` ${line.trim()}`
      continue
    }
    paragraph.push(line)
  }
  flush()
  return blocks
}

const inline = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g

/** A path inside this app: "/invoice/…", never "//other.site" or "https://…". */
const appPath = (href: string) => href.startsWith('/') && !href.startsWith('//')

function Inline({ text }: { text: string }) {
  const router = useRouter()
  const out: ReactNode[] = []
  let at = 0
  for (const m of text.matchAll(inline)) {
    if (m.index > at) out.push(text.slice(at, m.index))
    const [whole, bold, label, href] = m
    if (bold !== undefined) {
      out.push(<strong key={m.index}>{bold}</strong>)
    } else if (label !== undefined && href !== undefined && appPath(href)) {
      out.push(
        <a
          key={m.index}
          href={href}
          className="font-medium text-primary underline underline-offset-2 hover:text-primary-hover"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
            e.preventDefault()
            void router.navigate({ href })
          }}
        >
          {label}
        </a>,
      )
    } else {
      out.push(label ?? whole)
    }
    at = m.index + whole.length
  }
  if (at < text.length) out.push(text.slice(at))
  return <Fragment>{out}</Fragment>
}
