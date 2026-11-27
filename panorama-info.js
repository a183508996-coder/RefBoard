'use strict'
const fs=require('node:fs/promises')
const cache=new Map()
function parsePanoramaMetadata(text) {
  const prefixes=new Set(['GPano'])
  for(const m of text.matchAll(/xmlns:([\w-]+)\s*=\s*["']http:\/\/ns\.google\.com\/photos\/1\.0\/panorama\/["']/g))prefixes.add(m[1])
  const result={}
  for(const name of ['ProjectionType','UsePanoramaViewer','FullPanoWidthPixels','FullPanoHeightPixels','CroppedAreaImageWidthPixels','CroppedAreaImageHeightPixels','CroppedAreaLeftPixels','CroppedAreaTopPixels']){
    for(const prefix of prefixes){
      const key=prefix+':'+name
      const m=new RegExp(key+'\\s*=\\s*["\']([^"\']+)["\']').exec(text)||new RegExp('<'+key+'(?:\\s[^>]*)?>([^<]+)</'+key+'>').exec(text)
      if(m){result[name]=m[1].trim();break}
    }
  }
  return result
}
async function readPanoramaMetadata(filePath) {
  const stat=await fs.stat(filePath),key=filePath+'|'+stat.size+'|'+stat.mtimeMs
  if(cache.has(key))return cache.get(key)
  const file=await fs.open(filePath,'r')
  try{
    // Bound metadata IO; never load a large panorama just to decorate its card.
    const size=Math.min(stat.size,256*1024),bytes=Buffer.alloc(size)
    await file.read(bytes,0,size,0)
    const result=parsePanoramaMetadata(bytes.toString('utf8'))
    if(cache.size>=256)cache.delete(cache.keys().next().value)
    cache.set(key,result);return result
  }finally{await file.close()}
}
module.exports={parsePanoramaMetadata,readPanoramaMetadata}
