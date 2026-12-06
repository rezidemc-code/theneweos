import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './styles.css'
import App from './App'

// S17: offline shell. A new version waits until the person taps Reload, so nobody loses a form mid-way.
export const updateSW = registerSW({
  onNeedRefresh() { dispatchEvent(new CustomEvent('eos-update-ready')) },
})
// A push tapped while EOS is open
navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.type === 'open') location.hash = e.data.href.replace(/^\/?#/, '') })

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
