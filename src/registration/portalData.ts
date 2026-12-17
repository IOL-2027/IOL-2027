// Static content for the national representative portal: section copy, select options and field shapes.
// Live data (people, teams, fees, payments) comes from the registration API; see live.ts.

export type FieldKind = 'text' | 'email' | 'tel' | 'number' | 'date' | 'time' | 'textarea' | 'select' | 'checkboxes' | 'radio' | 'upload'

export type Field = {
  label: string
  value: string
  help?: string
  kind?: FieldKind
  options?: string[]
  optional?: boolean
  /** A select whose "Other" asks which, in words (languages beyond the list). */
  other?: boolean
  /** Shown but not changed: a field locked by a deadline. */
  disabled?: boolean
  /** Not shown until an earlier answer opens it (the diet list, after Yes). */
  hidden?: boolean
  /** Half the row, beside its partner (passport name and number, date and time, the two shirt sizes). Other fields
   *  in a form that pairs fields take the whole row (UX overhaul, 17 Dec 2026). */
  half?: boolean
  /** What each option shows, when it says more than its value ("M · chest 90 cm"). */
  optionLabels?: Record<string, string>
  /** Earliest and latest dates a date field takes. */
  min?: string
  max?: string
  /** Checkbox options that cannot be ticked here, with why (someone already on another flight). */
  unavailable?: Record<string, string>
  /** The label and hint when the person uses a Thai ID card instead of a passport (30 Nov 2026). */
  thai?: { label: string; help?: string }
  /** Not asked with a Thai ID card: the nationality, which is then Thai. */
  hideWhenThai?: boolean
}

/** Something the system already knows. Shown as text, never as an input. */
export type Fact = { label: string; value: string; help?: string }

export type RecordStatus = 'complete' | 'attention' | 'later'

export type PortalRecord = {
  id: string
  label: string
  meta: string
  status: RecordStatus
  /** Why the record needs attention, in plain words. */
  issue?: string
  /** Every detail still needed, for the editor's "Still needed" line. */
  missing?: string[]
  /** Something to check that does not stop the record being complete, such as a name entered twice. */
  notice?: string
  /** A heading the list shows above this record when it differs from the one before (People: by team). */
  group?: string
  fields: Field[]
  facts?: Fact[]
}

/**
 * The emails the portal mentions by name, so a reader knows what to look for in their inbox (and spam folder). The
 * subjects are the server's (server/email.js); keep them the same (29 Nov 2026).
 */
export const mail = {
  from: 'iol2027.th@gmail.com',
  verification: 'Your IOL 2027 verification code',
  proofReceived: 'Payment proof received — IOL 2027',
  proofReturned: 'Please upload a new proof of payment — IOL 2027',
  paymentConfirmed: 'Payment confirmed — IOL 2027 registration',
  submitted: 'Registration submitted — IOL 2027',
  consentForms: 'Consent forms to sign — IOL 2027',
  pickup: 'Your airport pickup and drop-off — IOL 2027',
  earlyBird: 'The early bird rate ends soon — IOL 2027',
  badges: (country: boolean, place: string) => (country ? `Badges for ${place}: please check the names — IOL 2027` : 'Your IOL 2027 badge: please check the name'),
}
export type SectionId = 'start' | 'setup' | 'payment' | 'teams' | 'people' | 'travel' | 'welfare' | 'consent' | 'submit' | 'badges'

export type Section = {
  id: SectionId
  title: string
  intro: string
  /** Must be finished before submission. */
  required: boolean
  /** Sections used only after the registration is submitted. */
  afterSubmission?: boolean
  facts?: Fact[]
  records?: { noun: string; plural: string }
}

export const programmeWindow = { first: '2027-07-21', last: '2027-07-28' }

/**
 * Contest languages, so nobody types one in under "Other" (testers' feedback, 14 Dec 2026): the languages IOL papers
 * are usually translated into, and the national languages of the countries likely to take part. A language missing
 * here is added by the organisers on request.
 */
export const contestLanguages = [
  'Afrikaans', 'Albanian', 'Amharic', 'Arabic', 'Armenian', 'Azerbaijani', 'Basque', 'Belarusian', 'Bengali', 'Bosnian', 'Bulgarian',
  'Burmese', 'Catalan', 'Chinese (Simplified)', 'Chinese (Traditional)', 'Croatian', 'Czech', 'Danish', 'Dutch', 'English', 'Esperanto',
  'Estonian', 'Filipino', 'Finnish', 'French', 'Galician', 'Georgian', 'German', 'Greek', 'Gujarati', 'Hebrew', 'Hindi', 'Hungarian',
  'Icelandic', 'Indonesian', 'Irish', 'Italian', 'Japanese', 'Kannada', 'Kazakh', 'Khmer', 'Korean', 'Kyrgyz', 'Lao', 'Latvian',
  'Lithuanian', 'Luxembourgish', 'Macedonian', 'Malay', 'Malayalam', 'Maltese', 'Marathi', 'Mongolian', 'Nepali', 'Norwegian',
  'Pashto', 'Persian', 'Polish', 'Portuguese', 'Punjabi', 'Romanian', 'Russian', 'Serbian', 'Sinhala', 'Slovak', 'Slovenian',
  'Spanish', 'Swahili', 'Swedish', 'Tajik', 'Tamil', 'Telugu', 'Thai', 'Turkish', 'Turkmen', 'Ukrainian', 'Urdu', 'Uzbek',
  'Vietnamese', 'Welsh',
]

export const selectOptions: Record<string, string[]> = {
  'Number of teams': ['1', '2'],
  'Team contest language': contestLanguages,
  'Gender for room allocation': ['Female', 'Male', 'Non-binary', 'Prefer to discuss with the organisers'],
  'Individual contest language': contestLanguages,
  'T-shirt size': ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'],
  'Polo shirt size': ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'],
  // One of three for the royal reception (meeting of 15 Dec 2026); as on the server.
  'Single room': ['No, share a room', 'Yes, a single room'],
  'T-shirt style': ['Unisex (standard)', 'Ladies fit'],
  // Airport pickup and drop-off are from these two airports only (IOL Board, 16 Nov 2026).
  'Arrival airport': ['Suvarnabhumi Airport (BKK)', 'Don Mueang Airport (DMK)'],
  'Departure airport': ['Suvarnabhumi Airport (BKK)', 'Don Mueang Airport (DMK)'],
}

/** People fields are shown in these groups, in this order. Unlisted fields go last. */
export const personFieldGroups: { legend: string; note?: string; labels: string[] }[] = [
  { legend: 'Role and names', note: 'Most people use the same name in the display, official and passport name fields. The badge name is usually a first name.', labels: ['Role', 'Team assignment', 'Display name', 'Badge name', 'Official name', 'Email'] },
  { legend: 'Passport or Thai ID card', note: 'Only used to match travel and hotel records. Thai nationals without a passport can give their Thai ID card instead.', labels: ['Thai national', 'Passport name', 'Passport number', 'Passport nationality', 'Date of birth'] },
  { legend: 'Contest and stay', labels: ['Individual contest language', 'Gender for room allocation', 'T-shirt size', 'Polo shirt size', 'T-shirt style'] },
  { legend: 'Food', note: 'Seen only by the organising team and the caterers.', labels: ['Special diet or food allergy', 'Diet and allergies', 'Food details'] },
  { legend: 'Welfare and safety', note: 'Seen only by the organising team, to keep everyone safe.', labels: ['Medical or accessibility notes', 'Emergency contact name', 'Emergency contact phone'] },
]

export const sections: Section[] = [
  { id: 'start', title: 'Before you begin', required: false, intro: 'Registration happens in stages. To start, you only need to know how many people are coming; names and travel can follow.' },
  { id: 'setup', title: 'Team and observers', required: true, intro: 'Who registers your country and who leads each team, how many teams are coming, whether each brings an observer, and who would like a single room. This sets your fees; the other names come later, in People.' },
  { id: 'payment', title: 'Payment', required: true, intro: 'Your invoice details are kept once saved, so you can transfer later and come back to upload the proof.' },
  { id: 'teams', title: 'Teams', required: true, intro: 'Each team needs its team contest language. Contestants are assigned to a team on their own record in People.', records: { noun: 'team', plural: 'teams' } },
  { id: 'people', title: 'People', required: true, intro: 'Everyone coming with your delegation. Add as many as you like, then press Save changes to save them all. You can fill this in over several sittings.', records: { noun: 'person', plural: 'people' } },
  { id: 'travel', title: 'Travel', required: true, intro: 'Each person’s arrival and departure, added once flights are booked. Everyone needs both, including those who make their own way. Once all of them are in and the payment is confirmed, we email you everyone’s badges.', records: { noun: 'trip', plural: 'trips' } },
  // Was "Rooms and welfare", before People and Travel were summed up here (meeting of 24 Nov 2026).
  { id: 'welfare', title: 'Review and requests', required: true, intro: 'Check what the organisers will work from, built from People and Travel, and tell the welfare team about any room requests.' },
  { id: 'consent', title: 'Consent forms', required: true, intro: 'A signed form for each person about the photos, videos and personal data of IOL 2027, then a tick for each person’s answer.' },
  { id: 'submit', title: 'Submit', required: false, intro: 'Where every step stands, and anything still missing. Once the steps above are done, you submit your registration here.' },
  {
    id: 'badges', title: 'Badges and check-in', required: false, afterSubmission: true,
    intro: 'Every registered person gets their own QR badge. Staff scan it on arrival and at event checkpoints.',
    facts: [
      { label: 'What the QR holds', value: 'A random badge reference only', help: 'No name, passport or other personal data is encoded.' },
      { label: 'When badges are issued', value: 'When everything is in', help: 'Registration submitted, payment confirmed and every person’s arrival and departure added. The national representative gets an email with each person’s badge as a PDF, exactly as it will be printed, and a new set the next morning whenever a name, team or QR changes.' },
      { label: 'Where it is scanned', value: 'Arrival desk and event checkpoints', help: 'Each scan records the checkpoint, time and result.' },
    ],
  },
]
