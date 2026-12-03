"""Aperta o espaçamento de um TTF estático: cada glifo anda `track/2` para a esquerda e o avanço
perde `track` (unidades do em). Uso: python tighten-font.py <entrada.ttf> <saida.ttf> <track>
(negativo aperta). Precisa do fontTools. Ver fonts/README.md (Archivo Expanded)."""
import sys
from fontTools.ttLib import TTFont
src, dst, track = sys.argv[1], sys.argv[2], int(sys.argv[3])  # track em unidades (negativo aperta)
f = TTFont(src)
upm = f['head'].unitsPerEm
glyf = f['glyf']; hmtx = f['hmtx']
half = track // 2
for name in f.getGlyphOrder():
    adv, lsb = hmtx[name]
    if adv == 0: continue
    g = glyf[name]
    if g.numberOfContours != 0:
        if g.isComposite():
            pass  # os componentes já andaram junto com os glifos base
        else:
            coords = g.coordinates
            for i in range(len(coords)): coords[i] = (coords[i][0] + half, coords[i][1])
        g.recalcBounds(glyf)
        hmtx[name] = (adv + track, g.xMin if hasattr(g, 'xMin') else lsb + half)
    else:
        hmtx[name] = (adv + track, lsb)
f.save(dst)
