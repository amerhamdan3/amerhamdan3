/**
 * Builds every downloadable form of the CV from data/resume.json:
 *
 *   public/Amer-Hamdan-CV.pdf   single column, real text layer, ATS-safe
 *   public/Amer-Hamdan-CV.txt   unstyled plain text
 *   public/cv.json              JSON Resume schema v1.0.0
 *   public/llms.txt             short brief for AI agents reading the site
 *
 * Run with `npm run cv`. Edit data/resume.json, never these outputs.
 *
 * Note on naming: `next build` with output:'export' writes an RSC payload to
 * out/<route>.txt for every route, which silently overwrites a same-named file
 * from public/. That is why the plain-text CV is not called cv.txt — the /cv
 * route would clobber it. assertNoRouteCollision() below keeps that honest.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import PDFDocument from 'pdfkit'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const publicDir = path.join(root, 'public')
const resume = JSON.parse(fs.readFileSync(path.join(root, 'data', 'resume.json'), 'utf8'))

const { basics, metrics, work, projects, skills, languages } = resume
const featured = work.filter((w) => w.featured)
const earlier = work.filter((w) => !w.featured)

/* ── design tokens, matched to the site ─────────────────────────────────── */
const INK = '#112D4E'
const SLATE = '#52667D'
const RULE = '#BDC7D7'
const SIGNAL = '#36649C'

const PDF_FILE = 'Amer-Hamdan-CV.pdf'
const TXT_FILE = 'Amer-Hamdan-CV.txt'

// The PDF shows the main points; the site and the text version carry everything.
const PROJECTS_IN_PDF = 4
// By position, newest role first.
const FEATURED_BULLETS_IN_PDF = [8, 6, 2, 2, 2, 2]
// Tools shown with their logo under the summary. Each one is also written out in
// Skills, because a logo is invisible to a parser.
const MAIN_TOOLS = ['Go', 'TypeScript', 'Next.js', 'PostgreSQL', 'Claude Code', 'MCP', 'Gemini', 'Google Cloud']

const icons = JSON.parse(fs.readFileSync(path.join(root, 'data', 'tech-icons.json'), 'utf8'))

const SIZE = { body: 10, meta: 9.2, role: 12, heading: 11 }
const GAP = 2.2 // extra space between the lines of a paragraph or bullet
const TINT = '#EEF2F8'
const WORD = 0.4 // Helvetica's kerning closes the gap before T, V and Y; this opens it again

const PAGE = { size: 'A4', margin: 44 }
const WIDTH = 595.28 - PAGE.margin * 2
const BOTTOM = 841.89 - PAGE.margin - 18 // leave room for the footer line

const period = (w) => `${w.startYear} — ${w.endDate ? w.endYear : 'Present'}`

/* ── PDF ────────────────────────────────────────────────────────────────── */

function buildPdf() {
  const doc = new PDFDocument({
    size: PAGE.size,
    margin: PAGE.margin,
    bufferPages: true,
    pdfVersion: '1.7',
    // Tagged: headings, paragraphs and lists are marked as such, so screen
    // readers, applicant tracking systems and AI tools read it in order.
    tagged: true,
    lang: 'en',
    displayTitle: true,
    info: {
      Title: `${basics.name} — ${basics.label}`,
      Author: basics.name,
      Subject: basics.headline,
      Keywords: [
        ...skills.flatMap((s) => s.keywords),
        ...work.map((w) => w.position),
      ].join(', '),
      Creator: basics.url,
      Producer: basics.url,
    },
  })

  const out = fs.createWriteStream(path.join(publicDir, PDF_FILE))
  doc.pipe(out)

  const left = PAGE.margin
  const root = doc.struct('Document')
  doc.addStructure(root)

  /** Draw inside a tagged element: H1–H3, P, Link. */
  const tag = (type, draw, parent = root) => parent.add(doc.struct(type, draw))

  /** Lines and the footer carry no content, so readers are told to skip them. */
  const decoration = (draw) => {
    doc.markContent('Artifact', { type: 'Layout' })
    draw()
    doc.endMarkedContent()
  }

  /** Start a new page when the next block would not fit. */
  const room = (needed) => {
    if (doc.y + needed > BOTTOM) {
      doc.addPage()
      doc.y = PAGE.margin
    }
  }

  const rule = (color = RULE) => {
    const y = doc.y
    decoration(() =>
      doc.moveTo(left, y).lineTo(left + WIDTH, y).lineWidth(0.7).strokeColor(color).stroke()
    )
  }

  const font = (name, size, color = INK) =>
    doc.font(name === 'bold' ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(color)

  const bodyOptions = (width = WIDTH) => ({ width, lineGap: GAP, wordSpacing: WORD })

  const height = (text, width = WIDTH) => {
    font('regular', SIZE.body)
    return doc.heightOfString(text, bodyOptions(width))
  }

  const heading = (text) => {
    doc.y += 13
    room(80)
    tag('H2', () =>
      font('bold', SIZE.heading, SIGNAL).text(text, left, doc.y, { width: WIDTH, wordSpacing: WORD })
    )
    doc.y += 3
    rule()
    doc.y += 8
  }

  const para = (text) => {
    room(height(text))
    tag('P', () => font('regular', SIZE.body).text(text, left, doc.y, bodyOptions()))
  }

  /** "Label: text" bullets get a bold label, so the list can be scanned. */
  const splitLabel = (text) => {
    const m = /^([^:.]{2,24}): (.+)$/.exec(text)
    return m ? [m[1], m[2]] : [null, text]
  }

  const tile = (file, x, y, size) =>
    decoration(() => doc.image(path.join(publicDir, file), x, y, { width: size, height: size }))

  /** Roles without a logo get their initial, in the same shape. */
  const initial = (name, x, y, size) =>
    decoration(() => {
      doc.roundedRect(x, y, size, size, size * 0.18).fill(TINT)
      font('bold', size * 0.5, SIGNAL).text(name[0], x, y + size * 0.28, {
        width: size,
        align: 'center',
        lineBreak: false,
      })
    })

  /** A row of small labels, each with the tool's logo when there is one. */
  const chips = (names, x0, width, size = 8.6) => {
    const h = size + 8
    let x = x0
    let y = doc.y
    tag('P', () => {
      names.forEach((name, i) => {
        const icon = icons[name]
        const iconW = icon ? size + 3 : 0
        font('regular', size)
        const w = doc.widthOfString(name) + iconW + 12
        if (x + w > x0 + width) {
          x = x0
          y += h + 4
        }
        doc.roundedRect(x, y, w, h, 4).fill(TINT)
        if (icon) {
          doc.save().translate(x + 6, y + 4).scale(size / 24)
          doc.path(icon.path).fill(icon.color).restore()
        }
        font('regular', size).text(name + (i < names.length - 1 ? ' ' : ''), x + 6 + iconW, y + 4.6, {
          lineBreak: false,
        })
        x += w + 4.5
      })
    })
    doc.x = left
    doc.y = y + h
  }

  const INDENT = 12
  const bullets = (items, x0 = left) => {
    const width = WIDTH - (x0 - left) - INDENT
    const list = doc.struct('L')
    root.add(list)
    items.forEach((text) => {
      const [label, rest] = splitLabel(text)
      const h = height(text + (label ? '  ' : ''), width)
      room(h)
      const y = doc.y
      const item = doc.struct('LI')
      list.add(item)
      tag('Lbl', () => font('regular', SIZE.body, SIGNAL).text('•', x0, y, { width: INDENT }), item)
      tag(
        'LBody',
        () => {
          if (label) {
            font('bold', SIZE.body).text(`${label}: `, x0 + INDENT, y, { ...bodyOptions(width), continued: true })
            font('regular', SIZE.body).text(rest, bodyOptions(width))
          } else font('regular', SIZE.body).text(text, x0 + INDENT, y, bodyOptions(width))
        },
        item
      )
      item.end()
      doc.y = Math.max(y + h, doc.y) + 1.5
    })
    list.end()
  }

  /** "Company  |  details" on one line, company in bold. */
  const employer = (name, details, x, y, size) => {
    font('bold', size, SIGNAL)
    const w = doc.widthOfString(`${name} `, { wordSpacing: WORD })
    doc.text(`${name} `, x, y, { lineBreak: false, wordSpacing: WORD })
    font('regular', size, SLATE).text(`|  ${details}`, x + w + 3, y, { wordSpacing: WORD })
  }

  const TILE = 34
  const role = (w, items) => {
    const x0 = left + TILE + 12
    const width = WIDTH - TILE - 12
    room(40 + height(w.highlights[0], width - INDENT))
    const y = doc.y
    if (w.logo) tile(w.logo, left, y, TILE)
    else initial(w.name, left, y, TILE)
    tag('H3', () =>
      font('bold', SIZE.role).text(w.position, x0, y, { width, wordSpacing: WORD })
    )
    doc.y += 2
    tag('P', () => {
      employer(w.name, `${period(w)}  |  ${w.location}`, x0, doc.y, SIZE.meta)
    })
    doc.y = Math.max(doc.y + 4, y + 32)
    bullets(items, x0)
  }

  /* header ---------------------------------------------------------------- */
  doc.y = PAGE.margin
  const top = doc.y
  tag('H1', () => font('bold', 27).text(basics.name, left, top, { width: 320 }))
  doc.y += 3
  tag('P', () =>
    font('bold', SIZE.body, SIGNAL).text(basics.headline, left, doc.y, {
      width: 340,
      wordSpacing: WORD,
    })
  )
  const afterName = doc.y

  // The button: a link to the live site, where the full CV and projects are.
  const button = { w: 142, h: 40, x: left + WIDTH - 142, y: top + 2 }
  decoration(() => doc.roundedRect(button.x, button.y, button.w, button.h, 5).fill(SIGNAL))
  tag('Link', () => {
    font('bold', 11, '#FFFFFF').text('Visit my website', button.x, button.y + 8, {
      width: button.w,
      align: 'center',
    })
    font('regular', 9.5, '#FFFFFF').text('amerhamdan.com', button.x, button.y + 22, {
      width: button.w,
      align: 'center',
    })
  })
  doc.link(button.x, button.y, button.w, button.h, basics.url)

  /* contact --------------------------------------------------------------- */
  // Labelled, one item per cell, so nobody has to guess what a string is.
  doc.y = afterName + 12
  const contacts = [
    ['Email', basics.email, `mailto:${basics.email}`],
    ['Phone', basics.phone, `tel:${basics.phoneRaw}`],
    ['Location', `${basics.location.city}, ${basics.location.country}`],
    ['Website', 'amerhamdan.com', basics.url],
    ['GitHub', 'github.com/amerhamdan3', 'https://github.com/amerhamdan3'],
    ['LinkedIn', 'linkedin.com/in/amerhamdan3', 'https://www.linkedin.com/in/amerhamdan3/'],
  ]
  const contactTop = doc.y
  contacts.forEach(([label, value, link], i) => {
    const x = left + (i % 3) * (WIDTH / 3)
    const y = contactTop + Math.floor(i / 3) * 16
    tag('P', () => {
      font('bold', SIZE.meta).text(`${label}: `, x, y, { continued: true, width: WIDTH / 3 })
      font('regular', SIZE.meta, link ? SIGNAL : INK).text(value, { link: link ?? null })
    })
  })
  doc.y = contactTop + 2 * 16 + 4
  rule(SIGNAL)

  /* numbers --------------------------------------------------------------- */
  doc.y += 10
  const cellW = (WIDTH - 3 * 8) / 4
  const numbersTop = doc.y
  metrics.forEach((m, i) => {
    const x = left + i * (cellW + 8)
    decoration(() => doc.roundedRect(x, numbersTop, cellW, 44, 5).fill(TINT))
    tag('P', () => {
      font('bold', 16, SIGNAL).text(m.figure, x + 10, numbersTop + 7, { width: cellW - 14 })
      font('regular', 8.4, INK).text(m.label, x + 10, numbersTop + 27, { width: cellW - 12, lineBreak: false })
    })
  })
  doc.x = left
  doc.y = numbersTop + 44

  /* summary --------------------------------------------------------------- */
  heading('Summary')
  para(basics.summary)
  doc.y += 8
  chips(MAIN_TOOLS, left, WIDTH)

  /* experience ------------------------------------------------------------ */
  heading('Experience')
  featured.forEach((w, i) => {
    if (i > 0) doc.y += 9
    role(w, w.highlights.slice(0, FEATURED_BULLETS_IN_PDF[i] ?? 2))
  })

  /* selected projects: two cards to a row --------------------------------- */
  heading('Selected projects')
  const cardW = (WIDTH - 12) / 2
  const cardH = 96
  projects.slice(0, PROJECTS_IN_PDF).forEach((p, i) => {
    if (i % 2 === 0) {
      if (i > 0) doc.y += 10
      room(cardH)
    }
    const y = doc.y
    const x = left + (i % 2) * (cardW + 12)
    decoration(() =>
      doc.roundedRect(x, y, cardW, cardH, 6).lineWidth(0.8).strokeColor(RULE).stroke()
    )
    if (p.logo) tile(p.logo, x + 10, y + 10, 26)
    tag('H3', () =>
      font('bold', 10.5).text(p.shortName ?? p.name, x + 44, y + 11, { width: cardW - 52, lineBreak: false, wordSpacing: WORD })
    )
    tag('P', () =>
      font('regular', 8.6, SLATE).text(`${p.org}  |  ${p.period}`, x + 44, y + 25, { width: cardW - 52 })
    )
    tag('P', () =>
      font('regular', 9.2).text(p.short ?? p.description, x + 10, y + 44, {
        width: cardW - 20,
        lineGap: 1.6,
        wordSpacing: WORD,
      })
    )
    doc.y = y + cardH - 23
    chips(p.keywords.filter((k) => icons[k]).slice(0, 4), x + 10, cardW - 16, 7.8)
    doc.y = i % 2 === 0 && i < PROJECTS_IN_PDF - 1 ? y : y + cardH
  })
  doc.x = left

  /* earlier experience: two to a row -------------------------------------- */
  heading('Earlier experience')
  const colW = (WIDTH - 16) / 2
  const earlierH = 52
  earlier.forEach((w, i) => {
    if (i % 2 === 0) room(earlierH)
    const y = doc.y
    const x = left + (i % 2) * (colW + 16)
    tag('H3', () =>
      font('bold', 9.8).text(w.position, x, y, { width: colW, wordSpacing: WORD })
    )
    tag('P', () => {
      employer(w.name, period(w), x, y + 13, 8.6)
    })
    tag('P', () =>
      font('regular', 9).text(w.highlights[0], x, y + 25, { width: colW, lineGap: 1, wordSpacing: WORD })
    )
    doc.y = i % 2 === 0 && i < earlier.length - 1 ? y : y + earlierH
  })
  doc.x = left
  doc.y -= 4

  /* skills ---------------------------------------------------------------- */
  heading('Skills')
  const row = (label, value) => {
    const size = 9.4
    const options = { width: WIDTH, lineGap: 1.6, wordSpacing: WORD }
    font('regular', size)
    room(doc.heightOfString(`${label}:  ${value}`, options) + 3)
    tag('P', () => {
      font('bold', size).text(`${label}: `, left, doc.y, { ...options, continued: true })
      font('regular', size).text(value, options)
    })
    doc.y += 2.5
  }
  skills.forEach((group) => row(group.name, group.keywords.join(', ')))
  row('Spoken languages', languages.map((l) => `${l.language} (${l.fluency})`).join(', '))

  root.end()

  /* footers --------------------------------------------------------------- */
  const range = doc.bufferedPageRange()
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i)
    // Drawing below the bottom margin would make pdfkit append a fresh page,
    // so drop the margin for the duration of the footer.
    doc.page.margins.bottom = 0
    const y = 841.89 - PAGE.margin + 6
    decoration(() => {
      doc.moveTo(left, y - 8).lineTo(left + WIDTH, y - 8).lineWidth(0.6).strokeColor(RULE).stroke()
      font('regular', 8.5, SLATE)
      doc.text(`${basics.name}  |  ${basics.email}  |  amerhamdan.com`, left, y, {
        width: WIDTH * 0.75,
        lineBreak: false,
      })
      doc.text(`Page ${i + 1} of ${range.count}`, left + WIDTH * 0.75, y, {
        width: WIDTH * 0.25,
        align: 'right',
        lineBreak: false,
      })
    })
  }

  doc.flushPages()
  doc.end()
  return new Promise((resolve, reject) => {
    out.on('finish', resolve)
    out.on('error', reject)
  })
}

/* ── JSON Resume (schema v1.0.0) ────────────────────────────────────────── */

function buildJson() {
  const jsonResume = {
    $schema: 'https://raw.githubusercontent.com/jsonresume/resume-schema/v1.0.0/schema.json',
    basics: {
      name: basics.name,
      label: basics.headline,
      image: basics.image,
      email: basics.email,
      phone: basics.phone,
      url: basics.url,
      summary: basics.summary,
      location: {
        city: basics.location.city,
        region: basics.location.region,
        countryCode: basics.location.countryCode,
      },
      profiles: basics.profiles.map((p) => ({
        network: p.network,
        username: p.username,
        url: p.url,
      })),
    },
    work: work.map((w) => ({
      name: w.name,
      position: w.position,
      location: w.location,
      url: w.url,
      startDate: w.startDate,
      ...(w.endDate ? { endDate: w.endDate } : {}),
      summary: w.summary,
      highlights: w.highlights,
    })),
    projects: projects.map((p) => ({
      name: p.name,
      description: p.description,
      highlights: [p.outcome, ...p.highlights],
      keywords: p.keywords,
      url: p.url,
      entity: p.org,
      type: 'application',
    })),
    skills: skills.map((s) => ({ name: s.name, keywords: s.keywords })),
    languages,
    meta: {
      canonical: `${basics.url}/cv.json`,
      version: 'v1.0.0',
      lastModified: new Date().toISOString().slice(0, 10),
    },
  }
  fs.writeFileSync(path.join(publicDir, 'cv.json'), JSON.stringify(jsonResume, null, 2) + '\n')
}

/* ── plain text ─────────────────────────────────────────────────────────── */

function buildTxt() {
  const L = []
  const section = (t) => {
    L.push('', t.toUpperCase(), '='.repeat(t.length))
  }

  L.push(basics.name.toUpperCase())
  L.push(basics.headline)
  L.push(
    [
      basics.email,
      basics.phone,
      `${basics.location.city}, ${basics.location.country}`,
      basics.url,
      'github.com/amerhamdan3',
      'linkedin.com/in/amerhamdan3',
    ].join(' | ')
  )

  section('Summary')
  L.push(basics.summary)

  section('Experience')
  work.forEach((w) => {
    L.push('')
    L.push(`${w.position}`)
    L.push(`${w.name} | ${w.location} | ${period(w)}`)
    w.highlights.forEach((h) => L.push(`- ${h}`))
  })

  section('Selected projects')
  projects.forEach((p) => {
    L.push('')
    L.push(`${p.name} (${p.org}, ${p.period}) — ${p.outcome}`)
    L.push(p.description)
    L.push(`Stack: ${p.keywords.join(', ')}`)
  })

  section('Skills')
  skills.forEach((s) => L.push(`${s.name}: ${s.keywords.join(', ')}`))

  section('Languages')
  languages.forEach((l) => L.push(`${l.language}: ${l.fluency}`))

  fs.writeFileSync(path.join(publicDir, TXT_FILE), L.join('\n') + '\n')
}

/**
 * A file in public/ named <route>.txt is destroyed by the static export without
 * any warning. Fail the build instead of shipping React internals in place of
 * the CV.
 */
function assertNoRouteCollision() {
  const appDir = path.join(root, 'app')
  const routes = fs
    .readdirSync(appDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('_'))
    .map((entry) => entry.name)

  for (const file of ['index', ...routes].map((route) => `${route}.txt`)) {
    if (fs.existsSync(path.join(publicDir, file))) {
      throw new Error(
        `public/${file} collides with the RSC payload the static export writes for that route. ` +
          `Rename it — the export would overwrite it and nobody would notice.`
      )
    }
  }
}

/* ── llms.txt ───────────────────────────────────────────────────────────── */

function buildLlmsTxt() {
  const current = work.filter((w) => !w.endDate)
  const out = `# ${basics.name}

> ${basics.headline}. Based in ${basics.location.city}, ${basics.location.country}. ${basics.availability}

${basics.summary}

## Contact
- Email: ${basics.email}
- Phone: ${basics.phone}
- Website: ${basics.url}
${basics.profiles.map((p) => `- ${p.network}: ${p.url}`).join('\n')}

## Currently
${current.map((w) => `- ${w.position}, ${w.name} (${period(w)}) — ${w.summary}`).join('\n')}

## Full CV
- [PDF](${basics.url}/${PDF_FILE}): formatted CV for humans and applicant tracking systems
- [JSON](${basics.url}/cv.json): JSON Resume schema v1.0.0, the structured source of record
- [Plain text](${basics.url}/${TXT_FILE}): unstyled text of the whole CV
- [HTML](${basics.url}/cv): the same CV as a web page

## Core skills
${skills.map((s) => `- ${s.name}: ${s.keywords.join(', ')}`).join('\n')}

## Languages
${languages.map((l) => `- ${l.language}: ${l.fluency}`).join('\n')}
`
  fs.writeFileSync(path.join(publicDir, 'llms.txt'), out)
}

/* ── run ────────────────────────────────────────────────────────────────── */

fs.mkdirSync(publicDir, { recursive: true })
assertNoRouteCollision()
buildJson()
buildTxt()
buildLlmsTxt()
await buildPdf()

const size = (f) => (fs.statSync(path.join(publicDir, f)).size / 1024).toFixed(1) + ' KB'
console.log('CV built from data/resume.json:')
for (const f of [PDF_FILE, TXT_FILE, 'cv.json', 'llms.txt']) {
  console.log(`  public/${f.padEnd(22)} ${size(f)}`)
}
