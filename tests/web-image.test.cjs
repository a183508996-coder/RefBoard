const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),path=require('path'),os=require('os'),http=require('http')
const {saveWebImage,discardWebImage,formatOf,validateURL}=require('../web-image'),sources=require('../renderer/drop-sources')
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64')
test('drag URL parsing accepts image sources, deduplicates URI lists and rejects executable/file/blob URLs',()=>{
 assert.equal(sources.imageURL('//example.com/a.png'),'https://example.com/a.png')
 assert.equal(sources.imageURL('/a','https://example.com/page'),'https://example.com/a')
 for(const s of ['javascript:alert(1)','file:///C:/private.png','blob:https://example.com/id','data:text/html,foo','https://user:pass@example.com/x'])assert.equal(sources.imageURL(s),null)
 assert.deepEqual(sources.collect({uri:'# comment\r\nhttps://example.com/image\r\nhttps://example.com/image',plain:'https://example.com/image'}).urls,['https://example.com/image'])
 assert.equal(sources.collect({plain:Array.from({length:40},(_,i)=>'https://example.com/'+i).join('\n')}).urls.length,20)
 assert.equal(validateURL('https://example.com/no-extension').protocol,'https:')
 assert.throws(()=>validateURL('file:///C:/x.png'),/仅支持/)
})
test('web images persist original bytes through redirects; HTML, failures, oversized and stalled responses leave no partial files',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'refboard-web-'))
 const server=http.createServer((req,res)=>{
  if(req.url==='/redirect'){res.writeHead(302,{Location:'/image'});res.end();return}
  if(req.url==='/denied'){res.writeHead(403);res.end();return}
  if(req.url==='/html'){res.setHeader('Content-Type','image/jpeg');res.end('<html>not an image</html>');return}
  if(req.url==='/large'){res.end(Buffer.alloc(300));return}
  if(req.url==='/slow'){setTimeout(()=>res.end(png),100);return}
  res.setHeader('Content-Type','application/octet-stream');res.end(png)
 })
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await fs.rm(root,{recursive:true,force:true})})
 const base='http://127.0.0.1:'+server.address().port
 const file=await saveWebImage({url:base+'/redirect'},root,fetch)
 assert.equal(path.extname(file),'.png');assert.deepEqual(await fs.readFile(file),png)
 const inline=await saveWebImage({url:'data:image/png;base64,'+png.toString('base64')},root,fetch)
 const bytes=await saveWebImage({bytes:new Uint8Array(png)},root,fetch)
 assert.notEqual(inline,bytes);assert.deepEqual(await fs.readFile(bytes),png)
 for(const [route,pattern,options]of [['/denied',/拒绝/],['/html',/不是/],['/large',/超过/,{maxBytes:100}],['/slow',/超时/,{timeoutMs:10}]])await assert.rejects(saveWebImage({url:base+route},root,fetch,options),pattern)
 assert.equal((await fs.readdir(root)).length,3)
 await assert.rejects(discardWebImage(path.join(root,'../must-not-delete.png'),root),/路径无效/)
 await discardWebImage(file,root);assert.equal((await fs.readdir(root)).length,2)
 assert.equal(formatOf(Buffer.from('GIF89a')),'gif')
})
