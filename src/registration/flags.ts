// A country's flag as an image: Windows has no flag emoji. Loaded only with a field that shows them.
const files = import.meta.glob<string>('../../node_modules/country-flag-icons/3x2/*.svg', { query: '?url&no-inline', import: 'default', eager: true })
export const flagOf = (code: string) => files[`../../node_modules/country-flag-icons/3x2/${code}.svg`]
