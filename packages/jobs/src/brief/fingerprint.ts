import { createHash } from 'node:crypto'
import type { BriefPost } from './aggregate.js'

/**
 * Impressão digital dos posts que geram o brief: `post_id:outlier(2 casas):model`,
 * em ordem de `post_id`. Igual à do último brief automático = nada mudou.
 */
export function briefFingerprint(posts: BriefPost[]): string {
  const lines = [...posts]
    .sort((a, b) => a.postId.localeCompare(b.postId))
    .map((p) => `${p.postId}:${p.outlierScore.toFixed(2)}:${p.model}`)
  return createHash('sha256').update(lines.join('\n')).digest('hex')
}
