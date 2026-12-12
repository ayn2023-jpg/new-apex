// All tile addressing in this module is XYZ (north-origin).
const usgs = name => 'https://basemap.nationalmap.gov/arcgis/rest/services/'+name+'/MapServer/tile/{z}/{y}/{x}';
const esri = name => 'https://services.arcgisonline.com/ArcGIS/rest/services/'+name+'/MapServer/tile/{z}/{y}/{x}';
export const sources = {
  imagery:usgs('USGSImageryOnly'), height:'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
  normals:'https://s3.amazonaws.com/elevation-tiles-prod/normal/{z}/{x}/{y}.png', hydro:usgs('USGSHydroCached'),
  vector:'https://tiles.openfreemap.org/planet', satellite:esri('World_Imagery'), relief:usgs('USGSShadedReliefOnly'),
  topo:usgs('USGSTopo'), opentopo:'https://tile.opentopomap.org/{z}/{x}/{y}.png',
  transport:esri('Reference/World_Transportation'), hillshade:esri('Elevation/World_Hillshade'),
  osm:'https://tile.openstreetmap.org/{z}/{x}/{y}.png', secondary:'https://tiles.versatiles.org/tiles/osm/tiles.json',
  rail:'https://a.tiles.openrailwaymap.org/standard/{z}/{x}/{y}.png',
  cover:'https://planetarycomputer.microsoft.com/api/data/v1/item/tiles/WebMercatorQuad/{z}/{x}/{y}@1x.png'
};
export const tileURL=(template,z,x,y)=>template.replace('{z}',z).replace('{x}',x).replace('{y}',y);
export function mercator(lat,lon){
  const a=Math.max(-85.05112878,Math.min(85.05112878,lat))*Math.PI/180;
  return {u:(lon+180)/360,v:(1-Math.asinh(Math.tan(a))/Math.PI)/2};
}
export function geographic(u,v){return {lon:u*360-180,lat:Math.atan(Math.sinh(Math.PI*(1-2*v)))*180/Math.PI};}
export function coverURL(z,x,y){
  const {lat,lon}=geographic((x+.5)/2**z,(y+.5)/2**z);
  const label=(n,pos,neg,w)=>(n>=0?pos:neg)+String(Math.abs(n)).padStart(w,'0');
  const item='ESA_WorldCover_10m_2021_v200_'+label(3*Math.floor(lat/3),'N','S',2)+label(3*Math.floor(lon/3),'E','W',3);
  return tileURL(sources.cover,z,x,y)+'?collection=esa-worldcover&assets=map&item='+item+'&rescale=0,255';
}
let database;
function cache(){
  if(!database)database=new Promise(resolve=>{
    try{const open=indexedDB.open('ApexWorldCache',1);
      open.onupgradeneeded=()=>open.result.createObjectStore('tiles',{keyPath:'url'}).createIndex('time','time');
      open.onsuccess=()=>resolve(open.result);open.onerror=open.onblocked=()=>resolve(null);
    }catch{resolve(null);}
  });
  return database;
}
async function read(url){
  const db=await cache();if(!db)return null;
  return new Promise(resolve=>{try{const q=db.transaction('tiles').objectStore('tiles').get(url);
    q.onsuccess=()=>resolve(q.result?.expires>Date.now()?q.result.blob:null);q.onerror=()=>resolve(null);
  }catch{resolve(null);}});
}
let writes=0;
async function save(url,blob,ttl){
  const db=await cache();if(!db)return;
  try{const store=db.transaction('tiles','readwrite').objectStore('tiles'),time=Date.now();
    store.put({url,time,expires:time+ttl,blob});
    if(++writes%40===0){const q=store.count();q.onsuccess=()=>{let excess=q.result-3200;if(excess<=0)return;
      const cursor=store.index('time').openCursor();cursor.onsuccess=()=>{const c=cursor.result;if(c&&excess-->0){c.delete();c.continue();}};};}
  }catch{/* Storage can be unavailable in private browsing. */}
}
const pending=new Map(),queue=[];let active=0;
function pump(){
  while(active<14&&queue.length){
    queue.sort((a,b)=>a.priority-b.priority);
    const job=queue.shift();
    if(job.signal.aborted){job.reject(job.signal.reason);continue;}
    active++;
    Promise.resolve().then(async()=>{
      const hit=job.disk&&await read(job.url);if(hit)return hit;
      const signal=AbortSignal.any([job.signal,AbortSignal.timeout(12000)]);
      const res=await fetch(job.url,{mode:'cors',credentials:'omit',signal});
      // Rural vector tiles (Nevada, Minnesota, Utah wilderness) legitimately return HTTP 204 or 404 when empty.
      if(job.allowEmpty&&(res.status===204||res.status===404))return new Blob([]);
      if(!res.ok)throw Error('Map source returned '+res.status);
      const blob=await res.blob();
      if(job.allowEmpty&&!blob.size)return blob;
      if(!blob.size||blob.type.includes('text/html'))throw Error('Tile has no map data');
      const policy=res.headers.get('cache-control')||'';
      if(job.disk&&!/no-store|no-cache/i.test(policy)){
        const seconds=Number(policy.match(/max-age=(\d+)/i)?.[1]??86400);
        void save(job.url,blob,Math.min(7*86400,seconds)*1000);
      }return blob;
    }).then(job.resolve,job.reject).finally(()=>{active--;pump();});
  }
}
export function fetchTile(url,signal,priority=0,disk=true,allowEmpty=false){
  signal.throwIfAborted();
  const key=allowEmpty?'E:'+url:url;
  let job=pending.get(key);
  if(!job||job.controller.signal.aborted){
    const controller=new AbortController();job={controller,users:0};pending.set(key,job);
    job.promise=new Promise((resolve,reject)=>{queue.push({url,signal:controller.signal,priority,disk,allowEmpty,resolve,reject});pump();})
      .finally(()=>{if(pending.get(key)===job)pending.delete(key);});
  }
  job.users++;
  return new Promise((resolve,reject)=>{
    const abort=()=>{reject(signal.reason);release();};
    let done=false;function release(){if(done)return;done=true;signal.removeEventListener('abort',abort);if(--job.users===0)job.controller.abort();}
    signal.addEventListener('abort',abort,{once:true});job.promise.then(resolve,reject).finally(release);
  });
}
export async function pixels(blob){
  const bitmap=await createImageBitmap(blob),canvas=new OffscreenCanvas(bitmap.width,bitmap.height);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(bitmap,0,0);bitmap.close();
  return ctx.getImageData(0,0,canvas.width,canvas.height);
}
// Detect white / light-grey "Map data not yet available" placeholder imagery tiles so remote US areas never turn pure white.
export function isBlankWhiteTile(imageData){
  const {data,width,height}=imageData;
  let sum=0,sumSq=0,brightCount=0,samples=0;
  const stepX=Math.max(1,Math.floor(width/16)),stepY=Math.max(1,Math.floor(height/16));
  for(let y=stepY;y<height-stepY;y+=stepY){
    for(let x=stepX;x<width-stepX;x+=stepX){
      const i=(y*width+x)*4;
      const r=data[i]/255,g=data[i+1]/255,b=data[i+2]/255;
      const lum=0.2126*r+0.7152*g+0.0722*b;
      const sat=Math.max(r,g,b)-Math.min(r,g,b);
      sum+=lum;sumSq+=lum*lum;
      if(lum>0.83&&sat<0.045)brightCount++;
      samples++;
    }
  }
  if(!samples)return true;
  const mean=sum/samples;
  const variance=Math.max(0,sumSq/samples-mean*mean);
  return (mean>0.88&&variance<0.0035)||(brightCount/samples>0.92&&variance<0.008);
}

async function validatedAerialBlob(url,signal,priority){
  const blob=await fetchTile(url,signal,priority,true);
  if(typeof OffscreenCanvas==='undefined'||typeof createImageBitmap==='undefined')return blob;
  const img=await pixels(blob);
  if(isBlankWhiteTile(img))throw Error('Blank placeholder aerial tile');
  return blob;
}

export async function aerialTile(z,x,y,signal,priority){
  const candidates=[
    tileURL(sources.satellite,z,x,y),
    tileURL(sources.imagery,z,x,y),
  ];
  for(const url of candidates){
    try{return await validatedAerialBlob(url,signal,priority);}
    catch(e){signal.throwIfAborted();}
  }
  // If both high-zoom Esri and USGS returned blank/404 in a remote area, crop the valid parent zoom tile!
  if(z>12&&typeof OffscreenCanvas!=='undefined'&&typeof createImageBitmap!=='undefined'){
    for(const dz of [1,2,3]){
      const pz=z-dz,px=x>>dz,py=y>>dz;
      try{
        const parentBlob=await validatedAerialBlob(tileURL(sources.satellite,pz,px,py),signal,priority+2);
        const bmp=await createImageBitmap(parentBlob);
        const scale=1<<dz,sx=(x-(px<<dz))*(bmp.width/scale),sy=(y-(py<<dz))*(bmp.height/scale);
        const sw=bmp.width/scale,sh=bmp.height/scale;
        const canvas=new OffscreenCanvas(256,256);
        const ctx=canvas.getContext('2d');
        ctx.drawImage(bmp,sx,sy,sw,sh,0,0,256,256);
        bmp.close();
        return await canvas.convertToBlob({type:'image/jpeg',quality:0.88});
      }catch(e){signal.throwIfAborted();}
    }
  }
  return fetchTile(tileURL(sources.satellite,z,x,y),signal,priority,true);
}
