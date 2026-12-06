import { supabase } from './supabase'

// S10: hand a link or a PDF to the phone's own share sheet (text, WhatsApp, email). Falls back to copying the link,
// or saving the file, where the phone or browser cannot share. Every share is logged, because it leaves EOS.
export type ShareResult = 'shared' | 'copied' | 'saved' | 'cancelled' | 'failed'

async function log(what: string, projectId?: string | null) {
  try { await supabase.from('events').insert({ project_id: projectId ?? null, kind: 'share', tone: 'info', title: `Shared ${what}`, detail: 'From a phone share sheet' }) } catch { /* the share itself already happened */ }
}

export async function shareLink(o: { title: string; text?: string; url: string; what: string; projectId?: string | null }): Promise<ShareResult> {
  if (navigator.share) {
    try { await navigator.share({ title: o.title, text: o.text, url: o.url }); log(o.what, o.projectId); return 'shared' }
    catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled' }
  }
  try { await navigator.clipboard.writeText(o.url); return 'copied' } catch { return 'failed' }
}

export async function shareFile(o: { blob: Blob; name: string; title: string; text?: string; what: string; projectId?: string | null }): Promise<ShareResult> {
  const file = new File([o.blob], o.name, { type: o.blob.type || 'application/pdf' })
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: o.title, text: o.text }); log(o.what, o.projectId); return 'shared' }
    catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled' }
  }
  const { save } = await import('./yard'); save(o.blob, o.name); return 'saved'
}

export const canShareNative = () => typeof navigator !== 'undefined' && !!navigator.share
export const shareWord: Record<ShareResult, string> = { shared: 'Shared.', copied: 'Link copied. Paste it into a message.', saved: 'This phone cannot share files here, so the PDF was saved instead.', cancelled: '', failed: 'Could not share or copy. Long-press the link to copy it.' }
