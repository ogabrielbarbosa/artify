import { createProfileSlot, currentProfile, watchPage } from '../src/content/watch'

/** LinkedIn: só o botão no perfil `/in/<id>` (a rede não mostra quem outra pessoa segue). */
export default defineContentScript({
  matches: ['https://www.linkedin.com/*'],
  main(ctx) {
    const slot = createProfileSlot()
    watchPage(ctx, () => slot(currentProfile()))
  },
})
