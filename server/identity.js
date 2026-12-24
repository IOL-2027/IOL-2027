// Passport and Thai ID card numbers, and nationalities (the user, 22 Dec 2026): what can be a number is checked, and the
// nationality is one name from one list, so the hotel and travel lists do not hold "Thai", "THAI" and "Thailand" as
// three countries. The portal checks the same rules as they type (src/registration/identity.ts).
import { readFileSync } from 'node:fs'

const nationalities = JSON.parse(readFileSync(new URL('./nationalities.json', import.meta.url), 'utf8'))
const plain = (text) => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'").toLowerCase().trim()
const byWord = new Map(nationalities.flatMap((n) => [n.name, ...(n.words ?? [])].map((word) => [plain(word), n.name])))

/** The country as the list names it, for its name or a word for it ("Thai", "UK"), or null when it is neither. */
export const cleanNationality = (value) => byWord.get(plain(value)) ?? null

/** "TH" for a country as the list names it. */
export const countryCode = (name) => nationalities.find((n) => n.name === name)?.code

/** Thai numerals as digits. */
const westernDigits = (text) => String(text).replace(/[\u0E50-\u0E59]/g, (d) => String(d.charCodeAt(0) - 0x0E50))

/** A Thai ID card number: 13 digits, the last a check digit over the first twelve. */
const thaiIdValid = (digits) => (11 - ([...digits.slice(0, 12)].reduce((sum, digit, i) => sum + Number(digit) * (13 - i), 0) % 11)) % 10 === Number(digits[12])

/** The number to store, or what is wrong with it. Anything between the groups (spaces, dashes, dots) is dropped. */
export function checkThaiId(value) {
  const text = westernDigits(value).replace(/[\s.-]/g, '')
  if (/\D/.test(text)) return { problem: 'A Thai ID card number has digits only. Check it against the card.' }
  if (text.length !== 13) return { problem: `A Thai ID card number has 13 digits; this one has ${text.length}. Check it against the card.` }
  // 13 digits that fail the check digit were the confusing case in the testers' feedback (14 Dec 2026): say so.
  if (!thaiIdValid(text)) return { problem: 'This is not a valid Thai ID card number: the last digit does not match the others. Check it against the card.' }
  return { number: text }
}

/**
 * Every passport's number is at most 9 letters and digits (ICAO Doc 9303, the machine-readable lines), and none in use
 * is shorter than 6. Countries change their own formats, so a number is never refused for not looking like its
 * country's: the portal only asks to check one of an unusual length.
 */
export function checkPassportNumber(value) {
  const text = westernDigits(value).replace(/[\s.-]/g, '').toUpperCase()
  if (/^\d{13}$/.test(text)) return { problem: 'This looks like a Thai ID card number. Tick the Thai national box to use a Thai ID card, or enter the passport number.' }
  if (/[^A-Z0-9]/.test(text)) return { problem: 'A passport number has only the letters A to Z and digits. Copy it from the passport.' }
  if (text.length < 6 || text.length > 9) return { problem: `A passport number has 6 to 9 letters and digits; this one has ${text.length}. Copy it from the passport.` }
  if (!/\d/.test(text)) return { problem: 'A passport number has digits in it. Copy it from the passport.' }
  if (/^[A-Z]*0+[A-Z]*$/.test(text)) return { problem: 'This is not a passport number: all its digits are 0. Copy it from the passport.' }
  return { number: text }
}
