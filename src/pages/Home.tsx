import { supabase, type Project, type Tag } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { daysUntil, money, TAG_STATUS } from '../lib/format'
import { Bars, Donut, Radar, Spark } from '../components/Charts'
import { go } from '../lib/route'

const TONE_COLOR = { ok: 'var(--ok)', warn: 'var(--warn)', bad: 'var(--bad)', info: 'var(--muted)' } as const

export function Home() {
  const projects = useQuery<Project[]>(() => supabase.from('projects').select('*, clients(name), sites(name,town,region)').order('job_no'))
  const tags = useQuery<Tag[]>(() => supabase.from('scaffold_tags').select('*'))
  const insp = useQuery<{ inspected_at: string; result: string }[]>(() => supabase.from('inspections').select('inspected_at,result'))
  const safety = useQuery<{ status: string; kind: string; risk: string | null }[]>(() => supabase.from('safety_items').select('status,kind,risk'))

  if (projects.error) return <main><div className="card">Could not load data: {projects.error}</div></main>
  const t = tags.data ?? []
  const inService = t.filter(x => x.status === 'in_service').length
  const hold = t.filter(x => x.status === 'hold').length
  const dueSoon = t.filter(x => { const d = daysUntil(x.next_inspection_due); return d != null && d <= 7 && x.status === 'in_service' }).length
  const openSafety = (safety.data ?? []).filter(s => s.status !== 'closed').length

  // Inspections per week, last 8 weeks
  const weeks = Array.from({ length: 8 }, (_, i) => 7 - i)
  const perWeek = weeks.map(w => (insp.data ?? []).filter(i => Math.floor((Date.now() - new Date(i.inspected_at).getTime()) / 604800000) === w).length)

  const byTone = { ok: 0, warn: 0, bad: 0, info: 0 }
  t.forEach(x => { byTone[TAG_STATUS[x.status].tone]++ })

  return (
    <main>
      <div className="head eos-rise">
        <div><p className="muted small">Good day</p><h1>Operations today</h1></div>
        <span className="pill">Demo data · 3 projects</span>
      </div>

      <div className="grid g4">
        {[
          ['Active projects', (projects.data ?? []).filter(p => p.status === 'active').length, 'muted'],
          ['Tags in service', inService, 't-ok'],
          ['Tags on hold', hold, hold ? 't-bad' : 'muted'],
          ['Inspections due in 7 days', dueSoon, dueSoon ? 't-warn' : 'muted'],
        ].map(([l, v, c], i) => (
          <div key={l as string} className="card eos-rise" style={{ animationDelay: `${i * 80}ms` }}>
            <p className="muted small">{l}</p>
            <div className={`kpi num ${c}`}>{tags.loading ? '…' : v}</div>
            <Spark values={[3, 5, 4, 6, 5, 7, 6, Number(v) + 4]} height={36} />
          </div>
        ))}
      </div>

      <div className="grid g2" style={{ marginTop: 16 }}>
        <div className="card">
          <div className="head"><h2>Inspections per week</h2><span className="muted small">Last 8 weeks</span></div>
          <Bars values={perWeek} labels={weeks.map(w => (w === 0 ? 'This' : `-${w}w`))} height={170} />
        </div>
        <div className="card" style={{ display: 'flex', gap: 16, alignItems: 'center', justifyContent: 'space-around', flexWrap: 'wrap' }}>
          <Donut parts={(Object.keys(byTone) as (keyof typeof byTone)[]).map(k => ({ value: byTone[k], color: TONE_COLOR[k], label: k }))} />
          <div className="list small">
            <div><span className="t-ok">✓</span> In service {byTone.ok}</div>
            <div><span className="t-warn">!</span> Needs attention {byTone.warn}</div>
            <div><span className="t-bad">✕</span> On hold {byTone.bad}</div>
            <div><span className="muted">○</span> Other {byTone.info}</div>
          </div>
        </div>
      </div>

      <div className="grid g3" style={{ marginTop: 16 }}>
        {(projects.data ?? []).map((p, i) => {
          const pt = t.filter(x => x.project_id === p.id)
          return (
            <div key={p.id} className="card click eos-rise" style={{ animationDelay: `${200 + i * 80}ms` }} tabIndex={0} role="link"
              onClick={() => go(`project/${p.job_no}`)} onKeyDown={e => e.key === 'Enter' && go(`project/${p.job_no}`)}>
              <p className="muted small num">Job {p.job_no} · {p.sites?.town}</p>
              <h2 style={{ margin: '4px 0 12px' }}>{p.name}</h2>
              <div className="meter" aria-label={`${p.built_pct}% built`}><i className="eos-growx" style={{ width: `${p.built_pct}%` }} /></div>
              <p className="small" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8 }}>
                <span className="num">{p.built_pct}% built</span>
                <span className="num">{pt.length} tags{pt.some(x => x.status === 'hold') ? ' · ' : ''}{pt.some(x => x.status === 'hold') && <span className="t-bad">✕ hold</span>}</span>
              </p>
              {p.contract_value > 0 && <p className="muted small num">{money(p.contract_value + p.approved_variations)} contract</p>}
            </div>
          )
        })}
      </div>

      <div className="grid g2" style={{ marginTop: 16 }}>
        <div className="card">
          <div className="head"><h2>Safety open items</h2><a className="muted small" href="#/hse">HSE</a></div>
          <div className="kpi num">{openSafety}</div>
          <p className="muted small">Prestarts, Take 5s, hazards and incidents not yet closed</p>
        </div>
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <Radar />
          <div><h2>Live feed</h2><p className="muted small">New activity arrives in the ticker as it happens.</p></div>
        </div>
      </div>
    </main>
  )
}
