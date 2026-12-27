// Consent forms (meeting of 24 Nov 2026): the organisers' two forms, Form A for anyone 20 or over on the first day of
// the Olympiad and Form B (a parent or guardian signs) for anyone younger; Team Leaders, jury and volunteers sign Form A. Adults under Thai law are 20 or over (IOL
// Board, 21 Dec 2026; the forms said 18 until then). The forms are the professor's HTML, printed
// once to blank A4 PDFs (server/assets/consent, with layout.json saying where each field is). For each person the
// server writes their name and country in and adds boxes that can be typed in and ticked: the signature, the date,
// the parent's name and the consent choice. The forms can also be printed, signed by hand and photographed. Nobody
// reads the signed files: they are kept as evidence, and the national representative's tick for each person in the
// portal is what counts.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import fontkit from '@pdf-lib/fontkit'
import { PDFDocument, rgb } from 'pdf-lib'
import PDFKit from 'pdfkit'

const asset = (name) => fileURLToPath(new URL(`./assets/${name}`, import.meta.url))
const layout = JSON.parse(readFileSync(asset('consent/layout.json'), 'utf8'))
const templates = { adult: readFileSync(asset('consent/consent-adult.pdf')), under20: readFileSync(asset('consent/consent-under20.pdf')) }
const fontBytes = readFileSync(asset('fonts/NotoSans-Regular.ttf'))
// Thai names (recheck of 30 Nov 2026): Noto Sans has no Thai letters; Noto Sans Thai has Thai, Latin and digits.
const thaiFontBytes = readFileSync(asset('fonts/NotoSansThai-Medium.ttf'))
const hasThai = (text) => /[\u0E00-\u0E7F]/.test(String(text ?? ''))
// pdf-lib sets text without shaping, so Thai vowel and tone marks landed beside their letter instead of above or below
// it. Thai text is laid out with fontkit (which applies the font's mark positioning) and drawn glyph by glyph.
const thaiShaper = fontkit.create(thaiFontBytes)
// Chinese, Japanese and Korean names (1 Dec 2026): Noto Sans SC (Chinese, Japanese kanji and kana) and Noto Sans KR
// (Korean). pdf-lib loses some of these fonts' letters when it embeds only the ones used, and the whole font is 6-10 MB,
// so the name is set by PDFKit (as on the badges and the invoice), which embeds them correctly, and placed on the form.
const cjkFontFiles = { chinese: asset('fonts/NotoSansSC-Regular.ttf'), korean: asset('fonts/NotoSansKR-Regular.ttf') }
const cjkScript = (text) => {
  const value = String(text ?? '')
  if (/\p{scx=Hangul}/u.test(value)) return 'korean'
  return /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\u3000-\u303F\uFF00-\uFFEF]/u.test(value) ? 'chinese' : null
}

/** Ages are counted on the first day of the Olympiad. */
export const CONSENT_AGE_DAY = '2027-07-21'
/** The age of majority under Thai law (IOL Board, 21 Dec 2026). */
export const ADULT_AGE = 20

/** Age in whole years on a day, from a date of birth (a Date or YYYY-MM-DD). */
export function ageOn(dateOfBirth, day = CONSENT_AGE_DAY) {
  const birth = typeof dateOfBirth === 'string' ? dateOfBirth.slice(0, 10) : dateOfBirth.toISOString().slice(0, 10)
  const [by, bm, bd] = birth.split('-').map(Number)
  const [y, m, d] = day.split('-').map(Number)
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0)
}

/** Roles held by adults only: their form is always Form A (IOL Board, 26 Dec 2026: a jury member was given the minors' form). */
const ADULT_ROLES = ['team_leader', 'jury', 'volunteer']
/** Which form a person signs: 'adult', 'under20', or null while their date of birth is not in yet. */
export function consentFormKind(member) {
  if (!member.date_of_birth) return null
  if (ADULT_ROLES.includes(member.role)) return 'adult'
  return ageOn(member.date_of_birth) >= ADULT_AGE ? 'adult' : 'under20'
}

/** The name written on the form: as on certificates, else as in the passport, else the name in the portal. */
export const consentName = (member) => (member.official_name || member.passport_name || member.display_name || '').trim()

/** The file's name, as agreed: the person's name and surname, then the country, e.g. IOL2027-Consent_Somchai-Boonmee_Thailand.pdf. */
export function consentFileName(member, country) {
  const part = (text) => String(text ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  // A name written in Thai has no Latin letters for the file name: the passport (or ID card) name, in English, is used.
  const name = [consentName(member), member.passport_name, member.display_name].map(part).find(Boolean) ?? 'person'
  return `IOL2027-Consent_${name}_${part(country) || 'IOL2027'}.pdf`
}

/** A field's line with `text` set in a Chinese or Korean font, as a one-page PDF the size of the line (and 10 pt above). */
function cjkLine(text, script, box) {
  const height = box.h + 10
  const doc = new PDFKit({ size: [box.w, height], margin: 0 })
  doc.registerFont('cjk', cjkFontFiles[script])
  doc.font('cjk')
  let size = 10.5
  while (size > 6.5 && doc.fontSize(size).widthOfString(text) > box.w - 6) size -= 0.5
  // pdf-lib draws the other names with their baseline 4 pt above the bottom of the line; so does this.
  doc.fontSize(size).fillColor('#1a1a1a').text(text, 3, height - 4, { lineBreak: false, baseline: 'alphabetic' })
  const chunks = []
  doc.on('data', (chunk) => chunks.push(chunk))
  const done = new Promise((resolve, reject) => { doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject) })
  doc.end()
  return done
}

/** Writes text into a field's line, made smaller if it would not fit. */
function writeIn(page, font, box, text) {
  let size = 10.5
  if (hasThai(text)) {
    const run = thaiShaper.layout(text)
    while (size > 6.5 && (run.advanceWidth * size) / thaiShaper.unitsPerEm > box.w - 6) size -= 0.5
    const scale = size / thaiShaper.unitsPerEm
    let x = box.x + 3
    run.glyphs.forEach((glyph, i) => {
      const { xAdvance, xOffset, yOffset } = run.positions[i]
      const chars = String.fromCodePoint(...glyph.codePoints)
      if (chars.trim()) page.drawText(chars, { x: x + xOffset * scale, y: box.y + 4 + yOffset * scale, size, font, color: rgb(0.1, 0.1, 0.1) })
      x += xAdvance * scale
    })
    return
  }
  while (size > 6.5 && font.widthOfTextAtSize(text, size) > box.w - 6) size -= 0.5
  page.drawText(text, { x: box.x + 3, y: box.y + 4, size, font, color: rgb(0.1, 0.1, 0.1) })
}

/**
 * One person's form as a PDF (a Buffer). `member` is a members row (with date_of_birth), `country` the delegation's
 * country or territory (for a jury member or volunteer: "IOL 2027 jury" or "IOL 2027 volunteers").
 */
export async function consentPdf(member, country) {
  const kind = consentFormKind(member)
  if (!kind) throw new Error('No date of birth, so the form cannot be chosen.')
  const doc = await PDFDocument.load(templates[kind])
  doc.registerFontkit(fontkit)
  const latinFont = await doc.embedFont(fontBytes, { subset: true })
  // Embedded whole (48 KB), not as a subset: the fillable lines (the parent's name, the date) then take whatever is
  // typed in them, Thai or accented Latin, and not only the letters already printed.
  const thaiFont = await doc.embedFont(thaiFontBytes, { subset: false })
  const font = thaiFont
  const page = doc.getPage(0)
  const form = doc.getForm()
  const { lines, boxes } = layout[kind]
  // Form A: 01 the attendee's name and 02 the country are written in; 03 (the signature) and 04 (the date) are left to
  // fill. Form B: 02 the participant's name and 03 the country are written in; the parent's name (01 and 04) and the
  // date (05) are left to fill, as the organisers do not know the parent's name.
  const filled = kind === 'adult' ? { 0: consentName(member), 1: country } : { 1: consentName(member), 2: country }
  for (const [i, box] of lines.entries()) {
    if (filled[i] === undefined) continue
    const cjk = cjkScript(filled[i])
    if (!cjk) { writeIn(page, hasThai(filled[i]) ? thaiFont : latinFont, box, filled[i]); continue }
    const [set] = await doc.embedPdf(await cjkLine(filled[i], cjk, box))
    page.drawPage(set, { x: box.x, y: box.y })
  }
  lines.forEach((box, i) => {
    if (filled[i] !== undefined) return
    // Named after the line it fills, which PDF viewers show as the field's tooltip (review of 27 Nov 2026).
    const base = String(box.label ?? `Field ${i + 1}`).replace(/\./g, '')
    const name = form.getFields().some((f) => f.getName() === base) ? `${base} (${i + 1})` : base
    const field = form.createTextField(name)
    field.addToPage(page, { x: box.x, y: box.y + 1.5, width: box.w, height: box.h - 1.5, font, borderWidth: 0, borderColor: undefined, backgroundColor: undefined, textColor: rgb(0.1, 0.1, 0.1) })
    field.setFontSize(10)
  })
  // The consent statement: tick one box.
  const choice = form.createRadioGroup('consent')
  boxes.forEach((box, i) => choice.addOptionToPage(i === 0 ? 'I consent' : 'I do not consent', page, { x: box.x, y: box.y, width: box.w, height: box.h, borderWidth: 0, borderColor: undefined, backgroundColor: undefined, textColor: rgb(0.41, 0.12, 0.48) }))
  form.updateFieldAppearances(font)
  doc.setTitle(`IOL 2027 consent form: ${consentName(member)} (${country})`)
  doc.setAuthor('IOL 2027 Organising Committee')
  return Buffer.from(await doc.save())
}
