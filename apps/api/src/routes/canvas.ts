import {
  applyCanvasOps,
  completeCanvasExport,
  createCanvas,
  deleteCanvasStyle,
  enableCanvas,
  getCanvas,
  listCanvasStyles,
  saveCanvasStyle,
  startCanvasExport,
  type ActionDeps,
} from '@repo/core'
import { Hono } from 'hono'
import { z } from 'zod'
import type { AppEnv } from '../app.js'
import { invalidBody, readBody } from '../http.js'

/**
 * Canva (app de desktop): o carrossel de elementos soltos. O core valida estilos, proporções e
 * operações (`invalid_canvas`); aqui só o formato do corpo. Montado em `/v1`.
 */
const CreateBody = z.object({
  style: z.string().max(64).optional(),
  ratio: z.enum(['1:1', '4:5', '3:4', '9:16']).optional(),
  replace: z.boolean().optional(),
})
const OpsBody = z.object({ ops: z.array(z.unknown()).max(200), baseRev: z.number().int().nonnegative().optional() })
const ExportBody = z.object({ hash: z.string().min(1).max(64), count: z.number().int().nonnegative() })
const StyleBody = z.object({ name: z.string(), fromCardId: z.string() })

export function canvasRoutes(deps: ActionDeps) {
  return new Hono<AppEnv>()
    .get('/pipeline/:id/canvas', async (c) => c.json(await getCanvas(deps, c.get('ctx'), c.req.param('id'))))
    .post('/pipeline/:id/canvas', async (c) => {
      const body = await readBody(c, CreateBody)
      if (!body) return invalidBody(c)
      return c.json(await createCanvas(deps, c.get('ctx'), { cardId: c.req.param('id'), ...body }), 201)
    })
    .patch('/pipeline/:id/canvas', async (c) => {
      const body = await readBody(c, OpsBody)
      if (!body) return invalidBody(c)
      // As operações são validadas pelo core (`applyOps` + `parseCanvas`).
      return c.json(await applyCanvasOps(deps, c.get('ctx'), { cardId: c.req.param('id'), ops: body.ops as never, baseRev: body.baseRev }))
    })
    .post('/pipeline/:id/canvas/export/start', async (c) => {
      await startCanvasExport(deps, c.get('ctx'), { cardId: c.req.param('id') })
      return c.body(null, 204)
    })
    .post('/pipeline/:id/canvas/export', async (c) => {
      const body = await readBody(c, ExportBody)
      if (!body) return invalidBody(c)
      return c.json(await completeCanvasExport(deps, c.get('ctx'), { cardId: c.req.param('id'), ...body }))
    })
    .get('/canvas-styles', async (c) => c.json({ styles: await listCanvasStyles(deps, c.get('ctx')) }))
    .post('/canvas-styles', async (c) => {
      const body = await readBody(c, StyleBody)
      if (!body) return invalidBody(c)
      return c.json(await saveCanvasStyle(deps, c.get('ctx'), body), 201)
    })
    .delete('/canvas-styles/:id', async (c) => {
      await deleteCanvasStyle(deps, c.get('ctx'), c.req.param('id'))
      return c.body(null, 204)
    })
    .post('/canvas/enable', async (c) => {
      await enableCanvas(deps, c.get('ctx'))
      return c.body(null, 204)
    })
}
