import { useChat } from '@ai-sdk/react'
import { suggestedQuestions } from '@fabrikasi/core/assistant'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useRouterState } from '@tanstack/react-router'
import { DefaultChatTransport, type UIMessage } from 'ai'
import {
  ArrowUp,
  BookOpen,
  Check,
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
import { Markdown } from '@/components/markdown'
import { Button } from '@/components/ui/button'
import {
  assistantQuery,
  chatErrorMessage,
  conversationsQuery,
  deleteAllConversations,
  deleteConversation,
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

/** A chat on screen: its key for the chat hook, the stored chat it continues, and what it starts with. */
type Session = { key: string; conversationId: string | null; messages: ChatMessage[] }
const fresh = (): Session => ({ key: crypto.randomUUID(), conversationId: null, messages: [] })

export default function AssistantPanel({
  onClose,
  question,
}: {
  onClose: () => void
  /** Asked right away when the panel opens, e.g. from the help page. */
  question?: string
}) {
  const { data: status } = useQuery(assistantQuery)
  const [session, setSession] = useState(fresh)
  const [view, setView] = useState<'chat' | 'history'>('chat')

  if (!status) {
    return (
      <Frame onClose={onClose}>
        <div className="grid flex-1 place-items-center">
          <Loader2 className="size-5 animate-spin text-faint" aria-label="Memuat" />
        </div>
      </Frame>
    )
  }
  if (!status.enabled) {
    return (
      <Frame onClose={onClose}>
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
            setSession({
              key: id,
              conversationId: id,
              messages: chat.messages.map((m) => ({
                id: m.id,
                role: m.role,
                parts: m.parts as ChatMessage['parts'],
                metadata: { conversationId: id, feedback: m.feedback },
              })),
            })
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
          question={question}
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
  onClose,
}: {
  children: React.ReactNode
  actions?: React.ReactNode
  onClose: () => void
}) {
  return (
    // On a phone the panel covers the page, so following a link in it closes it.
    // biome-ignore lint/a11y/useKeyWithClickEvents: links fire click on Enter too
    <section
      aria-label="Tanya asisten"
      onClick={(e) => {
        const link = (e.target as HTMLElement).closest('a[href^="/"]')
        if (link && !window.matchMedia('(min-width: 640px)').matches) onClose()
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
              variant="ghost"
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
  question,
  quotaLeft,
  onConversation,
}: {
  session: Session
  question?: string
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
  const { messages, sendMessage, status, error, stop, clearError } = useChat<ChatMessage>({
    id: session.key,
    messages: session.messages,
    transport,
    onFinish: ({ message }) => {
      const id = message.metadata?.conversationId
      if (id && !conversationRef.current) {
        conversationRef.current = id
        onConversation(id)
      }
      void queryClient.invalidateQueries({ queryKey: assistantQuery.queryKey })
      void queryClient.invalidateQueries({ queryKey: conversationsQuery.queryKey })
    },
  })

  const busy = status === 'submitted' || status === 'streaming'
  const ask = (text: string) => {
    const q = text.trim()
    if (!q || busy) return
    clearError()
    void sendMessage({ text: q })
  }

  // A question handed over by the help page is asked once.
  const asked = useRef(false)
  useEffect(() => {
    if (question && !asked.current) {
      asked.current = true
      ask(question)
    }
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
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4" aria-live="polite">
        {messages.length === 0 ? (
          <div className="grid gap-4">
            <div className="grid gap-1">
              <p className="font-semibold">
                Halo{firstName ? `, ${firstName}` : ''}! Mau tanya apa?
              </p>
              <p className="text-sm text-muted-foreground">
                Tanya cara pakai aplikasi, atau soal data usahamu: tagihan, kas, proyek, stok. Tulis
                saja seperti chat biasa.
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
                done={!(busy && i === messages.length - 1)}
              />
            ))}
            {status === 'submitted' ? <Thinking /> : null}
          </div>
        )}
        {error ? (
          <p role="alert" className="mt-4 rounded-lg bg-err-bg px-3 py-2 text-sm text-err">
            {chatErrorMessage(error)}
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
  const lookups = message.parts.filter((p) => p.type.startsWith('tool-')) as {
    type: string
    state: string
  }[]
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
                Cek {toolLabel[p.type.slice(5)] ?? 'data'}
              </li>
            )
          })}
        </ul>
      ) : null}
      {text ? <Markdown text={text} /> : null}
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
