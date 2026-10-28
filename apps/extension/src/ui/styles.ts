/** CSS do botão flutuante (dentro do shadow DOM: nem herda nem vaza o CSS da rede). */
export const PROFILE_BUTTON_CSS = `
:host { all: initial; }
.wrap { position: fixed; right: 20px; bottom: 20px; z-index: 2147483646; display: flex; flex-direction: column;
  align-items: flex-end; gap: 6px; font: 500 14px/1.3 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
button { all: unset; cursor: pointer; padding: 10px 16px; border-radius: 999px; background: #111; color: #fff;
  box-shadow: 0 4px 16px rgba(0,0,0,.18); }
button:hover:not(:disabled) { background: #333; }
button:disabled { cursor: default; background: #e8e8e8; color: #555; }
.msg { max-width: 260px; padding: 6px 10px; border-radius: 8px; background: #fff3f3; color: #a11; font-size: 12px; }
.msg:empty { display: none; }
`

/** Estilos inline da caixa e da barra do modal Seguindo (ficam no DOM do Instagram). */
export const CHECKBOX_STYLE = 'width:18px;height:18px;margin:0 10px 0 0;flex:none;cursor:pointer;accent-color:#111;'
export const BAR_STYLE = [
  'position:sticky',
  'bottom:0',
  'display:flex',
  'align-items:center',
  'justify-content:space-between',
  'gap:8px',
  'padding:10px 16px',
  'background:#fff',
  'border-top:1px solid #dbdbdb',
  "font:500 14px/1.3 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif",
  'color:#111',
  'z-index:1',
].join(';')
export const BAR_BUTTON_STYLE =
  'border:0;border-radius:8px;padding:8px 14px;background:#111;color:#fff;font:inherit;cursor:pointer;'
