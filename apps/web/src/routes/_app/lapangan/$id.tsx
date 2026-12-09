import { todayIn } from '@fabrikasi/core/numbering'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { FolderKanban, MapPin } from 'lucide-react'
import { Breadcrumb } from '@/components/breadcrumb'
import { ProgressBar, UpdateFeed, UpdateForm } from '@/components/field-updates'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { projectUpdatesQuery } from '@/lib/field'
import { requireCan, useCan } from '@/lib/me'
import { daysLate, projectQuery, projectStatusMeta } from '@/lib/projects'
import { formatDate } from '@/lib/quotes'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/lapangan/$id')({
  beforeLoad: ({ context }) => requireCan(context.queryClient, 'projects.view'),
  loader: ({ context: { queryClient }, params }) =>
    Promise.all([
      queryClient.ensureQueryData(projectQuery(params.id)),
      queryClient.ensureQueryData(projectUpdatesQuery(params.id)),
    ]),
  component: FieldProjectPage,
})

function FieldProjectPage() {
  const { id } = Route.useParams()
  const { data: project } = useSuspenseQuery(projectQuery(id))
  const { data: updates } = useSuspenseQuery(projectUpdatesQuery(id))
  const can = useCan()
  const canReport = can('projects.progress') && project.status !== 'cancelled'
  const meta = projectStatusMeta[project.status]
  const percent = updates.find((u) => u.percent !== null)?.percent ?? null
  const late = daysLate(project, todayIn())

  return (
    <>
      <Breadcrumb items={[{ label: 'Lapangan', to: '/lapangan' }, { label: project.number }]} />
      <PageHeader
        title={project.name}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge tone={meta.tone}>{meta.label}</Badge>
            <span className="tabular-nums">{project.number}</span>
            <span>{project.customer.name}</span>
          </span>
        }
        actions={
          <Link to="/proyek/$id" params={{ id }} className={buttonVariants({ variant: 'ghost' })}>
            <FolderKanban aria-hidden="true" />
            Buka proyek
          </Link>
        }
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-5">
          {canReport ? (
            <Card>
              <CardHeader>
                <CardTitle>Laporan hari ini</CardTitle>
              </CardHeader>
              <UpdateForm projectId={id} lastPercent={percent} />
            </Card>
          ) : null}

          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle>Riwayat laporan</CardTitle>
              <span className="text-[13px] text-muted-foreground">{updates.length} laporan</span>
            </CardHeader>
            {updates.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-muted-foreground">
                Belum ada laporan dari lapangan.
              </p>
            ) : (
              <UpdateFeed
                projectId={id}
                updates={updates}
                canReport={can('projects.progress')}
                canManage={can('projects.edit')}
              />
            )}
          </Card>
        </div>

        <aside className="order-first flex flex-col gap-5 lg:order-none">
          <Card>
            <div className="grid gap-3 p-5">
              <div className="flex items-baseline justify-between">
                <span className="text-[13px] font-medium text-muted-foreground">Progress</span>
                <span className="text-2xl font-semibold tabular-nums">
                  {percent === null ? '—' : `${percent}%`}
                </span>
              </div>
              <ProgressBar percent={percent} />
              <div className="grid gap-1.5 text-[13px] text-muted-foreground">
                {project.location ? (
                  <div className="flex gap-1.5">
                    <MapPin className="mt-0.5 size-3.5 flex-none" aria-hidden="true" />
                    <span className="whitespace-pre-line">{project.location}</span>
                  </div>
                ) : null}
                {project.targetDate ? (
                  <div className={cn(late > 0 && 'font-medium text-err')}>
                    Target selesai {formatDate(project.targetDate)}
                    {late > 0 ? ` · lewat ${late} hari` : ''}
                  </div>
                ) : null}
              </div>
            </div>
          </Card>
        </aside>
      </div>
    </>
  )
}
