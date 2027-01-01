// The website's Jury and Volunteers pages (1 Jan 2027). Staff choose who is shown and can change each page's text in the
// back office (registration/staff/PeoplePages.tsx); until they do, the page says what is written here.
import type { ReactNode } from 'react'

export type PeoplePageId = 'jury' | 'volunteers'
export type PageSection = { heading: string; body: string; linkUrl: string | null; linkLabel: string | null }
export type PageText = { intro: string; sections: PageSection[] }
/** Someone on the page, as the website receives them. */
export type SitePerson = { id: string; name: string; role: string | null; country: string | null; about: string | null; photoUrl: string | null }

type PeoplePage = {
  title: string
  path: string
  /** Above the people, once there are any. */
  heading: string
  /** Closes the first section for as long as nobody is shown. */
  nobodyYet?: string
  /** One of them, in the back office. */
  one: string
  builtIn: PageText
}

export const peoplePages: Record<PeoplePageId, PeoplePage> = {
  jury: {
    title: 'Jury', path: '/people/jury', heading: 'Meet the jury.', one: 'jury member',
    nobodyYet: 'Each jury member’s photo and role will appear on this page closer to the Olympiad.',
    builtIn: {
      intro: 'The international jury writes the problems, edits multiple language versions, and marks the problems for both the individual and team contests.',
      sections: [
        {
          heading: 'Drawn from the IOL Problem Committee.',
          body: 'The IOL 2027 jury is selected from the members of the IOL Problem Committee, listed on ioling.org.',
          linkUrl: 'https://ioling.org/pc/', linkLabel: 'The IOL Problem Committee',
        },
        {
          heading: 'Each jury member registers on their own.',
          body: `Invited jury members receive an invitation code by email from iol2027.th@gmail.com, and use it to register in the IOL 2027 registration portal: their own details and photo, their flights once booked, and a signed consent form about photos, videos and personal data.

The organisers provide the hotel from the night of 21 July to the night of 27 July, and airport pick-up at Suvarnabhumi (BKK) and Don Mueang (DMK) on 21 July, with drop-off on 28 July. Bringing an observer or asking for a single room has a fee.

Details are due by 31 May 2027, and flights by 30 June 2027. No code yet? Write to iol2027.th@gmail.com.`,
          linkUrl: null, linkLabel: null,
        },
      ],
    },
  },
  volunteers: {
    title: 'Volunteers', path: '/people/volunteers', heading: 'Meet the volunteers.', one: 'volunteer',
    builtIn: {
      intro: 'Volunteers welcome every team, guide them around Bangkok and help the Olympiad run day to day.',
      sections: [
        {
          heading: 'Interested in volunteering?',
          body: `Fill in the [application form](#apply) below and tell us a little about yourself. Volunteers are selected from the applications.

We look for volunteers who have:

- a good command of English;
- familiarity with the IOL and its activities;
- the maturity and sense of responsibility to assist Team Leaders and support contestants.

Volunteers must be 20 or over on 21 July 2027, the arrival day. Priority goes to those based in Thailand, or otherwise available locally during the event. Selected volunteers receive an invitation code to register in the registration portal.`,
          linkUrl: null, linkLabel: null,
        },
      ],
    },
  },
}

/** A link of the page's text: another site opens in a tab of its own. */
function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return /^https?:/.test(href) ? <a className="inline-link" href={href} target="_blank" rel="noreferrer">{children}</a> : <a className="inline-link" href={href}>{children}</a>
}

// [words](address), an email address, or a full web address. Only addresses a page may safely link to.
const links = /\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:|\/(?!\/)|#)[^\s)]*)\)|([\w.+-]+@[\w-]+(?:\.[\w-]+)+)|(https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"’”])/g

export function withLinks(line: string): ReactNode[] {
  const parts: ReactNode[] = []
  let from = 0
  for (const found of line.matchAll(links)) {
    if (found.index > from) parts.push(line.slice(from, found.index))
    const [whole, words, address, email, url] = found
    parts.push(<TextLink key={found.index} href={address ?? (email ? `mailto:${email}` : url)}>{words ?? email ?? url}</TextLink>)
    from = found.index + whole.length
  }
  if (from < line.length) parts.push(line.slice(from))
  return parts
}

/** A section's text as staff type it: an empty line starts a new paragraph, and lines that start with "- " make a list. */
export function PageProse({ text }: { text: string }) {
  return <>{text.split(/\r?\n\s*\r?\n/).map((block) => block.trim()).filter(Boolean).flatMap((block, n) => {
    // A list may follow its sentence without an empty line between them.
    const groups: { list: boolean; lines: string[] }[] = []
    for (const line of block.split(/\r?\n/)) {
      const item = line.match(/^\s*[-•]\s+(.*)$/)
      const last = groups[groups.length - 1]
      if (last && last.list === Boolean(item)) last.lines.push(item ? item[1] : line)
      else groups.push({ list: Boolean(item), lines: [item ? item[1] : line] })
    }
    return groups.map((group, i) => (group.list
      ? <ul key={`${n}-${i}`}>{group.lines.map((line, k) => <li key={k}>{withLinks(line)}</li>)}</ul>
      : <p key={`${n}-${i}`}>{group.lines.flatMap((line, k) => (k ? [<br key={`b${k}`} />, ...withLinks(line)] : withLinks(line)))}</p>))
  })}</>
}

/** Two letters to stand where a photo would be. */
export const initials = (name: string) => {
  const words = name.replace(/\b(Dr|Prof|Professor|Assoc|Asst|Mr|Mrs|Ms|Miss)\b\.?/gi, ' ').split(/\s+/).filter((word) => /\p{L}/u.test(word))
  return [words[0], words.length > 1 ? words[words.length - 1] : ''].map((word) => [...(word ?? '')].find((c) => /\p{L}/u.test(c)) ?? '').join('').toUpperCase()
}
