import type { CashCategoryData, CashDirection } from '@fabrikasi/core/schemas'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Archive, ArchiveRestore, Check, Pencil, Plus, Trash2, X } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { CashTabs } from '@/components/cash-tabs'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { client, ok } from '@/lib/api'
import { cashCategoriesQuery } from '@/lib/cash'
import { requireCan } from '@/lib/me'

export const Route = createFileRoute('/_app/kas/kategori')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'cash.edit'),
  loader: ({ context }) => context.queryClient.ensureQueryData(cashCategoriesQuery),
  component: CategoriesPage,
})

type Category = ReturnType<typeof useCategories>[number]
const useCategories = () => useSuspenseQuery(cashCategoriesQuery).data

function useCategoryMutations() {
  const queryClient = useQueryClient()
  const onSuccess = () => queryClient.invalidateQueries({ queryKey: ['cash'] })
  const create = useMutation({
    mutationFn: async (json: CashCategoryData) =>
      (await ok(client.api.cash.categories.$post({ json }))).json(),
    onSuccess,
  })
  const update = useMutation({
    mutationFn: async ({ id, ...json }: CashCategoryData & { id: string }) =>
      (await ok(client.api.cash.categories[':id'].$put({ param: { id }, json }))).json(),
    onSuccess,
  })
  const remove = useMutation({
    mutationFn: async (id: string) =>
      (await ok(client.api.cash.categories[':id'].$delete({ param: { id } }))).json(),
    onSuccess,
  })
  return { create, update, remove }
}

function CategoriesPage() {
  const categories = useCategories()
  const mutations = useCategoryMutations()
  const error =
    mutations.create.error?.message ??
    mutations.update.error?.message ??
    mutations.remove.error?.message

  return (
    <>
      <PageHeader
        title="Kas & bank"
        description="Kategori dipakai untuk mengelompokkan pemasukan dan pengeluaran di laporan."
      />
      <CashTabs />
      {error ? (
        <p role="alert" className="mb-4 rounded-lg bg-err-bg px-4 py-3 text-sm text-err">
          {error}
        </p>
      ) : null}
      <div className="grid gap-5 lg:grid-cols-2">
        {(['out', 'in'] as const).map((direction) => (
          <CategoryList
            key={direction}
            direction={direction}
            categories={categories.filter((c) => c.direction === direction)}
            mutations={mutations}
          />
        ))}
      </div>
    </>
  )
}

function CategoryList({
  direction,
  categories,
  mutations,
}: {
  direction: CashDirection
  categories: Category[]
  mutations: ReturnType<typeof useCategoryMutations>
}) {
  const [name, setName] = useState('')
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null)
  const { create, update, remove } = mutations
  const pending = create.isPending || update.isPending || remove.isPending

  function add(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    create.mutate(
      { direction, name: name.trim(), archived: false },
      { onSuccess: () => setName('') },
    )
  }

  function rename(event: FormEvent, category: Category) {
    event.preventDefault()
    if (!editing?.name.trim()) return
    update.mutate(
      { id: category.id, direction, name: editing.name.trim(), archived: category.archived },
      { onSuccess: () => setEditing(null) },
    )
  }

  const title = direction === 'out' ? 'Uang keluar' : 'Uang masuk'
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <span className="text-[13px] text-muted-foreground">{categories.length} kategori</span>
      </CardHeader>
      <ul className="divide-y divide-divider">
        {categories.map((c) => (
          <li key={c.id} className="flex min-h-12 items-center gap-2 px-5 py-2">
            {editing?.id === c.id ? (
              <form onSubmit={(e) => rename(e, c)} className="flex flex-1 items-center gap-2">
                <Input
                  autoFocus
                  aria-label={`Nama baru ${c.name}`}
                  value={editing.name}
                  maxLength={60}
                  onChange={(e) => setEditing({ id: c.id, name: e.target.value })}
                  className="h-8"
                />
                <Button type="submit" size="icon" aria-label="Simpan nama" disabled={pending}>
                  <Check />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Batal"
                  onClick={() => setEditing(null)}
                >
                  <X />
                </Button>
              </form>
            ) : (
              <>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-sm">
                    <span className={c.archived ? 'text-faint line-through' : 'font-medium'}>
                      {c.name}
                    </span>
                    {c.archived ? <Badge>Diarsipkan</Badge> : null}
                  </span>
                  {c.transactions > 0 ? (
                    <Link
                      to="/kas"
                      search={{ kategori: c.id }}
                      className="text-xs text-faint hover:text-foreground hover:underline"
                    >
                      {c.transactions} transaksi
                    </Link>
                  ) : (
                    <span className="text-xs text-faint">Belum dipakai</span>
                  )}
                </span>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Ganti nama ${c.name}`}
                  title="Ganti nama"
                  onClick={() => setEditing({ id: c.id, name: c.name })}
                >
                  <Pencil />
                </Button>
                {c.transactions > 0 ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={c.archived ? `Pakai lagi ${c.name}` : `Arsipkan ${c.name}`}
                    title={c.archived ? 'Pakai lagi' : 'Arsipkan'}
                    disabled={pending}
                    onClick={() =>
                      update.mutate({ id: c.id, direction, name: c.name, archived: !c.archived })
                    }
                  >
                    {c.archived ? <ArchiveRestore /> : <Archive />}
                  </Button>
                ) : (
                  <Button
                    size="icon"
                    variant="danger"
                    aria-label={`Hapus ${c.name}`}
                    title="Hapus"
                    disabled={pending}
                    onClick={() => {
                      if (window.confirm(`Hapus kategori ${c.name}?`)) remove.mutate(c.id)
                    }}
                  >
                    <Trash2 />
                  </Button>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex gap-2 border-t border-divider bg-subtle/60 px-5 py-3">
        <Input
          aria-label={`Kategori ${title.toLowerCase()} baru`}
          placeholder="Kategori baru"
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          className="h-8"
        />
        <Button type="submit" size="sm" disabled={pending || !name.trim()}>
          <Plus aria-hidden="true" />
          Tambah
        </Button>
      </form>
    </Card>
  )
}
