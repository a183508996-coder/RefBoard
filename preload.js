'use strict'

const { contextBridge, ipcRenderer, webUtils } = require('electron')

contextBridge.exposeInMainWorld('api', {
  // Drag & drop: resolve a dropped File to its absolute path (Electron 32+).
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file)
    } catch {
      return ''
    }
  },

  platform: process.platform,

  // Preferences
  getPrefs: () => ipcRenderer.invoke('prefs:get'),
  setPrefs: (patch) => ipcRenderer.invoke('prefs:set', patch),

  // Window
  setFrameless: (frameless, boardState) =>
    ipcRenderer.invoke('window:setFrameless', frameless, boardState),
  setFullscreen: (value) => ipcRenderer.invoke('window:setFullscreen', value),
  onFullscreen: (cb) => ipcRenderer.on('window:fullscreen', (_e, value) => cb(value)),
  minimize: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('window:toggleMaximize'),
  close: () => ipcRenderer.invoke('window:close'),
  beginWindowDrag: () => ipcRenderer.invoke('window:dragBegin'),
  moveWindow: (x, y) => ipcRenderer.send('window:dragMove', x, y),
  endWindowDrag: () => ipcRenderer.send('window:dragEnd'),
  capture: () => ipcRenderer.invoke('window:capture'),
  captureColorFrame: () => ipcRenderer.invoke('color:capture'),

  // Files & projects
  openFiles: () => ipcRenderer.invoke('dialog:openFiles'),
  readFile: (filePath) => ipcRenderer.invoke('file:read', filePath),
  panoramaInfo: (filePath) => ipcRenderer.invoke('image:panoramaInfo', filePath),
  panoramaSources: (filePath) => ipcRenderer.invoke('video:panoramaSources', filePath),
  saveCapture: (dataUrl, label) => ipcRenderer.invoke('capture:save', dataUrl, label),
  saveProject: (data, filePath, saveAs = false) => ipcRenderer.invoke('project:save', data, filePath, saveAs),
  openProject: (filePath) => ipcRenderer.invoke('project:open', filePath),
  newProject: () => ipcRenderer.invoke('project:new'),
  onOpenProject: (cb) => ipcRenderer.on('project:open-request', (_e, filePath) => cb(filePath)),
  confirmDiscard: () => ipcRenderer.invoke('project:confirmDiscard'),
  filesExist: (paths) => ipcRenderer.invoke('files:exist', paths),

  // Text recognition on images (Windows OCR) and clipboard
  ocr: (dataUrl) => ipcRenderer.invoke('ocr:recognize', dataUrl),
  copyText: (text) => ipcRenderer.invoke('clipboard:write', text),
  pasteImage: () => ipcRenderer.invoke('clipboard:pasteImage'),
  saveWebImage: payload => ipcRenderer.invoke('web-image:save', payload),
  discardWebImage: file => ipcRenderer.invoke('web-image:discard', file),
  importPur: (filePath) => ipcRenderer.invoke('pur:import', filePath),
  cancelPur: () => ipcRenderer.invoke('pur:cancel'),
  onPurProgress: cb => ipcRenderer.on('pur:progress', (_e, progress) => cb(progress)),

  // HEIC/HEIF decode (raw RGBA back to the renderer)
  decodeHeic: (filePath) => ipcRenderer.invoke('heic:decode', filePath),

  // Restore after a window rebuild (frameless toggle)
  onRestore: (cb) => {
    ipcRenderer.on('board:restore', (_e, payload) => cb(payload))
  },

  // Debug: a file handed over on the command line
  onDemo: (cb) => {
    ipcRenderer.on('demo:add', (_e, p) => cb(p))
  }
})
