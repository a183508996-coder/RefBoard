const fs=require('fs'),path=require('path'),{spawn}=require('child_process')
const root=path.resolve(__dirname,'..'),mode=process.argv[2]||'dev',exe=process.argv[3]||path.join(root,'node_modules/electron/dist/electron.exe'),sample=process.argv[4]||process.env.REFBOARD_PUR_FIXTURE
if(!sample)throw Error('Pass the local PUR fixture path as argument 4');
const expectedItems=Number(process.argv[5]||318),expectedAssets=Number(process.argv[6]||312),originalSha=require('crypto').createHash('sha256').update(fs.readFileSync(sample)).digest('hex');
const delay=ms=>new Promise(r=>setTimeout(r,ms))
;(async()=>{
 const profile=path.join(root,'work','pur-test-035-'+mode),env={...process.env,REFBOARD_TEST_USER_DATA:profile,REFBOARD_RENDER_OFFSCREEN:'1'};delete env.ELECTRON_RUN_AS_NODE
 const child=spawn(exe,[...(process.argv[3]?[]:[root]),'--remote-debugging-port=49339','--exit-after','100000'],{env,windowsHide:true,stdio:'ignore'}),ended=new Promise(r=>child.on('exit',r))
 let page;for(let i=0;i<200;i++){try{page=(await(await fetch('http://127.0.0.1:49339/json')).json()).find(p=>p.type==='page'&&p.url.endsWith('index.html'));if(page)break}catch{}await delay(100)}if(!page)throw Error('App not ready')
 const ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));let id=0;const pending=new Map()
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}})
 const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id,t=setTimeout(()=>reject(Error('CDP timeout: '+method)),60000);pending.set(n,m=>{clearTimeout(t);m.error?reject(Error(JSON.stringify(m.error))):resolve(m.result)});ws.send(JSON.stringify({id:n,method,params}))})
 const ev=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result?.value}
 const check=(name,value)=>{if(!value)throw Error(name);checks.push(name);console.log('CHECK '+checks.length+': '+name)},checks=[]
 for(let i=0;i<150;i++){if(await ev("document.readyState==='complete'&&typeof PurImport==='object'&&typeof RefSettings==='object'"))break;await delay(50)}
 await ev('loadBoard({version:4,items:[]})')
 const start=Date.now(),opened=await ev(`PurImport.open(${JSON.stringify(sample)})`)
 check('Actual user scene imports through UI and worker',opened)
 check('All expected image placements and original payloads survive',await ev('PurImport.lastResult.summary.imageItems==='+expectedItems+'&&PurImport.lastResult.summary.imageAssets==='+expectedAssets+'&&state.items.length==='+expectedItems))
 check('The entire large scene fits within the viewport',await ev('(()=>{const r=viewport.getBoundingClientRect();return state.items.every(i=>i.x*state.cam.zoom+state.cam.x>=0&&i.y*state.cam.zoom+state.cam.y>=0&&(i.x+i.w)*state.cam.zoom+state.cam.x<=r.width&&(i.y+i.h)*state.cam.zoom+state.cam.y<=r.height)})()'));
 check('The sample has no import warnings',await ev('PurImport.lastResult.summary.warnings.length===0'))
 check('Native project-open route recognizes PUR without changing the save target',await ev('api.openProject('+JSON.stringify(sample)+').then(r=>r.purPath==='+JSON.stringify(sample)+')'));
 check('Import is dirty and has no original PUR save target',await ev('state.projectPath===null&&hasUnsavedChanges()'))
 await ev("document.getElementById('pur-result-close').click()")
 for(let i=0;i<120;i++){if(await ev('state.items.every(i=>i.media.complete)'))break;await delay(200)}
 check('Every imported image decodes successfully',await ev('state.items.every(i=>i.media.complete&&i.media.naturalWidth>0&&!i.missing)'))
 await delay(5000);const pixels=await send('Page.captureScreenshot',{format:'png'}),out=path.join(root,'work','test-results');fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'pur-'+mode+'.png'),Buffer.from(pixels.data,'base64'))
 const project=path.join(profile,'imported.refboard'),before=await ev('JSON.stringify(serialize().items)')
 await ev(`api.saveProject(serialize(),${JSON.stringify(project)})`)
 check('Writing a RefBoard project cannot target a PUR file',await ev(`api.saveProject(serialize(),${JSON.stringify(path.join(profile,'must-not-write.pur'))}).then(()=>false,e=>e.message.includes('不能覆盖'))`))
 await ev('loadBoard({version:4,items:[]})')
 await ev(`(async()=>{const p=await api.openProject(${JSON.stringify(project)});await loadBoard(p.data)})()`)
 check('Saved project reopens all placements with the same geometry',await ev('JSON.stringify(serialize().items)')===before)
 const summary=await ev('PurImport.lastResult.summary');
 await ev('loadBoard({version:4,items:[]})');
 const png=await ev("(async()=>{const c=document.createElement('canvas');c.width=100;c.height=80;const g=c.getContext('2d');g.fillStyle='rgb(210,20,40)';g.fillRect(0,0,100,40);g.fillStyle='rgb(20,50,220)';g.fillRect(0,40,100,40);return await api.saveCapture(c.toDataURL(),'pur-fixture')})()");
 const synthetic=path.join(profile,'crop.pur');require(path.join(root,'tests/pur-fixtures.cjs')).createPur(synthetic,{images:[{id:1,width:100,height:80,data:fs.readFileSync(png),format:'PNG'}],items:[{id:1,image:1,matrix:[0,1,1,0,300,250],opacity:.5,bounds:require(path.join(root,'tests/pur-fixtures.cjs')).bounds(-40,-30,80,60)}]});
 check('Cropped mirrored translucent fixture imports',await ev('PurImport.open('+JSON.stringify(synthetic)+')'));await ev("document.getElementById('pur-result-close').click();state.items[0].ready");
 check('Crop, vertical mirror, rotation and alpha retain visible pixels',await ev("(()=>{const it=state.items[0],c=document.createElement('canvas');c.width=80;c.height=60;const g=c.getContext('2d');g.drawImage(it.media,0,0);const a=g.getImageData(10,5,1,1).data,b=g.getImageData(10,55,1,1).data;return it.rot===90&&it.media.naturalWidth===80&&it.media.naturalHeight===60&&Math.abs(a[0]-20)<3&&Math.abs(a[2]-220)<3&&Math.abs(b[0]-210)<3&&Math.abs(a[3]-128)<2})()"));
 const preserved=await ev('JSON.stringify(serialize().items)');const bad=path.join(profile,'bad.pur'),badBytes=fs.readFileSync(synthetic);badBytes[badBytes.length-1]^=1;fs.writeFileSync(bad,badBytes);check('Invalid scene does not clear current canvas',!(await ev('PurImport.open('+JSON.stringify(bad)+',true)'))&&await ev('JSON.stringify(serialize().items)')===preserved);
 await ev('window.purCancelTest=PurImport.open('+JSON.stringify(sample)+',true);true');for(let i=0;i<150;i++){if(await ev("document.getElementById('pur-status').textContent.startsWith('校验文件')"))break;await delay(10)}await ev("document.getElementById('pur-cancel').click()");check('Cancel action preserves current canvas',!(await ev('window.purCancelTest'))&&await ev('JSON.stringify(serialize().items)')===preserved);
 await ev('loadBoard({version:4,items:[]})');const baseline=await ev(fs.readFileSync(path.join(root,'tests/renderer-smoke.js'),'utf8'));check('56 existing renderer checks still pass',baseline.ok);
 const result={ok:true,checks,summary,milliseconds:Date.now()-start,originalSha256:require('crypto').createHash('sha256').update(fs.readFileSync(sample)).digest('hex')}
 check('Original PUR file hash is unchanged',result.originalSha256===originalSha);
 ws.close();result.exitCode=await ended;fs.writeFileSync(path.join(out,'pur-'+mode+'.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result))
})().catch(e=>{console.error(e);process.exitCode=1})
