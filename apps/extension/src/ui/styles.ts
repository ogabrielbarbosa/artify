// Visual do app web (tema escuro de `apps/web/src/app/globals.css`): mesmas cores, fontes e raios.

/** Tokens do app, com prefixo `--a-` para não colidir com as variáveis do Instagram/LinkedIn. */
const TOKENS = `
  --a-bg: #09090b;
  --a-surface: #111113;
  --a-muted: #18181b;
  --a-accent: #27272a;
  --a-border: #ffffff1a;
  --a-border-strong: #ffffff33;
  --a-input-border: #404040;
  --a-text: #fafafa;
  --a-text-2: #9f9fa9;
  --a-text-3: #71717b;
  --a-brand: #ea643c;
  --a-brand-fg: #1a0904;
  --a-brand-muted: #ea643c1a;
  --a-success: #22c55e;
  --a-error: #ef4444;
  --a-error-muted: #ef44441f;
  --a-display: 'autor-outfit', 'Outfit', ui-sans-serif, system-ui, sans-serif;
  --a-sans: 'autor-roboto', 'Roboto', ui-sans-serif, system-ui, sans-serif;
  --a-shadow: 0 10px 30px -8px rgba(0, 0, 0, 0.55), 0 0 0 1px var(--a-border);
`

const FONTS: [family: string, weight: number, file: string][] = [
  ['autor-outfit', 500, 'outfit-latin-500-normal.woff2'],
  ['autor-outfit', 600, 'outfit-latin-600-normal.woff2'],
  ['autor-roboto', 400, 'roboto-latin-400-normal.woff2'],
  ['autor-roboto', 500, 'roboto-latin-500-normal.woff2'],
]

/** `@font-face` das fontes embutidas (`public/fonts`); `url` monta o endereço (popup: relativo; página: `runtime.getURL`). */
export function fontFaces(url: (file: string) => string): string {
  return FONTS.map(
    ([family, weight, file]) =>
      `@font-face{font-family:'${family}';font-weight:${weight};font-style:normal;font-display:swap;src:url('${url(file)}') format('woff2');}`,
  ).join('\n')
}

const CHECK_ICON =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%231a0904' stroke-width='3.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 6 9 17l-5-5'/%3E%3C/svg%3E\")"

/** Botão flutuante do perfil (dentro do shadow DOM: nem herda nem vaza o CSS da rede). */
export const PROFILE_BUTTON_CSS = `
:host { all: initial; ${TOKENS} }
.wrap { position: fixed; right: 24px; bottom: 24px; z-index: 2147483646; display: flex; flex-direction: column;
  align-items: flex-end; gap: 8px; font-family: var(--a-sans); -webkit-font-smoothing: antialiased; }
.pill { display: flex; align-items: center; gap: 10px; padding: 6px; padding-left: 8px; border-radius: 999px;
  background: var(--a-surface); box-shadow: var(--a-shadow); color: var(--a-text);
  animation: enter .22s cubic-bezier(.2,.8,.2,1); }
.logo { display: flex; flex: none; }
button { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 8px; height: 36px;
  padding: 0 16px; border-radius: 999px; font: 500 14px/1 var(--a-sans); cursor: pointer; white-space: nowrap;
  background: var(--a-text); color: var(--a-bg); transition: background .15s, color .15s; }
button:hover { background: #fafafad9; }
button:focus-visible { outline: 2px solid var(--a-brand); outline-offset: 2px; }
button[data-state="busy"] { background: var(--a-accent); color: var(--a-text-2); cursor: default; }
button[data-state="done"] { background: transparent; color: var(--a-success); cursor: default; padding: 0 6px 0 2px; }
button[data-state="already"] { background: transparent; color: var(--a-text-2); cursor: default; padding: 0 6px 0 2px; }
.icon { display: none; width: 16px; height: 16px; }
button[data-state="done"] .icon, button[data-state="already"] .icon { display: block; }
.spin { display: none; width: 14px; height: 14px; border-radius: 50%; border: 2px solid var(--a-text-3);
  border-top-color: var(--a-text); animation: spin .7s linear infinite; }
button[data-state="busy"] .spin { display: block; }
.link { display: none; margin-right: 10px; font: 400 13px/1 var(--a-sans); color: var(--a-text-2); text-decoration: none; }
.link:hover { color: var(--a-text); text-decoration: underline; }
.pill[data-state="done"] .link { display: block; }
.msg { max-width: 300px; padding: 10px 14px; border-radius: 12px; background: var(--a-surface);
  box-shadow: 0 0 0 1px #ef444440, 0 10px 30px -8px rgba(0,0,0,.55); color: #fca5a5; font: 400 13px/1.4 var(--a-sans); }
.msg:empty { display: none; }
@keyframes spin { to { transform: rotate(360deg); } }
@keyframes enter { from { opacity: 0; transform: translateY(8px) scale(.98); } }
@media (prefers-reduced-motion: reduce) { .pill { animation: none; } .spin { animation-duration: 1.6s; } }
`

/**
 * Barra e caixas do modal Seguindo: ficam no DOM do Instagram (fora de shadow), então os seletores são só
 * dos nossos atributos e o `all: initial` corta o CSS da página.
 */
export const PAGE_CSS = `
[data-autor-bar] { all: initial; ${TOKENS} position: sticky; bottom: 0; z-index: 2; box-sizing: border-box;
  display: flex; align-items: center; gap: 12px; width: 100%; padding: 12px 14px; background: var(--a-surface);
  border-top: 1px solid var(--a-border); color: var(--a-text); font-family: var(--a-sans); -webkit-font-smoothing: antialiased; }
[data-autor-bar] * { box-sizing: border-box; }
[data-autor-bar] .autor-progress { position: absolute; left: 0; top: -1px; height: 2px; width: 0; background: var(--a-brand);
  transition: width .25s ease; }
[data-autor-bar] .autor-logo { display: flex; flex: none; }
[data-autor-bar] .autor-text { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 0; }
[data-autor-bar] .autor-title { font: 600 14px/1.25 var(--a-display); color: var(--a-text); }
[data-autor-bar] .autor-sub { font: 400 12px/1.3 var(--a-sans); color: var(--a-text-2); white-space: nowrap;
  overflow: hidden; text-overflow: ellipsis; }
[data-autor-bar] .autor-sub a { color: var(--a-text-2); text-decoration: underline; cursor: pointer; }
[data-autor-bar] .autor-sub a:hover { color: var(--a-text); }
[data-autor-bar] button { all: unset; box-sizing: border-box; flex: none; display: inline-flex; align-items: center;
  height: 36px; padding: 0 16px; border-radius: 8px; background: var(--a-text); color: var(--a-bg);
  font: 500 14px/1 var(--a-sans); cursor: pointer; transition: background .15s; }
[data-autor-bar] button:hover { background: #fafafad9; }
[data-autor-bar] button:disabled { background: var(--a-accent); color: var(--a-text-3); cursor: default; }
[data-autor-bar] button:focus-visible { outline: 2px solid var(--a-brand); outline-offset: 2px; }
input.autor-check { all: unset; box-sizing: border-box; flex: none; width: 18px; height: 18px; margin: 0 12px 0 0;
  border-radius: 5px; border: 1.5px solid #8e8e93; background: transparent center / 12px no-repeat; cursor: pointer;
  transition: background-color .12s, border-color .12s; }
input.autor-check:hover { border-color: #ea643c; }
input.autor-check:checked { background-color: #ea643c; border-color: #ea643c; background-image: ${CHECK_ICON}; }
input.autor-check:disabled { cursor: default; opacity: .45; }
input.autor-check:focus-visible { outline: 2px solid #ea643c80; outline-offset: 2px; }
`
