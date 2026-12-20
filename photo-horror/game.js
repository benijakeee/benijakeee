(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const el = {
    stage:$('stage'), distanceLabel:$('distanceLabel'), distanceBar:$('distanceBar'), time:$('timeVal'), directive:$('directive'),
    shotCount:$('shotCount'), swipeHint:$('swipeHint'), reticle:$('reticle'), vignette:$('vignette'), dangerPulse:$('dangerPulse'),
    cue:$('cue'), cueArrow:$('cueArrow'), cueText:$('cueText'), hitText:$('hitText'), photo:$('photo'), canvas:$('photoCanvas'),
    photoNote:$('photoNote'), flash:$('flash'), startOverlay:$('startOverlay'), startBtn:$('startBtn'), endOverlay:$('endOverlay'),
    endKicker:$('endKicker'), endTitle:$('endTitle'), endCopy:$('endCopy'), resultTime:$('resultTime'), resultShots:$('resultShots'),
    retryBtn:$('retryBtn'), shareBtn:$('shareBtn'), shootBtn:$('shootBtn'), cooldownBar:$('cooldownBar'), soundBtn:$('soundBtn')
  };

  const TAU = Math.PI * 2;
  const DURATION = 45;
  const FOV = 1.02;
  const HIT_ANGLE = 0.145;
  const COOLDOWN = 0.62;
  const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
  const wrap = a => { a %= TAU; return a < 0 ? a + TAU : a; };
  const angleDiff = (a,b) => Math.atan2(Math.sin(a-b),Math.cos(a-b));

  let s = null;
  let raf = 0;
  let lastT = 0;
  let dragging = false;
  let pointerX = 0;
  let photoTimer = 0;
  let cueTimer = 0;
  let audio = null;
  let soundOn = true;
  let heartbeatAt = 0;

  function resetState() {
    s = {
      running:false,
      time:DURATION,
      camera:0,
      monster:Math.random()*TAU,
      distance:.95,
      baseSpeed:.036,
      angularVelocity:(Math.random()<.5?-1:1)*(.25+Math.random()*.24),
      jukeIn:.8+Math.random()*1.5,
      shots:0,
      hits:0,
      lastShot:-999,
      cooldown:COOLDOWN,
      seen:false,
      burstIn:4.4+Math.random()*3,
      burstLeft:0,
      lastFrame:performance.now()/1000,
      deathReason:'',
      bestDistance:.95
    };
  }

  function initAudio() {
    if (audio || !soundOn) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audio = new AC();
  }

  function tone(freq,dur,vol=.04,type='sine',delay=0) {
    if (!audio || !soundOn) return;
    const t = audio.currentTime + delay;
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = type; o.frequency.setValueAtTime(freq,t);
    g.gain.setValueAtTime(0.0001,t);
    g.gain.exponentialRampToValueAtTime(Math.max(.0002,vol),t+.012);
    g.gain.exponentialRampToValueAtTime(.0001,t+dur);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t+dur+.03);
  }

  function noise(dur=.08,vol=.05) {
    if (!audio || !soundOn) return;
    const len = Math.max(1,Math.floor(audio.sampleRate*dur));
    const buf = audio.createBuffer(1,len,audio.sampleRate);
    const data = buf.getChannelData(0);
    for (let i=0;i<len;i++) data[i]=(Math.random()*2-1)*(1-i/len);
    const src=audio.createBufferSource(), g=audio.createGain();
    src.buffer=buf; g.gain.value=vol; src.connect(g).connect(audio.destination); src.start();
  }

  function shutterSound(hit=false) {
    noise(.055,.045); tone(115,.07,.03,'square');
    if (hit) { tone(78,.18,.06,'sawtooth',.04); tone(56,.25,.035,'sine',.05); }
  }
  function heartbeat() {
    tone(58,.1,.035,'sine'); tone(48,.12,.025,'sine',.13);
  }
  // 息・囁き: フィルタしたノイズ。近いほど大きく、左右に寄る
  function breath(panAmt,vol) {
    if (!audio || !soundOn) return;
    const dur=.7,len=Math.floor(audio.sampleRate*dur);
    const buf=audio.createBuffer(1,len,audio.sampleRate),d=buf.getChannelData(0);
    for(let i=0;i<len;i++){const t=i/len;d[i]=(Math.random()*2-1)*Math.sin(t*Math.PI)**2;}
    const src=audio.createBufferSource();src.buffer=buf;
    const f=audio.createBiquadFilter();f.type='bandpass';f.frequency.value=900+Math.random()*700;f.Q.value=2.2;
    const g=audio.createGain();g.gain.value=vol;
    let out=g;
    if (audio.createStereoPanner){const p=audio.createStereoPanner();p.pan.value=clamp(panAmt,-1,1);g.connect(p);out=p;}
    src.connect(f).connect(g);out.connect(audio.destination);src.start();
  }
  function deathSound() { noise(.5,.11); tone(42,.65,.075,'sawtooth'); }

  function setDirective(text, urgent=false) {
    el.directive.textContent=text;
    el.directive.style.color = urgent ? '#d6a6a6' : '#cfcfca';
  }

  function updateHUD(nowSec) {
    const pct=Math.round(clamp(s.distance,0,1)*100);
    el.distanceLabel.textContent=pct+'%';
    el.distanceBar.style.width=pct+'%';
    if (pct < 25) el.distanceBar.style.background='linear-gradient(90deg,#7d2020,#c84a4a)';
    else if (pct < 52) el.distanceBar.style.background='linear-gradient(90deg,#5e3b3b,#a16b67)';
    else el.distanceBar.style.background='linear-gradient(90deg,#4b4b48,#a2a29b)';
    el.time.textContent=Math.max(0,s.time).toFixed(1);
    el.shotCount.textContent=String(s.shots);
    el.vignette.style.opacity=String(clamp((.52-s.distance)*1.75,0,.78));
    const ready=clamp((nowSec-s.lastShot)/s.cooldown,0,1);
    el.cooldownBar.style.width=(ready*100)+'%';
    el.shootBtn.disabled=!s.running || ready<1;

    if (s.distance<.18) setDirective('近い。すぐに見つけろ',true);
  }

  function startGame() {
    cancelAnimationFrame(raf); clearTimeout(photoTimer); clearTimeout(cueTimer);
    resetState(); initAudio();
    if (audio && audio.state==='suspended') audio.resume();
    s.running=true; lastT=0;
    el.startOverlay.hidden=true; el.endOverlay.hidden=true; el.photo.classList.remove('show');
    el.swipeHint.style.opacity='1'; el.shootBtn.disabled=false; el.distanceBar.style.width='100%';
    setDirective('写真で探せ');
    tone(72,.35,.03,'sine');
    raf=requestAnimationFrame(loop);
  }

  function loop(ts) {
    if (!s || !s.running) return;
    if (!lastT) lastT=ts;
    const dt=Math.min(.045,(ts-lastT)/1000); lastT=ts;
    const now=ts/1000;
    s.time-=dt;

    s.jukeIn-=dt;
    if (s.jukeIn<=0) {
      s.angularVelocity=clamp(s.angularVelocity+(Math.random()-.5)*.62,-.88,.88);
      if (Math.abs(s.angularVelocity)<.13) s.angularVelocity=(Math.random()<.5?-1:1)*.25;
      s.jukeIn=.65+Math.random()*1.25;
    }
    s.monster=wrap(s.monster+s.angularVelocity*dt);

    s.burstIn-=dt;
    if (s.burstIn<=0 && s.burstLeft<=0 && s.time<39) {
      s.burstLeft=.55+.35*Math.random();
      s.burstIn=5.2+Math.random()*4.2;
      pulseDanger();
    }
    if (s.burstLeft>0) s.burstLeft-=dt;

    const elapsed=DURATION-s.time;
    const pressure=1+Math.min(.7,elapsed/DURATION*.72);
    const burst=s.burstLeft>0?2.4:1;
    const facing=Math.abs(angleDiff(s.monster,s.camera));
    const unseenBonus=facing>1.25?1.12:1;
    s.distance-=s.baseSpeed*pressure*burst*unseenBonus*dt;
    s.bestDistance=Math.min(s.bestDistance,s.distance);

    if (soundOn && audio) {
      const interval=clamp(.48+s.distance*.9,.5,1.3);
      if (now-heartbeatAt>interval && s.distance<.63) {
        heartbeatAt=now; heartbeat();
        if (s.distance<.42) breath(Math.sin(angleDiff(s.monster,s.camera)),.012+(.42-s.distance)*.09);
      }
    }

    if (s.distance<=0) { lose(); return; }
    if (s.time<=0) { win(); return; }
    updateHUD(now);
    raf=requestAnimationFrame(loop);
  }

  function pulseDanger() {
    el.dangerPulse.classList.remove('on'); void el.dangerPulse.offsetWidth; el.dangerPulse.classList.add('on');
    if (navigator.vibrate) navigator.vibrate(25);
    tone(45,.16,.035,'sine');
  }

  function pan(dx) {
    if (!s || !s.running) return;
    s.camera=wrap(s.camera+dx*.0068);
    el.swipeHint.style.opacity='0';
  }

  function showCue(diff, inFrame) {
    clearTimeout(cueTimer);
    const abs=Math.abs(diff);
    if (inFrame && abs<HIT_ANGLE*1.7) { el.cueArrow.textContent='◎'; el.cueText.textContent='中央。撮れ'; }
    else if (diff<0) { el.cueArrow.textContent='←'; el.cueText.textContent=inFrame?'左へ少し':'左へ'; }
    else { el.cueArrow.textContent='→'; el.cueText.textContent=inFrame?'右へ少し':'右へ'; }
    el.cue.classList.remove('show'); void el.cue.offsetWidth; el.cue.classList.add('show');
    cueTimer=setTimeout(()=>el.cue.classList.remove('show'),680);
  }

  function shoot() {
    if (!s || !s.running) return;
    const now=performance.now()/1000;
    if (now-s.lastShot<s.cooldown) return;
    s.lastShot=now; s.shots++;

    const diff=angleDiff(s.monster,s.camera), abs=Math.abs(diff), inFrame=abs<FOV, hit=abs<HIT_ANGLE;
    shutterSound(hit);
    el.flash.classList.remove('go'); void el.flash.offsetWidth; el.flash.classList.add('go');
    drawPhoto(diff,inFrame,hit);
    el.photo.classList.remove('show'); void el.photo.offsetWidth; el.photo.classList.add('show');

    if (inFrame) {
      s.seen=true;
      if (hit) {
        s.hits++;
        const push=.22+Math.random()*.05;
        s.distance=clamp(s.distance+push,0,1);
        s.angularVelocity*=-1.15;
        s.angularVelocity+= (Math.random()-.5)*.25;
        s.burstLeft=0;
        el.photoNote.textContent='フラッシュ直撃';
        setDirective('成功。距離を稼いだ');
        el.hitText.classList.remove('go'); void el.hitText.offsetWidth; el.hitText.classList.add('go');
        el.reticle.classList.remove('hit'); void el.reticle.offsetWidth; el.reticle.classList.add('hit');
        if (navigator.vibrate) navigator.vibrate([18,25,35]);
      } else {
        el.photoNote.textContent=diff<0?'左側に写っている':'右側に写っている';
        setDirective(diff<0?'左へ少し振れ':'右へ少し振れ'); showCue(diff,true);
      }
    } else {
      el.photoNote.textContent=diff<0?'左の方に気配がある':'右の方に気配がある';
      setDirective(diff<0?'左へ振れ':'右へ振れ'); showCue(diff,false);
    }
    updateHUD(now);
  }

  function drawPhoto(diff,inFrame,hit) {
    const c=el.canvas, rect=el.photo.getBoundingClientRect();
    const dpr=Math.min(2,window.devicePixelRatio||1);
    c.width=Math.max(1,Math.round(rect.width*dpr)); c.height=Math.max(1,Math.round(rect.height*dpr));
    const x=c.getContext('2d'); x.setTransform(dpr,0,0,dpr,0,0);
    const w=rect.width,h=rect.height;

    // フラッシュで浮かぶ暗い部屋。壁は汚れ、奥は闇に沈む
    x.fillStyle='#8f8b80'; x.fillRect(0,0,w,h);
    const grad=x.createRadialGradient(w*.5,h*.44,10,w*.5,h*.5,Math.max(w,h)*.78);
    grad.addColorStop(0,'rgba(255,252,238,.34)');grad.addColorStop(.45,'rgba(70,68,60,.18)');grad.addColorStop(1,'rgba(0,0,0,.72)');
    x.fillStyle=grad; x.fillRect(0,0,w,h);
    // 壁の汚れ・染み
    for(let i=0;i<26;i++){const sx=Math.random()*w,sy=Math.random()*h*.8,r=8+Math.random()*46;
      const sg=x.createRadialGradient(sx,sy,1,sx,sy,r);
      sg.addColorStop(0,'rgba(38,36,30,'+(.05+Math.random()*.13)+')');sg.addColorStop(1,'rgba(38,36,30,0)');
      x.fillStyle=sg;x.beginPath();x.arc(sx,sy,r,0,TAU);x.fill();}
    const vpX=w*.5, vpY=h*.42;
    // 床(手前ほど暗い)
    const floor=x.createLinearGradient(0,h*.8,0,h);
    floor.addColorStop(0,'rgba(52,50,44,.55)');floor.addColorStop(1,'rgba(8,8,7,.92)');
    x.fillStyle=floor;x.fillRect(0,h*.8,w,h*.2);
    x.strokeStyle='rgba(24,24,21,.4)';x.lineWidth=1;
    [[0,h*.14],[w,h*.14],[0,h*.8],[w,h*.8]].forEach(([px,py])=>{x.beginPath();x.moveTo(vpX,vpY);x.lineTo(px,py);x.stroke();});
    x.beginPath();x.moveTo(0,h*.8);x.lineTo(w,h*.8);x.stroke();
    for(let i=1;i<5;i++){const fy=h*(.8+i*i*.012);x.beginPath();x.moveTo(0,fy);x.lineTo(w,fy);x.stroke();}
    // 左: 半開きのドア(隙間は真っ黒)
    x.fillStyle='rgba(16,15,13,.88)';x.fillRect(w*.16,h*.24,w*.045,h*.56);
    x.strokeStyle='rgba(28,27,24,.65)';x.lineWidth=2;
    x.strokeRect(w*.055,h*.22,w*.115,h*.58);
    x.beginPath();x.moveTo(w*.205,h*.24);x.lineTo(w*.26,h*.27);x.lineTo(w*.26,h*.8);x.lineTo(w*.205,h*.8);x.stroke();
    x.fillStyle='rgba(20,19,17,.8)';x.beginPath();x.arc(w*.235,h*.53,2.6,0,TAU);x.fill();
    // 右: カーテンの窓。外は黒
    x.fillStyle='rgba(6,7,9,.94)';x.fillRect(w*.74,h*.2,w*.17,h*.42);
    x.strokeStyle='rgba(30,29,26,.7)';x.strokeRect(w*.74,h*.2,w*.17,h*.42);
    x.beginPath();x.moveTo(w*.825,h*.2);x.lineTo(w*.825,h*.62);x.stroke();
    x.strokeStyle='rgba(60,58,52,.5)';x.lineWidth=3;
    for(let i=0;i<4;i++){x.beginPath();x.moveTo(w*(.745+i*.012),h*.2);
      x.bezierCurveTo(w*(.735+i*.014),h*.38,w*(.76+i*.01),h*.5,w*(.75+i*.012),h*.64);x.stroke();}
    // 額縁(中身は判読できない)
    x.strokeStyle='rgba(26,25,22,.75)';x.lineWidth=3;x.strokeRect(w*.42,h*.16,w*.16,h*.2);
    x.fillStyle='rgba(88,84,74,.5)';x.fillRect(w*.435,h*.175,w*.13,h*.17);
    x.fillStyle='rgba(30,29,26,.45)';x.beginPath();x.ellipse(w*.5,h*.26,w*.028,h*.045,0,0,TAU);x.fill();

    if (inFrame) {
      const px=w*.5+clamp(diff/FOV,-1,1)*w*.43;
      const closeness=1-s.distance;
      const scale=.56+closeness*1.55;
      const py=h*(.61+Math.sin(s.monster*2.3)*.018);
      drawMonster(x,px,py,scale,hit);
    } else {
      if (Math.random()<.23 && s.distance<.45) {
        x.fillStyle='rgba(18,18,17,.34)';
        const edge=diff<0?0:w; x.beginPath();x.ellipse(edge,h*.57,w*.08,h*.13,0,0,TAU);x.fill();
      }
    }

    const count=Math.floor(w*h/145);
    for(let i=0;i<count;i++) { const a=Math.random()*.18; x.fillStyle='rgba(10,10,10,'+a+')'; x.fillRect(Math.random()*w,Math.random()*h,Math.random()*1.8+.3,Math.random()*1.8+.3); }
    // 白い粒・傷・焼け
    for(let i=0;i<count/3;i++){x.fillStyle='rgba(240,238,228,'+(Math.random()*.22)+')';x.fillRect(Math.random()*w,Math.random()*h,1.2,1.2);}
    x.strokeStyle='rgba(230,228,218,.16)';x.lineWidth=1;
    for(let i=0;i<3;i++){const sx=Math.random()*w;x.beginPath();x.moveTo(sx,0);x.lineTo(sx+(Math.random()-.5)*14,h);x.stroke();}
    const burn=x.createRadialGradient(w,h*.1,4,w,h*.1,w*.55);
    burn.addColorStop(0,'rgba(255,244,210,.28)');burn.addColorStop(1,'rgba(255,244,210,0)');
    x.fillStyle=burn;x.fillRect(0,0,w,h);
    // 日時焼き込み(朝までの残りから逆算した深夜時刻)
    const clock='03:'+String(15+Math.floor(DURATION-Math.max(0,s.time))).padStart(2,'0');
    x.font='700 11px monospace';x.fillStyle='rgba(255,138,42,.85)';
    x.fillText(clock,w-52,h-14);
    x.globalCompositeOperation='overlay'; x.fillStyle='rgba(255,255,255,.05)'; for(let y=0;y<h;y+=4)x.fillRect(0,y,w,1); x.globalCompositeOperation='source-over';
  }

  // 怪異: 写真ごとに姿勢が変わる。近いほど顔の情報量が増える。
  function drawMonster(ctx,px,py,scale,hit) {
    const seed=s.shots*1.618+s.hits*2.39;
    const rnd=n=>{const v=Math.sin(seed*12.9898+n*78.233)*43758.5453;return v-Math.floor(v);};
    const tilt=(rnd(1)-.5)*.34+(hit?-.16:0);          // 首の傾き(左右非対称)
    const lean=(rnd(2)-.5)*10;                          // 体の傾き
    const armL=.75+rnd(3)*.7, armR=.75+rnd(4)*.7;       // 腕の長さが毎回違う
    const near=clamp(1-s.distance,0,1);
    ctx.save(); ctx.translate(px,py); ctx.scale(scale,scale);
    // 足元の影(接地感)
    ctx.fillStyle='rgba(0,0,0,.38)';ctx.beginPath();ctx.ellipse(lean*.4,66,30,7,0,0,TAU);ctx.fill();
    // 色収差ゴースト(写真のズレ)
    ctx.globalAlpha=.16;ctx.fillStyle='#5a1414';
    ctx.beginPath();ctx.ellipse(2.5,-52,15,24,tilt,0,TAU);ctx.fill();ctx.globalAlpha=1;
    // 胴: 細長く、裾がほどける
    const body=ctx.createLinearGradient(0,-40,0,68);
    body.addColorStop(0,hit?'#0c0c0b':'#161614');body.addColorStop(1,'rgba(10,10,9,.82)');
    ctx.fillStyle=body;ctx.beginPath();
    ctx.moveTo(-13+lean,-34);
    ctx.quadraticCurveTo(-22+lean*.6,8,-17,58);
    for(let i=0;i<5;i++){const fx=-17+i*8.5;ctx.lineTo(fx+4,58+((i%2)?9:2)+rnd(10+i)*5);ctx.lineTo(fx+8.5,58);}
    ctx.quadraticCurveTo(22+lean*.6,8,13+lean,-34);
    ctx.quadraticCurveTo(lean,-42,-13+lean,-34);ctx.closePath();ctx.fill();
    // 腕: 関節が逆に曲がる長い腕+指
    ctx.strokeStyle='#121210';ctx.lineCap='round';
    const arm=(side,len,bend)=>{
      const sx=side*13+lean,sy=-22,ex=side*(24+bend*8),ey=sy+30*len,hx=side*(18+bend*14),hy=ey+34*len;
      ctx.lineWidth=6.5;ctx.beginPath();ctx.moveTo(sx,sy);ctx.quadraticCurveTo(ex,ey,hx,hy);ctx.stroke();
      ctx.lineWidth=2.1;
      for(let f=0;f<4;f++){const a=(f-1.5)*.34+side*.15;
        ctx.beginPath();ctx.moveTo(hx,hy);
        ctx.quadraticCurveTo(hx+Math.sin(a)*9,hy+8,hx+Math.sin(a)*13,hy+15+rnd(20+f+side)*7);ctx.stroke();}
    };
    arm(-1,armL,rnd(5));arm(1,armR,rnd(6));
    // 頭: 縦に長い、傾く
    ctx.save();ctx.translate(lean,-50);ctx.rotate(tilt);
    ctx.fillStyle='#191917';ctx.beginPath();ctx.ellipse(0,0,14.5,23,0,0,TAU);ctx.fill();
    // 蒼白い顔面(近距離ほど浮かぶ)
    const faceA=.25+near*.65;
    const fg=ctx.createRadialGradient(0,-2,2,0,0,22);
    fg.addColorStop(0,'rgba(196,192,178,'+faceA+')');fg.addColorStop(.72,'rgba(150,146,134,'+(faceA*.55)+')');fg.addColorStop(1,'rgba(120,116,106,0)');
    ctx.fillStyle=fg;ctx.beginPath();ctx.ellipse(0,1,11.5,19,0,0,TAU);ctx.fill();
    // 眼窩: 高さがずれた黒い穴。輝きなし
    ctx.fillStyle='rgba(2,2,2,.96)';
    ctx.beginPath();ctx.ellipse(-5,-5.5,3.1,4.6,.18,0,TAU);ctx.fill();
    ctx.beginPath();ctx.ellipse(5.4,-3.4,2.7,5.4,-.12,0,TAU);ctx.fill();
    if(near>.55){ // 近い写真だけ、穴の奥に小さな白点
      ctx.fillStyle='rgba(232,230,218,.85)';
      ctx.beginPath();ctx.arc(-5.6,-4.2,.85,0,TAU);ctx.fill();
      ctx.beginPath();ctx.arc(4.8,-1.6,.7,0,TAU);ctx.fill();
    }
    // 鼻の空洞と、縦に裂けた口
    ctx.fillStyle='rgba(8,8,7,.8)';ctx.beginPath();ctx.ellipse(.4,2.5,1.5,2.6,0,0,TAU);ctx.fill();
    const mouth=3+near*9+(hit?3:0);
    ctx.fillStyle='rgba(3,2,2,.97)';ctx.beginPath();
    ctx.moveTo(-2.6,8);ctx.quadraticCurveTo(0,7.2,2.8,8.4);
    ctx.quadraticCurveTo(2.2,8+mouth,.2,8.6+mouth);
    ctx.quadraticCurveTo(-2,8+mouth,-2.6,8);ctx.closePath();ctx.fill();
    if(near>.4){ // 不揃いな歯
      ctx.fillStyle='rgba(205,200,184,.8)';
      for(let tI=0;tI<4;tI++){const tx=-2+tI*1.35;ctx.beginPath();ctx.moveTo(tx,8.2);ctx.lineTo(tx+.65,8.2);ctx.lineTo(tx+.3,10.4+rnd(30+tI)*2.4);ctx.closePath();ctx.fill();}
    }
    // 頬の黒い筋
    ctx.strokeStyle='rgba(20,18,16,'+(.35+near*.4)+')';ctx.lineWidth=1.1;
    ctx.beginPath();ctx.moveTo(-6.5,-1);ctx.quadraticCurveTo(-7.5,6,-5.8,12);ctx.stroke();
    ctx.beginPath();ctx.moveTo(6.8,0);ctx.quadraticCurveTo(7.6,7,6,13);ctx.stroke();
    ctx.restore();
    // 髪: 顔と肩を覆う不揃いな束
    ctx.strokeStyle='rgba(7,7,6,.94)';ctx.lineCap='round';
    for(let i=0;i<26;i++){
      const side=i<13?-1:1,k=i%13;
      const hx=lean+side*(3+k*.95),hy=-70+rnd(40+i)*7;
      const len=34+rnd(60+i)*46+near*10;
      ctx.lineWidth=1.6+rnd(80+i)*2.2;
      ctx.beginPath();ctx.moveTo(hx,hy);
      ctx.bezierCurveTo(hx+side*(4+rnd(90+i)*6),hy+len*.4,hx-side*2,hy+len*.75,hx+side*(rnd(100+i)*7-2),hy+len);
      ctx.stroke();
    }
    // 前髪が顔を部分的に隠す(毎回違う)
    for(let i=0;i<7;i++){
      const hx=lean-8+i*2.7,len=12+rnd(120+i)*20;
      ctx.lineWidth=2.4;ctx.beginPath();ctx.moveTo(hx,-69);
      ctx.quadraticCurveTo(hx+(rnd(130+i)-.5)*5,-69+len*.6,hx+(rnd(140+i)-.5)*7,-69+len);ctx.stroke();
    }
    ctx.restore();
  }

  function finish() {
    s.running=false; cancelAnimationFrame(raf); clearTimeout(photoTimer); clearTimeout(cueTimer);
    el.shootBtn.disabled=true; el.photo.classList.remove('show'); el.cue.classList.remove('show');
    el.endOverlay.hidden=false;
  }

  function lose() {
    if (!s || !s.running) return;
    // 最後の一枚: 撮った覚えのない近距離写真が一瞬残る
    s.distance=.015; drawPhoto(0,true,false);
    el.photo.classList.remove('show'); void el.photo.offsetWidth; el.photo.classList.add('show');
    el.photoNote.textContent='';
    finish(); el.photo.classList.add('show');
    setTimeout(()=>el.photo.classList.remove('show'),950);
    deathSound(); breath(0,.14); if (navigator.vibrate) navigator.vibrate([80,50,120]);
    el.stage.classList.remove('shake'); void el.stage.offsetWidth; el.stage.classList.add('shake');
    const lived=DURATION-Math.max(0,s.time);
    const lines=['最後の一枚だけ、撮った覚えがない。','最後に写っていたのは、背後だった。','もう、写真に収まる距離ではなかった。','シャッターより先に、息が触れた。'];
    el.endKicker.textContent='LAST PHOTO'; el.endTitle.textContent='GAME OVER'; el.endCopy.textContent=lines[Math.floor(Math.random()*lines.length)];
    el.resultTime.textContent=lived.toFixed(1)+'秒'; el.resultShots.textContent=s.shots+'枚';
    saveBest(lived,false);
  }

  function win() {
    if (!s || !s.running) return;
    finish(); tone(84,.5,.04,'sine'); tone(112,.6,.025,'sine',.2);
    el.endKicker.textContent='06:00'; el.endTitle.textContent='朝になった';
    el.endCopy.textContent='気配が消えた。最後の写真だけ、保存されていない。';
    el.resultTime.textContent='45.0秒'; el.resultShots.textContent=s.shots+'枚';
    saveBest(DURATION,true);
  }

  function saveBest(time,cleared) {
    try {
      const prev=JSON.parse(localStorage.getItem('photoHorrorBest')||'{}');
      const best=Math.max(Number(prev.time)||0,time);
      localStorage.setItem('photoHorrorBest',JSON.stringify({time:best,cleared:Boolean(prev.cleared||cleared)}));
    } catch (_) {}
  }

  async function shareResult() {
    const cleared=s && s.time<=0;
    const lived=cleared?DURATION:(DURATION-Math.max(0,s.time));
    const text='「写真には写っている」'+(cleared?' 朝まで生き残った':' '+lived.toFixed(1)+'秒生存')+' / '+(s?s.shots:0)+'枚撮影\n見えない。写真には写る。';
    const data={title:'写真には写っている',text,url:location.href};
    try {
      if (navigator.share) await navigator.share(data);
      else if (navigator.clipboard) { await navigator.clipboard.writeText(text+'\n'+location.href); el.shareBtn.textContent='コピーしました'; setTimeout(()=>el.shareBtn.textContent='結果をシェア',1200); }
    } catch (_) {}
  }

  el.stage.addEventListener('pointerdown',e=>{ if(!s||!s.running)return; dragging=true; pointerX=e.clientX; el.stage.setPointerCapture(e.pointerId); });
  el.stage.addEventListener('pointermove',e=>{ if(!dragging)return; const dx=e.clientX-pointerX; pointerX=e.clientX; pan(dx); });
  el.stage.addEventListener('pointerup',()=>dragging=false); el.stage.addEventListener('pointercancel',()=>dragging=false);
  el.stage.addEventListener('keydown',e=>{ if(!s||!s.running)return; if(e.key==='ArrowLeft'){e.preventDefault();pan(-22)} else if(e.key==='ArrowRight'){e.preventDefault();pan(22)} else if(e.key===' '){e.preventDefault();shoot()} });
  el.startBtn.addEventListener('click',startGame); el.retryBtn.addEventListener('click',startGame); el.shootBtn.addEventListener('click',shoot); el.shareBtn.addEventListener('click',shareResult);
  el.soundBtn.addEventListener('click',()=>{ soundOn=!soundOn; el.soundBtn.textContent=soundOn?'SOUND ON':'SOUND OFF'; if(soundOn){initAudio(); if(audio&&audio.state==='suspended')audio.resume(); tone(90,.12,.025,'sine');} });

  document.addEventListener('visibilitychange',()=>{ if(document.hidden && s&&s.running) lastT=0; });
  window.addEventListener('resize',()=>{ el.photo.classList.remove('show'); });
})();