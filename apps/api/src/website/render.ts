// The company website as one HTML page, from the tenant's content and app data.
// Every value is escaped; only markup written here is trusted.
import {
  formatWhatsapp,
  headlineLines,
  type WebsiteContent,
  type WebsiteProject,
  type WebsiteService,
  whatsappDigits,
} from '@fabrikasi/core/website'

class Safe {
  constructor(readonly value: string) {}
}
const entities: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => entities[c] ?? c)
const out = (v: unknown): string =>
  v === null || v === undefined || v === false
    ? ''
    : v instanceof Safe
      ? v.value
      : Array.isArray(v)
        ? v.map(out).join('')
        : esc(String(v))
/** Markup with every interpolated value escaped, unless it is itself markup. */
function h(strings: TemplateStringsArray, ...values: unknown[]) {
  let s = strings[0] ?? ''
  values.forEach((v, i) => {
    s += out(v) + (strings[i + 1] ?? '')
  })
  return new Safe(s)
}
/** Inline JSON for a `<script type="application/json">`, safe against `</script>`. */
const jsonScript = (value: unknown) =>
  new Safe(JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e'))

export interface SiteData {
  slug: string
  content: WebsiteContent
  company: {
    name: string
    tagline: string
    address: string
    email: string
    phone: string
    logoFileId: string | null
  }
  stats: { finishedProjects: number; customers: number } | null
  /** Referenced files that exist, id → content type. */
  files: Map<string, string>
}

export interface RenderOptions {
  /** Absolute origin for links that leave the page (og:image, canonical). */
  origin: string
  /** The page script, at a hashed URL so it can be cached for good. */
  jsHref: string
  /** Inlined, so the first paint is styled. */
  css: string
  /** Shown to a signed-in member when visitors can't see the site yet. */
  previewNote: string | null
  /** The site is the server's home page: links point at `/`, and staff get a sign-in link. */
  home: boolean
  year: number
}

const icon = (id: string, cls = '') =>
  h`<svg${cls ? new Safe(` class="${cls}"`) : ''}><use href="#${id}"/></svg>`
const arrow = h`<span class="ic">${icon('arr')}</span>`

/**
 * Sections fade in only once the page script is known to run: the `js` class hides
 * them, and comes off again if the script hasn't started after a few seconds.
 */
const revealGuard =
  "document.documentElement.classList.add('js');setTimeout(function(){if(!window.__site)document.documentElement.classList.remove('js')},4000)"

/** "CV. Maju Las" → "Maju Las", for the big wordmark and the logo initials. */
const shortName = (name: string) => name.replace(/^\s*(pt|cv|ud|tb|pd)\b\.?\s*/i, '').trim() || name
const initials = (name: string) =>
  shortName(name)
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

/** Footer wordmark size that keeps a long company name on one line inside the page. */
const wordmarkSize = (text: string) =>
  `font-size:min(150px,10.2vw,calc(min(100vw - 56px,1184px) / ${(text.length * 0.5).toFixed(1)}))`

/** Bento spans for n services plus the closing tile; the first tile is the big one. */
function bento(n: number): { spans: string[]; cta: string } {
  const layouts: Record<number, [string[], string]> = {
    1: [['c8'], 'c4'],
    2: [['c7 r2', 'c5'], 'c5'],
    3: [['c6', 'c6', 'c8'], 'c4'],
    4: [['c7 r2', 'c5', 'c5', 'c6'], 'c6'],
    5: [['c7 r2', 'c5', 'c5', 'c4', 'c4'], 'c4'],
    6: [['c7 r2', 'c5', 'c5', 'c4', 'c4', 'c4'], 'c12 wide'],
    7: [['c7 r2', 'c5', 'c5', 'c4', 'c4', 'c4', 'c8'], 'c4'],
    8: [['c7 r2', 'c5', 'c5', 'c4', 'c4', 'c4', 'c6', 'c6'], 'c12 wide'],
  }
  const [spans, cta] = layouts[n] ?? [[], 'c12 wide']
  return { spans, cta }
}

export function renderSite(d: SiteData, o: RenderOptions) {
  const c = d.content
  const base = `/w/${d.slug}`
  const pageUrl = o.home ? `${o.origin}/` : `${o.origin}${base}`
  const photo = (id: string | null | undefined) =>
    id && d.files.get(id)?.startsWith('image/') ? `${base}/f/${id}` : null
  const video = (id: string | null | undefined) =>
    id && d.files.get(id) === 'video/mp4' ? `${base}/f/${id}` : null
  const wa = whatsappDigits(c.whatsapp)
  const waHref = wa ? `https://wa.me/${wa}` : null
  const name = d.company.name
  const logo = d.company.logoFileId ? `${base}/f/${d.company.logoFileId}` : null
  const lines = headlineLines(c.headline)
  const hero = photo(c.heroPhotoId)
  const heroVideo = video(c.heroVideoId)
  const services = c.services
  const projects = c.projects
    .map((p) => ({ ...p, photos: p.photoIds.map(photo).filter((u): u is string => !!u) }))
    .filter((p) => p.title)
  const featured = projects[0]
  const others = projects.slice(1)
  const anyPhoto =
    featured?.photos[1] ?? featured?.photos[0] ?? hero ?? others.find((p) => p.photos[0])?.photos[0]
  /** For link previews: the hero photo, else any project photo, else the logo. */
  const shareImage = hero ?? anyPhoto ?? logo
  const mapsQuery = c.mapsQuery || d.company.address
  const mapsHref = mapsQuery ? `https://maps.google.com/?q=${encodeURIComponent(mapsQuery)}` : null
  type Stat = { value: string; label: string }
  const stats: Stat[] = []
  if (d.stats) {
    if (d.stats.finishedProjects > 0) {
      stats.push({ value: String(d.stats.finishedProjects), label: 'proyek selesai tercatat' })
    }
    if (d.stats.customers > 0) {
      stats.push({ value: String(d.stats.customers), label: 'pelanggan dilayani' })
    }
    if (c.foundedYear) stats.push({ value: c.foundedYear, label: 'tahun berdiri' })
  }
  const city = c.city
  const description = c.subheadline || c.about || d.company.tagline

  const nav = [
    services.length > 0 && ['#layanan', 'Layanan'],
    (featured || c.specs.length > 0) && ['#proyek', 'Proyek'],
    ['#cara-kerja', 'Cara kerja'],
    c.faq.length > 0 && ['#faq', 'FAQ'],
    ['#kontak', 'Kontak'],
  ].filter((x): x is string[] => !!x)

  const brandMark = logo
    ? h`<img src="${logo}" alt="">`
    : h`<span class="ini">${initials(name)}</span>`

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name,
    description,
    url: pageUrl,
    ...(shareImage ? { image: `${o.origin}${shareImage}` } : {}),
    ...(d.company.address ? { address: d.company.address } : {}),
    ...(wa ? { telephone: `+${wa}` } : d.company.phone ? { telephone: d.company.phone } : {}),
    ...(d.company.email ? { email: d.company.email } : {}),
    ...(c.areas.length ? { areaServed: c.areas } : {}),
  }

  // ---------- hero ----------
  const headline = h`<h1 aria-label="${lines.join(' ')}">${lines.map((line, li) => {
    const words = line.split(/\s+/)
    return h`${li > 0 ? new Safe('<br>') : ''}${words.map((w, wi) => {
      const delay = (0.1 + (li * 3 + wi) * 0.06).toFixed(2)
      return h`${wi > 0 ? ' ' : ''}<span class="w" style="animation-delay:${delay}s">${li === 1 ? h`<em class="s">${w}</em>` : w}</span>`
    })}`
  })}</h1>`

  const stage = hero
    ? h`<div class="stage">
      <figure class="main">
        <img src="${hero}" alt="${c.heroCaption || `Hasil kerja ${name}`}">
        ${c.heroCaption || c.heroKicker || c.heroPlace ? h`<figcaption>${c.heroKicker ? h`<span class="k">${c.heroKicker}</span>` : ''}${c.heroCaption ? h`<b>${c.heroCaption}</b>` : ''}${c.heroPlace ? h`<span>${c.heroPlace}</span>` : ''}</figcaption>` : ''}
      </figure>
      ${heroVideo ? h`<div class="pip"><video src="${heroVideo}" autoplay muted loop playsinline preload="metadata" aria-label="${c.heroVideoLabel || 'Video dari lapangan'}"></video>${c.heroVideoLabel ? h`<span class="live"><i></i>${c.heroVideoLabel}</span>` : ''}</div>` : ''}
      ${c.materials.length ? h`<div class="mat"><span class="k">Material</span><div class="chips">${c.materials.map((m) => h`<span class="chip">${m}</span>`)}</div></div>` : ''}
    </div>`
    : ''

  const clients = c.clients.length
    ? h`<div class="clients" role="region" aria-label="Klien">
    <div class="wrap row">
      <p class="lbl">Pernah mengerjakan proyek untuk</p>
      <div class="marquee"><div class="track">${[false, true].map((dup) =>
        c.clients.map(
          (cl) =>
            h`<span${dup ? new Safe(' aria-hidden="true"') : ''}>${cl}</span><span class="sep" aria-hidden="true">✦</span>`,
        ),
      )}</div></div>
    </div>
  </div>`
    : ''

  const expand =
    hero && c.introLines.length
      ? h`<div class="expand" aria-hidden="true">
    <div class="eframe"><img src="${hero}" alt=""><div class="eshade"></div><div class="edim"></div></div>
    <div class="expand-copy"><div class="wrap">
      ${c.introLines.map((l, i) => h`<p class="ln${i === c.introLines.length - 1 && i > 0 ? ' hl' : ''}">${l}</p>`)}
      ${c.heroCaption ? h`<span class="ln cap">${[c.heroCaption, c.heroPlace].filter(Boolean).join(', ')}</span>` : ''}
    </div></div>
  </div>`
      : ''

  const heroSection = h`<div class="intro" id="intro"><div class="intro-pin">
<section class="hero${hero ? '' : ' solo'}">
  <div class="grain"></div>
  <div class="hero-main">
  <div class="wrap hero-grid">
    <div class="hero-copy">
      ${c.pill || city ? h`<span class="pill fade-up" style="animation-delay:.05s">${city ? h`<span class="dot">${city}</span>` : ''}<span>${c.pill}</span></span>` : ''}
      ${headline}
      ${c.subheadline ? h`<p class="sub fade-up" style="animation-delay:.55s">${c.subheadline}</p>` : ''}
      <div class="actions fade-up" style="animation-delay:.65s">
        <a href="#penawaran" class="btn btn-light">Minta penawaran ${arrow}</a>
        ${waHref ? h`<a href="${waHref}" class="btn btn-ghost-d">${icon('wa', 'wa')}Chat WhatsApp</a>` : ''}
      </div>
      ${c.checks.length ? h`<ul class="checks fade-up" style="animation-delay:.75s">${c.checks.map((x) => h`<li>${icon('check')}${x}</li>`)}</ul>` : ''}
    </div>
    ${stage}
  </div>
  </div>
  ${clients}
  ${expand}
</section>
</div></div>`

  // ---------- services ----------
  const layout = bento(services.length)
  const serviceTile = (s: WebsiteService, i: number) => {
    const span = layout.spans[i] ?? 'c4'
    const img = photo(s.photoId)
    const big = span.includes('r2') || span === 'c8'
    const cls = img ? 'photo' : big ? 'photo grate' : ''
    return h`<a href="#penawaran" class="svc ${cls} ${span} rv${i % 3 ? ` d${i % 3}` : ''}" data-job="${s.title}">
        ${img ? h`<div class="bg"><img src="${img}" alt="" loading="lazy"></div>` : cls ? h`<div class="bg" aria-hidden="true"></div>` : ''}
        <span class="go">${icon('arr-ur')}</span>
        <h3>${s.title}</h3>
        ${s.description ? h`<p>${s.description}</p>` : ''}
        ${s.tags.length ? h`<div class="tags">${s.tags.map((t) => h`<span>${t}</span>`)}</div>` : ''}
      </a>`
  }
  const servicesSection = services.length
    ? h`<section class="sec" id="layanan">
  <div class="wrap">
    <div class="sec-head">
      <div>
        <span class="eyebrow rv">Layanan</span>
        <h2 class="rv d1">${c.servicesTitle || 'Layanan kami'}</h2>
      </div>
      ${c.servicesIntro ? h`<p class="rv d2">${c.servicesIntro}</p>` : ''}
    </div>
    <div class="bento">
      ${services.map(serviceTile)}
      <div class="svc cta ${layout.cta} rv d1">
        <div>
          <h3>Pekerjaan lain?</h3>
          <p>Kirim foto atau gambarnya. Kalau bisa dibuat dari besi atau stainless, kami hitungkan.</p>
        </div>
        <a href="${waHref ?? '#penawaran'}" class="btn btn-light">${waHref ? 'Kirim gambar' : 'Minta penawaran'} ${arrow}</a>
      </div>
    </div>
  </div>
</section>`
    : ''

  const statement = c.statement
    ? h`<section class="statement">
  <div class="wrap">
    <span class="eyebrow">Prinsip kami</span>
    <p id="scrolltext" style="margin-top:22px">${c.statement}</p>
    <div class="sig rv">${logo ? h`<img src="${logo}" alt="">` : ''}<span>Tim ${shortName(name)}${city ? ` · ${city}` : ''}</span></div>
  </div>
</section>`
    : ''

  // ---------- projects ----------
  const facts = (p: WebsiteProject) =>
    [
      ['Klien', p.client],
      ['Lokasi', p.location],
      ['Lingkup', p.scope],
      ['Material', p.material],
    ].filter(([, v]) => v)
  const featuredBlock = featured
    ? h`<div class="case">
      <div class="img" id="caseimg">
        ${featured.photos[0] ? h`<img src="${featured.photos[0]}" alt="${featured.title}" loading="lazy">` : ''}
        ${featured.category || featured.year ? h`<span class="badge">${[featured.category, featured.year].filter(Boolean).join(' · ')}</span>` : ''}
      </div>
      <div class="info rv">
        <span class="k">Proyek unggulan</span>
        <h3>${featured.title}</h3>
        ${featured.description ? h`<p>${featured.description}</p>` : ''}
        ${facts(featured).length ? h`<dl class="facts">${facts(featured).map(([k, v]) => h`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>` : ''}
      </div>
    </div>
    ${featured.photos.length > 1 ? h`<div class="strip" id="strip" aria-label="Foto proyek, geser untuk melihat">${featured.photos.slice(1).map((src, i) => h`<figure><img src="${src}" alt="${featured.title}, foto ${i + 2}" loading="lazy"></figure>`)}</div>` : ''}`
    : ''
  const moreBlock = others.length
    ? h`<div class="more">${others.map(
        (p, i) => h`<article class="rv${i % 3 ? ` d${i % 3}` : ''}">
        <div class="ph">${p.photos[0] ? h`<img src="${p.photos[0]}" alt="${p.title}" loading="lazy">` : ''}</div>
        <div class="tx"><h4>${p.title}</h4><p>${[p.location, p.year].filter(Boolean).join(' · ')}${p.client ? h`<br>${p.client}` : ''}</p></div>
      </article>`,
      )}</div>`
    : ''
  const specsBlock = c.specs.length
    ? h`<div class="specs">
      <div class="top"><h4 class="rv">Contoh pekerjaan</h4><span class="rv d1">ukuran & spesifikasi asli</span></div>
      ${c.specs.map((s, i) => h`<a href="#penawaran" class="spec-row rv"><span class="n">${String(i + 1).padStart(2, '0')}</span><b>${s.title}</b><span class="m">${s.spec}</span>${icon('arr-ur')}</a>`)}
    </div>`
    : ''
  const projectsSection =
    featured || c.specs.length
      ? h`<section class="sec dark" id="proyek">
  <div class="wrap">
    <div class="sec-head">
      <div>
        <span class="eyebrow rv">Proyek</span>
        <h2 class="rv d1">${c.projectsTitle || 'Hasil kerja kami'}</h2>
      </div>
      ${c.projectsIntro ? h`<p class="rv d2">${c.projectsIntro}</p>` : ''}
    </div>
    ${stats.length ? h`<div class="stats rv">${stats.map((s) => h`<div><b>${s.value}</b><span>${s.label}</span></div>`)}</div>` : ''}
    ${featuredBlock}
    ${moreBlock}
    ${specsBlock}
  </div>
</section>`
      : ''

  // ---------- process ----------
  const thumbs = (featured?.photos ?? []).slice(1, 3)
  const exampleJob = services[0]?.title.toLowerCase() ?? 'railing'
  const process = h`<section class="sec" id="cara-kerja">
  <div class="wrap process">
    <div class="side">
      <span class="eyebrow rv">Cara kerja</span>
      <h2 class="rv d1">Dari chat WhatsApp sampai serah terima.</h2>
      <p class="rv d2">Empat langkah yang sama untuk setiap pekerjaan, besar atau kecil. Anda selalu tahu posisinya di mana.</p>
      <a href="#penawaran" class="btn btn-dark rv d3">Mulai dari langkah 1 ${arrow}</a>
    </div>
    <div class="stack">
      <article class="step io">
        <div><span class="no">01 / 04</span><h3>Kirim kebutuhan</h3><p>Lewat form atau WhatsApp: foto area, gambar kerja kalau ada, ukuran kasar, lokasi, dan target waktu.</p></div>
        <div class="viz" aria-hidden="true">
          <div class="bubble me">${thumbs.length ? h`<div class="thumb">${thumbs.map((t) => h`<img src="${t}" alt="" loading="lazy">`)}</div>` : ''}Halo, mau minta penawaran ${exampleJob}${city ? `, lokasi ${city}` : ''}.<small>09.12 ✓✓</small></div>
          <div class="bubble">Siap, kami jadwalkan survey ukur ya. Lokasinya bisa dikirim?<small>09.15</small></div>
        </div>
      </article>
      <article class="step io">
        <div><span class="no">02 / 04</span><h3>Survey & ukur</h3><p>Tim datang ke lokasi untuk cek ukuran, titik tumpu, dan akses pemasangan — supaya angka di penawaran sesuai kondisi asli.</p></div>
        <div class="viz" aria-hidden="true">
          <div class="ruler"><div class="bar"></div><span class="val">24,3 m</span></div>
          <div class="ticks"><div>${icon('check')}Panjang & tinggi terukur</div><div>${icon('check')}Titik tumpu & angkur</div><div>${icon('check')}Akses material ke lokasi</div></div>
        </div>
      </article>
      <article class="step io">
        <div><span class="no">03 / 04</span><h3>Penawaran tertulis</h3><p>Rincian pekerjaan, material, dan termin pembayaran dalam satu dokumen. Dikirim lewat link — bisa langsung disetujui online.</p></div>
        <div class="viz" aria-hidden="true">
          <div class="quote">
            <div class="hd"><span>PENAWARAN HARGA</span><span>Rev. 0</span></div>
            <div class="ln"><span>${services[0]?.title ?? 'Railing tangga'}</span><span>24,3 m</span></div>
            <div class="ln"><span>Material</span><span>${c.materials[0] ?? 'SUS 304'}</span></div>
            <div class="ln"><span>Termin</span><span>DP · pelunasan</span></div>
            <div class="ft"><b>Dikirim via link</b><span class="ok">${icon('check')}Disetujui</span></div>
          </div>
        </div>
      </article>
      <article class="step io">
        <div><span class="no">04 / 04</span><h3>Fabrikasi & pasang</h3><p>Dikerjakan di workshop${city ? ` ${city}` : ' sendiri'}, dipasang di lokasi, lalu serah terima dengan berita acara.</p></div>
        <div class="viz" aria-hidden="true">
          <div class="stages"><i></i><i></i><i></i><i></i><i></i></div>
          <div class="stage-l"><span>Potong</span><span>Las</span><span>Finishing</span><span>Kirim</span><span>Pasang</span></div>
          <div class="bast"><span class="ck">${icon('check')}</span><div><b>Berita acara serah terima</b><span>Ditandatangani kedua pihak</span></div></div>
        </div>
      </article>
    </div>
  </div>
</section>`

  // ---------- quote form ----------
  const jobOptions = [...services.map((s) => s.title), 'Lainnya']
  const wizard = h`<section class="sec dark" id="penawaran">
  <div class="wrap">
    <div class="sec-head">
      <div>
        <span class="eyebrow rv">Minta penawaran</span>
        <h2 class="rv d1">Ceritakan pekerjaannya, kami hitungkan.</h2>
      </div>
      <p class="rv d2">${wa ? 'Isi seperlunya — kami catat, lalu pesannya terbuka di WhatsApp. Foto atau gambar bisa dilampirkan di chat.' : 'Isi seperlunya — kami hubungi Anda untuk jadwal survey dan penawaran.'}</p>
    </div>
    <div class="wiz">
      <form id="wizard" class="rv" novalidate>
        <div class="q">
          <span class="lb">Jenis pekerjaan <small>bisa pilih lebih dari satu</small></span>
          <div class="opts" id="jobs">${jobOptions.map((j) => h`<button type="button" class="opt" aria-pressed="false">${j}</button>`)}</div>
        </div>
        <div class="q two">
          <label class="field"><span>Ukuran / jumlah (perkiraan)</span><input id="size" maxlength="200" placeholder="mis. railing 24 m, tinggi 1,1 m"></label>
          <label class="field"><span>Lokasi proyek</span><input id="loc" maxlength="120" placeholder="Kota / kawasan industri"></label>
        </div>
        <div class="q two">
          <label class="field"><span>Target selesai</span>
            <select id="when"><option value="">Pilih…</option><option>Secepatnya</option><option>Dalam 1 bulan</option><option>2–3 bulan lagi</option><option>Belum pasti</option></select>
          </label>
          <label class="field"><span>No. WhatsApp <b class="req">wajib</b></span><input id="phone" type="tel" inputmode="tel" maxlength="30" autocomplete="tel" placeholder="08xx-xxxx-xxxx" required aria-describedby="phone-err"><small class="ferr" id="phone-err"></small></label>
        </div>
        <div class="q two">
          <label class="field"><span>Nama <b class="req">wajib</b></span><input id="who" maxlength="80" autocomplete="name" placeholder="mis. Budi" required aria-describedby="who-err"><small class="ferr" id="who-err"></small></label>
          <label class="field"><span>Perusahaan <small>(opsional)</small></span><input id="company" maxlength="120" autocomplete="organization" placeholder="mis. PT Maju"></label>
        </div>
        <label class="hp" aria-hidden="true">Website<input id="hp" tabindex="-1" autocomplete="off"></label>
        ${
          waHref || d.company.email
            ? h`<p class="wiz-off" id="wiz-off">Form ini belum bisa dipakai di browser Anda. Kirim kebutuhannya langsung lewat ${waHref ? h`<a href="${waHref}">WhatsApp</a>` : ''}${waHref && d.company.email ? ' atau ' : ''}${d.company.email ? h`<a href="mailto:${d.company.email}">email</a>` : ''}.</p>`
            : ''
        }
        <div class="send" id="wiz-send">
          <small>Dibalas di hari kerja · data hanya untuk penawaran</small>
          <button type="submit" class="btn btn-light">${wa ? 'Kirim lewat WhatsApp' : 'Kirim permintaan'} ${arrow}</button>
          <p class="note" id="wiz-note" role="status" aria-live="polite"></p>
        </div>
        <div class="done" id="wiz-done" hidden tabindex="-1">
          <p><b>Permintaan sudah tercatat.</b> ${wa ? 'Satu langkah lagi: kirim pesannya di WhatsApp supaya kami bisa balas dan Anda bisa lampirkan foto atau gambar.' : 'Kami hubungi Anda secepatnya.'}</p>
          <div class="acts">
            ${waHref ? h`<a class="btn btn-light" id="wa-open" href="${waHref}" target="_blank" rel="noopener">${icon('wa', 'wa')}Buka WhatsApp ${arrow}</a><button type="button" class="btn btn-ghost-d" data-copy>${icon('copy', 'cp')}<span>Salin pesan</span></button>` : ''}
            <button type="button" class="lnk" id="wiz-new">Buat permintaan baru</button>
          </div>
        </div>
      </form>
      <div class="phone rv d1" aria-live="polite">
        <div class="ph"><span class="av">${logo ? h`<img src="${logo}" alt="">` : h`<b style="color:#06102C">${initials(name)}</b>`}</span><div><b>${shortName(name)}</b><span>${c.replyNote}</span></div></div>
        <div class="body">
          <span class="sys">Pratinjau pesan Anda</span>
          <div class="msg" id="preview"></div>
        </div>
        <div class="type"><button type="button" data-copy>${icon('copy')}<span>Salin pesan</span></button></div>
      </div>
    </div>
  </div>
</section>`

  // ---------- faq ----------
  const faq = c.faq.length
    ? h`<section class="sec" id="faq">
  <div class="wrap faq">
    <div>
      <span class="eyebrow rv">Pertanyaan umum</span>
      <h2 class="rv d1">Yang sering ditanyakan.</h2>
    </div>
    <div class="rv d1">${c.faq.map((f, i) => h`<details${i === 0 ? new Safe(' open') : ''}><summary>${f.question}<i>${icon('plus')}</i></summary><p>${f.answer}</p></details>`)}</div>
  </div>
</section>`
    : ''

  // ---------- contact + footer ----------
  const contact = h`<section class="sec dark" id="kontak" style="padding-bottom:0">
  <div class="wrap contact">
    <div class="big-cta rv">
      ${anyPhoto ? h`<div class="bg"><img src="${anyPhoto}" alt="" loading="lazy"></div>` : h`<div class="bg"></div>`}
      <div>
        <span class="eyebrow" style="color:rgba(255,255,255,.7)">Kontak</span>
        <h2>Punya gambar atau ukuran? Kirim sekarang.</h2>
      </div>
      <div class="actions">
        ${wa && waHref ? h`<a href="${waHref}" class="btn btn-light">${icon('wa', 'wa')}${formatWhatsapp(wa)} ${arrow}</a>` : ''}
        <a href="#penawaran" class="btn ${wa ? 'btn-ghost-d' : 'btn-light'}">Isi form penawaran</a>
      </div>
    </div>
    <div class="info-card rv d1">
      ${d.company.address ? h`<div><div class="k">Workshop</div><div class="v">${d.company.address}</div></div>` : ''}
      ${wa && waHref ? h`<div><div class="k">WhatsApp</div><a class="v" href="${waHref}">${formatWhatsapp(wa)}${c.whatsappName ? ` · ${c.whatsappName}` : ''}</a></div>` : d.company.phone ? h`<div><div class="k">Telepon</div><div class="v">${d.company.phone}</div></div>` : ''}
      ${d.company.email ? h`<div><div class="k">Email</div><a class="v" href="mailto:${d.company.email}">${d.company.email}</a></div>` : ''}
      ${c.areas.length ? h`<div><div class="k">Area survey & pemasangan</div><div class="chips">${c.areas.map((a) => h`<span class="chip">${a}</span>`)}</div></div>` : ''}
      ${mapsHref ? h`<a class="v" href="${mapsHref}" target="_blank" rel="noopener" style="display:flex;align-items:center;gap:8px;font-weight:600">Buka di Google Maps <svg style="width:16px;height:16px"><use href="#arr-ur"/></svg></a>` : ''}
    </div>
  </div>
  <footer>
    <div class="wrap">
      <div class="foot-top">
        <div><h5>${name}</h5><p>${c.about}</p></div>
        ${services.length ? h`<div><h5>Layanan</h5>${services.slice(0, 4).map((s) => h`<a href="#layanan">${s.title}</a>`)}</div>` : h`<div></div>`}
        <div><h5>Perusahaan</h5>${nav.filter(([href]) => href !== '#kontak').map(([href, label]) => h`<a href="${href}">${label}</a>`)}<a href="#penawaran">Minta penawaran</a></div>
        <div><h5>Kontak</h5>${waHref ? h`<a href="${waHref}">WhatsApp</a>` : ''}${d.company.email ? h`<a href="mailto:${d.company.email}">Email</a>` : ''}${mapsHref ? h`<a href="${mapsHref}" target="_blank" rel="noopener">Lokasi</a>` : ''}</div>
      </div>
      <div class="wordmark" aria-hidden="true" style="${wordmarkSize(shortName(name))}">${shortName(name)}</div>
      <div class="foot-bot"><span>© ${o.year} ${name}</span><span>Dibuat dengan Pandai${o.home ? h` · <a href="/dashboard">Masuk</a>` : ''}</span></div>
    </div>
  </footer>
</section>`

  const title = `${shortName(name)}${c.pill ? ` — ${c.pill}` : ''}${city ? ` ${city}` : ''}`

  return h`<!doctype html>
<html lang="id" data-c="navy" data-f="barlow">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
${description ? h`<meta name="description" content="${description}">` : ''}
<link rel="canonical" href="${pageUrl}">
<meta property="og:type" content="website">
<meta property="og:url" content="${pageUrl}">
<meta property="og:title" content="${title}">
${description ? h`<meta property="og:description" content="${description}">` : ''}
${shareImage ? h`<meta property="og:image" content="${o.origin}${shareImage}">` : ''}
<meta name="theme-color" content="#06102C">
${o.previewNote ? h`<meta name="robots" content="noindex">` : ''}
${logo ? h`<link rel="icon" href="${logo}">` : ''}
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600;700&family=Barlow+Condensed:wght@600;700&display=swap" rel="stylesheet">
<style>${new Safe(o.css)}</style>
<script>${new Safe(revealGuard)}</script>
<script type="application/ld+json">${jsonScript(jsonLd)}</script>
</head>
<body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true">
  <symbol id="arr" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h10M9 4l4 4-4 4"/></symbol>
  <symbol id="arr-ur" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 11.5l7-7M5.5 4.5h6v6"/></symbol>
  <symbol id="check" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3.2 3L13 4.5"/></symbol>
  <symbol id="plus" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M7 2v10M2 7h10"/></symbol>
  <symbol id="menu" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 6h14M3 10h14M3 14h14"/></symbol>
  <symbol id="copy" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="7" y="7" width="10" height="10" rx="2"/><path d="M13 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/></symbol>
  <symbol id="wa" viewBox="0 0 24 24" fill="currentColor"><path d="M17.5 14.4c-.3-.1-1.8-.9-2-1s-.5-.1-.7.1-.8 1-1 1.2-.4.2-.7.1a8 8 0 0 1-2.4-1.5 9 9 0 0 1-1.6-2c-.2-.3 0-.5.1-.6l.5-.6.3-.5v-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6a1.1 1.1 0 0 0-.8.4 3.4 3.4 0 0 0-1 2.5 5.9 5.9 0 0 0 1.2 3.1 13.4 13.4 0 0 0 5.2 4.6c.7.3 1.3.5 1.7.6a4.1 4.1 0 0 0 1.9.1 3.1 3.1 0 0 0 2-1.4 2.5 2.5 0 0 0 .2-1.4c-.1-.2-.3-.2-.6-.4ZM12 21.8a9.9 9.9 0 0 1-5-1.4l-.4-.2-3.7 1 1-3.6-.2-.4A9.9 9.9 0 1 1 12 21.8Zm8.4-18.3A11.8 11.8 0 0 0 1.9 17.7L.2 24l6.4-1.7A11.8 11.8 0 0 0 12 23.7 11.8 11.8 0 0 0 20.4 3.5Z"/></symbol>
</svg>

<header class="nav" id="nav">
  <div class="bar">
    <a href="#top" class="brand" aria-label="${name}, ke atas">
      <span class="mark">${brandMark}</span>
      <span><b>${shortName(name)}</b>${d.company.tagline ? h`<small>${d.company.tagline}</small>` : ''}</span>
    </a>
    <nav class="links" aria-label="Utama">${nav.map(([href, label]) => h`<a href="${href}">${label}</a>`)}</nav>
    <a href="#penawaran" class="btn btn-light cta">Minta penawaran ${arrow}</a>
    ${waHref ? h`<a href="${waHref}" class="wa-btn" aria-label="Chat WhatsApp">${icon('wa')}</a>` : ''}
    <details class="mnav" id="mnav">
      <summary aria-label="Menu">${icon('menu')}</summary>
      <nav class="mnav-panel" aria-label="Menu">${nav.map(([href, label]) => h`<a href="${href}">${label}</a>`)}<a href="#penawaran" class="btn btn-light">Minta penawaran ${arrow}</a></nav>
    </details>
  </div>
</header>

<main id="top">
${heroSection}
<div class="sheet first">
${servicesSection}
${statement}
${!servicesSection && !statement ? h`<div style="height:80px"></div>` : ''}
</div>
${projectsSection}
<div class="sheet">
${process}
</div>
${wizard}
${faq ? h`<div class="sheet">${faq}</div>` : ''}
${contact}
</main>

<div class="mbar" id="mbar">
  <a href="#penawaran" class="btn btn-light">Minta penawaran ${arrow}</a>
  ${waHref ? h`<a href="${waHref}" class="wa" aria-label="Chat WhatsApp">${icon('wa')}</a>` : ''}
</div>
${o.previewNote ? h`<div class="preview-bar" role="note">${o.previewNote}<a href="/website">Ubah</a></div>` : ''}
<script type="application/json" id="site-data">${jsonScript({ slug: d.slug, wa, name: shortName(name) })}</script>
<script src="${o.jsHref}" defer></script>
</body>
</html>`.value
}
