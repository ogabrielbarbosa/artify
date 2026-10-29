import { extractText } from 'unpdf'

/** Texto de todas as páginas do PDF (camada de texto; PDF escaneado volta quase vazio). */
export async function extractPdfText(bytes: Uint8Array): Promise<{ text: string; pages: number }> {
  // O pdf.js transfere o buffer: a cópia mantém o array de quem chamou utilizável.
  const { totalPages, text } = await extractText(new Uint8Array(bytes), { mergePages: true })
  return { text: text.replace(/[ \t]+/g, ' ').trim(), pages: totalPages }
}
