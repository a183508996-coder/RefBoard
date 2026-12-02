const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('fs/promises'),os=require('os'),path=require('path')
const {saveClipboardImage}=require('../clipboard-image')

test('empty clipboard creates no files; pasted images persist independently with unique names',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'refboard-clipboard-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true}))
  const empty={read:async()=>[{types:['text/plain']}]}
  assert.equal(await saveClipboardImage(empty,dir),null)
  assert.deepEqual(await fs.readdir(dir),[])
  const png=Buffer.from('png-fixture'),image={read:async()=>[{types:['text/plain','image/png'],getType:async()=>new Blob([png])}]}
  const decoder={createFromBuffer:bytes=>{assert.deepEqual(bytes,png);return{isEmpty:()=>false,toPNG:()=>png}}}
  const files=await Promise.all([saveClipboardImage(image,dir,decoder),saveClipboardImage(image,dir,decoder)])
  assert.notEqual(files[0],files[1])
  for(const file of files){assert.equal(path.dirname(file),path.join(dir,'captures'));assert.deepEqual(await fs.readFile(file),png)}
  await saveClipboardImage(empty,dir)
  assert.equal((await fs.readdir(path.join(dir,'captures'))).length,2)
  await assert.rejects(saveClipboardImage(image,dir,{createFromBuffer:()=>({isEmpty:()=>true})}),/无法解码/)
})
