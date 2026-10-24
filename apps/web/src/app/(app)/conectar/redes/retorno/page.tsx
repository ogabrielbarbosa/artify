import type { Metadata } from 'next'
import ConexoesRetornoPage from '../../../conexoes/retorno/page'

/**
 * F — volta antiga do OAuth: a api de antes do F ainda manda para cá. Fica um
 * ciclo (sai no passo 5 do rollout). Página, não redirect: o 307 do Next não
 * leva o `no-referrer` e a URL traz o `code`.
 */
export const metadata: Metadata = { referrer: 'no-referrer' }
export default ConexoesRetornoPage
