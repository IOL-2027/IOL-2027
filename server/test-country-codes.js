// Reusable test codes for real countries (IOL team, 4 Dec 2026), so testers can register as a given country and check
// its prices: each gets the fee rate a real code for that country would get (defaultFeeCategory). Test servers only;
// signing up again with one replaces the account made with it before, as with the Reviewland codes.
import { defaultFeeCategory } from './fees.js'

const countries = [
  // Accredited, previous IOL hosts: 10% off the team fees, up to two teams.
  ['GBR', 'United Kingdom'], ['USA', 'United States of America'], ['NLD', 'Netherlands'], ['KOR', 'Republic of Korea'], ['TWN', 'Taiwan'], ['BRA', 'Brazil'],
  // Accredited: the full rate, up to two teams.
  ['THA', 'Thailand'], ['JPN', 'Japan'], ['SGP', 'Singapore'], ['MYS', 'Malaysia'], ['PHL', 'Philippines'], ['AUS', 'Australia'], ['DEU', 'Germany'], ['ESP', 'Spain'], ['HKG', 'Hong Kong, China'],
  // Not accredited: one team, at the second-team rate.
  ['VNM', 'Vietnam'], ['IDN', 'Indonesia'], ['FRA', 'France'], ['ITA', 'Italy'], ['ARE', 'United Arab Emirates'],
]

export const testCountryCodes = countries.map(([letters, country]) => {
  const feeCategory = defaultFeeCategory(country)
  return { code: `IOL2027-${letters}-FEES`, country: `${country} (TEST)`, feeCategory, maxTeams: feeCategory === 'non_accredited' ? 1 : 2 }
})

/** Adds any of the codes that are missing; leaves the ones already there, and anyone registered with them, alone. */
export async function addTestCountryCodes(db) {
  let added = 0
  for (const item of testCountryCodes) {
    const { rowCount } = await db.query(
      `INSERT INTO invite_codes (code, country_territory, accredited_organisation, status, reusable, fee_category, max_teams)
       VALUES ($1, $2, 'Test organisation', 'active', true, $3, $4) ON CONFLICT (code) DO NOTHING`,
      [item.code, item.country, item.feeCategory, item.maxTeams],
    )
    added += rowCount
  }
  return added
}
