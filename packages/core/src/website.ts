// The tenant's company website (Website add-on): the editor's reads and writes,
// and what the public site shows, all from the app's own data.
import type { Db, Tx } from '@fabrikasi/db'
import { schema } from '@fabrikasi/db'
import { and, countDistinct, desc, eq, inArray, notInArray, sql } from 'drizzle-orm'
import { DomainError } from './errors'
import { createLead } from './leads'
import { notify } from './notifications'
import { currentOrganization, getTenantSettings } from './settings'
import {
  defaultWebsiteContent,
  suggestSlug,
  type WebsiteContent,
  type WebsiteInput,
  type WebsiteLeadInput,
  websiteContent,
  websiteFileIds,
  whatsappDigits,
} from './website-content'

const { customers, files, projectUpdatePhotos, projectUpdates, projects, websites } = schema

/** Files a website may show: its own uploads and photos from the field. Never receipts or POs. */
const showableKinds = ['website', 'attachment'] as const
const finished = ['completed', 'retention', 'closed'] as const

/** The tenant and whether its site is live, from the address. Runs before any tenant is known. */
export async function resolveWebsite(db: Db, slug: string) {
  const { rows } = await db.execute<{ tenant_id: string; published: boolean }>(
    sql`select tenant_id, published from resolve_website(${slug})`,
  )
  const row = rows[0]
  return row ? { tenantId: row.tenant_id, published: row.published } : null
}

/** Saved content, read leniently: fields added later fall back to the defaults. */
function readContent(raw: unknown, fallback: WebsiteContent): WebsiteContent {
  const merged = { ...fallback, ...(raw && typeof raw === 'object' ? raw : {}) }
  const parsed = websiteContent.safeParse(merged)
  return parsed.success ? parsed.data : fallback
}

async function draftDefaults(tx: Tx) {
  const s = await getTenantSettings(tx)
  const org = await currentOrganization(tx)
  return {
    org,
    settings: s,
    content: defaultWebsiteContent({
      city: s.documentCity,
      whatsapp: whatsappDigits(s.companyContact) ? s.companyContact : '',
    }),
  }
}

/** The saved website, or an unsaved first draft built from the company settings. */
export async function getWebsite(tx: Tx) {
  const { org, content: fallback } = await draftDefaults(tx)
  const [row] = await tx.select().from(websites).limit(1)
  if (!row) {
    return {
      saved: false,
      slug: suggestSlug(org.name),
      published: false,
      publishedAt: null,
      updatedAt: null,
      content: fallback,
    }
  }
  return {
    saved: true,
    slug: row.slug,
    published: row.published,
    publishedAt: row.publishedAt,
    updatedAt: row.updatedAt,
    content: readContent(row.content, fallback),
  }
}

/**
 * What the editor can pull from the app: projects with their field photos and
 * the customers they were for, and the counts the site can show.
 */
export async function websiteSources(tx: Tx) {
  const list = await tx
    .select({
      id: projects.id,
      number: projects.number,
      name: projects.name,
      location: projects.location,
      status: projects.status,
      startDate: projects.startDate,
      targetDate: projects.targetDate,
      statusChangedAt: projects.statusChangedAt,
      customerName: customers.name,
    })
    .from(projects)
    .innerJoin(customers, eq(customers.id, projects.customerId))
    .where(notInArray(projects.status, ['cancelled']))
    .orderBy(desc(projects.statusChangedAt))
    .limit(200)
  const photos = list.length
    ? await tx
        .select({
          projectId: projectUpdates.projectId,
          fileId: projectUpdatePhotos.fileId,
          date: projectUpdates.date,
        })
        .from(projectUpdatePhotos)
        .innerJoin(projectUpdates, eq(projectUpdates.id, projectUpdatePhotos.updateId))
        .where(
          inArray(
            projectUpdates.projectId,
            list.map((p) => p.id),
          ),
        )
        .orderBy(desc(projectUpdates.date), projectUpdatePhotos.position)
    : []
  const clients = await tx
    .selectDistinct({ name: customers.name })
    .from(customers)
    .innerJoin(projects, eq(projects.customerId, customers.id))
    .where(inArray(projects.status, [...finished]))
    .orderBy(customers.name)
    .limit(40)
  return {
    projects: list.map((p) => ({
      ...p,
      finished: (finished as readonly string[]).includes(p.status),
      photoIds: photos.filter((ph) => ph.projectId === p.id).map((ph) => ph.fileId),
    })),
    clients: clients.map((c) => c.name),
    stats: await websiteStats(tx),
  }
}

/** Real counts only: finished projects and the customers they were for. */
async function websiteStats(tx: Tx) {
  const [row] = await tx
    .select({
      projects: sql<number>`count(*)::int`,
      customers: countDistinct(projects.customerId),
    })
    .from(projects)
    .where(inArray(projects.status, [...finished]))
  return { finishedProjects: row?.projects ?? 0, customers: Number(row?.customers ?? 0) }
}

/** Refuses file ids that aren't this tenant's showable photos (or, for the video, an MP4). */
async function assertWebsiteFiles(tx: Tx, content: WebsiteContent) {
  const ids = [...websiteFileIds(content)]
  const found = ids.length
    ? await tx
        .select({ id: files.id, kind: files.kind, contentType: files.contentType })
        .from(files)
        .where(inArray(files.id, ids))
    : []
  const byId = new Map(found.map((f) => [f.id, f]))
  for (const id of ids) {
    const f = byId.get(id)
    const isVideo = id === content.heroVideoId
    const ok =
      f &&
      (showableKinds as readonly string[]).includes(f.kind) &&
      (isVideo ? f.contentType === 'video/mp4' : f.contentType.startsWith('image/'))
    if (!ok) {
      throw new DomainError(
        'invalid_input',
        isVideo
          ? 'Video tidak ditemukan atau bukan MP4. Unggah ulang videonya.'
          : 'Ada foto yang tidak ditemukan. Unggah ulang fotonya.',
      )
    }
  }
  const projectIds = [
    ...new Set(content.projects.map((p) => p.projectId).filter((id): id is string => !!id)),
  ]
  if (projectIds.length) {
    const rows = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(inArray(projects.id, projectIds))
    if (rows.length !== projectIds.length) {
      throw new DomainError('invalid_input', 'Proyek yang dipilih tidak ditemukan')
    }
  }
}

const isUniqueViolation = (err: unknown) =>
  typeof err === 'object' &&
  err !== null &&
  ((err as { code?: string }).code === '23505' ||
    (err as { cause?: { code?: string } }).cause?.code === '23505')

/** Saves the words, photos and address. Publishing is separate. */
export async function saveWebsite(tx: Tx, input: WebsiteInput) {
  await assertWebsiteFiles(tx, input.content)
  try {
    // A savepoint, so a taken address doesn't abort the request's transaction.
    await tx.transaction(async (sp) => {
      await sp
        .insert(websites)
        .values({ slug: input.slug, content: input.content })
        .onConflictDoUpdate({
          target: websites.tenantId,
          set: { slug: input.slug, content: input.content, updatedAt: new Date() },
        })
    })
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new DomainError('invalid_input', 'Alamat website ini sudah dipakai perusahaan lain')
    }
    throw err
  }
  return getWebsite(tx)
}

export async function setWebsitePublished(tx: Tx, published: boolean) {
  const [row] = await tx
    .update(websites)
    .set({ published, publishedAt: published ? new Date() : null, updatedAt: new Date() })
    .returning({ slug: websites.slug })
  if (!row) throw new DomainError('invalid_state', 'Simpan website dulu sebelum menerbitkan')
  return getWebsite(tx)
}

/** Everything the public page shows. Company details come from the settings. */
export async function publicWebsite(tx: Tx) {
  const site = await getWebsite(tx)
  const s = await getTenantSettings(tx)
  const org = await currentOrganization(tx)
  const ids = [...websiteFileIds(site.content)]
  const shown = ids.length
    ? await tx
        .select({ id: files.id, contentType: files.contentType })
        .from(files)
        .where(and(inArray(files.id, ids), inArray(files.kind, [...showableKinds])))
    : []
  return {
    ...site,
    company: {
      name: org.name,
      tagline: s.companyTagline,
      address: s.companyAddress,
      email: s.companyEmail,
      phone: s.companyContact,
      hasLogo: s.logoFileId !== null,
      logoFileId: s.logoFileId,
    },
    stats: site.content.showStats ? await websiteStats(tx) : null,
    /** Referenced files that still exist, with their type. */
    files: new Map(shown.map((f) => [f.id, f.contentType])),
  }
}

/** A file the public site may serve: one its content shows, or the logo. */
export async function websiteFile(tx: Tx, id: string) {
  const site = await getWebsite(tx)
  const s = await getTenantSettings(tx)
  const isLogo = id === s.logoFileId
  if (!isLogo && !websiteFileIds(site.content).has(id)) return null
  const [file] = await tx
    .select({
      name: files.name,
      kind: files.kind,
      contentType: files.contentType,
      storageKey: files.storageKey,
    })
    .from(files)
    .where(eq(files.id, id))
  if (!file) return null
  if (!isLogo && !(showableKinds as readonly string[]).includes(file.kind)) return null
  return file
}

/** A visitor's quote request: a new lead from the website, and a bell for the team. */
export async function submitWebsiteLead(tx: Tx, tenantId: string, input: WebsiteLeadInput) {
  const jobType = input.jobs.join(', ') || null
  const lead = await createLead(
    tx,
    {
      name: input.name,
      company: input.company || null,
      phone: input.phone,
      email: null,
      location: input.location || null,
      jobType,
      quantity: input.size || null,
      description: input.when ? `Target selesai: ${input.when}` : null,
      estimatedValue: null,
      source: 'website',
      followUpOn: null,
      assignedTo: null,
    },
    { tenantId, actor: { userId: null, name: 'Website' } },
  )
  await notify(tx, {
    kind: 'lead_received',
    title: `Permintaan penawaran dari website: ${input.name}`,
    body: [jobType, input.location].filter(Boolean).join(' · '),
    leadId: lead.id,
  })
  return { id: lead.id }
}
