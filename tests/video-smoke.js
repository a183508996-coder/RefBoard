(async()=>{
 const checks=[],errors=[];const check=(s,v)=>{if(!v)throw Error(s);checks.push(s)}
 const delay=ms=>new Promise(r=>setTimeout(r,ms));const wait=async f=>{for(let i=0;i<250;i++){if(f())return;await delay(40)}throw Error('timeout')}
 window.addEventListener('error',e=>errors.push(e.message));window.addEventListener('unhandledrejection',e=>errors.push(String(e.reason)))
 try{
  const first=window.REFBOARD_VIDEO_FIXTURES.first,second=first.replace('_00_','_10_')
  const spec=await window.api.panoramaSources(second);check('both lens paths are resolved in front/back order',spec.dual&&spec.paths.length===2&&spec.paths[0].includes('_00_'))
  addPaths([first,second]);check('dropping a pair creates a single board card',state.items.length===1)
  const card=state.items[0];await card.ready;await wait(()=>card.media.readyState>=2)
  check('INSV imports as video and receives 360 badge',card.type==='video'&&card.pano&&!!card.badge)
  await openPanorama(card);check('dual lens viewer opens',PanoView.isOpen()&&PanoVideo.active?.videos.length===2)
  const provider=PanoVideo.active;await provider.seek(5)
  check('seeking aligns both lenses',provider.videos.every(v=>Math.abs(v.currentTime-5)<.04))
  await provider.play();await delay(650);await provider.freeze()
  check('both lenses advance in playback',provider.videos.every(v=>v.currentTime>5.3))
  check('capture freezes synchronized lenses',provider.videos.every(v=>v.paused)&&Math.abs(provider.videos[0].currentTime-provider.videos[1].currentTime)<.04)
  await delay(70)
  const shot=await PanoView.capture(1280,'1x');check('perspective frame renders from raw pair',shot&&shot.width===1280&&shot.url.startsWith('data:image/png'))
  const image=new Image();image.src=shot.url;await image.decode();const cv=document.createElement('canvas');cv.width=32;cv.height=32;const ctx=cv.getContext('2d');ctx.drawImage(image,0,0,32,32);const px=ctx.getImageData(0,0,32,32).data
  let intensity=0;for(let i=0;i<px.length;i+=4)intensity+=px[i]+px[i+1]+px[i+2]
  check('capture contains decoded scene rather than a black texture',intensity>30000)
  const larger=FrameScale.render(image,2);check('frame can be upscaled to 2x dimensions',larger.width===image.naturalWidth*2&&larger.height===image.naturalHeight*2)
  const saved=await window.api.saveCapture(shot.url,'insta-pano-030')
  const largeSaved=await window.api.saveCapture(larger.toDataURL(),'insta-pano-030-2x')
  const before=state.items.length;await addSnapshot(shot.url,card,shot.width/shot.height,'pano-test');check('grabbed image is added to board',state.items.length===before+1&&state.items.at(-1).type==='image')
  const captureCard=state.items.at(-1);await captureCard.ready
  FrameScale.open(captureCard.media,url=>addSnapshot(url,captureCard,captureCard.natW/captureCard.natH,'upscale-ui'))
  const dialog=document.querySelector('.upscale-dialog');check('captured image opens resolution dialog',dialog.open)
  const scale=document.getElementById('upscale-scale');scale.value='4';scale.dispatchEvent(new Event('change'))
  const modalCount=state.items.length;window.dispatchEvent(new KeyboardEvent('keydown',{key:'Delete',bubbles:true}))
  check('resolution dialog prevents destructive board shortcuts',state.items.length===modalCount)
  document.getElementById('upscale-create').click();await wait(()=>!dialog.open&&state.items.length===modalCount+1);await state.items.at(-1).ready
  check('4x resolution dialog generates a larger separate image',state.items.at(-1).natW===captureCard.natW*4&&state.items.includes(captureCard))
  const ownedVideos=[...provider.videos];PanoView.close();check('closing releases both video decoders',!PanoView.isOpen()&&!PanoVideo.active&&ownedVideos.every(v=>!v.getAttribute('src')))
  const stale=PanoVideo.open(first);PanoView.close();await stale;check('closing during load cannot reopen video',!PanoView.isOpen()&&!PanoVideo.active)
  const fixture=window.REFBOARD_VIDEO_FIXTURES.standard
  await PanoVideo.open(fixture);check('standard equirectangular MP4 opens without conversion',PanoView.isOpen()&&PanoVideo.active.videos.length===1)
  await PanoVideo.active.seek(1);const single=await PanoView.capture(1280,'1x');check('standard panorama video supports grabbing frames',single?.width===1280)
  PanoView.close()
  const flat=createItem({type:'video',path:fixture,w:400,h:200});await flat.ready;await wait(()=>flat.media.readyState>=2);selectOnly(flat)
  const grabCount=state.items.length;document.getElementById('vb-grab-scale').value='2';document.getElementById('vb-grab').click()
  await wait(()=>state.items.length===grabCount+1);await state.items.at(-1).ready
  check('ordinary video frame grab honors 2x resolution selector',state.items.at(-1).natW===flat.media.videoWidth*2)
  const size=FrameScale.dimensions(7680,3840,4);check('upscale clamps huge requests to pixel and side limits',size.width<=8192&&size.width*size.height<=33554432)
  const data=serialize();check('INSV project roundtrip retains media type and source paths',data.items.some(i=>i.type==='video'&&i.path===first))
  check('no uncaught renderer errors',errors.length===0)
  return{ok:true,checks,errors,saved,largeSaved,pixels:shot.width*shot.height}
 }catch(e){PanoView.close();return{ok:false,checks,errors,error:e.stack}}
})()
