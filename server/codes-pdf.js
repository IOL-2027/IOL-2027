// The countries' invitation codes as one PDF, for the secretariat to pass on (meeting of 24 Dec 2026): a list of each
// country with its code, and what the contact does with it.
import PDFDocument from 'pdfkit'
import { fontFor, registerFonts } from './invoice-pdf.js'

/** invites: invite_codes rows, in the order to print. */
export function codesPdf({ invites, portalUrl, madeOn = new Date() }) {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 50, bottom: 50, left: 50, right: 50 }, bufferPages: true, info: { Title: 'IOL 2027 invitation codes', Author: 'IOL 2027' } })
  registerFonts(doc)
  const chunks = []
  doc.on('data', (chunk) => chunks.push(chunk))
  const done = new Promise((resolve, reject) => { doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject) })
  const left = 50
  const width = doc.page.width - 100
  const bottom = doc.page.height - 74
  const ink = '#160c1b'
  const muted = '#574e5c'
  const write = (text, font, size, x, y, options = {}) => { doc.font(fontFor(font, text)).fontSize(size).text(text, x, y, options); return doc.y }

  doc.fillColor(ink)
  let y = write('IOL 2027 invitation codes', 'Bold', 20, left, 50, { width }) + 6
  doc.fillColor(muted)
  y = write(`${invites.length} ${invites.length === 1 ? 'country or territory' : 'countries and territories'}, ${madeOn.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' })}`, 'Regular', 10.5, left, y, { width }) + 12
  doc.fillColor(ink)
  for (const line of [
    'Send each code only to the official contact of its country or territory. Please do not send this whole list to a country.',
    'Each code creates one account, for the national representative, and works once.',
    `Registration opens on 18 January 2027 at ${portalUrl.replace(/^https?:\/\//, '')}. The contact chooses to create an account there and enters the code.`,
  ]) y = write(line, 'Regular', 10.5, left, y, { width, lineGap: 2 }) + 4
  y += 12

  const widths = [width * 0.36, width * 0.34, width * 0.3]
  const pad = 7
  const row = (cells, { head = false } = {}) => {
    const size = head ? 9.5 : 10.5
    const height = Math.max(...cells.map((cell, i) => doc.font(fontFor(cell.bold || head ? 'Bold' : 'Regular', cell.text)).fontSize(size).heightOfString(cell.text, { width: widths[i] - pad * 2 }))) + pad * 2
    if (!head && y + height > bottom) { doc.addPage(); y = 50; header() }
    let x = left
    cells.forEach((cell, i) => {
      doc.fillColor(head ? muted : ink)
      write(cell.text, cell.bold || head ? 'Bold' : 'Regular', size, x + pad, y + pad, { width: widths[i] - pad * 2 })
      x += widths[i]
    })
    y += height
    doc.moveTo(left, y).lineTo(left + width, y).lineWidth(head ? 1 : 0.5).strokeColor(head ? ink : '#ddd6cb').stroke()
  }
  const header = () => row([{ text: 'Country or territory' }, { text: 'Organisation' }, { text: 'Invitation code' }], { head: true })
  header()
  for (const invite of invites) row([{ text: invite.country_territory, bold: true }, { text: invite.accredited_organisation || '' }, { text: invite.code, bold: true }])

  // Page numbers last, once it is known how many there are.
  const { count } = doc.bufferedPageRange()
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i)
    doc.page.margins.bottom = 0
    doc.fillColor(muted)
    write(`Confidential · IOL 2027 · Page ${i + 1} of ${count}`, 'Regular', 9, left, doc.page.height - 44, { width, align: 'center', lineBreak: false })
  }
  doc.end()
  return done
}
