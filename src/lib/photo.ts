import { useEffect, useState } from 'react'
import { supabase } from './supabase'

// Field photos: shrink on the phone, then upload two at a time with retries.
// Phone cameras give 3 to 6 MB per photo; at 2000 px on the long edge a defect
// is still clear and the upload is a few hundred KB.

const LONG_EDGE = 2000
const QUALITY = 0.85

export async function shrinkPhoto(f: File): Promise<File> {
  if (!f.type.startsWith('image/') || f.type === 'image/gif' || f.type === 'image/svg+xml' || f.size < 400_000) return f
  try {
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' })
    const k = Math.min(1, LONG_EDGE / Math.max(bmp.width, bmp.height))
    const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k)
    const c = document.createElement('canvas'); c.width = w; c.height = h
    c.getContext('2d')!.drawImage(bmp, 0, 0, w, h); bmp.close()
    const blob = await new Promise<Blob | null>(r => c.toBlob(r, 'image/jpeg', QUALITY))
    if (!blob || blob.size >= f.size) return f
    // Keep the time the photo was taken (file time) on the smaller copy
    return new File([blob], f.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg', lastModified: f.lastModified })
  } catch { return f }
}

// One shared progress line the whole app can show
type Prog = { done: number; total: number; retrying: boolean } | null
let prog: Prog = null
const subs = new Set<(p: Prog) => void>()
const emit = (p: Prog) => { prog = p; subs.forEach(s => s(p)) }
export function useUploadProgress() {
  const [p, setP] = useState<Prog>(prog)
  useEffect(() => { subs.add(setP); return () => { subs.delete(setP) } }, [])
  return p
}

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

// Upload each file to its path; returns the paths in the same order
export async function uploadAll(files: File[], pathFor: (f: File, i: number) => string, opts: { photos?: boolean } = {}) {
  const out: string[] = new Array(files.length)
  let done = 0, next = 0
  if (files.length) emit({ done: 0, total: files.length, retrying: false })
  const one = async (i: number) => {
    const f = opts.photos ? await shrinkPhoto(files[i]) : files[i]
    const path = pathFor(f, i)
    for (let attempt = 0; ; attempt++) {
      const r = await supabase.storage.from('project-files').upload(path, f, { contentType: f.type || undefined })
      // A retry after a lost reply can find the file already there: that is a success
      if (!r.error || (attempt > 0 && /exists|duplicate/i.test(r.error.message))) break
      if (attempt >= 2) throw new Error(`Upload failed for ${files[i].name}: ${r.error.message}`)
      emit({ done, total: files.length, retrying: true }); await wait(1500 * (attempt + 1))
    }
    out[i] = path; done++; emit({ done, total: files.length, retrying: false })
  }
  try {
    await Promise.all([0, 1].map(async () => { while (next < files.length) await one(next++) }))
  } finally { setTimeout(() => emit(null), 800) }
  return out
}

export const extOf = (f: File) => (f.name.split('.').pop() || 'jpg').replace(/[^\w]/g, '').toLowerCase()
