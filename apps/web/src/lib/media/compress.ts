/**
 * Compressão de vídeo no navegador, antes do upload (o Supabase Free limita o
 * arquivo a 50 MB e o servidor não tem ffmpeg).
 *
 * Biblioteca: **mediabunny** (MPL-2.0, sucessora do mp4-muxer/webm-muxer, sem
 * dependências, sobre WebCodecs com aceleração de hardware; a API `Conversion`
 * transcodifica para MP4 H.264 + AAC com bitrate e resolução alvo). Descartadas:
 * ffmpeg.wasm (~30 MB de wasm, lento em single-thread e exige COOP/COEP para
 * threads, o que quebraria o embed do Supabase Auth) e MediaRecorder (sai WebM
 * no Chrome, que a Meta não aceita).
 *
 * Carregada sob demanda (`import()`), para não pesar no bundle de quem não sobe vídeo.
 */
export class MediaPrepError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MediaPrepError'
  }
}

export const NO_ENCODER_MESSAGE = 'Seu navegador não comprime vídeo; use o Chrome ou envie um arquivo de até 50 MB'
export const STILL_TOO_BIG_MESSAGE = 'Mesmo comprimido o vídeo passou de 50 MB; corte o vídeo e tente de novo'

const AUDIO_BITRATE = 128_000
const MAX_SIDE = 1920
/** Margem para o contêiner e a variação do encoder. */
const SIZE_MARGIN = 0.9

/** Bitrate de vídeo que cabe em `maxBytes` com o áudio de 128 kbps. */
export function targetVideoBitrate(maxBytes: number, durationSeconds: number): number {
  return Math.max(150_000, Math.floor((maxBytes * SIZE_MARGIN * 8) / durationSeconds - AUDIO_BITRATE))
}

export async function compressVideo(
  file: File,
  opts: { maxBytes: number; onProgress?: (p: number) => void },
): Promise<File> {
  if (typeof globalThis.VideoEncoder === 'undefined') throw new MediaPrepError(NO_ENCODER_MESSAGE)
  const mb = await import('mediabunny')
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS })
  const duration = await input.computeDuration()
  if (!duration || !Number.isFinite(duration)) throw new MediaPrepError('Não deu para ler a duração do vídeo')
  const track = await input.getPrimaryVideoTrack()
  if (!track) throw new MediaPrepError('O arquivo não tem vídeo')
  const landscape = track.displayWidth >= track.displayHeight
  const tooLarge = Math.max(track.displayWidth, track.displayHeight) > MAX_SIDE
  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() })
  const bitrate = targetVideoBitrate(opts.maxBytes, duration)
  const conversion = await mb.Conversion.init({
    input,
    output,
    video: {
      codec: 'avc',
      quality: new mb.Quality({ bitrate, bitrateMode: 'constant' }),
      ...(tooLarge ? (landscape ? { width: MAX_SIDE } : { height: MAX_SIDE }) : {}),
    },
    audio: { codec: 'aac', quality: new mb.Quality({ bitrate: AUDIO_BITRATE }) },
  })
  if (!conversion.isValid) throw new MediaPrepError(NO_ENCODER_MESSAGE)
  if (opts.onProgress) conversion.onProgress = (p) => opts.onProgress!(p)
  await conversion.execute()
  const buffer = output.target.buffer
  if (!buffer) throw new MediaPrepError('A compressão falhou; tente de novo')
  if (buffer.byteLength > opts.maxBytes) throw new MediaPrepError(STILL_TOO_BIG_MESSAGE)
  const name = file.name.replace(/\.[^.]+$/, '') + '.mp4'
  return new File([buffer], name, { type: 'video/mp4' })
}
