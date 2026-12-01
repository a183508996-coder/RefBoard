const {test}=require('node:test'), assert=require('node:assert/strict')
const fs=require('node:fs/promises'), os=require('node:os'), path=require('node:path')
const {resolveInstaPair}=require('../insta-pair')
test('INSV pairing resolves both lenses, rejects missing companions and unsupported layouts',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'refboard-pair-'))
  const first=path.join(dir,'VID_test_00_010.insv'), second=path.join(dir,'VID_test_10_010.insv')
  try{
    await fs.writeFile(first,'fixture');await assert.rejects(resolveInstaPair(first),/缺少配套/)
    await fs.writeFile(second,'fixture')
    assert.deepEqual(await resolveInstaPair(second),{paths:[first,second],dual:true})
    assert.deepEqual(await resolveInstaPair(path.join(dir,'pano.mp4')),{paths:[path.join(dir,'pano.mp4')],dual:false})
    await assert.rejects(resolveInstaPair(path.join(dir,'new-camera.insv')),/命名暂不支持/)
    await assert.rejects(resolveInstaPair('relative.insv'),/绝对路径/)
  }finally{await fs.rm(dir,{recursive:true,force:true})}
})
