import { defineConfig } from 'wxt'

/**
 * Chave pública fixa: dá à extensão o id `eldibeblgoimijjibdljehhdgoabfgmm` em dev (descompactada).
 * Na Chrome Web Store, troque pela chave pública que a loja mostra no primeiro envio, e o id passa a ser o dela
 * (atualize `EXTENSION_ORIGINS` na api e `NEXT_PUBLIC_EXTENSION_ID` no web).
 */
const KEY = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAq8y/JisN3BpkXwIfze/yX2oUPUs5iNXquieNBnhKkx/OwtrD7veSl3g3hDzjKjsQFypQRuN5WB8H7Qb5c+KWl6pznmR4vwsS7ta3dj8u+z/bR1FP0scm2md81t6Y/0007wDNpyifopQHZKNSBMQCwuE0clP3AdL8c62pwNwXZKNwlTq5T5206FGrHs47bPzsWcOeRIWZT1SjkL8D/mSgIFZyDRHADJDpQZ185hGnjlSdT0h/0mOJ64VTLhYHRIF8O9SDdH632Ema11992UG3i+vs068H61DVWoHmrPLZ9TudeM19gmxcPhxyrpsS55g5wJN0CJmmxz3marsgL03PaQIDAQAB'

// O WXT só carrega o `.env` no bundle (`import.meta.env`); o manifest é montado aqui, antes disso.
try {
  process.loadEnvFile('.env')
} catch {
  // Sem `.env`: valores do ambiente ou os padrões de dev.
}

const env = (name: string, fallback: string) => (process.env[name] || fallback).replace(/\/+$/, '')
const API_URL = env('WXT_API_URL', 'http://localhost:8787')
const WEB_URL = env('WXT_WEB_URL', 'http://localhost:3100')
const SUPABASE_URL = env('WXT_SUPABASE_URL', 'http://127.0.0.1:55321')
/** Padrão de match do Chrome não leva porta: `http://localhost:3100` vira `http://localhost/*`. */
const match = (url: string) => {
  const u = new URL(url)
  return `${u.protocol}//${u.hostname}/*`
}

export default defineConfig({
  manifest: {
    name: 'autor.ai',
    description: 'Adicione perfis do Instagram e do LinkedIn à sua inspiração no autor.ai.',
    key: KEY,
    permissions: ['storage'],
    host_permissions: [match(API_URL), match(SUPABASE_URL)],
    // Só o app web fala com a extensão (entrega o link de uso único em /extensao/conectar).
    externally_connectable: { matches: [match(WEB_URL)] },
    action: { default_title: 'autor.ai' },
    // As fontes do app (Outfit e Roboto) usadas no botão e na barra dentro das redes.
    web_accessible_resources: [
      { resources: ['fonts/*.woff2'], matches: ['https://www.instagram.com/*', 'https://www.linkedin.com/*'] },
    ],
  },
})
