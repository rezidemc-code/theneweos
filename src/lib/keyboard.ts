// S14: the right phone keyboard on every field.
// Presets cover each kind of field. Fields can name one with data-kb="tag" (or qty, money, phone, email, name, search, text).
// Fields with no preset get one from their type, label or placeholder, so all 137 inputs are covered without editing each.
// Phones only: Enter on a field marked "next" moves to the next field instead of submitting early. Desktop is unchanged.

type Preset = { inputMode?: string; enterKeyHint?: string; autocomplete?: string; autocapitalize?: string; spellcheck?: boolean }
export const KB: Record<string, Preset> = {
  qty: { inputMode: 'numeric', autocomplete: 'off' },
  money: { inputMode: 'decimal', autocomplete: 'off' },
  decimal: { inputMode: 'decimal', autocomplete: 'off' },
  tag: { inputMode: 'text', autocapitalize: 'characters', autocomplete: 'off', spellcheck: false },
  phone: { inputMode: 'tel', autocomplete: 'tel' },
  email: { inputMode: 'email', autocomplete: 'email', autocapitalize: 'none', spellcheck: false },
  name: { autocomplete: 'name', autocapitalize: 'words' },
  search: { inputMode: 'search', enterKeyHint: 'search', autocomplete: 'off', spellcheck: false },
  pin: { inputMode: 'numeric', autocomplete: 'off' },
  text: { autocapitalize: 'sentences' },
}

const SKIP = new Set(['checkbox', 'radio', 'file', 'hidden', 'range', 'color', 'submit', 'button', 'date', 'time', 'datetime-local', 'month', 'week'])

export function guessPreset(el: HTMLInputElement | HTMLTextAreaElement): string {
  const named = el.dataset.kb; if (named) return named
  if (el instanceof HTMLTextAreaElement) return 'text'
  const t = el.type, hint = `${el.name} ${el.placeholder} ${el.getAttribute('aria-label') ?? ''}`.toLowerCase()
  if (t === 'email' || /e-?mail/.test(hint)) return 'email'
  if (t === 'tel' || /\bphone\b|mobile/.test(hint)) return 'phone'
  if (t === 'password') return /pin|digits/.test(hint) ? 'pin' : ''
  if (t === 'number') return el.step === 'any' || /\$|rate|cost|price|money|kg|\bm\b|length|hrs|hours/.test(hint) ? 'decimal' : 'qty'
  if (t === 'search' || /^\s*search|search /.test(hint)) return 'search'
  if (/tag number|tag no|eta-\d|\btag\b/.test(hint)) return 'tag'
  if (/first and last name|\bname\b/.test(hint) && !/client name|project|site|company|division/.test(hint)) return 'name'
  return 'text'
}

function apply(el: HTMLInputElement | HTMLTextAreaElement) {
  if (el.dataset.kbDone) return
  el.dataset.kbDone = '1'
  if (el instanceof HTMLInputElement && SKIP.has(el.type)) return
  const p = KB[guessPreset(el)]; if (!p) return
  if (p.inputMode && !el.getAttribute('inputmode')) el.setAttribute('inputmode', p.inputMode)
  if (p.autocomplete && !el.getAttribute('autocomplete')) el.setAttribute('autocomplete', p.autocomplete)
  if (p.autocapitalize && !el.getAttribute('autocapitalize')) el.setAttribute('autocapitalize', p.autocapitalize)
  if (p.spellcheck === false && !el.hasAttribute('spellcheck')) el.spellcheck = false
  if (!el.getAttribute('enterkeyhint')) el.setAttribute('enterkeyhint', p.enterKeyHint ?? (el instanceof HTMLTextAreaElement ? 'enter' : nextField(el) ? 'next' : 'done'))
}

const FIELDS = 'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([disabled]), select:not([disabled]), textarea:not([disabled])'
function nextField(el: HTMLElement): HTMLElement | null {
  const scope = el.closest('form, .sheet-card, .card, main') ?? document.body
  const all = [...scope.querySelectorAll<HTMLElement>(FIELDS)].filter(f => f.offsetParent !== null)
  return all[all.indexOf(el) + 1] ?? null
}

export function startKeyboardHints() {
  const run = () => { for (const el of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input:not([data-kb-done]), textarea:not([data-kb-done])')) apply(el) }
  const mo = new MutationObserver(run); mo.observe(document.body, { childList: true, subtree: true }); run()
  const phone = matchMedia('(max-width: 700px)')
  const enter = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement
    if (!phone.matches || e.key !== 'Enter' || e.isComposing || !(el instanceof HTMLInputElement) || el.getAttribute('enterkeyhint') !== 'next') return
    const n = nextField(el); if (!n) return
    e.preventDefault(); n.focus()
  }
  addEventListener('keydown', enter, true)
  return () => { mo.disconnect(); removeEventListener('keydown', enter, true) }
}
