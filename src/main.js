import { FFmpeg } from '@ffmpeg/ffmpeg';

const $=id=>document.getElementById(id),canvas=$('screen'),ctx=canvas.getContext('2d');
const S={assets:[],clips:[],selected:-1,voice:null,music:null,playing:false,playhead:0,raf:0,ffmpeg:null,ffmpegLoaded:false,rendering:false,motion:'none'};
const uid=()=>crypto.randomUUID();
const fmt=t=>{t=Math.max(0,t||0);return String(Math.floor(t/60)).padStart(2,'0')+':'+String(Math.floor(t%60)).padStart(2,'0')};
const asset=id=>S.assets.find(a=>a.id===id),clip=()=>S.clips[S.selected],duration=c=>Math.max(.1,(c.out||0)-(c.in||0)),total=()=>S.clips.reduce((n,c)=>n+duration(c),0);
function setStatus(t){$('status').textContent=t}
function loadFiles(list){for(const f of list){if(!/^(image|video|audio)\//.test(f.type))continue;const a={id:uid(),file:f,url:URL.createObjectURL(f),type:f.type.split('/')[0],name:f.name};if(a.type==='image'){a.el=new Image();a.el.src=a.url}else if(a.type==='video'){a.el=document.createElement('video');a.el.src=a.url;a.el.muted=true;a.el.playsInline=true;a.el.preload='auto'}else a.el=new Audio(a.url);S.assets.push(a)}renderAssets()}
function renderAssets(){$('assetCount').textContent=S.assets.length+' items';$('assets').innerHTML='';for(const a of S.assets){const d=document.createElement('div');d.className='asset';const th=document.createElement(a.type==='image'?'img':'div');th.className='thumb';if(a.type==='image')th.src=a.url;else th.textContent=a.type==='video'?'▶ VIDEO':'♫ AUDIO';const m=document.createElement('div');m.className='assetmeta';const b=document.createElement('b');b.textContent=a.name;const sp=document.createElement('span');sp.textContent=a.type.toUpperCase();m.append(b,sp);const btn=document.createElement('button');btn.textContent=a.type==='audio'?'♫':'＋';btn.disabled=a.type==='audio';btn.onclick=()=>addClip(a.id);d.append(th,m,btn);$('assets').append(d)}}
function addClip(id){const a=asset(id);if(!a||a.type==='audio')return;const out=a.type==='video'?(Number.isFinite(a.el.duration)?a.el.duration:5):5;S.clips.push({id:uid(),assetId:id,name:a.name,in:0,out:Math.max(.2,out),transition:'cut',caption:'',textPos:'bottom',textSize:34,volume:1,motion:S.motion});S.selected=S.clips.length-1;renderTimeline();loadInspector();drawAt(total()-duration(clip()));}
function timelineScale(){return Number($('timelineZoom')?.value||80)}
function timelineWidth(){const sc=$('timelineScroll'),view=Math.max(320,(sc?.clientWidth||640)-66);return Math.max(view,total()*timelineScale()+120)}
function updatePlayheadUI(t=S.playhead){const x=66+Math.max(0,t)*timelineScale();$('playheadLine').style.left=x+'px';$('playheadHead').style.left=x+'px'}
function renderRuler(width){const ruler=$('timeRuler');ruler.innerHTML='';ruler.style.width=width+'px';const px=timelineScale();const step=px>=100?1:px>=48?2:px>=24?5:10;for(let sec=0;sec<=Math.ceil(width/px);sec+=step){const tick=document.createElement('div');tick.className='tick';tick.style.left=(sec*px)+'px';tick.textContent=fmt(sec);ruler.append(tick)}}
function renderTimeline(){
 const lane=$('videoLane'),content=$('timelineContent'),width=timelineWidth(),px=timelineScale();
 content.style.width=(66+width)+'px';lane.style.width=width+'px';
 renderRuler(width);lane.innerHTML='';
 if(!S.clips.length){const empty=document.createElement('span');empty.className='tiny';empty.textContent='Video clips appear here';lane.append(empty)}
 let offset=0;
 S.clips.forEach((c,i)=>{
  const a=asset(c.assetId),d=document.createElement('div');d.className='clip'+(i===S.selected?' active':'');
  d.style.left=(offset*px)+'px';d.style.width=Math.max(24,duration(c)*px)+'px';d.dataset.index=String(i);
  d.draggable=true;
  d.ondragstart=e=>{e.dataTransfer.setData('text/plain',String(i));e.dataTransfer.effectAllowed='move'};
  d.ondragover=e=>{e.preventDefault();e.dataTransfer.dropEffect='move'};
  d.ondrop=e=>{e.preventDefault();const from=Number(e.dataTransfer.getData('text/plain'));if(Number.isInteger(from)&&from!==i&&S.clips[from]){const [m]=S.clips.splice(from,1);S.clips.splice(i,0,m);S.selected=i;renderTimeline();loadInspector();drawAt(startOf(i))}};
  d.onclick=()=>{pause();S.selected=i;renderTimeline();loadInspector();drawAt(startOf(i))};
  const thumb=document.createElement('div');thumb.className='clip-thumb';
  if(a?.type==='image'){const img=document.createElement('img');img.src=a.url;thumb.append(img)}
  else {thumb.textContent='▶';thumb.style.display='grid';thumb.style.placeItems='center'}
  const label=document.createElement('div');label.className='clip-label';
  const b=document.createElement('b');b.textContent=c.name;
  const sp=document.createElement('span');sp.textContent=duration(c).toFixed(2)+'s';
  label.append(b,sp);d.append(thumb,label);
  const left=document.createElement('div');left.className='trim-handle left';left.title='Trim start';
  const right=document.createElement('div');right.className='trim-handle right';right.title='Trim end';
  const beginTrim=(ev,edge)=>{ev.preventDefault();ev.stopPropagation();pause();const x0=ev.clientX,in0=c.in,out0=c.out;const move=mv=>{const delta=(mv.clientX-x0)/px;if(edge==='left'){const a0=asset(c.assetId);c.in=Math.max(0,Math.min(out0-.2,in0+delta));}else{const a0=asset(c.assetId),max=a0?.type==='video'&&Number.isFinite(a0.el.duration)?a0.el.duration:Infinity;c.out=Math.max(in0+.2,Math.min(max,out0+delta));}d.style.width=Math.max(24,duration(c)*px)+'px';sp.textContent=duration(c).toFixed(2)+'s';};const finish=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',finish);S.selected=i;renderTimeline();loadInspector();drawAt(startOf(i))};window.addEventListener('pointermove',move);window.addEventListener('pointerup',finish,{once:true})};
  left.onpointerdown=e=>beginTrim(e,'left');right.onpointerdown=e=>beginTrim(e,'right');d.append(left,right);lane.append(d);offset+=duration(c);
 });
 $('voiceLane').parentElement.style.width=width+'px';$('musicLane').parentElement.style.width=width+'px';
 $('voiceLane').style.width=width+'px';$('musicLane').style.width=width+'px';
 updatePlayheadUI();
}
function startOf(i){return S.clips.slice(0,i).reduce((n,c)=>n+duration(c),0)}
function loadInspector(){const c=clip();$('clipName').value=c?.name||'';$('trimIn').value=c?.in||0;$('trimOut').value=c?.out||5;$('transition').value=c?.transition||'cut';$('caption').value=c?.caption||'';$('textPos').value=c?.textPos||'bottom';$('textSize').value=c?.textSize||34;$('volume').value=c?.volume??1;document.querySelectorAll('[data-motion]').forEach(b=>b.classList.toggle('active',b.dataset.motion===(c?.motion||'none')))}
function apply(){const c=clip();if(!c)return;c.name=$('clipName').value||c.name;c.in=Math.max(0,Number($('trimIn').value)||0);c.out=Math.max(c.in+.1,Number($('trimOut').value)||c.in+1);const a=asset(c.assetId);if(a?.type==='video'&&Number.isFinite(a.el.duration))c.out=Math.min(c.out,a.el.duration);c.transition=$('transition').value;c.caption=$('caption').value;c.textPos=$('textPos').value;c.textSize=Math.max(14,Math.min(90,Number($('textSize').value)||34));c.volume=Math.max(0,Math.min(2,Number($('volume').value)||0));renderTimeline();loadInspector();drawAt(startOf(S.selected))}
function fitDraw(g,img,w,h,fit,scale=1,pan=0){const iw=img.videoWidth||img.naturalWidth||img.width,ih=img.videoHeight||img.naturalHeight||img.height;if(!iw||!ih)return;let s=(fit==='contain'?Math.min(w/iw,h/ih):Math.max(w/iw,h/ih))*scale,dw=iw*s,dh=ih*s;g.fillStyle='#000';g.fillRect(0,0,w,h);g.drawImage(img,(w-dw)/2+pan*w*.12,(h-dh)/2,dw,dh)}
function drawOne(g,c,t,w,h){const a=asset(c.assetId);if(!a)return;if(a.type==='image')fitDraw(g,a.el,w,h,$('fit').value,motionScale(c,t),motionPan(c,t));else if(a.type==='video'){if(a.el.readyState>=2)fitDraw(g,a.el,w,h,$('fit').value,motionScale(c,t),motionPan(c,t));else{g.fillStyle='#05070b';g.fillRect(0,0,w,h)}}if(c.caption){const sz=c.textSize||34;g.font=`700 ${sz}px Arial`;g.textAlign='center';g.textBaseline='middle';const y=c.textPos==='top'?h*.12:c.textPos==='center'?h*.5:h*.87;g.lineWidth=5;g.strokeStyle='rgba(0,0,0,.85)';g.strokeText(c.caption,w/2,y);g.fillStyle='white';g.fillText(c.caption,w/2,y)}}
function motionScale(c,t){const p=Math.max(0,Math.min(1,t/duration(c)));switch(c.motion||'none'){case'zoom-in':return 1+p*.2;case'zoom-out':return 1.2-p*.2;case'dolly':return 1+p*.35;case'parallax':return 1+p*.12;default:return 1}}
function motionPan(c,t){const p=Math.max(0,Math.min(1,t/duration(c)));if(c.motion==='pan-left')return p;if(c.motion==='pan-right')return -p;if(c.motion==='parallax')return (p-.5)*.5;return 0}
function drawAt(t){if(!S.clips.length){S.playhead=0;ctx.fillStyle='#05070b';ctx.fillRect(0,0,canvas.width,canvas.height);$('empty').style.display='block';$('clock').textContent='00:00 / 00:00';return}$('empty').style.display='none';t=Math.max(0,Math.min(t,total()));if(!S.playing)S.playhead=t;let acc=0,i=0;for(;i<S.clips.length-1&&t>=acc+duration(S.clips[i]);i++)acc+=duration(S.clips[i]);const c=S.clips[i],a=asset(c.assetId),local=t-acc;S.selected=i;if(a?.type==='video'){a.el.pause();const target=c.in+local;if(Math.abs(a.el.currentTime-target)>.08)try{a.el.currentTime=target}catch(e){}if(a.el.readyState>=2)drawOne(ctx,c,local,canvas.width,canvas.height);else a.el.addEventListener('loadeddata',()=>{if(!S.playing&&S.selected===i)drawOne(ctx,c,local,canvas.width,canvas.height)},{once:true})}else drawOne(ctx,c,local,canvas.width,canvas.height);$('clock').textContent=fmt(t)+' / '+fmt(total());renderTimeline();loadInspector();updatePlayheadUI(t)}
function pause(){
 if(S.playing) S.playhead=Math.min(total(),S.playhead+(performance.now()-S.started)/1000);
 S.playing=false;cancelAnimationFrame(S.raf);$('play').textContent='▶ Play';
 S.assets.filter(a=>a.type==='video').forEach(a=>a.el.pause());
 if(S.voice)S.voice.el.pause();if(S.music)S.music.el.pause();
}
function syncPreviewAudio(t){
 for(const k of ['voice','music']){
  const track=S[k];if(!track)continue;const el=track.el;
  if(k==='voice' && t>=el.duration && Number.isFinite(el.duration)){el.pause();continue}
  if(k==='music' && el.duration>0 && Number.isFinite(el.duration)){const wanted=t%el.duration;if(Math.abs(el.currentTime-wanted)>.7)try{el.currentTime=wanted}catch(e){}}
  else if(Math.abs(el.currentTime-t)>.7)try{el.currentTime=t}catch(e){}
  if(el.paused)el.play().catch(err=>{$('renderStatus').textContent='Audio preview could not start: '+err.message});
 }
}
function tick(){
 if(!S.playing)return;
 const t=S.playhead+(performance.now()-S.started)/1000;
 if(t>=total()){S.playhead=total();pause();drawAt(total());return}
 let acc=0,i=0;for(;i<S.clips.length-1&&t>=acc+duration(S.clips[i]);i++)acc+=duration(S.clips[i]);
 const c=S.clips[i],a=asset(c.assetId),local=t-acc;
 if(a?.type==='video'){
  S.assets.filter(x=>x.type==='video'&&x!==a).forEach(x=>x.el.pause());
  const target=c.in+local;
  if(Math.abs(a.el.currentTime-target)>.35)try{a.el.currentTime=target}catch(e){}
  if(a.el.paused)a.el.play().catch(()=>{});
 }else S.assets.filter(x=>x.type==='video').forEach(x=>x.el.pause());
 drawOne(ctx,c,local,canvas.width,canvas.height);
 $('clock').textContent=fmt(t)+' / '+fmt(total());updatePlayheadUI(t);
 S.raf=requestAnimationFrame(tick)
}
function play(){
 if(!S.clips.length)return;if(S.playing){pause();return}
 if(S.playhead>=total())S.playhead=0;
 // Start at the selected clip unless the user has paused midway through playback.
 if(S.playhead===0)S.playhead=startOf(Math.max(0,S.selected));
 S.started=performance.now();S.playing=true;$('play').textContent='Ⅱ Pause';
 syncPreviewAudio(S.playhead);
 tick()
}
function resize(){const r=$('ratio').value.split(':').map(Number),ar=r[0]/r[1];canvas.width=960;canvas.height=Math.round(960/ar);drawAt(startOf(Math.max(0,S.selected)))}
function exportDimensions(){let [w,h]=$('size').value.split('x').map(Number),r=$('ratio').value.split(':').map(Number),ar=r[0]/r[1];if(w/h>ar)w=Math.round(h*ar);else h=Math.round(w/ar);return [w,h]}
function setAudio(kind,file){if(!file)return;if(S[kind]){S[kind].el.pause();URL.revokeObjectURL(S[kind].url)}const url=URL.createObjectURL(file),el=new Audio(url);el.preload='auto';S[kind]={file,url,el};$(kind+'Lane').textContent=file.name+' • from start';$('audioInfo').textContent=(S.voice?'Voice: '+S.voice.file.name:'No voice')+'  |  '+(S.music?'Music: '+S.music.file.name:'No music')}
function split(){const t=S.playhead;let acc=0;for(let i=0;i<S.clips.length;i++){const c=S.clips[i],d=duration(c);if(t>acc+.1&&t<acc+d-.1){const cut=c.in+(t-acc),second={...c,id:uid(),in:cut};c.out=cut;S.clips.splice(i+1,0,second);S.selected=i+1;renderTimeline();loadInspector();drawAt(t);return}acc+=d}alert('Move the playhead inside a clip to split it.')}
function mixAudio(){const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return null;const ac=new AC(),dest=ac.createMediaStreamDestination(),items=[];for(const k of ['voice','music'])if(S[k]){const el=new Audio(S[k].url);el.preload='auto';el.loop=k==='music';const src=ac.createMediaElementSource(el),gain=ac.createGain();gain.gain.value=k==='music'?.65:1;src.connect(gain).connect(dest);items.push(el)}return{ac,dest,items}}
async function renderWebM(){const fps=Number($('fps').value),out=document.createElement('canvas'),[ow,oh]=exportDimensions();out.width=ow;out.height=oh;const g=out.getContext('2d'),stream=out.captureStream(fps),mix=mixAudio();if(mix)mix.dest.stream.getAudioTracks().forEach(t=>stream.addTrack(t));const mime=['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'].find(x=>MediaRecorder.isTypeSupported(x));if(!mime)throw Error('WebM recording is not supported in this browser.');const rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:parseInt($('quality').value)*1000000}),chunks=[];rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};const stopped=new Promise(r=>rec.onstop=r);rec.start(500);if(mix)mix.items.forEach(el=>el.play().catch(()=>{}));const start=performance.now(),dur=total();while((performance.now()-start)/1000<dur){const t=(performance.now()-start)/1000;let acc=0,i=0;for(;i<S.clips.length-1&&t>=acc+duration(S.clips[i]);i++)acc+=duration(S.clips[i]);const c=S.clips[i],a=asset(c.assetId),local=t-acc;if(a?.type==='video'){try{if(a.el.paused)a.el.play().catch(()=>{});const target=c.in+local;if(Math.abs(a.el.currentTime-target)>.45)a.el.currentTime=target}catch(e){}}drawOne(g,c,local,out.width,out.height);$('bar').style.width=(t/dur*100)+'%';$('renderStatus').textContent='Rendering master WebM '+fmt(t)+' / '+fmt(dur);await new Promise(r=>setTimeout(r,Math.max(0,1000/fps)))}S.assets.filter(a=>a.type==='video').forEach(a=>a.el.pause());if(mix)mix.items.forEach(el=>el.pause());rec.stop();await stopped;if(mix)await mix.ac.close();return new Blob(chunks,{type:'video/webm'})}
async function loadFFmpeg(){if(S.ffmpegLoaded)return;setStatus('Loading FFmpeg…');$('renderStatus').textContent='Downloading FFmpeg engine (~31 MB)…';$('loadFFmpeg').disabled=true;try{const ff=new FFmpeg();ff.on('log',({message})=>{$('log').textContent=message.slice(-1000)});ff.on('progress',({progress})=>{$('bar').style.width=Math.max(0,Math.min(100,progress*100))+'%'});const coreURL=new URL('./ffmpeg/ffmpeg-core.js',window.location.href).href;const wasmURL=new URL('./ffmpeg/ffmpeg-core.wasm',window.location.href).href;await ff.load({coreURL,wasmURL});S.ffmpeg=ff;S.ffmpegLoaded=true;$('renderStatus').textContent='FFmpeg engine loaded. MP4 export is ready.';setStatus('FFmpeg ready')}catch(e){$('renderStatus').textContent='FFmpeg load failed: '+e.message+' — use WebM export or host FFmpeg assets locally.';setStatus('FFmpeg unavailable');throw e}finally{$('loadFFmpeg').disabled=false}}
async function exportProject(){if(S.rendering||!S.clips.length){if(!S.clips.length)alert('Add clips to the timeline first.');return}S.rendering=true;pause();$('progress').style.display='block';$('bar').style.width='0%';$('exportBtn').disabled=true;try{resize();const master=await renderWebM();if($('container').value==='webm'){download(master,'cinematic-studio-master.webm');$('renderStatus').textContent='WebM export complete.';return}await loadFFmpeg();const ff=S.ffmpeg;await ff.writeFile('master.webm',new Uint8Array(await master.arrayBuffer()));const [w,h]=exportDimensions(),fps=$('fps').value,rate=$('quality').value;const bitrate=rate;await ff.exec(['-i','master.webm','-c:v','libx264','-preset','ultrafast','-b:v',bitrate,'-pix_fmt','yuv420p','-r',fps,'-c:a','aac','-b:a','192k','-movflags','+faststart','final.mp4']);const data=await ff.readFile('final.mp4');download(new Blob([data.buffer],{type:'video/mp4'}),'cinematic-studio-final.mp4');$('renderStatus').textContent='MP4 export complete.';setStatus('Export complete')}catch(e){console.error(e);$('renderStatus').textContent='Export error: '+e.message;alert('Render failed: '+e.message)}finally{S.rendering=false;$('exportBtn').disabled=false;$('progress').style.display='none'}}
function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),60000)}
function seekTimeline(clientX){const sc=$('timelineScroll'),rect=$('timelineContent').getBoundingClientRect(),x=clientX-rect.left-66;const t=Math.max(0,Math.min(total(),x/timelineScale()));pause();drawAt(t)}
$('timeRuler').onpointerdown=e=>{seekTimeline(e.clientX);const move=mv=>seekTimeline(mv.clientX),up=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up)};window.addEventListener('pointermove',move);window.addEventListener('pointerup',up,{once:true})};
$('playheadHead').onpointerdown=e=>{e.preventDefault();const move=mv=>seekTimeline(mv.clientX),up=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up)};window.addEventListener('pointermove',move);window.addEventListener('pointerup',up,{once:true})};
$('timelineZoom').oninput=()=>renderTimeline();
$('zoomIn').onclick=()=>{$('timelineZoom').value=Math.min(180,timelineScale()+12);renderTimeline()};
$('zoomOut').onclick=()=>{$('timelineZoom').value=Math.max(24,timelineScale()-12);renderTimeline()};
$('fitTimeline').onclick=()=>{const usable=Math.max(24,Math.min(180,(($('timelineScroll').clientWidth-90)/Math.max(total(),1))));$('timelineZoom').value=String(Math.round(usable/4)*4);renderTimeline()};
$('browse').onclick=()=>$('files').click();$('files').onchange=e=>loadFiles(e.target.files);$('drop').ondragover=e=>{e.preventDefault();$('drop').classList.add('over')};$('drop').ondragleave=()=>$('drop').classList.remove('over');$('drop').ondrop=e=>{e.preventDefault();$('drop').classList.remove('over');loadFiles(e.dataTransfer.files)};
$('addClip').onclick=()=>{const a=[...S.assets].reverse().find(a=>a.type!=='audio');if(a)addClip(a.id);else $('files').click()};$('apply').onclick=apply;$('remove').onclick=()=>{if(S.selected<0)return;S.clips.splice(S.selected,1);S.selected=Math.min(S.selected,S.clips.length-1);renderTimeline();loadInspector();drawAt(0)};$('leftBtn').onclick=()=>move(-1);$('rightBtn').onclick=()=>move(1);function move(d){const j=S.selected+d;if(j<0||j>=S.clips.length)return;[S.clips[j],S.clips[S.selected]]=[S.clips[S.selected],S.clips[j]];S.selected=j;renderTimeline();loadInspector();drawAt(0)}
$('play').onclick=play;$('back').onclick=()=>{pause();drawAt(startOf(Math.max(0,S.selected-1)))};$('forward').onclick=()=>{pause();drawAt(startOf(Math.min(S.clips.length-1,S.selected+1)))};$('split').onclick=split;
$('voiceBtn').onclick=()=>$('voiceFile').click();$('musicBtn').onclick=()=>$('musicFile').click();$('voiceFile').onchange=e=>setAudio('voice',e.target.files[0]);$('musicFile').onchange=e=>setAudio('music',e.target.files[0]);
$('motionTabs').onclick=e=>{const b=e.target.closest('[data-motion]');if(!b)return;S.motion=b.dataset.motion;const c=clip();if(c)c.motion=S.motion;document.querySelectorAll('[data-motion]').forEach(x=>x.classList.toggle('active',x===b));drawAt(startOf(Math.max(0,S.selected)))};
$('ratio').onchange=resize;$('size').onchange=resize;$('exportBtn').onclick=exportProject;$('loadFFmpeg').onclick=()=>loadFFmpeg().catch(()=>{});
$('saveBtn').onclick=()=>{const data={app:'Cinematic Studio V3',version:3,clips:S.clips.map(c=>({...c,assetName:asset(c.assetId)?.name})),settings:{ratio:$('ratio').value,size:$('size').value,fps:$('fps').value,fit:$('fit').value}};download(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),'cinematic-studio-project.json')};
$('newBtn').onclick=()=>{if(!confirm('Start a new project?'))return;pause();S.clips=[];S.assets.forEach(a=>URL.revokeObjectURL(a.url));S.assets=[];S.voice=S.music=null;renderAssets();renderTimeline();loadInspector();$('audioInfo').textContent='No audio tracks loaded.';$('voiceLane').textContent='Voice-over track — empty';$('musicLane').textContent='Music track — empty';drawAt(0)};
resize();drawAt(0);
