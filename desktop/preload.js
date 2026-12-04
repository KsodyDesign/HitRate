const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("hitrateEnv", {
  platform: process.platform,
  defaultApiUrl: process.env.HITRATE_API_URL || "https://162-35-229-37.sslip.io",
});

contextBridge.exposeInMainWorld("hitrateWindow", {
  minimize: () => ipcRenderer.send("win:minimize"),
  toggleMaximize: () => ipcRenderer.send("win:maximize"),
  close: () => ipcRenderer.send("win:close"),
  onMaximized: (cb) => ipcRenderer.on("win:maximized", (_e, isMax) => cb(isMax)),
});
