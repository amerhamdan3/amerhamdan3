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

const { basics, work, projects, skills, languages } = resume
const featured = work.filter((w) => w.featured)
const earlier = work.filter((w) => !w.featured)

/* ── design tokens, matched to the site ─────────────────────────────────── */
const INK = '#112D4E'
const SLATE = '#52667D'
const RULE = '#BDC7D7'
const SIGNAL = '#36649C'

const PDF_FILE = 'Amer-Hamdan-CV.pdf'
const TXT_FILE = 'Amer-Hamdan-CV.txt'

// Set for reading, not for cramming: the PDF runs to three pages. The site and
// the text version carry every project and every bullet.
const PROJECTS_IN_PDF = 3
const EARLIER_BULLETS_IN_PDF = 1
// By position, newest role first: the two newest in full, three points for the rest.
const FEATURED_BULLETS_IN_PDF = [10, 8, 3, 3, 3, 2]

const SIZE = { body: 10.5, meta: 9.5, role: 12.5, heading: 11 }
const GAP = 2.4 // extra space between the lines of a paragraph or bullet
const WORD = 0.4 // Helvetica's kerning closes the gap before T, V and Y; this opens it again

const PAGE = { size: 'A4', margin: 46 }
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
    doc.y += 15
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

  const INDENT = 13
  const bullets = (items) => {
    const list = doc.struct('L')
    root.add(list)
    items.forEach((text) => {
      const h = height(text, WIDTH - INDENT)
      room(h)
      const y = doc.y
      const item = doc.struct('LI')
      list.add(item)
      tag('Lbl', () => font('regular', SIZE.body, SIGNAL).text('•', left, y, { width: INDENT }), item)
      tag(
        'LBody',
        () => font('regular', SIZE.body).text(text, left + INDENT, y, bodyOptions(WIDTH - INDENT)),
        item
      )
      item.end()
      doc.y = y + h + 2
    })
    list.end()
  }

  const firstBullet = (w) => height(w.highlights[0], WIDTH - INDENT)

  const role = (w, items, size) => {
    room(42 + firstBullet(w))
    tag('H3', () =>
      font('bold', size).text(`${w.position}, ${w.name}`, left, doc.y, {
        width: WIDTH,
        wordSpacing: WORD,
      })
    )
    doc.y += 2
    tag('P', () =>
      font('regular', SIZE.meta, SLATE).text(`${period(w)}  |  ${w.location}`, left, doc.y, {
        width: WIDTH,
        wordSpacing: WORD,
      })
    )
    doc.y += 5
    bullets(items)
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
    const x = left + (i % 2) * (WIDTH / 2)
    const y = contactTop + Math.floor(i / 2) * 16
    tag('P', () => {
      font('bold', SIZE.meta).text(`${label}: `, x, y, { continued: true, width: WIDTH / 2 })
      font('regular', SIZE.meta, link ? SIGNAL : INK).text(value, { link: link ?? null })
    })
  })
  doc.y = contactTop + 3 * 16 + 4
  rule(SIGNAL)

  /* summary --------------------------------------------------------------- */
  heading('Summary')
  para(basics.summary)

  /* experience ------------------------------------------------------------ */
  heading('Experience')
  featured.forEach((w, i) => {
    if (i > 0) doc.y += 11
    role(w, w.highlights.slice(0, FEATURED_BULLETS_IN_PDF[i] ?? 2), SIZE.role)
  })

  /* earlier experience ---------------------------------------------------- */
  heading('Earlier experience')
  earlier.forEach((w, i) => {
    if (i > 0) doc.y += 9
    role(w, w.highlights.slice(0, EARLIER_BULLETS_IN_PDF), 11.5)
  })

  /* selected projects ----------------------------------------------------- */
  heading('Selected projects')
  projects.slice(0, PROJECTS_IN_PDF).forEach((p, i) => {
    if (i > 0) doc.y += 10
    const stack = `Built with: ${p.keywords.join(', ')}`
    room(34 + height(p.description) + height(stack))
    tag('H3', () =>
      font('bold', 11.5).text(p.name, left, doc.y, {
        width: WIDTH,
        wordSpacing: WORD,
        ...(p.url ? { link: p.url } : {}),
      })
    )
    doc.y += 2
    const meta = [p.org === p.name ? null : p.org, p.period, p.outcome].filter(Boolean)
    tag('P', () =>
      font('regular', SIZE.meta, SLATE).text(meta.join('  |  '), left, doc.y, {
        width: WIDTH,
        link: null,
        wordSpacing: WORD,
      })
    )
    doc.y += 4
    para(p.description)
    tag('P', () =>
      font('regular', SIZE.meta, SLATE).text(stack, left, doc.y, { width: WIDTH, lineGap: 2, wordSpacing: WORD })
    )
  })

  /* skills ---------------------------------------------------------------- */
  heading('Skills')
  const row = (label, value) => {
    room(height(`${label}: ${value}`) + 4)
    tag('P', () => {
      font('bold', SIZE.body).text(`${label}: `, left, doc.y, { ...bodyOptions(), continued: true })
      font('regular', SIZE.body).text(value, bodyOptions())
    })
    doc.y += 4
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
