import { PDFDocument } from 'pdf-lib'

/** Documento do LinkedIn: os JPEGs dos slides, uma página de 1080×1350 pt cada. */
export async function jpegsToPdf(jpegs: Uint8Array[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (const bytes of jpegs) {
    const img = await doc.embedJpg(bytes)
    const page = doc.addPage([1080, 1350])
    page.drawImage(img, { x: 0, y: 0, width: 1080, height: 1350 })
  }
  return doc.save()
}
