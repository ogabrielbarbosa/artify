import { notFound } from 'next/navigation'
import { Showcase } from './showcase'

/** Vitrine das primitivas (DS / Components). Só existe em desenvolvimento. */
export default function UiShowcasePage() {
  if (process.env.NODE_ENV === 'production') notFound()
  return <Showcase />
}
