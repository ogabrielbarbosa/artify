// Sincronia do Canva: a edição da pessoa aparece na hora (otimista) e vai ao servidor em lote, um envio
// por vez. Quando o assistente escreve, o doc novo do servidor chega e as edições ainda não enviadas
// são reaplicadas por cima (rebase local). Última escrita vence por campo.

/** Aplica operação por operação, pulando a que não serve mais (ex.: página que o outro apagou). */
function replay(applyOps, base, ops) {
  let doc = base
  for (const op of ops) {
    try {
      doc = applyOps(doc, [op])
    } catch {
      /* operação perdida: o alvo sumiu ou ficou inválido */
    }
  }
  return doc
}

/** Erro de regra (4xx): reenviar não adianta. */
const isRejection = (e) => !!e && Number.isInteger(e.status) && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429

export function createSync({ initial, applyOps, send, onChange, onStatus = () => {}, onReject = () => {}, debounce = 400, retryMs = 2000 }) {
  let server = initial
  let pending = []
  let inflight = null
  let laterRemote = null // doc remoto que chegou durante um envio
  let local = initial
  let timer = null
  let disposed = false

  const show = (meta) => onChange(local, meta || {})
  const schedule = (ms) => {
    if (disposed) return
    clearTimeout(timer)
    timer = setTimeout(flush, ms)
  }

  async function flush() {
    if (disposed || inflight || !pending.length) return
    inflight = pending
    pending = []
    onStatus('saving')
    try {
      const r = await send(inflight, server.rev)
      let next = r.doc
      if (laterRemote && laterRemote.rev > next.rev) next = laterRemote
      laterRemote = null
      server = next
      inflight = null
      local = replay(applyOps, server, pending)
      show({ saved: true })
      onStatus(pending.length ? 'saving' : 'saved')
      if (pending.length) schedule(0)
    } catch (e) {
      if (isRejection(e)) {
        // O servidor recusou o lote (ex.: passou do limite, ou o card foi agendado): ele sai, e o que a pessoa
        // fez depois segue sendo enviado. O app busca o doc do servidor (`onReject`) para alinhar a tela.
        inflight = null
        local = replay(applyOps, server, pending)
        show({ rejected: true })
        onStatus(pending.length ? 'saving' : 'saved')
        onReject(e)
        if (pending.length) schedule(0)
        return
      }
      pending = [...inflight, ...pending]
      inflight = null
      onStatus('offline', e)
      schedule(retryMs)
    }
  }

  return {
    /** Edição da pessoa: aparece agora e vai ao servidor depois do `debounce`. */
    apply(ops) {
      if (!ops || !ops.length) return local
      pending.push(...ops)
      local = replay(applyOps, local, ops)
      show({ local: true })
      schedule(debounce)
      return local
    },
    /** Doc do servidor depois de uma escrita de outro (o assistente). */
    remote(doc) {
      if (!doc || doc.rev <= server.rev) return
      if (inflight) {
        if (!laterRemote || doc.rev > laterRemote.rev) laterRemote = doc
        return
      }
      server = doc
      local = replay(applyOps, server, pending)
      show({ remote: true })
    },
    /** Doc do servidor depois de uma recusa (mesmo com `rev` igual): troca a base e reaplica o pendente. */
    reset(doc) {
      if (!doc || inflight) return
      server = doc
      local = replay(applyOps, server, pending)
      show({ remote: true })
    },
    get doc() {
      return local
    },
    get busy() {
      return !!inflight || pending.length > 0
    },
    flushNow: () => flush(),
    dispose() {
      disposed = true
      clearTimeout(timer)
    },
  }
}
