"""Lê o estilo de um vídeo de referência: legendas, imagens que aparecem, ritmo e transições.

Uso: python ler_referencia.py <vídeo> <saida.json> [--item item.json da biblioteca] [--leituras 4] [--guardar pasta]

Não copia nada do vídeo: só mede. O resultado é uma "receita" que o Lujan Resolve aplica nos vídeos do Kevin.
"""
import argparse, collections, difflib, json, os, pathlib, re, statistics as st, subprocess, threading, unicodedata
import numpy as np

BIN = pathlib.Path.home() / ".edicao" / "bin"
LETRAS = {"HelveticaNeue-Light": ("Helvetica Neue", 300, 0), "HelveticaNeue": ("Helvetica Neue", 400, 0), "HelveticaNeue-Bold": ("Helvetica Neue", 700, 0), "HelveticaNeue-CondensedBold": ("Helvetica Neue", 700, 0),
          "AvenirNext-Medium": ("Avenir Next", 500, 0), "AvenirNext-Heavy": ("Avenir Next", 800, 0), "Futura-Medium": ("Futura", 500, 0), "Futura-CondensedExtraBold": ("Futura", 800, 0), "Impact": ("Impact", 400, 0),
          "Arial-Black": ("Arial Black", 900, 0), "DINCondensed-Bold": ("DIN Condensed", 700, 0), "TimesNewRomanPSMT": ("Times New Roman", 400, 0), "TimesNewRomanPS-ItalicMT": ("Times New Roman", 400, 1),
          "TimesNewRomanPS-BoldItalicMT": ("Times New Roman", 700, 1), "TimesNewRomanPS-BoldMT": ("Times New Roman", 700, 0), "Georgia": ("Georgia", 400, 0), "Georgia-BoldItalic": ("Georgia", 700, 1), "Didot": ("Didot", 400, 0),
          "Didot-Italic": ("Didot", 400, 1), "BodoniSvtyTwoITCTT-Book": ("Bodoni 72", 400, 0), "AmericanTypewriter": ("American Typewriter", 400, 0), "CourierNewPSMT": ("Courier New", 400, 0), "Menlo-Regular": ("Menlo", 400, 0),
          "MarkerFelt-Wide": ("Marker Felt", 400, 0), "SnellRoundhand": ("Snell Roundhand", 400, 0), "Rockwell-Bold": ("Rockwell", 700, 0)}


def liso(s):
    return re.sub(r"[^a-z0-9]+", "", unicodedata.normalize("NFD", str(s).lower()).encode("ascii", "ignore").decode())


def cor(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float)


def hexa(c):
    return "#" + "".join(f"{int(max(0, min(255, round(v)))):02x}" for v in c)


def mediana(v, d=0.0):
    v = [x for x in v if x is not None]
    return float(st.median(v)) if v else d


def info(video):
    j = json.loads(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,avg_frame_rate:format=duration", "-of", "json", video], capture_output=True, text=True, check=True).stdout)
    s = j["streams"][0]
    a, b = map(float, s["avg_frame_rate"].split("/"))
    return int(s["width"]), int(s["height"]), a / max(b, 1), float(j["format"]["duration"])


def manchas(mapa):
    """Grupos de blocos vizinhos que mudaram, do maior para o menor: caixa (em blocos) e área."""
    H, W = mapa.shape
    visto, todas = np.zeros_like(mapa), []
    for y0, x0 in zip(*np.nonzero(mapa)):
        if visto[y0, x0]:
            continue
        fila, n, bx = [(y0, x0)], 0, [x0, y0, x0, y0]
        visto[y0, x0] = True
        while fila:
            y, x = fila.pop()
            n += 1
            bx = [min(bx[0], x), min(bx[1], y), max(bx[2], x), max(bx[3], y)]
            for v, u in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                if 0 <= v < H and 0 <= u < W and mapa[v, u] and not visto[v, u]:
                    visto[v, u] = True
                    fila.append((v, u))
        todas.append((bx, n))
    return sorted(todas, key=lambda m: -m[1])


def bordas(f, x0, y0, x1, y1):
    """Quantos lados da caixa são uma linha reta na imagem (foto colada tem; mão e roupa não têm)."""
    H, W, _ = f.shape
    lados = []
    for eixo, p, a, b, fim in (("x", x0, y0, y1, W), ("x", x1, y0, y1, W), ("y", y0, x0, x1, H), ("y", y1, x0, x1, H)):
        if p < 3 or p > fim - 4:
            continue
        melhor = 0.0
        for d in (-1, 0, 1):   # a borda pode cair meio ponto para o lado
            u, v = max(0, p + d - 2), min(fim - 1, p + d + 1)
            g = np.abs(f[a:b, v] - f[a:b, u]) if eixo == "x" else np.abs(f[v, a:b] - f[u, a:b])
            melhor = max(melhor, float((g.max(1) > 16).mean()))
        lados.append(melhor)
    return lados


def melhor_caixa(v):
    """O retângulo com a maior soma: cheio de pontos que mudaram, sem levar junto o ruído em volta."""
    H, W = v.shape
    acima = np.vstack([np.zeros((1, W), np.float32), np.cumsum(v, 0, dtype=np.float32)])
    r0, r1 = np.triu_indices(H + 1, 8)
    tira = acima[r1] - acima[r0]
    n = len(r0)
    soma, ini, top, ta, tb = np.full(n, -1e9, np.float32), np.zeros(n, int), np.full(n, -1e9, np.float32), np.zeros(n, int), np.zeros(n, int)
    for c in range(W):
        novo = soma <= 0
        soma = np.where(novo, 0, soma) + tira[:, c]
        ini = np.where(novo, c, ini)
        ganha = soma > top
        top, ta, tb = np.where(ganha, soma, top), np.where(ganha, ini, ta), np.where(ganha, c + 1, tb)
    k = int(np.argmax(top))
    return [int(ta[k]), int(r0[k]), int(tb[k]), int(r1[k])], float(top[k])


def retangulos(m, f, quantos=3, pessoa=True):
    """As imagens coladas: caixas cheias e de borda reta. Devolve [x0, y0, x1, y1] em pontos da miniatura."""
    H, W = m.shape
    H, W = H // 2 * 2, W // 2 * 2
    v = m[:H, :W].reshape(H // 2, 2, W // 2, 2).mean((1, 3)).astype(np.float32) - .7
    saida = []
    for _ in range(quantos + 2):
        (x0, y0, x1, y1), soma = melhor_caixa(v)
        if soma < .004 * v.size or len(saida) >= quantos:
            break
        v[y0:y1, x0:x1] = -.7
        x0, y0, x1, y1 = x0 * 2, y0 * 2, x1 * 2, y1 * 2
        w, h = (x1 - x0) / W, (y1 - y0) / H
        lados = bordas(f, x0, y0, x1, y1)
        retos = sum(x > .5 for x in lados)
        if w * h < .035 or w < .15 or h < .1 or (lados and retos < (min(2, len(lados)) if pessoa else 1)):
            continue
        saida.append([x0, y0, x1, y1])
    return saida


B = 6


def cobre(a, b):
    x = max(0, min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0]))
    y = max(0, min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1]))
    return x * y / max(1e-6, a[2] * a[3] + b[2] * b[3] - x * y)


def imagem(video, w0, h0, fps, dur, aviso):
    """Passa o vídeo em miniatura e marca cada momento em que algo muda de repente."""
    W = 120 if h0 >= w0 else 192
    H = int(round(W * h0 / w0 / 2) * 2)
    bw, bh = W // B, H // B
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-t", f"{dur:.3f}", "-i", video, "-an", "-vf", f"scale={W}:{H}:flags=area", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE)
    n, passado, eventos, quadros, mexe, luz, depois = 0, None, [], [], [], [], {}
    while True:
        cru = p.stdout.read(W * H * 3)
        if len(cru) < W * H * 3:
            break
        q = np.frombuffer(cru, np.uint8).reshape(H, W, 3)
        if n % 12 == 0:
            aviso(.05 + .4 * n / max(1, dur * fps))
        if n % max(1, round(fps / 6)) == 0:
            quadros.append((n / fps, q))
        luz.append(float(q.mean()))
        m = 0.0
        if passado is not None:
            d = np.abs(q.astype(np.int16) - passado).max(2) > 26
            m = float(d.mean())
            if m > max(.012, 2.6 * mediana(mexe[-10:], .01)):
                g = manchas(d[:bh * B, :bw * B].reshape(bh, B, bw, B).mean((1, 3)) > .6)
                if g and g[0][1] >= 5:
                    eventos.append({"n": n, "t": n / fps, "m": m, "area": g[0][1] / (bw * bh), "tudo": sum(x[1] for x in g) / (bw * bh)})
                    depois[n - 1] = passado.astype(np.uint8)
            if eventos and n - eventos[-1]["n"] <= 10:
                depois[n] = q
        mexe.append(m)
        passado = q.astype(np.int16)
        n += 1
    p.wait()
    marcos = []   # mudanças seguidas (uma entrada animada) contam como uma só
    for e in eventos:
        if marcos and e["n"] - marcos[-1]["fim"] <= max(2, fps * .1):
            u = marcos[-1]
            u.update(fim=e["n"], seco=False, m=max(u["m"], e["m"]), area=max(u["area"], e["area"]), tudo=max(u["tudo"], e["tudo"]))
        else:
            marcos.append({**e, "fim": e["n"], "seco": True})
    marcos = [m for m in marcos if m["t"] > .12]
    for m in marcos:
        m["corte"] = m["area"] >= .5 or (m["m"] > .5 and m["area"] > .38)
    tipos, tempos = collections.Counter(), []   # seco, clarão, preto ou passagem gradual
    for c in marcos:
        if not c["corte"]:
            continue
        k = c["n"]
        j, viz = mexe[max(0, k - 8):k + 9], luz[max(0, k - 6):k + 7]
        longos = sum(1 for v in j if v > max(.12, max(j) * .45))
        antes, dps = luz[max(0, k - 14)], luz[min(len(luz) - 1, k + 14)]
        nome = "flash" if max(viz) > 222 and min(antes, dps) < 190 else "fade" if min(viz) < 9 and max(antes, dps) > 24 else "blend" if longos >= 5 else "cut"
        tipos[nome] += 1
        if nome != "cut":
            tempos.append(longos / fps)
    return {"quadros": quadros, "marcos": marcos, "tipos": tipos, "passagem": mediana(tempos, .3), "depois": depois, "W": W, "H": H}


def trechos(I, dur, textos, rostos):
    """Entre uma mudança e outra: o que está na tela (pessoa, imagem de tela cheia ou cartão de cor)."""
    lim = [(0.0, True, 0, False)] + [(m["t"], m["corte"], m["n"], m["seco"]) for m in I["marcos"]] + [(dur, True, 0, False)]
    W, H, S = I["W"], I["H"], []
    for (a, corte, n, seco), (b, *_) in zip(lim, lim[1:]):
        if b - a < .09:
            continue
        q = [f for t, f in I["quadros"] if a + .07 <= t < b - .02] or [min(I["quadros"], key=lambda x: abs(x[0] - (a + b) / 2))[1]]
        med = np.median(np.stack(q[:24]), 0).astype(np.float32)
        treme = np.abs(q[0].astype(np.float32) - q[-1]).mean(2) if len(q) > 1 else np.zeros((H, W), np.float32)
        letra = np.zeros((H, W), bool)
        for t, x, y, w, h in textos:
            if a - .1 <= t <= b + .1:
                letra[max(0, int((y - .012) * H)):int((y + h + .014) * H), max(0, int((x - .02) * W)):int((x + w + .02) * W)] = True
        e = max(2, W // 24)
        borda = np.concatenate([med[:e].reshape(-1, 3), med[-e:].reshape(-1, 3), med[:, :e].reshape(-1, 3), med[:, -e:].reshape(-1, 3)])
        fundo = np.median(borda, 0)
        cara = [f for t, fs in rostos if a <= t < b for f in fs if f[3] > .06]
        c = {"a": a, "b": b, "n": n, "corte": corte, "seco": seco, "med": med, "letra": letra, "treme": treme, "q": (q[0], q[-1]), "rosto": mediana([f[3] for f in cara], 0), "fundo": fundo, "tipo": "card" if float((np.abs(borda - fundo).max(1) > 22).mean()) < .14 else ""}
        hist = np.histogramdd(med[: int(H * .42)].reshape(-1, 3), bins=(6, 6, 6), range=[(0, 256)] * 3)[0].ravel()
        c["h"] = np.sqrt(hist / hist.sum())
        S.append(c)
    vivas, grupos = [c for c in S if not c["tipo"]], []
    for c in sorted(vivas, key=lambda c: c["a"] - c["b"]):
        g = next((g for g in grupos if max(float(c["h"] @ o["h"]) for o in g[:8]) > .74), None)
        (g.append(c) if g else grupos.append([c]))
    if grupos:   # a pessoa é a cena que mais volta (e onde mais se vê um rosto)
        dono = max(grupos, key=lambda g: sum(c["b"] - c["a"] for c in g) * (1 + .15 * min(len(g), 8)) * (1.6 if sum(1 for c in g if c["rosto"]) > .4 * len(g) else 1))
        for c in vivas:
            c["tipo"] = "person" if any(c is o for o in dono) else "picture"
    return S


def aproxima(f0, f1):
    """Quanto a imagem cresce (ou encolhe) do começo ao fim da cena, por comparação de tamanhos."""
    g0, g1 = f0.astype(np.float32).mean(2), f1.astype(np.float32).mean(2)
    H, W = g0.shape
    ys, xs = np.mgrid[int(H * .22):int(H * .78):2, int(W * .22):int(W * .78):2]
    a = g0[ys, xs]
    a = (a - a.mean()) / (a.std() + 1e-6)
    notas = []
    for k in np.exp(np.linspace(-.42, .42, 43)):
        y, x = ((ys - H / 2) * k + H / 2).round().astype(int), ((xs - W / 2) * k + W / 2).round().astype(int)
        if y.min() < 0 or x.min() < 0 or y.max() >= H or x.max() >= W:
            continue
        b = g1[y, x]
        notas.append((float((a * (b - b.mean()) / (b.std() + 1e-6)).mean()), float(k)))
    nota, k = max(notas)
    return k - 1 if nota > .7 else None


def limpo(grupo):
    """A cena sem nenhuma imagem por cima: em cada ponto, a cor que volta mais vezes ao longo do vídeo."""
    P = np.stack([c["med"] for c in grupo[:48]])
    for p, c in zip(P, grupo):
        for x0, y0, x1, y1 in c.get("tapa", ()):   # o que já se sabe que é imagem não conta
            p[y0:y1, x0:x1] = -999
    melhor, placa = np.full(P.shape[1:3], -1.0, np.float32), P[0].copy()
    for i in range(len(P)):
        igual = (np.abs(P - P[i]).max(3) < 24) & (P[i][..., 0] > -900)
        voltas = igual[0].astype(np.float32) + (igual[1:] & ~igual[:-1]).sum(0)
        nota = voltas + .12 * igual.sum(0)
        troca = nota > melhor
        melhor[troca], placa[troca] = nota[troca], P[i][troca]
    return placa


def soltas(I, S, fps, volta=False, prontos=None):
    """Cada imagem que aparece por cima da pessoa ou de um cartão: quando entra, onde fica, quando sai."""
    W, H, poses = I["W"], I["H"], []
    for c in S:
        if c["tipo"] == "person":   # o mesmo enquadramento da pessoa vira uma pose
            alto = c["med"][: int(H * .4)]
            p = next((p for p in poses if float(np.abs(p[0]["med"][: int(H * .4)] - alto).mean()) < 15), None)
            (p.append(c) if p else poses.append([c]))
            c["pose"] = next(i for i, p in enumerate(poses) if any(c is o for o in p))
    placas = {i: limpo(p) for i, p in enumerate(poses) if len(p) >= 4}
    if not volta:
        for o in soltas(I, S, fps, True, placas):
            for c in S:
                if o["over"] == "person" and o["t"] - .01 <= c["a"] < o["ate"] - .01:
                    c.setdefault("tapa", []).append(o["px"])
        placas = {i: limpo(p) for i, p in enumerate(poses) if len(p) >= 4}
    vivas, prontas = [], []
    def fecha(o, t):
        o["ate"] = t
        prontas.append(o)
    for i, c in enumerate(S):
        placa = placas.get(c.get("pose")) if c["tipo"] == "person" else np.broadcast_to(c["fundo"], c["med"].shape) if c["tipo"] == "card" else None
        antes = S[i - 1] if i else None
        segue = antes is not None and not c["corte"] and antes["tipo"] == c["tipo"] and antes.get("pose") == c.get("pose")
        for o in list(vivas):   # ainda está lá?
            x0, y0, x1, y1 = o["px"]
            fica = segue and float((np.abs(c["med"][y0:y1, x0:x1] - o["pele"]).max(2) < 26).mean()) > .45
            if not fica:
                vivas.remove(o)
                fecha(o, c["a"])
        if placa is None and not segue:
            continue
        m = np.abs(c["med"] - placa).max(2) > 28 if placa is not None else np.ones((H, W), bool)
        if segue:
            f0, f1 = I["depois"].get(c["n"] - 1), I["depois"].get(c["n"])
            m &= (np.abs(f1.astype(np.float32) - f0).max(2) > 20) if c["seco"] and f0 is not None and f1 is not None else (np.abs(c["med"] - antes["med"]).max(2) > 24)
        m &= ~c["letra"]
        for px in retangulos(m, c["med"], 2 if segue else 3, c["tipo"] == "person"):
            x0, y0, x1, y1 = px
            cx = [x0 / W, y0 / H, (x1 - x0) / W, (y1 - y0) / H]
            if (cx[2] > .97 and cx[3] > .97) or any(cobre(cx, o["box"]) > .6 for o in vivas):
                continue
            o = {"t": c["a"], "box": [round(float(v), 4) for v in cx], "px": px, "pele": c["med"][y0:y1, x0:x1], "over": c["tipo"], "ordem": len(vivas), "entra": None}
            if not c["corte"]:   # como ela entra: seca, crescendo ou surgindo
                j = [float((np.abs(I["depois"][k][y0:y1, x0:x1].astype(np.float32) - o["pele"]).max(2) < 30).mean()) for k in range(c["n"], c["n"] + 10) if k in I["depois"]]
                if len(j) > 3:
                    k = next((k for k, v in enumerate(j) if v > .72), len(j))
                    o["entra"] = ("cut", 0.0) if k <= 1 else ("pop" if max(j[1:k] or [0]) > .22 else "fade", (k + 1) / fps)
            vivas.append(o)
    for o in vivas:
        fecha(o, S[-1]["b"])
    for o in prontas:   # quem entra junto: a de cima vem primeiro
        juntas = [x for x in prontas if abs(x["t"] - o["t"]) < .02 and x["over"] == o["over"]]
        if len(juntas) > 1 and "certa" not in o:
            base = min(x["ordem"] for x in juntas)
            for k, x in enumerate(sorted(juntas, key=lambda x: x["box"][1])):
                x.update(ordem=base + k, certa=True)
    return sorted(prontas, key=lambda o: (o["t"], o["ordem"]))


def ler_textos(video, leituras, destino, ate):
    with open(destino, "w") as f:
        subprocess.run([str(BIN / "textos"), video, str(leituras), str(ate)], stdout=f, stderr=subprocess.DEVNULL)


def linhas(caminho, falas):
    """Separa as legendas (dizem o que está sendo falado naquele momento) dos outros textos."""
    boas, outras, rostos = [], [], []
    for l in open(caminho):
        d = json.loads(l)
        t, juntas = d["t"], []
        rostos.append((t, d.get("f") or []))
        r = [b for b in d["b"] if abs(b.get("a", 0)) < 3 and liso(b["s"])]
        r.sort(key=lambda b: (round((b["y"] + b["h"] / 2) / .014), b["x"]))
        for b in r:   # palavras espalhadas na mesma linha viram uma linha só
            u = juntas[-1] if juntas else None
            if u and abs((u["y"] + u["h"] / 2) - (b["y"] + b["h"] / 2)) < .011 and u["x"] + u["w"] - .01 <= b["x"] < u["x"] + u["w"] + .34:
                u["vaos"].append(b["x"] - u["x"] - u["w"])
                u["partes"].append(b)
                y = min(u["y"], b["y"])
                u.update(s=u["s"] + " " + b["s"], w=b["x"] + b["w"] - u["x"], h=max(u["y"] + u["h"], b["y"] + b["h"]) - y, y=y)
            else:
                juntas.append({**b, "vaos": [], "partes": [b]})
        outras += [{**b, "t": t} for b in d["b"] if abs(b.get("a", 0)) >= 3]
        perto = "".join(liso(s) for a, z, s in falas if a - .9 <= t <= z + .9)
        for b in juntas:
            k, ok = liso(b["s"]), True
            if falas:
                if k in perto:
                    ok = len(k) > 3 or (len(k) > 1 and abs(b["x"] + b["w"] / 2 - .5) < .2)
                else:
                    m = difflib.SequenceMatcher(None, perto, k, autojunk=False).find_longest_match(0, len(perto), 0, len(k))
                    ok = len(k) >= 5 and m.size >= max(4, .6 * len(k))
            b["t"] = t
            (boas if ok else outras).append(b)
    if boas and not falas:   # sem a transcrição: a legenda é o texto que mora sempre na mesma altura
        c = collections.Counter(round((b["y"] + b["h"] / 2) / .02) for b in boas)
        top = {k for k, v in c.items() if v >= .12 * len(boas)}
        boas = [b for b in boas if any(abs(round((b["y"] + b["h"] / 2) / .02) - k) <= 1 for k in top)]
    return boas, outras, rostos


def familias(boas):
    """A fonte do vídeo inteiro: as leituras mais nítidas contam mais."""
    votos = collections.Counter()
    for b in boas:
        for p in b["partes"]:
            for nome, nota in (p.get("fontes") or [])[:3]:
                if nota > .5:
                    votos[LETRAS[nome][0]] += (nota - .45) ** 2
    return votos.most_common(1)[0][0] if votos else None


def aparencia(v, w0, h0, casa=None):
    """Fonte, tamanho, lugar e cor mais comuns de um grupo de legendas."""
    if len(v) < 3:
        return None
    meio = [b["y"] + b["h"] / 2 for b in v]
    faixa = collections.Counter(round(y / .03) for y in meio).most_common(1)[0][0]
    v = [b for b, y in zip(v, meio) if abs(y / .03 - faixa) < 1.6] or v
    partes = [p for b in v for p in b["partes"]]
    votos, tam = collections.Counter(), []
    for p in partes:
        fs = p.get("fontes") or []
        if fs and fs[0][1] > .42:
            for nome, nota in fs[:3]:
                votos[nome] += max(0, nota - .3) ** 2
            tam.append(p["tam"] * h0 / w0)
    if casa:
        votos = collections.Counter({k: x for k, x in votos.items() if LETRAS[k][0] == casa})
    claras = sum(1 for p in partes if p.get("claro", True)) >= .5 * len(partes)   # letra clara em fundo escuro, ou o contrário
    cores = [cor(p["cor"]) for p in partes if p.get("cor") and p.get("claro", True) == claras]
    tinta = mediana([p.get("tinta") for p in partes], .25)
    dela = [k for k, x in LETRAS.items() if x[0] == casa]
    nome = votos.most_common(1)[0][0] if votos else (dela[-1] if tinta > .3 else dela[0]) if dela else ("HelveticaNeue-Bold" if tinta > .3 else "HelveticaNeue")
    fam, peso, it = LETRAS[nome]
    c = np.median(np.array(cores), 0) if cores else np.array([255.0] * 3)
    c = np.array([255.0] * 3) if c.min() > 226 else np.array([0.0] * 3) if c.max() < 44 else c
    vivos = [x for x in cores if x.max() - x.min() > 90 and np.abs(x - c).max() > 70]
    caixa = [cor(p["fundo"]) for p in partes if p.get("liso", 99) < 7 and p.get("fundo") and p.get("longe") and np.abs(cor(p["fundo"]) - cor(p["longe"])).max() > 45]
    letras = [x for b in v for x in b["s"] if x.isalpha()]
    soltas = sum(1 for b in v if b["vaos"] and mediana(b["vaos"]) * w0 > 1.1 * b["h"] * h0) / len(v)
    return {"font": fam, "weight": peso, "italic": bool(it), "size": round(mediana(tam, mediana([b["h"] for b in v], .025) * h0 / w0 * .86), 4),
            "x": round(mediana([b["x"] + b["w"] / 2 for b in v], .5) - .5, 3), "y": round(mediana([b["y"] + b["h"] / 2 for b in v], .5) - .5, 3), "color": hexa(c),
            "accent": hexa(np.median(np.array(vivos), 0)) if len(vivos) > max(3, .08 * len(cores)) else None, "box": hexa(np.median(np.array(caixa), 0)) if len(caixa) > .5 * len(partes) else None,
            "case": "upper" if sum(x.isupper() for x in letras) / max(1, len(letras)) > .8 else "none", "spread": soltas > .45, "seen": len(v), "votes": [k for k, _ in votos.most_common(3)]}


def legendas(boas, cenas, w0, h0, faladas):
    por = collections.defaultdict(list)
    for b in boas:
        por[next((c["tipo"] for c in cenas if c["a"] - .02 <= b["t"] < c["b"]), "person")].append(b)
    casa = familias(boas)
    base = {k: aparencia(v, w0, h0, casa) for k, v in por.items()}
    usado = max((k for k in base if base[k]), key=lambda k: (1e6 if k == "person" and len(por[k]) > 8 else 0) + len(por[k]), default=None)
    if usado is None:
        return {"on": False}
    seq, cresce = [], 0   # cada legenda, na ordem em que passou
    for b in boas:
        k, u, p = liso(b["s"]), seq[-1] if seq else None, len(b["s"].split())
        if u and b["t"] - u["z"] < .8 and difflib.SequenceMatcher(None, u["k"], k).ratio() > .82:
            u["z"] = b["t"]
        elif u and b["t"] - u["z"] < .8 and len(k) > len(u["k"]) + 1 and k.startswith(u["k"][:max(3, len(u["k"]) - 1)]):
            cresce += 1
            u.update(k=k, z=b["t"], p=p)
        else:
            seq.append({"k": k, "a": b["t"], "z": b["t"], "p": p})
    tempo = [y["a"] - x["a"] for x, y in zip(seq, seq[1:]) if y["a"] - x["a"] < 3]
    lidas = st.mean([s["p"] for s in seq])
    r = {"on": len(boas) > 6, **base[usado], "words": max(1, round((lidas + min(faladas / len(seq), lidas * 1.6)) / 2 if faladas else lidas)), "seconds": round(st.mean(tempo) if tempo else 1.0, 2), "anim": "word-appear" if cresce > .3 * len(seq) else "none", "read": len(seq)}
    campos = ("font", "weight", "italic", "size", "x", "y", "color", "spread")
    r["over"] = {k: {x: v[x] for x in campos if v[x] != r[x]} for k, v in base.items() if v and k != usado}
    return r


def titulos(outras):
    g = collections.defaultdict(list)
    for b in outras:
        if b["h"] > .05 or b["w"] * b["h"] > .02:
            g[liso(b["s"])[:6]].append(b)
    return [{"text": v[0]["s"], "t": round(v[0]["t"], 2), "seconds": round(v[-1]["t"] - v[0]["t"], 2), "x": round(v[0]["x"] + v[0]["w"] / 2 - .5, 3), "y": round(v[0]["y"] + v[0]["h"] / 2 - .5, 3), "w": round(v[0]["w"], 3)} for v in g.values() if len(v) > 3][:6]


def lugares(pop, onde):
    """Onde ficam a primeira, a segunda e a terceira imagem de cada pilha."""
    v = [o for o in pop if o["over"] == onde]
    return [[round(mediana([o["box"][k] for o in v if o["ordem"] == i]), 3) for k in range(4)] for i in range(4) if sum(1 for o in v if o["ordem"] == i) >= (1 if i == 0 else 2) or (i == 1 and len(v) < 6 and any(o["ordem"] == 1 for o in v))]


def main():
    p = argparse.ArgumentParser()
    p.add_argument("video"); p.add_argument("saida"); p.add_argument("--item"); p.add_argument("--leituras", type=float, default=4); p.add_argument("--guardar"); p.add_argument("--ate", type=float, default=180)
    a = p.parse_args()
    w0, h0, fps, inteiro = info(a.video)
    dur = min(inteiro, a.ate)
    pasta = pathlib.Path(a.guardar or os.path.dirname(os.path.abspath(a.saida)))
    pasta.mkdir(parents=True, exist_ok=True)
    bruto = pasta / (pathlib.Path(a.saida).stem + ".textos.jsonl")
    aviso = lambda f: print(f"{f:.2f}", flush=True)
    item = json.load(open(a.item)) if a.item else {}
    tr = [x for x in item.get("transcript") or [] if x["t"] < dur]
    falas = [(s["t"], tr[i + 1]["t"] if i + 1 < len(tr) else dur, s["s"]) for i, s in enumerate(tr)]
    fio = None if bruto.exists() else threading.Thread(target=ler_textos, args=(a.video, a.leituras, bruto, dur))
    if fio:
        fio.start()
    I = imagem(a.video, w0, h0, fps, dur, aviso)
    aviso(.5)
    if fio:
        fio.join()
    aviso(.85)
    boas, outras, rostos = linhas(bruto, falas)
    textos = [(b["t"], b["x"], b["y"], b["w"], b["h"]) for b in boas]
    S = trechos(I, dur, textos, rostos)
    pop = soltas(I, S, fps)
    cenas = []   # trechos seguidos sem corte viram uma cena só
    for c in S:
        if cenas and not c["corte"] and cenas[-1]["tipo"] == c["tipo"]:
            cenas[-1]["b"] = c["b"]
            cenas[-1]["rostos"].append(c["rosto"])
        else:
            cenas.append({"a": c["a"], "b": c["b"], "tipo": c["tipo"], "cor": hexa(c["fundo"]), "rostos": [c["rosto"]]})
    L = legendas(boas, cenas, w0, h0, sum(len(x[2].split()) for x in falas))
    figs, cartoes = [c for c in cenas if c["tipo"] == "picture"], [c for c in cenas if c["tipo"] == "card"]
    zoom = [z for z in (aproxima(*c["q"]) for c in S if c["tipo"] == "picture" and c["b"] - c["a"] > .7) if z is not None]
    forte = [abs(z) for z in zoom if abs(z) > .04]
    mud = sorted({round(m["t"], 3) for m in I["marcos"] if m["corte"]} | {round(o["t"], 3) for o in pop})
    entra = collections.Counter(o["entra"][0] for o in pop if o["entra"])
    alturas = [mediana([r for r in c["rostos"] if r], 0) for c in cenas if c["tipo"] == "person"]
    alturas = [h for h in alturas if h]
    menor = np.percentile(alturas, 15) if alturas else 1
    alturas = [h for h in alturas if h < menor * 2.3]
    niveis = []   # de quanto a pessoa aproxima de um corte para o outro
    for h in sorted(alturas):
        k = max(1.0, h / menor)
        if niveis and k / niveis[-1][0] < 1.1:
            niveis[-1].append(k)
        else:
            niveis.append([k])
    niveis = [round(st.mean(n), 2) for n in niveis if len(n) >= max(1, .1 * len(alturas))]
    pilha = collections.Counter(o["ordem"] + 1 for o in pop if o["over"] == "person")
    r = {"v": 1, "by": "reader", "frame": [w0, h0], "fps": round(fps, 3), "duration": round(inteiro, 2), "captions": L,
         "pictures": {"on": bool(pop or figs or cartoes), "places": lugares(pop, "person"), "pile": max([k for k, v in pilha.items() if v >= 2] or [1 if pilha else 0]), "entry": entra.most_common(1)[0][0] if entra else "cut",
                      "entrySeconds": round(mediana([o["entra"][1] for o in pop if o["entra"] and o["entra"][0] != "cut"], .2), 2), "seconds": round(mediana([o["ate"] - o["t"] for o in pop] + [c["b"] - c["a"] for c in figs], 1.8), 2),
                      "count": {"over": sum(o["over"] == "person" for o in pop), "full": len(figs), "card": max(len(cartoes), sum(o["over"] == "card" for o in pop)) if cartoes else 0}, "fullZoom": round(mediana(forte), 2) if len(forte) >= .34 * max(1, len(zoom)) else 0,
                      "card": {"color": collections.Counter(c["cor"] for c in cartoes).most_common(1)[0][0], "places": lugares(pop, "card")} if cartoes else None},
         "pace": {"perMinute": round(len(mud) / (dur / 60), 1), "every": round(mediana([y - x for x, y in zip([0] + mud, mud + [dur])], 2.0), 2), "punch": niveis or [1.0], "opens": cenas[0]["tipo"] if cenas else "person",
                  "share": {k: round(sum(c["b"] - c["a"] for c in cenas if c["tipo"] == k) / dur, 2) for k in ("person", "picture", "card")}},
         "transitions": {"kinds": dict(I["tipos"]), "seconds": round(I["passagem"], 2)}, "titles": titulos(outras),
         "popups": [{"t": round(o["t"], 3), "s": round(o["ate"] - o["t"], 2), "box": o["box"], "over": o["over"], "order": o["ordem"], "in": o["entra"][0] if o["entra"] else "with the cut"} for o in pop],
         "scenes": [{"a": round(c["a"], 2), "b": round(c["b"], 2), "k": c["tipo"]} for c in cenas]}
    json.dump(r, open(a.saida, "w"), ensure_ascii=False, indent=1)
    aviso(1.0)


if __name__ == "__main__":
    main()
