// Passport and Thai ID card numbers, and nationalities (the user, 22 Dec 2026). The server checks the same rules
// (server/identity.js) and shares the list of countries (server/nationalities.json).
import list from '../../server/nationalities.json'

/** `people`: the nationality in a word ("Thai"), shown beside the country in the list; `words`: what else is read as the country. */
export type Nationality = { code: string; name: string; people?: string; words?: string[]; passport?: number; note?: string }
export const nationalities: Nationality[] = (list as Nationality[]).map((n) => ({ ...n, note: n.people }))

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'").toLowerCase().trim()
const search = new Map(nationalities.map((n) => [n.name, [n.name, ...(n.words ?? [])].map(plain)]))
// Searched as well, but never read as one country: two countries' people are "Dominican", and two "Congolese".
const people = new Map(nationalities.map((n) => [n.name, plain(n.people ?? '')]))

/** The countries whose name, or a word for them ("Thai", "UK"), matches; those starting with it come first. */
export function findNationalities(text: string) {
  const term = plain(text)
  if (!term) return nationalities
  const rank = (n: Nationality) => { const words = [...search.get(n.name)!, people.get(n.name)!]; return words.includes(term) ? 0 : words[0].startsWith(term) ? 1 : words.some((w) => w.startsWith(term)) ? 2 : words.some((w) => w.includes(term)) ? 3 : 4 }
  return nationalities.map((n) => ({ n, at: rank(n) })).filter((x) => x.at < 4).sort((a, b) => a.at - b.at).map((x) => x.n)
}
/** The country in the list for its name or a word for it, or nothing when it is neither. */
export const nationalityOf = (value?: string | null) => {
  const wanted = plain(String(value ?? '').replace(/\(TEST\)/, ''))
  return wanted ? nationalities.find((n) => search.get(n.name)!.includes(wanted)) : undefined
}

/** As it is typed: Thai numerals as digits, capital letters. */
export const tidyNumber = (text: string) => text.replace(/[\u0E50-\u0E59]/g, (d) => String(d.charCodeAt(0) - 0x0E50)).toUpperCase()
const bare = (text: string) => tidyNumber(text).replace(/[\s.-]/g, '')

const thaiIdValid = (digits: string) => (11 - ([...digits.slice(0, 12)].reduce((sum, digit, i) => sum + Number(digit) * (13 - i), 0) % 11)) % 10 === Number(digits[12])

/**
 * What is wrong with the number, in words, or null. `typing`: only what more typing cannot put right (a letter where
 * none can be, too many digits). Empty is not wrong here: it is "still needed", as for any field.
 */
export function numberProblem(text: string, thaiId: boolean, typing = false): string | null {
  const number = bare(text)
  if (!number) return null
  const has = `This has ${number.length}.`
  if (thaiId) {
    if (/\D/.test(number)) return 'A Thai ID card number has digits only.'
    if (number.length > 13) return `Too long: a Thai ID card number has 13 digits. ${has}`
    if (typing && number.length < 13) return null
    if (number.length < 13) return `Too short: a Thai ID card number has 13 digits. ${has}`
    return thaiIdValid(number) ? null : 'This is not a valid Thai ID card number: the last digit does not match the others. Check it against the card.'
  }
  if (/[^A-Z0-9]/.test(number)) return 'A passport number has only the letters A to Z and digits.'
  if (/^\d{13}$/.test(number)) return 'This looks like a Thai ID card number. Tick the Thai national box above to use a Thai ID card, or enter the passport number.'
  if (number.length > 9) return `Too long: a passport number has at most 9 letters and digits. ${has}`
  if (typing) return null
  if (number.length < 6) return `Too short: a passport number has at least 6 letters and digits. ${has}`
  if (!/\d/.test(number)) return 'A passport number has digits in it. Copy it from the passport.'
  if (/^[A-Z]*0+[A-Z]*$/.test(number)) return 'This is not a passport number: all its digits are 0.'
  return null
}

/** For a passport number that can be saved but is worth a second look: not the usual length for its country. */
export function numberDoubt(text: string, nationality?: string | null): string | null {
  const number = bare(text)
  const country = nationalityOf(nationality)
  if (!number || numberProblem(text, false)) return null
  if (country?.passport && number.length !== country.passport) return `Please check this number: passports of ${/^(United|Netherlands|Philippines|Republic)/.test(country.name) ? 'the ' : ''}${country.name} usually have ${country.passport} letters and digits, and this has ${number.length}. If it is right, you can save it.`
  if (/(\d)\1{5}/.test(number)) return 'Please check this number: the same digit is repeated many times. If it is right, you can save it.'
  return null
}
