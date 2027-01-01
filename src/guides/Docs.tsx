// Guides and answers at /docs (1 Jan 2027): how registration works for national representatives, jury members and
// volunteers, and the common questions. For the people who take part only; the staff's guides are not on the website.
// The words are in the .md files beside this one (parse.ts says how they are written).
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, ChevronDown, CircleAlert, Printer } from 'lucide-react'
import { withLinks } from '../peoplePages'
import { feeTable } from '../siteData'
import faqText from './faq.md?raw'
import juryText from './jury.md?raw'
import representativesText from './national-representatives.md?raw'
import { parseGuide, questionsOf, type Block, type Guide } from './parse'
import pictureSizes from './pictures.json'
import volunteersText from './volunteers.md?raw'
import './guides.css'

export type DocsPageId = 'national-representatives' | 'jury' | 'volunteers' | 'faq'

const guides: { page: DocsPageId; label: string; detail: string }[] = [
  { page: 'national-representatives', label: 'For national representatives', detail: 'Register your country or territory, step by step, with pictures of each page.' },
  { page: 'jury', label: 'For jury members', detail: 'Register for the jury: your details and photo, your room and your flights.' },
  { page: 'volunteers', label: 'For volunteers', detail: 'How to apply and, if you are chosen, how to register.' },
  { page: 'faq', label: 'Questions and answers', detail: 'Short answers on registration, fees, visas, travel and the week in Bangkok.' },
]
const texts: Record<DocsPageId, string> = { 'national-representatives': representativesText, jury: juryText, volunteers: volunteersText, faq: faqText }
/** The questions on the first page of /docs, by their id in faq.md. */
const common = ['no-code', 'names-later', 'early-bird', 'cost', 'visa', 'airport', 'change-contestant', 'dress-code']

const sizes = pictureSizes as Record<string, number[]>
// The guides name the site's full address, for the printed copy; here the links stay on this site.
const here = (text: string) => text.replaceAll('](https://iol2027.ioling.org/', '](/')
/** A number stays on the line of the word it belongs to: USD 400, IOL 2027, 21 July, 10 MB. */
const together = (text: string) => text.replace(/\b(USD|IOL) (?=\d)/g, '$1\u00a0').replace(/(\d) (?=(January|March|April|May|June|July|MB)\b)/g, '$1\u00a0')

/** A line of a guide: **bold**, links and email addresses. */
function Line({ children }: { children: string }) {
  return <>{together(here(children)).split('**').map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : <Fragment key={i}>{withLinks(part)}</Fragment>))}</>
}

// The fee table of siteData.ts as one plain table; the Fees & deadlines page shows the same amounts larger.
function FeeRows() {
  const { categories, periods: [early, regular], extras } = feeTable
  const usd = (amount: number | null) => (amount === null ? 'N/A' : `USD ${amount.toLocaleString('en-US')}`)
  return <div className="guide-table"><table>
    <thead><tr><th scope="col">Country or territory</th><th scope="col" /><th scope="col">{early.name}<small>{early.dates}</small></th><th scope="col">{regular.name}<small>{regular.dates}</small></th></tr></thead>
    <tbody>
      {categories.map((category, c) => early.rows.map((row, r) => row.prices[c] !== null && <tr key={`${category.name}-${row.label}`}>
        {(r === 0) && <th scope="rowgroup" rowSpan={early.rows.filter((x) => x.prices[c] !== null).length}>{category.name}{category.group && <small>{category.group}</small>}</th>}
        <td>{row.label}</td><td>{usd(row.prices[c])}</td><td>{usd(regular.rows[r].prices[c])}</td>
      </tr>))}
      {extras.map((extra) => <tr key={extra.label}><th scope="row" colSpan={2}>{extra.label}{extra.note && <small>{extra.note}</small>}</th><td>{usd(extra.price)}</td><td>{usd(extra.price)}</td></tr>)}
    </tbody>
  </table></div>
}

function Picture({ src, alt, legend }: Extract<Block, { kind: 'picture' }>) {
  const address = `/assets/guides/${src}`
  const [width, height] = sizes[src] ?? []
  // Drawn at twice the size it is shown, so it stays sharp; a narrow one is not stretched to the whole column.
  return <figure className="guide-picture" style={{ maxWidth: width && width / 2 }}>
    <a href={address} target="_blank" rel="noreferrer" title="Open the picture at full size"><img src={address} alt={alt} width={width} height={height} loading="lazy" decoding="async" /></a>
    {legend.length > 0 && <figcaption><ol>{legend.map((line) => <li key={line}><span><Line>{line}</Line></span></li>)}</ol></figcaption>}
  </figure>
}

function Blocks({ blocks }: { blocks: Block[] }) {
  return <>{blocks.map((block, i) => {
    switch (block.kind) {
      case 'heading': return <h3 key={i} id={block.id}>{block.text}</h3>
      case 'text': return <p key={i}><Line>{block.text}</Line></p>
      case 'note': return <p key={i} className="guide-note"><CircleAlert size={20} aria-hidden="true" /><span><Line>{block.text}</Line></span></p>
      case 'bullets': return <ul key={i}>{block.items.map((item) => <li key={item}><Line>{item}</Line></li>)}</ul>
      case 'steps': return <ol key={i} start={block.start}>{block.items.map((item) => <li key={item}><Line>{item}</Line></li>)}</ol>
      case 'table': return <div key={i} className="guide-table"><table>
        <thead><tr>{block.head.map((cell) => <th key={cell} scope="col">{cell}</th>)}</tr></thead>
        <tbody>{block.rows.map((row) => <tr key={row[0]}>{row.map((cell, c) => (c ? <td key={c}><Line>{cell}</Line></td> : <th key={c} scope="row"><Line>{cell}</Line></th>))}</tr>)}</tbody>
      </table></div>
      case 'picture': return <Picture key={i} {...block} />
      case 'fees': return <FeeRows key={i} />
    }
  })}</>
}

/** The list of sections beside the text, with the one being read marked; folded above the text on small screens. */
function Contents({ guide }: { guide: Guide }) {
  const [reading, setReading] = useState('')
  const folded = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const parts = guide.sections.map(({ id }) => document.getElementById(id)).filter((part) => part !== null)
    const inView = new Set<string>()
    const watch = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) inView[isIntersecting ? 'add' : 'delete'](target.id)
      setReading((now) => guide.sections.find(({ id }) => inView.has(id))?.id ?? now)
    }, { rootMargin: '-150px 0px -60% 0px' })
    parts.forEach((part) => watch.observe(part))
    return () => watch.disconnect()
  }, [guide])
  const list = <ol>{guide.sections.map(({ id, title }) => <li key={id}><a href={`#${id}`} aria-current={reading === id ? 'location' : undefined} onClick={() => { if (folded.current) folded.current.open = false }}>{title}</a></li>)}</ol>
  return <>
    <nav className="guide-contents" aria-label="On this page">{list}</nav>
    <details className="guide-contents-folded" ref={folded}><summary>On this page<ChevronDown size={18} aria-hidden="true" /></summary><nav aria-label="On this page">{list}</nav></details>
  </>
}

/** Opens the answer the address points at, and brings the place into view. */
function useAddressed() {
  useEffect(() => {
    const show = () => {
      const target = document.getElementById(decodeURIComponent(window.location.hash.slice(1)))
      if (!target) return
      if (target instanceof HTMLDetailsElement) target.open = true
      target.scrollIntoView()
    }
    show()
    window.addEventListener('hashchange', show)
    return () => window.removeEventListener('hashchange', show)
  }, [])
}

/** Pictures further down load as they come near; paper needs all of them first. */
async function printGuide() {
  const pictures = [...document.querySelectorAll<HTMLImageElement>('.guide-picture img')]
  pictures.forEach((picture) => { picture.loading = 'eager' })
  await Promise.allSettled(pictures.map((picture) => picture.decode()))
  window.print()
}

function GuideText({ guide }: { guide: Guide }) {
  return <>
    <button type="button" className="guide-tool" onClick={printGuide}><Printer size={17} aria-hidden="true" />Print or save as PDF</button>
    {guide.sections.map((section) => <section key={section.id} id={section.id}><h2>{section.title}</h2><Blocks blocks={section.blocks} /></section>)}
  </>
}

function Answers({ guide }: { guide: Guide }) {
  const [allOpen, setAllOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const openAll = () => { box.current?.querySelectorAll('details').forEach((question) => { question.open = !allOpen }); setAllOpen(!allOpen) }
  return <div ref={box}>
    <button type="button" className="guide-tool" onClick={openAll}>{allOpen ? 'Close all answers' : 'Open all answers'}</button>
    {guide.sections.map((section) => <section key={section.id} id={section.id}><h2>{section.title}</h2>
      {questionsOf(section).map(({ id, text, answer }) => <details key={id} id={id} className="guide-question">
        {/* The address follows the question someone opens, so it can be copied and sent. */}
        <summary onClick={(e) => { if (!(e.currentTarget.parentElement as HTMLDetailsElement).open) window.history.replaceState(null, '', `#${id}`) }}><h3>{text}</h3><ChevronDown size={20} aria-hidden="true" /></summary>
        <div><Blocks blocks={answer} /></div>
      </details>)}
    </section>)}
  </div>
}

const Intro = ({ title, children }: { title: string; children: ReactNode }) => <section className="page-intro grain guide-intro"><h1>{title}</h1><p className="lede">{children}</p></section>

function Links({ links }: { links: typeof guides }) {
  return <section className="section-links wrap">{links.map((link) => <a key={link.page} href={`/docs/${link.page}`}><div><h2>{link.label}</h2><p>{link.detail}</p></div><ArrowRight size={21} /></a>)}</section>
}

function Overview() {
  const questions = parseGuide(faqText).sections.flatMap(questionsOf)
  return <>
    <Intro title="Guides and answers.">How to register for IOL 2027, step by step, and answers to common questions.</Intro>
    <Links links={guides} />
    <section className="two-col wrap guide-common"><div><h2>Common questions</h2></div><div>
      <ul>{common.map((id) => questions.find((question) => question.id === id)).filter((question) => question !== undefined).map(({ id, text }) => <li key={id}><a href={`/docs/faq#${id}`}>{text}<ArrowRight size={17} aria-hidden="true" /></a></li>)}</ul>
      <a className="text-link" href="/docs/faq">All questions and answers <ArrowRight size={16} /></a>
    </div></section>
  </>
}

export default function Docs({ page }: { page?: DocsPageId }) {
  useAddressed()
  const guide = page && parseGuide(texts[page])
  useEffect(() => { document.title = `${guide ? guide.title : 'Guides and answers'} · IOL 2027` }, [guide?.title])
  return <>
    {guide ? <>
      <Intro title={guide.title}>{guide.intro}</Intro>
      <div className="guide wrap"><Contents guide={guide} /><div className="guide-text">{page === 'faq' ? <Answers guide={guide} /> : <GuideText guide={guide} />}</div></div>
      <Links links={guides.filter((other) => other.page !== page)} />
    </> : <Overview />}
    <section className="contact-panel wrap guide-contact"><div><h2>Still have a question?</h2><a className="contact-email" href="mailto:iol2027.th@gmail.com">iol2027.th@gmail.com</a></div><div className="prose"><p>Please put your country or territory in the subject line, so that your message reaches the right team.</p></div></section>
  </>
}
