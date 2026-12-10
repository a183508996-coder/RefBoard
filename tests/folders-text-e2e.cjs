const fs=require('fs'),path=require('path'),{spawn}=require('child_process')
const root=path.resolve(__dirname,'..'),mode=process.argv[2]||'dev',exe=process.argv[3]||path.join(root,'node_modules/electron/dist/electron.exe'),videoFixture=process.argv[4],delay=ms=>new Promise(r=>setTimeout(r,ms))
;(async()=>{
 const profile=path.join(root,'work','folders-text-'+mode),env={...process.env,REFBOARD_TEST_USER_DATA:profile,REFBOARD_RENDER_OFFSCREEN:'1'};delete env.ELECTRON_RUN_AS_NODE
 const child=spawn(exe,[...(process.argv[3]?[]:[root]),'--remote-debugging-port=49343','--exit-after','75000'],{env,windowsHide:true,stdio:'ignore'}),ended=new Promise(r=>child.on('exit',r))
 let ws;const checks=[],requests=[]
 try{
  let page;for(let i=0;i<180;i++){try{page=(await(await fetch('http://127.0.0.1:49343/json')).json()).find(p=>p.type==='page'&&p.url.endsWith('index.html'));if(page)break}catch{}await delay(100)}if(!page)throw Error('App not ready')
  ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));let id=0;const pending=new Map()
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.method==='Network.requestWillBeSent')requests.push(m.params.request.url);if(pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}})
  const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id,t=setTimeout(()=>reject(Error('CDP timeout: '+method)),20000);pending.set(n,m=>{clearTimeout(t);m.error?reject(Error(JSON.stringify(m.error))):resolve(m.result)});ws.send(JSON.stringify({id:n,method,params}))})
  const ev=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result?.value}
  const wait=async expression=>{for(let i=0;i<180;i++){if(await ev(expression))return;await delay(30)}throw Error('Timeout: '+expression)}
  const check=(name,value)=>{if(!value)throw Error(name);checks.push(name);console.log('CHECK '+checks.length+': '+name)}
  const key=async(key,code,num)=>{for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:num,nativeVirtualKeyCode:num})}
  await wait("document.readyState==='complete'&&typeof RefSettings==='object'");await send('Network.enable');await ev('loadBoard({version:4,items:[]})')
  const image=await ev("(async()=>{const c=document.createElement('canvas');c.width=640;c.height=320;c.getContext('2d').fillStyle='#468fbd';c.getContext('2d').fillRect(0,0,640,320);return await api.saveCapture(c.toDataURL(),'folders-fixture')})()")
  const png=path.join(profile,'unloaded-image.png');fs.copyFileSync(image,png);const paths=[png]
  if(videoFixture){const v=path.join(profile,'unloaded-video.mp4');fs.copyFileSync(videoFixture,v);paths.push(v)}
  await ev('window.testFolder=newFolder({x:340,y:220});true');await send('Input.insertText',{text:'材质与灯光参考'});await key('Enter','Enter',13)
  check('New folder can be named using the real editable field',await ev("testFolder.name==='材质与灯光参考'&&!testFolder.nameEl.isContentEditable"))
  await ev(`addPathsToFolder(testFolder,${JSON.stringify(paths)})`);await delay(150)
  check('Adding media to a closed folder issues zero media requests',requests.filter(u=>/unloaded-(image|video)/.test(u)).length===0&&await ev("testFolder.children.every(i=>i.hidden&&!i.media.getAttribute('src')&&!i.sized)"))
  check('Unmeasured media keeps its deferred-size marker when serialized',await ev('serialize().items.filter(i=>i.folder===testFolder.id).every(i=>i.autoSize===true)'))
  await ev('loadBoard(serialize())');await ev('window.testFolder=state.items.find(i=>i.type===\'folder\');true');await delay(100)
  check('Restoring a closed folder still issues zero media requests',requests.filter(u=>/unloaded-(image|video)/.test(u)).length===0)
  await ev('openFolder(testFolder);Promise.all(testFolder.children.map(i=>i.ready))');await wait('testFolder.children[0].media.naturalWidth===640')
  check('Opening loads media and adopts actual image dimensions',requests.some(u=>u.includes('unloaded-image.png'))&&await ev('testFolder.children[0].sized&&testFolder.children[0].w===640&&testFolder.children[0].h===320'))
  check('Newly decoded children are laid out without overlaps',await ev('testFolder.children.every((a,i,all)=>all.slice(i+1).every(b=>a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y))'))
  if(videoFixture){await ev('window.testVideo=testFolder.children.find(i=>i.type===\'video\');testVideo.media.currentTime=.5');await wait('!testVideo.media.seeking&&testVideo.media.currentTime>.4');await ev('testVideo.media.play()');await ev('testVideo.media.pause();testVideo.media.currentTime=0');await wait('!testVideo.media.seeking')}
  await ev('window.previousReady=testFolder.children[0].ready;closeFolder(testFolder)');await wait("testFolder.children.every(i=>!i.media.getAttribute('src'))&&testFolder.children[0].media.naturalWidth===0")
  check('Closing detaches items and clears image/video sources',await ev('testFolder.children.every(i=>i.hidden&&!world.contains(i.el))'))
  if(videoFixture)check('Closing video releases its reader and preserves a zero playhead',await ev('testVideo.media.paused&&testVideo.media.readyState===0&&testVideo.videoTime===0'))
  await ev('openFolder(testFolder);Promise.all(testFolder.children.map(i=>i.ready))');await wait('testFolder.children[0].media.naturalWidth===640')
  check('Reopening creates a fresh readiness promise and reloads media',await ev('testFolder.children[0].ready!==previousReady'))
  if(videoFixture){await wait('testVideo.media.readyState>=1&&!testVideo.media.seeking');check('Reopened video stays paused at the saved zero position',await ev('testVideo.media.paused&&testVideo.media.currentTime<.05'))}
  await ev('closeFolder(testFolder)')
  for(const z of [.1,.25,1,2]){await ev(`state.cam={zoom:${z},x:500-(testFolder.x+testFolder.w/2)*${z},y:210-(testFolder.y+testFolder.h/2)*${z}};applyCamera()`);check('Folder name and icon adapt at zoom '+z,await ev("(()=>{const n=testFolder.nameEl,g=testFolder.glyphEl,r=n.getBoundingClientRect();return getComputedStyle(n).display!=='none'&&r.height>=10&&g.getBoundingClientRect().width>=20&&folderAt(r.left+r.width/2,r.top+r.height/2)===testFolder})()"))}
  await ev('state.cam={zoom:1,x:0,y:0};applyCamera()');const size=await ev('parseFloat(getComputedStyle(testFolder.nameEl).fontSize)');await ev('testFolder.w*=2;testFolder.h*=2;layout(testFolder)')
  check('Resizing a folder scales both the name and icon with its card',await ev('parseFloat(getComputedStyle(testFolder.nameEl).fontSize)')>size*1.8)
  await ev('startFolderRename(testFolder)');await send('Input.insertText',{text:'取消这次改名'});await key('Escape','Escape',27);check('Escape cancels renaming and retains the previous name',await ev("testFolder.name==='材质与灯光参考'&&testFolder.nameEl.textContent===testFolder.name"))
  await ev("window.testText=createTextItem({text:'设计参考 ABC',x:150,y:420,w:400,fontSize:28,color:'#ffffff'});selectOnly(testText,false)")
  check('Selecting text exposes the fixed style controls',await ev("!document.getElementById('textbar').classList.contains('hidden')&&getComputedStyle(document.getElementById('textbar')).display!=='none'"))
  await ev("document.getElementById('text-size').value='56';document.getElementById('text-size').dispatchEvent(new Event('input'))")
  await ev("document.getElementById('text-color').value='#ff8800';document.getElementById('text-color').dispatchEvent(new Event('input'))")
  check('Font size and arbitrary color controls update text',await ev("testText.fontSize===56&&testText.color==='#ff8800'&&getComputedStyle(testText.box).fontSize==='56px'"))
  await ev('state.cam.zoom=.5;applyCamera()');const small=await ev('testText.box.getBoundingClientRect().height'),bar=await ev("document.getElementById('textbar').getBoundingClientRect().height");await ev('state.cam.zoom=2;applyCamera()')
  check('Canvas text follows zoom while its controls remain screen sized',Math.abs(await ev('testText.box.getBoundingClientRect().height')/small-4)<.02&&Math.abs(await ev("document.getElementById('textbar').getBoundingClientRect().height")-bar)<1)
  await ev("state.cam={zoom:1,x:0,y:0};applyCamera();const vr=viewport.getBoundingClientRect();startResize({clientX:vr.left+testText.x+testText.w,clientY:vr.top+testText.y+testText.h},testText,'se');window.dispatchEvent(new MouseEvent('mousemove',{clientX:vr.left+testText.x+testText.w*1.5,clientY:vr.top+testText.y+testText.h*1.5}));window.dispatchEvent(new MouseEvent('mouseup'))")
  check('Dragging text corners proportionally scales the font',await ev('Math.abs(testText.fontSize-84)<.1'))
  await ev("window.secondText=createTextItem({text:'第二段文字',x:700,y:450,w:250,fontSize:24});selectMany([testText,secondText],false);document.getElementById('text-color-hex').value='#20a0bb';document.getElementById('text-color-hex').dispatchEvent(new Event('change'));document.getElementById('text-size').value='48';document.getElementById('text-size').dispatchEvent(new Event('change'))")
  check('Multiple selected texts accept a shared size and hexadecimal color',await ev("testText.fontSize===48&&secondText.fontSize===48&&testText.color==='#20a0bb'&&secondText.color==='#20a0bb'"))
  await ev("window.newText=createTextAt(800,240);document.getElementById('text-size').focus();document.getElementById('text-size').value='36';document.getElementById('text-size').dispatchEvent(new Event('input'))")
  check('Styling a new empty text item does not delete it on control focus',await ev('state.items.includes(newText)&&newText.fontSize===36'));await ev('startTextEdit(newText)');await send('Input.insertText',{text:'新标题'});await key('Escape','Escape',27)
  const project=path.join(profile,'folders-text.refboard');await ev('closeFolder(testFolder);commitAllTextEdits()');const before=await ev('JSON.stringify(serialize().items)');await ev(`api.saveProject(serialize(),${JSON.stringify(project)})`);await ev('loadBoard({version:4,items:[]})');await ev(`(async()=>{const p=await api.openProject(${JSON.stringify(project)});await loadBoard(p.data)})()`)
  check('Project roundtrip preserves folder name, text sizes/colors and collapsed state',await ev('JSON.stringify(serialize().items)')===before)
  check('Restored collapsed children remain source-free',await ev("state.items.filter(i=>i.folder).every(i=>i.hidden&&!i.media.getAttribute('src'))"))
  await ev("state.cam={zoom:1,x:0,y:0};applyCamera();selectOnly(state.items.find(i=>i.type==='text'),false)");await delay(100)
  const out=path.join(root,'work','test-results');fs.mkdirSync(out,{recursive:true});const screen=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(out,'folders-text-'+mode+'.png'),Buffer.from(screen.data,'base64'))
  await ev('loadBoard({version:4,items:[]})');const baseline=await ev(fs.readFileSync(path.join(root,'tests/renderer-smoke.js'),'utf8'));check('56 original renderer regression checks pass',baseline.ok)
  const result={ok:true,checks,videoTested:!!videoFixture};ws.close();result.exitCode=await ended;fs.writeFileSync(path.join(out,'folders-text-'+mode+'.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result))
 }finally{ws?.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
