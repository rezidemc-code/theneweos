import { Sheet } from './Sheet'
import { Ico } from './Icons'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { ago, day } from '../lib/format'
import { go } from '../lib/route'
import { extOf, uploadAll } from '../lib/photo'
import { Photos } from './TagActions'

// S08: the loop after a red tag. Rectification by the crew, client notices a person sends,
// and the notice bell. EOS logs who, when and to whom; it never signs or sends for anyone.

interface Me { id: string; name: string }
export interface Task { id: string; tag_id: string; status: string; reason: string | null; created_at: string; done_note: string | null; done_photos: string[]; done_by_name: string | null; done_at: string | null }
export interface Notice { id: string; created_at: string; kind: string; tone: string; title: string; body: string | null; href: string | null; audience: string; recipient_name: string | null; recipient_email: string | null; status: string; sent_at: string | null; sent_by_name: string | null; read_at: string | null; tag_id: string | null }

export function useOpenTask(tagId: string | undefined, tick: number) {
  return useQuery<Task[]>(() => tagId ? supabase.from('tag_tasks').select('*').eq('tag_id', tagId).order('created_at', { ascending: false }) : Promise.resolve({ data: [], error: null }), [tagId, tick])
}

export function RectifyCard({ task, tag, me, canAct, onDone }: { task: Task; tag: { tag_no: string; project_id: string }; me: Me; canAct: boolean; onDone: () => void }) {
  const [note, setNote] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [attest, setAttest] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const missing = [!note.trim() && 'what was fixed', !files.length && 'a photo of the fix', !attest && 'your sign-off'].filter(Boolean) as string[]
  const save = async () => {
    setBusy(true); setErr(null)
    try {
      const stamp = Date.now()
      const photos = await uploadAll(files, (f, i) => `${tag.project_id}/tags/${tag.tag_no}/rectify-${stamp}-${i}.${extOf(f)}`, { photos: true })
      const r = await supabase.from('tag_tasks').update({ status: 'done', done_note: note.trim(), done_photos: photos, done_by_name: me.name, done_at: new Date().toISOString() }).eq('id', task.id)
      if (r.error) throw new Error(r.error.message)
      await supabase.from('events').insert({ project_id: tag.project_id, kind: 'tag', tone: 'info', title: `Tag ${tag.tag_no} rectified`, detail: `${me.name}: ${note.trim()}. Re-inspection next.` })
      onDone(); go(`tag/${tag.tag_no}/reinspect`)
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
    setBusy(false)
  }
  return (
    <div className="card" style={{ marginBottom: 16, borderColor: 'var(--bad)' }}>
      <p className="muted small">Next step · opened {ago(task.created_at)}</p>
      <h2>Rectify the defect</h2>
      <p className="small" style={{ marginTop: 4 }}>{task.reason ?? 'See the out of service record.'}</p>
      <p className="small muted">Once the crew has fixed it, record the fix with a photo. The re-inspection opens straight after.</p>
      {canAct && <>
        <textarea className="field" rows={2} style={{ width: '100%', marginTop: 10 }} value={note} onChange={e => setNote(e.target.value)} placeholder="What was fixed, e.g. toe board refitted north end" aria-label="What was fixed" />
        <Photos files={files} setFiles={setFiles} />
        <label className="small" style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 48 }}>
          <input type="checkbox" checked={attest} onChange={e => setAttest(e.target.checked)} style={{ width: 22, height: 22 }} />
          I, <b>{me.name}</b>, saw this fix done and the photo is of it.
        </label>
        <div className="sticky-act">
          {missing.length > 0 && <p className="small muted">Still needed: {missing.join(', ')}.</p>}
          {err && <p className="small t-bad" role="alert">✕ {err}</p>}
          <button className="btn primary" disabled={busy || missing.length > 0} onClick={save} style={{ marginTop: 8 }}>{busy ? 'Saving…' : 'Record fix, then re-inspect'}</button>
        </div>
      </>}
    </div>
  )
}

// Client notices EOS drafted for this tag. A person sends them from their own email.
export function ClientNotices({ tagId, me, canSend, tick }: { tagId: string; me: Me; canSend: boolean; tick: number }) {
  const [t2, setT2] = useState(0)
  const q = useQuery<Notice[]>(() => supabase.from('notifications').select('*').eq('tag_id', tagId).eq('audience', 'client').order('created_at', { ascending: false }), [tagId, tick, t2])
  const rows = q.data ?? []
  if (!rows.length) return null
  const mark = async (n: Notice, status: 'sent' | 'skipped') => {
    await supabase.from('notifications').update({ status, sent_at: new Date().toISOString(), sent_by_name: me.name }).eq('id', n.id)
    setT2(x => x + 1)
  }
  const mail = (n: Notice) => `mailto:${encodeURIComponent(n.recipient_email ?? '')}?subject=${encodeURIComponent(n.title.replace(/^Tell the client: /, ''))}&body=${encodeURIComponent(`${n.recipient_name ? `Hi ${n.recipient_name.split(' ')[0]},\n\n` : ''}${n.body ?? ''}\n\nRegards,\n${me.name}\nÉire Total Access`)}`
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h2>Client notices</h2>
      <p className="muted small">Drafted by EOS when the tag changed. Wording to be approved by Alex. You send it; EOS logs who sent it and when.</p>
      <div className="list small" style={{ marginTop: 8 }}>
        {rows.map(n => (
          <div key={n.id} style={{ flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <span className={n.status === 'sent' ? 't-ok' : n.status === 'draft' ? 't-warn' : 'muted'}>{n.status === 'sent' ? '✓ Sent' : n.status === 'draft' ? '! To send' : '– Not needed'}</span>
            <span style={{ flex: '1 1 260px' }}><b>{n.title.replace(/^Tell the client: /, '')}</b><br /><span className="muted">To {n.recipient_name ?? 'client contact not set'}{n.recipient_email ? ` · ${n.recipient_email}` : ''} · {day(n.created_at)}</span><br />{n.body}
              {n.sent_by_name && <><br /><span className="muted">{n.status === 'sent' ? 'Sent' : 'Marked not needed'} by {n.sent_by_name} {n.sent_at ? ago(n.sent_at) : ''}</span></>}</span>
            {n.status === 'draft' && canSend && <span className="chips">
              <a className="btn primary" style={{ display: 'inline-flex', alignItems: 'center' }} href={mail(n)} onClick={() => setTimeout(() => mark(n, 'sent'), 400)}>Email client</a>
              <button className="btn" onClick={() => mark(n, 'sent')}>Told them another way</button>
              <button className="btn" onClick={() => mark(n, 'skipped')}>Not needed</button>
            </span>}
          </div>
        ))}
      </div>
    </div>
  )
}

// The bell: my notices, live
export function NoticeBell({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<Notice[]>([])
  useEffect(() => {
    const load = () => supabase.from('notifications').select('*').eq('recipient_user', userId).order('created_at', { ascending: false }).limit(30).then(({ data }) => setRows((data ?? []) as Notice[]))
    load()
    const ch = supabase.channel(`notices-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `recipient_user=eq.${userId}` }, p => setRows(r => [p.new as Notice, ...r].slice(0, 30)))
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [userId])
  const unread = rows.filter(r => !r.read_at).length
  const readAll = async () => {
    const at = new Date().toISOString()
    await supabase.from('notifications').update({ read_at: at, status: 'read' }).eq('recipient_user', userId).is('read_at', null)
    setRows(r => r.map(x => ({ ...x, read_at: x.read_at ?? at })))
  }
  const openOne = async (n: Notice) => {
    setOpen(false)
    if (!n.read_at) { await supabase.from('notifications').update({ read_at: new Date().toISOString(), status: 'read' }).eq('id', n.id); setRows(r => r.map(x => x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)) }
    if (n.href) go(n.href)
  }
  return <>
    <button className="btn bell" onClick={() => setOpen(true)} aria-label={`Notices, ${unread} unread`}><Ico.bell />{unread > 0 && <b className="bell-n">{unread}</b>}</button>
    {open && (
      <Sheet label="Notices" title="Notices" onClose={() => setOpen(false)} actions={unread > 0 && <button className="btn" onClick={readAll}>Mark all read</button>}>
          <div className="list small">
            {rows.map(n => (
              <button key={n.id} className="notice" onClick={() => openOne(n)}>
                <span className={`t-${n.tone}`} aria-hidden="true">{n.tone === 'bad' ? '✕' : n.tone === 'ok' ? '✓' : n.tone === 'warn' ? '!' : '●'}</span>
                <span style={{ flex: 1, textAlign: 'left' }}><b style={{ fontWeight: n.read_at ? 600 : 800 }}>{n.title}</b><br /><span className="muted">{n.body}</span></span>
                <span className="muted">{ago(n.created_at)}</span>
              </button>
            ))}
            {!rows.length && <p className="muted">No notices yet.</p>}
          </div>
          <PushToggle />
      </Sheet>
    )}
  </>
}

// S13: push on this device. Opt in, quiet hours, morning digest.
// The public key is read from the database (made server side on 6 Dec 2026), so new keys never need an app rebuild.
const VAPID_FALLBACK = 'BJTDi-6DGPF7UQl1Www6aq3lbOGAjXFW3VxMZ5Ln_Kjc6BVkS6-J6_zybrxTsgzu8n517f9RDqykPz_1XAH9asQ'
const vapidPublic = async () => { const r = await supabase.rpc('push_public_key'); return (r.data as string | null) || VAPID_FALLBACK }
const sameKey = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i])
const b64 = (s: string) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, c => c.charCodeAt(0)) }
type PushRow = { id: string; endpoint: string; quiet_from: number | null; quiet_to: number | null; digest: boolean }

export function PushToggle() {
  const [row, setRow] = useState<PushRow | null>(null)
  const [state, setState] = useState<'loading' | 'off' | 'on' | 'unsupported' | 'install' | 'blocked'>('loading')
  const [err, setErr] = useState<string | null>(null)
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent)
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
  useEffect(() => {
    (async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) { setState(ios && !standalone ? 'install' : 'unsupported'); return }
      if (Notification.permission === 'denied') { setState('blocked'); return }
      const reg = await navigator.serviceWorker.getRegistration()
      const sub = await reg?.pushManager.getSubscription()
      if (!sub) { setState('off'); return }
      const r = await supabase.from('push_subscriptions').select('id,endpoint,quiet_from,quiet_to,digest').eq('endpoint', sub.endpoint).maybeSingle()
      setRow(r.data as PushRow | null); setState(r.data ? 'on' : 'off')
    })().catch(() => setState('unsupported'))
  }, [ios, standalone])
  const enable = async () => {
    setErr(null)
    try {
      if (await Notification.requestPermission() !== 'granted') { setState('blocked'); return }
      const reg = await navigator.serviceWorker.ready
      const key = b64(await vapidPublic())
      // A device signed up under the old key has to drop that sign-up before it can take the new one
      const old = await reg.pushManager.getSubscription()
      if (old && !sameKey(old.options.applicationServerKey, key)) await old.unsubscribe()
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
      const j = sub.toJSON()
      const r = await supabase.from('push_subscriptions').upsert({ endpoint: sub.endpoint, p256dh: j.keys!.p256dh, auth: j.keys!.auth, device: navigator.userAgent.slice(0, 120) }, { onConflict: 'endpoint' }).select('id,endpoint,quiet_from,quiet_to,digest').single()
      if (r.error) throw new Error(r.error.message)
      setRow(r.data as PushRow); setState('on')
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
  }
  const disable = async () => {
    const reg = await navigator.serviceWorker.getRegistration(); const sub = await reg?.pushManager.getSubscription()
    if (sub) { await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe() }
    setRow(null); setState('off')
  }
  const update = async (p: Partial<PushRow>) => { if (!row) return; setRow({ ...row, ...p }); await supabase.from('push_subscriptions').update(p).eq('id', row.id) }
  const hours = Array.from({ length: 24 }, (_, h) => h)
  const hl = (h: number) => new Date(2000, 0, 1, h).toLocaleTimeString('en-AU', { hour: 'numeric' })
  return (
    <div style={{ borderTop: '1px solid var(--line)', marginTop: 12, paddingTop: 12 }}>
      <h3>Push on this device</h3>
      {state === 'install' && <p className="small muted">On iPhone, add EOS to your Home Screen first (Share, then Add to Home Screen), open it from there, then turn push on here.</p>}
      {state === 'unsupported' && <p className="small muted">This browser cannot take push notices. Notices still show under the bell.</p>}
      {state === 'blocked' && <p className="small t-warn">! Notifications are blocked for EOS in this browser's settings. Allow them there, then come back.</p>}
      {state === 'off' && <button className="btn primary" style={{ marginTop: 6 }} onClick={enable}>Turn on push</button>}
      {state === 'on' && row && <div style={{ display: 'grid', gap: 8, marginTop: 6 }}>
        <p className="small t-ok">✓ Push is on for this device. Red tags always come through.</p>
        <label className="small" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>Quiet from
          <select className="field" value={row.quiet_from ?? ''} onChange={e => update({ quiet_from: e.target.value === '' ? null : +e.target.value, quiet_to: row.quiet_to ?? 6 })}><option value="">Off</option>{hours.map(h => <option key={h} value={h}>{hl(h)}</option>)}</select>
          to <select className="field" value={row.quiet_to ?? ''} disabled={row.quiet_from == null} onChange={e => update({ quiet_to: +e.target.value })}>{hours.map(h => <option key={h} value={h}>{hl(h)}</option>)}</select></label>
        <label className="small" style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 48 }}><input type="checkbox" checked={row.digest} onChange={e => update({ digest: e.target.checked })} style={{ width: 22, height: 22 }} /> One summary at 6 am instead of single pushes (red tags still come straight away)</label>
        <button className="btn" onClick={disable}>Turn off push on this device</button>
      </div>}
      {err && <p className="small t-bad" role="alert">✕ {err}</p>}
    </div>
  )
}
