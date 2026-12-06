import { useEffect, useRef, useState } from 'react'
import { supabase, type TagStatus } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { daysUntil } from '../lib/format'
import { go } from '../lib/route'

// QR codes on tags, certificates and label sheets. The code holds the public tag
// URL, so any phone camera opens the live status page; the in-app scanner opens
// the tag inside EOS with the right next step ready.

export const publicTagUrl = (tagNo: string) => `${location.origin}${location.pathname}#/t/${encodeURIComponent(tagNo)}`

export function QrCode({ value, size = 128, label }: { value: string; size?: number; label: string }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    import('qrcode').then(q => q.toDataURL(value, { margin: 1, width: size * 2, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } }))
      .then(u => { if (live) setSrc(u) }, () => { if (live) setSrc(null) })
    return () => { live = false }
  }, [value, size])
  return src ? <img src={src} width={size} height={size} alt={label} style={{ display: 'block', background: '#fff' }} />
    : <span style={{ display: 'inline-block', width: size, height: size, background: '#fff' }} aria-label={label} />
}

// Pull a tag number out of whatever was scanned: the public URL or the bare number
export function tagFromScan(raw: string) {
  const t = raw.trim()
  const m = t.match(/#\/t\/([^/?#\s]+)/)
  if (m) return decodeURIComponent(m[1])
  if (/^ETA-[\w-]+$/i.test(t)) return t.toUpperCase()
  return null
}

// The next step a scan should open, from the tag's state
export function scanTarget(tag: { tag_no: string; status: TagStatus; next_inspection_due: string | null }, inspected: boolean) {
  const d = daysUntil(tag.next_inspection_due)
  if (!inspected && ['planned', 'erecting', 'awaiting_handover', 'design_required'].includes(tag.status)) return `tag/${tag.tag_no}/initial`
  if (tag.status === 'in_service' && d != null && d <= 7) return `tag/${tag.tag_no}/reinspect`
  if (tag.status === 'reinspection_required' || tag.status === 'modified') return `tag/${tag.tag_no}/reinspect`
  return `tag/${tag.tag_no}`
}

export function ScanButton({ className = 'btn' }: { className?: string }) {
  const [open, setOpen] = useState(false)
  return <>
    <button className={className} onClick={() => setOpen(true)} aria-label="Scan a tag QR code"><span aria-hidden="true">⌗</span> Scan</button>
    {open && <ScanDialog onClose={() => setOpen(false)} />}
  </>
}

function ScanDialog({ onClose }: { onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [msg, setMsg] = useState('Starting the camera…')
  const [typed, setTyped] = useState('')

  const openTag = async (tagNo: string) => {
    setMsg(`Opening ${tagNo}…`)
    const r = await supabase.from('scaffold_tags').select('id,tag_no,status,next_inspection_due').eq('tag_no', tagNo).maybeSingle()
    if (!r.data) { setMsg(`Tag ${tagNo} is not in EOS. Check the number or ask your supervisor.`); return false }
    const i = await supabase.from('inspections').select('id', { count: 'exact', head: true }).eq('tag_id', r.data.id)
    onClose(); go(scanTarget(r.data, (i.count ?? 0) > 0)); return true
  }

  useEffect(() => {
    let stream: MediaStream | null = null, stop = false, timer = 0
    ;(async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
        if (stop) return
        const v = video.current!; v.srcObject = stream; await v.play()
        // iOS Safari has BarcodeDetector switched off, so use the zxing build everywhere
        const { BarcodeDetector } = await import('barcode-detector/ponyfill')
        const det = new BarcodeDetector({ formats: ['qr_code'] })
        setMsg('Point the camera at the tag QR')
        const tick = async () => {
          if (stop) return
          try {
            const codes = await det.detect(v)
            for (const c of codes) {
              const tag = tagFromScan(c.rawValue)
              if (tag) { stop = true; if (!(await openTag(tag))) stop = false; if (stop) return }
              else setMsg('That QR is not an EOS tag')
            }
          } catch { /* frame not ready */ }
          timer = window.setTimeout(tick, 250)
        }
        tick()
      } catch {
        setMsg('Camera not available. Type the tag number instead.')
      }
    })()
    return () => { stop = true; clearTimeout(timer); stream?.getTracks().forEach(t => t.stop()) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Scan a tag" onKeyDown={e => e.key === 'Escape' && onClose()}>
      <div className="card modal-card">
        <div className="head" style={{ marginBottom: 8 }}><h2>Scan a tag</h2><button className="btn" onClick={onClose}>Close</button></div>
        <video ref={video} playsInline muted className="scan-video" />
        <p className="small" role="status" aria-live="polite" style={{ marginTop: 8 }}>{msg}</p>
        <form className="chips" style={{ marginTop: 8 }} onSubmit={e => { e.preventDefault(); const t = tagFromScan(typed) ?? typed.trim().toUpperCase(); if (t) openTag(t) }}>
          <input className="field" style={{ flex: 1 }} value={typed} onChange={e => setTyped(e.target.value)} placeholder="Or type the tag number, e.g. ETA-109-003" aria-label="Tag number" />
          <button className="btn primary" type="submit">Open</button>
        </form>
      </div>
    </div>
  )
}

// A4 sheet of QR labels for every tag on a job, to print and fit to the physical tags
export function TagLabels({ jobNo }: { jobNo: string }) {
  const q = useQuery<{ tag_no: string; location: string; duty: string; status: TagStatus; projects: { job_no: string; name: string } }[]>(
    () => supabase.from('scaffold_tags').select('tag_no,location,duty,status,projects!inner(job_no,name)').eq('projects.job_no', jobNo).order('tag_no'), [jobNo])
  const tags = (q.data ?? []).filter(t => t.status !== 'dismantled')
  return (
    <main>
      <div className="no-print">
        <a href={`#/project/${encodeURIComponent(jobNo)}`} className="muted small">← Job {jobNo}</a>
        <div className="head" style={{ marginTop: 8 }}><div><h1>QR labels · Job {jobNo}</h1><p className="muted small">{tags.length} tags. Print on A4, cut out and fit one to each physical tag.</p></div>
          <button className="btn primary" onClick={() => print()}>Print labels</button></div>
        {q.error && <div className="card">Could not load: {q.error}</div>}
      </div>
      <div className="labels">
        {tags.map(t => (
          <div key={t.tag_no} className="label">
            <QrCode value={publicTagUrl(t.tag_no)} size={110} label={`QR code for ${t.tag_no}`} />
            <div><p className="label-no num">{t.tag_no}</p><p className="label-loc">{t.location}</p><p className="label-loc">{t.duty} duty</p><p className="label-scan">Scan before use</p></div>
          </div>
        ))}
      </div>
    </main>
  )
}
