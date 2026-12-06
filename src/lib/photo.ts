import { useEffect, useState } from 'react'
import { supabase } from './supabase'

// Field photos: shrink on the phone, then upload two at a time with retries.
// Phone cameras give 3 to 6 MB per photo. The old EOS ran out of its download limit on photos
// (AV, 6 Dec 2026), so: 1600 px on the long edge (a defect is still clear, about 200 to 400 KB),
// at most MAX_PHOTOS a record, never loaded in lists, and kept on the phone once opened.

const LONG_EDGE = 1600
const QUALITY = 0.8
export const MAX_PHOTOS = 10

// Adds new picks to a record's photos, up to MAX_PHOTOS. Returns the list and a note if some were left off.
export function capPhotos(have: File[], picked: File[]): [File[], string | null] {
  const room = Math.max(0, MAX_PHOTOS - have.length)
  const out = [...have, ...picked.slice(0, room)]
  return [out, picked.length > room ? `Up to ${MAX_PHOTOS} photos a record. ${picked.length - room} left off: pick the clearest.` : null]
}

// Opens a stored photo. The first open downloads it once; after that it comes from this phone.
const PHOTO_CACHE = 'eos-photos-v1'
export async function openStoredPhoto(path: string) {
  const w = window.open('', '_blank')
  const key = new Request(`/eos-photo/${encodeURIComponent(path)}`)
  let blob: Blob | null = null
  try {
    const c = 'caches' in window ? await caches.open(PHOTO_CACHE) : null
    const hit = c ? await c.match(key) : undefined
    if (hit) blob = await hit.blob()
    else {
      const r = await supabase.storage.from('project-files').download(path)
      if (r.error || !r.data) throw new Error(r.error?.message ?? 'Could not open the photo')
      blob = r.data
      if (c) {
        await c.put(key, new Response(blob, { headers: { 'content-type': blob.type || 'image/jpeg' } }))
        const keys = await c.keys(); for (const k of keys.slice(0, Math.max(0, keys.length - 300))) await c.delete(k) // keep the latest 300
      }
    }
  } catch (e) {
    const msg = `Could not open the photo: ${e instanceof Error ? e.message : String(e)}. ${navigator.onLine ? 'Try again.' : 'No signal, and this photo is not on this phone yet.'}`
    if (w) { w.document.title = 'Photo'; w.document.body.style.font = '16px system-ui'; w.document.body.textContent = msg } else alert(msg)
    return
  }
  const url = URL.createObjectURL(blob!)
  if (w) w.location.href = url; else window.location.href = url
}

export async function shrinkPhoto(f: File): Promise<File> {
  if (!f.type.startsWith('image/') || f.type === 'image/gif' || f.type === 'image/svg+xml' || f.size < 250_000) return f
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
