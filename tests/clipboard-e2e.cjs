const fs=require('fs'),path=require('path'),{spawn}=require('child_process'),readline=require('readline')
const root=path.resolve(__dirname,'..'),mode=process.argv[2]||'dev',electron=path.join(root,'node_modules/electron/dist/electron.exe'),exe=process.argv[3]||electron
const delay=ms=>new Promise(r=>setTimeout(r,ms))
;(async()=>{
 const env={...process.env,REFBOARD_TEST_USER_DATA:path.join(root,'work','clipboard-test-034-'+mode),REFBOARD_RENDER_OFFSCREEN:'1'};delete env.ELECTRON_RUN_AS_NODE
 const driver=path.join(root,'work','clipboard-driver-034-'+mode+'-'+Date.now());fs.mkdirSync(driver,{recursive:true});env.REFBOARD_CLIPBOARD_TEST_DIR=driver
 const helper=spawn(electron,[path.join(root,'tools/clipboard-test-helper.cjs')],{env,windowsHide:true,stdio:['ignore','ignore','pipe']});helper.stderr.on('data',data=>process.stderr.write(data))
 const response=()=>{try{return JSON.parse(fs.readFileSync(path.join(driver,'response.json'),'utf8'))}catch{return{}}}
 let sequence=0
 const clip=async(op,extra={})=>{const id=++sequence;fs.writeFileSync(path.join(driver,'command.tmp'),JSON.stringify({id,op,...extra}));fs.renameSync(path.join(driver,'command.tmp'),path.join(driver,'command.json'));for(let i=0;i<300;i++){const m=response();if(m.id===id){if(!m.ok)throw Error(m.error);return}await delay(50)}throw Error('Clipboard helper timed out: '+op)}
 for(let i=0;i<300&&!response().ready;i++)await delay(50);if(!response().ready)throw Error('Clipboard driver not ready')
 const child=spawn(exe,[...(process.argv[3]?[]:[root]),'--remote-debugging-port=49338','--exit-after','65000'],{env,windowsHide:true,stdio:'ignore'}),ended=new Promise(r=>child.on('exit',r))
 let ws;const checks=[]
 try{
  let page;for(let i=0;i<160;i++){try{page=(await(await fetch('http://127.0.0.1:49338/json')).json()).find(p=>p.type==='page'&&p.url.endsWith('index.html'));if(page)break}catch{}await delay(100)}if(!page)throw Error('App did not start')
  ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));let id=0;const pending=new Map()
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}})
  const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id,t=setTimeout(()=>reject(Error('CDP timeout '+method)),20000);pending.set(n,m=>{clearTimeout(t);m.error?reject(Error(JSON.stringify(m.error))):resolve(m.result)});ws.send(JSON.stringify({id:n,method,params}))})
  const ev=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result?.value}
  const wait=async expression=>{for(let i=0;i<160;i++){if(await ev(expression))return;await delay(30)}throw Error('Timed out: '+expression)}
  const key=async(key,code,shift=false)=>{await send('Input.dispatchKeyEvent',{type:'keyDown',key,code,windowsVirtualKeyCode:key.toUpperCase().charCodeAt(0),nativeVirtualKeyCode:key.toUpperCase().charCodeAt(0),modifiers:2+(shift?8:0)});await send('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:key.toUpperCase().charCodeAt(0),nativeVirtualKeyCode:key.toUpperCase().charCodeAt(0),modifiers:2+(shift?8:0)})}
  const check=(name,value)=>{if(!value)throw Error(name);checks.push(name);console.log('CHECK '+checks.length+': '+name)}
  await wait("document.readyState==='complete'&&typeof RefSettings==='object'")
  await ev('RefSettings.persist({shortcuts:{}})');await ev('loadBoard({version:4,items:[]})')
  await clip('empty');await key('v','KeyV');await delay(120);check('Text-only clipboard does not create a board item',await ev('state.items.length===0'))
  const fixture=await ev("(async()=>{const c=document.createElement('canvas');c.width=320;c.height=180;const g=c.getContext('2d');g.fillStyle='rgb(40,160,200)';g.fillRect(80,0,240,180);g.fillStyle='white';g.font='24px sans-serif';g.fillText('RefBoard',115,100);return await api.saveCapture(c.toDataURL(),'clipboard-test')})()")
  await clip('image',{path:fixture});await ev('state.cam={x:93,y:-121,zoom:1.7};applyCamera()');const center=await ev('viewportCenterWorld()');await key('v','KeyV');await wait('state.items.length===1&&!pastingClipboard');await ev('state.items[0].ready')
  const first=await ev('({path:state.items[0].path,w:state.items[0].w,h:state.items[0].h,x:state.items[0].x,y:state.items[0].y,selected:state.sel.has(state.items[0])})')
  check('Ctrl+V imports and selects screenshot at the current viewport center',first.selected&&Math.abs(first.x+first.w/2-center.x)<1&&Math.abs(first.y+first.h/2-center.y)<1)
  check('Clipboard screenshot is persisted as an independent PNG',first.path!==fixture&&fs.existsSync(first.path)&&first.path.endsWith('.png'))
  check('Aspect ratio and transparent pixels are preserved',await ev("(()=>{const c=document.createElement('canvas');c.width=320;c.height=180;const g=c.getContext('2d');g.drawImage(state.items[0].media,0,0);const a=g.getImageData(5,5,1,1).data,b=g.getImageData(200,5,1,1).data;return a[3]===0&&b[3]===255&&Math.abs(state.items[0].w/state.items[0].h-320/180)<.001})()"))
  await key('v','KeyV');await wait('state.items.length===2&&!pastingClipboard');check('Repeated paste creates distinct persistent image files',await ev('state.items[0].path!==state.items[1].path'))
  await ev("document.querySelector('#ctxmenu [data-act=\"paste-image\"]').click()");await wait('state.items.length===3&&!pastingClipboard');check('Context-menu paste imports a screenshot',true)
  await clip('empty');await ev("showArrangePanel();document.getElementById('tag-input').value='';document.getElementById('tag-input').focus()");await key('v','KeyV');await wait("document.getElementById('tag-input').value==='clipboard text fixture'");check('Ctrl+V still pastes text in an editable field',await ev('state.items.length===3'))
  await ev('document.activeElement.blur();hideArrangePanel();RefSettings.open()');await clip('image',{path:fixture});await key('v','KeyV');await delay(100);check('Settings do not receive hidden board imports',await ev('state.items.length===3'));await ev('RefSettings.close()')
  await ev(`FullView.open([{path:${JSON.stringify(fixture)},url:toFileURL(${JSON.stringify(fixture)}),name:'Clipboard fixture'}],0)`);await key('v','KeyV');await delay(100);check('Image viewer does not paste onto the hidden board',await ev('state.items.length===3'));await ev('FullView.close()')
  await ev("RefSettings.persist({shortcuts:{'board.pasteImage':'Ctrl+Shift+V'}})");await key('v','KeyV');await delay(100);check('Custom paste key replaces the default board binding',await ev('state.items.length===3'));await key('V','KeyV',true);await wait('state.items.length===4&&!pastingClipboard');check('Customized paste shortcut works',true);await ev('RefSettings.persist({shortcuts:{}})')
  const project=path.join(env.REFBOARD_TEST_USER_DATA,'clipboard.refboard');await ev(`api.saveProject(serialize(),${JSON.stringify(project)})`);await clip('empty');await ev('loadBoard({version:4,items:[]})');await ev(`(async()=>{const p=await api.openProject(${JSON.stringify(project)});await loadBoard(p.data);await Promise.all(state.items.map(i=>i.ready))})()`)
  check('Saved project reopens all pasted images after clipboard replacement',await ev('state.items.length===4&&state.items.every(i=>i.media.naturalWidth===320)'))
  await clip('image',{path:fixture});await ev('(async()=>{const p=pasteClipboardImage();await loadBoard({version:4,items:[]});await p})()');check('An in-flight paste cannot import into a different canvas',await ev('state.items.length===0'))
  const baseline=await ev(fs.readFileSync(path.join(root,'tests/renderer-smoke.js'),'utf8'));check('56 existing renderer checks pass',baseline.ok)
  await ev('loadBoard({version:4,items:[]})');await clip('image',{path:fixture});await key('v','KeyV');await wait('state.items.length===1&&!pastingClipboard');await ev('state.items[0].ready');await delay(200)
  const screenshot=await send('Page.captureScreenshot',{format:'png'});const out=path.join(root,'work','test-results');fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'clipboard-'+mode+'.png'),Buffer.from(screenshot.data,'base64'))
  const result={ok:true,checks,project,fixture,clipboardRestored:true};await clip('restore');ws.close();result.exitCode=await ended;fs.writeFileSync(path.join(out,'clipboard-'+mode+'.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result))
 }finally{try{if(helper.exitCode===null)await clip('restore')}catch{}ws?.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
