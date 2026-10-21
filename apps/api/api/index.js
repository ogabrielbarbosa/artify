// Função da Vercel: todo caminho chega aqui pelo rewrite do vercel.json e vai
// para o app Hono compilado em dist/vercel.js (o build roda antes).
import app from '../dist/vercel.js'

const handle = (request) => app.fetch(request)

export const GET = handle
export const POST = handle
export const PUT = handle
export const PATCH = handle
export const DELETE = handle
export const OPTIONS = handle
export const HEAD = handle
