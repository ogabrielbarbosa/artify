import type { Metadata } from 'next'
import { Outfit, Roboto, Roboto_Mono } from 'next/font/google'
import type { ReactNode } from 'react'
import './globals.css'

// Outfit é fonte variável: sem `weight` vem a faixa toda (com `weight` explícito o Turbopack do Next 16.4 quebra).
const outfit = Outfit({ subsets: ['latin'], variable: '--font-outfit', display: 'swap' })
const roboto = Roboto({ subsets: ['latin'], weight: ['400', '500', '700'], variable: '--font-roboto', display: 'swap' })
const robotoMono = Roboto_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-roboto-mono', display: 'swap' })

export const metadata: Metadata = {
  title: 'autor.ai',
  description: 'Organize a criação de conteúdo com os seus posts, os dos perfis que te inspiram e a pesquisa do dia.',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" className={`dark ${outfit.variable} ${roboto.variable} ${robotoMono.variable}`}>
      <body>{children}</body>
    </html>
  )
}
