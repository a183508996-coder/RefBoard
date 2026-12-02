'use strict'
const fs=require('fs/promises'),path=require('path'),{randomUUID}=require('crypto'),{Worker}=require('worker_threads')
function createPurImporter(root){
  root=path.resolve(root);let active=null
  async function removeJob(dir){if(!dir.startsWith(root+path.sep)||!path.basename(dir).startsWith('.pur-'))throw Error('导入临时目录无效');await fs.rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:100})}
  return{
    get running(){return !!active},
    async cancel(){if(active){active.cancelled=true;if(active.worker)await active.worker.terminate()}},
    async run(file,progress=()=>{}){
      if(active)throw Error('请先等待当前 PureRef 导入完成')
      const job={cancelled:false,worker:null};active=job;let dir
      try{
        await fs.mkdir(root,{recursive:true});dir=await fs.mkdtemp(path.join(root,'.pur-'))
        if(job.cancelled)throw Error('已取消导入')
        const result=await new Promise((resolve,reject)=>{
          const w=job.worker=new Worker(path.join(__dirname,'pur-worker.js'),{workerData:{file,jobDir:dir}})
          w.on('message',m=>{if(m.progress)progress(m.progress);else if(m.error)reject(Error(m.error));else if(m.result)resolve(m.result)})
          w.on('error',reject);w.on('exit',code=>{if(job.cancelled)reject(Error('已取消导入'));else if(code!==0)reject(Error('导入进程异常结束'))})
        })
        if(job.cancelled)throw Error('已取消导入')
        const final=path.join(root,'pur-'+randomUUID())
        await fs.rename(dir,final)
        for(const item of result.data.items)if(item.path?.startsWith(dir+path.sep))item.path=final+item.path.slice(dir.length)
        dir=null
        await fs.writeFile(path.join(final,'import-summary.json'),JSON.stringify(result.summary,null,2))
        return{...result,source:file,assetDir:final}
      }finally{
        if(job.worker)await job.worker.terminate()
        if(dir)await removeJob(dir)
        if(active===job)active=null
      }
    }
  }
}
module.exports={createPurImporter}
