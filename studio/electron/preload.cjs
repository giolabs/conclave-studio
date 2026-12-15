const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("conclaveDesktop", {
  invoke: (command, args) => ipcRenderer.invoke("studio:invoke", command, args),
  listen(event, callback) {
    const listener = (_event, name, payload) => {
      if (name === event) callback(payload);
    };
    ipcRenderer.on("studio:event", listener);
    return () => ipcRenderer.removeListener("studio:event", listener);
  },
  reload: () => ipcRenderer.invoke("studio:reload"),
  pickDirectory: (title) => ipcRenderer.invoke("studio:pickDirectory", title),
  notify: (title, body) => ipcRenderer.invoke("studio:notify", title, body),
});
