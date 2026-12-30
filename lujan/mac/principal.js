/* Lujan Resolve: a janela do Mac.
   Este arquivo fica fora do pacote do app de propósito: dá para mudar sem assinar o app de novo
   (cada assinatura nova faria o macOS pedir as permissões outra vez).
   LUJAN_OCULTO=<endereço>: abre só uma janela escondida para exportar com a placa de vídeo (ver oculto.sh). */
"use strict";
const { app, BrowserWindow, Menu, shell, dialog, screen, powerSaveBlocker } = require("electron");
const { spawn } = require("child_process");
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os");

const BASE = path.join(os.homedir(), ".edicao", "lujan"), PORT = Number(process.env.LUJAN_PORTA) || 4750, HOME = `http://localhost:${PORT}/`;
const HIDDEN = process.env.LUJAN_OCULTO || "";
const local = (u) => { try { const x = new URL(u); return x.protocol === "http:" && x.hostname === "localhost" && Number(x.port) === PORT; } catch { return false; } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
app.setName("Lujan Resolve");
if (process.env.LUJAN_PERFIL) app.setPath("userData", process.env.LUJAN_PERFIL);
const prefs = { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, preload: path.join(BASE, "mac", "ponte.js") };

function guard(w) {
  const s = w.webContents.session;
  // o editor só precisa disto; o resto (câmera, localização, avisos…) é recusado
  const ok = new Set(["fullscreen", "clipboard-sanitized-write", "clipboard-read", "local-fonts"]);
  s.setPermissionRequestHandler((wc, p, cb) => cb(ok.has(p) && local(wc.getURL())));
  s.setPermissionCheckHandler((wc, p) => ok.has(p));
  w.webContents.on("will-navigate", (e, u) => { if (!local(u)) { e.preventDefault(); if (/^https?:/.test(u)) shell.openExternal(u); } });
  w.webContents.setWindowOpenHandler(({ url }) => { if (!local(url) && /^https?:/.test(url)) shell.openExternal(url); return { action: "deny" }; });
}

if (HIDDEN) {
  /* ── Exportação escondida ── */
  app.setActivationPolicy?.("accessory"); app.dock?.hide();
  for (const x of ["disable-renderer-backgrounding", "disable-background-timer-throttling", "disable-backgrounding-occluded-windows"]) app.commandLine.appendSwitch(x);
  app.whenReady().then(() => {
    if (!local(HIDDEN)) { app.exit(2); return; }
    const w = new BrowserWindow({ show: false, width: 1600, height: 900, webPreferences: { ...prefs, backgroundThrottling: false } });
    guard(w); w.webContents.setAudioMuted(true); w.webContents.on("render-process-gone", () => app.exit(3)); w.loadURL(HIDDEN).catch(() => app.exit(4));
  });
  app.on("window-all-closed", () => app.exit(0));
} else if (!app.requestSingleInstanceLock()) app.quit();
else {
  /* ── Motor: liga se ninguém ligou, e liga de novo se cair ── */
  let engine = null, win = null, leaving = false;
  const LOG = path.join(app.getPath("userData"), "motor.log");
  const alive = () => new Promise((ok) => {
    const r = http.get({ host: "127.0.0.1", port: PORT, path: "/api/lujan/quem", headers: { Host: `localhost:${PORT}` }, timeout: 5000 }, (res) => {
      let s = ""; res.on("data", (d) => (s += d)); res.on("end", () => ok(s.includes('"Lujan Resolve"')));
    });
    r.on("timeout", () => r.destroy()); r.on("error", () => ok(false));
  });
  async function ensure() {
    if (await alive()) return true;
    if (!engine) {
      fs.mkdirSync(path.dirname(LOG), { recursive: true }); const out = fs.openSync(LOG, "w");
      engine = spawn("/bin/zsh", [path.join(BASE, "iniciar.sh")], { stdio: ["ignore", out, out] }); fs.closeSync(out);
      engine.on("error", () => { engine = null; }); engine.on("exit", () => { engine = null; });
    }
    for (let i = 0; i < 80; i++) { if (await alive()) return true; await wait(250); }
    return false;
  }
  const page = (code) => win && !win.isDestroyed() ? win.webContents.executeJavaScript(code, true).catch(() => null) : Promise.resolve(null);
  const busy = () => Promise.race([page("typeof exportBusy === 'function' && exportBusy()"), wait(1500).then(() => false)]);

  /* ── Janela ── */
  const PLACE = path.join(app.getPath("userData"), "janela.json");
  function place() {
    const a = screen.getPrimaryDisplay().workArea; let p = null; try { p = JSON.parse(fs.readFileSync(PLACE, "utf8")); } catch { /* primeira vez */ }
    if (p && screen.getAllDisplays().some((d) => p.x < d.workArea.x + d.workArea.width - 80 && p.x + p.width > d.workArea.x + 80 && p.y >= d.workArea.y - 5 && p.y < d.workArea.y + d.workArea.height - 80)) return p;
    const width = Math.min(1600, a.width), height = Math.min(1000, a.height); return { width, height, x: a.x + Math.round((a.width - width) / 2), y: a.y + Math.round((a.height - height) / 2) };
  }
  const STAR = "M547 112C564.4 430 634.1 520.1 984 528C631.4 536.3 538 625.3 538.5 958C522.7 608.2 461.9 529.9 96 528C416.3 512.6 551.1 413.3 547 112ZM551 293C533.4 410.9 445.8 474.9 333 502C503.6 498.8 557.1 449 551 293ZM747 543C567.1 534.4 522.5 581.7 533 748C539.3 634.7 620.9 566.1 747 543Z";
  const OPENING = "data:text/html;charset=utf-8," + encodeURIComponent(`<title>Lujan Resolve</title><style>html{height:100%;background:#000;-webkit-app-region:drag}body{height:100%;margin:0;display:grid;place-items:center}svg{width:92px;fill:none;stroke:#fff;stroke-width:5}</style><svg viewBox="80 96 920 878"><path d="${STAR}"/></svg>`);
  async function open() {
    win = new BrowserWindow({ ...place(), minWidth: 1040, minHeight: 640, backgroundColor: "#000000", title: "Lujan Resolve", titleBarStyle: "hiddenInset", trafficLightPosition: { x: 16, y: 15 }, webPreferences: prefs });
    guard(win);
    const keep = () => { if (win && !win.isDestroyed() && !win.isMinimized() && !win.isFullScreen()) try { fs.writeFileSync(PLACE, JSON.stringify(win.getBounds())); } catch { /* sem disco: abre no tamanho padrão */ } };
    win.on("moved", keep); win.on("resized", keep);
    win.on("close", (e) => { if (leaving) return; e.preventDefault(); quit(); });
    win.webContents.on("render-process-gone", (_, d) => { if (!leaving && d.reason !== "clean-exit") win.loadURL(HOME).catch(() => {}); });
    await win.loadURL(OPENING);
    await start();
  }
  async function start() {
    if (await ensure()) { await win.loadURL(HOME).catch(() => {}); return; }
    const { response } = await dialog.showMessageBox(win, { type: "none", message: "The editor did not start", detail: "Your videos are safe. Try again, or open the log and show it to Claude.", buttons: ["Try again", "Open log", "Quit"], defaultId: 0, cancelId: 2 });
    if (response === 0) return start();
    if (response === 1) { shell.showItemInFolder(LOG); return start(); }
    leaving = true; app.quit();
  }
  async function quit() {
    if (leaving) return;
    if (await busy()) {
      const { response } = await dialog.showMessageBox(win, { type: "none", message: "A video is still exporting", detail: "If you quit now, this export is lost. The timeline stays saved.", buttons: ["Keep exporting", "Quit"], defaultId: 0, cancelId: 0 });
      if (response === 0) return;
    }
    leaving = true; app.quit();
  }
  let last = false, awake = null;
  async function watch() {
    while (!leaving) {
      await wait(5000); if (leaving || !win || win.isDestroyed()) continue;
      if (!(await alive()) && !(await alive())) await ensure();   // o editor volta a se ligar sozinho quando o motor responde
      const now = !!(await busy()); if (now !== last) { last = now; win.webContents.setBackgroundThrottling(!now); if (now) awake = powerSaveBlocker.start("prevent-app-suspension"); else if (awake !== null) { powerSaveBlocker.stop(awake); awake = null; } }   // exportando: não diminui o ritmo com a janela escondida, e o Mac não dorme no meio
    }
  }

  /* ── Menus ── */
  function menus() {
    const go = (a) => () => page(`Lujan.go('${a}')`), press = (id) => () => page(`document.getElementById('${id}')?.click()`);
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: "Lujan Resolve", submenu: [{ role: "about" }, { type: "separator" }, { label: "Settings…", accelerator: "Cmd+,", click: press("btnSettings") }, { type: "separator" }, { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" }, { label: "Quit Lujan Resolve", accelerator: "Cmd+Q", click: quit }] },
      { label: "File", submenu: [{ label: "Export…", accelerator: "Cmd+E", click: async () => { await page("Lujan.go('edit')"); press("btnExport")(); } }, { label: "Show finished videos in Finder", click: () => shell.openPath(path.join(os.homedir(), "Documents", "Claude")) }] },
      { label: "Edit", submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
      { label: "View", submenu: [{ label: "Home", accelerator: "Ctrl+1", click: go("home") }, { label: "References", accelerator: "Ctrl+2", click: go("refs") }, { label: "Edit", accelerator: "Ctrl+3", click: go("edit") }, { label: "Color", accelerator: "Ctrl+4", click: go("color") }, { label: "Research", accelerator: "Ctrl+5", click: go("pesquisa") }, { label: "Carousels", accelerator: "Ctrl+6", click: go("carrosseis") }, { type: "separator" }, { label: "Reload", accelerator: "Alt+Cmd+R", click: () => win?.webContents.reload() }, { role: "toggleDevTools" }, { role: "togglefullscreen" }] },
      { role: "windowMenu" },
    ]));
  }
  app.setAboutPanelOptions({ applicationName: "Lujan Resolve", applicationVersion: app.getVersion(), copyright: "LUJAN. Built on FableCut (MIT) and Electron (MIT)." });
  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
  app.on("activate", () => { if (win && !win.isDestroyed()) win.show(); });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", (e) => { if (!leaving) { e.preventDefault(); quit(); } });
  app.on("quit", () => { if (engine && engine.exitCode === null) engine.kill("SIGTERM"); });
  // para o Claude conferir a janela sem mexer nela: kill -USR2 <pid> grava foto.png ao lado do motor.log
  process.on("SIGUSR2", async () => { try { fs.writeFileSync(path.join(path.dirname(LOG), "foto.png"), (await win.webContents.capturePage()).toPNG()); } catch { /* janela fechada */ } });
  app.whenReady().then(() => { menus(); open(); watch(); });
}
