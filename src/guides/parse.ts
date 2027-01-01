// The guides at /docs are written in the .md files beside this one, and the Word guide for national representatives is
// built from the same files (scripts/guide-docx.py), so each text exists once. They use a small part of Markdown:
//   # Section {#id}      ## Heading {#id} (a question, in faq.md)      - bullets      1. steps      | tables |
//   ![what it shows](picture.webp), then one line for each number drawn on the picture: (1) what it points at
//   > something to be careful about      {{fees}} the fee table from siteData.ts      **bold**      [words](address)
// An empty line ends each of these. Steps go on counting after a picture: start the next one with its own number.
export type Block =
  | { kind: 'heading'; id: string; text: string }
  | { kind: 'text' | 'note'; text: string }
  | { kind: 'bullets'; items: string[] }
  | { kind: 'steps'; start: number; items: string[] }
  | { kind: 'table'; head: string[]; rows: string[][] }
  | { kind: 'picture'; src: string; alt: string; legend: string[] }
  | { kind: 'fees' }
export type GuideSection = { id: string; title: string; blocks: Block[] }
export type Guide = { title: string; intro: string; sections: GuideSection[] }

const heading = /^(#{1,2}) (.+?) \{#([\w-]+)\}$/
const picture = /^!\[(.+)\]\(([\w-]+\.webp)\)$/
const cells = (line: string) => line.replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim())
const without = (lines: string[], mark: RegExp) => lines.map((line) => line.replace(mark, ''))

function blockOf(lines: string[]): Block {
  const [first] = lines
  const shown = first.match(picture)
  if (shown) return { kind: 'picture', alt: shown[1], src: shown[2], legend: without(lines.slice(1), /^\(\d+\) /) }
  if (first === '{{fees}}') return { kind: 'fees' }
  if (first.startsWith('- ')) return { kind: 'bullets', items: without(lines, /^- /) }
  if (/^\d+\. /.test(first)) return { kind: 'steps', start: Number.parseInt(first), items: without(lines, /^\d+\. /) }
  if (first.startsWith('|')) return { kind: 'table', head: cells(first), rows: lines.slice(2).map(cells) }
  if (first.startsWith('> ')) return { kind: 'note', text: without(lines, /^> /).join(' ') }
  return { kind: 'text', text: lines.join(' ') }
}

export function parseGuide(source: string): Guide {
  const [, front = '', body = ''] = source.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? []
  const about = (key: string) => front.match(new RegExp(`^${key}: (.*)$`, 'm'))?.[1] ?? ''
  const sections: GuideSection[] = []
  for (const chunk of body.split(/\n{2,}/).map((text) => text.trim()).filter(Boolean)) {
    const [, level, title, id] = chunk.match(heading) ?? []
    if (level === '#') sections.push({ id, title, blocks: [] })
    else sections.at(-1)?.blocks.push(level ? { kind: 'heading', id, text: title } : blockOf(chunk.split('\n')))
  }
  return { title: about('title'), intro: about('intro'), sections }
}

/** A section of faq.md as questions, each with the blocks of its answer. */
export function questionsOf(section: GuideSection) {
  const questions: { id: string; text: string; answer: Block[] }[] = []
  for (const block of section.blocks) {
    if (block.kind === 'heading') questions.push({ id: block.id, text: block.text, answer: [] })
    else questions.at(-1)?.answer.push(block)
  }
  return questions
}
