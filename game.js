(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const canvas = $('game');
  const ctx = canvas.getContext('2d');
  const CELL = 60, COLS = 16, ROWS = 10, LAST_WAVE = 15;
  const TYPES = {
    pulse: { name: '脉冲炮', cost: 70, color: '#b99aff', damage: 19, range: 150, interval: .55, description: '快速锁定最接近核心的敌人，持续造成单体伤害。' },
    frost: { name: '霜冻塔', cost: 110, color: '#8de3cc', damage: 10, range: 140, interval: .85, description: '命中后使敌人减速 48%，持续 1.8 秒。适合部署在转角。' },
    nova: { name: '星爆炮', cost: 140, color: '#edbe80', damage: 38, range: 165, interval: 1.45, description: '每次轰击对目标周围 76 像素内的敌人造成范围伤害。' }
  };
  const route = [[-1,2],[5,2],[5,6],[10,6],[10,3],[13,3],[13,8],[16,8]].map(([x,y]) => ({x:x*CELL+30,y:y*CELL+30}));
  const segments = route.slice(1).map((p,i) => ({a:route[i],b:p,length:Math.hypot(p.x-route[i].x,p.y-route[i].y)}));
  const pathLength = segments.reduce((n,s) => n+s.length,0);
  const road = new Set();
  for (let i=0;i<COLS;i++) for (let j=0;j<ROWS;j++) {
    if (segments.some(s => i*CELL+30>=Math.min(s.a.x,s.b.x)&&i*CELL+30<=Math.max(s.a.x,s.b.x)&&j*CELL+30>=Math.min(s.a.y,s.b.y)&&j*CELL+30<=Math.max(s.a.y,s.b.y))) road.add(`${i},${j}`);
  }
  let state, hover=null, lastTime=0, uiTime=0, toastTimer;
  function reset() {
    state = {money:240,lives:20,wave:0,kills:0,towers:[],enemies:[],effects:[],particles:[],build:null,selected:null,active:false,paused:false,speed:1,ended:false,spawnLeft:0,spawnTimer:0,spawnIndex:0,total:0,clock:0,autoTimer:3};
    $('end-overlay').hidden=true;
    $('auto-wave').checked=false;
    hover=null;
    syncUI();
    renderInfo();
  }
  function notify(text) {
    $('toast').textContent=text;
    $('toast').classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer=setTimeout(() => $('toast').classList.remove('visible'),2400);
  }
  function position(distance) {
    for(const s of segments) {
      if(distance<=s.length) {const t=distance/s.length;return {x:s.a.x+(s.b.x-s.a.x)*t,y:s.a.y+(s.b.y-s.a.y)*t};}
      distance-=s.length;
    }
    return {...route[route.length-1]};
  }
  function waveCount(wave) {return 5+wave*2;}
  function towerStats(tower) {
    const type=TYPES[tower.type],level=tower.level;
    return {damage:Math.round(type.damage*(1+.65*(level-1))),range:type.range+18*(level-1),interval:type.interval/(1+.12*(level-1))};
  }
  function upgradeCost(tower) {return Math.round(TYPES[tower.type].cost*(.75+.35*(tower.level-1)));}
  function startWave() {
    if(state.active||state.ended) return;
    if(state.paused) setPaused(false);
    state.wave++;
    state.total=state.spawnLeft=waveCount(state.wave);
    state.spawnIndex=0;
    state.spawnTimer=.35;
    state.active=true;
    state.autoTimer=3;
    syncUI();
    notify(state.wave%5===0?`第 ${state.wave} 波：重装首领来袭！`:`第 ${state.wave} 波开始`);
  }
  function spawnEnemy() {
    const w=state.wave,index=state.spawnIndex++;
    const boss=w%5===0&&index===state.total-1;
    const fast=!boss&&w>=3&&index%4===2;
    const tank=!boss&&!fast&&w>=4&&index%5===3;
    const hp=Math.round((46+w*15+Math.pow(w,1.85)*2.7)*(boss?6:tank?2.1:fast?.68:1));
    state.enemies.push({distance:0,...position(0),hp,maxHp:hp,speed:(boss?33:tank?37:fast?86:53)+w*.85,slow:0,boss,fast,tank,reward:boss?75:tank?17:fast?10:12,radius:boss?21:tank?15:fast?10:12,dead:false,wobble:Math.random()*6});
    state.spawnLeft--;
  }
  function burst(x,y,color,count=10) {
    for(let i=0;i<count;i++) {const a=Math.random()*Math.PI*2,v=20+Math.random()*90;state.particles.push({x,y,vx:Math.cos(a)*v,vy:Math.sin(a)*v,life:.4+Math.random()*.3,maxLife:.7,color,size:1+Math.random()*2});}
  }
  function damage(enemy,amount) {
    if(enemy.dead) return;
    enemy.hp-=amount;
    if(enemy.hp<=0) {
      enemy.dead=true;
      state.money+=enemy.reward;
      state.kills++;
      burst(enemy.x,enemy.y,enemy.boss?'#edbe80':'#ee95b3',enemy.boss?26:10);
    }
  }
  function fire(tower,target) {
    const type=TYPES[tower.type],stats=towerStats(tower);
    tower.angle=Math.atan2(target.y-tower.y,target.x-tower.x);
    tower.flash=.16;
    state.effects.push({kind:'beam',x:tower.x,y:tower.y,tx:target.x,ty:target.y,color:type.color,life:.18,maxLife:.18,wide:tower.type==='nova'?4:2});
    if(tower.type==='nova') {
      state.effects.push({kind:'ring',x:target.x,y:target.y,radius:76,color:type.color,life:.4,maxLife:.4});
      for(const e of state.enemies) if(!e.dead&&Math.hypot(e.x-target.x,e.y-target.y)<=76) damage(e,stats.damage);
    } else {
      damage(target,stats.damage);
      if(tower.type==='frost') target.slow=1.8;
    }
  }
  function finish(victory) {
    state.ended=true;
    state.active=false;
    state.paused=false;
    $('end-symbol').textContent=victory?'✦':'◇';
    $('end-eyebrow').textContent=victory?'MISSION COMPLETE':'SIGNAL LOST';
    $('end-title').textContent=victory?'星光依然闪耀':'防线暂时失守';
    $('end-description').textContent=`${victory?'成功抵御全部 15 波入侵！':`坚持到第 ${state.wave} 波，调整部署再试一次。`} 击败 ${state.kills} 个敌人，剩余核心 ${state.lives}。`;
    $('end-overlay').hidden=false;
    syncUI();
  }
  function update(dt) {
    if(state.paused||state.ended) return;
    state.clock+=dt;
    for(const p of state.particles) {p.life-=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.vx*=1-dt*2;p.vy*=1-dt*2;}
    state.particles=state.particles.filter(p=>p.life>0);
    for(const e of state.effects) e.life-=dt;
    state.effects=state.effects.filter(e=>e.life>0);
    if(state.active&&state.spawnLeft>0) {
      state.spawnTimer-=dt;
      if(state.spawnTimer<=0) {spawnEnemy();state.spawnTimer=Math.max(.35,.95-state.wave*.033);}
    }
    for(const e of state.enemies) {
      if(e.dead) continue;
      e.distance+=e.speed*(e.slow>0?.52:1)*dt;
      e.slow=Math.max(0,e.slow-dt);
      Object.assign(e,position(e.distance));
      if(e.distance>=pathLength) {
        e.dead=true;
        state.lives=Math.max(0,state.lives-(e.boss?3:1));
        burst(925,510,'#ee95b3',18);
        if(state.lives<=0) {finish(false);return;}
      }
    }
    for(const t of state.towers) {
      t.cooldown=Math.max(0,t.cooldown-dt);
      t.flash=Math.max(0,t.flash-dt);
      if(t.cooldown>0) continue;
      const stats=towerStats(t);
      let target=null;
      for(const e of state.enemies) if(!e.dead&&Math.hypot(e.x-t.x,e.y-t.y)<=stats.range&&(!target||e.distance>target.distance)) target=e;
      if(target) {fire(t,target);t.cooldown=stats.interval;}
    }
    state.enemies=state.enemies.filter(e=>!e.dead);
    if(state.active&&state.spawnLeft===0&&state.enemies.length===0) {
      if(state.wave===LAST_WAVE) {finish(true);return;}
      state.active=false;
      const bonus=30+state.wave*3;
      state.money+=bonus;
      state.autoTimer=3;
      notify(`第 ${state.wave} 波已清除 · 奖励 ${bonus} 晶体`);
      syncUI();
    }
    if(!state.active&&$('auto-wave').checked) {state.autoTimer-=dt;if(state.autoTimer<=0) startWave();}
  }
  function selectBuild(type) {
    if(state.ended) return;
    state.build=state.build===type?null:type;
    state.selected=null;
    renderInfo();syncUI();
  }
  function buildAt(col,row) {
    if(state.ended||col<0||col>=COLS||row<0||row>=ROWS) return;
    const existing=state.towers.find(t=>t.col===col&&t.row===row);
    if(existing) {state.selected=existing;state.build=null;renderInfo();syncUI();return;}
    if(!state.build) {state.selected=null;renderInfo();syncUI();return;}
    if(road.has(`${col},${row}`)) {notify('道路需要保持畅通，请在空地建造');return;}
    const type=TYPES[state.build];
    if(state.money<type.cost) {notify('晶体不足，击败敌人可以获得更多晶体');return;}
    state.money-=type.cost;
    const tower={type:state.build,col,row,x:col*CELL+30,y:row*CELL+30,level:1,spent:type.cost,cooldown:0,angle:-Math.PI/2,flash:0};
    state.towers.push(tower);
    burst(tower.x,tower.y,type.color,16);
    notify(`${type.name}已部署`);
    syncUI();
  }
  function upgradeSelected() {
    const t=state.selected;
    if(!t||t.level>=3||state.ended) return;
    const cost=upgradeCost(t);
    if(state.money<cost) {notify('升级所需晶体不足');return;}
    state.money-=cost;t.spent+=cost;t.level++;
    burst(t.x,t.y,TYPES[t.type].color,22);
    renderInfo();syncUI();notify(`已升级至 Lv.${t.level}`);
  }
  function sellSelected() {
    const t=state.selected;
    if(!t||state.ended) return;
    const refund=Math.floor(t.spent*.7);
    state.money+=refund;
    state.towers=state.towers.filter(tower=>tower!==t);
    state.selected=null;
    renderInfo();syncUI();notify(`已出售 · 回收 ${refund} 晶体`);
  }
  function renderInfo() {
    const t=state.selected,type=TYPES[t?.type||state.build];
    if(!type) {$('info-panel').innerHTML='<div class="tip-label">✧ TACTICAL NOTE</div><h3 class="info-title">转角，是绝佳的伏击点。</h3><p>让防御塔覆盖更多道路，搭配霜冻减速，能让每一份火力发挥更大作用。</p>';return;}
    const stats=t?towerStats(t):type;
    $('info-panel').innerHTML=`<h3 class="info-title">${type.name}<span>${t?`Lv.${t.level} / 3`:'部署模式'}</span></h3><p>${type.description}</p><div class="tower-stats"><span><b>${stats.damage}</b>伤害</span><span><b>${(stats.range/CELL).toFixed(1)}</b>射程 / 格</span><span><b>${(1/stats.interval).toFixed(1)}</b>每秒攻击</span></div>${t?`<div class="tower-actions"><button class="primary-button" id="upgrade-button" ${t.level>=3?'disabled':''}>${t.level>=3?'已达满级':`升级 ◈ ${upgradeCost(t)}`}</button><button class="secondary-button" id="sell-button">出售 +${Math.floor(t.spent*.7)}</button></div>`:'<p>点击空地建造 · ESC 取消</p>'}`;
    if(t) {$('upgrade-button').addEventListener('click',upgradeSelected);$('sell-button').addEventListener('click',sellSelected);}
  }
  function syncUI() {
    $('money').textContent=state.money;
    $('lives').textContent=state.lives;
    $('health-bar').style.width=`${state.lives/20*100}%`;
    $('wave').textContent=state.wave;
    $('phase').textContent=state.ended?(state.lives>0?'防守成功':'核心失守'):state.paused?'战场暂停':state.active?'入侵进行中':'准备部署';
    $('wave-button').disabled=state.active||state.ended;
    $('wave-button').innerHTML=state.ended?'战役结束':state.active?'抵御入侵中 <span>⋯</span>':`开始第 ${state.wave+1} 波 <span>→</span>`;
    $('pause-button').innerHTML=state.paused?'▶ <span>继续</span>':'Ⅱ <span>暂停</span>';
    $('pause-button').setAttribute('aria-label',state.paused?'继续游戏':'暂停游戏');
    $('pause-button').disabled=state.ended;
    $('pause-label').hidden=!state.paused;
    $('speed-button').innerHTML=`${state.speed}× <span>速度</span>`;
    $('kills').textContent=`击败 ${state.kills}`;
    const w=state.active||state.ended?state.wave:state.wave+1;
    $('intel-title').textContent=w%5===0?'重装首领 · 高危入侵':w>=4?'混合编队正在接近':w>=3?'疾行者加入入侵':'侦察者正在接近';
    $('intel-description').textContent=`第 ${w} 波 · ${waveCount(w)} 个目标`;
    $('remaining').textContent=state.ended?'战役结束':state.active?`剩余 ${state.spawnLeft+state.enemies.length} 个目标`:$('auto-wave').checked?`${Math.max(0,Math.ceil(state.autoTimer))} 秒后自动出击`:'等待出击';
    $('wave-progress').style.width=`${state.active?(1-(state.spawnLeft+state.enemies.length)/state.total)*100:state.wave>0?100:0}%`;
    document.querySelectorAll('[data-tower]').forEach(button=>{button.classList.toggle('selected',button.dataset.tower===state.build);button.classList.toggle('unaffordable',state.money<TYPES[button.dataset.tower].cost);button.setAttribute('aria-pressed',String(button.dataset.tower===state.build));});
    if(state.selected&&$('upgrade-button')) $('upgrade-button').disabled=state.selected.level>=3||state.money<upgradeCost(state.selected)||state.ended;
    $('map-hint').textContent=state.build?`${TYPES[state.build].name} · 点击空地部署，可连续建造`:state.selected?`${TYPES[state.selected.type].name} Lv.${state.selected.level} · 在右侧升级或出售`:'⌁ 选择右侧防御塔，点击空地部署';
  }
  function polygon(x,y,r,sides,rotation=0) {
    ctx.beginPath();
    for(let i=0;i<sides;i++) {const a=rotation+i*Math.PI*2/sides;const px=x+Math.cos(a)*r,py=y+Math.sin(a)*r;i?ctx.lineTo(px,py):ctx.moveTo(px,py);}
    ctx.closePath();
  }
  function circle(x,y,r,color) {ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();}
  function drawPath() {
    ctx.lineJoin='round';ctx.lineCap='round';
    const trace=()=>{ctx.beginPath();route.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));};
    trace();ctx.strokeStyle='#494157';ctx.lineWidth=49;ctx.stroke();
    trace();ctx.strokeStyle='#2a293e';ctx.lineWidth=46;ctx.stroke();
    trace();ctx.strokeStyle='#303047';ctx.lineWidth=33;ctx.stroke();
    trace();ctx.strokeStyle='#77718f45';ctx.lineWidth=1;ctx.setLineDash([3,14]);ctx.lineDashOffset=-state.clock*8;ctx.stroke();ctx.setLineDash([]);
    for(const distance of [90,340,620,890,1140,1410,1690]) {
      const p=position(distance),ahead=position(distance+1),angle=Math.atan2(ahead.y-p.y,ahead.x-p.x);
      ctx.save();ctx.translate(p.x,p.y);ctx.rotate(angle);ctx.strokeStyle='#8b7baf66';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(-4,-5);ctx.lineTo(1,0);ctx.lineTo(-4,5);ctx.stroke();ctx.restore();
    }
  }
  function drawScenery() {
    const patches=[[1,6],[2,8],[3,5],[8,1],[8,8],[12,1],[15,5],[7,4],[11,9],[1,0],[4,9]];
    for(const [col,row] of patches) {
      if(state.towers.some(t=>t.col===col&&t.row===row)) continue;
      const x=col*CELL+30,y=row*CELL+30;
      for(let i=0;i<3;i++) {const dx=(i-1)*9,dy=i%2*8;polygon(x+dx,y+dy,8+i*2,5,-Math.PI/2);ctx.fillStyle=i===1?'#273d3a':'#21332f';ctx.fill();ctx.strokeStyle='#39544a';ctx.lineWidth=.7;ctx.stroke();}
    }
    ctx.font='9px monospace';ctx.fillStyle='#6c617f';ctx.fillText('ENTRY',13,109);
    ctx.strokeStyle='#ad91dc';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(9,133);ctx.lineTo(17,150);ctx.lineTo(9,167);ctx.stroke();
    const x=927,y=510,pulse=Math.sin(state.clock*2)*.08;
    ctx.save();ctx.shadowColor='#8de3cc';ctx.shadowBlur=20;
    polygon(x,y,24,6,Math.PI/6);ctx.fillStyle='#203c3c';ctx.fill();ctx.strokeStyle='#8de3cc';ctx.lineWidth=1.8;ctx.stroke();
    polygon(x,y,13+pulse*20,4);ctx.fillStyle='#a8f2d8';ctx.fill();ctx.restore();
    ctx.font='9px monospace';ctx.fillStyle='#80b4aa';ctx.fillText('CORE',914,553);
  }
  function drawTower(t,ghost=false) {
    const type=TYPES[t.type],x=t.x,y=t.y;
    ctx.save();if(ghost) ctx.globalAlpha=.6;
    circle(x,y+5,23,'#0b111b70');
    polygon(x,y,24,6,Math.PI/6);ctx.fillStyle='#252b3c';ctx.fill();ctx.lineWidth=1.5;ctx.strokeStyle=type.color+'85';ctx.stroke();
    polygon(x,y,18,6,Math.PI/6);ctx.fillStyle=type.color+'18';ctx.fill();
    ctx.save();ctx.translate(x,y);ctx.rotate(t.angle||0);
    if(t.type==='pulse') {ctx.fillStyle='#77708f';ctx.fillRect(0,-5,24,10);ctx.fillStyle=type.color;ctx.fillRect(13,-3,12,6);circle(0,0,10,'#4b425f');circle(0,0,6,type.color);}
    else if(t.type==='frost') {ctx.strokeStyle=type.color;ctx.lineWidth=2;for(let i=0;i<6;i++) {ctx.rotate(Math.PI/3);ctx.beginPath();ctx.moveTo(3,0);ctx.lineTo(15,0);ctx.moveTo(9,0);ctx.lineTo(12,4);ctx.moveTo(9,0);ctx.lineTo(12,-4);ctx.stroke();}circle(0,0,4,'#d6fff2');}
    else {polygon(0,0,13,4,Math.PI/4);ctx.fillStyle='#67503f';ctx.fill();ctx.strokeStyle=type.color;ctx.lineWidth=2;ctx.stroke();circle(0,0,6,type.color);ctx.fillStyle=type.color;ctx.fillRect(10,-4,12,8);}
    ctx.restore();
    if(t.flash>0) {circle(x+Math.cos(t.angle)*23,y+Math.sin(t.angle)*23,5+t.flash*20,'#ffffffaa');}
    for(let i=0;i<t.level;i++) circle(x+(i-(t.level-1)/2)*7,y+18,2.1,type.color);
    if(state.selected===t) {polygon(x,y,29,6,Math.PI/6);ctx.strokeStyle=type.color;ctx.setLineDash([5,5]);ctx.lineWidth=1;ctx.stroke();ctx.setLineDash([]);}
    ctx.restore();
  }
  function drawEnemy(e) {
    const color=e.slow>0?'#8de3cc':e.boss?'#edbe80':e.fast?'#e8a6cf':e.tank?'#c29ae8':'#ee95b3';
    ctx.save();ctx.translate(e.x,e.y);circle(0,5,e.radius,'#0b111b50');
    ctx.rotate(e.fast?Math.PI/4:Math.sin(state.clock*4+e.wobble)*.12);
    polygon(0,0,e.radius,e.boss?6:e.tank?6:4,e.fast?0:Math.PI/4);
    ctx.fillStyle=e.slow>0?'#32514e':e.boss?'#5c4434':'#513045';ctx.fill();ctx.strokeStyle=color;ctx.lineWidth=e.boss?2.5:1.8;ctx.stroke();
    if(e.boss) {polygon(0,0,e.radius-6,6);ctx.stroke();}
    ctx.fillStyle=color;ctx.fillRect(-5,-3,3,4);ctx.fillRect(2,-3,3,4);ctx.restore();
    if(e.hp<e.maxHp||e.boss) {const width=e.radius*2+4;ctx.fillStyle='#12151d';ctx.fillRect(e.x-width/2,e.y-e.radius-9,width,4);ctx.fillStyle=color;ctx.fillRect(e.x-width/2,e.y-e.radius-9,width*Math.max(0,e.hp/e.maxHp),3);}
    if(e.slow>0) {ctx.strokeStyle='#8de3cc55';ctx.lineWidth=1;ctx.beginPath();ctx.arc(e.x,e.y,e.radius+5,0,Math.PI*2);ctx.stroke();}
  }
  function draw() {
    ctx.clearRect(0,0,960,600);
    ctx.fillStyle='#171f29';ctx.fillRect(0,0,960,600);
    for(let x=0;x<COLS;x++) for(let y=0;y<ROWS;y++) {
      const noise=((x*17+y*29)%7)/7;
      ctx.fillStyle=`rgba(111,139,145,${.015+noise*.018})`;ctx.fillRect(x*CELL+2,y*CELL+2,CELL-4,CELL-4);
      circle(x*CELL,y*CELL,1,'#66708732');
    }
    drawPath();drawScenery();
    const preview=state.selected||(state.build&&hover?{type:state.build,level:1,x:hover.col*CELL+30,y:hover.row*CELL+30}:null);
    if(preview&&!state.ended) {
      const type=TYPES[preview.type],range=towerStats(preview).range;
      circle(preview.x,preview.y,range,type.color+'0b');ctx.strokeStyle=type.color+'60';ctx.lineWidth=1;ctx.setLineDash([5,6]);ctx.beginPath();ctx.arc(preview.x,preview.y,range,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);
    }
    if(hover&&state.build&&!state.ended) {
      const {col,row}=hover,valid=!road.has(`${col},${row}`)&&!state.towers.some(t=>t.col===col&&t.row===row)&&state.money>=TYPES[state.build].cost;
      ctx.fillStyle=valid?'#b99aff20':'#ee95b325';ctx.fillRect(col*CELL+3,row*CELL+3,54,54);ctx.strokeStyle=valid?'#b99aff':'#ee95b3';ctx.lineWidth=1;ctx.strokeRect(col*CELL+3,row*CELL+3,54,54);
      if(valid) drawTower({type:state.build,x:col*CELL+30,y:row*CELL+30,angle:-Math.PI/2,level:1},true);
    }
    for(const t of state.towers) drawTower(t);
    for(const e of state.enemies) if(!e.dead) drawEnemy(e);
    for(const e of state.effects) {
      ctx.save();ctx.globalAlpha=e.life/e.maxLife;ctx.strokeStyle=e.color;
      if(e.kind==='beam') {ctx.shadowColor=e.color;ctx.shadowBlur=10;ctx.lineWidth=e.wide;ctx.beginPath();ctx.moveTo(e.x,e.y);ctx.lineTo(e.tx,e.ty);ctx.stroke();circle(e.tx,e.ty,4,e.color);}
      else {const progress=1-e.life/e.maxLife;ctx.lineWidth=2;ctx.beginPath();ctx.arc(e.x,e.y,Math.max(1,e.radius*progress),0,Math.PI*2);ctx.stroke();circle(e.x,e.y,e.radius*progress,e.color+'12');}
      ctx.restore();
    }
    for(const p of state.particles) {ctx.globalAlpha=Math.min(1,p.life/p.maxLife);circle(p.x,p.y,p.size,p.color);}ctx.globalAlpha=1;
    const vignette=ctx.createRadialGradient(480,290,180,480,290,590);vignette.addColorStop(0,'#080c1400');vignette.addColorStop(1,'#080c1455');ctx.fillStyle=vignette;ctx.fillRect(0,0,960,600);
  }
  function setPaused(paused) {if(state.ended)return;state.paused=paused;syncUI();}
  function pointerCell(event) {const rect=canvas.getBoundingClientRect();return {col:Math.min(COLS-1,Math.max(0,Math.floor((event.clientX-rect.left)/rect.width*COLS))),row:Math.min(ROWS-1,Math.max(0,Math.floor((event.clientY-rect.top)/rect.height*ROWS)))};}
  canvas.addEventListener('pointermove',event=>{hover=pointerCell(event);$('coordinates').textContent=`GRID ${String(hover.col+1).padStart(2,'0')} : ${String(hover.row+1).padStart(2,'0')}`;});
  canvas.addEventListener('pointerleave',()=>{hover=null;$('coordinates').textContent='GRID 16 × 10';});
  canvas.addEventListener('click',event=>{const cell=pointerCell(event);buildAt(cell.col,cell.row);});
  document.querySelectorAll('[data-tower]').forEach(button=>button.addEventListener('click',()=>selectBuild(button.dataset.tower)));
  $('wave-button').addEventListener('click',startWave);
  $('pause-button').addEventListener('click',()=>setPaused(!state.paused));
  $('speed-button').addEventListener('click',()=>{state.speed=state.speed===1?2:state.speed===2?3:1;syncUI();});
  $('auto-wave').addEventListener('change',()=>{state.autoTimer=3;syncUI();});
  $('play-again').addEventListener('click',reset);
  let resumeAfterDialog=false;
  function openDialog(id) {resumeAfterDialog=!state.paused&&!state.ended;setPaused(true);$(id).showModal();}
  function closeDialog(id) {$(id).close();}
  for(const id of ['help-dialog','restart-dialog']) $(id).addEventListener('close',()=>{if(resumeAfterDialog)setPaused(false);});
  $('help-button').addEventListener('click',()=>openDialog('help-dialog'));
  $('close-help').addEventListener('click',()=>closeDialog('help-dialog'));
  $('help-ready').addEventListener('click',()=>closeDialog('help-dialog'));
  $('restart-button').addEventListener('click',()=>openDialog('restart-dialog'));
  $('cancel-restart').addEventListener('click',()=>closeDialog('restart-dialog'));
  $('confirm-restart').addEventListener('click',()=>{resumeAfterDialog=false;closeDialog('restart-dialog');reset();});
  document.addEventListener('keydown',event=>{
    if($('help-dialog').open||$('restart-dialog').open||event.repeat||event.ctrlKey||event.metaKey||event.altKey) return;
    if(['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName)) return;
    if(event.key===' '){event.preventDefault();setPaused(!state.paused);}
    if(['1','2','3'].includes(event.key)) selectBuild(['pulse','frost','nova'][Number(event.key)-1]);
    if(event.key==='Escape') {state.build=null;state.selected=null;renderInfo();syncUI();}
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&!state.ended)setPaused(true);});
  function frame(time) {
    const dt=lastTime?Math.min((time-lastTime)/1000,.05):0;
    lastTime=time;
    // Fixed-size substeps keep targeting and movement stable at 3× speed.
    let remaining=dt*state.speed;
    while(remaining>0) {const step=Math.min(remaining,1/60);update(step);remaining-=step;}
    uiTime+=dt;
    if(uiTime>.12) {syncUI();uiTime=0;}
    draw();requestAnimationFrame(frame);
  }
  reset();requestAnimationFrame(frame);
})();
