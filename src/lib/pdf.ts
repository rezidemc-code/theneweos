// Turn on-screen A4 sections into a PDF in the browser. Each element becomes one or more A4 pages.
export async function sectionsToPdf(els: HTMLElement[]): Promise<Blob> {
  const [{ jsPDF }, h2c] = await Promise.all([import('jspdf'), import('html2canvas-pro')])
  const html2canvas = h2c.default
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  const W = 210, H = 297, M = 10
  let first = true
  for (const el of els) {
    const canvas = await html2canvas(el, { scale: 2, backgroundColor: '#ffffff', useCORS: true })
    const imgW = W - M * 2
    const pageHpx = Math.floor(canvas.width * (H - M * 2) / imgW)
    for (let y = 0; y < canvas.height; y += pageHpx) {
      const slice = document.createElement('canvas')
      slice.width = canvas.width; slice.height = Math.min(pageHpx, canvas.height - y)
      slice.getContext('2d')!.drawImage(canvas, 0, y, canvas.width, slice.height, 0, 0, canvas.width, slice.height)
      if (!first) pdf.addPage()
      first = false
      pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', M, M, imgW, slice.height * imgW / canvas.width)
    }
  }
  return pdf.output('blob')
}
