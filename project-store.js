'use strict'
const fs = require('node:fs/promises')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
let queue = Promise.resolve()
// Serialize saves and replace only after a complete flushed write. A failed
// write cannot truncate the previous project; temporary files stay beside it.
function saveAtomic(target, data) {
  const run = async () => {
    const tmp = path.join(path.dirname(target), '.' + path.basename(target) + '.' + randomUUID() + '.tmp')
    let file
    try {
      const json = JSON.stringify(data, null, 2)
      file = await fs.open(tmp, 'wx')
      await file.writeFile(json, 'utf8')
      await file.sync()
      await file.close()
      file = null
      await fs.rename(tmp, target)
    } finally {
      if (file) await file.close().catch(() => {})
      await fs.unlink(tmp).catch(() => {})
    }
  }
  const result = queue.then(run)
  queue = result.catch(() => {})
  return result
}
module.exports = { saveAtomic }
