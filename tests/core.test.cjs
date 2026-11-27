const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const core = require('../renderer/board-core')
const { saveAtomic } = require('../project-store')
const image = (id, patch = {}) => ({ id, type: 'image', path: 'C:/参考/a.png', x: 0, y: 0, w: 100, h: 80, ...patch })

test('legacy v3 projects remain readable; defaults and camera values are bounded', () => {
  const d = core.validateBoard({ version: 3, camera: { zoom: -5, x: Infinity }, items: [image(1)] })
  assert.equal(d.camera.zoom, .02)
  assert.equal(d.camera.x, 0)
  assert.equal(d.items[0].tag, '')
  assert.equal(d.items[0].anchor, null)
})
test('reject malformed files, duplicate IDs, unsupported versions before load', () => {
  for (const data of [{}, { items: {} }, { items: [null] }, { items: [image(1), image(1)] },
    { version: 99, items: [] }, { items: [{ type: 'image' }] }, { items: [{ id: 1, type: 'unknown' }] },
    { items: [], ink: [{ p: [[1, NaN]] }] }]) assert.throws(() => core.validateBoard(data))
})
test('tags and anchors roundtrip; unsafe markup remains literal data', () => {
  const item = image(1, { tag: '  <img onerror=x>材质  ', anchor: { x: .25, y: .75 }, rot: 30 })
  const result = core.validateBoard(JSON.parse(JSON.stringify({ version: 4, items: [item] }))).items[0]
  assert.equal(result.tag, '<img onerror=x>材质')
  assert.deepEqual(result.anchor, { x: .25, y: .75 })
})
test('anchor click inverse transform is correct across rotations and scaling', () => {
  for (const rot of [0, 30, 90, 180, -45, 359]) {
    const it = image(1, { x: -250, y: 300, w: 670, h: 230, rot, anchor: { x: .17, y: .83 } })
    const off = core.anchorOffset(it)
    const actual = core.anchorFromWorld(it, { x: it.x + off.x, y: it.y + off.y })
    assert.ok(Math.abs(actual.x - .17) < 1e-10)
    assert.ok(Math.abs(actual.y - .83) < 1e-10)
  }
})
test('horizontal and vertical anchor layouts align rotated points without overlap', () => {
  for (const axis of ['h', 'v']) {
    const list = [image(1, { anchor: { x: .1, y: .8 } }), image(2, { w: 360, h: 70, rot: 43, anchor: { x: .9, y: .2 } }), image(3, { rot: -70, anchor: { x: .3, y: .3 } })]
    const result = core.anchorLayout(list, axis)
    const points = result.map(({ it, x, y }) => ({ x: x + core.anchorOffset(it).x, y: y + core.anchorOffset(it).y }))
    for (const p of points) assert.ok(Math.abs(p[axis === 'h' ? 'y' : 'x'] - points[0][axis === 'h' ? 'y' : 'x']) < 1e-9)
    for (let i = 1; i < result.length; i++) {
      const prev = result[i - 1], curr = result[i], dim = axis === 'h' ? 'w' : 'h', coord = axis === 'h' ? 'x' : 'y'
      const end = prev[coord] + prev.it[dim] / 2 + core.rotatedBounds(prev.it)[dim] / 2
      const start = curr[coord] + curr.it[dim] / 2 - core.rotatedBounds(curr.it)[dim] / 2
      assert.ok(Math.abs(start - end - 24) < 1e-9)
    }
  }
})
test('atomic saves serialize, preserve originals on failure, and clean temp files', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'refboard-save-test-'))
  try {
    const target = path.join(dir, 'board.refboard')
    await saveAtomic(target, { items: [], seq: 0 })
    const circular = {}; circular.x = circular
    await assert.rejects(saveAtomic(target, circular))
    assert.equal(JSON.parse(await fs.readFile(target)).seq, 0)
    await Promise.all([1, 2, 3].map(seq => saveAtomic(target, { items: [], seq })))
    assert.equal(JSON.parse(await fs.readFile(target)).seq, 3)
    assert.deepEqual(await fs.readdir(dir), ['board.refboard'])
    await fs.mkdir(path.join(dir, 'directory.refboard'))
    await assert.rejects(saveAtomic(path.join(dir, 'directory.refboard'), {}))
    assert.ok((await fs.stat(path.join(dir, 'directory.refboard'))).isDirectory())
    assert.equal((await fs.readdir(dir)).filter(f => f.endsWith('.tmp')).length, 0)
  } finally { await fs.rm(dir, { recursive: true, force: true }) }
})
test('Save As opens a new dialog even with a current path; cancel preserves file', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'refboard-ipc-test-'))
  try {
    const handlers = new Map(), dialogs = []
    let cancel = false
    const electron = { app: { requestSingleInstanceLock: () => true, quit() {}, on() {}, whenReady: () => ({ then() {} }), getPath: () => dir },
      ipcMain: { handle: (key, cb) => handlers.set(key, cb), on() {} }, BrowserWindow: {}, Menu: {}, clipboard: {}, screen: {},
      dialog: { showSaveDialog: async () => { dialogs.push(true); return cancel ? { canceled: true } : { filePath: path.join(dir, 'copy.refboard') } } } }
    const mainFile = path.resolve(__dirname, '../main.js'), req = createRequire(mainFile)
    vm.runInNewContext(await fs.readFile(mainFile, 'utf8'), { require: n => n === 'electron' ? electron : req(n), __dirname: path.dirname(mainFile), process, console, Buffer, setTimeout, clearTimeout })
    const save = handlers.get('project:save'), original = path.join(dir, 'original.refboard')
    await save({}, { items: [], note: 'original' }, original)
    await save({}, { items: [], note: 'copy' }, original, true)
    assert.equal(dialogs.length, 1)
    assert.equal(JSON.parse(await fs.readFile(original)).note, 'original')
    assert.equal(JSON.parse(await fs.readFile(path.join(dir, 'copy.refboard'))).note, 'copy')
    cancel = true
    assert.equal(await save({}, { items: [], note: 'cancel' }, original, true), null)
    assert.equal(JSON.parse(await fs.readFile(original)).note, 'original')
  } finally { await fs.rm(dir, { recursive: true, force: true }) }
})
