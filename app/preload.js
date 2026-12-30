const { contextBridge, ipcRenderer } = require("electron");
ipcRenderer.on("focus-search", () => {
  const input = document.querySelector("#query");
  input?.focus();
  input?.select();
});
contextBridge.exposeInMainWorld(
  "pilot",
  Object.fromEntries(
    [
      "list",
      "dockerHosts",
      "dockerHost",
      "dockerList",
      "dockerAction",
      "save",
      "rename",
      "remove",
      "run",
      "folder",
      "open",
      "browse",
      "logs",
      "clearLogs",
    ].map((k) => [k, (...args) => ipcRenderer.invoke(k, ...args)]),
  ),
);
