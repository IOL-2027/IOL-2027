import { schedule } from './siteData'

// The Gallery page's albums, which the content editors choose from (4 Dec 2026): one for each day of the Olympiad,
// from the programme, and one for each venue. An item can be in several, or in none, when it shows under
// "From the organisers" by date. The API keeps the same ids (GALLERY_ALBUMS in server/content.js).
export type GalleryAlbum = { id: string; name: string; short: string; date?: string }

/** 21 JUL → 2027-07-21 */
export const programmeDayIso = (date: string) => `2027-07-${date.split(' ')[0].padStart(2, '0')}`

export const dayAlbums: GalleryAlbum[] = schedule.map((item) => ({
  id: `day-${item.day.split(' ')[1]}`,
  name: `${item.day} · ${Number(item.date.split(' ')[0])} July · ${item.title}`,
  short: `${item.day}, ${item.title}`,
  date: programmeDayIso(item.date),
}))

export type VenueAlbumId = 'hotel' | 'kasetsart' | 'chulalongkorn'
export const venueAlbums: (GalleryAlbum & { id: VenueAlbumId })[] = [
  { id: 'hotel', name: 'Mandarin Hotel Bangkok', short: 'Mandarin Hotel' },
  { id: 'kasetsart', name: 'Kasetsart University', short: 'Kasetsart' },
  { id: 'chulalongkorn', name: 'Chulalongkorn University', short: 'Chulalongkorn' },
]

export const galleryAlbums: GalleryAlbum[] = [...dayAlbums, ...venueAlbums]
export const albumName = (id: string) => galleryAlbums.find((album) => album.id === id)?.short ?? id
