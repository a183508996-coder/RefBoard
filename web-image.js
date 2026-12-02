'use strict'
const fs=require('fs/promises'),path=require('path'),{randomUUID}=require('crypto')
const MAX_BYTES=64*1024*1024
function formatOf(data){
 const b=Buffer.from(data)
 if(b.length>=8&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return'png'
 if(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255)return'jpg'
 if(b.length>=6&&/^GIF8[79]a$/.test(b.subarray(0,6).toString('ascii')))return'gif'
 if(b.length>=12&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP')return'webp'
 if(b.length>=2&&b.toString('ascii',0,2)==='BM')return'bmp'
 if(b.length>=16&&b.toString('ascii',4,8)==='ftyp'){
  const brands=b.toString('ascii',8,Math.min(b.length,64))
  if(/avif|avis/.test(brands))return'avif'
  if(/heic|heix|hevc|hevx/.test(brands))return'heic'
 }
 const head=b.subarray(0,8192).toString('utf8').replace(/^\uFEFF/,'')
 if(/^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg(?:\s|>)/i.test(head))return'svg'
 throw Error('拖入的内容不是受支持的图片，请直接拖动网页图片，或复制图片后按 Ctrl+V')
}
function validateURL(value){
 if(typeof value!=='string'||value.length>100000000)throw Error('图片地址无效或过长')
 let url;try{url=new URL(value)}catch{throw Error('图片地址无效')}
 if(!['http:','https:','data:'].includes(url.protocol)||url.username||url.password)throw Error('仅支持网页图片地址或图片数据')
 return url
}
function dataImage(url,maxBytes){
 const match=/^data:(image\/(?:png|jpeg|jpg|gif|webp|bmp|avif|svg\+xml|heic|heif))(?:;charset=[\w-]+)?(;base64)?,([\s\S]*)$/i.exec(url)
 if(!match)throw Error('不支持这类内嵌图片')
 if(match[3].length>Math.ceil(maxBytes*1.4)+4096)throw Error('网页图片超过 64 MB')
 let b
 try{b=match[2]?Buffer.from(match[3],'base64'):Buffer.from(decodeURIComponent(match[3]),'utf8')}catch{throw Error('内嵌图片数据无效')}
 if(b.length>maxBytes)throw Error('网页图片超过 64 MB')
 return b
}
async function saveWebImage(payload,root,fetchImage,options={}){
 const maxBytes=options.maxBytes||MAX_BYTES,timeoutMs=options.timeoutMs||30000
 let data
 if(payload?.bytes instanceof Uint8Array){
  if(payload.bytes.byteLength>maxBytes)throw Error('网页图片超过 64 MB')
  data=Buffer.from(payload.bytes)
 }else{
  const url=validateURL(payload?.url)
  if(url.protocol==='data:')data=dataImage(payload.url,maxBytes)
  else{
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs)
   try{
    const response=await fetchImage(url.href,{signal:controller.signal,credentials:'omit',redirect:'follow',headers:{Accept:'image/avif,image/webp,image/*,*/*;q=0.5'}})
    if(!response.ok){await response.body?.cancel().catch(()=>{});throw Error([401,403].includes(response.status)?'网站拒绝访问图片，请在网页复制图片后按 Ctrl+V':`图片下载失败（HTTP ${response.status}）`)}
    if(response.url&&!['http:','https:'].includes(new URL(response.url).protocol))throw Error('图片重定向地址无效')
    if(Number(response.headers.get('content-length'))>maxBytes){await response.body?.cancel().catch(()=>{});throw Error('网页图片超过 64 MB')}
    if(!response.body)throw Error('网站没有返回图片数据')
    const reader=response.body.getReader(),chunks=[];let size=0
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes){await reader.cancel();throw Error('网页图片超过 64 MB')}chunks.push(Buffer.from(value))}}
    finally{reader.releaseLock()}
    data=Buffer.concat(chunks,size)
   }catch(e){if(controller.signal.aborted)throw Error('图片下载超时，请稍后重试或复制图片后按 Ctrl+V');if(e instanceof TypeError)throw Error('无法下载网页图片，请检查网络或复制图片后按 Ctrl+V');throw e}
   finally{clearTimeout(timer)}
  }
 }
 if(!data?.length)throw Error('没有可读取的图片数据')
 const ext=formatOf(data);await fs.mkdir(root,{recursive:true})
 const file=path.join(root,`web-${randomUUID()}.${ext}`)
 try{await fs.writeFile(file,data,{flag:'wx'})}catch(e){await fs.unlink(file).catch(()=>{});throw e}
 return file
}
async function discardWebImage(file,root){
 if(typeof file!=='string'||path.dirname(path.resolve(file))!==path.resolve(root)||!/^web-[\da-f-]+\.(png|jpg|gif|webp|bmp|avif|svg|heic)$/.test(path.basename(file)))throw Error('临时图片路径无效')
 await fs.unlink(file).catch(e=>{if(e.code!=='ENOENT')throw e})
}
module.exports={MAX_BYTES,formatOf,validateURL,dataImage,saveWebImage,discardWebImage}
