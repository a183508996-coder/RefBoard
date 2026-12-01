const {test}=require('node:test'),assert=require('node:assert/strict')
const {captureFrame}=require('../color-sampler')
test('color capture snapshots the full composited page once and keeps the window hidden',async()=>{
 const captures=[]
 const contents={capturePage:async(rect,options)=>{captures.push({rect,options});return{isEmpty:()=>false,toDataURL:()=>'data:image/png;base64,fixture'}}}
 assert.equal(await captureFrame(contents,[800,600]),'data:image/png;base64,fixture')
 assert.deepEqual(captures,[{rect:{x:0,y:0,width:800,height:600},options:{stayHidden:true}}])
 for(const size of [[0,20],[100,NaN],[-1,200],null])await assert.rejects(captureFrame(contents,size))
 assert.equal(captures.length,1)
 await assert.rejects(captureFrame({capturePage:async()=>({isEmpty:()=>true})},[800,600]),/暂时无法/)
})
