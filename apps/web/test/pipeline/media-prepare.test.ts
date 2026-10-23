import { describe, expect, it, vi } from 'vitest'
import { compressVideo, MediaPrepError, NO_ENCODER_MESSAGE, STILL_TOO_BIG_MESSAGE, targetVideoBitrate } from '../../src/lib/media/compress'
import { JPEG_FAIL_MESSAGE, prepareMediaFile } from '../../src/lib/media/prepare'

const MB = 1024 * 1024
/** File com `size` falso (sem alocar 60 MB no teste). */
function file(name: string, type: string, size: number): File {
  const f = new File(['x'], name, { type })
  Object.defineProperty(f, 'size', { value: size })
  return f
}
const probe = vi.fn(async () => ({ width: 1080, height: 1920, durationSeconds: 30 }))

describe('prepareMediaFile', () => {
  it('JPEG no carrossel passa direto', async () => {
    const toJpeg = vi.fn()
    const r = await prepareMediaFile(file('a.jpg', 'image/jpeg', MB), { platform: 'instagram', format: 'carousel' }, { toJpeg, probe })
    expect(r).toMatchObject({ kind: 'image' })
    expect(toJpeg).not.toHaveBeenCalled()
  })

  it('PNG no carrossel do Instagram vira JPEG; no LinkedIn não', async () => {
    const toJpeg = vi.fn(async () => file('a.jpg', 'image/jpeg', MB))
    const r = await prepareMediaFile(file('a.png', 'image/png', MB), { platform: 'instagram', format: 'carousel' }, { toJpeg, probe })
    expect(toJpeg).toHaveBeenCalledTimes(1)
    expect((r as { file: File }).file.type).toBe('image/jpeg')
    const li = await prepareMediaFile(file('a.png', 'image/png', MB), { platform: 'linkedin', format: 'image' }, { toJpeg, probe })
    expect((li as { file: File }).file.type).toBe('image/png')
    expect(toJpeg).toHaveBeenCalledTimes(1)
  })

  it('vídeo acima de 50 MB é comprimido; de 10 MB não', async () => {
    const compress = vi.fn(async () => file('v.mp4', 'video/mp4', 40 * MB))
    const r = await prepareMediaFile(file('v.mp4', 'video/mp4', 60 * MB), { platform: 'instagram', format: 'reel' }, { compress, probe })
    expect(compress).toHaveBeenCalledWith(expect.any(File), { maxBytes: 52428800 })
    expect((r as { file: File }).file.size).toBe(40 * MB)
    await prepareMediaFile(file('v.mp4', 'video/mp4', 10 * MB), { platform: 'instagram', format: 'reel' }, { compress, probe })
    expect(compress).toHaveBeenCalledTimes(1)
  })

  it('.mov num card do LinkedIn é convertido', async () => {
    const compress = vi.fn(async () => file('v.mp4', 'video/mp4', 9 * MB))
    await prepareMediaFile(file('v.mov', 'video/quicktime', 10 * MB), { platform: 'linkedin', format: 'video' }, { compress, probe })
    expect(compress).toHaveBeenCalledTimes(1)
  })

  it('Review Focus 4: HEIC que não decodifica e vídeo que não comprime', async () => {
    const heic = await prepareMediaFile(
      file('IMG_1.HEIC', 'image/heic', MB),
      { platform: 'instagram', format: 'carousel' },
      { toJpeg: async () => Promise.reject(new Error('decode')), probe },
    )
    expect(heic).toEqual({ error: JPEG_FAIL_MESSAGE })
    const big = await prepareMediaFile(
      file('v.mp4', 'video/mp4', 80 * MB),
      { platform: 'instagram', format: 'reel' },
      { compress: async () => Promise.reject(new MediaPrepError(STILL_TOO_BIG_MESSAGE)), probe },
    )
    expect(big).toEqual({ error: STILL_TOO_BIG_MESSAGE })
  })

  it('confere a regra depois de preparar (reel de 2 s)', async () => {
    const r = await prepareMediaFile(
      file('v.mp4', 'video/mp4', MB),
      { platform: 'instagram', format: 'reel' },
      { probe: async () => ({ width: 1, height: 1, durationSeconds: 2 }) },
    )
    expect(r).toEqual({ error: 'O reel tem de ter de 3 s a 15 min' })
  })
})

describe('compressVideo', () => {
  it('sem WebCodecs dá a mensagem do navegador', async () => {
    expect('VideoEncoder' in globalThis).toBe(false)
    await expect(compressVideo(file('v.mp4', 'video/mp4', 60 * MB), { maxBytes: 50 * MB })).rejects.toThrow(NO_ENCODER_MESSAGE)
  })

  it('bitrate alvo cabe no limite', () => {
    const b = targetVideoBitrate(50 * MB, 60)
    expect(((b + 128_000) * 60) / 8).toBeLessThan(50 * MB)
    expect(targetVideoBitrate(50 * MB, 100_000)).toBe(150_000)
  })
})
