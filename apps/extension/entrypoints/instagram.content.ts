import { createProfileSlot, currentProfile, send, watchPage } from '../src/content/watch'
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

    watchPage(ctx, () => {
      slot(currentProfile())
      syncPicker()
    })
  },
})
