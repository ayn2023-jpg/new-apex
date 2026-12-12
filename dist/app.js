import {usa,liveData,destinations as usaDestinations} from './worldStreamer.js';
import {openAtlas} from './live-atlas.js';
import { tracks, cars, cameraNames, cityDistricts, clamp, formatTime, manhattan, japan, japanRegions, viewDistances } from './data.js?v=33';
import { buildCourse } from './course.js';
import { factoryTune, normalizeTune, tuneCar, tuneOptions } from './tuning.js?v=31';
import { makeAudio } from './audio.js?v=27';
import { addMusic,readMusic,clearMusic } from './music-library.js?v=21';
import { deleteMod, listMods, modVehicle, readMod, saveMod } from './mods.js?v=33';
import { fleet, flapAngles, flapLimits } from './fleet.js';
import { createCityMap } from './city-map.js?v=23';
import { boats } from './boats.js?v=38';
import { makeGuidance,findRoadRoute,roadsInView } from './road-navigation.js?v=30';
import { metersPerMile,toMph } from './economy.js';
import { mapBearing, mapEdgePoint, sameRunway } from './navigation.js';

import {chooseAssetPack} from './asset-pack.js?v=29';
import { setupInfotainment } from './infotainment.js?v=30';
import { controllerMenus } from './controller.js';

const $=id=>document.getElementById(id);
for(const plane of fleet)$('aircraft-choice').add(new Option(plane.name,plane.id));
const settingsKey='apex-weather-settings-v2';
const defaults={quality:'high',camera:'0',units:'kmh',weather:'circuit',daylight:'golden',traffic:'normal',transmission:'auto',assist:'on',repair:'on',volume:'62',track:'usa',car:'vesper',mode:'free',spawn:'5'};
const locations=[usa,manhattan,japan];
const choices={quality:['balanced','high','ultra'],camera:['0','1','2'],units:['kmh','mph'],weather:['circuit','dynamic','clear','rain','fog','snow'],daylight:['golden','day','night','cycle'],traffic:['off','light','normal','busy'],transmission:['auto','manual'],assist:['on','off'],repair:['on','off'],track:locations.map(x=>x.id),car:cars.map(x=>x.id),mode:['free'],spawn:cityDistricts.map((_,i)=>String(i+1))};
function read(key) {
  try { return JSON.parse(localStorage.getItem(key))||{}; }
  catch { return {}; }
}
function save(key,value) {
  try { localStorage.setItem(key,JSON.stringify(value)); }
  catch { /* Storage can be disabled in a private browser. */ }
}
const old=read('apex-weather-settings');
Object.assign(defaults,{resolution:'720',viewDistance:'standard',renderDistance:'1.35',playerName:'Driver-'+Math.floor(100+Math.random()*899),abs:'on',pursuit:'on',usaSpawn:'0',sapporoSpawn:'5',japanRegion:'sapporo',consolePage:'media',shuffle:'off',aeb:'on',laneAssist:'off',blindSpot:'on',damageModel:'on',ducking:'on',musicMix:'82',engineMix:'78',effectsMix:'80',cruiseMph:'65',landingAirport:'KJFK'});
Object.assign(choices,{resolution:['720','1080','1440','2160'],viewDistance:Object.keys(viewDistances),abs:['on','off'],pursuit:['on','six','off'],usaSpawn:usaDestinations.map((_,i)=>String(i)),sapporoSpawn:['5','12','19','25'],japanRegion:japanRegions.map(r=>r.id),consolePage:['media','navigation','vehicle','audio']});
Object.assign(defaults,{ultraFx:'off',frameLimit:'60',adaptiveResolution:'on'});
Object.assign(choices,{ultraFx:['off','on'],frameLimit:['30','60','120','display'],adaptiveResolution:['on','off']});
if (/\bXbox\b/i.test(navigator.userAgent)) {
  Object.assign(defaults,{quality:'balanced',resolution:'720',viewDistance:'compact',renderDistance:'0.85',frameLimit:'30'});
}
choices.landingAirport=['KJFK','KLGA'];
for(const key of ['shuffle','aeb','laneAssist','blindSpot','damageModel','ducking'])choices[key]=['on','off'];
const preferences={...defaults,...old,...read(settingsKey)};
if(preferences.track==='sapporo')preferences.track='japan';
const savedCar=preferences.car;
for (const [key,values] of Object.entries(choices)) if (!values.includes(preferences[key])) preferences[key]=defaults[key];
if (!Number.isFinite(Number(preferences.volume))) preferences.volume=defaults.volume;
preferences.renderDistance=String(clamp(Number(preferences.renderDistance)||1.35,0.5,2.5));
if (typeof preferences.playerName!=='string'||!preferences.playerName.trim()) preferences.playerName=defaults.playerName;
for(const key of ['musicMix','engineMix','effectsMix'])preferences[key]=String(clamp(Number(preferences[key])||0,0,100));
preferences.cruiseMph=String(clamp(Number(preferences.cruiseMph)||65,20,120));
const bests=read('apex-weather-bests');
const storedTunes=read('apex-weather-tunes');
const tunes=Object.fromEntries(cars.map(car=>[car.id,normalizeTune(storedTunes[car.id])]));
const courses=new Map(tracks.map(spec=>[spec.id,buildCourse(spec)]));
const currentCar=()=>tuneCar(cars.find(car=>car.id===preferences.car),tunes[preferences.car]);
const persist=()=>save(settingsKey,preferences);
let session=null,showroom=null,tab='drive',loadId=0,toastTimer;
let activeCity=null,activeTrial=false,returnToPause=false,lastRace=null,waypoint=null,midtown=null;
let garageReturn=null;
const audioMix=prefs=>({music:Number(prefs.musicMix)/100,engine:Number(prefs.engineMix)/100,effects:Number(prefs.effectsMix)/100,duck:prefs.ducking==='on'});
const infotainment=setupInfotainment({get:$,session:()=>session,openMap,drawRoads:drawGpsRoads,settings:preferences,save:persist,apply(settings){
  session?.music.setMix(audioMix(settings));
  session?.setDrivingOptions(settings);
}});
const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
let refreshHint;
async function estimateDisplayCadence() {
  const intervals=[];
  let previous=await nextFrame();
  for(let sample=0;sample<23;sample++){
    const time=await nextFrame(),interval=time-previous;
    if(interval>4&&interval<42)intervals.push(interval);
    previous=time;
  }
  if(intervals.length<12)return;
  intervals.sort((a,b)=>a-b);
  refreshHint=Math.round(1000/intervals[Math.floor(intervals.length/2)]);
  const label=$('frameLimit').closest('label').querySelector('small');
  label.textContent=`Launcher estimate: ${refreshHint} Hz. Actual FPS depends on the scene.`;
}
estimateDisplayCadence();
function reportSessionLoad(stage) {
  document.dispatchEvent(new CustomEvent('apex-session-load', {detail: stage}));
}

function toast(message) {
  $('toast').textContent=message;
  $('toast').hidden=false;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>$('toast').hidden=true,4300);
}
let libraryTracks=[];
function showMusic(tracks){
  libraryTracks=tracks;
  session?.music.setTracks(tracks);
  infotainment.library(tracks);
  $('music-library-status').textContent=tracks.length?`${tracks.length} local ${tracks.length===1?'track':'tracks'} · O to play`:'No local tracks loaded';
  $('clear-music').disabled=!tracks.length;
  $('music-list').replaceChildren(...tracks.map(file=>{
    const item=document.createElement('li');item.textContent=file.name.replace(/\s*\[[^\]]+\](?=\.[^.]+$)|\.[^.]+$/g,'');return item;
  }));
}
readMusic().then(showMusic).catch(()=>{});
$('music-picker').onchange=$('drive-music-picker').onchange=async event=>{
  if(!event.target.files.length)return;
  try{const tracks=await addMusic(event.target.files);showMusic(tracks);}catch(error){toast(error.message);}
  event.target.value='';
};
$('clear-music').onclick=async()=>{try{await clearMusic();showMusic([]);}catch(error){toast(error.message);}};

const activeJapan=()=>japanRegions.find(region=>region.id===preferences.japanRegion)??japanRegions[0];
const regionStarts={
  sapporo:['Sapporo Station','Odori Park','Soseigawa','Hokkaido University'],
  mutsu:['Central Mutsu','Shimokita'],ajigasawa:['Ajigasawa waterfront','Western town'],
  morioka:['Central Morioka','Station district'],miyako:['Central Miyako','Miyako waterfront'],
  muroran:['Central Muroran','Harbor district'],sarabetsu:['Sarabetsu village','Country roads'],
};
for(const region of japanRegions){
  $('japanRegion').add(new Option(region.name,region.id));
  $('travel-city').add(new Option(region.name,region.id));
}
function refreshJapan(){
  const region=activeJapan();
  $('japanRegion').value=region.id;
  $('sapporoSpawn').replaceChildren(...regionStarts[region.id].map((name,i)=>new Option(name,[5,12,19,25][i])));
  $('sapporoSpawn').value=preferences.sapporoSpawn;
  if(!$('sapporoSpawn').value)$('sapporoSpawn').value=preferences.sapporoSpawn='5';
}
function selectTrack(id) {
  preferences.track=id;
  const city=id==='manhattan'||id==='japan'||id==='usa';
  $('usa-options').hidden=id!=='usa';
  $('city-options').hidden=id!=='manhattan';
  $('sapporo-options').hidden=id!=='japan';
  const selection=id==='japan'?activeJapan():locations.find(place=>place.id===id);
  $('drive-region').textContent=id==='manhattan'?'New York City':selection.name;
  $('drive-location').textContent=selection.name;
  $('drive-eyebrow').textContent=id==='usa'?'Live 1:1 United States open world':id==='japan'?'1:1 Japan open world':'1:1 New York City open world';
  $('drive-intro').textContent=id==='usa'?'Stream real-scale US coastlines, highways, bridges, and city skylines with moving ocean water and smart traffic. Press M anytime to open the live atlas.':
    id==='japan'?'Explore seven surveyed Japanese cities and coastal towns. Choose your starting region here or travel from the map while driving.':
    'Drive all five boroughs at true scale — Manhattan avenues, harbor bridges, animated waterways, and active flights at JFK and LaGuardia.';
  for(const btn of document.querySelectorAll('[data-mode]')) {
    btn.disabled=city&&btn.dataset.mode==='trial';
  }
  if(city&&preferences.mode==='trial') setMode('free');
  for (const el of document.querySelectorAll('[data-track]')) {
    const active=el.dataset.track===id;
    el.classList.toggle('selected',active);
    el.setAttribute('aria-pressed',active);
    el.querySelector('em').textContent=active?'Active World':el.dataset.track==='usa'?'Live 1:1':el.dataset.track==='manhattan'?'5 Boroughs':'7 Regions';
  }
  persist();
}
const mapHeroArt={usa:'url(assets/maps/usa-hero.jpg)',manhattan:'url(assets/maps/nyc-hero.jpg)',japan:'url(assets/maps/japan-hero.jpg)'};
const mapKindLabels={usa:'LIVE 1:1 STREAM',manhattan:'FIVE BOROUGHS',japan:'SEVEN CITIES'};
const mapDescriptions={usa:'Coast-to-coast highways, coastlines & skylines',manhattan:'Manhattan avenues, harbor bridges, JFK & LGA',japan:'Sapporo and six surveyed cities & towns'};
for (const spec of locations) {
  const btn=document.createElement('button');
  btn.className='track-card city-card';
  btn.dataset.track=spec.id;
  btn.style.setProperty('--art',mapHeroArt[spec.id]??mapHeroArt.usa);
  btn.innerHTML=`<span><span class="track-kind">${mapKindLabels[spec.id]??spec.kind}</span><strong>${spec.name}</strong><small>${mapDescriptions[spec.id]??spec.tag}</small></span><em></em>`;
  btn.addEventListener('click',()=>selectTrack(spec.id));
  $('track-list').append(btn);
}
refreshJapan();
selectTrack(preferences.track);
$('japanRegion').onchange=()=>{preferences.japanRegion=$('japanRegion').value;preferences.sapporoSpawn='5';refreshJapan();selectTrack('japan');};
if($('open-japan'))$('open-japan').onclick=()=>{
  if(preferences.track!=='japan'){preferences.sapporoSpawn='5';refreshJapan();}
  selectTrack('japan');$('japanRegion').focus();
};
for (const btn of document.querySelectorAll('[data-mode]')) {
  btn.addEventListener('click',()=>setMode(btn.dataset.mode));
}
function setMode(mode) {
  preferences.mode=mode;
  for (const btn of document.querySelectorAll('[data-mode]')) {
    const active=btn.dataset.mode===mode;
    btn.classList.toggle('selected',active);
    btn.setAttribute('aria-pressed',active);
  }
  persist();
}
setMode(preferences.mode);
function addCarCard(car) {
  const btn=document.createElement('button');
  btn.className='car-card';
  btn.dataset.car=car.id;
  btn.style.setProperty('--paint',car.shade);
  if(car.model!=='sport-car'&&car.model!=='c44'&&!car.localAsset&&!car.commercial) {
    const image=document.createElement('img');image.src='assets/cars/'+car.model+'.webp';image.alt='';image.loading='lazy';btn.append(image);
  }
  const text=document.createElement('span'),title=document.createElement('strong'),label=document.createElement('small');
  title.textContent=car.name;label.textContent=car.isMod?'Local mod':car.model==='sport-car'?'Uploaded model':car.type;
  text.append(title,label);btn.append(document.createElement('i'),text);
  btn.addEventListener('click',()=>selectCar(car));
  $('car-list').append(btn);
}
for(const car of cars)addCarCard(car);

function selectCar(car) {
  preferences.car=car.id;
  updateTuning();
  persist();
}
function updateTuning() {
  const car=currentCar();
  $('car-class').textContent=car.type;
  $('car-name').textContent=car.name;
  $('car-description').textContent=car.description;
  $('remove-mod').hidden=!car.isMod;
  $('spec-list').innerHTML=[
    ['Power',`${car.hp} hp`],['Weight',`${car.mass.toLocaleString('en-US')} kg`],['Top speed',`${car.top} km/h`],['Gears',car.gears.length===1?'Single speed':car.gears.length],
  ].map(([key,value])=>`<div><dt>${key}</dt><dd>${value}</dd></div>`).join('');
  for (const btn of document.querySelectorAll('[data-car]')) {
    const active=btn.dataset.car===car.id;
    btn.classList.toggle('selected',active);
    btn.setAttribute('aria-pressed',active);
  }
  const tuning=tunes[car.id];
  for(const part of Object.keys(tuneOptions)){
    const select=$('tune-'+part);
    if(select){
      select.value=tuning[part];
      const fleet=car.commercial==='semi'||car.commercial==='bus';
      select.parentElement.hidden=part==='livery'&&!fleet||part==='cabinFabric'&&car.commercial!=='semi';
    }
  }
  showroom?.setCar(car);
}
for(const [part,config] of Object.entries(tuneOptions)){
  const label=document.createElement('label'),name=document.createElement('span'),select=document.createElement('select');
  select.id='tune-'+part;
  label.htmlFor=select.id;
  name.textContent=config.label;
  for(const [value,item] of Object.entries(config.choices)) select.append(new Option(item.label,value));
  label.append(name,select);
  $('tuning-controls').append(label);
  select.addEventListener('change',()=>{
    tunes[preferences.car][part]=select.value;
    save('apex-weather-tunes',tunes);
    updateTuning();
  });
}
$('factory-reset').onclick=()=>{
  tunes[preferences.car]={...(currentCar().defaultTune??factoryTune)};
  save('apex-weather-tunes',tunes);
  updateTuning();
};
selectCar(currentCar());

function showMod(entry) {
  const car=modVehicle(entry,cars);
  if(!car||cars.some(c=>c.id===car.id))return null;
  cars.push(car);tunes[car.id]=normalizeTune(storedTunes[car.id]??entry.tune);
  addCarCard(car);
  return car;
}
listMods().then(entries=>{
  for(const entry of entries){
    const added=showMod(entry);
    if(added?.id===savedCar&&preferences.car===defaults.car)selectCar(added);
  }
  updateTuning();
}).catch(()=>{});
$('import-mod').onclick=()=>$('mod-files').click();
$('mod-files').addEventListener('change',async()=>{
  const input=$('mod-files'),files=Array.from(input.files);
  input.value='';
  if(!files.length)return;
  $('import-mod').disabled=true;
  try {
    const entry=await readMod(files,cars);
    await saveMod(entry);
    const car=showMod(entry);
    if(car)selectCar(car);
    toast('Added '+entry.name+' to this browser’s garage');
  } catch(error) {toast(error.message);}
  finally {$('import-mod').disabled=false;}
});
$('remove-mod').onclick=async()=>{
  const car=currentCar();
  if(!car.isMod)return;
  $('remove-mod').disabled=true;
  try {
    await deleteMod(car.id);
    const index=cars.findIndex(c=>c.id===car.id);
    if(index>=0)cars.splice(index,1);
    for(const button of $('car-list').children)if(button.dataset.car===car.id){button.remove();break;}
    delete tunes[car.id];save('apex-weather-tunes',tunes);
    selectCar(cars[0]);
    toast('Removed '+car.name+' from this garage');
  } catch(error) {toast(error.message);}
  finally {$('remove-mod').disabled=false;}
};

async function go(next) {
  tab=next;
  for (const el of document.querySelectorAll('.menu-page')) el.hidden=el.id!==next;
  for (const btn of document.querySelectorAll('[data-tab]')) {
    const active=btn.dataset.tab===next;
    btn.classList.toggle('selected',active);
    if (active) btn.setAttribute('aria-current','page');
    else btn.removeAttribute('aria-current');
  }
  showroom?.setActive(false);
  if (next==='garage') {
    try {
      const {makeShowroom}=await import('./sim.js?v=41');
      if (tab!=='garage'||!$('game').hidden) return;
      showroom??=makeShowroom($('showroom'),currentCar());
      showroom.setActive(true);
    } catch {
      $('showroom').querySelector('.showroom-caption').textContent='3D SHOWROOM REQUIRES WEBGL 2';
    }
  }
}
for (const btn of document.querySelectorAll('[data-tab]')) btn.onclick=()=>go(btn.dataset.tab);
$('home').onclick=()=>go('drive');
const spawnGroups=new Map();
for(const [i,label] of cityDistricts.entries()){
  const id=i+1;
  const borough=label.endsWith('Airport')?'Airports':id>=61?'Staten Island':id>=47?'Queens':
    id===46?'Brooklyn':id>=35||id>=14&&id<=16?'The Bronx':id>=18?'Brooklyn':'Manhattan';
  if(!spawnGroups.has(borough)){
    const group=document.createElement('optgroup');group.label=borough;
    spawnGroups.set(borough,group);$('spawn').append(group);
  }
  spawnGroups.get(borough).append(new Option(label,String(id)));
}
for(const [i,[name]] of usaDestinations.entries())$('usaSpawn').append(new Option(name,String(i)));
function formatRenderDistance(val){
  const n=clamp(Number(val)||1.35,0.5,2.5);
  const km=Math.round(n*13.5);
  const tier=n<=0.75?'Minimum':n<=1.15?'Compact':n<=1.6?'Standard':n<=2.15?'Extended':'Maximum';
  return {n,km,pct:Math.round(n*100),tier};
}
function syncRenderDistanceUI(val){
  const {n,km,pct,tier}=formatRenderDistance(val);
  preferences.renderDistance=String(n);
  preferences.viewDistance=n<=0.85?'compact':n<=1.35?'standard':n<=1.9?'extended':'panorama';
  if($('renderDistance'))$('renderDistance').value=String(n);
  if($('hud-rd-slider'))$('hud-rd-slider').value=String(n);
  if($('render-distance-readout'))$('render-distance-readout').textContent=`${tier} · ${km} km (${pct}%)`;
  if($('hud-rd-badge'))$('hud-rd-badge').textContent=`${km} km`;
  if($('hud-rd-label'))$('hud-rd-label').textContent=`${tier} · ${km} km (${pct}%)`;
}
for (const name of ['ultraFx','quality','resolution','renderDistance','frameLimit','adaptiveResolution','abs','camera','units','weather','daylight','traffic','pursuit','transmission','assist','repair','volume','usaSpawn','spawn','sapporoSpawn']) {
  const el=$(name);
  if(!el)continue;
  el.value=preferences[name];
  const update=()=>{
    preferences[name]=el.value;
    if(name==='renderDistance')syncRenderDistanceUI(el.value);
    $('volume-readout').textContent=preferences.volume+'%';
    persist();
    if(['ultraFx','resolution','renderDistance','frameLimit','adaptiveResolution'].includes(name))session?.setGraphics({...preferences,refreshHint});
    if(name==='pursuit')session?.setPursuit(preferences.pursuit);
  };
  el.addEventListener('input',update);
}
syncRenderDistanceUI(preferences.renderDistance);
if($('hud-rd-slider')){
  $('hud-rd-slider').addEventListener('input',()=>{
    syncRenderDistanceUI($('hud-rd-slider').value);
    persist();
    session?.setGraphics({...preferences,refreshHint});
  });
}
if($('hud-rd-toggle')&&$('hud-rd-popover')){
  $('hud-rd-toggle').onclick=()=>{
    const open=$('hud-rd-popover').hidden;
    $('hud-rd-popover').hidden=!open;
    $('hud-rd-toggle').setAttribute('aria-expanded',String(open));
  };
}
$('volume-readout').textContent=preferences.volume+'%';
$('asset-pack-picker').onchange=event=>{
  const total=chooseAssetPack(event.target.files);
  $('asset-pack-status').textContent=total?total+' full-quality models loaded for this tab.':'Choose the asset-pack folder from the desktop ZIP.';
  if(total)event.target.value='';
};
$('fullscreen').onclick=async()=>{
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { toast('Fullscreen is unavailable in this window.'); }
};
const dialog=$('controls');
const mapDialog=$('city-map');
const cityMap=createCityMap();
const boatDialog=$("boat-garage");
let selectedDock=null;
for(const boat of boats)$("boat-model").append(new Option(boat.name,boat.id));
function describeBoat(resetPaint=false){
  const spec=boats.find(boat=>boat.id===$("boat-model").value)??boats[0];
  $("boat-spec").textContent=spec.length.toFixed(1)+" m · "+Math.round(spec.top*3600/1852)+" kn · "+spec.mass.toLocaleString()+" kg";
  if(resetPaint)$("boat-paint").value=spec.color;
}
$("boat-model").onchange=()=>describeBoat(true);
$('boat-apply').onclick=async()=>{
  if(!session||!selectedDock)return;
  const button=$('boat-apply');
  button.disabled=true;button.textContent='Preparing berth…';
  try{
    if(await session.launchBoat(selectedDock,$('boat-model').value,$('boat-paint').value))boatDialog.close();
    else $('boat-spec').textContent='Launch failed. Choose another boat or berth.';
  }finally{button.disabled=false;button.textContent='Launch boat';}
};
$("boat-garage-button").onclick=()=>session?.openBoatGarage();
$("boat-return").onclick=()=>session?.returnToCar();
for(const button of document.querySelectorAll("[data-mount]"))button.onclick=()=>session?.adjustDisplayMount(button.dataset.mount);
boatDialog.addEventListener("close",()=>{selectedDock=null;if(session)session.setPause(!$("paused").hidden);});
for (const btn of document.querySelectorAll('[data-open="controls"]')) btn.onclick=()=>{ session?.clearInput(); dialog.showModal(); };
$('close-controls').onclick=()=>dialog.close();
dialog.addEventListener('click',event=>{ if (event.target===dialog) dialog.close(); });

const minimap=$('minimap').getContext('2d');
let mapCache=null,flightMapCache=null,mapScale,mapX,mapZ,lastMap=-Infinity,guidance=null,directions=null;
function prepareMinimap(course) {
  waypoint=null;
  guidance=course.openWorld?makeGuidance(course.data):null;directions=null;
  cityMap.reset();
  lastMap=-Infinity;
  if(course.openWorld) {
    activeCity=course.data;
    midtown=activeCity.meta.spawns.find(point=>point.name==='Midtown');
    const image=new Image();
    flightMapCache=null;
    image.onload=()=>{
      if(mapCache!==image)return;
      const copy=document.createElement('canvas');
      copy.height=960;copy.width=Math.round(960*image.naturalWidth/image.naturalHeight);
      copy.getContext('2d').drawImage(image,0,0,copy.width,copy.height);
      flightMapCache=copy;
    };
    mapCache=image;
    if(course.data.image)image.src=course.data.image;
    return;
  }
  activeCity=null;
  midtown=null;
  const xs=course.samples.map(p=>p.x),zs=course.samples.map(p=>p.z);
  const minX=Math.min(...xs),minZ=Math.min(...zs),maxX=Math.max(...xs),maxZ=Math.max(...zs);
  mapScale=Math.min(193/(maxX-minX),145/(maxZ-minZ));
  mapX=120+(minX+maxX)*mapScale/2;
  mapZ=92+(maxZ+minZ)*mapScale/2;
  mapCache=document.createElement('canvas');
  mapCache.width=240; mapCache.height=184;
  const ctx=mapCache.getContext('2d');
  ctx.beginPath();
  course.samples.filter((_,i)=>i%4===0).forEach(p=>ctx.lineTo(mapX-p.x*mapScale,mapZ-p.z*mapScale));
  ctx.closePath();
  ctx.strokeStyle='#11141a';
  ctx.lineWidth=12;
  ctx.stroke();
  ctx.strokeStyle='#abb1ba';
  ctx.lineWidth=4;
  ctx.stroke();
  const start=course.sample(25);
  ctx.fillStyle='#f1f1f4';
  ctx.fillRect(mapX-start.x*mapScale-4,mapZ-start.z*mapScale-4,8,8);
}
function drawGpsRoads(ctx,race,route){
  if(!activeCity||race.flying||race.boat)return false;
  const width=ctx.canvas.width,height=ctx.canvas.height;
  const scale=clamp(1.28-race.speed*.013,.67,1.28);
  const toX=p=>width/2+(p.x-race.x)*scale,toY=p=>height/2+(p.z-race.z)*scale;
  const roads=roadsInView(activeCity,race.x,race.z,width*.58/scale);
  if(!roads.length)return false;
  ctx.fillStyle='#14242e';ctx.fillRect(0,0,width,height);
  ctx.beginPath();
  for(const [a,b] of roads){ctx.moveTo(toX(a),toY(a));ctx.lineTo(toX(b),toY(b));}
  ctx.lineCap='round';ctx.strokeStyle='#29434f';ctx.lineWidth=12;ctx.stroke();
  ctx.strokeStyle='#57737e';ctx.lineWidth=4;ctx.stroke();
  if(route?.points?.length>1){
    ctx.beginPath();route.points.forEach(p=>ctx.lineTo(toX(p),toY(p)));
    ctx.strokeStyle='#1d394b';ctx.lineWidth=14;ctx.stroke();
    ctx.strokeStyle='#7ee7d8';ctx.lineWidth=8;ctx.stroke();
  }
  ctx.fillStyle='#c4d8dd';ctx.font='bold 20px system-ui';ctx.fillText('N',17,30);
  ctx.save();ctx.translate(width/2,height/2);ctx.rotate(Math.PI-race.yaw);ctx.scale(1.65,1.65);drawMapArrow(ctx);ctx.restore();
  return true;
}

function drawMinimap(race,now) {
  if (now-lastMap<(race.flying?115:45)) return;
  lastMap=now;
  minimap.clearRect(0,0,240,184);
  if(activeCity){
    const meta=activeCity.meta;
    const target=waypoint??(race.flying?midtown:null);
    const targetDistance=target?Math.hypot(race.x-target.x,race.z-target.z):0;
    const scale=race.flying?105/Math.max(1200,race.altitude*2.1,Math.min(13500,targetDistance)):
      clamp(.88-race.speed*.009,.37,.88);
    const map=race.flying&&flightMapCache?flightMapCache:mapCache;
    const width=map.naturalWidth??map.width,height=map.naturalHeight??map.height;
    const sx=(race.x-meta.minX)/meta.width*width;
    const sy=(race.z-meta.minZ)/meta.depth*height;
    const sw=240/scale*width/meta.width;
    const sh=184/scale*height/meta.depth;
    minimap.fillStyle='#101a24';minimap.fillRect(0,0,240,184);
    if(activeCity.live){
      // Draw coarse z=10 tiles first as continuous base, then crisp z=15 satellite imagery on top (never blank!)
      for(const targetZ of [10,15]){
        for(const tile of activeCity.images.values()){
          if(tile.z!==targetZ||!tile.texture?.image)continue;
          const sx=120+(tile.ox-race.x)*scale,sy=92+(tile.oz-race.z)*scale,s=tile.size*scale;
          if(sx+s<0||sx>240||sy+s<0||sy>184)continue;
          minimap.save();minimap.translate(sx,sy+s);minimap.scale(1,-1);
          minimap.drawImage(tile.texture.image,0,0,s,s);minimap.restore();
        }
      }
      // Crisp vector overlay: water, buildings, and road hierarchy directly from streamed chunks
      minimap.save();
      const viewHalf=145/Math.max(scale,.05);
      for(const c of activeCity.chunks.values()){
        if(!c.features)continue;
        if(race.x<c.ox-viewHalf||race.x>c.ox+c.size+viewHalf||race.z<c.oz-viewHalf||race.z>c.oz+c.size+viewHalf)continue;
        const ox=c.ox-race.x,oz=c.oz-race.z;
        // Vector water bodies
        if(c.features.minimapWater?.length){
          minimap.fillStyle='rgba(26, 98, 148, 0.72)';
          minimap.strokeStyle='rgba(92, 178, 224, 0.55)';
          minimap.lineWidth=1;
          for(const ring of c.features.minimapWater){
            minimap.beginPath();
            ring.forEach(([x,z],i)=>{const mx=120+(ox+x)*scale,my=92+(oz+z)*scale;i?minimap.lineTo(mx,my):minimap.moveTo(mx,my);});
            minimap.closePath();minimap.fill();minimap.stroke();
          }
        }
        // Raster ESA WorldCover lake water fallback (Minnesota lakes!)
        if(c.features.rasterWaterCells&&!c.features.minimapWater?.length){
          const cellPx=Math.max(1.5,(c.size/96)*scale);
          minimap.fillStyle='rgba(26, 102, 152, 0.65)';
          for(let j=0;j<96;j+=2)for(let i=0;i<96;i+=2){
            if(!c.features.rasterWaterCells[j*96+i])continue;
            const mx=120+(ox+(i/96)*c.size)*scale,my=92+(oz+(j/96)*c.size)*scale;
            if(mx>-6&&mx<246&&my>-6&&my<190)minimap.fillRect(mx,my,cellPx*2.1,cellPx*2.1);
          }
        }
        // Building footprints
        if(scale>0.32&&c.features.minimapBuildings?.length){
          minimap.fillStyle='rgba(220, 228, 238, 0.28)';
          for(const ring of c.features.minimapBuildings){
            minimap.beginPath();
            ring.forEach(([x,z],i)=>{const mx=120+(ox+x)*scale,my=92+(oz+z)*scale;i?minimap.lineTo(mx,my):minimap.moveTo(mx,my);});
            minimap.closePath();minimap.fill();
          }
        }
        // Road network with casing (highways in gold, arterials bright, local streets crisp grey)
        if(c.features.minimapRoads?.length){
          minimap.lineCap='round';minimap.lineJoin='round';
          for(const pass of [0,1]){
            for(const r of c.features.minimapRoads){
              if(r.points.length<2)continue;
              minimap.beginPath();
              r.points.forEach(([x,z],i)=>{const mx=120+(ox+x)*scale,my=92+(oz+z)*scale;i?minimap.lineTo(mx,my):minimap.moveTo(mx,my);});
              const baseW=r.tier===2?4.2:r.tier===1?3.0:1.9;
              minimap.lineWidth=pass===0?baseW+2:baseW;
              minimap.strokeStyle=pass===0?'rgba(10,14,20,0.82)':r.tier===2?'#f0bd45':r.tier===1?'#e2e8f0':'#a8b5c4';
              minimap.stroke();
            }
          }
        }
      }
      minimap.restore();
    }else if(mapCache.complete&&mapCache.naturalWidth)minimap.drawImage(map,sx-sw/2,sy-sh/2,sw,sh,0,0,240,184);
    if(race.flying){
      minimap.save();
      minimap.lineWidth=1.4;
      for(const airport of meta.airports??[])for(const runway of airport.runways){
        const selected=sameRunway(runway,race.runway);
        minimap.strokeStyle=selected?'#8de1cc':'#a3b1c4';
        minimap.beginPath();
        minimap.moveTo(120+(runway.a[0]-race.x)*scale,92+(runway.a[1]-race.z)*scale);
        minimap.lineTo(120+(runway.b[0]-race.x)*scale,92+(runway.b[1]-race.z)*scale);
        minimap.stroke();
      }
      minimap.restore();
    }
    if(!race.flying&&directions?.points?.length>1){
      minimap.beginPath();
      for(const p of directions.points)minimap.lineTo(120+(p.x-race.x)*scale,92+(p.z-race.z)*scale);
      minimap.strokeStyle='#10243e';minimap.lineWidth=7;minimap.stroke();
      minimap.strokeStyle='#62c9ff';minimap.lineWidth=3.4;minimap.stroke();
    }else if(target&&targetDistance>24){
      const edge=mapEdgePoint((target.x-race.x)*scale,(target.z-race.z)*scale,107,78);
      const x=120+edge.x,y=92+edge.y;
      minimap.save();
      minimap.beginPath();minimap.moveTo(120,92);minimap.lineTo(x,y);
      minimap.setLineDash([5,5]);minimap.strokeStyle='#f6c18b';minimap.globalAlpha=.8;minimap.lineWidth=1.4;minimap.stroke();
      minimap.restore();
      minimap.fillStyle='#ffd2a1';
      minimap.beginPath();minimap.moveTo(x,y-5);minimap.lineTo(x+5,y);minimap.lineTo(x,y+5);minimap.lineTo(x-5,y);
      minimap.closePath();minimap.fill();
    }
    // Online multiplayer peer markers on minimap!
    const peers=session?.getPeers?.()??[];
    for(const peer of peers){
      const px=120+(peer.x-race.x)*scale,py=92+(peer.z-race.z)*scale;
      const inView=px>6&&px<234&&py>6&&py<178;
      const clamped=inView?{x:px,y:py}:(()=>{const e=mapEdgePoint(px-120,py-92,110,82);return {x:120+e.x,y:92+e.y};})();
      minimap.beginPath();minimap.arc(clamped.x,clamped.y,inView?4.2:3.2,0,Math.PI*2);
      minimap.fillStyle='#34d399';minimap.fill();
      minimap.strokeStyle='#081018';minimap.lineWidth=1.5;minimap.stroke();
    }
    // Crisp compass badge + dynamic scale bar
    minimap.fillStyle='rgba(8,12,18,0.78)';minimap.fillRect(6,6,18,18);
    minimap.fillStyle='#e54d33';minimap.font='bold 11px system-ui,sans-serif';minimap.fillText('N',11,19);
    const barMeters=scale>0.65?50:scale>0.3?100:250;
    const barPx=Math.round(barMeters*scale);
    minimap.fillStyle='rgba(8,12,18,0.74)';minimap.fillRect(232-barPx-10,164,barPx+10,15);
    minimap.fillStyle='#dce5ee';minimap.fillRect(232-barPx-5,174,barPx,2);
    minimap.font='600 9px system-ui,sans-serif';minimap.fillText(barMeters+'m',232-barPx-4,172);
    // Player heading cone + directional GT chevron
    minimap.save();
    minimap.translate(120,92);
    minimap.rotate(Math.PI-race.yaw);
    minimap.beginPath();minimap.moveTo(0,0);minimap.arc(0,0,24,-Math.PI*.68,-Math.PI*.32);minimap.closePath();
    minimap.fillStyle='rgba(229, 77, 51, 0.22)';minimap.fill();
    drawMapArrow(minimap);
    minimap.restore();
    return;
  }
  minimap.drawImage(mapCache,0,0);
  minimap.save();
  minimap.translate(mapX-race.x*mapScale,mapZ-race.z*mapScale);
  minimap.rotate(-race.yaw);
  drawMapArrow(minimap);
  minimap.restore();
}

function drawMapArrow(ctx) {
  ctx.beginPath();
  ctx.moveTo(0,-10);ctx.lineTo(6,6);ctx.lineTo(0,3);ctx.lineTo(-6,6);ctx.closePath();
  ctx.fillStyle='#ff654f';ctx.fill();
}

function updateHud(race) {
  const music=session?.music,playing=music?.nowPlaying;
  $('music-play').hidden=!music?.hasMusic;
  const playLabel=playing&&!playing.paused&&!playing.error?'Pause music':'Play My Music';
  if($('music-play').textContent!==playLabel)$('music-play').textContent=playLabel;
  if($('music-track').textContent!==(playing?.title??''))$('music-track').textContent=playing?.title??'';
  const stars=$('wanted-stars');
  stars.hidden=!race.wanted;
  if(race.wanted){
    stars.textContent='★'.repeat(race.wanted)+'☆'.repeat((race.wantedLimit??5)-race.wanted);
    stars.setAttribute('aria-label',`Wanted level ${race.wanted} of ${race.wantedLimit??5}`);
  }
  lastRace=race;
  const units=preferences.units==='mph';
  const flying=!!race.flying,boating=!!race.boat;
  $("boat-keys").hidden=!boating;
  $("boat-controls").hidden=!boating;
  const deck=$("destroyer-keypad");deck.hidden=race.displayMount==null;
  if(!deck.hidden){
    const a=race.displayAngles,out=$("destroyer-mount-position");
    const line=(race.displayMount===0?"Bow":"Aft")+" turret · "+Math.round(a.azimuth*180/Math.PI)+"° / "+Math.round(a.tilt*180/Math.PI)+"°";
    if(out.value!==line)out.value=line;
  }
  $("boat-garage-button").disabled=!race.dock;
  directions=boating?null:guidance?.update(race,performance.now())??null;
  $('speed').textContent=String(Math.round(flying?race.indicated*3600/1852:race.speed*(boating?3600/1852:units?toMph:3.6))).padStart(3,'0');
  $('speed-unit').textContent=flying?'KIAS':boating?'KN':units?'MPH':'KM/H';
  $('gear-label').textContent=flying?'LANDING GEAR':boating?'PROPULSION':'GEAR';
  $('gear').textContent=flying?(race.gearExtension>.96&&race.gearDown?'DOWN':race.gearExtension<.04&&!race.gearDown?'UP':'TRANSIT'):boating?(race.parked?'⚓':race.gear<0?'R':'D'):race.parked?'P':race.gear<0?'R':race.gear;
  $('hud-mode').textContent=flying?race.plane.name:boating?race.boatName:activeCity?'Open world':activeTrial?'Time trial':'Free drive';
  const gauges=document.querySelector('.gauges');
  gauges.classList.toggle('flight-panel',flying);
  gauges.classList.toggle('cockpit-instruments',boating?race.boatCabin:race.camera===1);
  $('flight-instruments').hidden=!flying;
  $('flight-speed-band').hidden=!flying;
  $('autoland-controls').hidden=!flying||!race.availableAutoland;
  $('autoland-switch').disabled=!!(race.flying&&!race.airborne&&!race.autoland);
  $('autoland-switch').textContent=race.autoland?'Cancel autoland':'Autoland (I)';
  $('autoland-status').textContent=race.autoland?race.autoland.phase+' · '+race.autoland.airport+' '+race.autoland.runway:'';
  $('autoland-airport').disabled=!!race.autoland;
  $('aircraft-picker').hidden=flying||!race.canFly;
  $('aircraft-choice').disabled=!!race.boarding;
  if(flying){
    const heading=(Math.round(Math.atan2(Math.sin(race.yaw),-Math.cos(race.yaw))*180/Math.PI)+360)%360;
    const climb=Math.round(race.vertical*196.85/10)*10;
    $('flight-heading').textContent=`HDG ${String(heading).padStart(3,'0')}°`;
    $('flight-vspeed').textContent=`${climb>0?'+':''}${climb} ft/min`;
    const target=flapAngles[race.flapNotch];
    $('flight-flaps').textContent=Math.abs(race.flaps-target)<.6?`FLAPS ${target}°`:`FLAPS ${Math.round(race.flaps)}° → ${target}°`;
    $('attitude-disc').style.transform=`rotate(${-race.bank}rad)`;
    $('attitude-horizon').style.transform=`translateY(${clamp(race.pitch*64,-23,23)}px)`;
    const cap=Math.min(race.plane.max,flapLimits[race.flapNotch],race.gearDown?132:Infinity);
    $('flight-speed-band').style.setProperty('--ias',`${clamp(race.indicated/cap,0,1)*100}%`);
    $('flight-speed-detail').textContent=`GS ${Math.round(race.speed*1.944)} kt · ${race.indicated>cap?'OVERSPEED':`Limit ${Math.round(cap*1.944)} kt`}`;
  }
  $('flight-keys').hidden=!race.flying;
  $('mouse-flight-label').textContent=race.mouseFlight?'Mouse flight on · click to turn off':'Click to fly with mouse';
  document.querySelector('.in-game-keys').hidden=flying||boating;
  $('park-brake').hidden=flying||boating;
  $('flight-switch').hidden=!race.canFly;
  $('flight-switch').disabled=!!race.boarding;
  $('flight-switch').textContent=race.flying?'Return to car (G)':race.boarding?'Loading aircraft…':race.flyover?'Scenic flight (G)':'Fly the airliner (G)';
  $('park-brake').setAttribute('aria-pressed',String(race.parked));
  $('park-brake').textContent=race.parked?'Release parking brake':'Set parking brake';
  $('rpm-fill').style.transform=`scaleX(${Math.min(1,race.rpm)})`;
  $('pedal-throttle').style.transform=`scaleX(${race.throttle})`;
  $('pedal-brake').style.transform=`scaleX(${race.brake})`;
  $('fuel-level').textContent=boating?(race.parked?'At anchor':'Under way'):race.flying?`ALT ${Math.round(race.altitude*3.28084)} ft`:`${(race.fuelAmount??0).toFixed(1)} ${race.fuelUnit??'gal'}`;
  $('trip-economy').hidden=flying||boating;
  $('trip-economy').textContent=flying||boating?'':`${race.efficiency==null?'–':race.efficiency.toFixed(1)} ${race.rateUnit??'MPG'} · ${Math.round(race.engineRPM??0)} RPM`;
  $('damage-level').textContent=race.condition??(race.damage>.20?'Impact damage':'Normal');
  const driver=race.driverAssist,assistStatus=$('assist-status');
  assistStatus.hidden=!driver;
  if(driver){
    const warnings=[driver.left?'◀ BSM':'',driver.aeb==='Braking'?'AEB BRAKING':'',driver.route?'AUTO · '+driver.cruise.toUpperCase():driver.cruise!=='Off'?'ACC '+driver.cruise.toUpperCase():'',driver.lane==='Holding'?'LANE KEEP':'',driver.right?'BSM ▶':''].filter(Boolean);
    if(assistStatus.textContent!==warnings.join(' · '))assistStatus.textContent=warnings.join(' · ');
    assistStatus.dataset.warning=String(driver.left||driver.right||driver.aeb==='Braking');
  }
  $('vignette').style.setProperty('--impact',String(clamp(race.hit*.73,0,.58)));
  $('hud-weather').textContent=race.weather;
  $('hud-camera').textContent=race.flying?['Chase','Flight deck','Wing','City overview'][race.camera]:boating?(race.boatCabin?'Helm':'Chase'):cameraNames[race.camera];
  $('hud-notice').textContent=race.notice;
  $('signal-left').classList.toggle('lit',race.signal===-1||race.signal===2);
  $('signal-right').classList.toggle('lit',race.signal===1||race.signal===2);
  $('signal-hazards').classList.toggle('lit',race.signal===2);
  for(const id of ['signal-left','signal-hazards','signal-right'])$(id).disabled=flying||boating;
  $('vignette').style.setProperty('--flood',String(clamp((race.water??0)*.61,0,.61)));
  $('lap-label').textContent=activeTrial?`Lap ${race.lap}`:'Session';
  $('lap-time').textContent=formatTime(race.time);
  if(activeCity){
    const target=waypoint??(flying?midtown:null);
    if(directions){
      const divisor=units?metersPerMile:1000;
      $('best-time').textContent=`${directions.maneuver} · ${(directions.meters/divisor).toFixed(2)} ${units?'mi':'km'} to ${directions.label}`;
    }else if(target){
      const heading=String(mapBearing(race,target)).padStart(3,'0');
      const distance=Math.hypot(target.x-race.x,target.z-race.z);
      const divisor=flying?1852:units?1609.344:1000;
      $('best-time').textContent=`${target.name} · ${(distance/divisor).toFixed(1)} ${flying?'NM':units?'mi':'km'} · ${heading}°`;
    }else $('best-time').textContent=`${race.district} · ${(race.travel/(units?1609.344:1000)).toFixed(1)} ${units?'mi':'km'}`;
  }
  $('fps').textContent=race.fps?`${race.fps} FPS${race.renderHeight?` · ${race.renderHeight}p`:''}`:'';
  $('countdown').textContent=race.countdown;
  drawMinimap(race,performance.now());
  infotainment.render(race,directions,music);
  window.__apexTelemetry={x:race.x,z:race.z,speed:race.speed,yaw:race.yaw,camera:race.camera,district:race.district,fps:race.fps,notice:race.notice,water:race.water,damage:race.damage};
}

document.body.dataset.state='title';
function setPause(value) {
  if (!session) return;
  session.setPause(value);
  if(value)infotainment.toggle(false);
  $('paused').hidden=!value;
  document.body.dataset.state=value?'paused':'playing';
  if (value) $('resume').focus();
  else $('pause').blur();
}
function leaveGame() {
  loadId++;
  session?.dispose();
  session=null;
  window.__gtSession=null;
  infotainment.toggle(false);
  if($('mp-panel'))$('mp-panel').hidden=true;
  if($('hud-rd-popover'))$('hud-rd-popover').hidden=true;
  activeCity=null;lastRace=null;
  if(mapDialog.open)mapDialog.close();
  $('game').hidden=true;
  $('hud').hidden=true;
  $('paused').hidden=true;
  $('loading').hidden=true;
  $('countdown').textContent='';
  $('menu').hidden=false;
  document.body.dataset.state='title';
  if (tab==='garage') go('garage');
  else $('drive').querySelector('.start').focus({preventScroll:true});
}

function appendChatEntry(msg){
  const log=$('mp-chat-log');
  if(!log||!msg)return;
  const row=document.createElement('div');
  row.className='mp-chat-line';
  const time=document.createElement('span');
  time.className='mp-chat-time';
  const d=new Date(msg.ts||Date.now());
  time.textContent=String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
  const author=document.createElement('span');
  author.className='mp-chat-name';
  author.textContent=(msg.name||'Driver')+':';
  const body=document.createElement('span');
  // Strictly safe textContent binding (XSS-proof while keeping chat 100% unmoderated!)
  body.textContent=msg.text||'';
  row.append(time,author,body);
  log.append(row);
  while(log.children.length>80)log.firstChild.remove();
  log.scrollTop=log.scrollHeight;
}

function renderMultiplayerPeers(peers,count){
  if($('mp-count'))$('mp-count').textContent=String(Math.max(1,count||1));
  const box=$('mp-peers');
  if(!box)return;
  box.replaceChildren();
  if(!peers.length){
    const empty=document.createElement('span');
    empty.className='mp-peer-empty';
    empty.textContent='Open lobby active · waiting for other drivers in this world';
    box.append(empty);
    return;
  }
  for(const peer of peers){
    const btn=document.createElement('button');
    btn.type='button';
    btn.className='mp-peer-btn';
    btn.title='Teleport next to '+(peer.name||'Driver');
    const dot=document.createElement('i');
    dot.style.background=peer.paint||'#34d399';
    const label=document.createElement('span');
    label.textContent=peer.name||'Driver';
    btn.append(dot,label);
    btn.onclick=async()=>{
      if(!session||!activeCity)return;
      const target={x:peer.x+6,z:peer.z+6,heading:0,name:peer.name||'Online driver',livePoint:!!activeCity.live};
      try{await session.respawn(target);toast('Joined '+(peer.name||'driver'));}
      catch{toast('Could not teleport to driver');}
    };
    box.append(btn);
  }
}

function setMultiplayerStatus(status,count){
  if($('mp-dot'))$('mp-dot').dataset.state=status;
  if($('mp-status-dot'))$('mp-status-dot').dataset.state=status;
  if(count&&$('mp-count'))$('mp-count').textContent=String(count);
}

if($('mp-callsign')){
  $('mp-callsign').value=preferences.playerName;
  $('mp-callsign').addEventListener('change',()=>{
    const clean=$('mp-callsign').value.trim().slice(0,24)||defaults.playerName;
    $('mp-callsign').value=clean;
    preferences.playerName=clean;
    persist();
    session?.setPlayerName(clean);
  });
}
if($('mp-toggle')&&$('mp-panel')){
  $('mp-toggle').onclick=()=>{
    const open=$('mp-panel').hidden;
    $('mp-panel').hidden=!open;
    $('mp-toggle').setAttribute('aria-expanded',String(open));
    if(open)$('mp-chat-input')?.focus();
  };
}
if($('mp-close')&&$('mp-panel')){
  $('mp-close').onclick=()=>{
    $('mp-panel').hidden=true;
    $('mp-toggle')?.setAttribute('aria-expanded','false');
    $('world').querySelector('canvas')?.focus();
  };
}
if($('mp-chat-form')&&$('mp-chat-input')){
  $('mp-chat-form').onsubmit=(e)=>{
    e.preventDefault();
    const input=$('mp-chat-input');
    const text=input.value.trim();
    if(!text){$('world').querySelector('canvas')?.focus();return;}
    if(session?.sendChat(text)){input.value='';}
    else toast('Connecting to multiplayer lobby…');
  };
  $('mp-chat-input').addEventListener('keydown',(e)=>{
    if(e.key==='Escape'){
      e.preventDefault();e.stopPropagation();
      $('mp-chat-input').blur();
      $('world').querySelector('canvas')?.focus();
    }
  });
}
async function start() {
  if (!$('game').hidden) return;
  const id=++loadId;
  const chosen=preferences.track==='japan'?activeJapan():locations.find(place=>place.id===preferences.track);
  const isJapan=preferences.track==='japan',city=chosen===manhattan||isJapan||chosen===usa;
  activeTrial=!city&&preferences.mode==='trial';
  const car=currentCar();
  const tuneKey=[car.tune.tyres,car.tune.gearbox,car.tune.chassis];
  if(car.tune.steering!=='road'||car.tune.brakes!=='balanced')tuneKey.push(car.tune.steering,car.tune.brakes);
  const bestKey=[car.id,chosen.id,preferences.weather,...(tuneKey.join('/')==='street/standard/road'?[]:tuneKey)].join('/');
  $('hud-mode').textContent=city?'Open world':activeTrial?'Time trial':'Free drive';
  $('hud-track').textContent=chosen.name;
  $('pause-label').textContent=chosen.name+' · '+car.name;
  $('loading-title').textContent=chosen.name;
  $('loading-note').textContent=city?`Loading ${chosen.name} streets, terrain and your car.`:'Preparing terrain, weather and car.';
  $('cancel-load').textContent='Back to menu';
  document.querySelector('.loading-line').classList.remove('failed');
  showroom?.setActive(false);
  $('game').hidden=false;
  $('loading').hidden=false;
  $('menu').hidden=true;
  document.body.dataset.state='loading';
  reportSessionLoad('engine');
  $('best-time').textContent=activeTrial?`Best ${formatTime(bests[bestKey])}`:'';
  $('map-button').disabled=!city;
  $('map-button').setAttribute('aria-label','Open '+chosen.name+' map');
  $('flight-switch').title=isJapan?'G to start or leave a scenic flight':'G to board normally · Shift+G for unauthorized boarding';
  $('map-key').hidden=$('pause-map').hidden=!city;
  let audio;
  try {
    audio=makeAudio(Number(preferences.volume)/100,audioMix(preferences));
    audio.setShuffle(preferences.shuffle==='on');
    audio.wake();
    const [{makeSession}]=await Promise.all([import('./sim.js?v=41'),nextFrame().then(nextFrame)]);
    if (id!==loadId){audio.dispose();return;}
    reportSessionLoad('world');
    let course;
    if(city){
      const {loadCityData,cityCourse}=await import('./manhattan.js?v=38');
      const usaStart=usaDestinations[Number(preferences.usaSpawn)||0]??usaDestinations[0];
      const data=chosen===usa?liveData(usaStart):isJapan?await (await import('./sapporo.js?v=27')).loadJapan(chosen.id):await loadCityData();
      course=cityCourse(data,data.live?100:isJapan?preferences.sapporoSpawn:preferences.spawn);
      if(garageReturn?.track===chosen.id){course.spawn(garageReturn);garageReturn=null;}
    } else course=courses.get(chosen.id);
    if(id!==loadId){audio.dispose();return;}
    reportSessionLoad('vehicle');
    prepareMinimap(course);
    const created=await makeSession({
      host:$('world'),course,car,audio,options:{...preferences,refreshHint},updateHud,readNavigation:()=>directions,
      multiplayerHooks:{
        onStatus:(st,cnt)=>setMultiplayerStatus(st,cnt),
        onPlayers:(peers,cnt)=>renderMultiplayerPeers(peers,cnt),
        onChatHistory:(list)=>{
          const log=$('mp-chat-log');if(!log)return;
          log.replaceChildren();
          if(!list.length){
            const sys=document.createElement('div');sys.className='mp-chat-sys';
            sys.textContent='Connected to live '+chosen.name+' room. Press Enter to chat.';
            log.append(sys);
          }else for(const m of list)appendChatEntry(m);
        },
        onChatMessage:(msg)=>appendChatEntry(msg),
      },
      reportLoad:stage=>{if(id===loadId)reportSessionLoad(stage);},
      requestPause:()=>{if (!dialog.open&&!mapDialog.open&&session) setPause($('paused').hidden);},
      requestMap:openMap,requestConsole:()=>infotainment.toggle(),consoleControl(action){
        if(action==='open')infotainment.toggle(true);
        else if(action==='map')openMap();
        else if(action==='play')audio.toggleMusic();
        else if(action==='next'||action==='prev')audio.skipTrack(action==='next'?1:-1);
        else if(action==='shuffle'){preferences.shuffle=audio.shuffle?'off':'on';audio.setShuffle(preferences.shuffle==='on');persist();}
        else infotainment.choose(action);
      },readConsole:()=>infotainment.page,readMinimap:()=>$('minimap'),isDialogOpen:()=>dialog.open||$('live-atlas').open||$('gfx-command').open||mapDialog.open||boatDialog.open||$('controller-options')?.open,
      requestBoatGarage(dock){
        if(!session||boatDialog.open)return;
        selectedDock=dock;$("boat-garage-title").textContent=dock.name;
        $("boat-model").value=localStorage.getItem("apex-boat")??boats[0].id;
        describeBoat(true);$("boat-paint").value=localStorage.getItem("apex-boat-paint")??$("boat-paint").value;
        session.setPause(true);boatDialog.showModal();
      },
      requestGarage(garage){
        garageReturn={...garage,track:chosen.id};
        leaveGame();
        go('garage');
        toast('Change your car or tune, then select Drive to leave this garage.');
      },
      bestLap(time) {
        if (!Number.isFinite(bests[bestKey])||time<bests[bestKey]) {
          bests[bestKey]=time;
          save('apex-weather-bests',bests);
          $('best-time').textContent=`Best ${formatTime(time)}`;
        }
      },
      lost() {
        leaveGame();
        toast('The graphics context closed. Try Balanced quality and start a new session.');
      },
    });
    if(id!==loadId){created.dispose();return;}
    session=created;
    window.__gtSession={
      session:created,
      data:activeCity,
      async travelGPS(lat,lon,name='GPS'){
        if(!activeCity?.live)return;
        const {mercator}=await import('./world-sources.js');
        const m=mercator(lat,lon);
        const pt={...activeCity.local(m.u,m.v),heading:0,name,livePoint:true};
        await created.respawn(pt);
      },
      setRenderDistance(v){syncRenderDistanceUI(v);persist();created.setGraphics({...preferences,refreshHint});},
    };
    if($('mp-room-badge'))$('mp-room-badge').textContent=chosen.id.toUpperCase();
    audio.setTracks(libraryTracks);
    session.selectAircraft($('aircraft-choice').value);
    $('loading').hidden=true;
    $('hud').hidden=false;
    document.body.dataset.state='playing';
    $('world').querySelector('canvas').focus();
  } catch (error) {
    audio?.dispose();
    if(id!==loadId)return;
    console.error('Could not start driving session',error);
    $('loading-title').textContent='Could not start';
    $('loading-note').textContent='Use a desktop browser with WebGL 2 and hardware acceleration. Try Balanced quality if your graphics device is under load.';
    document.querySelector('.loading-line').classList.add('failed');
    reportSessionLoad('failed');
    if (/asset returned|map data|elevation or road tiles|failed to fetch|networkerror|loading chunk/i.test(error?.message ?? '')) {
      $('loading-note').textContent='The map or game files could not finish loading. Check your connection, then try again or choose another map.';
    }
  }
}

function openMap() {
  if(!session||!activeCity||mapDialog.open||$('live-atlas').open)return;
  if(activeCity.live){
    const current=session,wasPaused=!$('paused').hidden;
    current.setPause(true);
    openAtlas(activeCity,lastRace,{
      move:p=>current.respawn(p),
      waypoint:p=>{waypoint=p;guidance?.reset(p);lastMap=-Infinity;},
      getPeers:()=>current.getPeers?.()??[],
      close:()=>{if(session===current&&!wasPaused)current.setPause(false);}
    });return;
  }
  const activeSession=session;
  $('map-title').textContent=activeCity.spec?.name??manhattan.name;
  $('japan-travel').hidden=preferences.track!=='japan';
  $('travel-city').value=preferences.japanRegion;
  returnToPause=!$('paused').hidden;
  session.setPause(true);
  cityMap.open({
    data:activeCity,race:lastRace,units:preferences.units,waypoint,stations:session.stations,docks:session.docks,
    previewRoute:point=>lastRace?.flying||lastRace?.boat||point.marina?null:findRoadRoute(activeCity,lastRace,point),
    setWaypoint(point){waypoint=point;guidance?.reset(point);lastMap=-Infinity;},
    async moveCar(point){
      if(session!==activeSession)return false;
      await activeSession.respawn(point);
      return session===activeSession;
    },
  });
}
$('travel-city-button').onclick=()=>{
  const region=$('travel-city').value;
  if(region===preferences.japanRegion)return;
  leaveGame();
  preferences.japanRegion=region;preferences.sapporoSpawn='5';
  refreshJapan();selectTrack('japan');start();
};
$('map-button').onclick=openMap;
$('aircraft-choice').onchange=()=>session?.selectAircraft($('aircraft-choice').value);
$('autoland-airport').value=preferences.landingAirport;
$('autoland-airport').onchange=()=>{preferences.landingAirport=$('autoland-airport').value;persist();session?.selectLandingAirport(preferences.landingAirport);};
$('autoland-switch').onclick=()=>{session?.toggleAutoland($('autoland-airport').value);$('world').querySelector('canvas')?.focus();};
$('flight-switch').onclick=()=>{session?.selectAircraft($('aircraft-choice').value);session?.toggleFlight();$('world').querySelector('canvas')?.focus();};
$('flight-switch').title='G to board normally · Shift+G for unauthorized boarding';
for(const [id,side] of [['signal-left',-1],['signal-hazards',2],['signal-right',1]]){
  $(id).onclick=()=>{session?.toggleSignal(side);$('world').querySelector('canvas')?.focus();};
}
$('music-play').onclick=()=>{session?.music.toggleMusic();$('world').querySelector('canvas')?.focus();};
$('park-brake').onclick=()=>{session?.togglePark();$('world').querySelector('canvas')?.focus();};
$('pause-map').onclick=openMap;
mapDialog.addEventListener('close',()=>{
  if(!session||returnToPause||!$('paused').hidden)return;
  if(document.hidden){setPause(true);return;}
  session.setPause(false);
  $('world').querySelector('canvas')?.focus();
});
for (const btn of document.querySelectorAll('.start')) btn.onclick=start;
controllerMenus(() => document.querySelector('dialog[open]') ??
  (!$('menu').hidden?$('menu'):!$('paused').hidden?$('paused'):!$('loading').hidden?$('loading'):null),
  connected=>document.documentElement.toggleAttribute('data-controller',connected));
$('cancel-load').onclick=leaveGame;
$('leave').onclick=leaveGame;
$('pause').onclick=()=>setPause(true);
$('resume').onclick=()=>setPause(false);
$('restart').onclick=()=>{session?.restart();setPause(false);};
window.addEventListener('keydown',event=>{
  if (!session||document.querySelector('dialog[open]')||event.code!=='Escape'||event.repeat) return;
  event.preventDefault();
  setPause($('paused').hidden);
});
document.addEventListener('visibilitychange',()=>{ if (document.hidden&&session) setPause(true); });

function toggleCinema(){const e=$('ultraFx');e.value=e.value==='on'?'off':'on';e.dispatchEvent(new Event('input'));}
window.addEventListener('keydown',event=>{
  if(event.repeat||event.target.matches?.('input,textarea,select'))return;
  if(event.code==='F10'){event.preventDefault();toggleCinema();}
  else if(event.key==='Enter'&&session&&$('paused').hidden&&!document.querySelector('dialog[open]')){
    event.preventDefault();
    if($('mp-panel')){$('mp-panel').hidden=false;$('mp-toggle')?.setAttribute('aria-expanded','true');$('mp-chat-input')?.focus();}
  }
  else if(event.key==='/'&&!document.querySelector('dialog[open]')){event.preventDefault();const d=$('gfx-command');d.showModal();d.querySelector('input').value='/';d.querySelector('input').focus();}
});
$('gfx-command').querySelector('form').onsubmit=e=>{const input=e.currentTarget.querySelector('input');if(input.value.trim().toLowerCase()==='/gfx 10x')toggleCinema();};

const launchParams=new URLSearchParams(location.search);
if(launchParams.size){
  const mapParam=launchParams.get('map');
  if(mapParam&&choices.track.includes(mapParam))selectTrack(mapParam);
  for(const key of ['usaSpawn','spawn','camera','daylight','weather','quality','traffic','car']){
    const val=launchParams.get(key);
    if(!val)continue;
    if(key==='car'){const found=cars.find(c=>c.id===val);if(found)selectCar(found);}
    else if(choices[key]?.includes(val)){
      preferences[key]=val;
      const el=$(key);if(el)el.value=val;
    }
  }
  if(launchParams.get('autostart')==='1')queueMicrotask(()=>start());
}
