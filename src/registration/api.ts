// Thin client for the registration API. The site and API share an origin (Vite proxy locally,
// Firebase Hosting rewrite in the cloud), so the session cookie travels automatically.

export type Role =
  | 'team_leader' | 'participant' | 'registration_admin' | 'finance_admin' | 'checkin_staff'
  | 'welfare_staff' | 'content_editor' | 'viewer' | 'super_admin' | 'jury_coordinator'

export type User = {
  id: string
  email: string
  fullName: string
  role: Role
  memberId: string | null
  emailVerified: boolean
  delegationId?: string | null
  country?: string | null
  /** A country's national representative, or a jury member or volunteer registering themselves. */
  kind?: DelegationKind
}
/** Who a registration is for: a country's delegation, or one jury member or volunteer (with their own invitation code). */
export type DelegationKind = 'country' | 'jury' | 'volunteer'

export type FeeLine = { key: string; label: string; detail: string; amount: number | null }
/** dueDate is when the invoice must be paid: the last early-bird day at that rate (countries only), or the last day of registration. */
export type Fees = {
  tier: string; tierLabel: string; category: FeeCategory; categoryLabel: string; currency: string; lines: FeeLine[]; total: number
  observersPending: boolean; dueDate: string
}
/** Set on the invitation code: previous IOL hosts get the discounted team fees; a country that is not accredited registers one team. */
export type FeeCategory = 'previous_host' | 'accredited' | 'non_accredited'
export const feeCategoryLabel: Record<FeeCategory, string> = { previous_host: 'Accredited, previous host', accredited: 'Accredited', non_accredited: 'Not accredited' }
/** The rules Team and observers follows: observers per team and the price of a single room. */
/** teamFees: the first and second team's fees at this delegation's rate and tier. */
export type FeeRules = { maxObserversPerTeam: number; singleRoomFee: number; observerFee: number | null; currency: string; teamFees: number[] }
/** One of several invoices the fees are split into. */
export type InvoiceSplit = { recipientName: string; recipientAddress: string | null; recipientTin: string | null; amount: number }

export type Team = { id: string; name: string; code: string; contestLanguage: string | null; status: string }
export type MemberRole = 'contestant' | 'team_leader' | 'observer' | 'jury' | 'volunteer'
export type Member = {
  id: string; role: MemberRole; teamId: string | null
  /** Food options ticked in People; foodAllergyNotes holds the details for "Other" and allergies. */
  diet?: string[]
  /** Consent to appear in event photos and videos, confirmed by the national representative; null until answered. */
  photoConsent?: boolean | null
  observerCategory: string | null; displayName: string; badgeName: string | null; officialName: string | null
  passportName?: string | null; passportNumber?: string | null; passportNationality: string | null; idDocument?: 'passport' | 'thai_id'; dateOfBirth?: string | null
  genderForRoomAllocation: string | null; examLanguage: string | null; tshirtSize: string | null; poloSize: string | null
  foodAllergyNotes?: string | null; medicalAccessibilityNotes?: string | null; emergencyContact?: string | null; emergencyContactPhone?: string | null
  roomTypePreference: string | null; email: string | null
  /** The phone for the IOL 2027 WhatsApp groups (IOL Board, 21 Dec 2026): everyone but contestants. */
  mobileWhatsapp?: string | null
  /** A contestant's accessibility requirements for the contests: yes or no, and what they are. */
  contestAccessNeeds?: boolean | null; contestAccessNotes?: string | null
  /** Set by the server from the guardian consent policy and the date of birth. */
  needsGuardianConsent?: boolean
  /** Asked of a jury member, their observer and a volunteer in Travel (1 Jan 2027): they come on their own, so no trips. */
  livesInThailand?: boolean
}
export type TravelRecord = {
  id: string; direction: 'arrival' | 'departure'; travelPoint: string | null; flightServiceNumber: string | null
  localDate: string | null; localTime: string | null; terminal: string | null; memberIds: string[]; createdAt?: string
  /** Picked up (or dropped off) at the airport by the organisers, or making their own way. */
  transport?: 'organisers' | 'own'
  /** The pickup the transport team planned, shown once it has been emailed (`pickupEmailedAt` on the registration). */
  locPickupTime?: string | null; locTransportGroup?: string | null; locMeetingPointNote?: string | null
  /** The flight was changed after its pickup was planned, so the plan no longer fits. */
  planOutdated?: boolean
}
export type Payment = {
  id: string; status: 'awaiting_proof' | 'awaiting_review' | 'approved' | 'rejected' | 'refunded'
  paymentReference: string; amountDue: string; invoiceCount: number; invoiceSplitNote: string | null; invoiceSplits: InvoiceSplit[] | null
  invoiceRecipientName: string | null; invoiceRecipientAddress: string | null; invoiceRecipientTin: string | null; invoiceNumber: string | null
  reviewNote: string | null; proofAttachmentId: string | null; feeTier: string; currency: string
  /** The day of the bank transfer, given with the proof (from 15 Dec 2026). */
  transferredOn?: string | null
  receiptNumber: string | null; reviewedAt: string | null
}
export type Delegation = {
  id: string; countryTerritory: string; accreditedOrganisation: string | null; nationalRepresentativeName: string
  /** People, and Rooms and welfare, open before the proof of payment is in (the committee's review account). */
  peopleOpenEarly?: boolean
  /** Whether the national representative (who uses this account) is also a Team Leader; null until answered. */
  representativeIsTeamLeader?: boolean | null
  /** The team the national representative leads: 0 for the first, 1 for the second, null for neither. */
  representativeTeam?: number | null
  kind?: DelegationKind
  /** A jury member or volunteer who needs a hotel room (volunteers living in Bangkok may not). */
  needsAccommodation?: boolean | null
  dressCodeAcknowledgedAt?: string | null; insuranceAcknowledgedAt?: string | null; consentFormsEmailedAt?: string | null
  /** When the badges were last emailed to the registration. */
  badgesMailed?: string | null
  /** When the planned airport pickups were last emailed: from then on Travel shows them. */
  pickupEmailedAt?: string | null
  teamLeaderEmail: string; numberOfTeams: number; numberOfObservers: number; registrationStatus: string
  paymentStatus: string; declaredArrivalDate: string | null; declaredDepartureDate: string | null
  stayWindowNote: string | null; welfareNote: string | null; contestantRoomType: string | null; completedSteps: string[]; submittedAt: string | null
  feeCategory: FeeCategory
  /**
   * Chosen in Team and observers: yes or no to a single room for each Team Leader (one per team) and each observer,
   * and the team each observer comes with (0 for the first, 1 for the second).
   */
  singleRooms: { teamLeaders: boolean[]; observers: boolean[]; observerTeams?: number[] }
}
/** A file uploaded to the delegation. A proof of payment's files carry their payment (paymentId). */
/** An email the registration was sent, as listed in the portal (29 Nov 2026). */
export type SentEmail = { id: string; purpose: string; subject: string | null; recipientEmail: string; status: string; sentAt: string }
/** The registration's emails, and those sent since its own account last opened the portal. */
export type EmailsData = { emails: SentEmail[]; news: SentEmail[]; seenAt: string | null }
export type Attachment = { id: string; memberId: string | null; paymentId?: string | null; kind: string; originalFilename: string; mimeType: string; createdAt: string }
export type GuardianConsentPolicy = { required: boolean; ageThreshold: number; referenceDate: string }
/** Team fees per tier and category: [first team, second team], or [team] for a country that is not accredited. */
export type FeeSettings = {
  currency: string; earlyBirdEnds: string; registrationEnds: string
  teamFees: Record<'early_bird' | 'normal', Record<FeeCategory, number[]>>
  observerFee: number | null; singleRoomFee: number; maxObserversPerTeam: number
}
/** The account invoices ask for. Null until Finance enters it in the back office. */
export type BankDetails = { beneficiaryName: string; beneficiaryAddress: string; bankName: string; bankAddress: string; accountNumber: string; swiftCode: string }
export type InvoiceSettings = { issuerName: string; issuerTin: string; issuerAddress: string; bank: BankDetails | null }
/** Dates and wording the portal shows beside the steps, set by the organisers in the back office. */
export type EventInfo = {
  languageLock: string; peopleDeadline: string; travelDeadline: string; hotelFirstNight: string; hotelLastNight: string
  pickup: string; dressCode: string; languagesLocked: boolean; travelLocked: boolean; peopleLocked: boolean
  earlyBirdEnds: string; registrationEnds: string
}
/** The travel dates allowed. arrivalFirst is there for volunteers only, who are expected before the teams. */
export type TravelWindow = { first: string; last: string; arrivalFirst?: string }
export type FormOptions = { diets: string[]; airports: string[]; travelWindow: TravelWindow }
export type DelegationData = {
  delegation: Delegation; fees: Fees; teams: Team[]; members: Member[]; travelRecords: TravelRecord[]
  payments: Payment[]; attachments: Attachment[]; guardianConsent: GuardianConsentPolicy; bank: BankDetails | null; feeRules: FeeRules
  event: EventInfo; options: FormOptions
  /** Opened by an organiser from the back office, who can still change what has closed for everyone else. */
  organiser?: boolean
}

export class ApiError extends Error {
  /** `data` is the whole error body, for answers that carry more than a message (e.g. a used invitation code). */
  constructor(message: string, readonly status: number, readonly missing?: string[], readonly data?: Record<string, unknown>) {
    super(message)
  }
}

type Options = { method?: string; body?: unknown; form?: FormData }

export async function api<T>(path: string, { method = 'GET', body, form }: Options = {}): Promise<T> {
  const headers: Record<string, string> = { 'X-IOL-Request': '1' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  let response: Response
  try {
    response = await fetch(path, { method, headers, credentials: 'same-origin', body: form ?? (body === undefined ? undefined : JSON.stringify(body)) })
  } catch {
    throw new ApiError('Could not reach the registration server. Check your connection and try again.', 0)
  }
  if (response.status === 204) return undefined as T
  const type = response.headers.get('content-type') ?? ''
  // The public site has no API behind it: Firebase answers /api with the HTML app shell.
  if (!type.includes('application/json')) throw new ApiError('The registration server is not available here.', 503)
  const data = await response.json()
  if (!response.ok) throw new ApiError(data.error ?? 'Something went wrong.', response.status, data.missing, data)
  return data as T
}

export const roleLabel: Record<Role, string> = {
  team_leader: 'National representative', participant: 'Participant', registration_admin: 'Registration admin',
  finance_admin: 'Finance admin', checkin_staff: 'Check-in staff', welfare_staff: 'Welfare staff',
  content_editor: 'Content editor', viewer: 'Viewer', super_admin: 'Super admin', jury_coordinator: 'Jury coordinator',
}

/** The role to write beside a name. Empty when the name says it already, as a team's own account does ("Finance Admin"). */
export function roleBeside(name: string | null | undefined, role: Role) {
  const label = roleLabel[role]
  return name?.toLowerCase().includes(label.split(' ')[0].toLowerCase()) ? '' : label
}
