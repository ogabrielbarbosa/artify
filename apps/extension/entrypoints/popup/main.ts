import { browser } from 'wxt/browser'
import { WEB_URL } from '../../src/config'
import { pageProfile } from '../../src/lib/detect'
import type { FollowingResult, Msg, PageInfo } from '../../src/lib/messages'
import { mountPopup } from '../../src/popup/view'
import { fontFaces } from '../../src/ui/styles'

const fonts = document.createElement('style')
fonts.textContent = fontFaces((file) => `/fonts/${file}`)
document.head.append(fonts)

const [tab] = await browser.tabs.query({ active: true, currentWindow: true })

void mountPopup(document.getElementById('app')!, {
  send: (m: Msg) => browser.runtime.sendMessage(m) as Promise<unknown>,
  page: {
    // Fora de um perfil nem pergunta à aba; num perfil sem content script (aba aberta antes de instalar), lança.
    info: async () => {
      if (!tab?.id || !tab.url || !pageProfile(tab.url)) return null
      return (await browser.tabs.sendMessage(tab.id, { type: 'page:info' })) as PageInfo | null
    },
    following: async (maxId) => {
      try {
        return (await browser.tabs.sendMessage(tab!.id!, { type: 'page:following', maxId })) as FollowingResult
      } catch {
        return { error: 'failed' }
      }
    },
  },
  openApp: () => void browser.tabs.create({ url: `${WEB_URL}/conexoes/inspiracao` }),
})
