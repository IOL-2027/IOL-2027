import { useEffect, useRef, useState } from 'react'
import { Check, Download, Eye, EyeOff, FileText, RotateCcw } from 'lucide-react'
import { api, feeCategoryLabel, type FeeCategory } from '../api'
import { openReceipt } from '../invoice'
import { Done, FilterField, Note, Panel, Problem, day, errorText, paymentLabel, useLoad, when } from './common'

type PaymentRow = {
  id: string; delegationId: string; countryTerritory: string; nationalRepresentativeName: string; teamLeaderEmail: string
  kind?: 'country' | 'jury' | 'volunteer'; numberOfTeams: number; numberOfObservers: number; paymentReference: string; amountDue: string; currency: string; feeTier: string
  status: string; invoiceRecipientName: string | null; invoiceRecipientAddress: string | null; invoiceCount: number; invoiceSplitNote: string | null
  invoiceSplits: { recipientName: string; amount: number }[] | null; feeCategory: string; singleRooms: { teamLeaders: boolean[]; observers: boolean[] } | null
  invoiceNumber: string | null; invoiceRecipientTin: string | null
  /** The day of the transfer the representative gave with the proof: it set the fee tier, so check it on the statement. */
  transferredOn?: string | null
  proofAttachmentId: string | null; proofFilename: string | null; proofMimeType: string | null
  /** Every file of the proof, oldest first. */
  proofFiles?: ProofFile[]
  /** What the registration comes to today: other than amountDue when it was changed after the proof was sent. */
  feesNow?: number
  reviewNote: string | null; reviewedByName: string | null; reviewedAt: string | null; receiptNumber: string | null; updatedAt: string
}

type ProofFile = { id: string; filename: string; mimeType: string; createdAt: string }

/** The proof's files; a payment from before proofs could be several files has just the one. */
const proofFilesOf = (p: PaymentRow): ProofFile[] => p.proofFiles?.length ? p.proofFiles
  : p.proofAttachmentId ? [{ id: p.proofAttachmentId, filename: p.proofFilename ?? 'Proof', mimeType: p.proofMimeType ?? '', createdAt: p.updatedAt }] : []

/** A jury member or volunteer goes by their own name: they all share their code's label ("IOL 2027 jury"). */
const isPerson = (p: PaymentRow) => Boolean(p.kind && p.kind !== 'country')
const isReviewed = (p: PaymentRow) => p.status === 'approved' || p.status === 'rejected'
const payerOf = (p: PaymentRow) => isPerson(p) ? p.nationalRepresentativeName || p.teamLeaderEmail : p.countryTerritory
const whoOf = (p: PaymentRow) => p.kind === 'jury' ? 'jury member' : p.kind === 'volunteer' ? 'volunteer' : 'national representative'

const filters: [string, string][] = [['awaiting_review', 'Waiting for review'], ['awaiting_proof', 'Waiting for proof'], ['approved', 'Approved'], ['rejected', 'Returned'], ['', 'All']]

function Preview({ payment, file }: { payment: PaymentRow; file: ProofFile }) {
  const src = `/api/registration/attachments/${file.id}?inline=1`
  const title = `${file.filename}, proof of transfer from ${payerOf(payment)}`
  // Browsers cannot show HEIC photos: download those instead.
  if (/hei[cf]/.test(file.mimeType)) return <p className="reg-muted">This browser cannot preview a HEIC photo. Download it to open it.</p>
  return (
    <div className="reg-proof-preview">
      {file.mimeType === 'application/pdf' ? <iframe src={src} title={title} /> : <img src={src} alt={title} />}
    </div>
  )
}

export default function Payments({ canReview }: { canReview: boolean }) {
  const [filter, setFilter] = useState('awaiting_review')
  const [search, setSearch] = useState('')
  const { data, error, reload } = useLoad<{ payments: PaymentRow[] }>(`/api/admin/payments${filter ? `?status=${filter}` : ''}`)
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [noteErrors, setNoteErrors] = useState<Record<string, string>>({})
  const [previewing, setPreviewing] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const [done, setDone] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  // Approving issues a numbered e-receipt and emails the country, and cannot be undone, so it asks first (audit of 30 Nov 2026).
  const [confirming, setConfirming] = useState<PaymentRow | null>(null)
  const confirmRef = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  // The dialog opens on Cancel, its safe answer.
  useEffect(() => {
    if (!confirming || confirmRef.current?.open) return
    confirmRef.current?.showModal()
    cancelRef.current?.focus()
  }, [confirming])

  const act = async (payment: PaymentRow, action: 'approve' | 'reject') => {
    setActionError(''); setDone('')
    if (action === 'reject' && !notes[payment.id]?.trim()) {
      setNoteErrors((n) => ({ ...n, [payment.id]: `Write the reason the ${whoOf(payment)} will see.` }))
      document.getElementById(`note-${payment.id}`)?.focus()
      return
    }
    confirmRef.current?.close()
    setBusy(payment.id)
    try {
      await api(`/api/admin/payments/${payment.id}/${action}`, { method: 'POST', body: { note: notes[payment.id] ?? '' } })
      setDone(`${payerOf(payment)}: ${action === 'approve' ? 'payment approved and receipt issued' : `proof returned to the ${whoOf(payment)}`}.`)
      setNoteErrors((n) => ({ ...n, [payment.id]: '' }))
      reload()
    } catch (e) {
      setActionError(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  const term = search.trim().toLowerCase()
  const rows = (data?.payments ?? []).filter((p) => !term || [payerOf(p), p.teamLeaderEmail, p.paymentReference, p.invoiceNumber ?? '', p.invoiceRecipientName ?? '', p.receiptNumber ?? ''].some((v) => v.toLowerCase().includes(term)))

  return (
    <Panel id="payments" title="Payments" intro={canReview ? 'Check each proof against the POSN bank statement, then approve it or return it with a reason. Approving issues a numbered e-receipt.' : 'Read-only. Approving payments is a Finance task.'}>
      <div className="reg-filter-bar">
        <div className="reg-filter" role="group" aria-label="Show payments">
          {filters.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={filter === value} className={filter === value ? 'active' : undefined} onClick={() => { setFilter(value); setPreviewing(null) }}>{label}</button>
          ))}
        </div>
        <FilterField id="pay-search" label="Search">
          <input id="pay-search" className="reg-control reg-control-compact" type="search" placeholder="Country, name, reference, invoice or receipt" value={search} onChange={(e) => setSearch(e.target.value)} />
        </FilterField>
      </div>
      <Problem message={error || actionError} />
      <Done message={done} />
      {data && (rows.length === 0 ? <Note>Nothing here right now.</Note> : (
        <ul className="reg-pay-list">{rows.map((p) => (
          <li key={p.id}>
            <div className="reg-pay-main">
              <strong>{isPerson(p) ? `${p.kind === 'jury' ? 'Jury' : 'Volunteer'} · ${payerOf(p)}` : p.countryTerritory}</strong>
              <span className="reg-pay-amount">{p.currency} {Number(p.amountDue).toLocaleString('en-US')} · {p.kind && p.kind !== 'country' ? (p.kind === 'jury' ? 'Jury member' : 'Volunteer') : <>{p.feeTier === 'early_bird' ? 'Early bird' : 'Regular'} · {feeCategoryLabel[p.feeCategory as FeeCategory] ?? p.feeCategory}</>}</span>
              <span>Reference <span className="reg-code">{p.paymentReference}</span>{p.receiptNumber && <> · Receipt {p.receiptNumber}</>}</span>
              {/* A proof sent again after a return waits for a new review: the last reviewer and that day say nothing about it. */}
              <span>{paymentLabel(p.status)}{isReviewed(p) && p.reviewedByName ? ` by ${p.reviewedByName}` : ''} · {when((isReviewed(p) && p.reviewedAt) || p.updatedAt)}</span>
            </div>
            <dl className="reg-pay-details">
              {p.kind && p.kind !== 'country'
                ? <div><dt>Email</dt><dd>{p.teamLeaderEmail}</dd></div>
                : <div><dt>National representative</dt><dd>{p.nationalRepresentativeName}<small>{p.teamLeaderEmail}</small></dd></div>}
              <div><dt>Invoice to</dt><dd>{p.invoiceRecipientName ?? '—'}{p.invoiceRecipientTin && <small>TIN {p.invoiceRecipientTin}</small>}{p.invoiceRecipientAddress && <small>{p.invoiceRecipientAddress}</small>}</dd></div>
              <div><dt>Invoices</dt><dd>{p.invoiceCount}{p.invoiceSplits
                ? p.invoiceSplits.map((s, i) => <small key={i}>{p.invoiceNumber}-{i + 1}: {s.recipientName}, {p.currency} {Number(s.amount).toLocaleString('en-US')}</small>)
                : p.invoiceSplitNote && <small>{p.invoiceSplitNote}</small>}</dd></div>
              <div><dt>Declared</dt><dd>{p.kind && p.kind !== 'country' ? (p.numberOfObservers ? 'An observer' : 'No observer') : <>{p.numberOfTeams} {p.numberOfTeams === 1 ? 'team' : 'teams'}, {p.numberOfObservers} {p.numberOfObservers === 1 ? 'observer' : 'observers'}</>}{(() => {
                const singles = [...(p.singleRooms?.teamLeaders ?? []), ...(p.singleRooms?.observers ?? [])].filter(Boolean).length
                return singles ? `, ${singles} single ${singles === 1 ? 'room' : 'rooms'}` : ''
              })()}</dd></div>
            </dl>
            {p.feesNow !== undefined && p.status !== 'awaiting_proof' && p.feesNow !== Number(p.amountDue) && (
              <p className="reg-pay-note"><strong>Changed after the proof was sent:</strong> the registration now comes to {p.currency} {p.feesNow.toLocaleString('en-US')}, not the {p.currency} {Number(p.amountDue).toLocaleString('en-US')} of this invoice. Please settle the difference by email.</p>
            )}
            {p.reviewNote && <p className="reg-pay-note"><strong>Note to the {whoOf(p)}:</strong> {p.reviewNote}</p>}
            <div className="reg-pay-files">
              {/* A split invoice is one PDF per payer. */}
              {p.invoiceSplits?.length
                ? p.invoiceSplits.map((_, i) => <a key={i} className="reg-btn-link" href={`/api/registration/delegations/${p.delegationId}/invoice?part=${i + 1}`} target="_blank" rel="noreferrer"><FileText size={16} aria-hidden="true" />Invoice {p.invoiceNumber}-{i + 1}</a>)
                : <a className="reg-btn-link" href={`/api/registration/delegations/${p.delegationId}/invoice`} target="_blank" rel="noreferrer"><FileText size={16} aria-hidden="true" />Invoice {p.invoiceNumber ?? ''}</a>}

              {p.status === 'approved' && p.receiptNumber && (
                <button type="button" className="reg-btn-link" onClick={() => openReceipt({
                  person: isPerson(p) ? { name: payerOf(p), role: p.kind === 'jury' ? 'Jury member' : 'Volunteer' } : null,
                  organisation: p.invoiceRecipientName ?? payerOf(p), country: p.countryTerritory, recipientAddress: p.invoiceRecipientAddress,
                  reference: p.paymentReference, receiptNumber: p.receiptNumber!, amountPaid: Number(p.amountDue), currency: p.currency,
                  tierLabel: p.kind && p.kind !== 'country' ? null : p.feeTier === 'early_bird' ? 'Early bird' : 'Regular', approvedAt: p.reviewedAt,
                })}><FileText size={16} aria-hidden="true" />Receipt {p.receiptNumber}</button>
              )}
              {!proofFilesOf(p).length && <span className="reg-muted">No proof uploaded yet{p.status === 'awaiting_proof' ? ` · invoice saved ${day(p.updatedAt)}` : ''}</span>}
            </div>
            {proofFilesOf(p).length > 0 && (
              <div className="reg-pay-proof">
                <strong>{proofFilesOf(p).length === 1 ? 'Proof of transfer' : `Proof of transfer: ${proofFilesOf(p).length} files`}</strong>
                {p.transferredOn && <p className="reg-muted">Transferred on {day(p.transferredOn)}, as given by the {whoOf(p)}.{isPerson(p) ? ' Check it on the statement.' : ' It sets the rate: check it on the statement.'}</p>}
                <ul>{proofFilesOf(p).map((file) => (
                  <li key={file.id}>
                    <span>{file.filename}<small>{day(file.createdAt)}</small></span>
                    <button type="button" className="reg-btn-link" aria-expanded={previewing === file.id} onClick={() => setPreviewing(previewing === file.id ? null : file.id)}>
                      {previewing === file.id ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}{previewing === file.id ? 'Hide' : 'Preview'}<span className="reg-visually-hidden"> {file.filename}</span>
                    </button>
                    <a className="reg-btn-link" href={`/api/registration/attachments/${file.id}`}><Download size={16} aria-hidden="true" />Download<span className="reg-visually-hidden"> {file.filename}</span></a>
                    {previewing === file.id && <Preview payment={p} file={file} />}
                  </li>
                ))}</ul>
              </div>
            )}
            {canReview && p.status === 'awaiting_review' && (
              <div className="reg-pay-actions">
                <div className={`reg-field reg-pay-reason${noteErrors[p.id] ? ' has-error' : ''}`}>
                  <label htmlFor={`note-${p.id}`}>Reason, if you return it</label>
                  {noteErrors[p.id] && <p className="reg-error" id={`note-${p.id}-error`}>{noteErrors[p.id]}</p>}
                  <input id={`note-${p.id}`} className="reg-control reg-control-compact" value={notes[p.id] ?? ''} aria-invalid={noteErrors[p.id] ? true : undefined}
                    aria-describedby={noteErrors[p.id] ? `note-${p.id}-error` : undefined} onChange={(e) => setNotes((n) => ({ ...n, [p.id]: e.target.value }))} />
                </div>
                <button type="button" className="reg-btn reg-btn-primary" disabled={busy === p.id} onClick={() => { setActionError(''); setDone(''); setConfirming(p) }}><Check size={16} aria-hidden="true" />Approve</button>
                <button type="button" className="reg-btn reg-btn-secondary" disabled={busy === p.id} onClick={() => act(p, 'reject')}><RotateCcw size={16} aria-hidden="true" />Return</button>
              </div>
            )}
          </li>
        ))}</ul>
      ))}
      <dialog ref={confirmRef} className="reg-dialog" aria-labelledby="approve-title" aria-describedby="approve-text" onClose={() => setConfirming(null)}>
        <h2 id="approve-title">Approve this payment?</h2>
        {confirming && <>
          <p><strong>{payerOf(confirming)}</strong>: {confirming.currency} {Number(confirming.amountDue).toLocaleString('en-US')}, reference <span className="reg-code">{confirming.paymentReference}</span></p>
          <p id="approve-text">Approve only if the full amount is on the POSN bank statement. Approving issues a numbered e-receipt and emails {confirming.teamLeaderEmail}. It cannot be undone.</p>
        </>}
        <div className="reg-dialog-actions">
          <button type="button" className="reg-btn reg-btn-primary" disabled={!confirming || busy === confirming.id} onClick={() => confirming && act(confirming, 'approve')}><Check size={16} aria-hidden="true" />Yes, approve</button>
          <button type="button" className="reg-btn reg-btn-secondary" ref={cancelRef} onClick={() => confirmRef.current?.close()}>Cancel</button>
        </div>
      </dialog>
    </Panel>
  )
}
