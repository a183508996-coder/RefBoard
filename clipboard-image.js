'use strict'
const fs = require('fs/promises')
const path = require('path')
const { randomUUID } = require('crypto')

async function saveClipboardImage(clipboard, userData, nativeImage) {
  const items = await clipboard.read()
  let bytes = null
  for (const item of items) {
    const type = item.types.includes('image/png') ? 'image/png' : item.types.find(type => type.startsWith('image/'))
    if (!type) continue
    const blob = await item.getType(type)
    bytes = Buffer.from(await blob.arrayBuffer())
    break
  }
  if (!bytes) return null
  const image = nativeImage.createFromBuffer(bytes)
  if (image.isEmpty()) throw new Error('无法解码剪贴板图片')
  const png = image.toPNG()
  if (!png.length) throw new Error('无法读取剪贴板图片')
  const dir = path.join(userData, 'captures')
  await fs.mkdir(dir, { recursive: true })
  const file = path.join(dir, `clipboard-${randomUUID()}.png`)
  await fs.writeFile(file, png, { flag: 'wx' })
  return file
}
module.exports = { saveClipboardImage }
