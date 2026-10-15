/** Navegação para fora do app (ex.: o `redirect_uri` do cliente OAuth): sai do roteador do Next. */
export function navigateTo(url: string): void {
  window.location.assign(url)
}
