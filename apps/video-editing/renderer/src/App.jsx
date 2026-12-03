import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import Login from './sections/Login'
import Sidebar from './components/Sidebar'
import Content from './sections/Content'
import Editor from './sections/Editor'
import Voice from './sections/Voice'
import Canva from './sections/Canva'
import { Logo } from './components/ui'
import { bus, unwrap } from './lib/util'

export default function App() {
  const [user, setUser] = useState(undefined) // undefined = carregando; null = sem login
  const [bootError, setBootError] = useState(null)
  const [section, setSection] = useState(() => localStorage.getItem('artify:section') || 'content')

  const boot = useCallback(async () => {
    setBootError(null)
    try {
      setUser(await unwrap(window.artify.accountCurrent()))
    } catch (e) {
      setBootError(e.message)
      setUser(null)
    }
  }, [])
  useEffect(() => { boot() }, [boot])

  const go = useCallback((s) => { setSection(s); localStorage.setItem('artify:section', s) }, [])
  useEffect(() => bus.on('go', go), [go])
  useEffect(() => {
    window.artify.onMenu((a) => {
      if (a.startsWith('go:')) go(a.slice(3))
      else if (a === 'voice') { go('voice'); bus.emit('voice:open') }
      else bus.emit(`menu:${a}`)
    })
  }, [go])

  if (user === undefined) {
    return (
      <div className="drag grid h-full place-items-center">
        <div className="flex flex-col items-center gap-5 animate-fade-in">
          <Logo size={40} />
          <Loader2 className="size-5 animate-spin text-text-tertiary" />
        </div>
      </div>
    )
  }
  if (!user) return <Login onLogin={setUser} notice={bootError} />

  return (
    <div className="flex h-full">
      <Sidebar section={section} onSection={go} user={user} onLogout={async () => { await window.artify.logout(); setUser(null) }} />
      <main className="relative min-w-0 flex-1">
        {/* As áreas ficam montadas: o estúdio e a voz não perdem o ponto ao trocar de aba. */}
        <div className="absolute inset-0 flex flex-col" hidden={section !== 'content'}><Content user={user} active={section === 'content'} /></div>
        <div className="absolute inset-0 flex flex-col" hidden={section !== 'editor'}><Editor active={section === 'editor'} /></div>
        <div className="absolute inset-0 flex flex-col" hidden={section !== 'voice'}><Voice active={section === 'voice'} /></div>
        <div className="absolute inset-0 flex flex-col" hidden={section !== 'canva'}><Canva active={section === 'canva'} /></div>
      </main>
    </div>
  )
}
