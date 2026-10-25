'use client'

import { Share, SquarePlus } from 'lucide-react'
import { createContext, useContext, useState, type ReactNode } from 'react'
import { Button, Modal, ModalClose } from '@/components/ui'
import { useInstallPrompt } from '@/lib/use-install-prompt'

type InstallApp = { available: boolean; start: () => void }

const Ctx = createContext<InstallApp>({ available: false, start: () => {} })

/** "Instalar app" no menu da conta: o convite do navegador chega uma vez, então mora aqui, sempre montado. */
export function InstallAppProvider({ children }: { children: ReactNode }) {
  const { mode, install } = useInstallPrompt()
  const [iosHelp, setIosHelp] = useState(false)
  const start = () => (mode === 'ios' ? setIosHelp(true) : void install())
  return (
    <Ctx.Provider value={{ available: mode !== null, start }}>
      {children}
      <Modal
        open={iosHelp}
        onOpenChange={setIosHelp}
        title="Instalar o autor.ai"
        description="No iPhone e no iPad o app entra na Tela de Início pelo Safari."
        footer={
          <ModalClose asChild>
            <Button>Entendi</Button>
          </ModalClose>
        }
      >
        <ol className="flex flex-col gap-3 text-body text-text-primary">
          <li className="flex items-center gap-3">
            <Share aria-hidden className="size-5 shrink-0 text-text-secondary" />
            <span>
              Toque em <strong>Compartilhar</strong> na barra do Safari.
            </span>
          </li>
          <li className="flex items-center gap-3">
            <SquarePlus aria-hidden className="size-5 shrink-0 text-text-secondary" />
            <span>
              Escolha <strong>Adicionar à Tela de Início</strong> e confirme.
            </span>
          </li>
        </ol>
      </Modal>
    </Ctx.Provider>
  )
}

export const useInstallApp = () => useContext(Ctx)
