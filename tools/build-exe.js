'use strict'
const path = require('path')
const { execFileSync } = require('child_process')
const root = path.resolve(__dirname, '..')
const node = process.execPath
execFileSync(node, [path.join(root, 'pack.js')], { cwd: root, stdio: 'inherit', windowsHide: true })
const builder = require.resolve('electron-builder/cli.js')
execFileSync(node, [builder, '--prepackaged', path.join(root, 'dist', 'RefBoard'), '--win', 'portable', '--x64', '--config', path.join(root, 'electron-builder.json')], {
  cwd: root, stdio: 'inherit', windowsHide: true,
  env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' }
})
