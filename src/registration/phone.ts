// Phone numbers by country (the user, 22 Dec 2026): the calling codes, how many digits each country's numbers have, and
// the one format they are saved in, E.164 ("+66812345678"). The server checks the same rules (server/phone.js). Loaded
// only with a phone field, as the numbering rules of every country are not small.
import { getCountries, getCountryCallingCode, Metadata, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/max'
import examples from 'libphonenumber-js/examples.mobile.json'

export type { CountryCode }
/** `note` is the calling code again, as the list of countries shows it. */
export type PhoneCountry = { code: CountryCode; name: string; dial: string; note: string; search: string }

// Names people also look for, and those country lists write differently.
const otherNames: Record<string, string> = {
  AE: 'UAE', BA: 'Bosnia', CD: 'DR Congo, Democratic Republic of the Congo', CI: 'Ivory Coast', CZ: 'Czech Republic', GB: 'UK, Great Britain, England, Scotland, Wales',
  HK: 'Hong Kong', IM: 'Isle of Man', KR: 'Korea, Republic of Korea', KP: 'North Korea', LA: 'Lao', MK: 'Macedonia', MM: 'Burma', MO: 'Macau, Macao', NL: 'Holland, The Netherlands',
  RU: 'Russian Federation', SY: 'Syria', SZ: 'Swaziland', TR: 'Turkey, Turkiye', TW: 'Chinese Taipei', US: 'USA, America, United States of America', VN: 'Viet Nam',
}
const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })
export const countries: PhoneCountry[] = getCountries()
  .map((code) => {
    const name = regionNames.of(code) ?? code
    const dial = `+${getCountryCallingCode(code)}`
    return { code, name, dial, note: dial, search: plain(`${name}, ${otherNames[code] ?? ''}, ${code}, ${dial}`) }
  })
  .sort((a, b) => a.name.localeCompare(b.name, 'en'))
export const countryOf = (code?: string) => countries.find((c) => c.code === code)

/** Countries whose name, short name or calling code matches; those starting with it come first. */
export function findCountries(text: string) {
  const term = plain(text)
  if (!term) return countries
  const code = /^\+?\d+$/.test(term) ? `+${term.replace('+', '')}` : ''
  if (code) return countries.filter((c) => c.dial.startsWith(code)).sort((a, b) => Number(b.dial === code) - Number(a.dial === code))
  return countries.filter((c) => c.search.includes(term)).sort((a, b) => Number(plain(b.name).startsWith(term)) - Number(plain(a.name).startsWith(term)))
}

/** The country a delegation's name stands for ("Thailand (TEST)", "United Kingdom", "Chinese Taipei"), if it is one. */
export function countryNamed(name?: string | null): CountryCode | undefined {
  const wanted = plain(String(name ?? '').replace(/\(.*?\)/g, ''))
  if (!wanted) return undefined
  return countries.find((c) => plain(c.name) === wanted || (otherNames[c.code] ?? '').split(',').some((n) => n && plain(n) === wanted))?.code
}

const digits = (text: string) => text.replace(/\D/g, '')

/** A country's numbering plan. `type` and `nationalPrefix` are missing from the library's own types. */
function planOf(code: CountryCode) {
  const metadata = new Metadata()
  metadata.selectNumberingPlan(code)
  return metadata.numberingPlan as unknown as { possibleLengths(): number[]; nationalPrefix(): string | undefined; type(name: string): { possibleLengths(): number[] } | undefined }
}
/** How many digits a country's mobile numbers have after the calling code: [9] for Thailand, [10, 11] for Germany. */
const lengthsOf = (code: CountryCode) => (planOf(code).type('MOBILE') ?? planOf(code)).possibleLengths()
/** Digits without the 0 some countries put in front at home (081 234 5678 is +66 81 234 5678). */
const withoutZero = (code: CountryCode, text: string) => (planOf(code).nationalPrefix() === '0' ? digits(text).replace(/^0/, '') : digits(text))
/** "Thailand", "the United Kingdom". */
const inWords = (name: string) => (/^(United|Netherlands|Philippines|Maldives|Bahamas|Gambia|Seychelles|Comoros|Vatican)|Republic|Islands|Territor/.test(name) ? `the ${name}` : name)
const spoken = (lengths: number[]) => (lengths.length < 2 ? String(lengths[0] ?? '') : lengths.length > 3 ? `${lengths[0]} to ${lengths[lengths.length - 1]}` : `${lengths.slice(0, -1).join(', ')} or ${lengths[lengths.length - 1]}`)

/** An example of the country's mobile numbers, without the calling code: "81 234 5678". */
export function exampleOf(code: CountryCode) {
  const national = (examples as Record<string, string>)[code]
  const number = national ? parsePhoneNumberFromString(national, code) : undefined
  return number ? number.formatInternational().replace(/^\+\d+\s*/, '') : ''
}

/**
 * What is typed, read as a phone number. A number with its own code ("+44 …", "0044 …") sets the country; a leading 0
 * is dropped where the country's numbers drop it. `value` is what is saved: the full number, or, until it is one, what
 * is there so far, so nothing typed is lost. `unusual`: it has the right number of digits, but the numbering rules do
 * not know such a number. It is saved all the same, as the rules can be older than the number.
 */
export function readPhone(typed: string, country?: CountryCode): { value: string; country?: CountryCode; national: string; valid: boolean; unusual?: boolean } {
  const text = typed.trim()
  if (!digits(text)) return { value: '', country, national: text, valid: false }
  const abroad = /^(\+|00)/.test(text)
  const number = parsePhoneNumberFromString(abroad ? `+${digits(text).replace(/^00/, '')}` : text, country)
  if (number?.isValid()) {
    // Several countries can share one code (+44, +1, +7): the one that was chosen stays.
    const same = country && getCountryCallingCode(country) === number.countryCallingCode && !abroad
    return { value: number.number, country: same ? country : number.country ?? country, national: number.formatInternational().replace(/^\+\d+\s*/, ''), valid: true }
  }
  const at = abroad ? number?.country : country
  const rest = at ? withoutZero(at, abroad ? number!.nationalNumber : text) : ''
  if (at && lengthsOf(at).includes(rest.length)) return { value: `+${getCountryCallingCode(at)}${rest}`, country: at, national: abroad ? rest : text, valid: true, unusual: true }
  return { value: abroad ? text : country ? `+${getCountryCallingCode(country)} ${text}` : text, country, national: text, valid: false }
}

/** The country a calling code is first of all for: +44 is the United Kingdom, before Guernsey. */
const mainCountry = (code: string) => (new Metadata() as unknown as { getCountryCodesForCallingCode(code: string): CountryCode[] | undefined }).getCountryCodesForCallingCode(code)?.[0]

/** A saved value taken apart again: its country and the rest of the number. Without a code, the country is unknown. */
export function splitPhone(value: string, fallback?: CountryCode): { country?: CountryCode; national: string } {
  const text = value.trim()
  if (!text) return { country: fallback, national: '' }
  const read = readPhone(text, fallback)
  if (read.valid) return { country: read.country, national: read.national }
  if (!text.startsWith('+')) return { country: fallback, national: text }
  // Not a full number yet: the longest calling code it starts with, the delegation's own country first (+1, +7, +44).
  const all = digits(text)
  const matches = countries.filter((c) => all.startsWith(c.dial.slice(1))).sort((a, b) => b.dial.length - a.dial.length)
  const best = matches.find((c) => c.code === fallback && c.dial === matches[0].dial) ?? (matches[0] && (countryOf(mainCountry(matches[0].dial.slice(1))) ?? matches[0]))
  if (!best) return { country: undefined, national: text }
  return { country: best.code, national: text.replace(new RegExp(`^\\+\\s*${best.dial.slice(1).split('').join('\\s*')}\\s*`), '') }
}

/** What is wrong with a number, in words, or null. Empty is not wrong here: it is "still needed", as for any field. */
export function phoneProblem(typed: string, country?: CountryCode): string | null {
  const read = readPhone(typed, country)
  if (!read.value || read.valid) return null
  const at = countryOf(read.country)
  if (/^(\+|00)/.test(typed.trim())) return 'This is not a full phone number. Choose the country, then enter the rest of the number.'
  if (!at) return 'Choose the country code first.'
  const lengths = lengthsOf(at.code)
  const count = withoutZero(at.code, typed).length
  const have = `umbers in ${inWords(at.name)} have ${spoken(lengths)} digits after ${at.dial}. This has ${count}.`
  return count < lengths[0] ? `Too short: n${have}` : count > lengths[lengths.length - 1] ? `Too long: n${have}` : `N${have}`
}
/** For a number that can be saved but is worth a second look. */
export function phoneDoubt(typed: string, country?: CountryCode): string | null {
  const read = readPhone(typed, country)
  return read.unusual ? `Please check this number: it does not look like one used in ${inWords(countryOf(read.country)?.name ?? 'that country')}. If it is right, you can save it.` : null
}

/** The same check on a value as it is kept in the form. */
export const savedPhoneProblem = (value: string) => { const at = splitPhone(value); return phoneProblem(at.national, at.country) }
