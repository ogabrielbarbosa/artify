import { createProfileSlot, currentProfile, onSessionChange, watchPage } from '../src/content/watch'

/** LinkedIn: só o botão no perfil `/in/<id>` (a rede não mostra quem outra pessoa segue). */
export default defineContentScript({
  matches: ['https://www.linkedin.com/*'],
  main(ctx) {
    const slot = createProfileSlot()
    // Extensão recarregada ou atualizada: o botão desta instância sai (a nova monta o dela).
    ctx.onInvalidated(slot.clear)
    onSessionChange(ctx, slot.refresh)
    watchPage(ctx, () => slot.show(currentProfile()))
  },
})
