/* V45 engine worker: keeps simulation off the UI thread when served over HTTP. */
importScripts('https://cdn.jsdelivr.net/pyodide/v0.29.5/full/pyodide.js','lucky_defense_dps_v45_engine_source.js','lucky_defense_dps_v45_engine_runner.js');
let runV45=null;
self.onmessage=async e=>{
  if(e.data?.type!=='run')return;
  try{
    if(!runV45){
      runV45=await self.createV45Runner({loadPyodideFn:loadPyodide,sourceB64:self.V45_ENGINE_B64,onStatus:message=>self.postMessage({type:'status',message})});
    }
    self.postMessage({type:'status',message:'シミュレーションを実行しています…'});
    const result=runV45({unitData:e.data.unitData,level:e.data.level,seed:e.data.seed});
    self.postMessage({type:'result',result});
  }catch(err){self.postMessage({type:'error',message:String(err?.message||err)})}
};
