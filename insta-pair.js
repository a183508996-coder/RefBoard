'use strict'
const path = require('path')
const fs = require('fs/promises')
async function resolveInstaPair(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('需要本地素材绝对路径')
  if (!/\.insv$/i.test(file)) return { paths: [file], dual: false }
  const match = /^(.*)_(00|10)_([^\\/]+)\.insv$/i.exec(path.basename(file))
  if (!match) throw new Error('此 INSV 命名暂不支持，请先导出 2:1 全景 MP4')
  const paths = ['00','10'].map(lens => path.join(path.dirname(file), `${match[1]}_${lens}_${match[3]}.insv`))
  for (const p of paths) {
    try { if (!(await fs.stat(p)).isFile()) throw Error() }
    catch { throw new Error('缺少配套镜头文件：' + path.basename(p) + '，请把两份放在同一文件夹') }
  }
  return { paths, dual: true }
}
module.exports = { resolveInstaPair }
