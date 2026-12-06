import { useRef } from 'react'
import { supabase } from '../lib/supabase'

// Small building blocks shared by the HSE forms.

export function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div style={{ padding: '16px 0', borderTop: '1px solid var(--line)' }}>
      <p style={{ fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', fontSize: 12.5 }}>{title}</p>
      {hint && <p className="muted small" style={{ margin: '2px 0 8px' }}>{hint}</p>}
      <div style={{ marginTop: hint ? 0 : 8 }}>{children}</div>
    </div>
  )
}

export function Field({ label, value, onChange, placeholder, type = 'text', area }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; type?: string; area?: boolean }) {
  return (
    <label className="small" style={{ display: 'block' }}>{label}
      {area
        ? <textarea className="field" rows={3} style={{ width: '100%' }} value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)} />
        : <input className="field" style={{ width: '100%' }} type={type} value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)} />}
    </label>
  )
}

export function Choice<T extends string>({ options, value, onChange, label }: { options: readonly (T | [T, string])[]; value: T | null; onChange: (v: T) => void; label: string }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map(o => {
        const [v, l] = Array.isArray(o) ? o : [o, o]
        return <button key={v} type="button" className={`chip ${value === v ? 'on' : ''}`} aria-pressed={value === v} style={{ minHeight: 48 }} onClick={() => onChange(v as T)}>{l}</button>
      })}
    </div>
  )
}

export function Multi({ options, value, onChange, label }: { options: readonly string[]; value: string[]; onChange: (v: string[]) => void; label: string }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map(o => {
        const on = value.includes(o)
        return <button key={o} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} style={{ minHeight: 48 }}
          onClick={() => onChange(on ? value.filter(x => x !== o) : [...value, o])}>{on ? '✓ ' : ''}{o}</button>
      })}
    </div>
  )
}

export function PhotoPicker({ files, setFiles }: { files: File[]; setFiles: (f: File[]) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <input ref={ref} type="file" accept="image/*" capture="environment" multiple hidden aria-label="Add photos"
        onChange={e => { setFiles([...files, ...Array.from(e.target.files ?? [])]); if (ref.current) ref.current.value = '' }} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {files.map((f, i) => (
          <div key={i} style={{ position: 'relative' }}>
            <img src={URL.createObjectURL(f)} alt={`Photo ${i + 1}`} style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 10, border: '1px solid var(--line)' }} />
            <button type="button" className="btn" aria-label={`Remove photo ${i + 1}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}
              style={{ position: 'absolute', top: -8, right: -8, minHeight: 32, width: 32, padding: 0, borderRadius: 99 }}>✕</button>
          </div>
        ))}
        <button type="button" className="btn" style={{ minHeight: 96, width: 96 }} onClick={() => ref.current?.click()}>＋ Photo</button>
      </div>
    </>
  )
}

export async function uploadHsePhotos(kind: string, files: File[]) {
  const paths: string[] = []
  const stamp = Date.now()
  for (const f of files) {
    const ext = (f.name.split('.').pop() || 'jpg').replace(/[^\w]/g, '')
    const path = `hse/${kind}/${stamp}-${paths.length}.${ext}`
    const r = await supabase.storage.from('project-files').upload(path, f, { contentType: f.type || 'image/jpeg' })
    if (r.error) throw new Error(`Photo upload failed: ${r.error.message}`)
    paths.push(path)
  }
  return paths
}

// Rows of free text, e.g. tasks or hazards with controls
export function Rows<K extends string>({ cols, rows, setRows, addLabel }: { cols: [K, string][]; rows: Record<K, string>[]; setRows: (r: Record<K, string>[]) => void; addLabel: string }) {
  const blank = () => Object.fromEntries(cols.map(([k]) => [k, ''])) as Record<K, string>
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {rows.map((r, i) => (
        <div key={i} style={{ display: 'grid', gap: 8, gridTemplateColumns: `repeat(auto-fit,minmax(160px,1fr)) 48px`, alignItems: 'end' }}>
          {cols.map(([k, l]) => <Field key={k} label={`${l}`} value={r[k]} onChange={v => setRows(rows.map((x, j) => (j === i ? { ...x, [k]: v } : x)))} />)}
          <button type="button" className="btn" aria-label={`Remove row ${i + 1}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <div><button type="button" className="btn" onClick={() => setRows([...rows, blank()])}>＋ {addLabel}</button></div>
    </div>
  )
}

export const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16) }

export function FilePicker({ files, setFiles, label, accept }: { files: File[]; setFiles: (f: File[]) => void; label: string; accept: string }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <input ref={ref} type="file" accept={accept} multiple hidden aria-label={label}
        onChange={e => { setFiles([...files, ...Array.from(e.target.files ?? [])]); if (ref.current) ref.current.value = '' }} />
      {files.map((f, i) => (
        <div key={i} className="small" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <span aria-hidden="true">▤</span><b>{f.name}</b><span className="muted">{Math.max(1, Math.round(f.size / 1024))} KB</span>
          <button type="button" className="btn" style={{ marginLeft: 'auto', minHeight: 40 }} aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <div><button type="button" className="btn" onClick={() => ref.current?.click()}>＋ {label}</button></div>
    </div>
  )
}

export async function uploadHseFiles(folder: string, files: File[]) {
  const out: { name: string; path: string }[] = []
  const stamp = Date.now()
  for (const f of files) {
    const safe = f.name.replace(/[^\w.\- ]+/g, '_')
    const path = `hse/${folder}/${stamp}-${out.length}-${safe}`
    const r = await supabase.storage.from('project-files').upload(path, f, { contentType: f.type || undefined })
    if (r.error) throw new Error(`Upload failed for ${f.name}: ${r.error.message}`)
    out.push({ name: f.name, path })
  }
  return out
}
