export const event = {
  name: 'The 24th International Linguistics Olympiad',
  shortName: 'IOL 2027',
  dates: '21-28 July 2027',
  city: 'Bangkok, Thailand',
  openingDate: '2027-07-21T00:00:00+07:00',
}

// venue is the day's main place, keyed to the colours of the tentative schedule image (Kasetsart, Chulalongkorn,
// Mandarin Hotel, other locations); where is how the Programme page names it.
export type ScheduleVenue = 'kasetsart' | 'chulalongkorn' | 'mandarin' | 'other'
export const schedule: { date: string; day: string; title: string; detail: string; venue: ScheduleVenue; where: string }[] = [
  { date: '21 JUL', day: 'Day 01', title: 'Arrivals', detail: 'Teams arrive, check in and gather at the official home base for a light dinner and rehearsal.', venue: 'mandarin', where: 'Mandarin Hotel Bangkok' },
  { date: '22 JUL', day: 'Day 02', title: 'Opening ceremony', detail: 'The Olympiad opens at Kasetsart University, followed by the kick-off session and first activity.', venue: 'kasetsart', where: 'Kasetsart University' },
  { date: '23 JUL', day: 'Day 03', title: 'Individual contest', detail: 'Five language puzzles and six hours of concentrated work at Chulalongkorn University.', venue: 'chulalongkorn', where: 'Chulalongkorn University' },
  { date: '24 JUL', day: 'Day 04', title: 'Excursion', detail: 'A hosted day to encounter Thailand through place, culture and conversation.', venue: 'other', where: 'Route to be confirmed' },
  { date: '25 JUL', day: 'Day 05', title: 'Bangkok city programme', detail: 'A hosted city experience and time for teams to connect.', venue: 'other', where: 'Around Bangkok' },
  { date: '26 JUL', day: 'Day 06', title: 'Team contest', detail: 'Teams of up to four solve one extended problem together at Chulalongkorn University.', venue: 'chulalongkorn', where: 'Chulalongkorn University' },
  { date: '27 JUL', day: 'Day 07', title: 'Solutions and closing', detail: 'Solution presentations, the closing ceremony and cultural night.', venue: 'chulalongkorn', where: 'Chulalongkorn University' },
  { date: '28 JUL', day: 'Day 08', title: 'Departures', detail: 'Farewells and official transfers on the departure day.', venue: 'mandarin', where: 'Mandarin Hotel Bangkok' },
]

export type Venue = {
  index: string; name: string; role: string; detail: string
  building: string; address: string; mapQuery: string; transit: string
  image: string; imageAlt: string; imagePosition: string
  imageCredit: string; imageCreditUrl: string
}

// Campus photographs come from Wikimedia Commons under CC BY-SA 4.0, which requires
// the author, licence and source to be shown wherever the image is used.
export const venues: Venue[] = [
  {
    index: '01', name: 'Mandarin Hotel Bangkok', role: 'Home base',
    detail: 'The official home base for teams, jury, volunteers and staff.',
    building: 'Managed by Centre Point', address: '662 Rama IV Road, Bang Rak, Bangkok 10500',
    mapQuery: 'Mandarin+Hotel+Bangkok+662+Rama+IV+Road',
    transit: 'Near MRT Sam Yan',
    image: '/assets/mandarin-hotel.jpg', imageAlt: 'Lobby atrium of Mandarin Hotel Bangkok with crystal chandeliers', imagePosition: 'center 28%',
    imageCredit: 'Lobby atrium · Photo: Mandarin Hotel Bangkok', imageCreditUrl: 'https://www.mandarin-bkk.com/',
  },
  {
    index: '02', name: 'Kasetsart University', role: 'Opening stage',
    detail: 'The opening ceremony welcomes teams to Thailand on 22 July.',
    building: 'Faculty of Humanities, Bangkhen campus', address: '50 Ngamwongwan Road, Lat Yao, Chatuchak, Bangkok 10900',
    mapQuery: 'Faculty+of+Humanities+Kasetsart+University+Bangkhen',
    transit: 'Near BTS Kasetsart University',
    image: '/assets/venues/kasetsart-main-auditorium.jpg', imageAlt: 'Main Auditorium of Kasetsart University, Bangkhen campus', imagePosition: 'center 48%',
    imageCredit: 'Main Auditorium · Photo: David Supervid, CC BY-SA 4.0', imageCreditUrl: 'https://commons.wikimedia.org/wiki/File:Kasetsart_University_Auditorium.jpg',
  },
  {
    index: '03', name: 'Chulalongkorn University', role: 'Contest campus',
    detail: 'Individual and team contests, solution presentations, closing ceremony and cultural night.',
    building: 'Faculty of Arts', address: 'Phayathai Road, Pathum Wan, Bangkok 10330',
    mapQuery: 'Faculty+of+Arts+Chulalongkorn+University',
    transit: 'Near MRT Sam Yan and BTS Siam',
    image: '/assets/venues/chula-mahavajiravudh.jpg', imageAlt: 'Maha Vajiravudh Building, Faculty of Arts, Chulalongkorn University', imagePosition: 'center 42%',
    imageCredit: 'Maha Vajiravudh Building · Photo: BunBn, CC BY-SA 4.0', imageCreditUrl: 'https://commons.wikimedia.org/wiki/File:Mahavajiravudh_Building,_Chulalongkorn_University.jpg',
  },
]

// Walking route from the home base to the contest faculty. Both ends are pinned to exact
// Google Maps places and coordinates, so Maps never has to guess the address ("Did you mean").
// Trailing !3e2 = walking, !3e0 = driving. The embed needs no API key.
export const homeBaseRoute = {
  from: 'Mandarin Hotel Bangkok',
  to: 'Faculty of Arts, Chulalongkorn University',
  embed: 'https://maps.google.com/maps?saddr=13.7331462,100.5271574&daddr=13.7393128,100.5339437&dirflg=w&output=embed',
  walking: 'https://www.google.com/maps/dir/Mandarin+Hotel+Bangkok,+managed+by+Centre+Point,+662+Rama+IV+Rd,+Maha+Phruttharam,+Bang+Rak,+Bangkok+10500/Faculty+of+Arts,+Chulalongkorn+University,+254+Phaya+Thai+Rd,+Wang+Mai,+Pathum+Wan,+Bangkok+10330/@13.7359804,100.5279493,17z/data=!3m1!4b1!4m14!4m13!1m5!1m1!1s0x30e29928117c9971:0x5b3d44046d453aac!2m2!1d100.5271574!2d13.7331462!1m5!1m1!1s0x30e29ed44058712b:0x5b71cdd6c94171fd!2m2!1d100.5339437!2d13.7393128!3e2',
  driving: 'https://www.google.com/maps/dir/Mandarin+Hotel+Bangkok,+managed+by+Centre+Point,+662+Rama+IV+Rd,+Maha+Phruttharam,+Bang+Rak,+Bangkok+10500/Faculty+of+Arts,+Chulalongkorn+University,+254+Phaya+Thai+Rd,+Wang+Mai,+Pathum+Wan,+Bangkok+10330/@13.7359804,100.5279493,17z/data=!3m1!4b1!4m14!4m13!1m5!1m1!1s0x30e29928117c9971:0x5b3d44046d453aac!2m2!1d100.5271574!2d13.7331462!1m5!1m1!1s0x30e29ed44058712b:0x5b71cdd6c94171fd!2m2!1d100.5339437!2d13.7393128!3e0',
}

// The fee table of 24 December 2026, as the organisers wrote it. The registration portal works the fees out from its own
// settings (Fees and invoice in the back office; the first values are in server/fees.js): change both together.
export const feeTable: {
  categories: { name: string; group?: string }[]
  periods: { name: string; dates: string; rows: { label: string; prices: (number | null)[] }[] }[]
  extras: { label: string; note?: string; price: number }[]
} = {
  categories: [{ name: 'Previous host', group: 'Accredited' }, { name: 'Non-previous host', group: 'Accredited' }, { name: 'Non-accredited' }],
  periods: [
    { name: 'Early bird', dates: '18 Jan – 12 Mar 2027', rows: [{ label: '1st team', prices: [1840, 2070, 4140] }, { label: '2nd team', prices: [3680, 4140, null] }] },
    { name: 'Regular', dates: '13 Mar – 30 Apr 2027', rows: [{ label: '1st team', prices: [2070, 2300, 4600] }, { label: '2nd team', prices: [4140, 4600, null] }] },
  ],
  extras: [
    { label: 'Observer', note: 'max 1 person/team', price: 600 },
    { label: 'Single room', price: 400 },
  ],
}

// Confirmed sponsors, for the Sponsors page and the block on the home page. Both appear by themselves on 1 March 2027
// (sponsorsFrom in launch.ts). Amounts are not shown. The ACL's logo and description are
// from its own site, aclweb.org.
export const confirmedSponsors: { name: string; shortName: string; logo: string; logoSize: [number, number]; thanks: string; description: string; href: string; site: string }[] = [
  {
    name: 'Association for Computational Linguistics', shortName: 'ACL', logo: '/assets/sponsor-acl.svg', logoSize: [136, 92],
    thanks: 'A major sponsor of IOL 2027. Thank you to the ACL for supporting the 24th International Linguistics Olympiad in Bangkok.',
    description: 'The ACL is the international scientific and professional society for people working on computational problems involving human language, a field also called natural language processing. It was founded in 1962.',
    href: 'https://www.aclweb.org/portal/', site: 'aclweb.org',
  },
]
