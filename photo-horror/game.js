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
    else if (!s.seen) setDirective('写真で探せ');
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
      if (now-heartbeatAt>interval && s.distance<.63) { heartbeatAt=now; heartbeat(); }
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

    x.fillStyle='#c6c2b7'; x.fillRect(0,0,w,h);
    const grad=x.createRadialGradient(w*.48,h*.45,10,w*.5,h*.5,Math.max(w,h)*.72);
    grad.addColorStop(0,'rgba(255,255,246,.12)'); grad.addColorStop(1,'rgba(0,0,0,.35)'); x.fillStyle=grad; x.fillRect(0,0,w,h);

    x.strokeStyle='rgba(30,30,27,.22)'; x.lineWidth=1;
    const vpX=w*.5, vpY=h*.42;
    [[0,h*.18],[w,h*.18],[0,h*.88],[w,h*.88]].forEach(([px,py])=>{x.beginPath();x.moveTo(vpX,vpY);x.lineTo(px,py);x.stroke();});
    x.beginPath();x.moveTo(0,h*.82);x.lineTo(w,h*.82);x.stroke();
    x.beginPath();x.moveTo(w*.18,h*.82);x.lineTo(w*.18,h*.28);x.lineTo(w*.34,h*.25);x.lineTo(w*.34,h*.82);x.stroke();
    x.beginPath();x.moveTo(w*.72,h*.82);x.lineTo(w*.72,h*.32);x.lineTo(w*.88,h*.35);x.lineTo(w*.88,h*.82);x.stroke();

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
    x.globalCompositeOperation='overlay'; x.fillStyle='rgba(255,255,255,.05)'; for(let y=0;y<h;y+=4)x.fillRect(0,y,w,1); x.globalCompositeOperation='source-over';
  }

  function drawMonster(ctx,px,py,scale,hit) {
    ctx.save(); ctx.translate(px,py); ctx.scale(scale,scale);
    ctx.fillStyle=hit?'#11110f':'#171714';
    ctx.beginPath(); ctx.ellipse(0,-44,18,22,0,0,TAU); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-15,-29); ctx.quadraticCurveTo(-25,7,-18,50); ctx.quadraticCurveTo(0,62,18,50); ctx.quadraticCurveTo(25,7,15,-29); ctx.closePath(); ctx.fill();
    ctx.strokeStyle='#171714';ctx.lineWidth=5;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(-15,-10);ctx.lineTo(-29,31);ctx.moveTo(15,-10);ctx.lineTo(29,31);ctx.stroke();
    ctx.fillStyle='#e9e8dd'; ctx.beginPath();ctx.arc(-6,-46,1.8,0,TAU);ctx.arc(6,-46,1.8,0,TAU);ctx.fill();
    if (s.distance<.24) { ctx.strokeStyle='rgba(235,234,224,.58)';ctx.lineWidth=1;ctx.beginPath();ctx.arc(0,-39,7,.2,Math.PI-.2);ctx.stroke(); }
    ctx.restore();
  }

  function finish() {
    s.running=false; cancelAnimationFrame(raf); clearTimeout(photoTimer); clearTimeout(cueTimer);
    el.shootBtn.disabled=true; el.photo.classList.remove('show'); el.cue.classList.remove('show');
    el.endOverlay.hidden=false;
  }

  function lose() {
    if (!s || !s.running) return;
    finish(); deathSound(); if (navigator.vibrate) navigator.vibrate([80,50,120]);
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