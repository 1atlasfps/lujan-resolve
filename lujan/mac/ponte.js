/* Lujan Resolve: a única coisa que a janela do Mac empresta ao editor.
   Diz onde está no disco um arquivo que a pessoa acabou de soltar ou escolher, para o servidor copiar direto de lá. */
"use strict";
const { contextBridge, webUtils } = require("electron");
contextBridge.exposeInMainWorld("LujanMac", { where: (file) => { try { return webUtils.getPathForFile(file) || ""; } catch { return ""; } } });
