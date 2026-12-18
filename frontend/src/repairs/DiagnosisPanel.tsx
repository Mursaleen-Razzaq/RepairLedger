import { useEffect, useState } from 'react'
import { ApiError } from '../lib/api'
import { useAuth } from '../auth/AuthContext'
import { archiveDiagnosis, createDiagnosis, getDiagnosis, updateDiagnosis, type Diagnosis, type DiagnosisInput } from './repairApi'

export default function DiagnosisPanel({ shopId, repairId }: { shopId: string; repairId: string }) {
  const { request } = useAuth()
  const [diagnosis, setDiagnosis] = useState<Diagnosis | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [findings, setFindings] = useState('')
  const [recommendedFix, setRecommendedFix] = useState('')
  const [internalNotes, setInternalNotes] = useState('')

  useEffect(() => {
    let live = true
    getDiagnosis(request, shopId, repairId).then(value => {
      if (live) { setDiagnosis(value); setFindings(value.findings); setRecommendedFix(value.recommendedFix ?? ''); setInternalNotes(value.internalNotes ?? '') }
    }).catch(reason => {
      if (!live) return
      if (reason instanceof ApiError && reason.status === 404) setDiagnosis(null)
      else setError(reason instanceof Error ? reason.message : 'Unable to load diagnosis.')
    }).finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [request, shopId, repairId])

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!findings.trim()) { setError('Enter the diagnosis findings.'); return }
    const input: DiagnosisInput = { findings: findings.trim(), recommendedFix: recommendedFix.trim() || null, internalNotes: internalNotes.trim() || null }
    setSaving(true); setError(''); setNotice('')
    try {
      const result = diagnosis ? await updateDiagnosis(request, shopId, repairId, input) : await createDiagnosis(request, shopId, repairId, input)
      setDiagnosis(result); setFindings(result.findings); setRecommendedFix(result.recommendedFix ?? ''); setInternalNotes(result.internalNotes ?? '')
      setEditing(false); setNotice(diagnosis ? 'Diagnosis updated.' : 'Diagnosis created.')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to save diagnosis.') }
    finally { setSaving(false) }
  }

  async function archive() {
    if (!window.confirm('Archive this diagnosis? It will remain in repair history.')) return
    setSaving(true); setError(''); setNotice('')
    try { await archiveDiagnosis(request, shopId, repairId); setDiagnosis(null); setFindings(''); setRecommendedFix(''); setInternalNotes(''); setEditing(false); setNotice('Diagnosis archived.') }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to archive diagnosis.') }
    finally { setSaving(false) }
  }

  return <section className="diagnosis-panel" aria-labelledby="diagnosis-heading">
    <header><h3 id="diagnosis-heading">Diagnosis</h3>{diagnosis && !editing && <div className="customer-detail-actions"><button className="customer-secondary-button" disabled={saving} onClick={() => setEditing(true)}>Edit diagnosis</button><button className="customer-danger-button" disabled={saving} onClick={() => void archive()}>Archive diagnosis</button></div>}</header>
    {loading && <p aria-live="polite">Loading diagnosis…</p>}
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="customer-notice" role="status">{notice}</p>}
    {!loading && !error && !diagnosis && !editing && <><p>No active diagnosis is available.</p><button className="auth-submit" onClick={() => setEditing(true)}>Create diagnosis</button></>}
    {!loading && diagnosis && !editing && <dl className="customer-detail-list"><div><dt>Findings</dt><dd>{diagnosis.findings}</dd></div><div><dt>Recommended fix</dt><dd>{diagnosis.recommendedFix || '—'}</dd></div><div><dt>Internal notes (shop only)</dt><dd>{diagnosis.internalNotes || '—'}</dd></div></dl>}
    {!loading && editing && <form className="customer-form diagnosis-form" onSubmit={event => void save(event)} noValidate>
      <label>Findings<textarea required maxLength={5000} value={findings} onChange={event => setFindings(event.target.value)} /></label>
      <label>Recommended fix<textarea maxLength={5000} value={recommendedFix} onChange={event => setRecommendedFix(event.target.value)} /></label>
      <label>Internal notes (shop only)<textarea maxLength={5000} value={internalNotes} onChange={event => setInternalNotes(event.target.value)} /></label>
      <div className="customer-detail-actions"><button className="auth-submit" disabled={saving}>{saving ? 'Saving…' : 'Save diagnosis'}</button><button type="button" className="customer-secondary-button" disabled={saving} onClick={() => { setEditing(false); setError(''); if (diagnosis) { setFindings(diagnosis.findings); setRecommendedFix(diagnosis.recommendedFix ?? ''); setInternalNotes(diagnosis.internalNotes ?? '') } else { setFindings(''); setRecommendedFix(''); setInternalNotes('') } }}>Cancel</button></div>
    </form>}
  </section>
}
