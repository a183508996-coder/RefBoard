'use strict'
// PureRef 2.x format: docs/PUR-IMPORT.md. Independent read-only implementation.
const fs=require('fs'),fsp=fs.promises,path=require('path'),crypto=require('crypto')
const {DatabaseSync}=require('node:sqlite')
const {once}=require('events')
const ID=[1,0,0,1,0,0],MAX_ITEMS=20000,MAX_IMAGE=320*1024*1024
function fail(message){throw new Error(message)}
function stringBE(buf,offset,max=256){
  if(offset+4>buf.length)fail('PureRef 文件头不完整')
  const n=buf.readUInt32BE(offset)
  if(n>max||n%2||offset+4+n>buf.length)fail('PureRef 字符串长度无效')
  return{value:Buffer.from(buf.subarray(offset+4,offset+4+n)).swap16().toString('utf16le'),end:offset+4+n}
}
function header(buf,size){
  const version=stringBE(buf,0,32)
  if(!/^2\.[01]$/.test(version.value))fail('目前支持 PureRef 2.0 / 2.1 格式；旧版请先用 PureRef 2 另存为新格式')
  const dbSize=Number(buf.readBigUInt64BE(version.end+4))
  const app=stringBE(buf,version.end+12,64),sum=stringBE(buf,app.end,64)
  if(!/^[a-f\d]{32}$/i.test(sum.value)||sum.end+4>buf.length)fail('PureRef 校验字段无效')
  const chunk=sum.end+4+buf.readUInt32BE(sum.end)
  if(!Number.isSafeInteger(dbSize)||dbSize<512||chunk<sum.end+4||chunk>=dbSize||size!==dbSize+chunk||dbSize>8*1024**3)fail('PureRef 文件大小或容器边界无效')
  return{version:version.value,appVersion:app.value,dbSize,chunk,hashFrom:sum.end,checksum:sum.value.toLowerCase()}
}
function bytes(v){if(typeof v==='string')return Buffer.from(v,'latin1');if(v instanceof Uint8Array)return Buffer.from(v);return null}
function transform(v){
  if(v==null)return ID.slice()
  const b=bytes(v)
  if(!b||b.length!==77||b.readUInt32BE(0)!==80)fail('无法识别 PureRef 变换数据')
  const m=Array.from({length:9},(_,i)=>b.readDoubleBE(5+i*8))
  if(!m.every(Number.isFinite)||Math.abs(m[2])+Math.abs(m[5])+Math.abs(m[8]-1)>1e-8)fail('不支持透视变换')
  return[m[0],m[1],m[3],m[4],m[6],m[7]]
}
function multiply(a,b){return[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]]}
const point=(m,x,y)=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]]
function inverse(m){const d=m[0]*m[3]-m[1]*m[2];if(Math.abs(d)<1e-12)fail('变换比例为零');return[m[3]/d,-m[1]/d,-m[2]/d,m[0]/d,(m[2]*m[5]-m[3]*m[4])/d,(m[1]*m[4]-m[0]*m[5])/d]}
function cropRect(value,imgTransform,width,height){
  if(value==null)return{x:0,y:0,w:width,h:height}
  const b=bytes(value);if(!b||b.length<5)fail('裁剪数据无效')
  let o=5;const type=b.readUInt32BE(0)
  if(type===1024||type===65536){if(o+4>b.length)fail('裁剪数据不完整');const n=b.readUInt32BE(o);o+=4;if(n>128||o+n>b.length||b.subarray(o,o+n).toString('latin1')!=='QPainterPath\0')fail('未知裁剪类型');o+=n}else fail('未知裁剪类型')
  if(o+4>b.length)fail('裁剪数据不完整');const count=b.readUInt32BE(o);o+=4
  if(count===0)return{x:0,y:0,w:width,h:height}
  if(count!==5||o+count*20+8>b.length)fail('暂不支持非矩形裁剪')
  const inv=inverse(imgTransform),pts=[]
  for(let i=0;i<count;i++,o+=20){if(b.readInt32BE(o)!==(i===0?0:1))fail('暂不支持曲线裁剪');const p=point(inv,b.readDoubleBE(o+4),b.readDoubleBE(o+12));if(!p.every(Number.isFinite))fail('裁剪坐标无效');pts.push(p)}
  const x=Math.min(...pts.map(p=>p[0])),y=Math.min(...pts.map(p=>p[1])),r=Math.max(...pts.map(p=>p[0])),d=Math.max(...pts.map(p=>p[1]))
  if(pts.some(p=>(Math.abs(p[0]-x)>1e-4&&Math.abs(p[0]-r)>1e-4)||(Math.abs(p[1]-y)>1e-4&&Math.abs(p[1]-d)>1e-4)))fail('暂不支持斜裁剪')
  if(x<-.01||y<-.01||r>width+.01||d>height+.01||r-x<.01||d-y<.01)fail('裁剪范围超出图片')
  return{x:Math.max(0,x),y:Math.max(0,y),w:Math.min(width,r)-Math.max(0,x),h:Math.min(height,d)-Math.max(0,y)}
}
function placement(matrix,crop){
  const sx=Math.hypot(matrix[0],matrix[1]),det=matrix[0]*matrix[3]-matrix[1]*matrix[2],sy=det/sx
  if(!Number.isFinite(sy)||sx<1e-9||Math.abs(sy)<1e-9||Math.abs(matrix[0]*matrix[2]+matrix[1]*matrix[3])>sx*Math.hypot(matrix[2],matrix[3])*1e-6)fail('暂不支持倾斜或零比例变换')
  const center=point(matrix,crop.x+crop.w/2,crop.y+crop.h/2),w=crop.w*sx,h=crop.h*Math.abs(sy)
  if(![...center,w,h].every(Number.isFinite)||w>1e6||h>1e6||w<16||h<16||center.some(n=>Math.abs(n)>9e7))fail('素材尺寸或位置超出画布范围')
  return{x:center[0]-w/2,y:center[1]-h/2,w,h,rot:Math.atan2(matrix[1],matrix[0])*180/Math.PI,flipY:sy<0}
}
function textOnly(s){return String(s||'').replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi,'').replace(/<br\s*\/?\s*>|<\/p\s*>|<\/div\s*>/gi,'\n').replace(/<[^>]*>/g,'').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,(_,v)=>{const known={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};if(known[v])return known[v];const n=v[1].toLowerCase()==='x'?parseInt(v.slice(2),16):Number(v.slice(1));return n>0&&n<=0x10ffff?String.fromCodePoint(n):''}).trim().slice(0,200000)}
const extensions=new Map([['png','png'],['jpg','jpg'],['jpeg','jpg'],['webp','webp'],['gif','gif'],['bmp','bmp'],['avif','avif'],['svg','svg'],['heic','heic'],['heif','heif']])
async function importPur(file,jobDir,progress=()=>{}){
  const stat=await fsp.stat(file);if(!stat.isFile()||stat.size<128)fail('PureRef 文件过小')
  const fd=await fsp.open(file,'r');let h;try{const b=Buffer.alloc(Math.min(stat.size,4096));await fd.read(b,0,b.length,0);h=header(b,stat.size)}finally{await fd.close()}
  progress({phase:'校验文件',done:0,total:stat.size})
  const hash=crypto.createHash('md5');let checked=0;for await(const chunk of fs.createReadStream(file,{start:h.hashFrom})){hash.update(chunk);checked+=chunk.length;progress({phase:'校验文件',done:checked,total:stat.size-h.hashFrom})}
  if(hash.digest('hex')!==h.checksum)fail('PureRef 文件校验失败，文件可能损坏或尚未保存完成')
  const dbFile=path.join(jobDir,'scene.sqlite'),out=fs.createWriteStream(dbFile,{flags:'wx'});let streamError
  out.on('error',e=>{streamError=e})
  try{
    for(const [start,end] of [[h.dbSize,stat.size-1],[h.chunk,h.dbSize-1]])for await(const chunk of fs.createReadStream(file,{start,end})){if(streamError)throw streamError;if(!out.write(chunk))await once(out,'drain')}
    out.end();await new Promise((resolve,reject)=>{out.once('finish',resolve);out.once('error',reject)})
  }catch(e){out.destroy();throw e}
  const signature=Buffer.alloc(16),dbfd=await fsp.open(dbFile,'r');try{await dbfd.read(signature,0,16,0)}finally{await dbfd.close()}
  if(signature.toString('latin1')!=='SQLite format 3\0')fail('PureRef 内部数据库无效')
  const db=new DatabaseSync(dbFile,{readOnly:true,allowExtension:false,enableDoubleQuotedStringLiterals:false})
  try{
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;')
    const tables=new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND rootpage>0").all().map(r=>r.name))
    for(const t of ['images','items','items_images'])if(!tables.has(t))fail('PureRef 场景缺少必要数据表')
    const rows=db.prepare(`SELECT id,parent,transform,z,opacity,locked,name FROM items LIMIT ${MAX_ITEMS+1}`).all()
    if(rows.length>MAX_ITEMS)fail('PureRef 场景素材过多')
    const images=db.prepare(`SELECT id,width,height,format,source_type,source,length(data) size,checksum FROM images LIMIT ${MAX_ITEMS+1}`).all()
    if(images.length>MAX_ITEMS)fail('PureRef 场景图片过多')
    const warnings=new Map(),warn=msg=>warnings.set(msg,(warnings.get(msg)||0)+1),assets=new Map(),byId=new Map(rows.map(r=>[r.id,r])),worlds=new Map()
    const world=(id,chain=new Set())=>{if(worlds.has(id))return worlds.get(id);if(chain.size>256||chain.has(id))fail('PureRef 分组关系存在循环');const r=byId.get(id);if(!r)fail('PureRef 分组引用不存在');chain.add(id);let m=transform(r.transform),opacity=r.opacity==null?1:Number(r.opacity);if(!Number.isFinite(opacity)||opacity<0||opacity>1)fail('透明度无效');if(r.parent!=null&&r.parent!==-1){const p=world(r.parent,chain);m=multiply(p.matrix,m);opacity*=p.opacity}const v={matrix:m,opacity};worlds.set(id,v);return v}
    const assetsDir=path.join(jobDir,'assets');await fsp.mkdir(assetsDir)
    const payload=db.prepare('SELECT data FROM images WHERE id=?')
    let n=0
    for(const r of images){
      progress({phase:'提取图片',done:n++,total:images.length})
      const ext=extensions.get(String(r.format||'').toLowerCase());if(!ext){warn('不支持的图片格式');continue}
      if(!Number.isFinite(r.width)||!Number.isFinite(r.height)||r.width<1||r.height<1||r.width*r.height>150000000){warn('图片尺寸无效或过大');continue}
      const target=path.join(assetsDir,`image-${r.id}.${ext}`)
      if(r.size>0){
        if(r.size>MAX_IMAGE){warn('单张图片超过 320 MB');continue}
        const data=payload.get(r.id).data
        if(r.checksum&&/^[a-f\d]{32}$/i.test(r.checksum)&&crypto.createHash('md5').update(data).digest('hex')!==r.checksum.toLowerCase()){warn('图片校验失败');continue}
        await fsp.writeFile(target,data,{flag:'wx'})
      }else{
        const candidates=[r.source,path.join(path.dirname(file),path.basename(String(r.source||'')))]
        let copied=false
        for(const candidate of candidates){if(typeof candidate!=='string'||!path.isAbsolute(candidate)||/^\\\\/.test(candidate))continue;try{const st=await fsp.stat(candidate);if(!st.isFile()||st.size>MAX_IMAGE||st.size<1)continue;await fsp.copyFile(candidate,target,fs.constants.COPYFILE_EXCL);copied=true;break}catch{}}
        if(!copied){warn('找不到外链图片');continue}
      }
      assets.set(r.id,{path:target,width:r.width,height:r.height})
    }
    const items=[],imageRows=db.prepare(`SELECT id,image,image_transform,image_bounds,flags FROM items_images LIMIT ${MAX_ITEMS+1}`).all()
    if(imageRows.length>MAX_ITEMS)fail('PureRef 场景图片对象过多')
    for(const r of imageRows){
      const source=assets.get(r.image);if(!source){warn('图片素材缺失');continue}
      try{
        const item=byId.get(r.id);if(!item)fail('图片对象没有基础数据')
        const wm=world(r.id),im=transform(r.image_transform),crop=cropRect(r.image_bounds,im,source.width,source.height),p=placement(multiply(wm.matrix,im),crop)
        const needsBake=p.flipY||wm.opacity!==1||Math.abs(crop.x)+Math.abs(crop.y)+Math.abs(crop.w-source.width)+Math.abs(crop.h-source.height)>.001
        const {flipY,...pos}=p
        items.push({id:r.id+1,type:'image',path:source.path,...pos,z:Number(item.z)||1,...(needsBake?{purRaster:{...crop,flipY,opacity:wm.opacity}}:{})})
        if(item.locked)warn('素材锁定状态未保留')
      }catch(e){warn('跳过特殊图片：'+e.message)}
    }
    if(tables.has('items_notes'))for(const note of db.prepare(`SELECT id,text,text_color FROM items_notes LIMIT ${MAX_ITEMS+1}`).iterate()){
      try{const text=textOnly(note.text);if(!text)continue;const m=world(note.id).matrix,p=point(m,0,0),font=Number(String(note.text).match(/font-size:\s*([\d.]+)pt/i)?.[1]||18)*4/3*Math.hypot(m[0],m[1]);items.push({id:note.id+1,type:'text',text,x:p[0],y:p[1],w:600,fontSize:Math.min(400,Math.max(8,font)),color:/^#[\da-f]{6}$/i.test(note.text_color)?note.text_color:'#ffffff',z:Number(byId.get(note.id)?.z)||1});warn('文字已转为纯文本，富文本样式未保留')}catch(e){warn('跳过特殊文字：'+e.message)}
    }
    if(tables.has('items_groups')&&db.prepare('SELECT COUNT(*) n FROM items_groups').get().n)warn('分组已展开为平面素材，保留世界坐标')
    if(tables.has('items_drawings')&&db.prepare('SELECT COUNT(*) n FROM items_drawings').get().n)warn('手绘笔迹暂不支持导入')
    if(!items.length)fail('没有可导入的图片或文字'+(warnings.size?'：'+[...warnings.keys()].join('；'):''))
    items.sort((a,b)=>a.z-b.z||a.id-b.id).forEach((it,i)=>{it.z=i+1})
    return{data:{version:4,items,ink:[],camera:{x:0,y:0,zoom:1}},summary:{version:h.version,appVersion:h.appVersion,imageAssets:assets.size,imageItems:items.filter(i=>i.type==='image').length,notes:items.filter(i=>i.type==='text').length,totalItems:rows.length,warnings:[...warnings].map(([message,count])=>({message,count}))}}
  }finally{db.close();await fsp.unlink(dbFile).catch(()=>{})}
}
module.exports={header,transform,multiply,point,inverse,cropRect,placement,textOnly,importPur}
