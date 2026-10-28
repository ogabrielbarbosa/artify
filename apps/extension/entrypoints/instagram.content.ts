import { createProfileSlot, currentProfile, onSessionChange, send, watchPage } from '../src/content/watch'
import { isFollowingUrl } from '../src/lib/detect'
import { findFollowingDialog } from '../src/lib/following'
import { mountFollowingPicker } from '../src/ui/following-picker'

type Picker = Awaited<ReturnType<typeof mountFollowingPicker>>

/** Instagram: botão no perfil e, com o modal Seguindo aberto, a seleção em lote. */
export default defineContentScript({
  matches: ['https://www.instagram.com/*'],
  main(ctx) {
    const slot = createProfileSlot()
    let picker: { dialog: Element; ui: Promise<Picker> } | null = null

    const syncPicker = () => {
      const profile = currentProfile()
      const dialog = profile && isFollowingUrl(location.href) ? findFollowingDialog(document) : null
      if (picker && picker.dialog === dialog && dialog?.isConnected) {
        void picker.ui.then((p) => p.refresh())
        return
      }
      if (picker) void picker.ui.then((p) => p.destroy())
      picker = dialog && profile ? { dialog, ui: mountFollowingPicker(dialog, profile.handle, send) } : null
    }

    // Extensão recarregada ou atualizada: botão e barra desta instância saem (a nova monta os dela).
    ctx.onInvalidated(() => {
      slot.clear()
      if (picker) void picker.ui.then((p) => p.destroy())
      picker = null
    })
    onSessionChange(ctx, () => {
      slot.refresh()
      if (picker) void picker.ui.then((p) => p.recheck())
    })
    watchPage(ctx, () => {
      slot.show(currentProfile())
      syncPicker()
    })
  },
})
