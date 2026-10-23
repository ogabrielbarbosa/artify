import sharp from 'sharp'

// Máquina de 1 GB que também roda os workers: uma thread do libvips e sem cache.
sharp.concurrency(1)
sharp.cache(false)

/** SVG do satori → JPEG 1080×1350, sRGB, quality 90, mozjpeg, chroma 4:4:4. */
export async function svgToJpeg(svg: string): Promise<Uint8Array> {
  const out = await sharp(Buffer.from(svg), { density: 72 })
    .resize(1080, 1350, { fit: 'fill' })
    .flatten({ background: '#ffffff' })
    .toColorspace('srgb')
    .jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: '4:4:4' })
    .withMetadata({ icc: 'srgb' })
    .toBuffer()
  return new Uint8Array(out)
}

/** Foto de perfil (qualquer formato que o sharp lê) → PNG 192×192; não é imagem → `null`. */
export async function avatarToPng(bytes: Uint8Array): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await sharp(bytes).resize(192, 192, { fit: 'cover' }).png().toBuffer())
  } catch {
    return null
  }
}
