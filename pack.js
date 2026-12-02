'use strict'

/* Build the portable Windows folder by hand: take Electron's prebuilt runtime,
   rename the executable, and drop this app plus its runtime dependencies into
   resources/app. No packaging tool, no network — the result is a folder you can
   copy anywhere and run, and it starts faster than a single-file bundle.

   Usage:  node pack.js        ->  dist/RefBoard/RefBoard.exe
*/

const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

const root = __dirname
const electronDir = process.env.REFBOARD_ELECTRON_RUNTIME
  ? path.resolve(process.env.REFBOARD_ELECTRON_RUNTIME)
  : path.join(root, 'node_modules', 'electron', 'dist')
const outDir = path.join(root, 'dist', 'RefBoard')
const appDir = path.join(outDir, 'resources', 'app')

// Everything the app needs at runtime; test fixtures and build scripts stay out
const APP_FILES = ['main.js', 'preload.js', 'ocr.ps1', 'package.json', 'project-store.js', 'preferences.js', 'panorama-info.js', 'insta-pair.js', 'color-sampler.js', 'clipboard-image.js', 'pur-import.js', 'pur-worker.js', 'pur-service.js', 'web-image.js']
const APP_DIRS = ['renderer', 'assets']
const RUNTIME_MODULES = ['heic-decode', 'libheif-js'] // heic-decode is the only dep
const KEEP_LOCALES = ['zh-CN.pak', 'en-US.pak']

function fail(msg) {
  console.error('pack failed:', msg)
  process.exit(1)
}

if (!fs.existsSync(path.join(electronDir, 'electron.exe')) && !fs.existsSync(path.join(electronDir, 'RefBoard.exe'))) {
  fail('找不到 Electron 运行时，请先运行 npm install')
}
if (electronDir === outDir || electronDir.startsWith(outDir + path.sep)) fail('运行时目录不能位于打包输出目录内')
if (!outDir.startsWith(root + path.sep)) fail('输出目录必须位于源码工作区内')

console.log('cleaning', path.relative(root, outDir))
fs.rmSync(outDir, { recursive: true, force: true })
fs.mkdirSync(appDir, { recursive: true })

console.log('copying Electron runtime')
fs.cpSync(electronDir, outDir, { recursive: true })

const exe = path.join(outDir, 'electron.exe')
if (fs.existsSync(exe)) fs.renameSync(exe, path.join(outDir, 'RefBoard.exe'))

// Trim the 55 bundled locales down to the two this app can show
const locales = path.join(outDir, 'locales')
if (fs.existsSync(locales)) {
  for (const name of fs.readdirSync(locales)) {
    if (!KEEP_LOCALES.includes(name)) fs.rmSync(path.join(locales, name), { force: true })
  }
}

// default_app.asar is only used when no app is present
fs.rmSync(path.join(outDir, 'resources', 'default_app.asar'), { force: true })

console.log('copying application')
for (const f of APP_FILES) {
  const src = path.join(root, f)
  if (!fs.existsSync(src)) fail('缺少文件 ' + f)
  fs.copyFileSync(src, path.join(appDir, f))
}
for (const d of APP_DIRS) {
  fs.cpSync(path.join(root, d), path.join(appDir, d), { recursive: true })
}

console.log('embedding application icon')
execFileSync('powershell.exe', [
  '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
  '-File', path.join(root, 'tools', 'build-icon.ps1'),
  '-Png', path.join(root, 'assets', 'refboard-icon.png'),
  '-Ico', path.join(appDir, 'assets', 'refboard-icon.ico'),
  '-Exe', path.join(outDir, 'RefBoard.exe')
], { stdio: 'inherit', windowsHide: true })

console.log('copying runtime modules')
const modulesOut = path.join(appDir, 'node_modules')
fs.mkdirSync(modulesOut, { recursive: true })
for (const m of RUNTIME_MODULES) {
  const local = path.join(root, 'node_modules', m)
  const src = fs.existsSync(local) ? local : path.join(electronDir, 'resources', 'app', 'node_modules', m)
  if (!fs.existsSync(src)) fail('缺少模块 ' + m)
  fs.cpSync(src, path.join(modulesOut, m), { recursive: true })
}

// A .bat fallback: some shells export ELECTRON_RUN_AS_NODE, which would turn
// the app into a plain Node process and exit immediately
fs.writeFileSync(
  path.join(outDir, 'start.bat'),
  [
    '@echo off',
    'cd /d "%~dp0"',
    'set "ELECTRON_RUN_AS_NODE="',
    'set "NODE_OPTIONS="',
    'start "" "%~dp0RefBoard.exe"',
    ''
  ].join('\r\n'),
  'utf8'
)

let bytes = 0
for (const entry of fs.readdirSync(outDir)) {
  const p = path.join(outDir, entry)
  if (fs.statSync(p).isFile()) bytes += fs.statSync(p).size
}
console.log('done ->', path.relative(root, path.join(outDir, 'RefBoard.exe')))
console.log('size  ->', Math.round(bytes / 1024 / 1024) + ' MB (exe + dlls, excluding subfolders)')
