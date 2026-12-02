// Test driver only. Preserve clipboard data in memory, restore it before exiting.
const {app,clipboard,ClipboardItem}=require('electron'),fs=require('fs'),path=require('path')
const dir=process.env.REFBOARD_CLIPBOARD_TEST_DIR
app.setPath('userData',path.join(dir,'driver-profile'))
app.whenReady().then(async()=>{
 const original=await Promise.all((await clipboard.read()).filter(item=>item.types.length).map(async item=>new ClipboardItem(Object.fromEntries(await Promise.all(item.types.map(async type=>[type,await item.getType(type)]))))))
 const reply=value=>fs.writeFileSync(path.join(dir,'response.json'),JSON.stringify(value))
 reply({ready:true})
 let last=0,busy=false
 setInterval(async()=>{
   if(busy||!fs.existsSync(path.join(dir,'command.json')))return
   const command=JSON.parse(fs.readFileSync(path.join(dir,'command.json'),'utf8'))
   if(command.id===last)return
   last=command.id;busy=true
   try{
     if(command.op==='image')await clipboard.write([new ClipboardItem({'image/png':new Blob([fs.readFileSync(command.path)],{type:'image/png'})})])
     else if(command.op==='empty')await clipboard.writeText('clipboard text fixture')
     else if(command.op==='restore'){await clipboard.write(original);reply({id:command.id,ok:true});app.exit(0);return}
     else throw Error('Unknown operation')
     reply({id:command.id,ok:true})
   }catch(e){reply({id:command.id,ok:false,error:e.message})}
   finally{busy=false}
 },40)
}).catch(e=>{console.error(e.message);app.exit(1)})
