'use strict'

const { app, BrowserWindow, ipcMain, dialog, Menu, clipboard, screen, nativeImage, net } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')
const { spawn } = require('child_process')
const fsp = fs.promises
const { saveAtomic } = require('./project-store')
const { validateBoard } = require('./renderer/board-core')
const { DEFAULT_PREFS, sanitizePrefs } = require('./preferences')
const { readPanoramaMetadata } = require('./panorama-info')
const { resolveInstaPair } = require('./insta-pair')
const { captureFrame } = require('./color-sampler')
const { saveClipboardImage } = require('./clipboard-image')
const { createPurImporter } = require('./pur-service')
const { saveWebImage, discardWebImage } = require('./web-image')
let purImporter
ipcMain.handle('video:panoramaSources', (_e, file) => resolveInstaPair(file))
if (process.env.REFBOARD_TEST_USER_DATA) {
  app.setPath('userData', process.env.REFBOARD_TEST_USER_DATA)
  app.setName('refboard-test-' + path.basename(process.env.REFBOARD_TEST_USER_DATA))
}

// ---------------------------------------------------------------------------
// Preferences
// ---------------------------------------------------------------------------


let prefs = sanitizePrefs()
let win = null
let pendingRestore = null
let currentProjectPath = null
let rebuilding = false
let demoSent = false
const projectArgument = args => args.find(arg => typeof arg === 'string' && path.isAbsolute(arg) && /\.(refboard|pur)$/i.test(arg)) || null
let pendingOpenProject = projectArgument(process.argv)

function prefsFile() {
  return path.join(app.getPath('userData'), 'refboard-prefs.json')
}

function loadPrefs() {
  try {
    const raw = fs.readFileSync(prefsFile(), 'utf8')
    prefs = sanitizePrefs(JSON.parse(raw))
  } catch {
    prefs = sanitizePrefs()
  }
}

function savePrefs() {
  try {
    fs.mkdirSync(path.dirname(prefsFile()), { recursive: true })
    fs.writeFileSync(prefsFile(), JSON.stringify(prefs, null, 2), 'utf8')
  } catch (err) {
    console.error('savePrefs failed:', err)
  }
}

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------

function createWindow(bounds, fullscreen = false) {
  const b = bounds || { width: 1280, height: 800 }

  win = new BrowserWindow({
    x: b.x,
    y: b.y,
    width: b.width || 1280,
    height: b.height || 800,
    minWidth: 480,
    minHeight: 320,
    icon: path.join(__dirname, 'assets', 'refboard-icon.ico'),
    frame: !prefs.frameless,
    fullscreen,
    backgroundColor: '#161617',
    alwaysOnTop: !!prefs.alwaysOnTop,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      offscreen: process.env.REFBOARD_RENDER_OFFSCREEN === '1',
      spellcheck: false,
      backgroundThrottling: false
    }
  })

  if (prefs.alwaysOnTop) win.setAlwaysOnTop(true, 'floating')
  win.setMenuBarVisibility(false)
  const windowRef = win
  for (const event of ['enter-full-screen', 'leave-full-screen']) {
    windowRef.on(event, () => {
      if (!windowRef.isDestroyed()) windowRef.webContents.send('window:fullscreen', windowRef.isFullScreen())
    })
  }

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  if (process.env.REFBOARD_RENDER_OFFSCREEN === '1') win.webContents.on('paint', () => {})
  win.webContents.on('will-navigate', e => e.preventDefault())
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'))

  win.once('ready-to-show', () => {
    if (!process.env.REFBOARD_TEST_USER_DATA) win.show()
    if (pendingRestore) {
      const payload = pendingRestore
      pendingRestore = null
      win.webContents.send('board:restore', payload)
    }
    if (pendingOpenProject) {
      const filePath = pendingOpenProject
      pendingOpenProject = null
      win.webContents.send('project:open-request', filePath)
    }

    // --- Debug helpers (harmless in normal use) ---------------------------
    // --demo <path> : drop a file onto the board at startup
    // --snap        : save a screenshot to ./snap.png and quit
    const demoIdx = process.argv.indexOf('--demo')
    const demoPaths = demoIdx > -1
      ? String(process.argv[demoIdx + 1] || '').split(';').filter(Boolean)
      : []
    if (demoPaths.length && !demoSent) {
      demoSent = true
      setTimeout(() => {
        if (win) win.webContents.send('demo:add', demoPaths)
      }, 600)
    }

    // --script "<js>" : run a snippet in the renderer (debug / screenshots)
    const scriptIdx = process.argv.indexOf('--script')
    if (scriptIdx > -1 && process.argv[scriptIdx + 1]) {
      const code = process.argv[scriptIdx + 1]
      setTimeout(() => {
        win.webContents.executeJavaScript(code)
          .then((r) => {
            if (r !== undefined) console.log('SCRIPT_RESULT', JSON.stringify(r))
          })
          .catch((err) => {
            console.log('script failed:', err.message)
          })
      }, 1400)
    }

    // --exit-after <ms> : quit after a while (used by the test harnesses)
    const exitIdx = process.argv.indexOf('--exit-after')
    if (exitIdx > -1) {
      const ms = Number(process.argv[exitIdx + 1]) || 5000
      setTimeout(() => app.exit(0), Math.max(500, ms))
    }

    if (process.argv.includes('--test-frame')) {      setTimeout(async () => {
        try {
          await win.webContents.executeJavaScript(
            `document.getElementById('btn-frame').click(); true`
          )
        } catch (err) {
          console.log('TEST click failed:', err.message)
        }
        setTimeout(async () => {
          let items = -1
          try {
            items = await win.webContents.executeJavaScript(
              `document.querySelectorAll('.item').length`
            )
          } catch {}
          console.log('TEST windows=', BrowserWindow.getAllWindows().length,
            'visible=', win ? win.isVisible() : 'no-win', 'items=', items)
          app.exit(0)
        }, 2500)
      }, 1500)
    }

    if (process.argv.includes('--snap')) {
      setTimeout(async () => {
        try {
          if (process.argv.includes('--seek')) {
            await win.webContents.executeJavaScript(
              `(() => { const v = document.querySelector('video'); ` +
              `if (v && isFinite(v.duration)) { v.currentTime = v.duration * 0.45 } return true })()`
            )
            await new Promise((r) => setTimeout(r, 900))
          }
          const image = await win.webContents.capturePage()
          fs.writeFileSync(path.join(__dirname, 'snap.png'), image.toPNG())
          console.log('snap saved to snap.png')
        } catch (err) {
          console.error('snap failed:', err)
        }
        app.quit()
      }, 2600)
    }
  })

  win.on('closed', () => {
    win = null
  })

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    if (input.key === 'F12') {
      win.webContents.toggleDevTools()
      event.preventDefault()
    }
  })

  win.webContents.on('console-message', (event) => {
    console.log('[renderer]', event && event.message)
  })
  win.webContents.on('will-prevent-unload', event => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question', buttons: ['继续编辑', '放弃更改并关闭'], defaultId: 0, cancelId: 0,
      title: '有尚未保存的更改', message: '参考板还没有保存。', detail: '选择继续编辑后，可按 Ctrl+S 保存。'
    })
    if (choice === 1) event.preventDefault()
  })
}

async function recreateWindow(newFrameless, boardState) {
  if (!win) return prefs
  if (prefs.frameless === !!newFrameless) return prefs

  prefs.frameless = !!newFrameless
  savePrefs()

  pendingRestore = boardState || null
  const bounds = win.getNormalBounds()
  const wasFullscreen = win.isFullScreen()
  const old = win
  old.removeAllListeners('closed')

  // Create the replacement first: destroying the only window would fire
  // 'window-all-closed' and quit the app before the new one exists.
  rebuilding = true
  try {
    createWindow(bounds, wasFullscreen)
  } catch (err) {
    console.error('recreateWindow failed:', err)
  } finally {
    old.destroy()
  }
  setTimeout(() => { rebuilding = false }, 400)
  return prefs
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------

ipcMain.handle('prefs:get', () => ({ ...prefs, fullscreen: !!win?.isFullScreen(), projectPath: currentProjectPath }))
ipcMain.handle('project:confirmDiscard', async () => {
  const { response } = await dialog.showMessageBox(win, {
    type: 'question', buttons: ['继续编辑', '放弃更改并打开'], defaultId: 0, cancelId: 0,
    title: '有尚未保存的更改', message: '打开其他工程前，要放弃当前更改吗？', detail: '选择继续编辑后，可按 Ctrl+S 保存。'
  })
  return response === 1
})

ipcMain.handle('prefs:set', (_e, patch) => {
  if (patch && typeof patch === 'object') prefs = sanitizePrefs({ ...prefs, ...patch })
  if (win) win.setAlwaysOnTop(!!prefs.alwaysOnTop, 'floating')
  savePrefs()
  return { ...prefs }
})

ipcMain.handle('window:setFrameless', (_e, frameless, boardState) =>
  recreateWindow(frameless, boardState)
)

ipcMain.handle('window:setFullscreen', (_e, value) => {
  if (!win || win.isDestroyed()) return false
  const next = typeof value === 'boolean' ? value : !win.isFullScreen()
  win.setFullScreen(next)
  return next
})
ipcMain.handle('window:minimize', () => { if (win) win.minimize() })
ipcMain.handle('window:toggleMaximize', () => {
  if (!win) return false
  if (win.isMaximized()) win.unmaximize()
  else win.maximize()
  return win.isMaximized()
})
ipcMain.handle('window:close', () => { if (win) win.close() })

// Right-button drag moves the window. The grab offset is captured once, in
// main, from the real cursor position; every move re-reads the cursor instead
// of trusting renderer coordinates, so display scaling and stale events can
// never make the window drift away from the pointer.
let dragOrigin = null

ipcMain.handle('window:dragBegin', () => {
  if (!win || win.isDestroyed()) return null
  if (win.isMaximized() || win.isFullScreen()) return null
  const b = win.getBounds()
  const p = screen.getCursorScreenPoint()
  dragOrigin = { ox: b.x - p.x, oy: b.y - p.y }
  return { x: b.x, y: b.y }
})

ipcMain.on('window:dragMove', () => {
  if (!win || win.isDestroyed() || !dragOrigin) return
  if (win.isMaximized() || win.isFullScreen()) return
  const p = screen.getCursorScreenPoint()
  const nx = Math.round(p.x + dragOrigin.ox)
  const ny = Math.round(p.y + dragOrigin.oy)
  const b = win.getBounds()
  if (b.x === nx && b.y === ny) return
  win.setPosition(nx, ny, false)
})

ipcMain.on('window:dragEnd', () => { dragOrigin = null })

ipcMain.handle('dialog:openFiles', async () => {
  const result = await dialog.showOpenDialog(win, {
    title: '添加参考素材',
    properties: ['openFile', 'multiSelections'],
    filters: [
      {
        name: '图片与视频',
        extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'svg',
          'heic', 'heif',
          'mp4', 'mov', 'webm', 'm4v', 'ogv', 'insv', 'refboard', 'pur']
      },
      { name: '全部文件', extensions: ['*'] }
    ]
  })
  return result.canceled ? [] : result.filePaths
})

ipcMain.handle('project:save', async (_e, data, filePath, saveAs = false) => {
  validateBoard(data)
  let target = saveAs ? null : (filePath || currentProjectPath)
  if (!target) {
    const result = await dialog.showSaveDialog(win, {
      title: '保存参考板',
      defaultPath: currentProjectPath || path.join(app.getPath('documents'), 'untitled.refboard'),
      filters: [{ name: 'RefBoard 工程', extensions: ['refboard'] }]
    })
    if (result.canceled || !result.filePath) return null
    target = result.filePath
  }
  if (/\.pur$/i.test(target)) throw Error('导入的 PureRef 场景请另存为 .refboard，不能覆盖 .pur 原文件')
  await saveAtomic(target, data)
  currentProjectPath = target
  return target
})

ipcMain.handle('project:new', () => { currentProjectPath = null; return true })
ipcMain.handle('project:open', async (_event, requestedPath) => {
  let filePath = typeof requestedPath === 'string' ? requestedPath : null
  if (filePath && (!path.isAbsolute(filePath) || !/\.(refboard|pur)$/i.test(filePath))) throw new Error('请选择本地 .refboard 或 .pur 工程文件')
  if (!filePath) {
    const result = await dialog.showOpenDialog(win, {
      title: '打开参考板',
      properties: ['openFile'],
      filters: [{ name: '参考板工程', extensions: ['refboard', 'pur'] }]
    })
    if (result.canceled || !result.filePaths.length) return null
    filePath = result.filePaths[0]
  }
  if (/\.pur$/i.test(filePath)) return { purPath: filePath }
  const raw = await fsp.readFile(filePath, 'utf8')
  const data = validateBoard(JSON.parse(raw.replace(/^\uFEFF/, '')))
  currentProjectPath = filePath
  return { path: filePath, data }
})

// Snapshot of a video frame or a panorama view, written next to app data
ipcMain.handle('capture:save', async (_e, dataUrl, label) => {
  const prefix = 'data:image/png;base64,'
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(prefix)) {
    throw new Error('无效的截图数据')
  }
  const buf = Buffer.from(dataUrl.slice(prefix.length), 'base64')
  const dir = path.join(app.getPath('userData'), 'captures')
  await fsp.mkdir(dir, { recursive: true })
  const safe = String(label || 'shot')
    .replace(/[^\w\u4e00-\u9fa5-]+/g, '_')
    .slice(0, 40) || 'shot'
  const file = path.join(dir, `${safe}-${Date.now()}.png`)
  await fsp.writeFile(file, buf)
  return file
})

ipcMain.handle('file:read', async (_e, filePath) => {  const stat = await fsp.stat(filePath)
  if (!stat.isFile()) throw new Error('不是文件')
  if (stat.size > 320 * 1024 * 1024) throw new Error('文件过大')
  return fsp.readFile(filePath)
})
ipcMain.handle('image:panoramaInfo', async (_e, filePath) => {
  try { return await readPanoramaMetadata(filePath) } catch { return {} }
})

ipcMain.handle('clipboard:write', async (_e, text) => {
  await clipboard.writeText(String(text == null ? '' : text))
  return true
})

ipcMain.handle('clipboard:pasteImage', async (event) => {
  if (!win || win.isDestroyed() || event.sender !== win.webContents) throw new Error('画布窗口已关闭')
  return saveClipboardImage(clipboard, app.getPath('userData'), nativeImage)
})

ipcMain.handle('web-image:save', async (event, payload) => {
  if (!win || win.isDestroyed() || event.sender !== win.webContents) throw Error('画布窗口已关闭')
  return saveWebImage(payload, path.join(app.getPath('userData'),'web-images'), (url,options)=>net.fetch(url,options))
})
ipcMain.handle('web-image:discard', async (event, file) => {
  if (!win || win.isDestroyed() || event.sender !== win.webContents) throw Error('画布窗口已关闭')
  await discardWebImage(file,path.join(app.getPath('userData'),'web-images'));return true
})

ipcMain.handle('pur:import', async (event, filePath) => {
  if (!win || win.isDestroyed() || event.sender !== win.webContents) throw Error('画布窗口已关闭')
  if (!filePath) {
    const result=await dialog.showOpenDialog(win,{title:'导入 PureRef 场景',properties:['openFile'],filters:[{name:'PureRef 场景',extensions:['pur']}]})
    if(result.canceled||!result.filePaths.length)return null
    filePath=result.filePaths[0]
  }
  if(typeof filePath!=='string'||!path.isAbsolute(filePath)||!filePath.toLowerCase().endsWith('.pur'))throw Error('请选择本地 .pur 文件')
  purImporter ||= createPurImporter(path.join(app.getPath('userData'),'pur-imports'))
  return purImporter.run(filePath,progress=>{if(!win?.isDestroyed())win?.webContents.send('pur:progress',progress)})
})
ipcMain.handle('pur:cancel', async event => {
  if(event.sender!==win?.webContents)throw Error('画布窗口已关闭')
  await purImporter?.cancel();return true
})

// ---------------------------------------------------------------------------
// HEIC / HEIF
//
// Chromium ships no HEIF decoder, so these files decode through libheif (WASM,
// bundled with heic-decode) in the main process and come back as raw RGBA.
// The renderer turns that into a canvas and a blob URL, which then behaves like
// any other image for display, panorama and OCR.
// ---------------------------------------------------------------------------

let heicDecode = null
function getHeicDecoder() {
  if (!heicDecode) heicDecode = require('heic-decode')
  return heicDecode
}

ipcMain.handle('heic:decode', async (_e, filePath) => {
  const stat = await fsp.stat(filePath)
  if (!stat.isFile()) throw new Error('不是文件')
  if (stat.size > 320 * 1024 * 1024) throw new Error('文件过大')
  const buffer = await fsp.readFile(filePath)
  const t0 = Date.now()
  const out = await getHeicDecoder()({ buffer })
  // Copy out of the WASM heap: the returned view points at memory libheif may
  // reuse on the next decode, and this buffer is serialised a moment later.
  const data = Buffer.from(out.data)
  console.log('heic decoded', path.basename(filePath), out.width + 'x' + out.height,
    Date.now() - t0 + 'ms')
  return { width: out.width, height: out.height, data }
})

// ---------------------------------------------------------------------------
// OCR (Windows.Media.Ocr through PowerShell)
// ---------------------------------------------------------------------------

function runOcrScript(imagePath) {
  return new Promise((resolve) => {
    const script = path.join(__dirname, 'ocr.ps1')
    const args = [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', script, '-ImagePath', imagePath
    ]
    let child
    try {
      child = spawn('powershell.exe', args, { windowsHide: true })
    } catch (err) {
      resolve({ ok: false, error: String(err && err.message) })
      return
    }

    let out = ''
    let errText = ''
    let done = false
    const finish = (value) => {
      if (done) return
      done = true
      resolve(value)
    }
    const timer = setTimeout(() => {
      try { child.kill() } catch {}
      finish({ ok: false, error: 'timeout' })
    }, 30000)

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (d) => { out += d })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (d) => { errText += d })
    child.on('error', (err) => {
      clearTimeout(timer)
      finish({ ok: false, error: String(err && err.message) })
    })
    child.on('close', () => {
      clearTimeout(timer)
      const line = out.split(/\r?\n/).find((l) => l.startsWith('REFBOARD_OCR:'))
      if (!line) {
        finish({ ok: false, error: (errText || out || 'no-output').slice(0, 400) })
        return
      }
      try {
        finish(JSON.parse(line.slice('REFBOARD_OCR:'.length)))
      } catch (err) {
        finish({ ok: false, error: 'bad-json' })
      }
    })
  })
}

ipcMain.handle('ocr:recognize', async (_e, dataUrl) => {
  const prefix = 'data:image/png;base64,'
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(prefix)) {
    return { ok: false, error: 'invalid-image' }
  }
  const buf = Buffer.from(dataUrl.slice(prefix.length), 'base64')
  const tmp = path.join(os.tmpdir(), `refboard-ocr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.png`)
  try {
    await fsp.writeFile(tmp, buf)
    return await runOcrScript(tmp)
  } catch (err) {
    return { ok: false, error: String(err && err.message) }
  } finally {
    fsp.unlink(tmp).catch(() => {})
  }
})

ipcMain.handle('files:exist', async (_e, paths) => {
  const out = {}
  await Promise.all(
    (paths || []).map(async (p) => {
      try {
        await fsp.access(p, fs.constants.R_OK)
        out[p] = true
      } catch {
        out[p] = false
      }
    })
  )
  return out
})

ipcMain.handle('color:capture', async (event) => {
  if (!win || win.isDestroyed() || event.sender !== win.webContents) throw new Error('取色窗口已关闭')
  return captureFrame(event.sender, win.getContentSize())
})

ipcMain.handle('window:capture', async () => {
  if (!win) return null
  const image = await win.webContents.capturePage()
  const result = await dialog.showSaveDialog(win, {
    title: '导出画布截图',
    defaultPath: path.join(app.getPath('pictures'), `refboard-${Date.now()}.png`),
    filters: [{ name: 'PNG 图片', extensions: ['png'] }]
  })
  if (result.canceled || !result.filePath) return null
  await fsp.writeFile(result.filePath, image.toPNG())
  return result.filePath
})

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    const filePath = projectArgument(argv || [])
    if (filePath) {
      if (!win || win.webContents.isLoadingMainFrame()) pendingOpenProject = filePath
      else win.webContents.send('project:open-request', filePath)
    }
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    loadPrefs()
    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    // A frameless toggle rebuilds the window; never quit in the middle of it
    if (rebuilding) return
    app.quit()
  })
}
