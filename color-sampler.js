'use strict'

// Snapshot the composited page once, so video pixels cannot move under the user.
async function captureFrame(contents, size) {
  if (!Array.isArray(size) || size.length!==2 || !size.every(v=>Number.isInteger(v)&&v>0)) throw new Error('取色窗口尺寸无效')
  const image = await contents.capturePage({ x:0, y:0, width:size[0], height:size[1] }, { stayHidden:true })
  if (image.isEmpty()) throw new Error('画面暂时无法取色，请重试')
  return image.toDataURL()
}

module.exports = { captureFrame }
