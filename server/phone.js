// Phone numbers (the user, 22 Dec 2026): one format for everyone. Stored as E.164 ("+66812345678"), so a number can be
// added to WhatsApp or dialled as it is, and shown with its spaces ("+66 81 234 5678"). The country is part of the
// number, so it is not stored separately. The portal checks the same rules as they type (src/registration/phone.ts).
import { Metadata, parsePhoneNumberFromString } from 'libphonenumber-js/max'

/**
 * A full number of its country: one the numbering rules know, or one with as many digits as the country's mobile
 * numbers. The second is for numbers newer than the rules: nobody is kept from registering by a new prefix, and the
 * portal asks them to check it.
 */
function whole(number) {
  if (!number) return false
  if (number.isValid()) return true
  const metadata = new Metadata()
  metadata.selectNumberingPlan(number.country ?? number.countryCallingCode)
  const plan = metadata.numberingPlan
  return Boolean(plan?.type('MOBILE')?.possibleLengths().includes(number.nationalNumber.length)) && !(plan.nationalPrefix() === '0' && number.nationalNumber.startsWith('0'))
}

/**
 * The number as it is stored, or null when it is not a full number of its country. `region` ("TH") reads a number typed
 * without its country code as one of that country.
 */
export function cleanPhone(value, region) {
  const number = parsePhoneNumberFromString(String(value ?? '').trim(), region)
  return whole(number) ? number.number : null
}

/** For people to read: "+66 81 234 5678". Anything saved before the rule and not a full number stays as it was typed. */
export function formatPhone(value) {
  if (!value) return null
  const number = parsePhoneNumberFromString(String(value))
  return whole(number) ? number.formatInternational() : String(value)
}
