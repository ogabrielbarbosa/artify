'use client'

import { useEffect, useRef, useState } from 'react'

const REVEAL = '[data-reveal], [data-reveal-stagger], [data-bars]'

/**
 * Liga o "aparecer ao rolar" da landing: marca o <html> com `.reveal-ready` (o CSS só esconde a partir
 * daí) e põe `data-shown` em cada `[data-reveal]`/`[data-reveal-stagger]`/`[data-bars]` quando ele
 * entra na tela. Uma vez só por elemento.
 */
export function ScrollReveal() {
  useEffect(() => {
    const root = document.documentElement
    if (!('IntersectionObserver' in window)) return
    const pending = new Set(document.querySelectorAll<HTMLElement>(REVEAL))
    const show = (el: Element) => {
      el.setAttribute('data-shown', '')
      pending.delete(el as HTMLElement)
      io.unobserve(el)
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting || e.boundingClientRect.bottom <= 0) show(e.target)
      },
      // Margem fixa, não em %: o rodapé, colado no fim da página, nunca entraria numa faixa de 12%.
      { rootMargin: '0px 0px -40px 0px' },
    )
    // O observador não avisa quem pulou direto de abaixo para acima da tela (âncora, rolagem rápida):
    // na rolagem, quem já ficou para trás aparece também, senão estaria invisível ao voltar.
    let raf = 0
    const onScroll = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        for (const el of pending) if (el.getBoundingClientRect().bottom <= 0) show(el)
      })
    }
    root.classList.add('reveal-ready')
    pending.forEach((el) => io.observe(el))
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      io.disconnect()
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', onScroll)
      root.classList.remove('reveal-ready')
    }
  }, [])
  return null
}

/**
 * Número que conta de 0 até `to` quando entra na tela (vírgula decimal, como no pt-BR). Sem JS ou com
 * movimento reduzido, mostra o valor final direto.
 */
export function CountUp({ to, decimals = 0, prefix = '', suffix = '', duration = 1600 }: {
  to: number
  decimals?: number
  prefix?: string
  suffix?: string
  duration?: number
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const [value, setValue] = useState(to)

  useEffect(() => {
    const el = ref.current
    if (!el || !('IntersectionObserver' in window)) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // Zera no próximo quadro (setState síncrono no efeito dispara render em cascata).
    let raf = requestAnimationFrame(() => setValue(0))
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return
        io.disconnect()
        const start = performance.now()
        const tick = (now: number) => {
          const t = Math.min(1, (now - start) / duration)
          setValue(to * (1 - Math.pow(1 - t, 4)))
          if (t < 1) raf = requestAnimationFrame(tick)
        }
        raf = requestAnimationFrame(tick)
      },
      { threshold: 0.4 },
    )
    io.observe(el)
    return () => {
      io.disconnect()
      cancelAnimationFrame(raf)
    }
  }, [to, duration])

  return (
    <span ref={ref} className="tabular-nums">
      {prefix}
      {value.toFixed(decimals).replace('.', ',')}
      {suffix}
    </span>
  )
}
