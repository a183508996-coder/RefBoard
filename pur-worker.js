'use strict'
const {parentPort,workerData}=require('node:worker_threads')
const {importPur}=require('./pur-import')
let last=0
importPur(workerData.file,workerData.jobDir,value=>{
  const now=Date.now();if(now-last>100||value.done+1===value.total){last=now;parentPort.postMessage({progress:value})}
}).then(result=>parentPort.postMessage({result})).catch(error=>parentPort.postMessage({error:error.message}))
