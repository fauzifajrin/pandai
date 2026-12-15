// Company website: intro transition, reveals, and the quote form. Every part is
// optional, because a section only exists when the tenant filled it in.
;(() => {
  // Tells the guard in <head> the script runs, so revealed sections stay hidden until in view.
  window.__site = true
  const cfg = JSON.parse(document.getElementById('site-data')?.textContent || '{}')
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  const $ = (id) => document.getElementById(id)

  // nav state + mobile bar
  const nav = $('nav')
  const mbar = $('mbar')
  const form = $('penawaran')
  const nearForm = () => {
    if (!form) return false
    const r = form.getBoundingClientRect()
    return r.top < innerHeight && r.bottom > 0
  }
  const onScroll = () => {
    nav?.classList.toggle('scrolled', scrollY > 40)
    mbar?.classList.toggle('show', scrollY > innerHeight * 0.7 && !nearForm())
  }

  // reveal on view
  const io = new IntersectionObserver(
    (es) =>
      es.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add('in')
          io.unobserve(e.target)
        }
      }),
    { threshold: 0.18, rootMargin: '0px 0px -6% 0px' },
  )
  for (const el of document.querySelectorAll('.rv,.io,#caseimg')) io.observe(el)

  // statement: words light up as you scroll past
  const st = $('scrolltext')
  const words = []
  const wrapWords = (node) => {
    ;[...node.childNodes].forEach((n) => {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment()
        n.textContent.split(/(\s+)/).forEach((t) => {
          if (!t.trim()) {
            frag.append(t)
            return
          }
          const s = document.createElement('span')
          s.className = 'wd'
          s.textContent = t
          words.push(s)
          frag.append(s)
        })
        n.replaceWith(frag)
      } else if (n.nodeType === 1) wrapWords(n)
    })
  }
  if (st) wrapWords(st)
  const lightWords = () => {
    if (!st) return
    if (reduce) {
      for (const w of words) w.classList.add('on')
      return
    }
    const r = st.getBoundingClientRect()
    const p = Math.min(
      1,
      Math.max(0, (innerHeight * 0.85 - r.top) / (r.height + innerHeight * 0.35)),
    )
    const n = Math.round(p * words.length)
    words.forEach((w, i) => {
      w.classList.toggle('on', i < n)
    })
  }

  // intro: the hero photo grows to full screen, then the services sheet covers it
  const root = document.documentElement
  const intro = $('intro')
  const pin = intro?.firstElementChild
  const hero = pin?.firstElementChild
  const stage = hero?.querySelector('.stage')
  const card = hero?.querySelector('.stage .main')
  const frame = hero?.querySelector('.eframe')
  const shade = hero?.querySelector('.eshade')
  const dim = hero?.querySelector('.edim')
  const copy = hero?.querySelector('.hero-copy')
  const clientStrip = hero?.querySelector('.clients')
  const floaters = hero ? [...hero.querySelectorAll('.pip, .mat, .stage figcaption')] : []
  const lines = hero ? [...hero.querySelectorAll('.expand-copy .ln')] : []
  const clamp = (x) => Math.min(1, Math.max(0, x))
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
  let mode = 'static'
  let box = null
  const layout = () => {
    if (!intro || !hero) return
    const v = innerHeight
    root.style.setProperty('--vh', `${v}px`)
    hero.style.transform = hero.style.filter = hero.style.borderRadius = ''
    if (reduce) {
      mode = 'static'
      root.dataset.intro = 'static'
      intro.style.height = pin.style.height = pin.style.top = ''
      return
    }
    root.dataset.intro = 'measure'
    pin.style.height = ''
    const natural = hero.offsetHeight
    const canExpand = Boolean(frame && card && stage)
    mode = canExpand && innerWidth > 960 && natural <= v + 2 ? 'pin' : 'stack'
    root.dataset.intro = mode
    if (mode === 'pin') {
      pin.style.height = `${v}px`
      pin.style.top = '0px'
      intro.style.height = `${3 * v}px`
      box = {
        x: stage.offsetLeft + card.offsetLeft,
        y: stage.offsetTop + card.offsetTop,
        w: card.offsetWidth,
        h: card.offsetHeight,
      }
    } else {
      const h = hero.offsetHeight
      pin.style.top = `${Math.min(0, v - h)}px`
      intro.style.height = `${h + v}px`
    }
    introFrame()
  }
  const introFrame = () => {
    if (mode === 'static' || !intro) return
    const v = innerHeight
    const y = scrollY - intro.offsetTop
    const c = clamp((y - (intro.offsetHeight - 2 * v)) / v)
    hero.style.transform = c > 0 ? `scale(${1 - 0.06 * c})` : ''
    hero.style.borderRadius = c > 0 ? `${32 * c}px` : ''
    hero.style.filter = c > 0 ? `brightness(${1 - 0.5 * c})` : ''
    if (mode !== 'pin' || !box) return
    const p = clamp(y / (0.75 * v))
    const e = ease(p)
    const W = hero.clientWidth
    frame.style.left = `${box.x * (1 - e)}px`
    frame.style.top = `${box.y * (1 - e)}px`
    frame.style.width = `${box.w + (W - box.w) * e}px`
    frame.style.height = `${box.h + (v - box.h) * e}px`
    frame.style.borderRadius = `${28 * (1 - e)}px`
    const out = clamp(y / (0.32 * v))
    if (copy) {
      copy.style.opacity = String(1 - out)
      copy.style.translate = `0 ${-70 * ease(out)}px`
      copy.style.filter = out > 0 ? `blur(${8 * out}px)` : ''
    }
    if (clientStrip) clientStrip.style.opacity = String(1 - out)
    floaters.forEach((f) => {
      f.style.opacity = String(1 - clamp(y / (0.18 * v)))
    })
    if (shade) shade.style.opacity = String(1 - e)
    if (dim) dim.style.opacity = String(clamp((y - 0.3 * v) / (0.45 * v)))
    lines.forEach((ln, i) => {
      const t = ease(clamp((y - (0.45 + i * 0.1) * v) / (0.25 * v)))
      ln.style.opacity = String(t)
      ln.style.translate = `0 ${(1 - t) * 48}px`
      ln.style.filter = t < 1 ? `blur(${(1 - t) * 8}px)` : ''
    })
  }
  addEventListener('resize', layout)
  document.fonts?.ready.then(layout)
  layout()

  let ticking = false
  addEventListener(
    'scroll',
    () => {
      if (ticking) return
      ticking = true
      requestAnimationFrame(() => {
        onScroll()
        lightWords()
        introFrame()
        ticking = false
      })
    },
    { passive: true },
  )
  onScroll()
  lightWords()

  // drag to scroll the photo strip
  const strip = $('strip')
  if (strip) {
    let down = false
    let sx = 0
    let sl = 0
    strip.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse') return
      down = true
      sx = e.clientX
      sl = strip.scrollLeft
      strip.style.scrollSnapType = 'none'
    })
    addEventListener('pointerup', () => {
      if (!down) return
      down = false
      strip.style.scrollSnapType = ''
    })
    addEventListener('pointermove', (e) => {
      if (down) strip.scrollLeft = sl - (e.clientX - sx)
    })
  }

  // mobile menu: closes once a section is picked or the page is tapped elsewhere
  const mnav = $('mnav')
  if (mnav) {
    mnav.addEventListener('click', (e) => {
      if (e.target.closest('a')) mnav.open = false
    })
    document.addEventListener('click', (e) => {
      if (mnav.open && !mnav.contains(e.target)) mnav.open = false
    })
  }

  // quote form: saved as a lead, then the chat opens on WhatsApp with the same text
  const wizard = $('wizard')
  if (!wizard) return
  $('wiz-off')?.remove()
  const jobs = [...document.querySelectorAll('#jobs .opt')]
  const field = (id) => $(id)?.value.trim() ?? ''
  const picked = () =>
    jobs.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent)
  const message = () => {
    const j = picked()
    const out = [`Halo ${cfg.name}, saya mau minta penawaran.`]
    out.push('', `Pekerjaan: ${j.length ? j.join(', ') : '…'}`)
    out.push(`Ukuran: ${field('size') || '…'}`)
    out.push(`Lokasi: ${field('loc') || '…'}`)
    if (field('when')) out.push(`Target: ${field('when')}`)
    const who = [field('who'), field('company')].filter(Boolean).join(' · ')
    if (who) out.push('', `— ${who}`)
    return out.join('\n')
  }
  const now = () => new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  const preview = $('preview')
  const render = () => {
    if (!preview) return
    preview.textContent = ''
    preview.append(message())
    const s = document.createElement('small')
    s.textContent = now()
    preview.append(s)
  }
  for (const b of jobs) {
    b.addEventListener('click', () => {
      b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') === 'true' ? 'false' : 'true')
      render()
    })
  }
  wizard.addEventListener('input', (e) => {
    if (e.target.id === 'who' || e.target.id === 'phone') fieldError(e.target.id, '')
    render()
  })
  for (const a of document.querySelectorAll('[data-job]')) {
    a.addEventListener('click', () => {
      const b = jobs.find((x) => x.textContent === a.dataset.job)
      if (b && !sent) {
        b.setAttribute('aria-pressed', 'true')
        render()
      }
    })
  }

  const note = $('wiz-note')
  const button = wizard.querySelector('button[type=submit]')
  const sendRow = $('wiz-send')
  const donePanel = $('wiz-done')
  const waLink = (text) => `https://wa.me/${cfg.wa}?text=${encodeURIComponent(text)}`
  const say = (text, error = false, link = null) => {
    if (!note) return
    note.textContent = text
    note.classList.toggle('err', error)
    if (link) {
      const a = document.createElement('a')
      a.href = link.href
      a.target = '_blank'
      a.rel = 'noopener'
      a.textContent = link.text
      note.append(' ', a)
    }
  }
  function fieldError(id, text) {
    const err = $(`${id}-err`)
    if (err) err.textContent = text
    if (text) $(id)?.setAttribute('aria-invalid', 'true')
    else $(id)?.removeAttribute('aria-invalid')
  }
  // Same rule as the server (phoneDigitsOk): separators allowed, 8 to 15 digits.
  const phoneProblem = (v) => {
    if (!v) return 'Isi nomor WhatsApp atau HP.'
    if (!/^[0-9+()\-.\s]+$/.test(v)) return 'Nomor hanya boleh angka, spasi, +, - atau titik.'
    const n = v.replace(/\D/g, '').length
    return n >= 8 && n <= 15 ? '' : 'Nomor harus 8–15 angka.'
  }
  /** Ids of the fields that need fixing, in page order. */
  const check = () => {
    const bad = []
    const phone = phoneProblem(field('phone'))
    fieldError('phone', phone)
    if (phone) bad.push('phone')
    fieldError('who', field('who') ? '' : 'Isi nama Anda.')
    if (!field('who')) bad.push('who')
    return bad
  }

  // One id per filled-in form: a resend of the same request is kept once.
  const newId = () =>
    crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  let rid = newId()
  /** The message of the kept request; the form is locked while it's set. */
  let sent = null
  const lock = (on) => {
    for (const el of wizard.querySelectorAll('input, select, .opt')) el.disabled = on
  }
  const finish = (text, chat) => {
    sent = text
    lock(true)
    if (sendRow) sendRow.hidden = true
    const open = $('wa-open')
    if (open) open.href = waLink(text)
    if (donePanel) {
      donePanel.hidden = false
      donePanel.focus({ preventScroll: true })
    }
    if (chat) {
      chat.opener = null
      chat.location.href = waLink(text)
    }
  }

  wizard.addEventListener('submit', async (e) => {
    e.preventDefault()
    if (sent !== null) return
    const bad = check()
    if (bad.length) {
      say('Periksa isian yang ditandai.', true)
      $(bad[0])?.focus()
      return
    }
    // Opened now, while the click still counts as the user's; may still be blocked.
    const chat = cfg.wa ? open('', '_blank') : null
    const text = message()
    button.disabled = true
    say('Mengirim…')
    let kept = false
    try {
      const res = await fetch(`/w/${cfg.slug}/lead`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jobs: picked(),
          size: field('size'),
          location: field('loc'),
          when: field('when'),
          name: field('who'),
          company: field('company'),
          phone: field('phone'),
          hp: field('hp'),
          rid,
        }),
      })
      if (res.ok) kept = true
      else {
        const body = await res.json().catch(() => ({}))
        const id = { phone: 'phone', name: 'who' }[body.field]
        chat?.close()
        if (res.status === 400 && id) {
          fieldError(id, body.message)
          say('Periksa isian yang ditandai.', true)
          $(id)?.focus()
        } else {
          failed(body.message || 'Gagal mengirim', text)
        }
      }
    } catch {
      chat?.close()
      failed('Koneksi terputus', text)
    } finally {
      button.disabled = false
    }
    if (kept) finish(text, chat)
  })
  function failed(reason, text) {
    const why = `${reason.replace(/\.$/, '')}. Permintaan belum tercatat —`
    if (cfg.wa) {
      say(`${why} coba lagi, atau`, true, {
        href: waLink(text),
        text: 'kirim langsung lewat WhatsApp',
      })
    } else say(`${why} coba lagi sebentar lagi.`, true)
  }

  // copy the message, for when WhatsApp doesn't open by itself
  const copyText = async (text) => {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      const t = document.createElement('textarea')
      t.value = text
      t.setAttribute('readonly', '')
      t.style.cssText = 'position:fixed;opacity:0'
      document.body.append(t)
      t.select()
      const ok = document.execCommand('copy')
      t.remove()
      return ok
    }
  }
  for (const b of document.querySelectorAll('[data-copy]')) {
    const label = b.querySelector('span')
    b.addEventListener('click', async () => {
      const ok = await copyText(sent ?? message())
      if (!label) return
      label.textContent = ok ? 'Tersalin' : 'Gagal menyalin'
      setTimeout(() => {
        label.textContent = 'Salin pesan'
      }, 2000)
    })
  }

  $('wiz-new')?.addEventListener('click', () => {
    sent = null
    rid = newId()
    lock(false)
    wizard.reset()
    for (const b of jobs) b.setAttribute('aria-pressed', 'false')
    if (donePanel) donePanel.hidden = true
    if (sendRow) sendRow.hidden = false
    say('')
    render()
    jobs[0]?.focus()
  })
  render()
})()
