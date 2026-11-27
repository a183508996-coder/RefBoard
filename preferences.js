'use strict'
const { clean } = require('./renderer/shortcuts')
const DEFAULT_PREFS = Object.freeze({ alwaysOnTop:false, frameless:true, defaultVideoMuted:true, defaultVideoLoop:true, defaultVideoRate:1, frameRate:30 })
function sanitizePrefs(values = {}) {
  const result = { ...DEFAULT_PREFS }
  for (const k of ['alwaysOnTop', 'frameless', 'defaultVideoMuted', 'defaultVideoLoop']) if (typeof values[k] === 'boolean') result[k] = values[k]
  if ([.1,.25,.5,1,1.5,2,4].includes(values.defaultVideoRate)) result.defaultVideoRate = values.defaultVideoRate
  if ([24,25,30,50,60].includes(values.frameRate)) result.frameRate = values.frameRate
  result.shortcuts = clean(values.shortcuts)
  return result
}
module.exports = { DEFAULT_PREFS, sanitizePrefs }
