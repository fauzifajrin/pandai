// Progress reports from the field: percent done, work done, problems and photos,
// sent by the mandor from a phone and shown on the project.
import type { Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { DomainError } from './errors'
import { notify } from './notifications'
import type { ProjectUpdateData } from './schemas'

const { customers, files, projectUpdatePhotos, projectUpdates, projects } = schema

type Actor = { userId: string; name: string }

const activeStatuses = ['preparation', 'fabrication', 'delivery'] as const

export async function listProjectUpdates(tx: Tx, projectId: string, { limit = 50 } = {}) {
  const updates = await tx
    .select()
    .from(projectUpdates)
    .where(eq(projectUpdates.projectId, projectId))
    .orderBy(desc(projectUpdates.date), desc(projectUpdates.createdAt))
    .limit(limit)
  const photos = updates.length
    ? await tx
        .select({
          updateId: projectUpdatePhotos.updateId,
          fileId: projectUpdatePhotos.fileId,
          name: files.name,
        })
        .from(projectUpdatePhotos)
        .innerJoin(files, eq(files.id, projectUpdatePhotos.fileId))
        .where(
          inArray(
            projectUpdatePhotos.updateId,
            updates.map((u) => u.id),
          ),
        )
        .orderBy(asc(projectUpdatePhotos.position))
    : []
  return updates.map((u) => ({
    ...u,
    photos: photos
      .filter((p) => p.updateId === u.id)
      .map(({ fileId, name }) => ({ id: fileId, name })),
  }))
}

/** Latest percent reported per project (the newest report that has one). */
export async function latestProgress(tx: Tx, projectIds: string[]) {
  if (projectIds.length === 0) return new Map<string, { percent: number; date: string }>()
  const rows = await tx
    .selectDistinctOn([projectUpdates.projectId], {
      projectId: projectUpdates.projectId,
      percent: projectUpdates.percent,
      date: projectUpdates.date,
    })
    .from(projectUpdates)
    .where(
      and(
        inArray(projectUpdates.projectId, projectIds),
        sql`${projectUpdates.percent} is not null`,
      ),
    )
    .orderBy(projectUpdates.projectId, desc(projectUpdates.date), desc(projectUpdates.createdAt))
  return new Map(rows.map((r) => [r.projectId, { percent: r.percent ?? 0, date: r.date }]))
}

/** Running jobs for the field page, with their last report. */
export async function fieldProjects(tx: Tx) {
  const rows = await tx
    .select({
      id: projects.id,
      number: projects.number,
      name: projects.name,
      status: projects.status,
      location: projects.location,
      targetDate: projects.targetDate,
      customerName: customers.name,
    })
    .from(projects)
    .innerJoin(customers, eq(customers.id, projects.customerId))
    .where(inArray(projects.status, [...activeStatuses]))
    .orderBy(asc(projects.targetDate), desc(projects.createdAt))
  const ids = rows.map((r) => r.id)
  const progress = await latestProgress(tx, ids)
  const last = ids.length
    ? await tx
        .selectDistinctOn([projectUpdates.projectId], {
          projectId: projectUpdates.projectId,
          date: projectUpdates.date,
          actorName: projectUpdates.actorName,
          issues: projectUpdates.issues,
        })
        .from(projectUpdates)
        .where(inArray(projectUpdates.projectId, ids))
        .orderBy(
          projectUpdates.projectId,
          desc(projectUpdates.date),
          desc(projectUpdates.createdAt),
        )
    : []
  return rows.map((r) => ({
    ...r,
    percent: progress.get(r.id)?.percent ?? null,
    lastUpdate: last.find((l) => l.projectId === r.id) ?? null,
  }))
}

async function assertPhotos(tx: Tx, ids: string[]) {
  if (ids.length === 0) return
  const unique = [...new Set(ids)]
  if (unique.length !== ids.length) throw new DomainError('invalid_input', 'Ada foto yang dobel')
  const found = await tx
    .select({ id: files.id, kind: files.kind, contentType: files.contentType })
    .from(files)
    .where(inArray(files.id, unique))
  if (found.length !== unique.length) {
    throw new DomainError('invalid_input', 'Foto tidak ditemukan. Unggah ulang fotonya.')
  }
  if (found.some((f) => f.kind !== 'attachment' || !f.contentType.startsWith('image/'))) {
    throw new DomainError('invalid_input', 'Lampiran progress harus berupa foto')
  }
  const [taken] = await tx
    .select({ id: projectUpdatePhotos.id })
    .from(projectUpdatePhotos)
    .where(inArray(projectUpdatePhotos.fileId, unique))
    .limit(1)
  if (taken) throw new DomainError('invalid_input', 'Foto ini sudah dipakai di laporan lain')
}

export async function createProjectUpdate(
  tx: Tx,
  projectId: string,
  data: ProjectUpdateData,
  actor: Actor,
) {
  const [project] = await tx
    .select({
      id: projects.id,
      number: projects.number,
      name: projects.name,
      status: projects.status,
    })
    .from(projects)
    .where(eq(projects.id, projectId))
  if (!project) throw new DomainError('not_found', 'Proyek tidak ditemukan')
  if (project.status === 'cancelled') {
    throw new DomainError('invalid_state', 'Proyek ini sudah dibatalkan')
  }
  await assertPhotos(tx, data.photoIds)
  const { photoIds, ...fields } = data
  const [row] = await tx
    .insert(projectUpdates)
    .values({ ...fields, projectId, userId: actor.userId, actorName: actor.name })
    .returning({ id: projectUpdates.id })
  if (!row) throw new Error('createProjectUpdate: insert returned no row')
  if (photoIds.length > 0) {
    await tx
      .insert(projectUpdatePhotos)
      .values(photoIds.map((fileId, position) => ({ updateId: row.id, fileId, position })))
  }
  if (data.issues) {
    await notify(tx, {
      kind: 'project_issue',
      title: `Kendala di ${project.number} · ${project.name}`,
      body: `${actor.name}: ${data.issues}`.slice(0, 500),
      projectId,
    })
  }
  return row
}

/** The author removes their own report; whoever edits projects removes any. */
export async function deleteProjectUpdate(
  tx: Tx,
  projectId: string,
  id: string,
  { userId, canManage }: { userId: string; canManage: boolean },
) {
  const [update] = await tx
    .select({ userId: projectUpdates.userId })
    .from(projectUpdates)
    .where(and(eq(projectUpdates.id, id), eq(projectUpdates.projectId, projectId)))
  if (!update) throw new DomainError('not_found', 'Laporan tidak ditemukan')
  if (!canManage && update.userId !== userId) {
    throw new DomainError('forbidden', 'Hanya pembuat laporan yang bisa menghapusnya')
  }
  await tx.delete(projectUpdates).where(eq(projectUpdates.id, id))
}
