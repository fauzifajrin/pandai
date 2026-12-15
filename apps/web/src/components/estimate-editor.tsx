import {
  basesFor,
  type CostLine,
  type CostSection,
  type CostTotals,
  calculateEstimate,
  costSectionLabel,
  costSections,
  type JobKind,
  jobKindLabel,
  jobKinds,
  type LineBasis,
  type LineResult,
  lineBasisLabel,
  type MaterialCategory,
  materialCategories,
  materialCategoryLabel,
  priceUnitLabel,
  type RateSection,
  rateSections,
  roundingSteps,
} from '@fabrikasi/core/costing'
import {
  formatDecimalInput,
  formatQty,
  formatRupiah,
  isEqual,
  parseDecimalInput,
} from '@fabrikasi/core/money'
import {
  type EstimateData,
  type EstimateInput,
  type EstimateLineInput,
  estimateInput,
} from '@fabrikasi/core/schemas'
import { zodResolver } from '@hookform/resolvers/zod'
import { Plus, RefreshCw, Trash2 } from 'lucide-react'
import { type ReactNode, useMemo } from 'react'
import {
  type FieldPath,
  type UseFormReturn,
  useFieldArray,
  useForm,
  useWatch,
} from 'react-hook-form'
import { Field } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Textarea } from '@/components/ui/input'
import { FieldError } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import {
  type EstimateLine,
  type Material,
  materialSize,
  roundingLabel,
  type ServiceRate,
} from '@/lib/estimates'
import { cn } from '@/lib/utils'

type Form = UseFormReturn<EstimateInput, unknown, EstimateData>
type Customer = { id: string; name: string }

const num = (v: string | number | null | undefined) =>
  v === null || v === undefined ? '0' : (parseDecimalInput(v) ?? '0')

/** The same line the server prices, with sizes from today's catalog. */
function toCostLine(line: Partial<EstimateLineInput>, material: Material | undefined): CostLine {
  const form = material?.form ?? 'unit'
  const basis = (line.basis ?? 'unit') as LineBasis
  const cut = basis === 'kg' || basis === 'stock'
  return {
    section: (line.section ?? 'other') as CostSection,
    basis,
    form,
    weightPerUnit: material?.weightPerUnit,
    stockLength: material?.stockLength,
    sheetWidth: material?.sheetWidth,
    sheetLength: material?.sheetLength,
    length: cut ? num(line.length) : null,
    width: cut && form === 'sheet' ? num(line.width) : null,
    qty: num(line.qty),
    unitPrice: basis === 'percent' ? '0' : num(line.unitPrice),
    wastePercent: basis === 'percent' || basis === 'per_kg' ? '0' : num(line.wastePercent),
  }
}

const sectionOrder = (s: string | undefined) => costSections.indexOf(s as CostSection)

/** Lines sorted by section, keeping their order within a section, as they are shown. */
export function sortLines<T extends { section?: string }>(lines: T[]) {
  return lines
    .map((line, index) => ({ line, index }))
    .sort(
      (a, b) => sectionOrder(a.line.section) - sectionOrder(b.line.section) || a.index - b.index,
    )
}

const blankLine = (section: CostSection): EstimateLineInput => ({
  section,
  materialId: '',
  description: '',
  basis: section === 'labor' ? 'per_kg' : 'unit',
  length: '',
  width: '',
  qty: '1',
  unit: section === 'labor' ? 'kg' : section === 'transport' ? 'rit' : 'ls',
  unitPrice: '0',
  wastePercent: '0',
})

const sectionHint: Record<CostSection, string> = {
  material: 'Profil, plat, dan bahan utama. Pilih dari katalog untuk hitung berat dan batang.',
  consumable: 'Kawat las, gas, gerinda, cat — dalam % dari material atau per satuan.',
  labor: 'Upah per kg, per m², per hari-orang (HOK), atau borongan.',
  subcontract: 'Pekerjaan yang diserahkan ke pihak lain, misalnya galvanis atau machining.',
  transport: 'Pengiriman, sewa crane, atau alat berat.',
  other: 'Biaya lain yang langsung untuk pekerjaan ini.',
}

/** Sections that pick catalog items. */
const catalogSections: CostSection[] = ['material', 'consumable', 'other']

const isRateSection = (section: CostSection): section is RateSection =>
  (rateSections as readonly CostSection[]).includes(section)

/** The catalog rate a line was picked from: same section, name and basis. */
function rateOf(line: Partial<EstimateLineInput> | undefined, rates: ServiceRate[]) {
  if (!line) return undefined
  return rates.find(
    (r) => r.section === line.section && r.name === line.description && r.basis === line.basis,
  )
}

export function EstimateEditor({
  defaultValues,
  materials,
  rates,
  customers,
  snapshot,
  readOnly,
  pending,
  error,
  onSubmit,
  footer,
}: {
  defaultValues: EstimateInput
  materials: Material[]
  rates: ServiceRate[]
  customers: Customer[]
  /** The saved lines and totals, shown as they are when the version can't change. */
  snapshot: { lines: EstimateLine[]; totals: CostTotals } | null
  readOnly: boolean
  pending: boolean
  error?: string | null
  onSubmit: (data: EstimateData) => void
  /** Actions under the summary; told whether there are unsaved changes. */
  footer?: (state: { dirty: boolean }) => ReactNode
}) {
  const form: Form = useForm<EstimateInput, unknown, EstimateData>({
    resolver: zodResolver(estimateInput),
    defaultValues,
  })
  const { errors, isDirty } = form.formState
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'lines' })
  const values = useWatch({ control: form.control }) as Partial<EstimateInput>
  const byId = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials])

  const live = useMemo(() => {
    const lines = (values.lines ?? []).map((l) =>
      toCostLine(l ?? {}, l?.materialId ? byId.get(l.materialId) : undefined),
    )
    return calculateEstimate(lines, {
      overheadPercent: num(values.overheadPercent),
      markupPercent: num(values.markupPercent),
      roundingStep: Number(values.roundingStep) || 0,
    })
  }, [values, byId])
  const calc =
    readOnly && snapshot
      ? {
          lines: snapshot.lines.map(
            (l): LineResult => ({ weight: l.weight, stockCount: l.stockCount, amount: l.amount }),
          ),
          totals: snapshot.totals,
        }
      : live

  const order = sortLines(values.lines ?? [])
  const numberOf = new Map(order.map(({ index }, rank) => [index, rank + 1]))
  const unpriced = (values.lines ?? []).filter(
    (l) => l && l.basis !== 'percent' && isEqual(num(l.unitPrice), 0),
  ).length

  const submit = form.handleSubmit((data) =>
    onSubmit({ ...data, lines: sortLines(data.lines).map(({ line }) => line) }),
  )

  return (
    <form noValidate onSubmit={submit} className="grid grid-cols-1 gap-6">
      {error ? (
        <p role="alert" className="rounded-lg border border-err/20 bg-err-bg px-4 py-3 text-err">
          {error}
        </p>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <fieldset disabled={readOnly} className="grid min-w-0 gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Pekerjaan</CardTitle>
            </CardHeader>
            <div className="grid gap-4 p-5 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
              <Field id="name" label="Nama pekerjaan" error={errors.name?.message}>
                <Input id="name" aria-invalid={!!errors.name} {...form.register('name')} />
              </Field>
              <Field id="kind" label="Jenis">
                <Select id="kind" {...form.register('kind')}>
                  {jobKinds.map((k) => (
                    <option key={k} value={k}>
                      {jobKindLabel[k as JobKind]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="customerId" label="Customer" hint="Boleh dikosongkan dulu">
                <Select id="customerId" {...form.register('customerId')}>
                  <option value="">— Belum ditentukan —</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </Card>

          {costSections.map((section) => (
            <SectionCard
              key={section}
              section={section}
              form={form}
              rows={order
                .filter(({ line }) => line.section === section)
                .map(({ index }) => ({
                  index,
                  key: fields[index]?.id ?? String(index),
                  number: numberOf.get(index) ?? index + 1,
                }))}
              values={values}
              results={calc.lines}
              totals={calc.totals}
              byId={byId}
              materials={materials}
              rates={rates}
              snapshot={readOnly ? snapshot : null}
              readOnly={readOnly}
              onAdd={() => append(blankLine(section))}
              onRemove={remove}
            />
          ))}

          <Card>
            <CardHeader>
              <CardTitle>Catatan</CardTitle>
            </CardHeader>
            <div className="p-5">
              <Textarea
                aria-label="Catatan estimasi"
                rows={3}
                placeholder="Asumsi, sumber harga, atau hal yang perlu dicek lagi"
                {...form.register('notes')}
              />
            </div>
          </Card>
        </fieldset>

        <Summary
          form={form}
          totals={calc.totals}
          unpriced={unpriced}
          readOnly={readOnly}
          footer={
            readOnly ? (
              footer?.({ dirty: false })
            ) : (
              <>
                <Button
                  type="submit"
                  variant="primary"
                  className="w-full"
                  disabled={pending || (!isDirty && !error)}
                >
                  {pending ? 'Menyimpan…' : isDirty ? 'Simpan estimasi' : 'Tersimpan'}
                </Button>
                {footer?.({ dirty: isDirty })}
              </>
            )
          }
        />
      </div>
    </form>
  )
}

function SectionCard({
  section,
  form,
  rows,
  values,
  results,
  totals,
  byId,
  materials,
  rates,
  snapshot,
  readOnly,
  onAdd,
  onRemove,
}: {
  section: CostSection
  form: Form
  rows: { index: number; key: string; number: number }[]
  values: Partial<EstimateInput>
  results: LineResult[]
  totals: CostTotals
  byId: Map<string, Material>
  materials: Material[]
  rates: ServiceRate[]
  snapshot: { lines: EstimateLine[] } | null
  readOnly: boolean
  onAdd: () => void
  onRemove: (index: number) => void
}) {
  const subtotal = totals[sectionTotal[section]]
  // The catalog price a line would take today, when it differs from the line's.
  const catalogPrice = (index: number) => {
    const l = values.lines?.[index]
    const m = l?.materialId ? byId.get(l.materialId) : undefined
    const price =
      m && l?.basis === m.priceBasis ? m.price : l?.materialId ? undefined : rateOf(l, rates)?.price
    return price !== undefined && !isEqual(num(l?.unitPrice), price) ? price : undefined
  }
  const stale = rows.filter(({ index }) => catalogPrice(index) !== undefined)
  if (readOnly && rows.length === 0) return null

  const refreshPrices = () => {
    for (const { index } of stale) {
      const price = catalogPrice(index)
      if (price !== undefined) {
        form.setValue(`lines.${index}.unitPrice`, formatDecimalInput(price), {
          shouldDirty: true,
        })
      }
    }
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <div className="min-w-0">
          <CardTitle>{costSectionLabel[section]}</CardTitle>
          {readOnly ? null : (
            <p className="mt-0.5 text-[13px] text-faint">{sectionHint[section]}</p>
          )}
        </div>
        {!readOnly && stale.length > 0 ? (
          <Button size="sm" variant="ghost" onClick={refreshPrices}>
            <RefreshCw aria-hidden="true" />
            {stale.length} harga beda dengan katalog
          </Button>
        ) : null}
      </CardHeader>
      {rows.length ? (
        <ol className="divide-y divide-divider">
          {rows.map(({ index, key, number }) => (
            <LineRow
              key={key}
              index={index}
              number={number}
              form={form}
              line={values.lines?.[index] ?? {}}
              result={results[index]}
              totals={totals}
              byId={byId}
              materials={materials}
              rates={isRateSection(section) ? rates.filter((r) => r.section === section) : []}
              saved={snapshot?.lines[index]}
              catalog={catalogSections.includes(section)}
              readOnly={readOnly}
              onRemove={() => onRemove(index)}
            />
          ))}
        </ol>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-divider bg-subtle/60 px-5 py-2.5 text-sm">
        {readOnly ? (
          <span />
        ) : (
          <Button size="sm" variant="ghost" className="-ml-2" onClick={onAdd}>
            <Plus aria-hidden="true" />
            Tambah baris
          </Button>
        )}
        <span className="text-muted-foreground">
          {section === 'material' ? (
            <span className="mr-3 tabular-nums">{formatQty(totals.totalWeight)} kg</span>
          ) : null}
          Subtotal{' '}
          <span className="font-semibold text-foreground tabular-nums">
            {formatRupiah(subtotal)}
          </span>
        </span>
      </div>
    </Card>
  )
}

const sectionTotal: Record<CostSection, keyof CostTotals> = {
  material: 'materialCost',
  consumable: 'consumableCost',
  labor: 'laborCost',
  subcontract: 'subcontractCost',
  transport: 'transportCost',
  other: 'otherCost',
}

function LineRow({
  index,
  number,
  form,
  line,
  result,
  totals,
  byId,
  materials,
  rates,
  saved,
  catalog: materialPicker,
  readOnly,
  onRemove,
}: {
  index: number
  number: number
  form: Form
  line: Partial<EstimateLineInput>
  result: LineResult | undefined
  totals: CostTotals
  byId: Map<string, Material>
  materials: Material[]
  /** This section's rates, to pick from. */
  rates: ServiceRate[]
  saved: EstimateLine | undefined
  catalog: boolean
  readOnly: boolean
  onRemove: () => void
}) {
  const e = form.formState.errors.lines?.[index]
  const section = (line.section ?? 'other') as CostSection
  const material = line.materialId ? byId.get(line.materialId) : undefined
  const shape = saved?.form ?? material?.form ?? null
  const basis = (line.basis ?? 'unit') as LineBasis
  const bases = basesFor(section, shape)
  const cut = basis === 'kg' || basis === 'stock'
  const name = (field: string) => `lines.${index}.${field}` as FieldPath<EstimateInput>
  const decimal = (field: string) =>
    form.register(name(field), {
      onBlur: (ev: React.FocusEvent<HTMLInputElement>) => {
        const parsed = parseDecimalInput(ev.target.value)
        if (parsed !== null) form.setValue(name(field), formatDecimalInput(parsed))
      },
    })
  const set = (field: string, value: string) =>
    form.setValue(name(field), value, { shouldDirty: true })
  const label = (what: string) => `${what} baris ${number}`

  const pickMaterial = (id: string) => {
    const m = byId.get(id)
    if (!m) return
    const previous = material?.name
    if (!line.description || line.description === previous) set('description', m.name)
    const nextBasis: LineBasis = section === 'material' || m.form === 'unit' ? m.priceBasis : 'unit'
    set('basis', nextBasis)
    set('unitPrice', formatDecimalInput(m.price))
    set('unit', unitFor(nextBasis, m))
  }
  const ratePicker = !materialPicker && rates.length > 0
  const catalog = materialPicker || ratePicker
  const rate = ratePicker ? rateOf(line, rates) : undefined
  const pickRate = (id: string) => {
    const r = rates.find((x) => x.id === id)
    if (!r) return
    set('description', r.name)
    set('basis', r.basis)
    set('unit', r.basis === 'per_kg' ? 'kg' : r.unit)
    set('unitPrice', formatDecimalInput(r.price))
  }
  const pickBasis = (next: LineBasis) => {
    if (material && next === material.priceBasis)
      set('unitPrice', formatDecimalInput(material.price))
    if (next === 'percent') set('unit', '%')
    else if (next === 'per_kg') set('unit', 'kg')
    else set('unit', unitFor(next, material))
  }

  const sizeHint = saved ? materialSize(saved) : material ? materialSize(material) : ''
  const priceUnit =
    basis === 'kg' || basis === 'per_kg'
      ? 'kg'
      : basis === 'stock'
        ? shape === 'sheet'
          ? 'lembar'
          : 'batang'
        : line.unit || 'satuan'
  const outcome = [
    Number(result?.weight) > 0 ? `${formatQty(result?.weight ?? '0')} kg` : null,
    result?.stockCount ? `${result.stockCount} ${shape === 'sheet' ? 'lembar' : 'batang'}` : null,
    basis === 'percent' ? `dari material ${formatRupiah(totals.materialCost)}` : null,
    basis === 'per_kg' ? `× ${formatQty(totals.totalWeight)} kg` : null,
  ].filter(Boolean)
  const showWaste = (section === 'material' || section === 'consumable') && basis !== 'percent'
  const zeroPrice = basis !== 'percent' && isEqual(num(line.unitPrice), 0)

  return (
    <li className="grid gap-3 px-5 py-4">
      <div className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 sm:grid-cols-[1.5rem_minmax(0,16rem)_minmax(0,1fr)_7.5rem_auto]">
        <span className="pt-2 text-sm text-faint tabular-nums">{number}</span>
        {ratePicker ? (
          <div className="col-span-2 grid gap-1 sm:col-span-1">
            <RateSelect
              aria-label={label('Tarif')}
              rates={rates}
              value={rate?.id ?? ''}
              onChange={(ev) => pickRate(ev.target.value)}
            />
          </div>
        ) : null}
        {materialPicker ? (
          <div className="col-span-2 grid gap-1 sm:col-span-1">
            <MaterialSelect
              aria-label={label('Material')}
              materials={materials}
              section={section}
              aria-invalid={!!e?.materialId}
              {...form.register(name('materialId'), {
                onChange: (ev: React.ChangeEvent<HTMLSelectElement>) =>
                  pickMaterial(ev.target.value),
              })}
            />
            <FieldError>{e?.materialId?.message}</FieldError>
          </div>
        ) : null}
        <div
          className={cn(
            'grid gap-1',
            catalog ? 'col-span-2 col-start-2 sm:col-span-1 sm:col-start-auto' : 'sm:col-span-2',
          )}
        >
          <Input
            aria-label={label('Uraian')}
            placeholder={materialPicker ? 'Uraian, misal: Balok atap' : 'Uraian'}
            aria-invalid={!!e?.description}
            {...form.register(name('description'))}
          />
          <FieldError>{e?.description?.message}</FieldError>
        </div>
        <div
          className={cn(
            'row-start-1 hidden pt-2 text-right font-semibold tabular-nums sm:block',
            catalog ? 'sm:col-start-4' : 'sm:col-start-4',
          )}
        >
          {formatRupiah(result?.amount ?? '0')}
        </div>
        {readOnly ? null : (
          <Button
            variant="danger"
            size="icon"
            className="col-start-3 row-start-1 sm:col-start-5"
            aria-label={`Hapus baris ${number}`}
            onClick={onRemove}
          >
            <Trash2 />
          </Button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:ml-[2.25rem] sm:flex sm:flex-wrap sm:items-start">
        <div className="col-span-2 grid gap-1 sm:w-44">
          <Select
            aria-label={label('Dihitung')}
            aria-invalid={!!e?.basis}
            {...form.register(name('basis'), {
              onChange: (ev: React.ChangeEvent<HTMLSelectElement>) =>
                pickBasis(ev.target.value as LineBasis),
            })}
          >
            {(bases.includes(basis) ? bases : [...bases, basis]).map((b) => (
              <option key={b} value={b}>
                {lineBasisLabel[b]}
              </option>
            ))}
          </Select>
          <FieldError>{e?.basis?.message}</FieldError>
        </div>
        {cut ? (
          <>
            <Measure
              label="Panjang"
              suffix="m"
              aria-label={label('Panjang per potong')}
              error={e?.length?.message}
              {...decimal('length')}
            />
            {shape === 'sheet' ? (
              <Measure
                label="Lebar"
                suffix="m"
                aria-label={label('Lebar per potong')}
                error={e?.width?.message}
                {...decimal('width')}
              />
            ) : null}
          </>
        ) : null}
        {basis !== 'per_kg' ? (
          <Measure
            label={basis === 'percent' ? 'Persen' : cut ? 'Jumlah potong' : 'Qty'}
            suffix={basis === 'percent' ? '%' : cut ? 'pcs' : undefined}
            aria-label={label(basis === 'percent' ? 'Persen' : 'Qty')}
            error={e?.qty?.message}
            {...decimal('qty')}
          />
        ) : null}
        {basis === 'unit' ? (
          <div className="grid gap-1 sm:w-24">
            <span className="text-xs text-faint">Satuan</span>
            <Input
              aria-label={label('Satuan')}
              list="estimate-units"
              aria-invalid={!!e?.unit}
              {...form.register(name('unit'))}
            />
          </div>
        ) : null}
        {basis !== 'percent' ? (
          <Measure
            label={`Harga /${priceUnit}`}
            wide
            aria-label={label('Harga')}
            error={e?.unitPrice?.message}
            warn={zeroPrice}
            {...decimal('unitPrice')}
          />
        ) : null}
        {showWaste ? (
          <Measure
            label="Waste"
            suffix="%"
            aria-label={label('Waste')}
            error={e?.wastePercent?.message}
            {...decimal('wastePercent')}
          />
        ) : null}
      </div>
      <p className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-faint sm:ml-[2.25rem]">
        <span>
          {[sizeHint, ...outcome].filter(Boolean).join(' · ')}
          {material && !material.active ? ' · material nonaktif' : null}
          {zeroPrice ? <span className="text-warn"> · harga masih 0</span> : null}
        </span>
        <span className="font-semibold text-foreground tabular-nums sm:hidden">
          {formatRupiah(result?.amount ?? '0')}
        </span>
      </p>
    </li>
  )
}

function unitFor(basis: LineBasis, m: Material | undefined) {
  if (!m) return 'ls'
  if (basis === 'kg' || basis === 'stock') return 'pcs'
  if (m.form === 'length') return 'batang'
  if (m.form === 'sheet') return 'lembar'
  return m.unit
}

function Measure({
  label,
  suffix,
  error,
  wide,
  warn,
  ...props
}: React.ComponentProps<'input'> & {
  label: string
  suffix?: string
  error?: string
  wide?: boolean
  warn?: boolean
}) {
  return (
    <div className={cn('grid gap-1', wide ? 'sm:w-36' : 'sm:w-24')}>
      <span className="text-xs text-faint">{label}</span>
      <div className="relative">
        <Input
          inputMode="decimal"
          className={cn(
            'text-right tabular-nums',
            suffix ? 'pr-9' : '',
            warn ? 'border-warn/50' : '',
          )}
          aria-invalid={!!error}
          {...props}
        />
        {suffix ? (
          <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-faint">
            {suffix}
          </span>
        ) : null}
      </div>
      <FieldError>{error}</FieldError>
    </div>
  )
}

function RateSelect({
  rates,
  ...props
}: React.ComponentProps<'select'> & { rates: ServiceRate[] }) {
  return (
    <Select {...props}>
      <option value="">— Tanpa tarif —</option>
      {rates
        .filter((r) => r.active || r.id === props.value)
        .map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
            {isEqual(r.price, 0)
              ? ' (belum ada harga)'
              : ` · ${formatRupiah(r.price)}/${r.basis === 'per_kg' ? 'kg' : r.unit}`}
          </option>
        ))}
    </Select>
  )
}

function MaterialSelect({
  materials,
  section,
  ...props
}: React.ComponentProps<'select'> & { materials: Material[]; section: CostSection }) {
  const groups = materialCategories
    .map((c) => ({
      category: c,
      items: materials.filter((m) => m.category === c && m.active),
    }))
    .filter((g) => g.items.length > 0)
  // Consumables first where they are what's usually picked.
  const first: MaterialCategory[] = section === 'consumable' ? ['consumable'] : []
  groups.sort((a, b) => Number(first.includes(b.category)) - Number(first.includes(a.category)))
  return (
    <Select {...props}>
      <option value="">— Tanpa katalog —</option>
      {groups.map((g) => (
        <optgroup key={g.category} label={materialCategoryLabel[g.category]}>
          {g.items.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
              {isEqual(m.price, 0)
                ? ' (belum ada harga)'
                : ` · ${formatRupiah(m.price)}/${priceUnitLabel(m)}`}
            </option>
          ))}
        </optgroup>
      ))}
      {materials
        .filter((m) => !m.active)
        .map((m) => (
          <option key={m.id} value={m.id} hidden>
            {m.name} (nonaktif)
          </option>
        ))}
    </Select>
  )
}

function Summary({
  form,
  totals,
  unpriced,
  readOnly,
  footer,
}: {
  form: Form
  totals: CostTotals
  unpriced: number
  readOnly: boolean
  footer?: ReactNode
}) {
  const { errors } = form.formState
  const rounding = useWatch({ control: form.control, name: 'roundingStep' })
  const row = 'flex items-baseline justify-between gap-3'
  const negative = Number(totals.margin) < 0
  return (
    <Card className="lg:sticky lg:top-4">
      <CardHeader>
        <CardTitle>Ringkasan HPP</CardTitle>
        <span className="text-[13px] text-muted-foreground tabular-nums">
          {formatQty(totals.totalWeight)} kg
        </span>
      </CardHeader>
      <div className="grid gap-2 px-5 py-4 text-sm">
        {costSections.map((s) => (
          <div key={s} className={cn(row, 'text-muted-foreground')}>
            <span>{costSectionLabel[s]}</span>
            <span className="tabular-nums">{formatRupiah(totals[sectionTotal[s]])}</span>
          </div>
        ))}
        <div className={cn(row, 'border-t border-divider pt-2 font-medium')}>
          <span>Biaya langsung</span>
          <span className="tabular-nums">{formatRupiah(totals.directCost)}</span>
        </div>
        <div className={row}>
          <PercentInput
            id="overheadPercent"
            label="Overhead"
            error={errors.overheadPercent?.message}
            form={form}
            disabled={readOnly}
          />
          <span className="tabular-nums">{formatRupiah(totals.overhead)}</span>
        </div>
        <div className={cn(row, 'border-t border-divider pt-2 text-[15px] font-semibold')}>
          <span>HPP</span>
          <span className="tabular-nums">{formatRupiah(totals.hpp)}</span>
        </div>
        <div className={row}>
          <PercentInput
            id="markupPercent"
            label="Keuntungan"
            error={errors.markupPercent?.message}
            form={form}
            disabled={readOnly}
          />
          <span className="text-xs text-faint">dari HPP</span>
        </div>
        <div className="grid gap-1">
          <label htmlFor="roundingStep" className="text-xs text-faint">
            Pembulatan harga jual
          </label>
          <Select
            id="roundingStep"
            disabled={readOnly}
            {...form.register('roundingStep', { setValueAs: (v) => Number(v) })}
          >
            {[...new Set<number>([...roundingSteps, Number(rounding) || 0])]
              .sort((a, b) => a - b)
              .map((s) => (
                <option key={s} value={s}>
                  {roundingLabel(s)}
                </option>
              ))}
          </Select>
        </div>
      </div>
      <div className="grid gap-1 border-t border-divider bg-accent-tint/50 px-5 py-4">
        <span className="text-xs text-muted-foreground">Harga jual (sebelum PPN)</span>
        <span className="text-2xl font-semibold tracking-[-0.02em] tabular-nums">
          {formatRupiah(totals.sellingPrice)}
        </span>
        <span className={cn('text-sm', negative ? 'text-err' : 'text-ok')}>
          Margin {formatRupiah(totals.margin)} · {formatDecimalInput(totals.marginPercent)}% dari
          harga jual
        </span>
      </div>
      {unpriced > 0 && !readOnly ? (
        <p className="border-t border-divider px-5 py-3 text-[13px] text-warn">
          {unpriced} baris harganya masih 0.
        </p>
      ) : null}
      {footer ? <div className="grid gap-2 border-t border-divider px-5 py-4">{footer}</div> : null}
      <datalist id="estimate-units">
        {['ls', 'm²', 'm', 'kg', 'HOK', 'hari', 'rit', 'unit', 'set', 'titik', 'pcs'].map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
    </Card>
  )
}

function PercentInput({
  id,
  label,
  error,
  form,
  disabled,
}: {
  id: 'overheadPercent' | 'markupPercent'
  label: string
  error?: string
  form: Form
  disabled: boolean
}) {
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="flex items-center gap-2">
        {label}
        <span className="relative">
          <Input
            id={id}
            inputMode="decimal"
            className="h-8 w-20 pr-7 text-right tabular-nums"
            aria-invalid={!!error}
            disabled={disabled}
            {...form.register(id, {
              onBlur: (ev: React.FocusEvent<HTMLInputElement>) => {
                const parsed = parseDecimalInput(ev.target.value)
                if (parsed !== null) form.setValue(id, formatDecimalInput(parsed))
              },
            })}
          />
          <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-faint">
            %
          </span>
        </span>
      </label>
      <FieldError>{error}</FieldError>
    </div>
  )
}
