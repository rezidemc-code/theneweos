// S01: fails if any main screen is wider than a 360px or 390px phone.
// Run: npm run build && npm run test:phone (needs the playwright package and Chromium; see .github/workflows/phone.yml)
const { spawn } = require('node:child_process')
const { chromium } = require('playwright')
const { setup } = require('./mock.cjs')
const ROUTES = ['home', 'overview', 'projects', 'project/104', 'clients', 'quotes', 'planner', 'hse', 'hse/scaffold', 'hse/actions', 'hse/stats', 'tags', 'tag/ETA-104-002', 'yard', 'commercial', 'bd', 'history', 'users', 'hse/new/hazard', 'hse/new/prestart', 'hse/new/take5', 'hse/new/incident', 'tag/ETA-104-002/reinspect', 'tag/ETA-104-004/out-of-service']
const SIZES = [[360, 780], [390, 844]]
;(async () => {
  const srv = spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort'], { stdio: 'ignore' })
  await new Promise(r => setTimeout(r, 2500))
  const b = await chromium.launch()
  const bad = []
  try {
    for (const [w, h] of SIZES) {
      const ctx = await b.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block', hasTouch: true })
      const p = await ctx.newPage(); await setup(p)
      for (const r of ROUTES) {
        await p.goto(`http://localhost:4173/#/${r}`); await p.waitForTimeout(1200)
        const m = await p.evaluate(() => {
          // Measure without the overflow clip backstop in styles.css, so a real overflow still fails
          for (const el of [document.documentElement, document.body]) el.style.overflowX = 'visible'
          const sw = document.documentElement.scrollWidth, iw = innerWidth
          const wide = [...document.querySelectorAll('body *')].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.right > iw + 1 && getComputedStyle(e).position !== 'fixed' && !e.closest('[style*="overflow"], .scroll, .pj-nav, .bd-board, .sch-daytabs, .ticker, .ov-grid') }).slice(0, 3).map(e => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 40)}`)
          return { sw, iw, wide }
        })
        const ok = m.sw <= m.iw
        console.log(`${ok ? 'ok  ' : 'WIDE'} ${w}px #/${r}${ok ? '' : ` page ${m.sw}px`}${m.wide.length ? `  (past the edge: ${m.wide.join(', ')})` : ''}`)
        if (!ok) bad.push(`${w}px #/${r}`)
      }
      await ctx.close()
    }
  } finally { await b.close(); srv.kill() }
  if (bad.length) { console.error(`\n${bad.length} screen(s) wider than the phone:\n${bad.join('\n')}`); process.exit(1) }
  console.log('\nEvery screen fits 360px and 390px.')
})()
