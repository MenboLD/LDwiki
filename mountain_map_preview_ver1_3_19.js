(()=>{
  "use strict";
  const W = 1050;
  const H = 600;
  const START = { x: 0, y: 300 };
  const $ = id => document.getElementById(id);
  const cv = $("map");
  const ctx = cv.getContext("2d", { alpha: false });
  const fogCv = $("fog");
  const fogCtx = fogCv.getContext("2d");
  const vp = $("viewport");
  const revealCv = document.createElement("canvas");
  const revealCtx = revealCv.getContext("2d");
  revealCv.width = W;
  revealCv.height = H;

  const TYPES = [
    ["平地", "#a8b96a"], ["草地", "#648c4d"], ["森林", "#28583e"],
    ["岩場", "#777d7d"], ["ガレ場", "#987653"], ["積雪地", "#e2e8e8"],
    ["凍結地", "#8dc5d2"], ["深雪", "#b8d5e0"], ["水域", "#397da0"],
    ["湿地", "#536b4d"], ["川域", "#258ac7"]
  ];
  const STATS = {
    地力: 0, 気力: 0, 採力: 0, 知力: 10, 視力: 45, 感力: 26,
    向力: 26, 持力: 50, 脚力: 75, 登力: 0, 定力: 15, 胆力: 0,
    勘力: 0, 野力: 0, 作力: 0, 運力: 0
  };
  const INITIAL_HP = 1250 * (1 + STATS.地力 / 100) * 70;
  const STAT_DISPLAY_OFFSET={地力:50,気力:50,採力:50,知力:35,視力:5,感力:24,向力:24,持力:0,脚力:-25,定力:35,登力:50,胆力:50,勘力:50,野力:50,作力:50,運力:50};
  function syncStatusDisplay(){document.querySelectorAll("[data-stat-value]").forEach(cell=>{const key=cell.dataset.statValue;cell.textContent=String(Math.max(0,Math.round(STATS[key]+STAT_DISPLAY_OFFSET[key])))})}
  $("legend").innerHTML=TYPES.map(([n,c])=>`<div class="legend-item"><i class="swatch" style="background:${c}"></i>${n}</div>`).join("")+'<div class="legend-item"><i class="swatch" style="background:repeating-linear-gradient(135deg,#e86a64 0 2px,#27313b 2px 5px)"></i>危険ライン</div>';
  let seed = 0;
  let goal = { x: W - 1, y: 300 };
  let player = { x: 10, y: 300 };
  let facing = 0;
  let plannedDirectionOffset = 0;
  let controllerVector = { x: 0, y: 0 };
  let controllerPointer = null;
  let moveAnimation = null;
  let mode = "terrain";
  let interactionMode = "pan";
  let probeMarker = null;
  let probeText = "";
  let dangerDirty = true;
  let elev = new Float32Array(W * H);
  let type = new Uint8Array(W * H);
  let dangerLine = new Uint8Array(W * H);
  let shade = new Float32Array(W * H);
  let zoom = 1;
  let px = 0;
  let py = 0;
  let pts = new Map();
  let drag = null;
  let hiddenRoutes = [];
  let riverPaths = [];
  let discovered = [false, false, false, false];
  let hpFatiguePct = 0;
  let hpInjuryPct = 0;
  let hpTension = 15;
  const phases=["起床","午前","正午","午後","夜間","就寝"];
  let dayNumber=1, phaseIndex=0, weather="快晴", wind="無風", temperature=10;
  let movesThisPhase=0, worldScale=10;
  function syncTurnStrip(){
    $("dayLabel").textContent=`${dayNumber}日目`;
    document.querySelectorAll(".phase-list [data-phase]").forEach(el=>el.classList.toggle("current",el.dataset.phase===phases[phaseIndex]));
    $("weatherInfo").textContent=`${weather}・${wind}・${temperature}℃`;
  }
  function weightedPick(entries){const total=entries.reduce((n,e)=>n+e[1],0);let r=Math.random()*total;for(const [v,w] of entries){r-=w;if(r<0)return v}return entries.at(-1)[0]}
  function drawTemperature(){
    const base=10+weightedPick([[-5,1],[-4,2],[-3,3],[-2,4],[-1,5],[0,6],[1,3],[2,3],[3,3],[4,1],[5,1]]);
    const pxIndex=Math.max(0,Math.min(W*H-1,Math.round(player.y)*W+Math.round(player.x)));
    const elevation=currentElevation(pxIndex)*1000;
    return Math.round(base-Math.round(elevation/100)-Math.round(player.x/100));
  }
  const weatherChanges={"快晴":[["曇天",35],["小雨",10],["大雨",5],["濃霧",5]],"曇天":[["快晴",35],["小雨",15],["大雨",10],["降雪",5]],"小雨":[["曇天",35],["大雨",20],["快晴",10],["濃霧",10]],"大雨":[["小雨",15],["曇天",40],["雷雨",15],["降雪",5]],"濃霧":[["曇天",70],["小雨",20]],"雷雨":[["小雨",15],["大雨",15],["曇天",15],["氷雷",35]],"降雪":[["快晴",10],["曇天",20],["豪雪",15],["吹雪",30]],"豪雪":[["快晴",5],["曇天",10],["吹雪",40]],"吹雪":[["快晴",30],["曇天",30],["氷嵐",20]],"氷嵐":[["快晴",50]],"氷雷":[["快晴",10],["曇天",20],["小雨",20]]};
  const windChanges={"無風":[["微風",70]],"微風":[["無風",30],["強風",35]],"強風":[["無風",15],["微風",30],["突風",15]],"突風":[["無風",25],["微風",30],["強風",25]]};
  function conditionAllows(name){
    if(name==="濃霧")return wind==="無風"||wind==="微風";
    if(name==="雷雨")return (weather==="大雨")&&(wind==="微風"||wind==="強風");
    if(name==="降雪"||name==="豪雪")return temperature<=5;
    if(name==="吹雪")return weather==="降雪"||weather==="豪雪";
    if(name==="氷嵐")return weather==="吹雪"&&(wind==="強風"||wind==="突風");
    if(name==="氷雷")return weather==="雷雨"&&temperature<=0;
    return true;
  }
  function transitionWeather(){
    const allowed=(weatherChanges[weather]||[]).filter(([name])=>conditionAllows(name));
    const stayWeight=conditionAllows(weather)?({"快晴":45,"曇天":45,"小雨":25,"大雨":25,"濃霧":10,"雷雨":20,"降雪":35,"豪雪":45,"吹雪":20,"氷嵐":50,"氷雷":50}[weather]||0):0;
    const choices=[...(stayWeight?[[weather,stayWeight]]:[]),...allowed];if(choices.length)weather=weightedPick(choices)
  }
  function transitionWind(){wind=weightedPick([[wind,{"無風":30,"微風":35,"強風":40,"突風":20}[wind]||0],...(windChanges[wind]||[])])}
  function endCurrentPhase(){
    if(moveAnimation)return;
    const leaving=phases[phaseIndex];
    movesThisPhase=0;
    phaseIndex=(phaseIndex+1)%phases.length;
    if(leaving==="正午"||leaving==="就寝"){
      temperature=drawTemperature();transitionWind();transitionWeather();
    }
    if(leaving==="就寝"){dayNumber++;phaseIndex=0}
    syncTurnStrip();$("gameMessage").textContent=`${dayNumber}日目・${phases[phaseIndex]}フェーズ`;
  }

  const sm = t => t * t * (3 - 2 * t);
  const hash = (x, y, s) => {
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  // HP status calculation
  function updateHealthMeter(){
    const track=$("hpTrack"),width=track.clientWidth,height=track.clientHeight,greenUnits=55,cyanUnits=hpTension,grayUnits=25-cyanUnits,unit=height/80,gray=grayUnits*unit,cyan=cyanUnits*unit,green=greenUnits*unit,maxHp=1250*(1+STATS.地力/100)*(greenUnits+cyanUnits),lostFraction=Math.min(1,hpFatiguePct+hpInjuryPct),current=Math.round(maxHp*(1-lostFraction));track.style.setProperty("--gray-height",`${gray}px`);track.style.setProperty("--cyan-height",`${cyan}px`);track.style.setProperty("--green-height",`${green}px`);$("hpFatigue").style.width=`${hpFatiguePct*width}px`;$("hpLife").style.width=`${hpInjuryPct*width}px`;track.setAttribute("aria-valuemax",String(Math.round(maxHp)));track.setAttribute("aria-valuenow",String(current));$("hpValue").textContent=`${current}/${Math.round(maxHp)}`;$("fatigueValue").textContent=String(Math.round(hpFatiguePct*INITIAL_HP));$("injuryValue").textContent=String(Math.round(hpInjuryPct*INITIAL_HP));$("tensionValue").textContent=String(hpTension)
  }
  window.setHealthState=({fatigue=hpFatiguePct*INITIAL_HP,injury=hpInjuryPct*INITIAL_HP,tension=hpTension}={})=>{
    hpFatiguePct=Math.max(0,Math.min(1,+fatigue/INITIAL_HP||0));hpInjuryPct=Math.max(0,Math.min(1,+injury/INITIAL_HP||0));if(hpFatiguePct+hpInjuryPct>1){
      const scale=1/(hpFatiguePct+hpInjuryPct);hpFatiguePct*=scale;hpInjuryPct*=scale
    }
    hpTension=Math.max(0,Math.min(25,+tension||0));updateHealthMeter()
  }
  ;
  document.querySelectorAll("[data-hp-change]").forEach(button=>button.addEventListener("click",()=>{
    const step=+button.dataset.step,kind=button.dataset.hpChange,delta=1500/INITIAL_HP;if(kind==="fatigue"){
      hpFatiguePct=Math.max(0,Math.min(1-hpInjuryPct,hpFatiguePct+Math.sign(step)*delta))
    }
    else if(kind==="injury"){
      hpInjuryPct=Math.max(0,Math.min(1-hpFatiguePct,hpInjuryPct+Math.sign(step)*delta))
    }
    else hpTension=Math.max(0,Math.min(25,hpTension+step));updateHealthMeter()
  }
  ));
  // Fog layers and discovery areas
  function paintFog(){
    fogCtx.clearRect(0,0,W,H);fogCtx.fillStyle="rgba(172,190,198,.96)";fogCtx.fillRect(0,0,W,H);let r=(seed^0x9e3779b9)>>>0;const rand=()=>{
      r=(Math.imul(r,1664525)+1013904223)>>>0;return r/4294967296
    }
    ;for(let n=0;n<110;n++){
      const x=rand()*W,y=rand()*H,rad=45+rand()*105,g=fogCtx.createRadialGradient(x,y,rad*.08,x,y,rad);g.addColorStop(0,`rgba(205,218,220,${.12+rand()*.20})`);g.addColorStop(1,"rgba(205,218,220,0)");fogCtx.fillStyle=g;fogCtx.beginPath();fogCtx.arc(x,y,rad,0,Math.PI*2);fogCtx.fill()
    }
  }
  function applyRevealedMask(){
    fogCtx.globalCompositeOperation="destination-out";fogCtx.drawImage(revealCv,0,0);fogCtx.globalCompositeOperation="source-over"
  }
  function revealWholeMap(){
    revealCtx.save();revealCtx.globalCompositeOperation="source-over";revealCtx.globalAlpha=1;revealCtx.fillStyle="#fff";revealCtx.fillRect(0,0,W,H);revealCtx.restore();applyRevealedMask()
  }
  function revealCircleAt(x,y,radius=STATS.知力){
    revealCtx.save();const g=revealCtx.createRadialGradient(x,y,radius,x,y,radius+8);g.addColorStop(0,"rgba(255,255,255,1)");g.addColorStop(.84,"rgba(255,255,255,.95)");g.addColorStop(1,"rgba(255,255,255,0)");revealCtx.fillStyle=g;revealCtx.beginPath();revealCtx.arc(x,y,radius+8,0,Math.PI*2);revealCtx.fill();revealCtx.restore();applyRevealedMask()
  }
  function revealFanAt(x,y,angle){
    revealCtx.save();revealCtx.globalAlpha=.9;revealCtx.fillStyle="#fff";revealCtx.beginPath();revealCtx.moveTo(x,y);const halfAngle=STATS.感力*Math.PI/360;revealCtx.arc(x,y,STATS.視力,angle-halfAngle,angle+halfAngle);revealCtx.closePath();revealCtx.fill();revealCtx.restore();applyRevealedMask()
  }
  function revealAt(x,y,angle){
    revealCircleAt(x,y);revealFanAt(x,y,angle)
  }
  function resetFog(){
    revealCtx.clearRect(0,0,W,H);facing=0;paintFog();revealCircleAt(player.x,player.y)
  }
  // Procedural terrain helpers
  function noise(x,y,k,s){
    let a=x/k,b=y/k,ix=Math.floor(a),iy=Math.floor(b),fx=sm(a-ix),fy=sm(b-iy),v00=hash(ix,iy,s),v10=hash(ix+1,iy,s),v01=hash(ix,iy+1,s),v11=hash(ix+1,iy+1,s);return(v00+(v10-v00)*fx)*(1-fy)+(v01+(v11-v01)*fx)*fy
  }
  const hex=s=>[parseInt(s.slice(1,3),16),parseInt(s.slice(3,5),16),parseInt(s.slice(5,7),16)];
  function classify(h,slope,wet){
    if(h<.105&&wet>.47)return 8;if(h<.16&&wet>.72)return 9;if(h>.79)return wet>.48?7:5;if(h>.68)return slope>.11?6:5;if(h>.54)return slope>.15?3:wet>.62?2:4;if(h>.39)return slope>.13?3:wet>.58?2:1;if(wet>.69&&slope<.1)return 9;if(wet>.56)return 2;if(h<.24)return wet>.48?0:1;return wet>.65?2:1
  }
  function slopeAt(x,y,arr){
    let ix=y*W+x;return Math.abs(arr[y*W+Math.min(W-1,x+2)]-arr[y*W+Math.max(0,x-2)])+Math.abs(arr[Math.min(H-1,y+2)*W+x]-arr[Math.max(0,y-2)*W+x])
  }
  function patchPalette(h){
    if(h<.16)return[8,9,0,1];if(h<.28)return[0,1,2];if(h<.40)return[1,2,3];if(h<.55)return[1,2,3,4];if(h<.68)return[2,3,4,6];if(h<.80)return[3,4,5,6,7];return[5,6,7]
  }
  function carveLargeComponents({rightForestOnly=false,limit=Math.floor(W*H*.10),passes=5,salt=0}){
    const total=W*H,seen=new Uint8Array(total),queue=new Int32Array(total);let anyChange=false;
    for(let pass=0;pass<passes;pass++){
      seen.fill(0);let changed=false;
      for(let start=0;start<total;start++){
        const startX=start%W;if(seen[start]||(rightForestOnly&&(startX<W*.51||type[start]!==2)))continue;const kind=type[start];let head=0,tail=0;queue[tail++]=start;seen[start]=1;
        while(head<tail){
          const i=queue[head++],x=i%W;let j;if(x){
            j=i-1;if(!seen[j]&&type[j]===kind&&(!rightForestOnly||(j%W>=W*.51))){
              seen[j]=1;queue[tail++]=j
            }
          }
          if(x<W-1){
            j=i+1;if(!seen[j]&&type[j]===kind&&(!rightForestOnly||(j%W>=W*.51))){
              seen[j]=1;queue[tail++]=j
            }
          }
          if(i>=W){
            j=i-W;if(!seen[j]&&type[j]===kind&&(!rightForestOnly||(j%W>=W*.51))){
              seen[j]=1;queue[tail++]=j
            }
          }
          if(i<total-W){
            j=i+W;if(!seen[j]&&type[j]===kind&&(!rightForestOnly||(j%W>=W*.51))){
              seen[j]=1;queue[tail++]=j
            }
          }
        }
        if(tail<=limit)continue;const scale=Math.max(18,Math.sqrt(limit)*(rightForestOnly?.30:.23));let repainted=0;
        for(let n=0;n<tail;n++){
          const i=queue[n],x=i%W,y=(i/W)|0,warpX=(noise(x,y,scale*2,seed+salt+pass*101)-.5)*scale*.8,warpY=(noise(x+37,y-19,scale*2,seed+salt+pass*137)-.5)*scale*.8,coarse=noise(x+warpX,y+warpY,scale,seed+salt+pass*173),detail=noise(x-warpY,y+warpX,scale*.52,seed+salt+pass*211),field=coarse*.68+detail*.32,palette=patchPalette(elev[i]),pick=Math.min(palette.length-1,Math.floor(field*palette.length)),next=palette[pick];if(type[i]!==next){
            type[i]=next;repainted++
          }
        }
        if(repainted){
          changed=true;anyChange=true
        }
      }
      if(!changed)break
    }
    return anyChange
  }
  function limitTerrainComponents(){
    for(let cycle=0;cycle<4;cycle++){
      const broad=carveLargeComponents({limit:Math.floor(W*H*.10),salt:cycle*811}),forest=carveLargeComponents({rightForestOnly:true,limit:Math.floor(W*H*.01),passes:4,salt:cycle*1237+97});if(!broad&&!forest)break
    }
  }
  // Terrain hazard calculations
  function buildDangerLine(){
    dangerLine.fill(0);const span=6,near=2;for(let y=span;y<H-span;y++)for(let x=span;x<W-span;x++){
      const i=y*W+x,h=currentElevation(i);if(h<.25)continue;let strongest=0,nearDrop=0;for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1],[.7,.7],[-.7,.7],[.7,-.7],[-.7,-.7]]){
        const fx=Math.round(dx*span),fy=Math.round(dy*span),nx=Math.round(dx*near),ny=Math.round(dy*near),drop=h-currentElevation((y+fy)*W+x+fx),nd=h-currentElevation((y+ny)*W+x+nx);if(drop>strongest){
          strongest=drop;nearDrop=nd
        }
      }
      const goalBoost=Math.max(0,1-Math.hypot(x-goal.x,y-goal.y)/220);
      if(strongest>.036-.010*goalBoost&&strongest-nearDrop>.0096-.0024*goalBoost)dangerLine[i]=1
    }
  }
  function shapeGoalSummit(cx,cy){
    const x0=Math.max(0,cx-205),x1=Math.min(W-1,cx+205),y0=Math.max(0,cy-205),y1=Math.min(H-1,cy+205),source=elev.slice();
    const gullies=[.30,1.42,2.65,3.92,5.18];
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      const dx=x-cx,dy=y-cy,dist=Math.hypot(dx,dy);if(dist>205)continue;
      const angle=Math.atan2(dy,dx),influence=1-sm(dist/205),ridge=.028*influence*Math.sin(dist/11+angle*3+noise(x,y,31,seed+208));
      let cut=0;for(const a of gullies){let da=Math.atan2(Math.sin(angle-a),Math.cos(angle-a));cut=Math.max(cut,.078*Math.exp(-(da*da)/(2*.095*.095))*Math.exp(-((dist-62)**2)/(2*78*78)))}
      const i=y*W+x;elev[i]=Math.max(.025,Math.min(.995,source[i]+ridge-cut))
    }
    const apex=cy*W+cx;elev[apex]=Math.min(.998,Math.max(elev[apex],source[apex]+.065))
  }
  // Full map generation
  function generate(s){
    if(moveAnimation?.raf)cancelAnimationFrame(moveAnimation.raf);moveAnimation=null;$("gameMessage").textContent="移動先を指定してください。";seed=s>>>0;probeMarker=null;probeText="";updateProbeMarker();dangerDirty=true;goal={x:W-24,y:Math.round(75+hash(13,29,seed)*450)};
    const axis=x=>START.y+(goal.y-START.y)*x/(W-1)+48*Math.sin(x/145+.4)+23*Math.sin(x/53+1.1);
    let rs=seed;const rand=()=>{
      rs=(rs+0x6D2B79F5)>>>0;let t=rs;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296
    }
    ;
    START.y=Math.round(24+rand()*(H-48));
    player={x:START.x,y:START.y};controllerVector={x:0,y:0};resetFog();updatePlayerMarker();updateMoveEstimate();
    const peaks=Array.from({length:15},(_,i)=>({x:90+i*59+(rand()-.5)*75,y:rand()*H,a:.07+rand()*.16,r:35+rand()*68})),summit={x:goal.x,y:goal.y};
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      let i=y*W+x,t=x/(W-1),ax=axis(x),dist=Math.abs(y-ax),startDist=Math.hypot(x-START.x,y-START.y),variation=.035;variation+=.965*sm(Math.max(0,Math.min(1,(startDist-50)/75)));let h=.105+.43*t+.13*Math.max(0,1-dist/330)+((noise(x,y,300,seed)-.5)*.24+(noise(x,y,125,seed+17)-.5)*.20+(noise(x,y,49,seed+31)-.5)*.13+(noise(x,y,17,seed+53)-.5)*.065)*variation;
      for(const p of peaks){
        let dx=x-p.x,dy=y-p.y;h+=p.a*variation*Math.exp(-(dx*dx+dy*dy)/(2*p.r*p.r))
      }
      for(const [amp,period,phase,width] of [[.16,128,1.2,27],[.13,174,2,32],[.085,225,2.2,24]]){
        let d=Math.abs(y-(ax+period*Math.sin(x/(period*.99)+phase)+28*Math.sin(x/39)));h-=amp*variation*Math.exp(-d*d/(2*width*width))
      }
      h+=.46*Math.exp(-((x-summit.x)**2+(y-summit.y)**2)/(2*61*61))+.10*Math.exp(-((x-(summit.x-112))**2+(y-(summit.y+82))**2)/(2*48*48))+.075*Math.exp(-((x-(summit.x-72))**2+(y-(summit.y-105))**2)/(2*38*38));
      if(x<75)h*=.58+.42*x/75;elev[i]=Math.max(.025,Math.min(1,h))
    }
    for(let y=0;y<H;y++)for(let x=0;x<34;x++){
      let i=y*W+x,dy=(y-START.y)/220;elev[i]=Math.max(.035,elev[i]-.12*(1-x/34)*Math.exp(-dy*dy*2))
    }
    // GOAL周辺は平坦化せず、山頂の尾根・谷筋を追加して起伏を保つ。
    shapeGoalSummit(goal.x,goal.y);
    // GOALの山頂をマップ内の最高点として固定する。
    {const apex=goal.y*W+goal.x;for(let i=0;i<elev.length;i++)if(i!==apex&&elev[i]>.997)elev[i]=.996;elev[apex]=.999}
    // GOALを山頂の最高標高点へ配置（探索範囲はゴール周辺に限定）。
    {const intended={...goal};let high=-Infinity,best=Infinity,bx=goal.x,by=goal.y;const sx=Math.max(0,intended.x-205),ex=W-1,sy=Math.max(0,intended.y-205),ey=Math.min(H-1,intended.y+205);for(let y=sy;y<=ey;y++)for(let x=sx;x<=ex;x++){
      const i=y*W+x,h=elev[i],dist=(x-intended.x)**2+(y-intended.y)**2;if(h>high){high=h;best=dist;bx=x;by=y}else if(h===high&&dist<best){best=dist;bx=x;by=y}
    }
    goal={x:bx,y:by}}
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      let i=y*W+x,typeSlope=slopeAt(x,y,elev),wet=noise(x,y,190,seed+91);type[i]=classify(elev[i],typeSlope,wet)
    }
    // 山頂域に積雪・深雪の斑状パッチを追加し、高所の積雪帯を広げる。
    for(let y=0;y<H;y++)for(let x=Math.max(0,goal.x-230);x<W;x++){
      const i=y*W+x,dist=Math.hypot(x-goal.x,y-goal.y),h=elev[i];if(dist>230||h<.57)continue;
      const near=1-sm(dist/230),snowField=.58*noise(x,y,68,seed+601)+.42*noise(x+29,y-17,27,seed+619),score=snowField+.25*near+.12*Math.max(0,(h-.55)/.45);
      if(score>.60)type[i]=score>.80?7:5
    }
    // スタート周辺を乾燥した開始適地に固定
    for(let y=0;y<H;y++)for(let x=0;x<28;x++){
      let dx=x,dy=y-START.y;if(dx*dx+dy*dy<22*22)type[y*W+x]=dx*dx+dy*dy<9*9?0:1
    }
    limitTerrainComponents();
    flattenWaterBodies();
    carveRivers();
    flattenWaterBodies();
    for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){
      let i=y*W+x;shade[i]=Math.max(-.18,Math.min(.18,(-(elev[i+1]-elev[i-1])*.75-(elev[i+W]-elev[i-W])*.65)*1.2))
    }
    makeHiddenRoutes(rand);buildRouteControls();render()
  }
  // Hidden route generation
  function flattenWaterBodies(){
    const total=W*H,seen=new Uint8Array(total),queue=new Int32Array(total);
    for(let start=0;start<total;start++){
      if(seen[start]||type[start]!==8)continue;let head=0,tail=0,sum=0;queue[tail++]=start;seen[start]=1;
      while(head<tail){const i=queue[head++],x=i%W;sum+=elev[i];for(const j of [x?i-1:-1,x<W-1?i+1:-1,i>=W?i-W:-1,i<total-W?i+W:-1])if(j>=0&&!seen[j]&&type[j]===8){seen[j]=1;queue[tail++]=j}}
      const level=sum/tail;for(let n=0;n<tail;n++)elev[queue[n]]=level
    }
  }
  function traceRiverToLeftEdge(sx,sy,edgeY,tag){
    let x=Math.max(2,Math.min(W-3,Math.round(sx))),y=Math.max(2,Math.min(H-3,Math.round(sy))),prevDy=0;const startX=x,path=[y*W+x];
    while(x>0){
      const nx=x-1,cur=elev[y*W+x],desiredY=sy+(edgeY-sy)*(startX-nx)/startX;let bestY=y,bestScore=Infinity;
      for(let dy=-2;dy<=2;dy++){
        const ny=Math.max(1,Math.min(H-2,y+dy)),next=elev[ny*W+nx],rise=Math.max(0,next-cur),drop=Math.max(0,cur-next),turn=Math.abs(dy-prevDy);
        const score=next+rise*2.2+Math.max(0,drop-.002)*.65+Math.abs(ny-desiredY)*.00012+Math.abs(dy)*.0007+turn*.00065+noise(nx,ny,13,seed+tag)*.00035;
        if(score<bestScore){bestScore=score;bestY=ny}
      }
      prevDy=bestY-y;x=nx;y=bestY;path.push(y*W+x)
    }
    return path
  }
  function traceRiverPath(sx,sy,targetX,targetY,tag,maxSteps=1800){
    let x=Math.max(2,Math.min(W-3,Math.round(sx))),y=Math.max(2,Math.min(H-3,Math.round(sy))),prevX=0,prevY=0;const path=[],seen=new Uint8Array(W*H),targetIsEdge=targetX===0||targetX===W-1||targetY===0||targetY===H-1;
    for(let step=0;step<maxSteps;step++){
      const i=y*W+x;if(seen[i])break;seen[i]=1;path.push(i);
      if(targetIsEdge?(Math.hypot(x-targetX,y-targetY)<1.5):(Math.hypot(x-targetX,y-targetY)<2.5))break;
      let best=-1,bestScore=Infinity;
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        if(!dx&&!dy)continue;const nx=x+dx,ny=y+dy;if(nx<1||nx>=W-1||ny<1||ny>=H-1)continue;const j=ny*W+nx;if(seen[j])continue;
        const cur=elev[i],nh=elev[j],dist=Math.hypot(targetX-x,targetY-y),nextDist=Math.hypot(targetX-nx,targetY-ny),progress=dist-nextDist;
        const uphill=Math.max(0,nh-cur),turn=(prevX||prevY)?1-(dx*prevX+dy*prevY)/(Math.hypot(dx,dy)*Math.hypot(prevX,prevY)):0;
        const score=nh+uphill*1.7-Math.max(0,cur-nh)*.12-Math.max(0,progress)*.0015+turn*.0012+noise(nx,ny,9,seed+tag)*.001;
        if(score<bestScore){bestScore=score;best=j}
      }
      if(best<0)break;prevX=Math.sign(best%W-x);prevY=Math.sign(((best/W)|0)-y);x=best%W;y=(best/W)|0
    }
    return path
  }
  function stampRiver(path,width,startLevel,endLevel,kind=10){
    if(path.length<2)return;const radius=width/2,total=path.length-1;
    for(let n=0;n<path.length;n++){
      const i=path[n],cx=i%W,cy=(i/W)|0,t=n/total,level=startLevel+(endLevel-startLevel)*t,r=Math.ceil(radius+1);
      for(let y=Math.max(0,cy-r);y<=Math.min(H-1,cy+r);y++)for(let x=Math.max(0,cx-r);x<=Math.min(W-1,cx+r);x++){
        const d=Math.hypot(x-cx,y-cy);if(d>radius+1)continue;const k=y*W+x;if(d<=radius-1){elev[k]=level;type[k]=kind}else{const blend=1-sm((d-(radius-1))/2);elev[k]=elev[k]*(1-blend)+level*blend}
      }
    }
  }
  function stampSpringPond(cx,cy,radius,level){
    const x0=Math.max(0,cx-radius-1),x1=Math.min(W-1,cx+radius+1),y0=Math.max(0,cy-radius-1),y1=Math.min(H-1,cy+radius+1);
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){const d=Math.hypot(x-cx,y-cy);if(d>radius+2)continue;const i=y*W+x;if(d<=radius){elev[i]=level;type[i]=8}else{const w=1-sm((d-radius)/2);elev[i]=elev[i]*(1-w)+level*w}}
  }
  function carveRivers(){
    riverPaths=[];
    // 主流の水源はGOAL山域の高所側。湧水池から左端または上下端へ流す。
    let sx=Math.max(560,goal.x-150),sy=goal.y,best=-Infinity;
    for(let y=Math.max(20,goal.y-135);y<=Math.min(H-21,goal.y+135);y+=2)for(let x=Math.max(540,goal.x-210);x<=goal.x-55;x+=2){const h=elev[y*W+x];if(h>best){best=h;sx=x;sy=y}}
    let edgeY=Math.max(1,Math.min(H-2,Math.round(sy+(sy<START.y?-100:100))));if(Math.abs(edgeY-START.y)<95)edgeY=START.y<H/2?H-2:1;
    const main=traceRiverToLeftEdge(sx,sy,edgeY,seed+7919);if(main.length<80||main[main.length-1]%W!==0)return;
    riverPaths.push(main);
    const springLevel=Math.min(.92,Math.max(.62,elev[main[0]])),mainStart=Math.max(.55,springLevel-.015),mouth=Math.max(.07,Math.min(.20,elev[main[main.length-1]]));
    stampRiver(main,13,mainStart,mouth,10);stampSpringPond(sx,sy,6,springLevel);
    // 支流は本流へ合流し、合流点より高い水位から必ず下る。
    const joinAt=Math.max(45,Math.min(main.length-30,Math.floor(main.length*.38))),join=main[joinAt],jx=join%W,jy=(join/W)|0;
    let bx=Math.max(520,Math.min(W-20,sx+75)),by=Math.max(18,Math.min(H-19,sy+(sy>H/2?-95:95))),branchBest=-Infinity;
    for(let y=Math.max(12,by-45);y<=Math.min(H-13,by+45);y+=2)for(let x=Math.max(500,bx-45);x<=Math.min(W-12,bx+45);x+=2){const h=elev[y*W+x];if(h>branchBest){branchBest=h;bx=x;by=y}}
    const branch=traceRiverPath(bx,by,jx,jy,seed+15401,900);
    if(branch.length>24){const joinLevel=mainStart+(mouth-mainStart)*(joinAt/(main.length-1)),branchStart=Math.min(.94,Math.max(elev[branch[0]],joinLevel+.035));stampRiver(branch,12,branchStart,joinLevel,10);riverPaths.push(branch);stampSpringPond(bx,by,5,branchStart)}
    // 下流にも一度だけ分流を作り、二股に分かれた水系を表現する。
    const splitAt=Math.max(70,Math.min(main.length-40,Math.floor(main.length*.68))),split=main[splitAt],splitX=split%W,splitY=(split/W)|0;
    let outletY=Math.max(1,Math.min(H-2,edgeY+(edgeY<H/2?150:-150)));if(Math.abs(outletY-START.y)<95)outletY=START.y<H/2?H-2:1;
    const outlet=traceRiverToLeftEdge(splitX,splitY,outletY,seed+22637);
    if(outlet.length>80){const splitLevel=mainStart+(mouth-mainStart)*(splitAt/(main.length-1)),outletEnd=Math.max(.05,Math.min(mouth-.02,splitLevel-.04));stampRiver(outlet,11,splitLevel,outletEnd,10);riverPaths.push(outlet)}
  }
  function makeHiddenRoutes(rand){
    hiddenRoutes=[];discovered=[];const routeCount=3+Math.floor(rand()*4),lengthFactor=1.25-((routeCount-3)/3)*.5;
    // 右側の高所・局所的な起伏を優先する。低所方向に通路を伸ばせる余白も確保。
    const candidates=[];for(let y=80;y<H-80;y+=4)for(let x=535;x<W-115;x+=4){
      const i=y*W+x,s=slopeAt(x,y,elev),h=elev[i];
      const local=(elev[y*W+Math.min(W-1,x+28)]+elev[y*W+Math.max(0,x-28)]+elev[Math.min(H-1,y+28)*W+x]+elev[Math.max(0,y-28)*W+x])*.25;
      const gx=(elev[y*W+Math.min(W-1,x+4)]-elev[y*W+Math.max(0,x-4)])/8;
      const gy=(elev[Math.min(H-1,y+4)*W+x]-elev[Math.max(0,y-4)*W+x])/8,gm=Math.hypot(gx,gy);
      if(h>.43&&s>.018&&gm>.00045){
        const ux=-gx/gm,uy=-gy/gm;if(x+ux*145<18||x+ux*145>W-18||y+uy*145<18||y+uy*145>H-18)continue;
        const relief=Math.max(0,h-local);candidates.push({x,y,s,h,gx,gy,score:h*.62+relief*2.3+s*1.25+rand()*.018})
      }
    }
    candidates.sort((a,b)=>b.score-a.score);
    // 3〜6地点を選ぶ。地点数に応じて奥行きを補正し、長い通路ほど広い間隔を取る。
    for(const c of candidates){
      if(hiddenRoutes.length===routeCount)break;const length=(80+rand()*40)*lengthFactor;if(hiddenRoutes.every(p=>Math.hypot(p.x-c.x,p.y-c.y)>=(p.length+length)/2+35))hiddenRoutes.push({...c,r:14,length,phase:rand()*Math.PI*2,low:{x:-c.gx/Math.hypot(c.gx,c.gy),y:-c.gy/Math.hypot(c.gx,c.gy)}})
    }
    // 各通路は独立レイヤー。地形線に沿った少し不均一な幅で、丸みを残しつつ完全な定型カプセルを避ける。
    hiddenRoutes.forEach(p=>{
      p.elev=new Float32Array(elev);p.type=new Uint8Array(type);p.mask=new Uint8Array(W*H);
      const cx=Math.round(p.x),cy=Math.round(p.y),center=elev[cy*W+cx],radius=p.r,spine=Math.max(0,p.length-2*radius),ex=cx+p.low.x*spine,ey=cy+p.low.y*spine;
      const margin=radius+2,x0=Math.max(0,Math.floor(Math.min(cx,ex)-margin)),x1=Math.min(W-1,Math.ceil(Math.max(cx,ex)+margin)),y0=Math.max(0,Math.floor(Math.min(cy,ey)-margin)),y1=Math.min(H-1,Math.ceil(Math.max(cy,ey)+margin));p.bounds={x0,x1,y0,y1};
      for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
        const vx=ex-cx,vy=ey-cy,den=vx*vx+vy*vy,t=den?Math.max(0,Math.min(1,((x-cx)*vx+(y-cy)*vy)/den)):0,dx=x-(cx+vx*t),dy=y-(cy+vy*t),d=Math.hypot(dx,dy),along=(x-cx)*p.low.x+(y-cy)*p.low.y;
        const localRadius=radius*(1+.10*Math.sin(along/Math.max(1,p.length)*Math.PI*3+p.phase)+.035*Math.sin(along/Math.max(1,p.length)*Math.PI*7+p.phase));if(d>=localRadius)continue;const i=y*W+x;
        // 通行用の緩傾斜帯を約28px幅に広げ、中央約20pxを緩やかにする。外周4pxで地図Aへブレンド。
        const w=1-sm(Math.max(0,Math.min(1,(d-(localRadius-4))/4)));
        const across=(x-cx)*(-p.low.y)+(y-cy)*p.low.x;
        const gentle=center+(p.gx*p.low.x+p.gy*p.low.y)*along*.28+(p.gx*(-p.low.y)+p.gy*p.low.x)*across*.18;
        p.elev[i]=elev[i]*(1-w)+gentle*w;p.mask[i]=Math.round(w*255)
      }
      // すべての標高変更を終えてから地形種類を再分類し、走査順に依存する継ぎ目を防ぐ。
      for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
        const i=y*W+x;if(!p.mask[i])continue;if(type[i]===10){p.type[i]=10;continue}const sl=slopeAt(x,y,p.elev),wet=noise(x,y,190,seed+91);p.type[i]=classify(p.elev[i],sl,wet)
      }
    }
    );
  }
  function buildRouteControls(){
    let el=$("routeControls");el.innerHTML=hiddenRoutes.map((p,i)=>`<div class="route-card"><div><strong>隠しルート ${i+1}</strong><small>高所 X:${Math.round(p.x)} / Y:${Math.round(p.y)} ・ ${Math.round(p.length)}× 安全帯約20px</small></div><button data-route="${i}">未発見</button></div>`).join("");el.querySelectorAll("button").forEach(b=>b.onclick=()=>{
      let i=+b.dataset.route;discovered[i]=!discovered[i];dangerDirty=true;syncRouteUI();render()
    }
    );$("revealAll").textContent=`${hiddenRoutes.length}箇所すべて発見`;syncRouteUI()
  }
  function syncRouteUI(){
    document.querySelectorAll("[data-route]").forEach(b=>{
      let on=discovered[+b.dataset.route];b.textContent=on?"発見済み":"未発見";b.classList.toggle("found",on)
    }
    );$("routeStatus").textContent=`発見済み：${discovered.filter(Boolean).length} / ${hiddenRoutes.length}`
  }
  function currentElevation(i){
    let v=elev[i];for(let n=0;n<hiddenRoutes.length;n++){
      let p=hiddenRoutes[n];if(discovered[n]&&p.mask[i]){
        let w=p.mask[i]/255;v=v*(1-w)+p.elev[i]*w
      }
    }
    return v
  }
  function currentTerrainColor(i,colors){
    let v=colors[type[i]];for(let n=0;n<hiddenRoutes.length;n++){
      let p=hiddenRoutes[n],w=discovered[n]?p.mask[i]/255*.42:0;if(!w)continue;const t=colors[p.type[i]];v=v.map((c,k)=>c*(1-w)+t[k]*w)
    }
    return v
  }
  // Canvas drawing helpers
  function marker(x,y,label,color){
    ctx.save();ctx.beginPath();ctx.arc(x,y,9,0,Math.PI*2);ctx.fillStyle="#111820";ctx.fill();ctx.strokeStyle=color;ctx.lineWidth=2;ctx.stroke();ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();ctx.font="bold 15px system-ui";ctx.textBaseline="middle";ctx.textAlign=label==="START"?"left":"right";ctx.lineWidth=3;ctx.strokeStyle="#111820";let tx=x+(label==="START"?13:-13),ty=y-15;ctx.strokeText(label,tx,ty);ctx.fillStyle="#fff";ctx.fillText(label,tx,ty);ctx.restore()
  }
  function elevationColor(h){
    let stops=[[0,[255,214,219]],[.2,[246,157,164]],[.4,[225,91,101]],[.6,[177,42,58]],[.8,[112,25,49]],[1,[61,20,48]]];for(let j=1;j<stops.length;j++)if(h<=stops[j][0]){
      let a=stops[j-1],b=stops[j],t=(h-a[0])/(b[0]-a[0]);return a[1].map((v,k)=>v+(b[1][k]-v)*t)
    }
    return stops[5][1]
  }
  function render(){
    if(!probeMarker&&!probeText)$('elevationValue').textContent=interactionMode==='probe'?'マップをタップして標高値を確認':'表示移動モード · ドラッグで操作';if(dangerDirty){
      buildDangerLine();dangerDirty=false
    }
    let im=ctx.createImageData(W,H),d=im.data,colors=TYPES.map(v=>hex(v[1])),showTerrain=mode!=="contour",showLines=mode!=="terrain",minor=+$("minor").value,major=+$("major").value,terrainAlpha=+$("terrainOpacity").value,maskAlpha=+$("elevationOpacity").value,renderShade=shade;
    if(discovered.some(Boolean)){
      renderShade=shade.slice();hiddenRoutes.forEach((route,n)=>{
        if(!discovered[n]||!route.bounds)return;const {x0,x1,y0,y1}=route.bounds;for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
          let dx=(currentElevation(y*W+Math.min(W-1,x+1))-currentElevation(y*W+Math.max(0,x-1)))*.75,dy=(currentElevation(Math.min(H-1,y+1)*W+x)-currentElevation(Math.max(0,y-1)*W+x))*.65;renderShade[y*W+x]=Math.max(-.18,Math.min(.18,(-dx-dy)*1.2))
        }
      }
      )
    }
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      let i=y*W+x,p=i*4,h=currentElevation(i),r,g,b;
      if(showTerrain){
        let c=currentTerrainColor(i,colors);r=c[0];g=c[1];b=c[2];if(mode==="both"){
          r=29+(r-29)*terrainAlpha;g=39+(g-39)*terrainAlpha;b=48+(b-48)*terrainAlpha
        }
        if($("shade").checked){
          let f=1+renderShade[i];r*=f;g*=f;b*=f
        }
      }
      else{
        r=25;g=32;b=41
      }
      if(showTerrain&&type[i]===10&&((x+2*y)%9<2)){
        r=r*.48+150*.52;g=g*.48+239*.52;b=b*.48+221*.52
      }
      if(showLines&&maskAlpha>0){
        let c=elevationColor(h),a=maskAlpha*(mode==="both"?.95:1);r=r*(1-a)+c[0]*a;g=g*(1-a)+c[1]*a;b=b*(1-a)+c[2]*a
      }
      if(showLines){
        let hx=currentElevation(Math.min(H-1,y+1)*W+x)*1000,hy=currentElevation(y*W+Math.min(W-1,x+1))*1000,hm=h*1000,cross=(a,b,step)=>Math.floor(a/step)!==Math.floor(b/step),maj=cross(hm,hx,major)||cross(hm,hy,major),min=cross(hm,hx,minor)||cross(hm,hy,minor);if(maj){
          r=239;g=220;b=190
        }
        else if(min){
          r=r*.42+145*.58;g=g*.42+157*.58;b=b*.42+165*.58
        }
      }
      if($("dangerLine").checked&&dangerLine[i]&&((x+y*2)%6<3)){
        // 地形色を覆うベタ塗りではなく、少し透ける斜線パターンで危険ラインを示す。
        r=r*.32+232*.68;g=g*.32+105*.68;b=b*.32+101*.68
      }
      d[p]=r;d[p+1]=g;d[p+2]=b;d[p+3]=255
    }
    ctx.putImageData(im,0,0);if($("markers").checked){
      marker(10,START.y,"START","#f3d16d");marker(Math.min(W-10,goal.x),goal.y,"GOAL","#fff0a6")
    }
    // カプセルの概形と「低所→高所」軸をプレビュー。高所アンカーから地形の低い側へ通路が延びる。
    hiddenRoutes.forEach((p,i)=>{
      if(!discovered[i])return;const radius=p.r,spine=p.length-2*radius,lx=p.x+p.low.x*spine,ly=p.y+p.low.y*spine,nx=-p.low.y,ny=p.low.x,outline=[];for(let j=0;j<=16;j++){
        const t=j/16,along=spine*t,r=radius*(1+.10*Math.sin(along/Math.max(1,p.length)*Math.PI*3+p.phase)+.035*Math.sin(along/Math.max(1,p.length)*Math.PI*7+p.phase));outline.push([p.x+p.low.x*along+nx*r,p.y+p.low.y*along+ny*r])
      }
      const theta=Math.atan2(ny,nx),rend=radius*(1+.10*Math.sin(spine/Math.max(1,p.length)*Math.PI*3+p.phase)+.035*Math.sin(spine/Math.max(1,p.length)*Math.PI*7+p.phase));for(let j=1;j<=8;j++){
        const a=theta-Math.PI*j/8;outline.push([lx+rend*Math.cos(a),ly+rend*Math.sin(a)])
      }
      for(let j=16;j>=0;j--){
        const t=j/16,along=spine*t,r=radius*(1+.10*Math.sin(along/Math.max(1,p.length)*Math.PI*3+p.phase)+.035*Math.sin(along/Math.max(1,p.length)*Math.PI*7+p.phase));outline.push([p.x+p.low.x*along-nx*r,p.y+p.low.y*along-ny*r])
      }
      const rstart=radius*(1+.035*Math.sin(p.phase));for(let j=1;j<8;j++){
        const a=theta+Math.PI+Math.PI*j/8;outline.push([p.x+rstart*Math.cos(a),p.y+rstart*Math.sin(a)])
      }
      ctx.save();ctx.globalAlpha=.22;ctx.fillStyle="#f2d28c";ctx.beginPath();ctx.moveTo(...outline[0]);outline.slice(1).forEach(q=>ctx.lineTo(...q));ctx.closePath();ctx.fill();ctx.globalAlpha=.9;ctx.lineWidth=1.5;ctx.setLineDash([5,4]);ctx.strokeStyle="#fff0c7";ctx.beginPath();ctx.moveTo(lx,ly);ctx.lineTo(p.x, p.y);ctx.stroke();ctx.setLineDash([]);
      // 低所側から高所側へ向く矢印
      const ax=lx+(p.x-lx)*.44,ay=ly+(p.y-ly)*.44,ux=-p.low.x,uy=-p.low.y;ctx.strokeStyle="#fff1cb";ctx.fillStyle="#fff1cb";ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(ax-ux*12,ay-uy*12);ctx.lineTo(ax+ux*9,ay+uy*9);ctx.stroke();ctx.beginPath();ctx.moveTo(ax+ux*9,ay+uy*9);ctx.lineTo(ax+ux*2-uy*5,ay+uy*2+ux*5);ctx.lineTo(ax+ux*2+uy*5,ay+uy*2-ux*5);ctx.closePath();ctx.fill();
      ctx.fillStyle="#f6dda0";ctx.strokeStyle="#233027";ctx.lineWidth=2;ctx.beginPath();ctx.arc(p.x,p.y,6,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.font="bold 10px system-ui";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillStyle="#17201a";ctx.fillText(String(i+1),p.x,p.y);ctx.restore()
    }
    )
    $("seed").textContent=`SEED: ${seed} / GOAL Y: ${goal.y}`
  }
  // Screen-positioned player and elevation markers
  function positionMapOverlay(el,x,y,size){
    const r=vp.getBoundingClientRect();el.style.left=`${px+x/W*r.width*zoom-size/2}px`;el.style.top=`${py+y/H*r.height*zoom-size/2}px`
  }
  function updatePlayerMarker(){
    const el=$("playerMarker");if(el)positionMapOverlay(el,player.x,player.y,30)
  }
  function updateProbeMarker(){
    const el=$("probeMarker");if(!el)return;el.hidden=!probeMarker;if(probeMarker)positionMapOverlay(el,probeMarker.x,probeMarker.y,28)
  }
  // Controller direction and movement
  function sampleDirectionOffset(max){
    if(max<=0)return 0;let total=0;for(let d=-max;d<=max;d++)total+=max+1-Math.abs(d);let roll=Math.random()*total;for(let d=-max;d<=max;d++){
      roll-=max+1-Math.abs(d);if(roll<0)return d
    }
    return 0
  }
  const terrainDistanceChange=[0,-1,-3,-4,-7,-4,-5,-10,-8,-5,-8];
  // 係数が小さい地形ほど移動時の疲労負担を増やす。
  const terrainMovementFactors=[1.05,1.0,.8,.75,.7,.6,.65,.55,.6,.8,.4];
  const weatherEffortMeters={快晴:2,曇天:1,小雨:-2,大雨:-3,濃霧:-8,雷雨:-3,降雪:-5,豪雪:-8,吹雪:-10,氷嵐:-12,氷雷:-12};
  const weatherFatigue={"快晴":[0,0],"曇天":[0,0],"小雨":[.003,0],"大雨":[.01,0],"濃霧":[0,1000],"雷雨":[.01,300],"降雪":[.015,300],"豪雪":[.02,500],"吹雪":[.03,750],"氷嵐":[.05,1000],"氷雷":[.10,2000]};
  const FATIGUE_PER_75M=900, FATIGUE_PER_MOVE=200;
  const uphillResistance=[[0,1],[5,1],[10,1.2],[15,1.5],[20,2.8],[25,6],[30,14],[35,30],[45,80]];
  const downhillResistance=[[0,1],[5,1],[10,1.05],[15,1.2],[20,2],[25,4],[30,9],[35,20],[45,50]];
  function interpolateResistance(angle,table){
    if(angle>=table[table.length-1][0])return table[table.length-1][1];
    for(let i=1;i<table.length;i++)if(angle<=table[i][0]){const [a0,r0]=table[i-1],[a1,r1]=table[i],t=(angle-a0)/(a1-a0);return r0+(r1-r0)*t}
    return 1
  }
  function sampleStabilityPercent(max){
    max=Math.max(0,Math.floor(max));if(!max)return 0;
    const choices=[[0,2*max+1]];
    for(let n=1;n<=max;n++){choices.push([n,2*max+1-n]);choices.push([-n,n])}
    return weightedPick(choices)
  }
  function sampleElevationAt(x,y){
    x=Math.max(0,Math.min(W-1,x));y=Math.max(0,Math.min(H-1,y));
    const x0=Math.floor(x),y0=Math.floor(y),x1=Math.min(W-1,x0+1),y1=Math.min(H-1,y0+1),fx=x-x0,fy=y-y0;
    const a=currentElevation(y0*W+x0)*(1-fx)+currentElevation(y0*W+x1)*fx;
    const b=currentElevation(y1*W+x0)*(1-fx)+currentElevation(y1*W+x1)*fx;
    return a*(1-fy)+b*fy
  }
  function isRiverAt(x,y){const ix=Math.max(0,Math.min(W-1,Math.round(x))),iy=Math.max(0,Math.min(H-1,Math.round(y)));return type[iy*W+ix]===10}
  function findRiverContact(from,to){
    if(isRiverAt(from.x,from.y))return null;
    const distance=Math.hypot(to.x-from.x,to.y-from.y),steps=Math.max(1,Math.ceil(distance));
    for(let n=1;n<=steps;n++){const t=n/steps,x=from.x+(to.x-from.x)*t,y=from.y+(to.y-from.y)*t;if(!isRiverAt(x,y))continue;
      let best=null,bestD=Infinity;for(const path of riverPaths)for(let i=0;i<path.length;i++){const p=path[i],d=Math.hypot(p%W-x,((p/W)|0)-y);if(d<bestD){bestD=d;best={path,index:i}}}
      if(best)return{point:{x,y},...best}
    }
    return null
  }
  function riverDriftRoute(from,contact){
    const path=contact.path,index=contact.index,centerIndex=path[index],points=[{...from},contact.point,{x:centerIndex%W,y:(centerIndex/W)|0}];let carried=0,previous=points[2];
    for(let i=index+1;i<path.length&&carried<70;i++){const p={x:path[i]%W,y:(path[i]/W)|0};carried+=Math.hypot(p.x-previous.x,p.y-previous.y);points.push(p);previous=p}
    return points
  }
  function currentTerrainTypeAt(i){
    let kind=type[i];for(let n=0;n<hiddenRoutes.length;n++)if(discovered[n]&&hiddenRoutes[n].mask[i]>127)kind=hiddenRoutes[n].type[i];return kind
  }
  function calculateMove(offset=0,stabilityPercent=0){
    const dialLimit=$("moveController").getBoundingClientRect().width/2-14,len=Math.hypot(controllerVector.x,controllerVector.y);
    if(!dialLimit||len<.01)return{target:{...player},distance:0,requested:0,terrainChange:0,angle:0,resistance:1,stabilityPercent,repetitionLoss:3*movesThisPhase*worldScale};
    const request=Math.min(1,len/dialLimit)*STATS.脚力*worldScale,angle=Math.atan2(controllerVector.y,controllerVector.x)+offset*Math.PI/180,ux=Math.cos(angle),uy=Math.sin(angle);
    const rawX=player.x+ux*request/(3*worldScale),rawY=player.y+uy*request/(3*worldScale),edgeTarget={x:Math.max(0,Math.min(W-1,rawX)),y:Math.max(0,Math.min(H-1,rawY))};
    const edgeDistance=Math.hypot(edgeTarget.x-player.x,edgeTarget.y-player.y)*3*worldScale;if(edgeDistance<.01)return{target:{...player},distance:0,requested:0,terrainChange:0,angle:0,resistance:1,stabilityPercent,repetitionLoss:3*movesThisPhase*worldScale};
    const pixelDistance=Math.hypot(edgeTarget.x-player.x,edgeTarget.y-player.y),segments=Math.max(1,Math.ceil(pixelDistance)),segmentMeters=edgeDistance/segments;let terrainChange=0,resistance=0,angleSum=0;
    let prevH=sampleElevationAt(player.x,player.y)*1000,dangerLineCrossed=false,dangerLineEntryDistance=null,terrainFactorSum=0,xResistanceSum=0;
    const startIx=Math.max(0,Math.min(W-1,Math.round(player.x))),startIy=Math.max(0,Math.min(H-1,Math.round(player.y)));
    let wasOnDangerLine=Boolean(dangerLine[startIy*W+startIx]),riverStart=type[startIy*W+startIx]===10;
    for(let part=1;part<=segments;part++){
      const t=part/segments,x=player.x+(edgeTarget.x-player.x)*t,y=player.y+(edgeTarget.y-player.y)*t,ix=Math.max(0,Math.min(W-1,Math.round(x))),iy=Math.max(0,Math.min(H-1,Math.round(y))),idx=iy*W+ix;
      const h=sampleElevationAt(x,y)*1000,dh=h-prevH,gradeAngle=Math.atan2(Math.abs(dh),segmentMeters)*180/Math.PI;
      const factor=interpolateResistance(gradeAngle,dh>=0?uphillResistance:downhillResistance)*(riverStart?5:1),onDangerLine=Boolean(dangerLine[idx]);
      if(onDangerLine&&!wasOnDangerLine){dangerLineCrossed=true;if(dangerLineEntryDistance===null)dangerLineEntryDistance=edgeDistance*t}
      wasOnDangerLine=onDangerLine;
      const terrainKind=currentTerrainTypeAt(idx);terrainChange+=terrainDistanceChange[terrainKind]*worldScale;terrainFactorSum+=terrainMovementFactors[terrainKind];resistance+=factor;angleSum+=gradeAngle;xResistanceSum+=.30*Math.pow(x/(W-1),3);prevH=h;
    }
    terrainChange/=segments;resistance/=segments;const avgAngle=angleSum/segments;
    const dangerLineMultiplier=dangerLineCrossed?20:1;resistance*=dangerLineMultiplier;
    const afterTerrain=Math.max(0,edgeDistance+terrainChange),afterSlope=afterTerrain/resistance,afterStability=afterSlope*(1+stabilityPercent/100),xResistance=xResistanceSum/segments,repetitionReduction=Math.min(1,.10*movesThisPhase),distance=Math.max(0,afterStability*(1-xResistance)*(1-repetitionReduction));
    let travel=Math.min(edgeDistance,distance);
    // 危険ラインを越えるだけの距離が足りなくても、ライン直前ではなく最初の進入地点まで進めて止める。
    if(dangerLineEntryDistance!==null)travel=Math.min(edgeDistance,Math.max(travel,dangerLineEntryDistance));
    const target={x:Math.max(0,Math.min(W-1,player.x+ux*travel/(3*worldScale))),y:Math.max(0,Math.min(H-1,player.y+uy*travel/(3*worldScale)))};
    return{target,distance:travel,requested:edgeDistance,terrainChange,angle:avgAngle,resistance,stabilityPercent,repetitionReduction,xResistance,riverStart,dangerLineCrossed,dangerLineEntryDistance,terrainEffort:terrainFactorSum/segments}
  }
  function measureActualPathEffort(points){
    let factorSum=0,angleSum=0,segments=0;
    for(let leg=1;leg<points.length;leg++){
      const from=points[leg-1],to=points[leg],pixelDistance=Math.hypot(to.x-from.x,to.y-from.y),steps=Math.max(1,Math.ceil(pixelDistance)),meters=pixelDistance*3*worldScale;let prevH=sampleElevationAt(from.x,from.y)*1000;
      for(let part=1;part<=steps;part++){const t=part/steps,x=from.x+(to.x-from.x)*t,y=from.y+(to.y-from.y)*t,ix=Math.max(0,Math.min(W-1,Math.round(x))),iy=Math.max(0,Math.min(H-1,Math.round(y))),idx=iy*W+ix,h=sampleElevationAt(x,y)*1000,dh=h-prevH;factorSum+=terrainMovementFactors[currentTerrainTypeAt(idx)];angleSum+=Math.atan2(Math.abs(dh),meters/steps)*180/Math.PI;segments++;prevH=h}
    }
    return{terrainFactor:factorSum/Math.max(1,segments),angle:angleSum/Math.max(1,segments)}
  }
  function updateMoveEstimate(){
    const estimate=calculateMove(0,0);$("moveEstimate").textContent=`予想移動距離（従来尺度）：約${Math.round(estimate.distance/worldScale)}m`;
    $("moveConfirm").disabled=estimate.distance<1||!!moveAnimation
  }
  function setControllerPoint(e){
    const dial=$("moveController"),rect=dial.getBoundingClientRect(),cx=rect.left+rect.width/2,cy=rect.top+rect.height/2,rawX=e.clientX-cx,rawY=e.clientY-cy,limit=rect.width/2-14,len=Math.hypot(rawX,rawY),scale=len>limit?limit/len:1,x=rawX*scale,y=rawY*scale;controllerVector={x,y};dial.style.setProperty("--cursor-x",`${x}px`);dial.style.setProperty("--cursor-y",`${y}px`);updateMoveEstimate()
  }
  function confirmMove(){
    if(moveAnimation)return;
    plannedDirectionOffset=sampleDirectionOffset(STATS.向力);
    const stabilityPercent=sampleStabilityPercent(STATS.定力)/2,result=calculateMove(plannedDirectionOffset,stabilityPercent),from={...player},contact=findRiverContact(from,result.target),waypoints=contact?riverDriftRoute(from,contact):[from,result.target],target=waypoints.at(-1),distance=waypoints.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p.x-waypoints[i].x,p.y-waypoints[i].y),0)*3*worldScale;
    if(distance<1){$("gameMessage").textContent="この地形と傾斜ではほとんど進めません。";updateMoveEstimate();return}
    const displayDistance=Math.round(distance/worldScale),terrainBefore=Math.round(sampleElevationAt(from.x,from.y)*1000),terrainAfter=Math.round(sampleElevationAt(target.x,target.y)*1000),elevationDelta=terrainAfter-terrainBefore;
    const elevationDeltaText=`${elevationDelta>=0?"+":""}${elevationDelta}m`,actualEffort=measureActualPathEffort(waypoints),knowledgePercent=sampleStabilityPercent(STATS.定力)/2,knowledgeRadius=STATS.知力*(1+knowledgePercent/100),repeatPercent=Math.round(result.repetitionReduction*100),riverText=contact?"｜川に接触：中央へ移動後、下流へ最大70px流下":"",riverStartText=result.riverStart?"｜川域出発の傾斜抵抗×5":"";
    // 疲労は実移動距離を基礎に、地形・傾斜・天候・気温で補正する。
    const terrainEffort=1/Math.max(.1,actualEffort.terrainFactor),slopeEffort=1+Math.min(.6,Math.max(0,actualEffort.angle)/30*.6),weatherMeters=weatherEffortMeters[weather]??0,weatherEffort=Math.max(.85,Math.min(1.5,1-weatherMeters/100)),temperatureEffort=1+Math.abs(temperature)/100,dangerEffort=result.dangerLineCrossed?1.15:1;
    // 天候補正は危険ライン補正後に適用。割合疲労は移動直前の黄色+緑色領域を基準にする。
    const fatigueBeforeWeather=(FATIGUE_PER_75M*(displayDistance/75)+FATIGUE_PER_MOVE)*terrainEffort*slopeEffort*temperatureEffort*dangerEffort*weatherEffort;
    const [weatherRate,weatherFixed]=weatherFatigue[weather]||[0,0],currentYellowGreenHp=1250*(1+STATS.地力/100)*(55+hpTension)*(1-hpInjuryPct),weatherPercentFatigue=Math.round(currentYellowGreenHp*weatherRate),weatherFatigueTotal=weatherPercentFatigue+weatherFixed,fatigueCost=Math.round(fatigueBeforeWeather+weatherFatigueTotal);
    facing=waypoints.length>2?Math.atan2(waypoints.at(-1).y-waypoints.at(-2).y,waypoints.at(-1).x-waypoints.at(-2).x):Math.atan2(target.y-from.y,target.x-from.x);const duration=2000,started=performance.now(),legLengths=waypoints.slice(1).map((p,i)=>Math.hypot(p.x-waypoints[i].x,p.y-waypoints[i].y)),routeLength=legLengths.reduce((a,b)=>a+b,0);moveAnimation={raf:0};$("moveConfirm").disabled=true;$("gameMessage").textContent=`移動中：距離${displayDistance}m（従来尺度）\n標高：${terrainBefore}m→${terrainAfter}m（${elevationDeltaText}）`;
    function step(now){
      const t=Math.min(1,(now-started)/duration),ease=t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2,along=ease*routeLength;let left=along,leg=0;while(leg<legLengths.length-1&&left>legLengths[leg]){left-=legLengths[leg];leg++}const ratio=legLengths[leg]?Math.min(1,left/legLengths[leg]):1,a=waypoints[leg],b=waypoints[leg+1];player.x=a.x+(b.x-a.x)*ratio;player.y=a.y+(b.y-a.y)*ratio;if(legLengths[leg])facing=Math.atan2(b.y-a.y,b.x-a.x);revealFanAt(player.x,player.y,facing);updatePlayerMarker();if(t<1){
        moveAnimation.raf=requestAnimationFrame(step)
      }
      else{
        player={...target};movesThisPhase++;hpFatiguePct=Math.min(1-hpInjuryPct,hpFatiguePct+fatigueCost/INITIAL_HP);updateHealthMeter();revealCircleAt(player.x,player.y,knowledgeRadius);moveAnimation=null;updatePlayerMarker();updateMoveEstimate();const dangerText=result.dangerLineCrossed?"｜危険ライン通過抵抗×20":"",weatherText="天候疲労 +"+weatherFatigueTotal+"HP（割合 "+Math.round(weatherRate*10000)/100+"%"+(weatherFixed?" + 固定 "+weatherFixed:"")+"）";$("gameMessage").textContent=`移動距離：${displayDistance}m（従来尺度）｜標高：${terrainBefore}m→${terrainAfter}m（${elevationDeltaText}）\n疲労：+${fatigueCost}HP｜補正：地形×${terrainEffort.toFixed(2)}・傾斜${actualEffort.angle.toFixed(1)}°/抵抗×${result.resistance.toFixed(2)}${riverStartText}${dangerText}${riverText}・${weatherText}・気温×${temperatureEffort.toFixed(2)}・定力${stabilityPercent>=0?"+":""}${stabilityPercent}%・X座標抵抗${Math.round(result.xResistance*100)}%・同一フェーズ移動-${repeatPercent}%・知力公開${knowledgeRadius.toFixed(1)}px`
      }
    }
    moveAnimation.raf=requestAnimationFrame(step)
  }
  function apply(){
    const r=vp.getBoundingClientRect();px=Math.max(r.width-r.width*zoom,Math.min(0,px));py=Math.max(r.height-r.height*zoom,Math.min(0,py));const transform=`translate(${px}px,${py}px) scale(${zoom})`;cv.style.transform=transform;fogCv.style.transform=transform;updatePlayerMarker();updateProbeMarker();syncZoomButtons()
  }
  function syncZoomButtons(){
    document.querySelectorAll(".zoom-button").forEach(b=>{
      const active=+b.dataset.zoom===zoom;b.classList.toggle("active",active);b.setAttribute("aria-pressed",String(active))
    }
    )
  }
  function setZoom(level){
    const r=vp.getBoundingClientRect();zoom=[1,3,6].includes(+level)?+level:1;if(zoom===1){
      px=0;py=0
    }
    else{
      px=r.width/2-player.x/W*r.width*zoom;py=r.height/2-player.y/H*r.height*zoom
    }
    apply()
  }
  // Map interaction modes and pointer input
  function setInteractionMode(next){
    interactionMode=next;const moving=next==="pan";$("moveMode").classList.toggle("active",moving);$("probeMode").classList.toggle("active",!moving);$("moveMode").setAttribute("aria-pressed",String(moving));$("probeMode").setAttribute("aria-pressed",String(!moving));vp.classList.toggle("probe-mode",!moving);$("mapHint").textContent=moving?"表示移動モード：ドラッグで移動":"標高確認モード：タップ / ドラッグで位置を確認";if(probeText)$("elevationValue").textContent=probeText;else $("elevationValue").textContent=moving?"表示移動モード · ドラッグで操作":"マップをタップ / ドラッグして標高値を確認"
  }
  function inspectElevation(clientX,clientY){
    const r=vp.getBoundingClientRect(),x=(clientX-r.left-px)/zoom/r.width*W,y=(clientY-r.top-py)/zoom/r.height*H;if(x<0||x>=W||y<0||y>=H)return;const ix=Math.max(0,Math.min(W-1,Math.round(x))),iy=Math.max(0,Math.min(H-1,Math.round(y))),i=iy*W+ix,elevation=Math.round(currentElevation(i)*1000);probeMarker={x:ix,y:iy};probeText=`標高 ${elevation}m（相対） · X:${ix} / Y:${iy}`;$("elevationValue").textContent=probeText;updateProbeMarker()
  }
  // Bind page controls and map gestures
  vp.addEventListener("pointerdown",e=>{
    vp.setPointerCapture(e.pointerId);pts.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pts.size!==1)return;drag={x:e.clientX,y:e.clientY,px,py};if(interactionMode==="probe"){
      inspectElevation(e.clientX,e.clientY)
    }
    else vp.classList.add("dragging")
  }
  );
  vp.addEventListener("pointermove",e=>{
    if(!pts.has(e.pointerId))return;pts.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pts.size!==1)return;if(interactionMode==="probe"){
      inspectElevation(e.clientX,e.clientY);return
    }
    if(drag&&zoom>1){
      px=drag.px+e.clientX-drag.x;py=drag.py+e.clientY-drag.y;apply()
    }
  }
  );
  function end(e){
    pts.delete(e.pointerId);if(!pts.size){
      drag=null;vp.classList.remove("dragging")
    }
    else if(pts.size===1){
      const point=[...pts.values()][0];drag={x:point.x,y:point.y,px,py}
    }
  }
  vp.addEventListener("pointerup",end);vp.addEventListener("pointercancel",end);
  document.querySelectorAll(".zoom-button").forEach(b=>b.onclick=()=>setZoom(+b.dataset.zoom));$("endPhase").onclick=endCurrentPhase
  ;$("reset").onclick=()=>{
    zoom=1;px=py=0;probeMarker=null;probeText="";$("elevationValue").textContent=interactionMode==="probe"?"マップをタップして標高値を確認":"表示移動モード · ドラッグで操作";apply();render()
  }
  ;$("generate").onclick=()=>generate(Math.random()*4294967296|0);
  document.querySelectorAll(".mode").forEach(b=>b.onclick=()=>{
    mode=b.dataset.mode;document.querySelectorAll(".mode").forEach(x=>x.classList.toggle("active",x===b));render()
  }
  );$("moveMode").onclick=()=>setInteractionMode("pan");$("probeMode").onclick=()=>setInteractionMode("probe");
  ["minor","major","dangerLine","shade","markers","terrainOpacity","elevationOpacity"].forEach(id=>$(id).addEventListener("input",()=>{
    if(id==="terrainOpacity")$("terrainOpacityValue").textContent=Math.round(+$("terrainOpacity").value*100)+"%";if(id==="elevationOpacity")$("elevationOpacityValue").textContent=Math.round(+$("elevationOpacity").value*100)+"%";render()
  }
  ));
  $("revealAll").onclick=()=>{
    discovered=hiddenRoutes.map(()=>true);dangerDirty=true;syncRouteUI();render()
  }
  ;$("hideAll").onclick=()=>{
    discovered=hiddenRoutes.map(()=>false);dangerDirty=true;syncRouteUI();render()
  }
  ;
  $("revealWholeMap").addEventListener("click",()=>{
    revealWholeMap();$("gameMessage").textContent="マップ全域を判明させました。"
  });
  $("worldScale").addEventListener("change",()=>{
    worldScale=Number($("worldScale").value)||3;
    $("worldScaleInfo").textContent=`距離表示は従来尺度 · 地形画像と標高差は維持`;
    updateMoveEstimate();
  });
  $("worldScaleInfo").textContent=`距離表示は従来尺度 · 地形画像と標高差は維持`;
  document.querySelectorAll(".tab-button").forEach(b=>b.onclick=()=>{
    document.querySelectorAll(".tab-button").forEach(x=>{
      const active=x===b;x.classList.toggle("active",active);x.setAttribute("aria-selected",String(active))
    }
    );document.querySelectorAll(".tab-page").forEach(page=>{
      const visible=page.id===b.getAttribute("aria-controls");
      page.classList.toggle("active",visible);
      page.style.display=visible?(page.id==="movePage"||page.id==="debugPage"||page.id==="statusPage"?"flex":"block"):"none";
    })
  }
  );const moveController=$("moveController");moveController.addEventListener("pointerdown",e=>{
    if(moveAnimation)return;e.preventDefault();moveController.setPointerCapture(e.pointerId);controllerPointer=e.pointerId;setControllerPoint(e)
  }
  );moveController.addEventListener("pointermove",e=>{
    if(e.pointerId===controllerPointer)setControllerPoint(e)
  }
  );
  function releaseController(e){
    if(e.pointerId===controllerPointer){
      controllerPointer=null;updateMoveEstimate()
    }
  }
  moveController.addEventListener("pointerup",releaseController);moveController.addEventListener("pointercancel",releaseController);$("moveConfirm").addEventListener("click",confirmMove);window.addEventListener("resize",()=>{
    apply();updatePlayerMarker();updateHealthMeter()
  }
   );syncTurnStrip();generate(Math.random()*4294967296|0);apply();updateHealthMeter();
}
)();

