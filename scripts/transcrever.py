"""Transcreve vídeo ou áudio com tempo por palavra, só neste Mac (Whisper local).

Uso: python transcrever.py <pasta de saída> <arquivo> [<arquivo> ...] [--idioma pt|auto] [--termos "nomes, termos"]

Para cada arquivo gera:
  <nome>.wav            áudio em 16 kHz, alinhado ao tempo do vídeo
  <nome>.palavras.json  palavra, início, fim e confiança (para os scripts)
  <nome>.frases.txt     uma frase por linha, com as pausas e os trechos com som e sem palavra (para leitura)
"""
import argparse
import json
import os
import pathlib
import re
import subprocess
import time
import wave

import mlx_whisper
import numpy as np

PASSO = 0.02  # segundos por medida de volume


def relogio(s):
    return f"{int(s // 60):02}:{s % 60:05.2f}"


def volume(wav):
    with wave.open(str(wav)) as w:
        x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    n = int(16000 * PASSO)
    q = len(x) // n
    return 20 * np.log10(np.sqrt((x[: q * n].reshape(q, n) ** 2).mean(1)) + 1e-6)


def som_sem_palavra(db, palavras, minimo=0.3, folga=0.12):
    """Volume de fala sem nenhuma palavra: muleta, take engolido pela transcrição ou barulho."""
    piso, teto = np.percentile(db, 10), np.percentile(db, 95)
    ativo = db > piso + 0.5 * (teto - piso)
    for p in palavras:
        ativo[max(0, int((p["ini"] - folga) / PASSO)) : int((p["fim"] + folga) / PASSO) + 1] = False
    trechos, ini = [], None
    for i, v in enumerate(np.append(ativo, False)):
        if v and ini is None:
            ini = i
        elif not v and ini is not None:
            if trechos and (ini - trechos[-1][1]) * PASSO < 0.15:
                trechos[-1][1] = i
            else:
                trechos.append([ini, i])
            ini = None
    return [(a * PASSO, b * PASSO) for a, b in trechos if (b - a) * PASSO >= minimo]


def frases(palavras, pausa=0.5):
    grupos = []
    for p in palavras:
        novo = not grupos or p["ini"] - grupos[-1][-1]["fim"] > pausa or grupos[-1][-1]["t"].strip()[-1:] in ".?!"
        if novo:
            grupos.append([])
        grupos[-1].append(p)
    return grupos


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("saida", type=pathlib.Path)
    ap.add_argument("arquivos", nargs="+", type=pathlib.Path)
    ap.add_argument("--idioma", default="pt")
    ap.add_argument("--termos")
    a = ap.parse_args()
    a.saida.mkdir(parents=True, exist_ok=True)
    for f in a.arquivos:
        t0 = time.time()
        nome = re.sub(r"[^\w-]+", "_", f.stem)
        wav = a.saida / f"{nome}.wav"
        # first_pts=0 mantém o áudio alinhado ao vídeo quando ele começa um pouco depois
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(f.resolve()), "-map", "0:a:0", "-af", "aresample=async=1:first_pts=0",
                        "-ac", "1", "-ar", "16000", str(wav)], check=True)
        r = mlx_whisper.transcribe(str(wav), path_or_hf_repo=os.environ["MODELO_WHISPER"], word_timestamps=True,
                                   condition_on_previous_text=False, initial_prompt=a.termos,
                                   language=None if a.idioma == "auto" else a.idioma)
        palavras = [{"t": w["word"], "ini": round(float(w["start"]), 3), "fim": round(float(w["end"]), 3),
                     "conf": round(float(w["probability"]), 2)} for s in r["segments"] for w in s.get("words", [])]
        db = volume(wav)
        extras = som_sem_palavra(db, palavras)
        (a.saida / f"{nome}.palavras.json").write_text(
            json.dumps({"arquivo": str(f), "idioma": r["language"], "duracao": len(db) * PASSO, "palavras": palavras,
                        "som_sem_palavra": extras}, ensure_ascii=False, indent=0), encoding="utf-8")
        linhas, fim = [], 0.0
        for g in frases(palavras):
            if g[0]["ini"] - fim > 0.5:
                linhas.append((fim, f"          (pausa de {g[0]['ini'] - fim:.1f}s)"))
            linhas.append((g[0]["ini"], f"[{relogio(g[0]['ini'])} > {relogio(g[-1]['fim'])}] {''.join(p['t'] for p in g).strip()}"))
            fim = g[-1]["fim"]
        linhas += [(i, f"          * som sem palavra em {relogio(i)} ({f_ - i:.1f}s)") for i, f_ in extras]
        (a.saida / f"{nome}.frases.txt").write_text("\n".join(t for _, t in sorted(linhas, key=lambda x: x[0])) + "\n", encoding="utf-8")
        print(f"{nome}: idioma {r['language']}, {len(palavras)} palavras, {len(extras)} trechos com som e sem palavra, {time.time() - t0:.0f}s", flush=True)


main()
