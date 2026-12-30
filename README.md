# Lujan Resolve

A Mac app for making social media videos and carousels, by hand or together with Claude. Made for [@kevinslujan](https://www.instagram.com/kevinslujan/), owner of the video production company LUJAN.

- **Edit and Color:** a full timeline editor, with captions that stay off the face and exports at 24, 30 or 60 fps.
- **References:** reads the look of a reference video (captions, pace, pictures, transitions) and applies it to your own footage.
- **Carousels:** Instagram carousels in 4:5, 3:4 or 1:1, from scratch, from a video or from the look of a reference.
- **Research:** ideas with sources, a weekly plan and results.

## Install

This is a personal project shared as it is. It needs a Mac with Apple silicon and:

- Xcode Command Line Tools
- `node`, `ffmpeg` and `python3` in the `PATH`, with the Python packages `numpy`, `scipy` and `mlx-whisper`
- a Whisper model in `~/.edicao/modelos/whisper-large-v3-turbo`, only for automatic transcripts

```bash
./instalar.sh
~/.edicao/lujan/iniciar.sh
```

Then open http://localhost:4750. The server only answers on your own Mac.

To build the Mac app, put [Electron](https://github.com/electron/electron/releases) 45.8.3 for macOS arm64 in `~/.edicao/lujan/origem/electron/` and run `~/.edicao/lujan/mac/montar_app.sh`.

`node ~/.edicao/lujan/ferramentas/lujan.js ajuda` lists the commands Claude uses to work in the app. Code comments are in Portuguese.

## Credits and licence

The editor is built on [FableCut](https://github.com/ronak-create/FableCut) 1.25.0 by ronak-create, under the MIT licence in [third-party/FableCut-MIT.txt](third-party/FableCut-MIT.txt). Changes inside its files are marked `LUJAN`. The bundled fonts are under the SIL Open Font License; see [the font list](lujan/app/library/fonts/LICENSES.md).

Everything else, including the LUJAN name and logo, is © 2026 LUJAN. All rights reserved.

Not affiliated with Blackmagic Design or DaVinci Resolve.
