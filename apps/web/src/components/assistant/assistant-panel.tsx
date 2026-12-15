import { useChat } from '@ai-sdk/react'
import { QUOTE_DRAFT_TOOL, type QuoteDraft, suggestedQuestions } from '@fabrikasi/core/assistant'
import { formatRupiah } from '@fabrikasi/core/money'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useRouterState } from '@tanstack/react-router'
import { DefaultChatTransport, type UIMessage } from 'ai'
import {
  ArrowRight,
  ArrowUp,
  BookOpen,
  Check,
  FileText,
  History,
  Loader2,
  Sparkles,
  Square,
  SquarePen,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react'
import { type FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'
import type { AssistantRequest } from '@/components/assistant/assistant-launcher'
import { Markdown } from '@/components/markdown'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  assistantQuery,
  chatErrorMessage,
  conversationsQuery,
  deleteAllConversations,
  deleteConversation,
  keepQuoteDraft,
  loadConversation,
  rateAnswer,
  toolLabel,
} from '@/lib/assistant'
import { authClient } from '@/lib/auth'
import { useCan } from '@/lib/me'
import { formatRelative } from '@/lib/quotes'
import { cn } from '@/lib/utils'

type Meta = { conversationId?: string; feedback?: 'up' | 'down' | null }
type ChatMessage = UIMessage<Meta>

/**
 * A chat on screen: its key for the chat hook, the stored chat it continues, what
 * it starts with, and a question to ask as soon as it opens.
 */
type Session = {
  key: string
  conversationId: string | null
  messages: ChatMessage[]
  question?: string
}
const fresh = (question?: string): Session => ({
  key: crypto.randomUUID(),
  conversationId: null,
  messages: [],
  question,
})

type StoredChat = Awaited<ReturnType<typeof loadConversation>>
const fromStored = (id: string, chat: StoredChat): ChatMessage[] =>
  chat.messages.map((m) => ({
    id: m.id,
    role: m.role,
    parts: m.parts as ChatMessage['parts'],
    metadata: { conversationId: id, feedback: m.feedback },
  }))

export default function AssistantPanel({
  hidden,
  onClose,
  request,
}: {
  /** Closed: kept but not shown, so the chat is still there when it opens again. */
  hidden: boolean
  onClose: () => void
  /** Asked right away in a new chat, e.g. from the help page. */
  request: AssistantRequest | null
}) {
  const { data: status } = useQuery(assistantQuery)
  const [session, setSession] = useState(() => fresh(request?.question))
  const [view, setView] = useState<'chat' | 'history'>('chat')

  // A question handed over later starts its own chat.
  const handled = useRef(request?.at)
  useEffect(() => {
    if (request && request.at !== handled.current) {
      handled.current = request.at
      setSession(fresh(request.question))
      setView('chat')
    }
  }, [request])

  if (!status) {
    return (
      <Frame hidden={hidden} onClose={onClose}>
        <div className="grid flex-1 place-items-center">
          <Loader2 className="size-5 animate-spin text-faint" aria-label="Memuat" />
        </div>
      </Frame>
    )
  }
  if (!status.enabled) {
    return (
      <Frame hidden={hidden} onClose={onClose}>
        <div className="grid flex-1 content-center gap-3 p-6 text-center text-sm">
          <Sparkles className="mx-auto size-8 text-primary" aria-hidden="true" />
          <p className="font-semibold">Asisten AI belum dinyalakan</p>
          {status.canManage ? (
            <>
              <p className="text-muted-foreground">
                Nyalakan dulu di Pengaturan. Di sana dijelaskan data apa saja yang dikirim ke
                penyedia AI.
              </p>
              <Link
                to="/pengaturan/asisten"
                onClick={onClose}
                className="mx-auto font-medium text-primary underline underline-offset-2"
              >
                Buka pengaturan asisten
              </Link>
            </>
          ) : (
            <p className="text-muted-foreground">
              Minta owner atau admin menyalakannya di Pengaturan → Asisten AI.
            </p>
          )}
        </div>
      </Frame>
    )
  }

  return (
    <Frame
      hidden={hidden}
      onClose={onClose}
      actions={
        <>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Riwayat chat"
            title="Riwayat chat"
            aria-pressed={view === 'history'}
            onClick={() => setView(view === 'history' ? 'chat' : 'history')}
          >
            <History />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Chat baru"
            title="Chat baru"
            onClick={() => {
              setSession(fresh())
              setView('chat')
            }}
          >
            <SquarePen />
          </Button>
        </>
      }
    >
      {view === 'history' ? (
        <HistoryList
          current={session.conversationId}
          onOpen={async (id) => {
            const chat = await loadConversation(id)
            setSession({ key: id, conversationId: id, messages: fromStored(id, chat) })
            setView('chat')
          }}
          onDeleted={(id) => {
            if (id === null || id === session.conversationId) setSession(fresh())
          }}
        />
      ) : (
        <Chat
          key={session.key}
          session={session}
          quotaLeft={status.quota.left}
          onConversation={(conversationId) => setSession((s) => ({ ...s, conversationId }))}
        />
      )}
    </Frame>
  )
}

function Frame({
  children,
  actions,
  hidden,
  onClose,
}: {
  children: React.ReactNode
  actions?: React.ReactNode
  hidden: boolean
  onClose: () => void
}) {
  const ref = useRef<HTMLElement>(null)
  // Opened again: back to the question box and the end of the chat.
  useEffect(() => {
    if (hidden) return
    const section = ref.current
    section?.querySelector<HTMLElement>('[data-chat-scroll]')?.scrollTo({ top: 1e9 })
    section?.querySelector<HTMLTextAreaElement>('textarea')?.focus()
  }, [hidden])
  return (
    // On a phone the panel covers the page, so following a link in it closes it;
    // links marked data-close-panel close it everywhere.
    // biome-ignore lint/a11y/useKeyWithClickEvents: links fire click on Enter too
    <section
      ref={ref}
      hidden={hidden}
      aria-label="Tanya asisten"
      onClick={(e) => {
        const link = (e.target as HTMLElement).closest('a[href^="/"]')
        if (!link) return
        if (
          link.hasAttribute('data-close-panel') ||
          !window.matchMedia('(min-width: 640px)').matches
        )
          onClose()
      }}
      className="fixed inset-0 z-40 flex flex-col bg-card sm:inset-auto sm:right-4 sm:bottom-4 sm:h-[min(640px,calc(100dvh-2rem))] sm:w-[400px] sm:rounded-xl sm:border sm:border-chrome sm:shadow-2xl"
    >
      <header className="flex items-center gap-2 border-b border-chrome px-3 py-2">
        <span className="grid size-8 place-items-center rounded-lg bg-accent text-primary">
          <Sparkles className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Tanya Asisten</h2>
          <p className="truncate text-xs text-faint">Cara pakai aplikasi & data usahamu</p>
        </div>
        {actions}
        <Button variant="ghost" size="icon" aria-label="Tutup" title="Tutup" onClick={onClose}>
          <X />
        </Button>
      </header>
      {children}
    </section>
  )
}

function HistoryList({
  current,
  onOpen,
  onDeleted,
}: {
  current: string | null
  onOpen: (id: string) => Promise<void>
  onDeleted: (id: string | null) => void
}) {
  const queryClient = useQueryClient()
  const { data, isPending } = useQuery(conversationsQuery)
  const [busy, setBusy] = useState<string | null>(null)
  const refresh = () => queryClient.invalidateQueries({ queryKey: conversationsQuery.queryKey })

  if (isPending) {
    return (
      <div className="grid flex-1 place-items-center">
        <Loader2 className="size-5 animate-spin text-faint" aria-label="Memuat" />
      </div>
    )
  }
  if (!data?.length) {
    return (
      <p className="flex-1 p-6 text-center text-sm text-muted-foreground">
        Belum ada riwayat chat. Chat disimpan 90 hari.
      </p>
    )
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ul className="min-h-0 flex-1 divide-y divide-chrome overflow-y-auto">
        {data.map((c) => (
          <li key={c.id} className="flex items-center gap-1 pr-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={async () => {
                setBusy(c.id)
                try {
                  await onOpen(c.id)
                } finally {
                  setBusy(null)
                }
              }}
              className={cn(
                'min-w-0 flex-1 px-4 py-3 text-left hover:bg-hover',
                c.id === current && 'bg-accent',
              )}
            >
              <span className="block truncate text-sm font-medium">{c.title}</span>
              <span className="text-xs text-faint">{formatRelative(c.updatedAt)}</span>
            </button>
            <Button
              variant="danger"
              size="icon"
              aria-label={`Hapus chat ${c.title}`}
              title="Hapus"
              onClick={async () => {
                await deleteConversation(c.id)
                onDeleted(c.id)
                await refresh()
              }}
            >
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
      <div className="border-t border-chrome p-3 text-center">
        <button
          type="button"
          className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
          onClick={async () => {
            if (!window.confirm('Hapus semua riwayat chatmu?')) return
            await deleteAllConversations()
            onDeleted(null)
            await refresh()
          }}
        >
          Hapus semua riwayat
        </button>
      </div>
    </div>
  )
}

function Chat({
  session,
  quotaLeft,
  onConversation,
}: {
  session: Session
  quotaLeft: number
  onConversation: (id: string) => void
}) {
  const queryClient = useQueryClient()
  const { data: auth } = authClient.useSession()
  const can = useCan()
  const path = useRouterState({ select: (s) => s.location.pathname })
  const pathRef = useRef(path)
  pathRef.current = path
  const conversationRef = useRef(session.conversationId)

  const transport = useMemo(
    () =>
      new DefaultChatTransport<ChatMessage>({
        api: '/api/assistant/chat',
        credentials: 'same-origin',
        prepareSendMessagesRequest: ({ messages }) => ({
          body: {
            conversationId: conversationRef.current,
            message: messages.at(-1),
            path: pathRef.current,
          },
        }),
      }),
    [],
  )
  const remember = (id: string | undefined) => {
    if (id && !conversationRef.current) {
      conversationRef.current = id
      onConversation(id)
    }
  }
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: assistantQuery.queryKey })
    void queryClient.invalidateQueries({ queryKey: conversationsQuery.queryKey })
  }
  /** The question whose answer was cut off by a dropped connection, and its chat. */
  const [cutOff, setCutOff] = useState<{ conversationId: string; questionId: string } | null>(null)
  const [gaveUp, setGaveUp] = useState(false)
  const { messages, setMessages, sendMessage, status, error, stop, clearError } =
    useChat<ChatMessage>({
      id: session.key,
      messages: session.messages,
      transport,
      onFinish: ({ message, messages: all, isDisconnect }) => {
        const id = message.metadata?.conversationId ?? conversationRef.current ?? undefined
        remember(id)
        const question = all.findLast((m) => m.role === 'user')
        if (isDisconnect && id && question) {
          setCutOff({ conversationId: id, questionId: question.id })
        }
        refresh()
      },
    })

  // A phone drops the connection when the browser goes to the background (the
  // answer can take a while), but the server finishes the answer and keeps it.
  // Fetch it from the stored chat instead of showing an error.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per cut-off answer
  useEffect(() => {
    if (!cutOff) return
    let stopped = false
    let checking = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = Date.now() + 120_000
    const check = async () => {
      if (stopped || checking) return
      checking = true
      clearTimeout(timer)
      try {
        const chat = await loadConversation(cutOff.conversationId)
        const at = chat.messages.findIndex((m) => m.id === cutOff.questionId)
        if (
          !stopped &&
          at >= 0 &&
          chat.messages.slice(at + 1).some((m) => m.role === 'assistant')
        ) {
          setMessages(fromStored(cutOff.conversationId, chat))
          clearError()
          setCutOff(null)
          refresh()
          return
        }
      } catch {
        // Still offline: try again.
      } finally {
        checking = false
      }
      if (stopped) return
      if (Date.now() > deadline) {
        setGaveUp(true)
        setCutOff(null)
        return
      }
      timer = setTimeout(check, 2500)
    }
    void check()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [cutOff])

  const busy = status === 'submitted' || status === 'streaming'
  const ask = (text: string) => {
    const q = text.trim()
    if (!q || busy) return
    clearError()
    setCutOff(null)
    setGaveUp(false)
    void sendMessage({ text: q })
  }
  // Between lookups the model is still working with nothing moving on screen:
  // no text being written and no lookup chip spinning.
  const lastPart = messages.at(-1)?.parts.at(-1) as { type: string; state?: string } | undefined
  const moving =
    (lastPart?.type === 'text' && lastPart.state === 'streaming') ||
    (lastPart?.type.startsWith('tool-') &&
      (lastPart.state === 'input-streaming' || lastPart.state === 'input-available'))
  const thinking = status === 'submitted' || (status === 'streaming' && !moving)

  // A question handed over by the help page is asked once, a moment after the
  // chat settles: asked during React's trial mount it would go to a chat hook
  // that is thrown away.
  const asked = useRef(false)
  useEffect(() => {
    const question = session.question
    if (!question || asked.current) return
    const timer = setTimeout(() => {
      asked.current = true
      ask(question)
    })
    return () => clearTimeout(timer)
  })

  const end = useRef<HTMLDivElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll on every new piece of the answer
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [messages, status])

  const firstName = auth?.user.name.split(' ')[0] ?? ''
  const suggestions = suggestedQuestions(path, can)

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4" aria-live="polite" data-chat-scroll>
        {messages.length === 0 ? (
          <div className="grid gap-4">
            <div className="grid gap-1">
              <p className="font-semibold">
                Halo{firstName ? `, ${firstName}` : ''}! Mau tanya apa?
              </p>
              <p className="text-sm text-muted-foreground">
                Tanya cara pakai aplikasi, atau soal data usahamu: tagihan, kas, proyek, stok.
                {can('quotes.edit')
                  ? ' Bisa juga minta dibuatkan draft penawaran, ceritakan saja pekerjaan dan harganya.'
                  : null}{' '}
                Tulis saja seperti chat biasa.
              </p>
            </div>
            <div className="grid gap-2">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => ask(s)}
                  className="rounded-lg border border-chrome px-3 py-2 text-left text-sm hover:border-primary hover:bg-accent"
                >
                  {s}
                </button>
              ))}
            </div>
            <Link
              to="/bantuan"
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              <BookOpen className="size-4" aria-hidden="true" />
              Baca panduan lengkap
            </Link>
          </div>
        ) : (
          <div className="grid gap-4">
            {messages.map((m, i) => (
              <Message
                key={m.id}
                message={m}
                conversationId={conversationRef.current}
                done={!((busy || error) && i === messages.length - 1)}
              />
            ))}
            {thinking || cutOff ? <Thinking /> : null}
          </div>
        )}
        {cutOff ? (
          <p className="mt-4 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
            Koneksi sempat terputus. Jawabannya sedang diambil lagi…
          </p>
        ) : error ? (
          <p role="alert" className="mt-4 rounded-lg bg-err-bg px-3 py-2 text-sm text-err">
            {gaveUp
              ? 'Koneksi terputus sebelum jawabannya selesai. Coba tanya lagi ya.'
              : chatErrorMessage(error)}
          </p>
        ) : null}
        <div ref={end} />
      </div>
      <Composer busy={busy} onAsk={ask} onStop={() => void stop()} quotaLeft={quotaLeft} />
    </>
  )
}

function Thinking() {
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
      Sedang mencari jawaban…
    </p>
  )
}

function Message({
  message,
  conversationId,
  done,
}: {
  message: ChatMessage
  conversationId: string | null
  done: boolean
}) {
  if (message.role === 'user') {
    const text = message.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')
    return (
      <p className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm whitespace-pre-line text-primary-foreground">
        {text}
      </p>
    )
  }
  const text = message.parts
    .map((p) => (p.type === 'text' ? p.text : ''))
    .join('\n\n')
    .trim()
  const lookups = message.parts.filter((p) => p.type.startsWith('tool-')) as ToolPart[]
  const drafts = lookups.flatMap((p) =>
    p.type === `tool-${QUOTE_DRAFT_TOOL}` && p.state === 'output-available' && p.output?.draft
      ? [{ id: p.toolCallId, draft: p.output.draft }]
      : [],
  )
  return (
    <div className="grid max-w-full gap-2">
      {lookups.length ? (
        <ul className="flex flex-wrap gap-1.5" aria-label="Data yang dicek">
          {lookups.map((p, i) => {
            const running = p.state === 'input-streaming' || p.state === 'input-available'
            return (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: lookups have no identity
                key={i}
                className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground"
              >
                {running ? (
                  <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                ) : (
                  <Check className="size-3" aria-hidden="true" />
                )}
                {p.type === `tool-${QUOTE_DRAFT_TOOL}`
                  ? running
                    ? 'Menyiapkan draft penawaran'
                    : 'Draft penawaran'
                  : `Cek ${toolLabel[p.type.slice(5)] ?? 'data'}`}
              </li>
            )
          })}
        </ul>
      ) : null}
      {text ? <Markdown text={text} /> : null}
      {drafts.map((d) => (
        <QuoteDraftCard key={d.id} id={d.id} draft={d.draft} />
      ))}
      {done && text && conversationId ? (
        <Feedback
          conversationId={conversationId}
          messageId={message.id}
          initial={message.metadata?.feedback ?? null}
        />
      ) : null}
    </div>
  )
}

type ToolPart = {
  type: string
  state: string
  toolCallId: string
  output?: { draft?: QuoteDraft }
}

/** A quote the assistant prepared: a glance at it, and the way into the quote form. */
function QuoteDraftCard({ id, draft }: { id: string; draft: QuoteDraft }) {
  // Kept as soon as it shows, so "open in new tab" (which fires no click) finds it too.
  useEffect(() => keepQuoteDraft(id, draft), [id, draft])
  const shown = draft.items.slice(0, 4)
  const more = draft.items.length - shown.length
  const unpriced = draft.items.filter((item) => item.unitPrice === '').length
  const customer = draft.newCustomerName
    ? `Pelanggan baru: ${draft.newCustomerName}`
    : (draft.customerName ?? 'Pelanggan belum dipilih')
  return (
    <div className="grid gap-2.5 rounded-xl border border-chrome bg-subtle p-3 text-sm">
      <div className="flex items-center gap-2">
        <FileText className="size-4 text-primary" aria-hidden="true" />
        <span className="font-semibold">Draft penawaran</span>
        <span className="ml-auto text-xs text-faint">Belum disimpan</span>
      </div>
      <div className="grid gap-0.5">
        <p className="font-medium">{draft.subject}</p>
        <p className="text-xs text-muted-foreground">{customer}</p>
      </div>
      <ul className="grid gap-1.5 border-y border-divider py-2">
        {shown.map((item, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: lines of a draft that never changes
          <li key={i} className="grid gap-0.5">
            <span className="line-clamp-2">{item.description}</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {item.qty} {item.unit} ×{' '}
              {item.unitPrice ? (
                `Rp ${item.unitPrice}`
              ) : (
                <span className="font-medium text-warn">harga belum diisi</span>
              )}
            </span>
          </li>
        ))}
        {more > 0 ? <li className="text-xs text-faint">+{more} item lagi</li> : null}
      </ul>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-muted-foreground">
          {unpriced ? 'Total sementara' : 'Total'}
          {draft.taxMode === 'none' ? '' : ' termasuk PPN'}
        </span>
        <span className="font-semibold tabular-nums">
          {unpriced === draft.items.length ? '–' : formatRupiah(draft.totals.total)}
        </span>
      </div>
      {unpriced ? (
        <p className="rounded-md bg-warn-bg px-2 py-1 text-xs text-warn">
          {unpriced} item belum ada harganya. Isi di form sebelum disimpan.
        </p>
      ) : null}
      <Link
        to="/penawaran/baru"
        search={{ draft: id }}
        // The panel would cover the form's buttons; reopening it continues this chat.
        data-close-panel
        onClick={() => keepQuoteDraft(id, draft)}
        className={buttonVariants({ variant: 'primary', size: 'sm' })}
      >
        Buka di form
        <ArrowRight />
      </Link>
    </div>
  )
}

function Feedback({
  conversationId,
  messageId,
  initial,
}: {
  conversationId: string
  messageId: string
  initial: 'up' | 'down' | null
}) {
  const [value, setValue] = useState(initial)
  const rate = async (next: 'up' | 'down') => {
    const v = value === next ? null : next
    setValue(v)
    await rateAnswer(conversationId, messageId, v).catch(() => setValue(value))
  }
  const tone = 'size-7 text-faint hover:text-foreground [&_svg]:size-3.5'
  return (
    <div className="flex items-center gap-0.5">
      <Button
        variant="ghost"
        size="icon"
        className={cn(tone, value === 'up' && 'text-primary')}
        aria-label="Jawaban membantu"
        title="Membantu"
        aria-pressed={value === 'up'}
        onClick={() => void rate('up')}
      >
        <ThumbsUp />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className={cn(tone, value === 'down' && 'text-err')}
        aria-label="Jawaban kurang tepat"
        title="Kurang tepat"
        aria-pressed={value === 'down'}
        onClick={() => void rate('down')}
      >
        <ThumbsDown />
      </Button>
    </div>
  )
}

function Composer({
  busy,
  onAsk,
  onStop,
  quotaLeft,
}: {
  busy: boolean
  onAsk: (text: string) => void
  onStop: () => void
  quotaLeft: number
}) {
  const [text, setText] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => input.current?.focus(), [])

  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    if (!text.trim() || busy) return
    onAsk(text)
    setText('')
  }
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e)
  }

  return (
    <form onSubmit={submit} className="border-t border-chrome p-3">
      <div className="flex items-end gap-2 rounded-xl border border-input bg-card px-3 py-2 focus-within:border-primary">
        <label htmlFor="assistant-question" className="sr-only">
          Pertanyaan
        </label>
        <textarea
          id="assistant-question"
          ref={input}
          rows={1}
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          placeholder="Tulis pertanyaanmu…"
          className="max-h-32 min-h-6 flex-1 resize-none bg-transparent text-sm outline-none [field-sizing:content] placeholder:text-faint"
        />
        {busy ? (
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label="Berhenti"
            title="Berhenti"
            onClick={onStop}
          >
            <Square className="fill-current" />
          </Button>
        ) : (
          <Button
            type="submit"
            variant="primary"
            size="icon"
            className="size-8 rounded-lg"
            aria-label="Kirim"
            title="Kirim"
            disabled={!text.trim()}
          >
            <ArrowUp />
          </Button>
        )}
      </div>
      <p className="mt-1.5 text-center text-[11px] text-faint">
        AI bisa keliru, cek lagi angka penting · Sisa {quotaLeft} pertanyaan bulan ini
      </p>
    </form>
  )
}
