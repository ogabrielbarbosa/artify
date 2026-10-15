import { extendTailwindMerge } from 'tailwind-merge'

/** tailwind-merge conhecendo a escala do `@theme` (sem isso `text-caption` seria lido como cor e engoliria `text-text-secondary`). */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['display', 'h1', 'h2', 'h3', 'section', 'kpi', 'body-lg', 'body', 'sm', 'caption', 'micro', 'overline'],
      radius: ['xs', 'sm', 'md', 'lg', 'pill'],
      shadow: ['raised', 'overlay', 'job', 'focus'],
    },
  },
})

export function cn(...classes: Array<string | false | null | undefined>): string {
  return twMerge(classes.filter(Boolean).join(' '))
}
