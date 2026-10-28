import { browser } from 'wxt/browser'
import { createPageHandler } from '../src/content/page-handlers'
import { fetchFollowing, fetchIgProfile } from '../src/lib/instagram'
import type { PageMsg } from '../src/lib/messages'

/**
 * Não desenha nada na página: só responde ao popup com o perfil aberto e, no Instagram, a lista de quem ele
 * segue (a API web do Instagram precisa da mesma origem e do login da pessoa, que só a aba tem).
 */
export default defineContentScript({
  matches: ['https://www.instagram.com/*', 'https://www.linkedin.com/*'],
  main() {
    const igFetch = (url: string, init?: RequestInit) => fetch(url, init)
    const handle = createPageHandler({
      url: () => location.href,
      doc: () => document,
      ig: {
        profile: (h) => fetchIgProfile(h, igFetch),
        following: (id, maxId) => fetchFollowing(id, maxId, igFetch),
      },
    })
    browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      const m = msg as PageMsg
      if (m?.type !== 'page:info' && m?.type !== 'page:following') return false
      void handle(m).then(sendResponse)
      return true
    })
  },
})
