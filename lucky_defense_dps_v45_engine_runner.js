/* Shared Pyodide adapter used by both the Worker and file:// fallback. */
(function(root){
  const VERSION='0.29.5';
  const BASE=`https://cdn.jsdelivr.net/pyodide/v${VERSION}/full/`;
  const INIT_PY=`
import importlib.util, sys
engine_path='/tmp/v45_engine.py'
spec=importlib.util.spec_from_file_location('v45_engine',engine_path)
v45_engine=importlib.util.module_from_spec(spec)
sys.modules[spec.name]=v45_engine
spec.loader.exec_module(v45_engine)
`;
  const RUN_PY=`
import json
from pathlib import Path
from openpyxl import Workbook
p=json.loads(v45_payload_json)
lv=int(p['level']); d=p['unitData']; unit=dict(d['unit'])
unit['試行秒数']=float(unit.get('試行秒数',1000))
unit['試行回数']=int(float(unit.get('試行回数',5)))
wb=Workbook(); ws=wb.active; ws.title=f'ユニット_Lv{lv}'
unit_headers=list(unit.keys()); ws.append(unit_headers); ws.append([unit.get(h) for h in unit_headers])
def sheet(name,headers,records):
    out=wb.create_sheet(f'{name}_Lv{lv}'); out.append(headers)
    for rec in records: out.append([rec.get(h) for h in headers])
sheet('行動',d['actions']['headers'],d['actions']['records'])
sheet('倍率',list(d['multipliers'].keys()),[d['multipliers']])
sheet('クリティカル',list(d['critical'].keys()),[d['critical']])
sheet('特殊設定',d['special']['headers'],d['special']['records'])
path=Path('/tmp/v45_input.xlsx'); wb.save(path)
input_data=v45_engine.load_simulation_input(path, str(unit['ユニットID']), lv)
sim=v45_engine.DPSSimulator(input_data,seed=int(p.get('seed',12345)))
trials=sim.run(); summary=v45_engine.summarize_results(trials,sim)
elapsed=float(summary.get('平均経過秒数') or 0)
actions=[]
for action in input_data.actions:
    count=float(summary.get('行動別平均回数',{}).get(action.action_id,0))
    damage=float(summary.get('行動別平均ダメージ',{}).get(action.action_id,0))
    dps=damage/elapsed if elapsed else 0
    total=float(summary.get('平均DPS') or 0)
    actions.append({'name':action.action_name,'kind':v45_engine.japanese_action_kind(action.action_kind),'averageCount':count,'perSecond':count/elapsed if elapsed else 0,'averageDamage':damage,'dps':dps,'ratio':dps/total if total else 0})
result={'unitName':unit['ユニット名'],'level':lv,'seed':int(p.get('seed',12345)),'summary':{'averageDps':float(summary.get('平均DPS') or 0),'medianDps':float(summary.get('中央値DPS') or 0),'averageElapsed':elapsed,'trials':len(trials),'averageUltimateCycle':float(summary.get('平均究極周期秒') or 0),'averageUltimateRate':float(summary.get('平均究極使用回数_秒間') or 0)},'actions':actions,'effects':summary.get('効果影響一覧',[])}
json.dumps(result,ensure_ascii=False)
`;
  root.createV45Runner=async function({loadPyodideFn,sourceB64,onStatus=()=>{}}){
    onStatus('Pyodide WebAssemblyを読み込んでいます…');
    const py=await loadPyodideFn({indexURL:BASE});
    onStatus('計算に必要なExcel読込部品を準備しています…');
    await py.loadPackage('micropip');
    await py.runPythonAsync("import micropip; await micropip.install('openpyxl')");
    py.FS.mkdirTree('/tmp');
    py.FS.writeFile('/tmp/v45_engine.py',Uint8Array.from(atob(sourceB64),c=>c.charCodeAt(0)));
    py.runPython(INIT_PY);
    onStatus('v45計算エンジンを準備しました。');
    return function run(payload){
      py.globals.set('v45_payload_json',JSON.stringify(payload));
      return JSON.parse(py.runPython(RUN_PY));
    };
  };
  root.V45_PYODIDE_BASE=BASE;
})(globalThis);
