import { Fragment, lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowRight, ArrowUpRight, Building2, Bus, Camera, Car, Check, ChevronDown, ChevronLeft, ChevronRight, Clock, Compass, ExternalLink, Footprints, Hotel, Landmark, Languages, Mail, MapPin, Maximize2, Menu, Pause, PenTool, PlaneLanding, PlaneTakeoff, Play, Scale, Search, Sparkles, Stamp, Trophy, User, Users, Volume2, X } from 'lucide-react'
import { confirmedSponsors, event, feeTable, homeBaseRoute, schedule, venues, type ScheduleVenue } from './siteData'
import { dayAlbums, type VenueAlbumId } from './galleryAlbums'
import type { DocsPageId } from './guides/Docs'
import { initials, PageProse, peoplePages, type PageText, type PeoplePageId, type SitePerson } from './peoplePages'
import { committeeHeading, committees, royalPatron } from './committeeData'
import thaiPhrases from './thaiPhrases.json'
import { placeholderPagesShown, portalUrl, registrationOpen, sponsorsShown } from './launch'
import { olympiads, socialLinks, workingLanguages } from './aboutData'
import { GrowthChart, HostMap } from './AboutVisuals'

// Only the Volunteers page needs the form and its list of countries.
const VolunteerForm = lazy(() => import('./VolunteerForm'))
// The guides and the questions and answers bring their own text and pictures.
const Docs = lazy(() => import('./guides/Docs'))

// overview names the parent page as the first link in its dropdown: many people only hover a menu heading and never
// click it, so the heading's own page has to be in the list too.
type NavItem = { label: string; href: string; external?: boolean; overview?: string; children?: { label: string; href: string }[] }

// Sections that are still placeholders; hidden on the public site until launch (src/launch.ts). The Gallery has real
// photos of the venues since 29 Oct 2026, so it is shown everywhere.
const placeholderSections = ['/sponsors', '/people']
const hiddenSections = [...(placeholderPagesShown ? [] : placeholderSections), ...(sponsorsShown ? [] : ['/sponsors'])]

const navigation: NavItem[] = [
  { label: 'Home', href: '/' },
  { label: 'About', href: '/about', overview: 'About the IOL', children: [
    { label: 'Host: Thailand', href: '/about/thailand' },
    { label: 'Useful Thai', href: '/about/thai-language' },
    { label: 'Important dates', href: '/about/important-dates' },
  ] },
  { label: 'Hosts', href: '/hosts' },
  { label: 'Sponsors', href: '/sponsors' },
  { label: 'Registration', href: '/registration', overview: 'Registration overview', children: [
    { label: 'How to register', href: '/registration/how-to-register' },
    { label: 'Fees & deadlines', href: '/registration/fees-deadlines' },
    { label: 'Visa & invitation letters', href: '/registration/visas' },
    { label: 'Guides & FAQ', href: '/docs' },
    ...(registrationOpen ? [{ label: 'Registration portal', href: portalUrl }] : []),
  ] },
  { label: 'Event guide', href: '/event-guide', overview: 'Event guide overview', children: [
    { label: 'Schedule & venues', href: '/programme' },
    { label: 'Accommodation', href: '/event-guide/accommodation' },
    { label: 'Transportation', href: '/event-guide/transportation' },
    { label: 'Guidebook', href: '/event-guide/guidebook' },
  ] },
  { label: 'Results', href: 'https://ioling.org/results/by_year/', external: true },
  { label: 'Gallery', href: '/gallery' },
  { label: 'People', href: '/people', overview: 'People overview', children: [
    { label: 'Committee', href: '/people/committee' },
    { label: 'Jury', href: '/people/jury' },
    { label: 'Volunteers', href: '/people/volunteers' },
  ] },
  { label: 'Contact', href: '/contact' },
].filter((item) => !hiddenSections.includes(item.href))

const hosts = [
  { name: 'The Promotion of Academic Olympiad and Development of Science Education Foundation (POSN)', shortName: 'POSN', description: 'Nurturing young talent and advancing Thailand through academic Olympiads and science education.', image: '/assets/sponsor-posn-v2.png', className: 'sponsor-posn' },
  { name: 'Chulalongkorn University', shortName: 'Chulalongkorn University', description: 'A leading centre of knowledge, innovation and academic excellence in the heart of Bangkok.', image: '/assets/sponsor-chula.png', className: 'sponsor-chula' },
  { name: 'Kasetsart University', shortName: 'Kasetsart University', description: 'Driving discovery and meaningful impact through education, research and innovation.', image: '/assets/sponsor-kasetsart.png', className: 'sponsor-kasetsart' },
]

// The homepage slides if the back office cannot be reached (NewsCarousel).
const builtInSlides: { date: string; tag: string; title: string; body: string; image: string; link: { href: string; label: string } | null }[] = [
  { date: '18 Jan 2027', tag: 'Registration', title: 'Early bird registration opens', body: 'The registration portal opens and the early bird registration period begins.', image: '/assets/iol-social.jpg', link: null },
  { date: '12 Mar 2027', tag: 'Registration', title: 'Early bird registration closes', body: 'The early bird period ends. Regular registration runs from 13 March to 30 April 2027.', image: '/assets/iol-social.jpg', link: null },
]

const hotelImages = [
  { src: '/assets/mandarin-hotel.jpg', alt: 'Lobby atrium of Mandarin Hotel Bangkok with crystal chandeliers', caption: 'Mandarin Hotel Bangkok' },
  { src: '/assets/hotel-gallery/01-lobby-atrium.jpg', alt: 'Mandarin Hotel Bangkok lobby atrium', caption: 'Lobby atrium' },
  { src: '/assets/hotel-gallery/02-reception.jpg', alt: 'Mandarin Hotel Bangkok reception counter', caption: 'Reception' },
  { src: '/assets/hotel-gallery/03-lobby-lounge.jpg', alt: 'Mandarin Hotel Bangkok lobby lounge', caption: 'Lobby lounge' },
  { src: '/assets/hotel-gallery/04-pool-garden.jpg', alt: 'Mandarin Hotel Bangkok outdoor pool and garden', caption: 'Outdoor pool and garden' },
  { src: '/assets/hotel-gallery/05-grand-ballroom.jpg', alt: 'Mandarin Hotel Bangkok grand ballroom arranged for a conference', caption: 'Grand ballroom' },
  { src: '/assets/hotel-gallery/06-ballroom-stage.jpg', alt: 'Mandarin Hotel Bangkok ballroom and stage', caption: 'Ballroom and stage' },
  { src: '/assets/hotel-gallery/07-ballroom-banquet.jpg', alt: 'Mandarin Hotel Bangkok ballroom event layout', caption: 'Ballroom event space' },
  { src: '/assets/hotel-gallery/08-conference-hall.jpg', alt: 'Mandarin Hotel Bangkok conference hall', caption: 'Conference hall' },
  { src: '/assets/hotel-gallery/09-meeting-room.jpg', alt: 'Mandarin Hotel Bangkok meeting room', caption: 'Meeting room' },
  { src: '/assets/hotel-gallery/10-thai-artwork.jpg', alt: 'Thai-inspired artwork displayed inside Mandarin Hotel Bangkok', caption: 'Thai-inspired hotel artwork' },
]



function NavLink({ item, className }: { item: NavItem; className?: string }) {
  const path = window.location.pathname.replace(/\/$/, '') || '/'
  const matches = (href: string) => href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`)
  const active = !item.external && (matches(item.href) || Boolean(item.children?.some((child) => matches(child.href))))
  return <a className={`${className || ''}${active ? ' active' : ''}`.trim()} href={item.href} aria-current={active ? 'page' : undefined} target={item.external ? '_blank' : undefined} rel={item.external ? 'noreferrer' : undefined}>{item.label}{item.external && <ExternalLink size={12} />}</a>
}

function LinkButton({ href, children, light = false }: { href: string; children: React.ReactNode; light?: boolean }) {
  return <a className={`pill ${light ? 'pill-light' : ''}`} href={href}>{children}<span><ArrowRight size={16} /></span></a>
}

function Header() {
  const [open, setOpen] = useState(false)
  // While the menu is open the page behind it stays still, so a fast swipe in the menu can't scroll it into view.
  useEffect(() => {
    document.documentElement.classList.toggle('menu-open', open)
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    if (open) window.addEventListener('keydown', close)
    return () => { document.documentElement.classList.remove('menu-open'); window.removeEventListener('keydown', close) }
  }, [open])
  return <>
    <header className="topbar">
      <a className="wordmark" href="/" aria-label="IOL 2027 home"><img src="/assets/iol-mark-light.png" alt="" /><span>IOL 2027</span></a>
      <nav className="desktop-nav" aria-label="Main navigation">
        {navigation.map((item) => item.children ? <div className="nav-dropdown" key={item.href}><NavLink item={item} className="nav-parent" /><ChevronRight size={13} /><div className="nav-menu">{item.overview && <a href={item.href}>{item.overview}</a>}{item.children.map((child) => <a key={child.href} href={child.href}>{child.label}</a>)}</div></div> : <NavLink key={item.href} item={item} />)}
      </nav>
      <button className="menu-button" onClick={() => setOpen(!open)} aria-label="Toggle menu" aria-expanded={open} aria-controls="mobile-navigation">{open ? <X /> : <Menu />}</button>
    </header>
    <div id="mobile-navigation" className={`mobile-menu ${open ? 'open' : ''}`} inert={!open}>
      {navigation.map((item, index) => item.children ? <div className="mobile-nav-group" key={item.href} style={{ '--i': index } as React.CSSProperties}><NavLink item={item} className="mobile-parent" /><div>{item.children.map((child) => <a key={child.href} href={child.href}>{child.label}</a>)}</div></div> : <NavLink key={item.href} item={item} />)}
    </div>
  </>
}

function Footer() {
  return <footer className="site-footer"><a className="footer-identity" href="/"><img src="/assets/iol-mark-light.png" alt="IOL 2027 mark" /><span><strong>IOL 2027</strong>{event.dates}<br />{event.city}</span></a><nav className="footer-links" aria-label="Footer navigation">{navigation.map((item) => <NavLink key={item.href} item={item} />)}</nav></footer>
}

function PageIntro({ title, body }: { title: string; body: string }) {
  return <section className="page-intro grain"><h1>{title}</h1><p className="lede">{body}</p></section>
}

function SectionLinks({ links }: { links: { href: string; label: string; detail: string }[] }) {
  return <section className="section-links wrap">{links.map((link) => <a key={link.href} href={link.href}><div><h2>{link.label}</h2><p>{link.detail}</p></div><ArrowRight size={21} /></a>)}</section>
}

function Countdown() {
  const target = new Date(event.openingDate).getTime()
  const [remaining, setRemaining] = useState(Math.max(0, target - Date.now()))
  useEffect(() => { const timer = window.setInterval(() => setRemaining(Math.max(0, target - Date.now())), 1000); return () => window.clearInterval(timer) }, [target])
  const days = Math.floor(remaining / 86400000)
  const hours = Math.floor((remaining % 86400000) / 3600000)
  const minutes = Math.floor((remaining % 3600000) / 60000)
  return <div className="countdown" aria-label={`${days} days until IOL 2027 begins`}><span className="countdown-label">COUNTDOWN TO OPENING</span><div className="countdown-units"><strong>{String(days).padStart(3, '0')}<small>D</small></strong><strong>{String(hours).padStart(2, '0')}<small>H</small></strong><strong>{String(minutes).padStart(2, '0')}<small>M</small></strong></div></div>
}

function HeroHostedBy() {
  return <div className="hero-hosted"><span>Hosted by</span>{hosts.map((host) => <img key={host.shortName} src={host.image} alt={host.shortName} />)}</div>
}

type SiteSlide = { id: string; tag: string | null; shownDate: string | null; title: string; body: string | null; linkUrl: string | null; linkLabel: string | null; imageUrl: string | null }
const slideDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

// The homepage slides come from the back office, where content editors add, order and hide them (meeting of 1 Dec 2026).
// While they load the space is kept; if they cannot be loaded, the two built-in slides show instead.
function NewsCarousel() {
  const [active, setActive] = useState(0)
  const site = useSiteList<SiteSlide>('/api/site/slides', 'slides')
  if (site === null) return <section className="news-carousel" aria-hidden="true"><div className="news-slide news-slide-loading" /></section>
  const newsItems = site === 'failed' ? builtInSlides : site.map((slide) => ({
    date: slide.shownDate ? slideDate(slide.shownDate) : '', tag: slide.tag ?? '', title: slide.title, body: slide.body ?? '',
    image: slide.imageUrl ?? '/assets/iol-social.jpg', link: slide.linkUrl ? { href: slide.linkUrl, label: slide.linkLabel || 'Read more' } : null,
  }))
  if (!newsItems.length) return null
  const item = newsItems[Math.min(active, newsItems.length - 1)]
  return <section className="news-carousel" aria-label="IOL 2027 news">
    {active > 0 && <button className="carousel-arrow carousel-arrow-left" type="button" onClick={() => setActive(active - 1)} aria-label="Previous news"><ChevronLeft /></button>}
    <div className="news-slide" key={item.title}><div className="news-image"><img src={item.image} alt="IOL 2027 news placeholder" /></div><div className="news-copy"><h2>{item.title}</h2>{(item.tag || item.date) && <p className="news-when">{[item.tag, item.date].filter(Boolean).join(', ')}</p>}{item.body && <p>{item.body}</p>}{item.link && <a className="news-link" href={item.link.href} {...(/^https?:/.test(item.link.href) ? { target: '_blank', rel: 'noreferrer' } : {})}>{item.link.label} <ArrowRight size={16} aria-hidden="true" /></a>}{newsItems.length > 1 && <div className="news-controls">{newsItems.map((news, index) => <button key={index} className={index === active ? 'active' : ''} onClick={() => setActive(index)} aria-label={`Show news item ${index + 1}`} />)}</div>}</div></div>
    {active < newsItems.length - 1 && <button className="carousel-arrow carousel-arrow-right" type="button" onClick={() => setActive(active + 1)} aria-label="Next news"><ChevronRight /></button>}
  </section>
}

function HostCarousel() {
  const [active, setActive] = useState(0)
  const host = hosts[active]
  return <section className="sponsor-carousel wrap" aria-label="IOL 2027 hosts">
    <div className="sponsor-heading"><h2>Hosted by three institutions.<br /><em>One shared welcome.</em></h2><p className="sponsor-counter">0{active + 1} / 0{hosts.length}</p></div>
    <div className="sponsor-stage">
      {active > 0 && <button className="carousel-arrow carousel-arrow-left" type="button" onClick={() => setActive(active - 1)} aria-label="Previous host"><ChevronLeft /></button>}
      <div className={`sponsor-slide ${host.className}`} key={host.name}>
        <div className="sponsor-copy"><h3>{host.name}</h3><p>{host.description}</p></div>
        <div className="sponsor-logo"><img src={host.image} alt={`${host.name} logo`} /></div><a className="sponsor-profile-link" href="/hosts">View all hosts <ArrowRight size={15} /></a>
      </div>
      {active < hosts.length - 1 && <button className="carousel-arrow carousel-arrow-right" type="button" onClick={() => setActive(active + 1)} aria-label="Next host"><ChevronRight /></button>}
    </div>
    <div className="sponsor-dots">{hosts.map((item, index) => <button key={item.name} className={index === active ? 'active' : ''} onClick={() => setActive(index)} aria-label={`Show ${item.name}`} />)}</div>
  </section>
}

/** A confirmed sponsor, large and without a box: its mark, its name, our thanks, and who it is. */
function SponsorFeature({ sponsor, as: Name = 'h2' }: { sponsor: (typeof confirmedSponsors)[number]; as?: 'h2' | 'h3' }) {
  return <article className="sponsor-feature">
    <a className="sponsor-feature-logo" href={sponsor.href} target="_blank" rel="noreferrer"><img src={sponsor.logo} alt={`${sponsor.shortName}, ${sponsor.site}`} width={sponsor.logoSize[0]} height={sponsor.logoSize[1]} /></a>
    <div className="sponsor-feature-copy">
      <Name>{sponsor.name}</Name>
      <p className="sponsor-feature-thanks">{sponsor.thanks}</p>
      <p>{sponsor.description}</p>
      <OutLink href={sponsor.href}>{sponsor.site}</OutLink>
    </div>
  </article>
}

function HomeSponsors() {
  return <section className="sponsors-home wrap"><h2>Sponsors of IOL&nbsp;2027.</h2>
    {confirmedSponsors.map((sponsor) => <SponsorFeature key={sponsor.name} sponsor={sponsor} as="h3" />)}
    <LinkButton href="/sponsors">View sponsor opportunities</LinkButton>
  </section>
}

function Home() {
  return <>
    <section className="hero grain">
      <div className="orbit orbit-one" /><div className="orbit orbit-two" />
      <div className="hero-copy">
        <div className="hero-kicker"><p className="system-label">[ BANGKOK · THAILAND · 2027 ]</p><HeroHostedBy /></div>
        <h1><span className="hero-title-small">THE 24TH</span><span className="hero-title-serif">INTERNATIONAL</span><span className="hero-title-main">LINGUISTICS OLYMPIAD</span></h1>
        <p className="hero-deck">Eight days. Two contests. Dozens of languages and hundreds of ways to see the world differently.</p>
        <div className="hero-actions"><LinkButton href="/registration" light>Registration details</LinkButton><a href="/programme" className="text-link">View the programme <ChevronRight size={16} /></a></div>
        <div className="hero-event-row"><Countdown /><div className="hero-event-place"><strong>21-28 JULY 2027</strong><span>BANGKOK, THAILAND</span></div></div>
      </div>
      <div className="hero-mark"><img src="/assets/iol-mark-light.png" alt="Official IOL 2027 Thailand mark" /></div>
    </section>
    <NewsCarousel />
    <section className="statement"><h2>A world championship<br />for <em>thinking in languages.</em></h2><div className="statement-grid"><div className="statement-mark"><img src="/assets/iol-wordmark-transparent.png" alt="International Linguistics Olympiad logo" /></div><div className="statement-copy"><p>The International Linguistics Olympiad brings high-school students together to solve complex puzzles drawn from languages around the world using reasoning, intuition and curiosity rather than prior linguistic knowledge.</p><LinkButton href="/about">Discover the Olympiad</LinkButton></div></div></section>
    <HostCarousel />
    <section className="home-contests wrap"><header className="home-contests-head"><div><h2 className="mixed-heading">Two contests, <em>one week together.</em></h2></div><p>No prior knowledge of linguistics is needed. Every problem contains all the information required to solve it, so reasoning and curiosity are what count.</p></header>
      <div className="home-contest-cards">{contests.map((contest) => <article key={contest.title} className={`home-contest ${contest.className}`}>
        <h3>{contest.title}</h3>
        <p className="home-contest-stats">{contest.stats.map(([number, label]) => <span key={label}><strong>{number}</strong>{label}</span>)}</p>
        <p>{contest.detail}</p>
        <div className="home-contest-when">{contest.href ? <a href={contest.href}>{contest.when} <ArrowRight size={15} /></a> : contest.when}</div>
      </article>)}</div>
    </section>
    <section className="venues-preview wrap"><div className="section-heading"><h2>Three places.<br />One&nbsp;Olympiad.</h2><LinkButton href="/programme">See venues</LinkButton></div><div className="venue-photo-stack">{venues.map((venue) => <article key={venue.index}><img src={venue.image} alt={venue.imageAlt} loading="lazy" style={{ objectPosition: venue.imagePosition }} /><div className="venue-photo-copy"><h3>{venue.name}</h3><p>{venue.role}</p><small>{venue.detail}</small><MapsLink query={venue.mapQuery} name={venue.name} /></div><a className="venue-photo-credit" href={venue.imageCreditUrl} target="_blank" rel="noreferrer">{venue.imageCredit}</a></article>)}</div></section>
    {!hiddenSections.includes('/sponsors') && <HomeSponsors />}
  </>
}

function OutLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <a className="text-link" href={href} target="_blank" rel="noreferrer">{children} <ExternalLink size={14} /></a>
}

function About() {
  return <div className="about-page"><PageIntro title="What is the International Linguistics Olympiad?" body="IOL is one of the International Science Olympiads: a yearly meeting of young problem-solvers who decode the structures hidden inside human language." />
    <section className="two-col wrap"><div><h2>Reasoning through pattern, verified by rigour.</h2></div><div className="prose"><p>Problems may draw on any language in the world. Contestants discover patterns, test hypotheses and explain systems they have never seen before. No knowledge of particular languages or of linguistic theory is assumed.</p><p>Each accredited country or territory may send up to two teams. A contest team has no more than four contestants and one Team Leader. Contestants take part in both an individual round and a collaborative team round.</p><p>Careful observation, hypothesis testing and a clear explanation matter more than memorised vocabulary.</p></div></section>

    <section className="about-block wrap">
      <header className="about-head"><h2>Two contests in one week.</h2><p>Every problem is self-contained: everything needed to solve it is on the page.</p></header>
      <div className="contest-cards">
        <article className="contest-card contest-individual"><div className="contest-card-top"><span className="contest-icon"><User size={22} /></span><h3 className="contest-name">Individual contest</h3></div><div className="contest-stats"><div><strong>5</strong><span>problems</span></div><div><strong>6</strong><span>hours</span></div><div><strong>1</strong><span>solver</span></div></div><p>Each contestant works alone, with no break. Problems can come from any branch of linguistics, from sound systems and word structure to syntax, meaning, language history and computational linguistics.</p></article>
        <article className="contest-card contest-team"><div className="contest-card-top"><span className="contest-icon"><Users size={22} /></span><h3 className="contest-name">Team contest</h3></div><div className="contest-stats"><div><strong>1</strong><span>problem set</span></div><div><strong>3–4</strong><span>hours</span></div><div><strong>4</strong><span>solvers at most</span></div></div><p>Later in the week, each team works together on a single problem set and hands in one joint solution.</p></article>
      </div>
      <div className="language-band">
        <div><span className="contest-icon"><Languages size={22} /></span><h3>Read and answer in your own language.</h3><p>Contestants choose the language they read the problems in and write their answers in. IOL 2026 offered 29 working languages, Thai among them.</p></div>
        <ul className="language-chips">{workingLanguages.map((language) => <li key={language.lang} lang={language.lang} dir={language.dir} title={language.name} className={language.lang === 'th' ? 'is-thai' : undefined}>{language.native}</li>)}</ul>
      </div>
      <div className="about-actions"><a className="pill" href="https://ioling.org/problems/samples/" target="_blank" rel="noreferrer">Try the sample problems <span><ExternalLink size={16} /></span></a><OutLink href="https://ioling.org/problems/by_year/">Every past problem, with solutions</OutLink></div>
    </section>

    <section className="about-block wrap">
      <header className="about-head"><h2>From Borovets to Bangkok.</h2><p>The IOL grew out of the linguistics olympiads for school students that began in Moscow in 1965. After teams from Moscow and Bulgaria took part in each other's contests, the idea of an international olympiad followed.</p></header>
      <ol className="milestones">
        <li><time>1965</time><strong>Moscow</strong><span>The first linguistics olympiad for school students.</span></li>
        <li><time>2003</time><strong>Borovets, Bulgaria</strong><span>The first IOL: 33 contestants from six countries.</span></li>
        <li><time>2026</time><strong>Bucharest, Romania</strong><span>The 23rd IOL: 255 contestants in 65 teams from 46 countries and territories.</span></li>
        <li className="is-next"><time>2027</time><strong>Bangkok, Thailand</strong><span>The 24th IOL, and the first in Southeast Asia.</span></li>
      </ol>
      <figure className="map-panel"><figcaption><h3>Thailand becomes the 20th host country.</h3></figcaption><HostMap /><p className="map-key"><span className="map-key-item"><span className="map-key-dot" />Hosted once</span><span className="map-key-item"><span className="map-key-dot map-key-multi">2</span>Hosted 2 or more times</span><span className="map-key-item"><span className="map-key-dot map-key-next" />IOL 2027</span></p></figure>
      <figure className="chart-panel"><figcaption><h3>From 33 to 255 contestants in 23 olympiads.</h3></figcaption><GrowthChart /><p className="chart-note">There was no olympiad in 2020. Source: ioling.org.</p></figure>
      <details className="host-details"><summary>All 24 olympiads: city, country and contestants</summary><ol className="host-history" aria-label="Every IOL host city">{olympiads.map((o) => <li key={o.year} className={o.year === 2027 ? 'host-current' : undefined}><time>{o.year}</time><div><strong>{o.city}</strong><small>{o.country}{o.contestants ? ` · ${o.contestants} contestants` : ' · 21–28 July'}</small></div></li>)}</ol></details>
      <div className="about-actions"><OutLink href="https://ioling.org/history/">Full history and statistics</OutLink></div>
    </section>

    <section className="about-block wrap">
      <header className="about-head"><h2>Shared rules, rotating hosts.</h2></header>
      <div className="role-cards">
        <article className="role-card role-board"><span className="role-icon"><Landmark size={22} /></span><h3>International Board</h3><p>Governs the IOL, keeps its regulations and decides which countries are accredited.</p></article>
        <article className="role-card role-problems"><span className="role-icon"><PenTool size={22} /></span><h3>Problem Committee</h3><p>Members from many countries write the problems for both contests.</p></article>
        <article className="role-card role-jury"><span className="role-icon"><Scale size={22} /></span><h3>International Jury</h3><p>Marks the scripts and decides the awards.</p></article>
        <article className="role-card role-local"><span className="role-icon"><Building2 size={22} /></span><h3>Local Organising Committee</h3><p>Runs the event in the host country. For 2027 that is Thailand, with POSN, Chulalongkorn University and Kasetsart University as hosts.</p></article>
      </div>
      <div className="about-actions"><OutLink href="https://ioling.org/regulations/">IOL regulations</OutLink>{placeholderPagesShown && <a className="text-link" href="/people/committee">IOL 2027 committees <ArrowRight size={14} /></a>}</div>
    </section>

    <section className="ioling-banner wrap">
      <img src="/assets/iol-wordmark-transparent.png" alt="International Linguistics Olympiad logo" loading="lazy" />
      <div><h2>More at ioling.org.</h2><p>The official IOL website: the archive of every olympiad since 2003, the regulations and news from the IOL Board.</p>
        <div className="about-actions"><a className="pill" href="https://ioling.org/" target="_blank" rel="noreferrer">Visit ioling.org <span><ExternalLink size={16} /></span></a><OutLink href="https://ioling.org/contact/">Contact the IOL Board</OutLink></div>
        <div className="social-row"><span>Follow the IOL</span>{socialLinks.map((social) => <a key={social.label} className="social-link" href={social.href} target="_blank" rel="noreferrer" aria-label={`IOL on ${social.label}`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={social.path} /></svg></a>)}</div>
      </div>
    </section>
    <SectionLinks links={[{ href: '/about/thailand', label: 'Host: Thailand', detail: 'Meet Bangkok and the host programme.' }, { href: '/about/thai-language', label: 'Useful Thai', detail: 'Useful phrases for travelling in Thailand.' }, { href: '/about/important-dates', label: 'Important dates', detail: 'Registration periods and the event week.' }]} /></div>
}

// Well-known places in Bangkok, right under the banner of Host: Thailand. All photos are from Wikimedia Commons under
// CC BY or CC BY-SA, which require the author, licence and source wherever they are shown. Each has a 1,000-pixel copy
// (-1000) for phones; focus is the part of the photo to keep when the frame crops it.
const bangkokPlaces: { file: string; name: string; note: string; alt: string; credit: string; creditUrl: string; focus: string }[] = [
  { file: 'wat-arun', name: 'Wat Arun', note: 'The Temple of Dawn, beside the Chao Phraya River', alt: 'The tall central spire of Wat Arun lit up at dusk, with its lights reflected in the river', credit: 'Pattiveth.M, CC BY-SA 4.0', creditUrl: 'https://commons.wikimedia.org/wiki/File:วัดแจ้ง1.jpg', focus: '40% 45%' },
  { file: 'grand-palace', name: 'Grand Palace', note: 'Begun in 1782, with the Temple of the Emerald Buddha', alt: 'A monk walks along the white wall of the Grand Palace, with golden roofs and spires behind it, all reflected in a pool of water', credit: 'Nawit science, CC BY-SA 4.0', creditUrl: 'https://commons.wikimedia.org/wiki/File:Temple_of_the_Emerald_Buddha.jpg', focus: '50% 50%' },
  { file: 'skyline', name: 'City skyline', note: 'Towers along the river, above Krungthep Bridge', alt: 'Skyscrapers lit up at night along the Chao Phraya River, with two bridges in front', credit: 'Preecha.MJ, CC BY-SA 4.0', creditUrl: 'https://commons.wikimedia.org/wiki/File:0008871-สะพานกรุงเทพพาโนราม่า.jpg', focus: '70% 60%' },
  { file: 'giant-swing', name: 'Giant Swing', note: 'A tall red teak frame in front of Wat Suthat', alt: 'The Giant Swing, a tall red frame, beside the wall of Wat Suthat, with flower beds in front', credit: 'LightEyes48, CC BY-SA 3.0', creditUrl: 'https://commons.wikimedia.org/wiki/File:เสาชิงช้า.jpg', focus: '78% 40%' },
  { file: 'yaowarat', name: 'Yaowarat', note: 'Bangkok’s Chinatown, with signs in Thai and Chinese', alt: 'Neon signs in Thai, Chinese and English above Yaowarat Road at night', credit: 'Ninara, CC BY 2.0', creditUrl: 'https://commons.wikimedia.org/wiki/File:Yaowarat_at_night_(32455695783).jpg', focus: '35% 60%' },
  { file: 'benjakitti', name: 'Benjakitti Forest Park', note: 'Wetlands and walkways in the middle of the city', alt: 'Small green islands and trees in the wetland of Benjakitti Forest Park, with city towers behind', credit: 'Supanut Arunoprayote, CC BY 4.0', creditUrl: 'https://commons.wikimedia.org/wiki/File:Benjakitti_Forest_Park_(I).jpg', focus: '40% 45%' },
]

/** One large photo at a time, with the places' names below it as the way to choose one. On phones, only the shown place has its name. */
function BangkokShow() {
  const { active, show, loaded, playing, reduced, stopped, setStopped, hold } = useSlideshow(bangkokPlaces.length)
  const place = bangkokPlaces[active]
  return <section className="city-show wrap" aria-roledescription="carousel" aria-label="Well-known places in Bangkok" {...hold}>
    <div className="gallery-show-frame">
      {bangkokPlaces.map((item, index) => <div key={item.file} className={`gallery-show-slide${index === active ? ' active' : ''}`} role="group" aria-roledescription="slide" aria-label={`${index + 1} of ${bangkokPlaces.length}`} aria-hidden={index !== active}>
        {loaded.has(index) && <img src={`/assets/bangkok/${item.file}.jpg`} srcSet={`/assets/bangkok/${item.file}-1000.jpg 1000w, /assets/bangkok/${item.file}.jpg 2000w`} sizes="(max-width: 600px) 90vw, 1400px" alt={item.alt} style={{ objectPosition: item.focus }} decoding="async" />}
      </div>)}
      <button className="carousel-arrow carousel-arrow-left" type="button" onClick={() => show(active - 1)} aria-label="Previous photo"><ChevronLeft /></button>
      <button className="carousel-arrow carousel-arrow-right" type="button" onClick={() => show(active + 1)} aria-label="Next photo"><ChevronRight /></button>
    </div>
    <div className="city-show-places">{bangkokPlaces.map((item, index) => <button key={item.file} type="button" className={index === active ? 'active' : undefined} aria-current={index === active ? 'true' : undefined} onClick={() => show(index)}><strong>{item.name}</strong><span>{item.note}</span></button>)}</div>
    <div className="city-show-foot">
      <p aria-live={playing ? 'off' : 'polite'}><span className="city-show-now"><strong>{place.name}</strong><span>{place.note}</span></span><a href={place.creditUrl} target="_blank" rel="noreferrer">Photo: {place.credit}</a></p>
      {!reduced && <button type="button" className="gallery-show-pause" onClick={() => setStopped(!stopped)} aria-label={stopped ? 'Play slideshow' : 'Pause slideshow'}>{stopped ? <Play size={15} /> : <Pause size={15} />}</button>}
    </div>
  </section>
}

function Thailand() {
  const greetings = [
    { text: 'สวัสดี', lang: 'th', className: 'cloud-word-1' }, { text: 'Hello', lang: 'en', className: 'cloud-word-2' },
    { text: '你好', lang: 'zh', className: 'cloud-word-3' }, { text: 'こんにちは', lang: 'ja', className: 'cloud-word-4' },
    { text: '안녕하세요', lang: 'ko', className: 'cloud-word-5' }, { text: 'مرحبا', lang: 'ar', className: 'cloud-word-6' },
    { text: 'नमस्ते', lang: 'hi', className: 'cloud-word-7' }, { text: 'Bonjour', lang: 'fr', className: 'cloud-word-8' },
    { text: 'Hola', lang: 'es', className: 'cloud-word-9' }, { text: 'Ciao', lang: 'it', className: 'cloud-word-10' },
    { text: 'Hallo', lang: 'de', className: 'cloud-word-11 cloud-word-vertical' }, { text: 'Olá', lang: 'pt', className: 'cloud-word-12' },
    { text: 'Привет', lang: 'ru', className: 'cloud-word-13' }, { text: 'Γεια σου', lang: 'el', className: 'cloud-word-14' },
    { text: 'Merhaba', lang: 'tr', className: 'cloud-word-15 cloud-word-vertical' }, { text: 'Xin chào', lang: 'vi', className: 'cloud-word-16' },
    { text: 'שלום', lang: 'he', className: 'cloud-word-17' }, { text: 'Jambo', lang: 'sw', className: 'cloud-word-18 cloud-word-vertical' },
    { text: 'Sawubona', lang: 'zu', className: 'cloud-word-19' }, { text: 'Selamat', lang: 'id', className: 'cloud-word-20' },
  ]
  return <><PageIntro title="The journey begins in Bangkok." body="In 2027, the IOL comes to Thailand, a meeting point of scripts, sounds, histories, neighbourhoods and new ways of seeing." />
    <BangkokShow />
    <section className="thailand-introduction wrap"><div><h2 className="mixed-heading">A place to look closer, <em>listen carefully</em> and connect.</h2></div><div className="prose"><p>Thailand welcomes IOL contestants into a setting where language is visible and audible everywhere: in the forms of Thai script, the tones of everyday speech and the many languages spoken across an international city.</p><p>Bangkok will be more than the backdrop to the contest. It will be the shared home of the Olympiad week, linking the hotel, university campuses, ceremonies, cultural activities and the people who make the event possible.</p></div></section>
    <section className="word-cloud-section"><div className="word-cloud-heading wrap"><h2 className="mixed-heading">A world of <em>hellos.</em></h2><p>Every greeting has its own sound and structure. At IOL 2027, they meet in one shared welcome.</p></div><div className="word-cloud wrap" aria-label="Greetings in twenty languages">{greetings.map((word) => <span key={word.text} lang={word.lang} className={`cloud-word ${word.className}`}>{word.text}</span>)}</div></section>
    <section className="three-notes wrap"><article><h3>Read the city</h3><p>Bangkok links the home base, university campuses, contest rooms, ceremonies and the city programme.</p></article><article><h3>Meet the host culture</h3><p>Excursions, cultural programming and everyday encounters give teams a way to experience Thailand together.</p></article><article><h3>Notice the forms</h3><p>Thai language and script offer a living system whose patterns reward close attention.</p></article></section>
    <section className="thailand-hosts"><div className="wrap"><div className="thailand-hosts-heading"><h2 className="mixed-heading">Three institutions, <em>one Thai welcome.</em></h2><p>Academic Olympiad experience and Bangkok's university community come together to host the 24th International Linguistics Olympiad.</p></div><div className="thailand-host-grid">{hosts.map((host) => <article key={host.name}><div><img src={host.image} alt={`${host.name} logo`} /></div><h3>{host.name}</h3><p>{host.description}</p></article>)}</div><LinkButton href="/hosts">Meet the hosts</LinkButton></div></section>
    <section className="host-week wrap"><header className="host-week-head"><div><h2 className="mixed-heading">Three days to <em>see Thailand.</em></h2></div><p>The two contests are on days 03 and 06. On three other days, the host programme takes teams out of the contest rooms to see Thailand. The organising team will confirm routes and venues closer to the Olympiad.</p></header>
      <ol className="host-week-strip">{schedule.map((item) => {
        const host = hostDays[item.day]
        return <li key={item.day} className={host ? `host-week-feature ${host.className}` : undefined}><span><b>{item.date}</b> <b>{item.day}</b></span><strong>{host?.title ?? item.title}</strong>{host && <p>{host.detail}</p>}</li>
      })}</ol>
      <a className="text-link" href="/programme">See the full programme <ArrowRight size={16} /></a>
    </section></>
}

// The days of the week (keyed by schedule day) when the host programme takes teams out to see Thailand.
const hostDays: Record<string, { title: string; detail: string; className: string }> = {
  'Day 04': { title: 'Excursion', detail: 'The day after the individual contest, a hosted excursion for every team. The route will be confirmed by the organising team.', className: 'host-week-orange' },
  'Day 05': { title: 'Bangkok city programme', detail: 'A hosted day in the city, with time for teams to meet each other before the team contest.', className: 'host-week-jade' },
  'Day 07': { title: 'Cultural night', detail: 'After the solution presentations and the closing ceremony, the last evening at Chulalongkorn University celebrates the host culture.', className: 'host-week-plum' },
}

// The home page's contest cards. Dates come from the programme, so the home page, the programme and Host: Thailand agree.
const dateOf = (day: string) => schedule.find((item) => item.day === day)?.date ?? ''
// All in July: '24 JUL', '25 JUL', '27 JUL' reads as '24, 25 & 27 JUL'.
const datesLabel = (dates: string[]) => dates.length < 2 ? dates.join('') : `${dates.slice(0, -1).map((date) => date.split(' ')[0]).join(', ')} & ${dates[dates.length - 1]}`
const hostDatesLabel = datesLabel(Object.keys(hostDays).map(dateOf))
const contests: { title: string; className: string; stats: [string, string][]; detail: string; when: string; href?: string }[] = [
  { title: 'Individual contest', className: 'home-contest-orange', stats: [['5', 'problems'], ['6', 'hours']], detail: 'Each contestant works alone on problems drawn from languages around the world.', when: `${dateOf('Day 03')} · Chulalongkorn University` },
  { title: 'Team contest', className: 'home-contest-plum', stats: [['1', 'problem set'], ['3–4', 'hours']], detail: 'Teams of up to four work together on one problem set and hand in a single joint solution.', when: `${dateOf('Day 06')} · Chulalongkorn University` },
  { title: 'Host programme', className: 'home-contest-jade', stats: [['3', 'days to see Thailand'], ['8', 'days in Bangkok']], detail: 'An excursion, a Bangkok city programme and a cultural night, shared with teams from around the world.', when: `${hostDatesLabel} · See the days`, href: '/about/thailand' },
]

// Bump whenever the clips are regenerated, so browsers do not keep playing cached old audio.
const thaiAudioVersion = 3

function ThaiLanguage() {
  const [slow, setSlow] = useState(false)
  const [playing, setPlaying] = useState<string | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  useEffect(() => () => { audioRef.current?.pause() }, [])
  const play = (clip: string) => {
    audioRef.current?.pause()
    const audio = new Audio(`/audio/thai/${clip}${slow ? '-slow' : ''}.mp3?v=${thaiAudioVersion}`)
    audioRef.current = audio
    setPlaying(clip)
    const stop = () => setPlaying((current) => current === clip ? null : current)
    audio.addEventListener('ended', stop)
    audio.addEventListener('error', stop)
    audio.play().catch(stop)
  }
  return <><PageIntro title="Useful Thai for your stay" body="A few words and phrases to help you get around, order food, say hello, and enjoy your time in Thailand." /><section className="thai-intro wrap"><div><h2 className="mixed-heading">Speak gently. <em>Listen closely.</em></h2></div><div className="prose"><p>Thai is a tonal language: the same syllable can mean different things depending on its pitch, so listening matters as much as reading. Press a listen button to hear each phrase, then try it yourself.</p><p>Each phrase shows a broad IPA transcription with tone marks, followed by a plain reading for everyday use. The transcriptions were generated with a Thai grapheme-to-phoneme tool and reviewed by hand.</p><p>Men commonly end polite sentences with <strong>ครับ (khráp)</strong>; women commonly use <strong>ค่ะ (khâ)</strong>. Where both forms are shown, each is spoken by a matching male or female voice.</p><details className="ipa-key"><summary>How to read the transcription</summary><dl><dt><span className="phrase-ipa">ʰ</span></dt><dd>Aspirated — a puff of air follows the consonant (<span className="phrase-ipa">kʰ</span>, <span className="phrase-ipa">pʰ</span>, <span className="phrase-ipa">tʰ</span>, <span className="phrase-ipa">tɕʰ</span>)</dd><dt><span className="phrase-ipa">ː</span></dt><dd>Long vowel — held roughly twice as long as a short vowel</dd><dt><span className="phrase-ipa">tɕ / tɕʰ</span></dt><dd>Thai ช/จ — like the "j" in <em>judge</em> (unaspirated) or "ch" in <em>cheese</em> (aspirated)</dd><dt><span className="phrase-ipa">ŋ</span></dt><dd>"ng" as in <em>sing</em> — can begin a syllable in Thai</dd><dt><span className="phrase-ipa">ʔ</span></dt><dd>Glottal stop — a brief catch in the throat, like the pause in <em>uh-oh</em></dd><dt><span className="phrase-ipa">â à á ǎ</span></dt><dd>Tone marks: falling · low · high · rising — unmarked syllables are mid tone</dd></dl></details><div className="phrase-speed"><span>Playback speed</span><div role="group" aria-label="Playback speed"><button type="button" className={slow ? undefined : 'active'} aria-pressed={!slow} onClick={() => setSlow(false)}>Normal</button><button type="button" className={slow ? 'active' : undefined} aria-pressed={slow} onClick={() => setSlow(true)}>Slow</button></div></div></div></section><section className="phrase-grid wrap">{thaiPhrases.map((phrase) => <article key={phrase.thai}><h2 lang="th">{phrase.thai.split(' / ').map((form, index, forms) => <Fragment key={form}>{index > 0 && ' '}<span className="phrase-form">{form}{index < forms.length - 1 && '\u00a0/'}</span></Fragment>)}</h2><p className="phrase-ipa">{phrase.forms.map((form) => `/${form.ipa}/`).join('  ·  ')}</p><p className="phrase-reading">{phrase.reading}</p><p>{phrase.meaning}</p><div className="phrase-audio">{phrase.forms.map((form) => <button type="button" key={form.audio} className={playing === form.audio ? 'playing' : undefined} aria-pressed={playing === form.audio} onClick={() => play(form.audio)} aria-label={`${form.label}: play ${form.speech}${slow ? ', slowly' : ''}`}><Volume2 size={18} />{form.label}</button>)}</div></article>)}</section></>
}

const mapsSearchUrl = (query: string) => `https://www.google.com/maps/search/?api=1&query=${query}`

function MapsLink({ query, name }: { query: string; name: string }) {
  return <a className="maps-chip" href={mapsSearchUrl(query)} target="_blank" rel="noreferrer" aria-label={`Open in Google Maps: ${name}`}><MapPin size={15} />Open in Google Maps<ArrowUpRight size={15} /></a>
}

function RoutePanel() {
  const [hotel, , campus] = venues
  return <article className="route-panel" id="getting-there">
    <div className="route-panel-copy">
      
      <h3>Walk from the hotel to the contest campus.</h3>
      <ol className="route-journey">
        <li><span className="route-dot" aria-hidden="true" /><div><small>From · {hotel.role}</small><strong>{hotel.name}</strong><span>{hotel.address}</span></div></li>
        <li className="route-leg"><span className="route-line" aria-hidden="true" /><span className="route-leg-label"><Footprints size={15} aria-hidden="true" />Walking route</span></li>
        <li><span className="route-dot route-dot-end" aria-hidden="true" /><div><small>To · {campus.role}</small><strong>{campus.building}, {campus.name}</strong><span>{campus.address}</span></div></li>
      </ol>
      <div className="route-panel-actions">
        <a className="pill pill-light" href={homeBaseRoute.walking} target="_blank" rel="noreferrer">Open route in Google Maps <span><ArrowUpRight size={16} /></span></a>
        <a className="route-alt" href={homeBaseRoute.driving} target="_blank" rel="noreferrer"><Car size={15} aria-hidden="true" />Driving directions</a>
      </div>
      <p className="route-note">Official transfers run on contest days. This route is for finding your own way around the area.</p>
    </div>
    <div className="route-panel-map"><iframe title={`Walking route from ${hotel.name} to the ${campus.building}, ${campus.name}`} src={homeBaseRoute.embed} loading="lazy" allowFullScreen referrerPolicy="no-referrer-when-downgrade" /></div>
  </article>
}

// One icon per programme day, shared by the Programme page's day cards and the Gallery's albums.
const dayIcons: Record<string, typeof Camera> = { 'Day 01': PlaneLanding, 'Day 02': Sparkles, 'Day 03': PenTool, 'Day 04': Compass, 'Day 05': Landmark, 'Day 06': Users, 'Day 07': Trophy, 'Day 08': PlaneTakeoff }
const scheduleVenueNames: Record<ScheduleVenue, string> = { kasetsart: 'Kasetsart University', chulalongkorn: 'Chulalongkorn University', mandarin: 'Mandarin Hotel', other: 'Other locations' }

// The days under the schedule image: a card per day, its dot and icon in the venue colours of the image's legend.
function ScheduleDays() {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
  return <section className="schedule-days wrap" aria-labelledby="schedule-days-title">
    <header className="schedule-days-head">
      <div><h2 id="schedule-days-title" className="mixed-heading">The week, <em>day by day.</em></h2></div>
      <div><p>What happens on each day, and where. The colours match the venues in the schedule above.</p>
        <ul className="schedule-venues" aria-label="Venues">{(Object.keys(scheduleVenueNames) as ScheduleVenue[]).map((venue) => <li key={venue} data-venue={venue}>{scheduleVenueNames[venue]}</li>)}</ul></div>
    </header>
    <ol className="schedule-days-list">{schedule.map((item) => {
      const [dayOfMonth, month] = item.date.split(' ')
      const iso = `2027-07-${dayOfMonth}`
      const weekday = new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })
      const Icon = dayIcons[item.day] ?? Camera
      return <li key={item.day} data-venue={item.venue} className="schedule-day">
        <p className="schedule-day-when">{`${item.day}, ${weekday}`}{iso === today && <b>Today</b>}</p>
        <article>
          <header><strong>{dayOfMonth}<small>{month}</small></strong><span className="schedule-day-icon" aria-hidden="true"><Icon size={22} /></span></header>
          <h3>{item.title}</h3>
          <p>{item.detail}</p>
          <p className="schedule-day-where"><MapPin size={15} aria-hidden="true" />{item.where}</p>
        </article>
      </li>
    })}</ol>
  </section>
}

function Programme() {
  return <><PageIntro title="Eight days in Bangkok." body="The tentative programme runs from 21 to 28 July 2027 across Mandarin Hotel, Kasetsart University, Chulalongkorn University and other programme locations." /><figure className="schedule-artifact wrap"><img src="/assets/iol-2027-schedule.png" alt="Tentative hourly schedule for IOL 2027 from 21 to 28 July" width={1320} height={899} /><figcaption><div><strong>Tentative schedule</strong><p>Times and activities may change as the organising team confirms operations.</p></div><div><strong>Dress code</strong><p>No shorts or sandals.</p></div><a className="pill" href="/downloads/IOL-2027-Schedule.html" target="_blank" rel="noreferrer">Open full schedule <span><ExternalLink size={15} /></span></a></figcaption></figure><ScheduleDays /><section className="venue-section"><div className="wrap"><h2>Bangkok, connected.</h2><div className="venue-cards">{venues.map((venue) => <article key={venue.index}><h3>{venue.name}</h3><p>{venue.role}</p><small>{venue.detail}</small><div className="venue-card-place"><span>{venue.building}</span><span>{venue.address}</span></div><MapsLink query={venue.mapQuery} name={venue.name} /></article>)}</div><RoutePanel /></div></section></>
}

// The Hosts page. Facts come from each host's own site (posn.or.th, chula.ac.th, ku.ac.th) and ioling.org;
// the days and places come from the programme and venue data, so they match the Schedule & venues page.
type HostDetail = (typeof hosts)[number] & {
  id: string; title: string; subtitle?: string; thaiName: string; role: string; summary: string
  url: string; site: string; about: string[]; facts: [string, string][]; days: string[]; venue?: string
  programmes?: string[]; note?: string; route?: boolean
}
const hostDetails: HostDetail[] = [
  {
    ...hosts[0], id: 'posn', title: 'POSN', subtitle: 'The Promotion of Academic Olympiad and Development of Science Education Foundation', thaiName: 'สอวน.',
    role: 'Host foundation', summary: 'Runs Thailand’s linguistics olympiad', url: 'https://www.posn.or.th/en/', site: 'posn.or.th',
    about: [
      'Founded in 1998, POSN supports high-school students across Thailand who show exceptional ability in science and mathematics. With the science faculties of 20 public universities, it runs olympiad camps and the contests that select Thailand’s teams for international olympiads.',
      'Linguistics is one of its olympiads. The Thailand Linguistics Olympiad, which POSN organises with the Department of Linguistics at Chulalongkorn University, selects the team Thailand sends to the IOL.',
      'POSN has helped host international olympiads in Thailand before, including the International Physics Olympiad in 2011 and the International Olympiad on Astronomy and Astrophysics in 2017.',
    ],
    facts: [['1998', 'Founded'], ['20', 'public university science faculties it works with']],
    programmes: ['Mathematics', 'Physics', 'Chemistry', 'Biology', 'Informatics', 'Earth Science', 'Astronomy', 'Geography', 'Linguistics'],
    days: [], note: 'Registration fees are paid to POSN by bank transfer. The account details are shown in the registration portal once registration opens on 18 January 2027.',
  },
  {
    ...hosts[1], id: 'chulalongkorn', title: 'Chulalongkorn University', thaiName: 'จุฬาลงกรณ์มหาวิทยาลัย',
    role: 'Contest campus', summary: '', url: 'https://www.chula.ac.th/en/', site: 'chula.ac.th',
    about: [
      'Chulalongkorn University is Thailand’s first university. King Vajiravudh founded it on 26 March 1917 and named it after his father, King Chulalongkorn.',
      'The contests take place at the Faculty of Arts, one of the university’s four original faculties. Its Department of Linguistics works with POSN on the Thailand Linguistics Olympiad. The faculty’s historic Maha Vajiravudh Building houses its library and the Tai-Kadai Ethnic Museum; Tai-Kadai is the language family Thai belongs to.',
      'The university hosted the International Physics Olympiad in 2011 and the International Geography Olympiad in 2025.',
    ],
    facts: [['1917', 'Founded as Thailand’s first university'], ['11', 'departments in the Faculty of Arts, linguistics among them']],
    days: ['Day 03', 'Day 06', 'Day 07'], venue: 'Chulalongkorn University', route: true,
  },
  {
    ...hosts[2], id: 'kasetsart', title: 'Kasetsart University', thaiName: 'มหาวิทยาลัยเกษตรศาสตร์',
    role: 'Opening stage', summary: '', url: 'https://www.ku.ac.th/en/', site: 'ku.ac.th',
    about: [
      'Kasetsart University was founded on 2 February 1943 as Thailand’s first agricultural university; its name means “agricultural science” in Thai. Its roots go back to a sericulture school opened in 1904.',
      'The university began on its Bangkhen campus in Bangkok and now has campuses in other provinces too. The opening ceremony is held at the Faculty of Humanities at Bangkhen. The faculty was founded in 1981, with a Department of Linguistics from the start.',
    ],
    facts: [['1904', 'Its roots: a sericulture school'], ['1943', 'Founded as Thailand’s first agricultural university'], ['1981', 'Faculty of Humanities and its Department of Linguistics founded']],
    days: ['Day 02'], venue: 'Kasetsart University',
  },
]

// The olympiads Thailand has taken part in (ioling.org/results/THA). Only the years: the professor asked for no medals
// or awards here (30 Oct 2026). Host cities come from the About page's olympiad list.
const thailandAtIol = [2022, 2023, 2024, 2025, 2026]
const iolHost = (year: number) => olympiads.find((item) => item.year === year)

function HostProfile({ host }: { host: HostDetail }) {
  const venue = venues.find((item) => item.name === host.venue)
  return <article id={host.id} className={`host-profile ${host.className}`}>
    <header className="host-profile-head"><img src={host.image} alt={`${host.name} logo`} /><div>
      <h2>{host.title}</h2>
      <p className="host-profile-names">{host.subtitle && <>{host.subtitle}<br /></>}<span lang="th">{host.thaiName}</span></p>
    </div></header>
    <div className="host-profile-about">
      {host.about.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
      <ul className="host-profile-facts">{host.facts.map(([value, label]) => <li key={label}><strong>{value}</strong><span>{label}</span></li>)}</ul>
      <a className="text-link" href={host.url} target="_blank" rel="noreferrer">{host.site} <ExternalLink size={14} /></a>
    </div>
    <div className="host-profile-aside">
      {venue && <figure className="host-profile-photo"><img src={venue.image} alt={venue.imageAlt} style={{ objectPosition: venue.imagePosition }} loading="lazy" /><figcaption><a href={venue.imageCreditUrl} target="_blank" rel="noreferrer">{venue.imageCredit}</a></figcaption></figure>}
      {host.programmes && <div className="host-panel"><h3>Olympiads it runs</h3><ul className="host-programmes">{host.programmes.map((programme) => <li key={programme} className={programme === 'Linguistics' ? 'host-programme-ours' : undefined}>{programme}</li>)}</ul></div>}
      <div className="host-panel"><h3>At IOL 2027</h3>
        {host.days.length > 0 && <ol className="host-days">{host.days.map((day) => <li key={day}><span>{dateOf(day)}</span><strong>{schedule.find((item) => item.day === day)?.title}</strong></li>)}</ol>}
        {host.note && <p>{host.note}</p>}
        {venue && <div className="host-place"><strong>{venue.building}</strong><span>{venue.address}</span><span>{venue.transit}</span>
          <div className="host-place-links"><MapsLink query={venue.mapQuery} name={venue.name} />{host.route && <a className="text-link" href="/programme#getting-there">Walking route from the hotel <ArrowRight size={15} /></a>}</div>
        </div>}
      </div>
    </div>
  </article>
}

function Hosts() {
  return <><PageIntro title="A shared welcome from Thailand." body="IOL 2027 is hosted by POSN, the foundation behind Thailand’s academic olympiads, together with Chulalongkorn University and Kasetsart University in Bangkok." />
    <nav className="hosts-overview wrap" aria-label="The three hosts">{hostDetails.map((host) => <a key={host.id} href={`#${host.id}`} className={host.className}>
      <img src={host.image} alt="" /><span><strong>{host.shortName}</strong>{host.role}<br />{host.days.length ? datesLabel(host.days.map(dateOf)) : host.summary}</span><ArrowDown size={18} aria-hidden="true" />
    </a>)}</nav>
    <section className="host-profiles wrap">{hostDetails.map((host) => <HostProfile key={host.id} host={host} />)}</section>
    <section className="thai-iol"><div className="wrap">
      <header className="thai-iol-head"><div><h2 className="mixed-heading">Five olympiads, <em>then hosting in&nbsp;2027.</em></h2></div><p>Thailand sent its first team to the IOL in 2022. The team is chosen through the Thailand Linguistics Olympiad, held every year by POSN with the Department of Linguistics at Chulalongkorn University: a national contest, then a training camp, then the team for the IOL.</p></header>
      <ol className="thai-iol-years">
        {thailandAtIol.map((year) => <li key={year}><strong>{year}</strong><small>{iolHost(year)?.city}, {iolHost(year)?.country}</small>{year === 2022 && <p>Thailand’s first IOL</p>}</li>)}
        <li className="thai-iol-host"><strong>2027</strong><small>Bangkok, Thailand</small><p>Thailand hosts the IOL, the first held in Southeast Asia.</p></li>
      </ol>
    </div></section>
    <SectionLinks links={[{ href: '/programme', label: 'Schedule & venues', detail: 'What happens on each day, and where.' }, { href: '/about/thailand', label: 'Host: Thailand', detail: 'Bangkok, and the days teams see Thailand.' }, { href: '/contact', label: 'Contact', detail: 'Questions for the organising team.' }]} />
  </>
}

function Sponsors() {
  return <><PageIntro title="Sponsors of IOL 2027." body="The organisations that support the 24th International Linguistics Olympiad in Bangkok." /><section className="sponsors-page wrap" aria-label="Confirmed sponsors">{confirmedSponsors.map((sponsor) => <SponsorFeature key={sponsor.name} sponsor={sponsor} />)}</section><section className="sponsor-thanks"><h2>Help young minds look closer.</h2><a className="text-link" href="mailto:iol2027.th@gmail.com?subject=IOL%202027%20sponsorship">Contact the organising team <ArrowRight size={16} /></a></section></>
}

// A full-screen hero hides that the page continues. The cue sits at the bottom of the window until the visitor scrolls:
// centred where the hero leaves room, as a small corner button on short screens, and not at all if it would cover a link.
function ScrollCue({ target, label }: { target: string; label: string }) {
  const ref = useRef<HTMLAnchorElement>(null)
  const [atTop, setAtTop] = useState(true)
  const [placement, setPlacement] = useState<'centre' | 'corner' | 'none'>('centre')
  useEffect(() => {
    const update = () => setAtTop(window.scrollY < 40)
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
  }, [])
  useEffect(() => {
    const cue = ref.current
    const hero = cue?.parentElement
    if (!cue || !hero) return
    const covered = (selector: string) => {
      const c = cue.getBoundingClientRect()
      return [...hero.querySelectorAll(selector)].some((el) => {
        if (cue.contains(el)) return false
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top
      })
    }
    // Text is checked line by line, so the corner button may sit beside a short line but never on or against the words.
    const crowdsText = () => {
      const c = cue.getBoundingClientRect()
      const walker = document.createTreeWalker(hero, NodeFilter.SHOW_TEXT)
      const range = document.createRange()
      while (walker.nextNode()) {
        const node = walker.currentNode
        if (cue.contains(node) || !node.textContent?.trim()) continue
        range.selectNodeContents(node)
        if ([...range.getClientRects()].some((r) => r.width > 0 && r.left < c.right + 8 && r.right > c.left - 8 && r.top < c.bottom + 8 && r.bottom > c.top - 8)) return true
      }
      return false
    }
    const place = () => {
      if (window.scrollY >= 40) return
      cue.classList.remove('scroll-cue-corner')
      if (!covered('h1, p, a, span, strong, img')) return setPlacement('centre')
      cue.classList.add('scroll-cue-corner')
      setPlacement(covered('a, button') || crowdsText() ? 'none' : 'corner')
    }
    place()
    document.fonts?.ready.then(place)
    window.addEventListener('resize', place)
    window.addEventListener('load', place)
    return () => { window.removeEventListener('resize', place); window.removeEventListener('load', place) }
  }, [])
  const shown = atTop && placement !== 'none'
  return <a ref={ref} className={`scroll-cue${placement === 'corner' ? ' scroll-cue-corner' : ''}${shown ? '' : ' scroll-cue-hidden'}`} href={`#${target}`} title={label} tabIndex={shown ? undefined : -1} aria-hidden={shown ? undefined : true}><span>{label}</span><ChevronDown size={18} aria-hidden="true" /></a>
}

function Registration() {
  // The portal is part of this site, so its address is this site's plus /portal.
  const portalHost = `${window.location.host}${portalUrl}`
  const stages = [
    'Team and observer numbers, which set the fees, and the national representative',
    'Invoice details, bank transfer and proof of payment',
    'Teams, their working language, and each person’s details',
    'Travel: each person’s flights, once they are booked',
    'Review and requests, then everyone’s signed consent forms',
    'Submit',
  ]
  return <>
    <section className="coming-soon grain"><div className="coming-mark"><img src="/assets/iol-mark-light.png" alt="IOL 2027 Thailand mark" /></div><div>
      {registrationOpen ? <h1>REGISTER<br /><em>YOUR TEAM.</em></h1> : <h1>OPENS<br /><em>18 JAN 2027.</em></h1>}
      <p>{registrationOpen
        ? 'National representatives register their country in the IOL 2027 registration portal, using the invitation code their national organisation received by email.'
        : 'Registration happens in the IOL 2027 registration portal. Each accredited country’s official contact receives an invitation code by email before registration opens.'}</p>
      <div className="hero-actions">{registrationOpen
        ? <><a className="pill pill-light" href={portalUrl}>Go to the registration portal <span><ArrowUpRight size={16} /></span></a><a href="/registration/how-to-register" className="text-link">How to register <ArrowRight size={16} /></a></>
        : <><LinkButton href="/registration/how-to-register" light>How registration works</LinkButton><a href="/registration/fees-deadlines" className="text-link">Fees and deadlines <ArrowRight size={16} /></a></>}</div>
    </div><aside><span>REGISTRATION OPENS</span><strong>18 JAN 2027</strong><span>EARLY BIRD</span><strong>18 JAN-12 MAR</strong><span>REGULAR</span><strong>13 MAR-30 APR</strong><span>STATUS</span><strong>{registrationOpen ? 'OPEN' : 'PREPARING'}</strong></aside>
      <ScrollCue target="registration-details" label="Details below" />
    </section>
    <section className="two-col wrap" id="registration-details"><div><h2>One account per country.</h2></div><div className="prose">
      <p>The official contact for each accredited country or territory receives an invitation code by email. The national representative uses it to create the country’s account in the registration portal{registrationOpen ? <> at <a className="inline-link" href={portalUrl}>{portalHost}</a></> : null}, then registers in stages:</p>
      <ol className="registration-stages">{stages.map((stage) => <li key={stage}>{stage}</li>)}</ol>
      <p>Each stage can be saved and finished later. Once the registration is submitted, the payment is confirmed and everyone’s travel is in, the national representative receives a QR badge for each person by email.</p>
      <a className="text-link" href="/registration/how-to-register">The registration flow, step by step <ArrowRight size={16} /></a>
    </div></section>
    <section className="two-col wrap registration-block" id="accredited-countries"><div><h2>Open to countries accredited by the IOL.</h2></div><div className="prose">
      <p>Teams come through their country’s national linguistics olympiad, run by an organisation accredited by the International Linguistics Olympiad. The list of accredited countries and territories is on <a className="inline-link" href="https://ioling.org/countries/" target="_blank" rel="noreferrer">ioling.org</a>.</p>
    </div></section>
    <section className="two-col wrap registration-block registration-fees"><div><h2>Pay by 12&nbsp;March for the early bird fee.</h2></div><div className="prose">
      <p>The fee depends on the day the fees are transferred, not the day the registration is started. The proof of transfer can be uploaded later.</p>
      <a className="text-link" href="/registration/fees-deadlines">The fees, and how payment works <ArrowRight size={16} /></a>
    </div><RegistrationDates /></section>
    <section className="two-col wrap registration-block" id="working-languages"><div><h2>Problems in your team’s language.</h2></div><div className="prose">
      <p>Contestants read the problems and answer in a working language of their choice.</p>
      <a className="text-link" href="https://ioling.org/upcoming/" target="_blank" rel="noreferrer">IOL 2027 dates on ioling.org <ExternalLink size={14} /></a>
    </div></section>
    <SectionLinks links={[{ href: '/registration/how-to-register', label: 'How to register', detail: 'Every step of the registration flow.' }, { href: '/registration/fees-deadlines', label: 'Fees & deadlines', detail: 'The fee table, registration periods and how payment works.' }, { href: '/registration/visas', label: 'Visa & invitation letters', detail: 'Check the requirements for your country.' }, { href: '/docs', label: 'Guides & FAQ', detail: 'Step-by-step guides with pictures, and answers to common questions.' }]} />
    <section className="contact-panel wrap"><div><h2>Questions about registration?</h2><a className="contact-email" href="mailto:iol2027.th@gmail.com">iol2027.th@gmail.com</a></div><div className="prose"><p>Please include your country or territory in the subject line so your message reaches the registration team.</p></div></section>
  </>
}

// The registration periods on one line: the fee periods sit on the line, the dates that start and end them below it.
function RegistrationDates() {
  return <ol className="reg-dates">
    <li className="reg-date reg-date-start"><h3>Registration opens</h3><strong>18 Jan 2027</strong><p>The registration portal opens, with the bank-transfer instructions.</p></li>
    <li className="reg-period reg-period-early"><p><strong>Early bird fee</strong> 18 Jan – 12 Mar</p></li>
    <li className="reg-date reg-date-mid"><h3>Early bird deadline</h3><strong>12 Mar 2027</strong><p>Fees transferred by this day are charged at the early bird rate.</p></li>
    <li className="reg-period reg-period-regular"><p><strong>Regular fee</strong> 13 Mar – 30 Apr</p></li>
    <li className="reg-date reg-date-end"><h3>Regular registration ends</h3><strong>30 Apr 2027</strong><p>Fees transferred from 13 March onwards are charged at the regular rate.</p></li>
  </ol>
}

function PortalRedirect({ to }: { to: string }) {
  useEffect(() => { window.location.replace(to) }, [to])
  return <PageIntro title="Opening the registration portal." body="The registration portal is its own site. If it does not open, use the Registration portal link in the menu." />
}

// In the order the registration portal asks for things (src/registration/portalData.ts).
const registrationReady = [
  'The invitation code, sent to your country’s official contact',
  'How many teams (up to two for an accredited country, one otherwise) and observers you are bringing: one observer per team',
  'Invoice details: the organisation to invoice, and how many invoices',
  'A bank that can make an international transfer, with its charges paid by the sender',
  'For each person: official and passport names, passport number and nationality, date of birth, shirt sizes and food',
  'A phone number on WhatsApp for each Team Leader and observer, and any accessibility requirements each contestant has for the contests',
  'Team Leaders who are 20 or over on 21 July 2027, and contestants who are under 20 on 23 July 2027, the day of the individual contest',
  'Time to collect signed consent forms: for anyone under 20 on 21 July 2027, a parent or guardian signs',
  'Everyone’s flights, once they are booked',
]
const registrationJourney: { phase: string; steps: { title: string; detail: string; tag?: string; href?: string }[] }[] = [
  { phase: 'Before the portal', steps: [
    { title: 'Invitation code', detail: 'Each accredited country’s official contact receives an invitation code by email. The code sets the country, so it is never typed in.' },
    { title: 'Country account', detail: 'The national representative creates the country’s account with the code and verifies their email address.' },
  ] },
  { phase: 'In the portal', steps: [
    { title: 'Team and observers', detail: 'How many teams (up to two for an accredited country or territory, one for any other) and how many observers, which set the fees, and the national representative’s name. The names of the Team Leaders are to be provided in People, after the payment.', tag: 'Sets the fees' },
    { title: 'Payment', detail: 'Give the invoice details, transfer the full amount, then upload the bank’s proof of transfer. Finance checks it and issues an e-receipt. If you cannot pay by bank transfer, email iol2027.th@gmail.com.', tag: 'Bank transfer only' },
    { title: 'Teams', detail: 'Choose each team’s working language for the team contest.' },
    { title: 'People', detail: 'Each Team Leader’s, contestant’s and observer’s details: names, passport details, a WhatsApp phone number for Team Leaders and observers, each contestant’s contest language and any accessibility requirements for the contests, shirt sizes, food, and any medical notes. It can be filled in over several sittings.', tag: 'Opens after proof of payment' },
    { title: 'Travel', detail: 'Each person’s arrival and departure once flights are booked, including those who make their own way. The organisers provide the hotel from the night of 21 July to the night of 27 July, and airport pick-up at BKK and DMK on 21 July, with drop-off on 28 July.', tag: 'Flights can wait' },
    { title: 'Review and requests', detail: 'A summary built from People and Travel, and any room requests, which are handled privately.' },
    { title: 'Consent forms', detail: 'A consent form for each person about photos, videos and personal data, sent filled in with their name. Anyone under 20 on 21 July 2027 needs a parent or guardian to sign. The signed forms are uploaded, with a tick for each person’s answer.', tag: 'Allow time for signatures' },
    { title: 'Submit', detail: 'Read the royal reception’s dress code (no shorts or sandals) and the travel insurance notice, tick both, and submit. People and travel can still be updated afterwards, until their deadlines.' },
  ] },
  { phase: 'Before the Olympiad', steps: [
    { title: 'Invitation letters', detail: 'Once the payment is confirmed, an invitation letter is sent for each person to support their visa application.', href: '/registration/visas' },
    { title: 'QR badges', detail: 'When the payment is confirmed and everyone’s arrival and departure are in, the national representative receives each person’s badge QR code by email. Badges are scanned on arrival and at checkpoints during the week.' },
  ] },
]

function RegistrationHow() {
  const firstStep = registrationJourney.map((_, index) => registrationJourney.slice(0, index).reduce((total, phase) => total + phase.steps.length, 1))
  return <><PageIntro title="Registering your country, step by step." body="One national representative registers the whole country, from the invitation code and payment to each person’s details and travel. Everything saved in the portal is kept, so it can be done over several sittings." />
    <section className="how-ready wrap"><div><h2>Have these ready before you start.</h2><a className="text-link" href="/docs/national-representatives">The full guide, with pictures of each step <ArrowRight size={16} /></a></div><ul>{registrationReady.map((item) => <li key={item}><Check size={18} aria-hidden="true" />{item}</li>)}</ul></section>
    <section className="how-journey wrap">{registrationJourney.map((phase, index) => <div className="how-phase" key={phase.phase}><h2>{phase.phase}</h2>
      <ol start={firstStep[index]}>{phase.steps.map((step, stepIndex) => <li key={step.title}><span className="how-step-number" aria-hidden="true">{firstStep[index] + stepIndex}</span><div>
        <h3>{step.title}</h3>{step.tag && <p className="how-step-tag">{step.tag}</p>}<p>{step.detail}</p>
        {step.href && <a className="text-link" href={step.href}>Visa and invitation letters <ArrowRight size={15} /></a>}
      </div></li>)}</ol>
    </div>)}</section>
    <section className="how-cta wrap">{registrationOpen
      ? <><div><h2>Begin with the invitation code.</h2></div><a className="pill pill-light" href={portalUrl}>Go to the registration portal <span><ArrowUpRight size={16} /></span></a></>
      : <><div><h2>Registration opens on 18 January 2027.</h2><p>Each country’s official contact will receive an invitation code by email.</p></div><a className="pill pill-light" href="/registration/fees-deadlines">Fees and deadlines <span><ArrowRight size={16} /></span></a></>}</section></>
}

// The fees (24 Dec 2026), one panel for each period, under its half of the line of dates above and in the same colour. A
// fee that is the same in both periods spans both. Real tables, so they can be read, copied and zoomed. The amounts are
// in siteData.ts.
function Fees() {
  const { categories, periods, extras } = feeTable
  const price = (amount: number | null) => (amount === null ? <span className="fee-none">N/A</span> : <><small>USD</small> {amount.toLocaleString('en-US')}</>)
  const [firstTeam, secondTeam] = periods[0].rows.map((row) => row.prices[0] ?? 0)
  const usd = (amount: number) => `USD ${amount.toLocaleString('en-US')}`
  return <section className="fee-section wrap" id="fees" aria-labelledby="fees-title">
    <h2 id="fees-title">Fees in US dollars.</h2>
    <div className="fee-periods">
      {periods.map((period, index) => <section className={`fee-panel ${index ? 'fee-panel-regular' : 'fee-panel-early'}`} key={period.name}>
        <h3 id={`fees-${index}`}>{period.name} <span>{period.dates}</span></h3>
        <table aria-labelledby={`fees-${index}`}>
          <thead><tr><td />{period.rows.map((row) => <th scope="col" key={row.label}>{row.label}</th>)}</tr></thead>
          <tbody>{categories.map((category, i) => <tr key={category.name}>
            <th scope="row">{category.name}{category.group && <> <span>{category.group}</span></>}</th>
            {period.rows.map((row) => <td key={row.label}>{price(row.prices[i])}</td>)}
          </tr>)}</tbody>
        </table>
      </section>)}
      <section className="fee-panel fee-panel-both">
        <h3>Same in both periods</h3>
        <dl>{extras.map((extra) => <div key={extra.label}><dt>{extra.label}{extra.note && <> <span>{extra.note}</span></>}</dt><dd>{price(extra.price)}</dd></div>)}</dl>
      </section>
    </div>
    <ul className="fee-notes">
      <li>A team fee covers four contestants and their Team Leader. A country or territory that brings two teams pays both team fees: a previous host in the early bird period pays {usd(firstTeam)} + {usd(secondTeam)} = {usd(firstTeam + secondTeam)}.</li>
      <li>A previous host is an accredited country or territory that has hosted the IOL. One that is not accredited can register one team.</li>
      <li>Everyone shares a room, unless a single room is added for a Team Leader or an observer.</li>
    </ul>
  </section>
}

function RegistrationFees() {
  return <><PageIntro title="Fees, deadlines and how to pay." body="Registration is open from 18 January to 30 April 2027. The fee depends on the day the fees are transferred, and the bank-transfer instructions are in the registration portal." /><section className="reg-dates-page wrap"><RegistrationDates /></section><Fees /><section className="two-col wrap" id="payment"><div><h2>Transfer outside the website, then upload proof.</h2></div><div className="prose"><p>National representatives will use the bank-transfer instructions shown in the registration portal. The website does not collect payment or card details.</p><p>After the transfer, the national representative uploads proof of payment. Finance verifies the proof manually before registration is confirmed.</p></div></section></>
}

const visaSteps = [
  { icon: Search, title: 'Check the rules for your passport', detail: 'Whether you need a visa depends on your nationality, your passport type and where you apply. The Royal Thai Embassy or Consulate responsible for your country can confirm the current rules.' },
  { icon: Mail, title: 'Receive your invitation letter', detail: 'Once the registration payment is confirmed, an invitation letter for each registered person is sent by email.' },
  { icon: Stamp, title: 'Apply for your visa', detail: 'Include the letter with your application. It supports the application, but the decision belongs to the Thai authorities.' },
]

function Visas() {
  return <><PageIntro title="Check the requirements for your own country." body="Visa requirements and application conditions differ by nationality, passport type and country of application. Please confirm the current rules with the Royal Thai Embassy or Consulate responsible for your country." />
    <section className="visa-steps wrap"><header><h2 className="mixed-heading">From registration <em>to visa.</em></h2></header>
      <ol>{visaSteps.map(({ icon: Icon, title, detail }, index) => <li key={title}><span className="visa-step-icon"><Icon size={22} aria-hidden="true" /></span><h3>{index + 1}. {title}</h3><p>{detail}</p></li>)}</ol>
    </section>
    <section className="visa-notes wrap">
      <div><h2>Good to know</h2><ul>
        <li>The organising team cannot tell whether a participant needs a visa, or guarantee the outcome of an application.</li>
        <li>Letters are sent once the payment is confirmed, so registering and paying early leaves more time to apply.</li>
        <li>Documents, timelines and procedures differ between countries. Check the ones for the place you apply from.</li>
      </ul></div>
      <a className="visa-source" href="https://www.thaievisa.go.th/" target="_blank" rel="noreferrer"><strong>Thai e-Visa</strong><p>The official website of Thailand Electronic Visa: check whether you can apply online from your location.</p><em>thaievisa.go.th <ExternalLink size={15} /></em></a>
    </section>
    <SectionLinks links={[{ href: '/registration/how-to-register', label: 'How to register', detail: 'Every step, from the invitation code to the QR badges.' }, { href: '/registration/fees-deadlines', label: 'Fees & deadlines', detail: 'The fee table, registration periods and how payment works.' }, { href: '/contact', label: 'Contact', detail: 'Questions for the organising team.' }]} /></>
}

function EventGuide() {
  return <><PageIntro title="Everything you need for the week." body="Find the schedule, venues, home base, official transportation and the practical guidebook in one place." /><SectionLinks links={[{ href: '/programme', label: 'Schedule & venues', detail: 'The tentative eight-day programme and venue plan.' }, { href: '/event-guide/accommodation', label: 'Accommodation', detail: 'Mandarin Hotel, our home base in Bangkok.' }, { href: '/event-guide/transportation', label: 'Transportation', detail: 'Airport and programme transfers coordinated by the organising team.' }, { href: '/event-guide/guidebook', label: 'Guidebook', detail: 'The downloadable event guide will be added later.' }]} /></>
}

function Accommodation() {
  const [hotel] = venues
  const [active, setActive] = useState(0)
  const image = hotelImages[active]
  return <><PageIntro title="Our home base in Bangkok." body="Mandarin Hotel Bangkok, managed by Centre Point, is the home base for IOL 2027 teams, jury, volunteers and staff." /><section className="hotel-feature wrap"><figure className="hotel-gallery"><div className="hotel-gallery-frame">{active > 0 && <button className="carousel-arrow carousel-arrow-left" type="button" onClick={() => setActive(active - 1)} aria-label="Previous hotel image"><ChevronLeft /></button>}<img key={image.src} src={image.src} alt={image.alt} />{active < hotelImages.length - 1 && <button className="carousel-arrow carousel-arrow-right" type="button" onClick={() => setActive(active + 1)} aria-label="Next hotel image"><ChevronRight /></button>}</div><figcaption><span>{image.caption} · Official Mandarin Hotel Bangkok image</span><span>{active + 1} / {hotelImages.length}</span></figcaption></figure><div><h2>{hotel.name}</h2><p>Located near MRT Sam Yan and within easy reach of Chulalongkorn University and central Bangkok.</p><dl className="hotel-details"><div><dt>Address</dt><dd>{hotel.address}</dd></div><div><dt>Managed by</dt><dd>Centre Point</dd></div><div><dt>Nights provided</dt><dd>From the night of 21 July to the night of 27 July 2027. Other nights are booked and paid for by participants themselves.</dd></div></dl><div className="hotel-actions"><a className="pill" href="https://www.mandarin-bkk.com/" target="_blank" rel="noreferrer">Hotel website <span><ExternalLink size={16} /></span></a><a className="text-link" href="https://www.google.com/maps/search/?api=1&query=Mandarin+Hotel+Bangkok+662+Rama+IV+Road" target="_blank" rel="noreferrer"><MapPin size={16} /> Open in Google Maps</a></div></div></section><section className="hotel-map wrap"><iframe title="Mandarin Hotel Bangkok location" src="https://www.google.com/maps?q=Mandarin+Hotel+Bangkok+662+Rama+IV+Road&output=embed" loading="lazy" allowFullScreen referrerPolicy="no-referrer-when-downgrade" /></section></>
}

function Transportation() {
  const [hotel] = venues
  const journey = [
    { icon: PlaneLanding, when: dateOf('Day 01'), title: 'Arrive in Bangkok', detail: 'Pick-up from Suvarnabhumi (BKK) or Don Mueang (DMK) during the arrival period.' },
    { icon: Hotel, when: 'All week', title: hotel.name, detail: 'The home base for teams, jury, volunteers and staff.' },
    { icon: Bus, when: `${dateOf('Day 02').split(' ')[0]}–${dateOf('Day 07')}`, title: 'Transfers to every venue', detail: 'To the opening at Kasetsart University, the contests at Chulalongkorn University and the city programme.' },
    { icon: PlaneTakeoff, when: dateOf('Day 08'), title: 'Depart', detail: 'Drop-off at BKK or DMK during the departure period.' },
  ]
  return <><PageIntro title="Airport pick-up and getting around." body="Official airport pick-up and drop-off services will be provided at Suvarnabhumi Airport (BKK) and Don Mueang International Airport (DMK) during the designated arrival and departure periods." />
    <section className="transport-journey wrap"><header><h2 className="mixed-heading">The week, <em>from landing to take-off.</em></h2></header>
      <ol>{journey.map(({ icon: Icon, when, title, detail }) => <li key={title}><span className="transport-stop"><Icon size={22} aria-hidden="true" /></span><h3>{title}</h3><p className="transport-when">{when}</p><p>{detail}</p></li>)}</ol>
    </section>
    <section className="transport-airports wrap">
      <article><span>BKK</span><h3>Suvarnabhumi Airport</h3><p>Bangkok’s main international airport.</p><p className="transport-service"><Check size={16} aria-hidden="true" />Pick-up and drop-off provided</p></article>
      <article><span>DMK</span><h3>Don Mueang International Airport</h3><p>Bangkok’s older airport, used by many regional and low-cost airlines.</p><p className="transport-service"><Check size={16} aria-hidden="true" />Pick-up and drop-off provided</p></article>
      <article className="transport-flights"><h3>Share your flights</h3><p>National representatives add everyone’s flights in the registration portal once they are booked. The organising team plans the pick-ups from them. Arriving after 21 July may mean missing the opening ceremony.</p><a className="text-link" href="/registration/how-to-register">How to register <ArrowRight size={15} /></a></article>
    </section>
    <section className="transport-timetable wrap"><div><h2>Airport pick-up timetable</h2><p>Pick-up runs on 21 July 2027 and drop-off on 28 July 2027, at several times through each day. The exact times will be sent by email once the transport plan is confirmed.</p></div>
      <ul>{['Pick-up windows', 'Airport meeting points', 'Who to contact on arrival', 'Coach departure times'].map((item) => <li key={item}><Clock size={16} aria-hidden="true" />{item}</li>)}</ul>
    </section>
    <section className="transport-walk wrap"><RoutePanel /></section></>
}

// Registration dates come from the IOL 2027 fees and important dates notice, the working language deadline from
// ioling.org/upcoming, and the Olympiad days from the programme. Dates are compared in Bangkok time.
const registrationKeyDates = [
  { iso: '2027-01-18', title: 'Registration opens', detail: 'The registration portal opens, with the bank-transfer instructions, and early bird registration begins.' },
  { iso: '2027-01-31', title: 'New working languages', detail: 'A working language that was not used at the previous IOL must be requested before this date.' },
  { iso: '2027-03-12', title: 'Early bird registration ends', detail: 'Regular registration runs from 13 March.' },
  { iso: '2027-04-30', title: 'Regular registration ends', detail: 'The last day of the regular registration period.' },
]
const olympiadKeyDates = schedule.map((item) => ({ iso: `2027-07-${item.date.split(' ')[0]}`, title: item.title, detail: item.detail }))
const utcDate = (iso: string, options: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' })

function KeyDates({ dates, today }: { dates: { iso: string; title: string; detail: string }[]; today: string }) {
  const next = [...registrationKeyDates, ...olympiadKeyDates].find((item) => item.iso >= today)?.iso
  return <ol className="key-dates">{dates.map((item) => {
    const state = item.iso === next ? 'next' : item.iso < today ? 'past' : 'later'
    return <li key={item.iso} className={`key-date is-${state}`}>
      <time dateTime={item.iso}><b>{utcDate(item.iso, { day: 'numeric' })}</b>{utcDate(item.iso, { month: 'short' })}</time>
      <div><strong>{item.title}{state === 'next' && <em>Next</em>}</strong><p>{item.detail}</p></div>
    </li>
  })}</ol>
}

function ImportantDates() {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
  const next = [...registrationKeyDates, ...olympiadKeyDates].find((item) => item.iso >= today)
  const days = next ? Math.round((Date.parse(next.iso) - Date.parse(today)) / 86400000) : 0
  return <><PageIntro title={'Key dates for IOL\u00a02027.'} body="Registration runs from January to April 2027, and the Olympiad takes place in Bangkok from 21 to 28 July. More deadlines will be added once they are approved." />
    {next && <section className="dates-next wrap"><div><h2>Next: {next.title}</h2><p className="dates-next-when">{utcDate(next.iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, {days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}</p></div><p>{next.detail}</p></section>}
    <section className="dates-phases wrap">
      <div className="dates-phase"><header><h2>Registration</h2><p>18 Jan – 30 Apr 2027</p></header><KeyDates dates={registrationKeyDates} today={today} /><a className="text-link" href="/registration/fees-deadlines">Fees and deadlines <ArrowRight size={16} /></a></div>
      <div className="dates-phase dates-phase-dark"><header><h2>The Olympiad</h2><p>21–28 Jul 2027 · Bangkok</p></header><KeyDates dates={olympiadKeyDates} today={today} /><a className="text-link" href="/programme">Schedule and venues <ArrowRight size={16} /></a></div>
    </section></>
}

function Guidebook() {
  return <><PageIntro title="Your practical guide to the week." body="The official programme booklet will be provided later as a downloadable PDF." /><section className="guidebook-panel wrap"><div><h2>One document for the whole week.</h2><p className="prose">The final PDF will gather the confirmed schedule, venue, accommodation, transportation, safety, emergency contact and participant instructions. No placeholder download is provided until the approved file is ready.</p></div><div className="guidebook-placeholder"><span>PDF</span><strong>Guidebook<br />2027</strong><small>Not yet published</small></div></section></>
}

type GalleryPhoto = { src: string; thumb: string; alt: string; caption: string; credit: string; creditUrl: string; size?: 'feature' | 'wide'; videoId?: string }
type ViewerPhoto = GalleryPhoto & { album: string }

const hotelPhoto = (file: string, size?: GalleryPhoto['size']): GalleryPhoto => {
  const image = hotelImages.find((item) => item.src.endsWith(file)) ?? hotelImages[0]
  return { ...image, thumb: `/assets/gallery/thumbs/hotel-${file}`, size, credit: 'Mandarin Hotel Bangkok', creditUrl: 'https://www.mandarin-bkk.com/' }
}
const hostDaysOf = (id: string) => datesLabel((hostDetails.find((host) => host.id === id)?.days ?? []).map(dateOf))

// Until the Olympiad has photographs of its own, the gallery shows the three venues. Most campus photos come from
// Wikimedia Commons under CC BY or CC BY-SA, which require the author, licence and source wherever they are shown;
// the rest come from the universities' own websites and credit the faculty and page they came from.
const galleryPlaces: { id: VenueAlbumId; venue: string; when: string; about: { href: string; label: string }; photos: GalleryPhoto[] }[] = [
  { id: 'hotel', venue: 'Mandarin Hotel Bangkok', when: `${dateOf('Day 01').split(' ')[0]}–${dateOf('Day 08')}`, about: { href: '/event-guide/accommodation', label: 'Accommodation' }, photos: [
    hotelPhoto('01-lobby-atrium.jpg', 'feature'), hotelPhoto('03-lobby-lounge.jpg'), hotelPhoto('10-thai-artwork.jpg'), hotelPhoto('02-reception.jpg'), hotelPhoto('04-pool-garden.jpg'),
    hotelPhoto('05-grand-ballroom.jpg', 'wide'), hotelPhoto('06-ballroom-stage.jpg'), hotelPhoto('08-conference-hall.jpg'),
  ] },
  { id: 'kasetsart', venue: 'Kasetsart University', when: hostDaysOf('kasetsart'), about: { href: '/hosts#kasetsart', label: 'About Kasetsart University' }, photos: [
    { src: '/assets/venues/kasetsart-main-auditorium.jpg', thumb: '/assets/gallery/thumbs/ku-main-auditorium.jpg', alt: 'Main Auditorium of Kasetsart University, Bangkhen campus', caption: 'Main Auditorium', credit: 'David Supervid, CC BY-SA 4.0', creditUrl: 'https://commons.wikimedia.org/wiki/File:Kasetsart_University_Auditorium.jpg', size: 'feature' },
    { src: '/assets/gallery/ku-sign.jpg', thumb: '/assets/gallery/thumbs/ku-sign.jpg', alt: 'Large KASETSART letters on a lawn below a row of coloured flags', caption: 'The Kasetsart sign, Bangkhen campus', credit: 'กสิณธร ราชโอรส, CC BY-SA 4.0', creditUrl: 'https://commons.wikimedia.org/wiki/File:มหาวิทยาลัยเกษตรศาสตร์_วิทยาเขตบางเขน_เขตจตุจักร_กรุงเทพมหานคร_(3).jpg', size: 'wide' },
    { src: '/assets/gallery/ku-pond.jpg', thumb: '/assets/gallery/thumbs/ku-pond.jpg', alt: 'A tall curved sculpture rising from a pond, with a Thai-style pavilion behind it', caption: 'By the pond, Bangkhen campus', credit: 'กสิณธร ราชโอรส, CC BY-SA 4.0', creditUrl: 'https://commons.wikimedia.org/wiki/File:มหาวิทยาลัยเกษตรศาสตร์_วิทยาเขตบางเขน_เขตจตุจักร_กรุงเทพมหานคร_(7).jpg', size: 'wide' },
  ] },
  { id: 'chulalongkorn', venue: 'Chulalongkorn University', when: hostDaysOf('chulalongkorn'), about: { href: '/hosts#chulalongkorn', label: 'About Chulalongkorn University' }, photos: [
    { src: '/assets/gallery/chula-maha-vajiravudh.jpg', thumb: '/assets/gallery/thumbs/chula-maha-vajiravudh.jpg', alt: 'Maha Vajiravudh Building, a white Thai-style building with red roofs, Faculty of Arts, Chulalongkorn University', caption: 'Maha Vajiravudh Building, Faculty of Arts', credit: 'Supanut Arunoprayote, CC BY 4.0', creditUrl: 'https://commons.wikimedia.org/wiki/File:Mahavajiravut_Building_06.23.jpg', size: 'feature' },
    { src: '/assets/gallery/chula-arts-courtyard.jpg', thumb: '/assets/gallery/thumbs/chula-arts-courtyard.jpg', alt: 'Faculty of Arts courtyard and lotus pond at dusk, Chulalongkorn University', caption: 'Faculty of Arts courtyard at dusk', credit: 'BerryJ, CC BY-SA 4.0', creditUrl: 'https://commons.wikimedia.org/wiki/File:01-อาคารคณะอักษรศาสตร์-จุฬาลงกรณ์มหาวิทยาลัย.jpg', size: 'wide' },
    { src: '/assets/gallery/chula-boromrajakumari.jpg', thumb: '/assets/gallery/thumbs/chula-boromrajakumari.jpg', alt: 'Boromrajakumari Building, Faculty of Arts, Chulalongkorn University', caption: 'Boromrajakumari Building', credit: 'Supanut Arunoprayote, CC BY 4.0', creditUrl: 'https://commons.wikimedia.org/wiki/File:Baromratchakumari_Building_06.23.jpg' },
    { src: '/assets/gallery/chula-maha-chulalongkorn.jpg', thumb: '/assets/gallery/thumbs/chula-maha-chulalongkorn.jpg', alt: 'Maha Chulalongkorn Building and its garden, seen from the Maha Vajiravudh Building', caption: 'Maha Chulalongkorn Building', credit: 'BunBn, CC BY-SA 4.0', creditUrl: 'https://commons.wikimedia.org/wiki/File:Mahachulalongkorn.jpg' },
    { src: '/assets/gallery/chula-arts-library.jpg', thumb: '/assets/gallery/thumbs/chula-arts-library.jpg', alt: 'Bookshelves in the Faculty of Arts Library, Chulalongkorn University', caption: 'Faculty of Arts Library', credit: 'Geonuch, CC BY-SA 4.0', creditUrl: 'https://commons.wikimedia.org/wiki/File:Bookshelves_in_Faculty_of_Arts_Library,_Chulalongkorn_University.jpg' },
    { src: '/assets/gallery/chula-sala-phra-kieo.jpg', thumb: '/assets/gallery/thumbs/chula-sala-phra-kieo.jpg', alt: 'Sala Phra Kieo, the university’s multi-purpose hall, under its tall triangular roof', caption: 'Sala Phra Kieo', credit: 'Supanut Arunoprayote, CC BY 4.0', creditUrl: 'https://commons.wikimedia.org/wiki/File:Sala_Phra_Kiao_06.23.jpg' },
    { src: '/assets/gallery/chula-sala-phra-kieo-hall.jpg', thumb: '/assets/gallery/thumbs/chula-sala-phra-kieo-hall.jpg', alt: 'The open hall inside Sala Phra Kieo, set with tables for a student event under a timber roof and a wall of windows', caption: 'The hall inside Sala Phra Kieo', credit: 'BunBn, CC BY-SA 4.0', creditUrl: 'https://commons.wikimedia.org/wiki/File:Salaprakeawinterior2BFD.JPG', size: 'wide' },
    { src: '/assets/gallery/chula-engineering-2.jpg', thumb: '/assets/gallery/thumbs/chula-engineering-2.jpg', alt: 'Engineering Building 2, a three-storey red-brick building from 1939, Faculty of Engineering, Chulalongkorn University', caption: 'Engineering Building 2', credit: 'Faculty of Engineering, Chulalongkorn University', creditUrl: 'https://web.archive.org/web/20230206115702/https://www.chulaengineering2020.com/physical-change/' },
    { src: '/assets/gallery/chula-engineering-2-room.jpg', thumb: '/assets/gallery/thumbs/chula-engineering-2-room.jpg', alt: 'Students at long wooden desks in a lecture room in Engineering Building 2', caption: 'A lecture room in Engineering Building 2', credit: 'Faculty of Engineering, Chulalongkorn University', creditUrl: 'https://web.archive.org/web/20230206115702/https://www.chulaengineering2020.com/physical-change/', size: 'wide' },
    { src: '/assets/gallery/chula-maha-chakri-sirindhorn.jpg', thumb: '/assets/gallery/thumbs/chula-maha-chakri-sirindhorn.jpg', alt: 'Maha Chakri Sirindhorn Building, the Faculty of Arts’ nine-storey teaching building, behind trees', caption: 'Maha Chakri Sirindhorn Building, Faculty of Arts', credit: 'Faculty of Arts, Chulalongkorn University', creditUrl: 'https://www.arts.chula.ac.th/06about/tour-en.html' },
  ] },
]
// The venues' photos, for the full-screen viewer; album names the venue.
const placePhotos: ViewerPhoto[] = galleryPlaces.flatMap((place) => place.photos.map((photo) => ({ ...photo, album: place.venue })))
// The header's slideshow: the venues for now, taking turns between the hotel and the two campuses.
const slideshowPicks = ['/assets/hotel-gallery/01-lobby-atrium.jpg', '/assets/venues/kasetsart-main-auditorium.jpg', '/assets/gallery/chula-maha-vajiravudh.jpg', '/assets/hotel-gallery/05-grand-ballroom.jpg', '/assets/gallery/ku-sign.jpg', '/assets/gallery/chula-arts-courtyard.jpg', '/assets/gallery/ku-pond.jpg', '/assets/gallery/chula-sala-phra-kieo-hall.jpg']
const slideshowPhotos = slideshowPicks.flatMap((src) => placePhotos.filter((photo) => photo.src === src))

// What the content editors add in the back office (meetings of 1 and 4 Dec 2026): photos and YouTube videos, each with
// the day it was taken, its tags and its albums (src/galleryAlbums.ts), the days of the Olympiad and the venues. An item
// can be in several albums; one in none shows under "From the organisers", by date.
type SiteItem = { id: string; kind: 'photo' | 'video'; takenOn: string; caption: string; tags: string[]; albums?: string[]; credit: string | null; imageUrl: string | null; thumbUrl: string; videoId: string | null }
type UploadedPhoto = GalleryPhoto & { takenOn: string; tags: string[]; albums: string[] }
const galleryTagNames: Record<string, string> = { activities: 'Activities', competition: 'Competition', students: 'Students' }
const longDay = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

/** Reads one of the website's /api/site lists: null while loading, 'failed' if it cannot be read. */
function useSiteList<T>(path: string, key: string): T[] | null | 'failed' {
  const [list, setList] = useState<T[] | null | 'failed'>(null)
  useEffect(() => {
    let live = true
    fetch(path).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then((body) => { if (live) setList(body[key] ?? []) }).catch(() => { if (live) setList('failed') })
    return () => { live = false }
  }, [path, key])
  return list
}

function Credit({ photo }: { photo: GalleryPhoto }) {
  const word = photo.videoId ? 'Video' : 'Photo'
  return photo.creditUrl ? <a href={photo.creditUrl} target="_blank" rel="noreferrer">{word}: {photo.credit}</a> : <span>{word}: {photo.credit}</span>
}

function GalleryCredits({ photos }: { photos: GalleryPhoto[] }) {
  const [first] = photos
  if (!first.creditUrl && photos.every((photo) => photo.credit === first.credit)) return <p className="gallery-credits">{photos.every((photo) => photo.videoId) ? (photos.length > 1 ? 'Videos' : 'Video') : photos.some((photo) => photo.videoId) ? 'Photos and videos' : photos.length > 1 ? 'Photos' : 'Photo'}: {first.credit}</p>
  if (photos.every((photo) => photo.creditUrl === first.creditUrl)) return <p className="gallery-credits">Photos: <a href={first.creditUrl} target="_blank" rel="noreferrer">{first.credit}</a></p>
  const fromCommons = photos.every((photo) => photo.creditUrl.startsWith('https://commons.wikimedia.org/'))
  return <p className="gallery-credits">{fromCommons ? 'Photos from Wikimedia Commons' : 'Photos'}: {photos.map((photo, index) => <span key={photo.src}>{index > 0 && ' · '}{photo.caption}, {photo.creditUrl ? <a href={photo.creditUrl} target="_blank" rel="noreferrer">{photo.credit}</a> : photo.credit}</span>)}</p>
}

function GalleryPhotoGrid({ photos, onOpen }: { photos: GalleryPhoto[]; onOpen: (src: string) => void }) {
  return <div className="gallery-photos">{photos.map((photo) => <button key={photo.src} type="button" className={`gallery-photo${photo.size ? ` gallery-photo-${photo.size}` : ''}${photo.videoId ? ' gallery-photo-video' : ''}`} aria-haspopup="dialog" aria-label={`${photo.videoId ? 'Play video' : 'View photo'}: ${photo.caption}`} onClick={() => onOpen(photo.src)}>
    <img src={photo.thumb} alt="" loading="lazy" decoding="async" /><span className="gallery-photo-caption">{photo.caption}</span><span className="gallery-photo-zoom" aria-hidden="true">{photo.videoId ? <Play size={16} /> : <Maximize2 size={16} />}</span>
  </button>)}</div>
}

function useReducedMotion() {
  const query = '(prefers-reduced-motion: reduce)'
  const [reduced, setReduced] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const list = window.matchMedia(query)
    const update = () => setReduced(list.matches)
    list.addEventListener('change', update)
    return () => list.removeEventListener('change', update)
  }, [])
  return reduced
}

// The timing and controls of a photo slideshow: the next photo every 5 seconds. It holds still while the pointer is over
// it or focus is inside it (the hold handlers go on its outer element), after its pause button is pressed, and always for
// people who ask for reduced motion. A swipe steps through it. A photo is only loaded once it is shown or about to be.
function useSlideshow(count: number) {
  const [active, setActive] = useState(0)
  const [loaded, setLoaded] = useState(() => new Set([0, 1 % count]))
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [stopped, setStopped] = useState(false)
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const reduced = useReducedMotion()
  const playing = !reduced && !stopped && !hovered && !focused
  const show = (index: number) => {
    const next = (index + count) % count
    setActive(next)
    setLoaded((current) => new Set([...current, next, (next + 1) % count]))
  }
  useEffect(() => {
    if (!playing) return
    const timer = window.setTimeout(() => show(active + 1), 5000)
    return () => window.clearTimeout(timer)
  })
  const hold = {
    onPointerEnter: (event: React.PointerEvent) => { if (event.pointerType === 'mouse') setHovered(true) },
    onPointerLeave: () => setHovered(false),
    onFocus: () => setFocused(true),
    onBlur: (event: React.FocusEvent) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false) },
    onTouchStart: (event: React.TouchEvent) => { touchStart.current = { x: event.touches[0].clientX, y: event.touches[0].clientY } },
    onTouchEnd: (event: React.TouchEvent) => {
      const delta = swiped(touchStart.current, event.changedTouches[0])
      touchStart.current = null
      if (delta) show(active + delta)
    },
  }
  return { active, show, loaded, playing, reduced, stopped, setStopped, hold }
}

/** Which way a touch moved sideways: 1 for the next photo, -1 for the one before, 0 for a tap or a scroll. */
const swiped = (start: { x: number; y: number } | null, end: { clientX: number; clientY: number }) =>
  start && Math.abs(end.clientX - start.x) > 50 && Math.abs(end.clientX - start.x) > Math.abs(end.clientY - start.y) ? (end.clientX < start.x ? 1 : -1) : 0

// Crossfades between the venues' photos in the Gallery's banner.
function GallerySlideshow({ photos }: { photos: ViewerPhoto[] }) {
  const { active, show, loaded, playing, reduced, stopped, setStopped, hold } = useSlideshow(photos.length)
  const photo = photos[active]
  return <section className="gallery-show" aria-roledescription="carousel" aria-label="Photos of the venues" {...hold}>
    <div className="gallery-show-frame">
      {photos.map((item, index) => <div key={item.src} className={`gallery-show-slide${index === active ? ' active' : ''}`} role="group" aria-roledescription="slide" aria-label={`${index + 1} of ${photos.length}`} aria-hidden={index !== active}>
        {loaded.has(index) && <img src={item.src} alt={item.alt} decoding="async" />}
      </div>)}
      <button className="carousel-arrow carousel-arrow-left" type="button" onClick={() => show(active - 1)} aria-label="Previous photo"><ChevronLeft /></button>
      <button className="carousel-arrow carousel-arrow-right" type="button" onClick={() => show(active + 1)} aria-label="Next photo"><ChevronRight /></button>
    </div>
    <div className="gallery-show-bar">
      <p className="gallery-show-caption" aria-live={playing ? 'off' : 'polite'}><strong>{photo.caption}</strong>{photo.album} · <Credit photo={photo} /></p>
      <div className="gallery-show-controls">
        {!reduced && <button type="button" className="gallery-show-pause" onClick={() => setStopped(!stopped)} aria-label={stopped ? 'Play slideshow' : 'Pause slideshow'}>{stopped ? <Play size={15} /> : <Pause size={15} />}</button>}
        <div className="gallery-show-dots">{photos.map((item, index) => <button key={item.src} type="button" className={index === active ? 'active' : undefined} aria-current={index === active ? 'true' : undefined} onClick={() => show(index)} aria-label={`Show photo ${index + 1}: ${item.caption}`} />)}</div>
      </div>
    </div>
  </section>
}

function GalleryViewer({ photos, index, onIndex }: { photos: ViewerPhoto[]; index: number; onIndex: (index: number | null) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const photo = photos[index]
  const step = (delta: number) => onIndex((index + delta + photos.length) % photos.length)
  useEffect(() => {
    dialog.current?.showModal()
    document.documentElement.classList.add('viewer-open')
    return () => document.documentElement.classList.remove('viewer-open')
  }, [])
  // Load the photos either side, so stepping through feels instant.
  useEffect(() => {
    for (const delta of [-1, 1]) {
      const near = photos[(index + delta + photos.length) % photos.length]
      if (!near.videoId) new Image().src = near.src
    }
  }, [index, photos])
  // A click on the dark area around the photo (the dialog itself) closes the viewer; Escape closes it natively.
  return <dialog ref={dialog} className="gallery-viewer" aria-label={photo.videoId ? 'Video viewer' : 'Photo viewer'} onClose={() => onIndex(null)}
    onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close() }}
    onKeyDown={(event) => { if (event.key === 'ArrowLeft') step(-1); if (event.key === 'ArrowRight') step(1) }}>
    <button type="button" className="gallery-viewer-close" onClick={() => dialog.current?.close()} aria-label="Close photo viewer"><X size={22} /></button>
    <figure onTouchStart={(event) => { touchStart.current = { x: event.touches[0].clientX, y: event.touches[0].clientY } }} onTouchEnd={(event) => { const delta = swiped(touchStart.current, event.changedTouches[0]); touchStart.current = null; if (delta) step(delta) }}>
      {photo.videoId
        ? <div className="gallery-viewer-video" key={photo.src}><iframe src={`https://www.youtube-nocookie.com/embed/${photo.videoId}?autoplay=1&rel=0`} title={photo.caption} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen /></div>
        : <img key={photo.src} src={photo.src} alt={photo.alt} />}
      <figcaption aria-live="polite">
        <div><strong>{photo.caption}</strong><span>{photo.album}</span></div>
        <div><Credit photo={photo} /><span className="gallery-viewer-count">{index + 1} / {photos.length}</span></div>
      </figcaption>
    </figure>
    <button type="button" className="gallery-viewer-step gallery-viewer-prev" onClick={() => step(-1)} aria-label="Previous photo"><ChevronLeft size={26} /></button>
    <button type="button" className="gallery-viewer-step gallery-viewer-next" onClick={() => step(1)} aria-label="Next photo"><ChevronRight size={26} /></button>
  </dialog>
}

function Gallery() {
  const [open, setOpen] = useState<number | null>(null)
  const [tag, setTag] = useState('all')
  const site = useSiteList<SiteItem>('/api/site/gallery', 'items')
  const uploaded: UploadedPhoto[] = Array.isArray(site) ? site.map((item) => ({
    src: item.imageUrl ?? `https://www.youtube.com/watch?v=${item.videoId}`, thumb: item.thumbUrl, alt: item.caption, caption: item.caption,
    credit: item.credit || 'IOL 2027', creditUrl: '', videoId: item.videoId ?? undefined, takenOn: item.takenOn, tags: item.tags, albums: item.albums ?? [],
  })) : []
  const tags = Object.keys(galleryTagNames).filter((name) => uploaded.some((photo) => photo.tags.includes(name)))
  const shown = uploaded.filter((photo) => tag === 'all' || photo.tags.includes(tag))
  const inAlbum = (id: string) => shown.filter((photo) => photo.albums.includes(id))
  const galleryDays = schedule.map((item, index) => ({ ...item, id: dayAlbums[index].id, photos: inAlbum(dayAlbums[index].id) }))
  const places = galleryPlaces.map((place) => ({ ...place, added: inAlbum(place.id) }))
  const unsorted = shown.filter((photo) => !photo.albums.length)
  const latest = [...new Set(unsorted.map((photo) => photo.takenOn))].map((date) => ({ date, photos: unsorted.filter((photo) => photo.takenOn === date) }))
  // Every photo and video on the page, in page order, for the full-screen viewer. One in several albums is there once
  // for each, so stepping through an album stays in it.
  const viewerPhotos: ViewerPhoto[] = [
    ...latest.flatMap((group) => group.photos.map((photo) => ({ ...photo, album: longDay(group.date) }))),
    ...galleryDays.flatMap((day) => day.photos.map((photo) => ({ ...photo, album: `${day.day} · ${day.title}` }))),
    ...places.flatMap((place) => [...place.photos, ...place.added].map((photo) => ({ ...photo, album: place.venue }))),
  ]
  const opener = (album: string) => (src: string) => setOpen(viewerPhotos.findIndex((photo) => photo.src === src && photo.album === album))
  return <>
    <section className="page-intro gallery-intro grain">
      <div className="gallery-intro-copy"><h1>The week in pictures.</h1><p className="lede">Photographs from IOL 2027 will be added after the July 2027 programme, one album for each day. Until then, look around the hotel and the two campuses where the week takes place.</p></div>
      <GallerySlideshow photos={slideshowPhotos} />
    </section>
    {uploaded.length > 0 && <section id="photos" className="gallery-latest wrap" aria-labelledby="gallery-latest-title">
      <header className="gallery-days-head"><div><h2 id="gallery-latest-title">Photos and videos.</h2></div>
        {tags.length > 0 && <div className="gallery-filter" role="group" aria-label="Show">
          {['all', ...tags].map((name) => <button key={name} type="button" aria-pressed={tag === name} onClick={() => setTag(name)}>{name === 'all' ? 'All' : galleryTagNames[name]}</button>)}
        </div>}
      </header>
      {latest.map((group) => <div key={group.date} className="gallery-latest-day">
        <h3>{longDay(group.date)}</h3>
        <GalleryPhotoGrid photos={group.photos} onOpen={opener(longDay(group.date))} />
        <GalleryCredits photos={group.photos} />
      </div>)}
      {!latest.length && <p className="gallery-latest-none">{shown.length ? 'They are in the albums below.' : 'Nothing with this tag yet.'}</p>}
    </section>}
    <section id="albums" className="gallery-days wrap" aria-labelledby="gallery-days-title">
      <header className="gallery-days-head"><div><h2 id="gallery-days-title">One album for every day.</h2></div><p>Photographs from the Olympiad will be added after the week, sorted by day to match the <a href="/programme">programme</a>, from the first arrivals to the last departures.</p></header>
      <ol className="gallery-days-list">{galleryDays.map((day) => {
        const Icon = dayIcons[day.day] ?? Camera
        const [dayOfMonth, month] = day.date.split(' ')
        const filled = day.photos.length > 0
        return <li key={day.id} id={day.id} data-venue={day.venue} className={`gallery-day${filled ? ' gallery-day-filled' : ''}`}>
          <div className="gallery-day-text">
            <h3>{day.title}</h3>
            <p className="gallery-day-no">{filled ? `${day.day} · ${day.date} · ${day.photos.length} ${day.photos.length === 1 ? 'item' : 'items'}` : day.day}</p>
            {!filled && <p className="gallery-day-later">Photos from this day will appear here after the Olympiad.</p>}
          </div>
          {filled
            ? <><GalleryPhotoGrid photos={day.photos} onOpen={opener(`${day.day} · ${day.title}`)} /><GalleryCredits photos={day.photos} /></>
            : <div className="gallery-day-cover" aria-hidden="true"><span className="gallery-day-icon"><Icon size={20} /></span><strong>{dayOfMonth}<small>{month}</small></strong></div>}
        </li>
      })}</ol>
    </section>
    <section id="venues" className="gallery-venues"><div className="wrap">
      <header className="gallery-venues-head"><div><h2>See where it happens.</h2></div><p>The week moves between a hotel in central Bangkok and two university campuses. Take a look around them before you arrive.</p></header>
      <nav className="gallery-jump" aria-label="Venues">
        {places.map((place) => {
          const count = place.photos.length + place.added.length
          return <a key={place.id} href={`#${place.id}`}><img src={place.photos[0].thumb} alt="" /><span><strong>{place.venue}</strong>{count} {place.added.some((photo) => photo.videoId) ? 'photos and videos' : 'photos'}</span><ArrowDown size={18} aria-hidden="true" /></a>
        })}
      </nav>
    </div></section>
    {places.map((place, index) => {
      const venue = venues.find((item) => item.name === place.venue)
      return <section key={place.id} id={place.id} className="gallery-place wrap">
        <header className="gallery-place-head">
          <span className="gallery-place-index" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
          <div><h2>{place.venue}</h2><p className="gallery-place-when">{venue?.role}, <span className="nowrap">{place.when}</span></p></div>
          <div><p>{venue?.detail}</p><a className="text-link" href={place.about.href}>{place.about.label} <ArrowRight size={15} /></a></div>
        </header>
        <GalleryPhotoGrid photos={[...place.photos, ...place.added]} onOpen={opener(place.venue)} />
        <GalleryCredits photos={place.photos} />
        {place.added.length > 0 && <GalleryCredits photos={place.added} />}
      </section>
    })}
    <SectionLinks links={[{ href: '/programme', label: 'Schedule & venues', detail: 'What happens on each day, and where.' }, { href: '/event-guide/accommodation', label: 'Accommodation', detail: 'Mandarin Hotel Bangkok, the home base for the week.' }, { href: '/hosts', label: 'Hosts', detail: 'POSN, Chulalongkorn University and Kasetsart University.' }]} />
    {open !== null && open >= 0 && <GalleryViewer photos={viewerPhotos} index={open} onIndex={setOpen} />}
  </>
}

function People() {
  return <><PageIntro title={'The people behind IOL\u00a02027.'} body="Committee, jury and volunteer information will be added when the approved names and roles are provided." /><SectionLinks links={[{ href: '/people/committee', label: 'Committee', detail: 'The full Thai-language roster of the organising committees and subcommittees.' }, { href: '/people/jury', label: 'Jury', detail: 'The international jury, who write, edit and mark the contest problems.' },{ href: '/people/volunteers', label: 'Volunteers', detail: 'The people who welcome and guide every team.' }]} /></>
}

function CommitteeRoster() {
  const [active, setActive] = useState(0)
  const scrollRef = useRef<HTMLDivElement>(null)
  const committee = committees[active]
  useEffect(() => { scrollRef.current?.scrollTo({ top: 0 }) }, [active])
  const total = committee.groups.reduce((sum, group) => sum + group.members.length, 0)
  return <section className="committee-roster wrap">
    <div className="committee-intro">
      <div><h2 className="thai">{committeeHeading.titleTh}</h2></div>
      <p className="thai committee-subtitle">{committeeHeading.subtitleTh}</p>
    </div>
    <article className="committee-patron"><span>{royalPatron.role}</span><strong className="thai">{royalPatron.name}</strong></article>
    <div className="committee-panel">
      <nav className="committee-tabs" aria-label="Committees and subcommittees">
        {committees.map((item, index) => <button key={item.number} type="button" className={index === active ? 'active' : undefined} aria-current={index === active ? 'true' : undefined} onClick={() => setActive(index)}>
          <span>{item.number.padStart(2, '0')}</span>
          <em className="thai">{item.nameTh}</em>
          <small>{item.nameEn}</small>
        </button>)}
      </nav>
      <div className="committee-box">
        <header><div><h3 className="thai">{committee.nameTh}</h3><p>{committee.nameEn}</p></div><span>{total} รายชื่อ</span></header>
        <div className="committee-scroll" ref={scrollRef} tabIndex={0} role="group" aria-label={committee.nameTh}>
          {committee.groups.map((group) => <div className="committee-group" key={group.heading}>
            <h4 className="thai">{group.heading}</h4>
            <ul>{group.members.map((member, index) => <li key={`${member.name}-${index}`}><span className="thai">{member.name}</span><small className="thai">{member.role}</small></li>)}</ul>
          </div>)}
        </div>
      </div>
    </div>
    <p className="committee-note">Names and roles are published in Thai as approved in the official appointment document. English committee labels are provided for navigation only.</p>
  </section>
}

/** The people staff have put on the Jury or Volunteers page, and the page's text if they changed it; nobody and null while loading. */
function usePeoplePage(page: PeoplePageId) {
  const [content, setContent] = useState<{ people: SitePerson[]; text: PageText | null; loaded: boolean }>({ people: [], text: null, loaded: false })
  useEffect(() => {
    let live = true
    // If it cannot be read, the page still has its built-in text.
    const done = (body: { people?: SitePerson[]; text?: PageText | null }) => { if (live) setContent({ people: body.people ?? [], text: body.text ?? null, loaded: true }) }
    fetch(`/api/site/people/${page}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then(done).catch(() => done({}))
    return () => { live = false }
  }, [page])
  return content
}

function PeopleGrid({ heading, people }: { heading: string; people: SitePerson[] }) {
  return <section className="people-shown wrap" aria-labelledby="people-shown-title">
    <h2 id="people-shown-title">{heading}</h2>
    <ul className="people-grid">{people.map((person) => <li key={person.id}>
      {person.photoUrl ? <img src={person.photoUrl} alt={`Photo of ${person.name}`} width={800} height={1000} loading="lazy" decoding="async" /> : <span className="people-no-photo" aria-hidden="true">{initials(person.name)}</span>}
      <h3>{person.name}</h3>
      {(person.role || person.country) && <p className="people-role">{[person.role, person.country].filter(Boolean).join(', ')}</p>}
      {person.about && <p className="people-about">{person.about}</p>}
    </li>)}</ul>
  </section>
}

// The Jury and Volunteers pages: whoever staff have added in the back office (1 Jan 2027), then the page's text. The jury
// and the IOL Problem Committee are the same people, so the site has a Jury page only (IOL Board, 16 Nov 2026).
function PeoplePage({ page }: { page: PeoplePageId }) {
  const { title, heading, nobodyYet, builtIn } = peoplePages[page]
  const { people, text, loaded } = usePeoplePage(page)
  const { intro, sections } = text ?? builtIn
  return <div className="people-page" aria-busy={!loaded}><PageIntro title={title} body={intro} />
    {people.length > 0 && <PeopleGrid heading={heading} people={people} />}
    {sections.map((section, i) => <section key={`${i}-${section.heading}`} className="two-col wrap"><div><h2>{section.heading}</h2></div><div className="prose">
      <PageProse text={section.body} />
      {i === 0 && nobodyYet && !people.length && <p>{nobodyYet}</p>}
      {section.linkUrl && (/^https?:/.test(section.linkUrl) ? <OutLink href={section.linkUrl}>{section.linkLabel || 'Read more'}</OutLink>
        : <a className="text-link" href={section.linkUrl}>{section.linkLabel || 'Read more'} <ArrowRight size={15} /></a>)}
    </div></section>)}
    {page === 'volunteers' && <section className="two-col wrap vol-apply" id="apply"><div><h2>Apply to volunteer.</h2></div><Suspense fallback={<p className="vol-hint vol-loading">Loading the form…</p>}><VolunteerForm /></Suspense></section>}
  </div>
}

function CommitteePage() {
  return <><PageIntro title="Committee" body="The approved committee roster and role descriptions for IOL 2027." /><CommitteeRoster /></>
}

function Contact() {
  return <><PageIntro title="Contact the organisers." body="For enquiries regarding IOL 2027, visa-related issues, sponsorship, programme information, future announcements, or any other issues, please contact the Local Organising Committee by email." /><section className="contact-panel wrap"><div><a className="contact-email" href="mailto:iol2027.th@gmail.com">iol2027.th@gmail.com</a></div><div className="prose"><p>Please include a clear subject line and the participant's country or team where relevant, so the enquiry can reach the appropriate organising team.</p><a className="pill" href="mailto:iol2027.th@gmail.com?subject=IOL%202027%20enquiry">Send an enquiry <span><ArrowRight size={16} /></span></a></div></section></>
}

function Privacy() {
  return <><PageIntro title="How we handle personal data." body="IOL 2027 will collect and use participant information only for legitimate registration, safety and event-operation purposes." /><section className="two-col wrap"><div><h2>Clear purpose. Limited access. Responsible deletion.</h2></div><div className="prose"><p>Registration may include identity, passport, contact, accommodation, transport, dietary, accessibility, guardian, emergency-contact, payment-proof, check-in and event-operation data.</p><p>Access will be limited by staff role. The final notice will identify the legal data controller, applicable lawful bases, retention periods, service providers and contact route for rights requests under Thailand's Personal Data Protection Act.</p></div></section></>
}

function ExternalResultsRedirect() {
  useEffect(() => { window.location.replace('https://ioling.org/results/by_year/') }, [])
  return <PageIntro title="Opening the official IOL results archive." body="If the archive does not open automatically, use the Results link in the navigation." />
}

function DocsPage({ page }: { page?: DocsPageId }) {
  return <Suspense fallback={<div className="docs-loading" />}><Docs page={page} /></Suspense>
}

function NotFound() {
  return <><PageIntro title="Page not found." body="The page may have moved or is not published yet." /><div className="not-found-link wrap"><LinkButton href="/">Return home</LinkButton></div></>
}

// Sub-pages that are sections of a longer page open scrolled to that section.
const sectionRoutes: Record<string, string> = { '/registration/accredited-countries': 'accredited-countries', '/registration/working-languages': 'working-languages', '/registration/payment': 'payment' }

function App() {
  useEffect(() => {
    const section = window.location.hash ? decodeURIComponent(window.location.hash.slice(1)) : sectionRoutes[window.location.pathname.replace(/\/$/, '')]
    const target = section ? document.getElementById(section) : null
    if (!target) { window.scrollTo(0, 0); return }
    target.scrollIntoView()
    // Images above the anchor can still be loading; settle on the anchor once they have.
    if (document.readyState !== 'complete') window.addEventListener('load', () => target.scrollIntoView(), { once: true })
  }, [])
  const requested = window.location.pathname.replace(/\/$/, '') || '/'
  // The portal is its own site now: its old addresses here send people there, or to this page while registration is closed.
  const path = !registrationOpen && ['/registration/team-leader', '/registration/check-in'].includes(requested) ? '/registration' : requested
  // Hidden sections show the not-found page.
  const hidden = hiddenSections.some((section) => path === section || path.startsWith(`${section}/`))
  const pages: Record<string, React.ReactElement> = {
    '/': <Home />,
    '/about': <About />, '/about/the-iol': <About />, '/about/thailand': <Thailand />, '/about/thai-language': <ThaiLanguage />, '/about/important-dates': <ImportantDates />, '/thailand': <Thailand />,
    '/hosts': <Hosts />, '/sponsors': <Sponsors />,
    '/registration': <Registration />, '/registration/how-to-register': <RegistrationHow />, '/registration/team-leader': <PortalRedirect to={`${portalUrl}/${window.location.search}`} />, '/registration/check-in': <PortalRedirect to={`${portalUrl}/check-in`} />, '/registration/fees-deadlines': <RegistrationFees />, '/registration/payment': <RegistrationFees />, '/registration/visas': <Visas />, '/registration/accredited-countries': <Registration />, '/registration/working-languages': <Registration />,
    '/event-guide': <EventGuide />, '/programme': <Programme />, '/event-guide/accommodation': <Accommodation />, '/event-guide/transportation': <Transportation />, '/event-guide/guidebook': <Guidebook />,
    '/logistics': <EventGuide />, '/logistics/accommodation': <Accommodation />, '/logistics/transportation': <Transportation />, '/logistics/important-dates': <ImportantDates />, '/logistics/guidebook': <Guidebook />,
    '/explore': <Thailand />, '/explore/excursions': <Thailand />, '/explore/culture': <Thailand />, '/explore/city-guide': <Thailand />,
    '/gallery': <Gallery />, '/media': <Gallery />, '/media/gallery': <Gallery />, '/media/press': <Contact />, '/news': <Home />,
    '/docs': <DocsPage />, '/docs/national-representatives': <DocsPage page="national-representatives" />, '/docs/jury': <DocsPage page="jury" />, '/docs/volunteers': <DocsPage page="volunteers" />, '/docs/faq': <DocsPage page="faq" />, '/help': <DocsPage />, '/faq': <DocsPage page="faq" />,
    '/people': <People />, '/people/committee': <CommitteePage />, '/people/jury': <PeoplePage page="jury" />, '/people/problem-committee': <PeoplePage page="jury" />, '/people/volunteers': <PeoplePage page="volunteers" />,
    '/results': <ExternalResultsRedirect />, '/results/individual': <ExternalResultsRedirect />, '/results/team': <ExternalResultsRedirect />,
    '/contact': <Contact />, '/privacy': <Privacy />,
  }
  const shown = !hidden && pages[path]
  const found = Boolean(shown)
  // The browser tab and bookmarks name the page: its menu label, or its heading where it is not in the menu. The guides name themselves.
  useEffect(() => {
    if (path === '/' || /^\/(docs|help|faq)/.test(path)) return
    const name = found ? navigation.flatMap((item) => [item, ...(item.children ?? [])]).find((item) => item.href === path)?.label ?? document.querySelector('h1')?.textContent?.replace(/\.$/, '') : 'Page not found'
    if (name) document.title = `${name} · IOL 2027`
  }, [path, found])
  return <div className="app"><Header /><main>{shown || <NotFound />}</main><Footer /></div>
}

export default App
