"""Lê o visual de um carrossel (ou de uma imagem só) e escreve a receita que o Lujan Resolve usa em Carousels:
cores, letras, onde fica cada coisa em cada tipo de slide e o ritmo entre eles. As palavras da referência não são guardadas.
Uso: ler_carrossel.py <saida.json> <slide1> <slide2> …   (imprime de 0 a 1 conforme anda)"""
import json, os, re, subprocess, sys, tempfile
import numpy as np
from scipy import ndimage

BIN = os.path.expanduser("~/.edicao/bin/textos_foto")
FONTES = {"HelveticaNeue": "Helvetica Neue", "AvenirNext": "Avenir Next", "Futura": "Futura", "Impact": "Impact", "Arial-Black": "Arial Black", "DINCondensed": "DIN Condensed", "TimesNewRoman": "Times New Roman",
          "Georgia": "Georgia", "Didot": "Didot", "BodoniSvtyTwo": "Bodoni 72", "Baskerville": "Baskerville", "AmericanTypewriter": "American Typewriter", "Menlo": "Menlo", "CourierNew": "Menlo", "MarkerFelt": "Marker Felt", "SnellRoundhand": "Marker Felt", "Rockwell": "Rockwell"}
SERIFA = {"Times New Roman", "Georgia", "Didot", "Bodoni 72", "Baskerville", "American Typewriter", "Rockwell"}
hexa = lambda c: "#%02x%02x%02x" % tuple(int(round(min(255, max(0, v)))) for v in c)
rgb = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float)
luz = lambda c: float(np.dot(c, (.2126, .7152, .0722)))
mediana = lambda v, padrao=None: float(np.median(v)) if len(v) else padrao

def fonte(ps):
    familia = next((n for k, n in FONTES.items() if ps.startswith(k)), "Helvetica Neue")
    peso = 300 if "Light" in ps else 800 if "Heavy" in ps else 900 if "Black" in ps else 600 if re.search("Demi|Semi", ps) else 500 if "Medium" in ps else 700 if re.search("Bold|Condensed", ps) else 400
    return familia, peso, "Ita" in ps or "Snell" in ps

def abrir(arquivo, pasta, n):
    """A imagem em 1080 de largura: como pontos (numa cópia de 270) e como um vídeo de um quadro, que é o que o leitor de textos abre."""
    filme = os.path.join(pasta, f"{n}.mp4")
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", arquivo, "-frames:v", "1", "-vf", "scale=1080:-2:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-crf", "6", "-r", "1", filme,
                        "-frames:v", "1", "-vf", "scale=270:-2:flags=area,format=rgb24", "-f", "rawvideo", os.path.join(pasta, "p.raw")], capture_output=True, text=True)
    if r.returncode: raise SystemExit(f"não abri {arquivo}: {r.stderr[-300:]}")
    px = np.fromfile(os.path.join(pasta, "p.raw"), np.uint8).reshape(-1, 270, 3).astype(float)
    saida = subprocess.run([BIN, filme, "1"], capture_output=True, text=True).stdout.strip().split("\n")[0]; os.remove(filme)
    return px, json.loads(saida) if saida else {"b": [], "f": []}

def fundo(px):
    """A cor lisa em volta de tudo, se houver."""
    borda = np.concatenate([px[:5].reshape(-1, 3), px[-5:].reshape(-1, 3), px[:, :5].reshape(-1, 3), px[:, -5:].reshape(-1, 3)]); cor = np.median(borda, 0)
    return cor if (np.abs(borda - cor).max(1) < 16).mean() > .82 else None

def imagens(px, cor, textos):
    """As imagens com moldura sobre o fundo liso: [x, y, largura, altura] em partes da largura, e o raio dos cantos."""
    H, W = px.shape[:2]; m = np.abs(px - cor).max(2) > 22
    for t in textos:
        a, b, c, d = int(t["x"] * W) - 3, int(t["y"] * H) - 3, int((t["x"] + t["w"]) * W) + 4, int((t["y"] + t["h"]) * H) + 4; dentro = m[max(0, b):d, max(0, a):c]
        anel = m[max(0, b - 5):d + 5, max(0, a - 5):c + 5]
        if anel.sum() - dentro.sum() < .5 * (anel.size - dentro.size): m[max(0, b):d, max(0, a):c] = False   # texto sobre o fundo, não dentro de uma imagem
    m = ndimage.binary_opening(ndimage.binary_closing(np.pad(m, 6), iterations=4), iterations=4)[6:-6, 6:-6]; nomes, n = ndimage.label(m); out = []
    for i, (sy, sx) in enumerate(ndimage.find_objects(nomes), 1):
        h, w = sy.stop - sy.start, sx.stop - sx.start; cheio = ndimage.binary_fill_holes(nomes[sy, sx] == i)
        if w * h < .035 * W * H or cheio.mean() < .72: continue
        cru = np.abs(px[sy, sx] - cor).max(2) > 22; canto = []
        for q in (cru, cru[:, ::-1], cru[::-1], cru[::-1, ::-1]):
            k = min(q.shape) // 3; canto.append((max(0, (~q[:k, :k]).cumprod(1).sum() - 2) / .2146) ** .5)   # o que falta no canto diz o raio
        out.append({"b": [sx.start / W, sy.start / W, w / W, h / W], "raio": float(sorted(canto)[1]) * 4})
    return sorted(out, key=lambda x: (x["b"][1], x["b"][0]))

def linhas(textos, H, W):
    """Junta as palavras lidas na mesma altura e mede letra, cor e espaço entre elas."""
    out = []
    for t in sorted(textos, key=lambda t: t["y"] + t["h"] / 2):
        c = t["y"] + t["h"] / 2; l = next((l for l in out if abs(l["c"] - c) < min(l["h"], t["h"]) * .55), None)
        if l: l["p"].append(t); l["h"] = max(l["h"], t["h"])
        else: out.append({"c": c, "h": t["h"], "p": [t]})
    for l in out:
        p = sorted(l["p"], key=lambda t: t["x"]); l["x0"], l["x1"] = p[0]["x"], max(t["x"] + t["w"] for t in p); l["y0"], l["y1"] = min(t["y"] for t in p), max(t["y"] + t["h"] for t in p)
        l["tam"] = mediana([t["tam"] * H / W for t in p if t.get("tam")]) or l["h"] * H / W * .95; l["letras"] = sum(len(t["s"].replace(" ", "")) for t in p)
        vaos = [(b["x"] - a["x"] - a["w"]) / l["tam"] for a, b in zip(p, p[1:])]; largo = mediana([t["larg"] for t in p if t.get("larg") and " " in t["s"]], 1); l["aberto"] = bool(vaos and max(vaos) > .75) or largo > 1.28
    return out

def ler(arquivo, pasta, n):
    px, d = abrir(arquivo, pasta, n); H, W = px.shape[:2]; cor = fundo(px); textos = [t for t in d["b"] if t["c"] > .35 and len(t["s"].strip()) > 1 and abs(t.get("a", 0)) < 3]; k = H / W
    quadros = imagens(px, cor, textos) if cor is not None else []
    cheia = cor is None or (len(quadros) == 1 and quadros[0]["b"][2] * quadros[0]["b"][3] > .9 * k)
    if cheia: quadros = []
    fora = lambda t: not any(q["b"][0] - .01 < t["x"] + t["w"] / 2 < q["b"][0] + q["b"][2] + .01 and q["b"][1] < (t["y"] + t["h"] / 2) * k < q["b"][1] + q["b"][3] for q in quadros)
    livres = [t for t in textos if fora(t)]; L = [l for l in linhas(livres, H, W) if not (l["letras"] < 5 and l["y0"] < .07 and l["x0"] > .8)]   # sem o "1/8" do Instagram
    grande = max((l["tam"] for l in L if l["letras"] > 3), default=0); titulo = [l for l in L if l["tam"] > grande * .68]; resto = [l for l in L if l["tam"] <= grande * .68]
    s = {"k": k, "fundo": cor, "cheia": cheia, "quadros": quadros, "titulo": titulo, "resto": resto, "px": px, "rostos": d.get("f", [])}
    if titulo:
        x0, x1 = np.array([l["x0"] for l in titulo]), np.array([l["x1"] for l in titulo]); desvio = {"left": np.ptp(x0), "center": np.ptp((x0 + x1) / 2), "right": np.ptp(x1)}
        abertas = sum(l["aberto"] for l in titulo); bloco = len(titulo) > 1 and np.ptp(x0) < .022 and np.ptp(x1) < .022
        if abertas >= max(1, len(titulo) / 2) or bloco and (abertas or len(titulo) > 2): s["alinha"] = "spread"
        elif len(titulo) == 1: s["alinha"] = "center" if abs((x0[0] + x1[0]) / 2 - .5) < .03 and x0[0] > .12 else "right" if x0[0] > .45 else "left"
        else: s["alinha"] = min(desvio, key=lambda a: desvio[a] + (.004 if a != "left" else 0))
        s["y0"], s["y1"] = min(l["y0"] for l in titulo), max(l["y1"] for l in titulo); s["tam"] = mediana([l["tam"] for l in titulo])
    return s

def letra(partes):
    """A letra mais comum num grupo de textos, pelo voto de cada trecho lido."""
    votos, pesos, cores, cx = {}, {}, [], []
    for t in partes:
        n = len(t["s"]); cx.append(t["s"].upper() == t["s"] and any(c.isalpha() for c in t["s"]))
        if t.get("cor"): cores.append(rgb(t["cor"]))
        for ps, nota in t.get("fontes", [])[:4]:
            if nota < .3: continue
            f, p, i = fonte(ps); votos[(f, i)] = votos.get((f, i), 0) + n * max(.05, nota) ** 3; pesos.setdefault((f, i), []).append((p, n * max(.05, nota) ** 3))
    if not votos: return {"font": "Helvetica Neue", "weight": 700, "italic": False, "color": hexa(np.median(cores, 0)) if cores else None, "caps": np.mean(cx) > .6 if cx else False}
    (f, i) = max(votos, key=votos.get); soma = {}
    for p, v in pesos[(f, i)]: soma[p] = soma.get(p, 0) + v
    return {"font": f, "weight": max(soma, key=soma.get), "italic": bool(i), "color": hexa(np.median(cores, 0)) if cores else None, "caps": bool(cx and np.mean(cx) > .6)}

def firme(c):
    """Quase branco vira branco e quase preto vira preto: a compressão da imagem suja as cores."""
    if c is None: return None
    v = rgb(c) if isinstance(c, str) else np.array(c, float); return "#ffffff" if v.min() > 236 else "#000000" if v.max() < 20 else hexa(v)

def paleta(px, n=5):
    v = px[::3, ::3].reshape(-1, 3); q = (v // 32).astype(int); chave = q[:, 0] * 64 + q[:, 1] * 8 + q[:, 2]; out = []
    for c in sorted(set(chave), key=lambda c: -(chave == c).sum()):
        m = np.median(v[chave == c], 0)
        if all(np.abs(m - o).max() > 44 for o in out): out.append(m)
        if len(out) == n: break
    return out

def principal():
    saida, arquivos = sys.argv[1], sys.argv[2:]; S = []
    with tempfile.TemporaryDirectory(prefix="lujan-visual-") as pasta:
        for n, a in enumerate(arquivos): S.append(ler(a, pasta, n)); print(round((n + 1) / (len(arquivos) + .5), 3), flush=True)
    com = [s for s in S if s["titulo"]]; muitos = len(S) > 1; lisos = [s for s in S if s["fundo"] is not None]
    tipo = lambda i: "cover" if i == 0 and muitos else "card" if S[i]["quadros"] else "picture" if S[i]["cheia"] else "cta" if muitos and i == len(S) - 1 else "words"
    # letras: o destaque é a letra (ou a cor) que aparece menos dentro dos títulos
    trechos = [t for s in com for l in s["titulo"] for t in l["p"]]; T = letra(trechos); tam_de = {id(t): l["tam"] for s in com for l in s["titulo"] for t in l["p"]}; outros = []
    for t in trechos:
        f = [fonte(ps) + (nota,) for ps, nota in t.get("fontes", [])]
        if f and (f[0][2] != T["italic"] or (f[0][0] in SERIFA) != (T["font"] in SERIFA)) and f[0][3] > .38: outros.append(t)
        elif t.get("cor") and T["color"] and np.abs(rgb(t["cor"]) - rgb(T["color"])).max() > 90: outros.append(t)
    cor_t = [(t, rgb(t["cor"])) for s in com if not s["cheia"] for l in s["titulo"] for t in l["p"] if t.get("cor") and abs(luz(rgb(t["cor"])) - luz(rgb(t["fundo"]))) > 40]; comum = np.median([c for _, c in cor_t], 0) if cor_t else None
    de_cor = [t for t, c in cor_t if np.abs(c - comum).max() > 80 and c.max() - c.min() > 70]
    if len(de_cor) >= max(1, sum(not s["cheia"] for s in com) / 3): outros = de_cor   # destaque por cor é o sinal mais claro
    if outros and len(outros) < len(trechos): T = letra([t for t in trechos if t not in outros])
    base = [s for s in com if s["quadros"] or not s["cheia"]] or com; tam = mediana([s["tam"] for s in base], .088); C = letra([t for s in S for l in s["resto"] for t in l["p"]]); tam_c = mediana([l["tam"] for s in S for l in s["resto"]], .039)
    # cores
    if lisos: bg = firme(np.median([s["fundo"] for s in lisos], 0)); pal = [bg]
    else: pal = [firme(c) for s in S[:3] for c in paleta(s["px"], 4)]; bg = min(pal, key=lambda c: luz(rgb(c)))
    sobre_liso = letra([t for s in lisos for l in s["titulo"] for t in l["p"]])["color"] if lisos else None; texto = firme(sobre_liso or T["color"]) or "#ffffff"
    if abs(luz(rgb(texto)) - luz(rgb(bg))) < 70: texto = "#ffffff" if luz(rgb(bg)) < 128 else "#000000"
    K = letra(outros) if outros else None; k_tam = mediana([tam_de[id(t)] for t in outros], tam) if outros else tam
    chave = {"font": K["font"], "weight": K["weight"], "italic": K["italic"], "spacing": -1 if K["font"] in SERIFA else 0, "scale": round(min(1.6, max(.8, k_tam / tam)), 2)} if K else {"font": T["font"], "weight": 700, "italic": T["italic"], "spacing": 0, "scale": 1}
    if K and K["color"] and np.abs(rgb(K["color"]) - rgb(texto)).max() > 90: chave["color"] = firme(K["color"])
    if not com:   # sem palavras na referência: as letras do Kevin, com a cor mais viva da imagem no destaque
        contra = lambda c: (max(luz(rgb(c)), luz(rgb(bg))) + 13) / (min(luz(rgb(c)), luz(rgb(bg))) + 13); vivas = [c for c in pal if rgb(c).max() - rgb(c).min() > 45 and contra(c) > 2.2 and c != bg]
        chave = {"font": "Times New Roman", "weight": 700, "italic": True, "spacing": -1, "scale": 1.22, **({"color": max(vivas, key=lambda c: rgb(c).max() - rgb(c).min())} if vivas else {})}
    margens = [min(l["x0"] for l in s["titulo"] + s["resto"]) for s in com if s.get("alinha") != "center"]; margem = round(min(.16, max(.045, mediana(margens, .078))), 3)
    lado = max(set(a := [s["alinha"] for s in com] or ["left"]), key=a.count)
    if lado == "spread" or len(com) > 3:   # palavra que o leitor perdeu numa foto cheia de detalhe engana o alinhamento daquele slide
        for s in com:
            if s["cheia"] and s["alinha"] != "spread" and (lado == "spread" and s["alinha"] != "center" or s["alinha"] == "right"): s["alinha"] = lado
    def tela(s):   # texto sobre a imagem inteira
        o = {"full": True, "at": "bottom", "align": lado, "size": 1}
        if s and s["titulo"]:
            c = (s["y0"] + s["y1"]) / 2; o.update(at="top" if c < .34 else "bottom" if c > .66 else "middle", cy=round(c, 3), align=s["alinha"], size=round(min(2.4, max(.5, s["tam"] / tam)), 2)); f = letra([t for l in s["titulo"] for t in l["p"]]); o["type"] = {x: f[x] for x in ("font", "weight", "italic")} if not outros else {x: T[x] for x in ("font", "weight", "italic")}
            v = s["px"] @ np.array((.2126, .7152, .0722)); H = len(v); faixa = {"top": v[:H // 4], "bottom": v[-H // 4:], "middle": v[H // 3:-H // 3]}[o["at"]]
            if o["at"] != "middle" and faixa.mean() < v[H // 3:-H // 3].mean() * .55: o["shade"] = 66
        return o
    def etiqueta(s):   # uma cor lisa só atrás das palavras
        l = [t for q in s["titulo"] for t in q["p"] if t.get("liso", 99) < 9 and t.get("fundo") and t.get("longe") and np.abs(rgb(t["fundo"]) - rgb(t["longe"])).max() > 60]
        return {"color": firme(np.median([rgb(t["fundo"]) for t in l], 0)), "pad": 24, "padX": 34, "radius": 6} if s["cheia"] and len(l) > sum(len(q["p"]) for q in s["titulo"]) / 2 else None
    do = {}
    for i, s in enumerate(S): do.setdefault(tipo(i), []).append(s)
    centro = lambda s: (s["y0"] + s["y1"]) / 2 if s["titulo"] else .5
    def liso(s, padrao):
        o = {"at": "middle", "align": lado, "size": padrao}
        if s and s["titulo"]: c = centro(s); o.update(at="top" if c < .32 else "bottom" if c > .68 else "middle", cy=round(c, 3), align=s["alinha"], size=round(min(2.4, max(.5, s["tam"] / tam)), 2))
        if s and s["fundo"] is not None and np.abs(s["fundo"] - rgb(bg)).max() > 26:
            o["bg"] = firme(s["fundo"]); f = letra([t for l in s["titulo"] for t in l["p"]])["color"]; o["color"] = firme(f) if f and abs(luz(rgb(f)) - luz(s["fundo"])) > 70 else "#ffffff" if luz(s["fundo"]) < 128 else "#000000"
        return o
    cartas = [s for s in S if s["quadros"]]; carta = {"frames": [[.133, .5, .734, .62]], "at": "top", "align": lado, "size": 1}
    if cartas:
        b = np.median([s["quadros"][0]["b"] + [s["k"]] for s in cartas], 0); acima = [s for s in cartas if s["titulo"]]; topo = [max(l["y1"] for l in s["titulo"]) * s["k"] <= s["quadros"][0]["b"][1] + .03 for s in acima]
        juntos = [min([s["quadros"][0]["b"][1] / s["k"], s.get("y0", 1)]) / 2 + max([(s["quadros"][0]["b"][1] + s["quadros"][0]["b"][3]) / s["k"], s.get("y1", 0)]) / 2 for s in cartas]
        carta.update(frames=[[round(float(b[0]), 3), round(float(np.median(juntos)), 3), round(float(b[2]), 3), round(float(b[3]), 3)]], at="top" if not topo or np.mean(topo) >= .5 else "bottom", align=(max(set(q := [s["alinha"] for s in acima]), key=q.count) if acima else lado))
        r = mediana([q["raio"] for s in cartas for q in s["quadros"]], 0); carta["radius"] = int(round(r)) if r > 10 else 0
    capa = do.get("cover", [None])[0]
    if capa is not None and not capa["cheia"] and capa["quadros"]: cobre = {**liso(capa, 1.4), "frames": [[round(v, 3) for v in (capa["quadros"][0]["b"][0], capa["quadros"][0]["b"][1] / capa["k"] + capa["quadros"][0]["b"][3] / capa["k"] / 2, capa["quadros"][0]["b"][2], capa["quadros"][0]["b"][3])]], "at": "top" if centro(capa) * capa["k"] < capa["quadros"][0]["b"][1] + capa["quadros"][0]["b"][3] / 2 else "bottom"}
    elif capa is not None and not capa["cheia"]: cobre = {**liso(capa, 1.4), "full": True}
    else: cobre = tela(capa or do.get("picture", [None])[0])
    if capa is None or not capa["titulo"]: cobre["size"] = max(cobre["size"], 1.35)
    foto = tela(do.get("picture", [None])[0] or (capa if capa and capa["cheia"] else None))
    if not do.get("picture"): foto["size"] = min(foto["size"], 1.1)
    for o, s in ((cobre, capa), (foto, do.get("picture", [None])[0])):
        e = s and etiqueta(s)
        if e: o["card"] = e; o["color"] = firme(letra([t for l in s["titulo"] for t in l["p"]])["color"]) or "#000000"
    meio = [tipo(i) for i in range(1, len(S) - (1 if tipo(len(S) - 1) == "cta" else 0))] or [tipo(0)]; ritmo = [x for x in meio if x in ("card", "picture")]; ritmo = [x for i, x in enumerate(ritmo) if not i or x != ritmo[i - 1]]
    receita = {"v": 1, "kind": "carousel", "margin": margem, "colors": {"bg": bg, "text": texto}, "palette": list(dict.fromkeys(pal))[:6], "rhythm": ritmo or ["card", "picture"],
        "type": {"title": {"font": T["font"], "weight": T["weight"], "italic": T["italic"], "caps": bool(T["caps"]), "size": round(min(.16, max(.04, tam)), 4), "line": entrelinha(com, tam), "spacing": 0 if T["font"] in SERIFA or T["weight"] < 600 else -1},
                 "key": chave, "body": {"font": C["font"] if any(s["resto"] for s in S) else T["font"], "weight": min(700, max(400, C["weight"] if any(s["resto"] for s in S) else 400)), "italic": False, "size": round(min(.056, max(.033, tam_c)), 4), "line": 1.36, "spacing": 0},
                 "small": {"font": C["font"] if any(s["resto"] for s in S) else T["font"], "weight": 400, "size": .026, "line": 1.3, "spacing": 0}},
        "layouts": {"cover": cobre, "words": liso(do.get("words", [None])[0], 1.15), "picture": foto, "card": carta, "person": {"full": True, "at": "middle", "align": "center" if lado == "spread" else lado, "size": min(1, round(.066 / tam, 2)), "frames": [[.1, .5, .36, .4], [.46, .62, .42, .46]]}, "cta": liso(do.get("cta", [None])[0], 1.3)}}
    json.dump(receita, open(saida, "w"), ensure_ascii=False); print(1, flush=True)

def entrelinha(com, tam):
    v = []
    for s in com:
        c = sorted(l["c"] * s["k"] for l in s["titulo"]); v += [(b - a) / s["tam"] for a, b in zip(c, c[1:]) if .8 < (b - a) / s["tam"] < 1.9]
    return round(min(1.5, max(.95, mediana(v, 1.15))), 2)

if __name__ == "__main__":
    if len(sys.argv) < 3: raise SystemExit(__doc__)
    principal()
