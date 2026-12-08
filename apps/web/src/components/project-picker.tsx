import { useSuspenseQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Field } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Select } from '@/components/ui/select'
import { projectsQuery } from '@/lib/projects'

/** Asks which running project a new document is for. */
export function ProjectPicker({
  hint,
  onPick,
}: {
  hint: string
  onPick: (projectId: string) => void
}) {
  const { data: projects } = useSuspenseQuery(projectsQuery('active'))
  const [projectId, setProjectId] = useState('')
  if (projects.length === 0) {
    return (
      <Card className="p-6 text-sm text-muted-foreground">
        Belum ada proyek berjalan. Buat proyek dulu, lalu buat dokumennya dari halaman proyek.
      </Card>
    )
  }
  return (
    <Card className="max-w-xl">
      <form
        className="grid gap-4 p-5"
        onSubmit={(e) => {
          e.preventDefault()
          if (projectId) onPick(projectId)
        }}
      >
        <Field id="project" label="Proyek" hint={hint}>
          <Select id="project" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">Pilih proyek…</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.number} · {p.name} ({p.customerName})
              </option>
            ))}
          </Select>
        </Field>
        <Button
          type="submit"
          variant="primary"
          className="justify-self-start"
          disabled={!projectId}
        >
          Lanjut
        </Button>
      </form>
    </Card>
  )
}
