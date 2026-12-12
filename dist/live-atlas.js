import {aerialTile,fetchTile,tileURL,sources,mercator,geographic,coverURL} from './world-sources.js';
import {destinations} from './worldStreamer.js';

const quickStates=[
  ['Nevada — Highway 50 Desert',39.4920,-116.5880],
  ['Nevada — Las Vegas Strip',36.1147,-115.1728],
  ['Nevada — Lake Tahoe Shore',39.0968,-120.0324],
  ['Minnesota — Central Lake (Mille Lacs)',46.2350,-93.6450],
  ['Minnesota — Minneapolis Bde Maka Ska',44.9480,-93.3110],
  ['Minnesota — Superior National Forest',47.8250,-91.8550],
  ['Utah — Salt Lake City Downtown',40.7608,-111.8910],
  ['Utah — Moab Red Rock Highway',38.5733,-109.5498],
  ['Utah — Monument Valley Road',37.0042,-110.1735],
  ['New York — Midtown Manhattan',40.7580,-73.9855],
  ['California — San Francisco Bay',37.8065,-122.4215],
  ['Florida — Miami Beach',25.7825,-80.1304],
  ['Colorado — Denver / Rockies',39.7392,-104.9903],
  ['Arizona — Grand Canyon South Rim',36.059,-112.137],
  ['Texas — Austin Congress Ave',30.2672,-97.7431],
  ['Illinois — Chicago Loop',41.882,-87.624],
  ['Washington — Seattle Waterfront',47.609,-122.337],
];

export function openAtlas(data,player,actions){
  const dialog=document.querySelector('#live-atlas'),canvas=dialog.querySelector('canvas'),g=canvas.getContext('2d');
  const get=id=>dialog.querySelector('[data-'+id+']'),layer=get('layer'),note=get('note'),controller=new AbortController(),signal=controller.signal;
  const resident=new Map();
  let center=data.uv(player?.x??0,player?.z??0),zoom=14,pin=null,drag=null,frame=0,busy=false;
  const listen=(o,e,f)=>o.addEventListener(e,f,{signal});
  layer.value='hybrid';
  const picker=get('places');
  picker.replaceChildren(
    new Option('Jump to US state / landmark…',''),
    ...quickStates.map(([name],i)=>new Option(name,'q'+i)),
    ...destinations.map((p,i)=>new Option('Preset · '+p[0],String(i))),
    ...data.marinas.map((p,i)=>new Option(p.name+' · Boat garage','dock'+i))
  );
  const searchInput=get('search');
  if(searchInput)searchInput.value='';

  function invalidate(){if(!frame&&!signal.aborted)frame=requestAnimationFrame(draw);}
  function draw(){
    frame=0;const w=canvas.width=canvas.clientWidth,h=canvas.height=canvas.clientHeight;if(!w||!h)return;
    g.fillStyle='#16212c';g.fillRect(0,0,w,h);const n=2**zoom,cx=center.u*n,cy=center.v*n,visible=new Set();
    const base=layer.value;
    const overlays=base==='hybrid'?['imagery','transport']:['transport','hydro','rail'].includes(base)?['imagery',base]:[base];
    for(const style of overlays)for(let y=Math.max(0,Math.floor(cy-h/512));y<=Math.min(n-1,Math.floor(cy+h/512));y++){
      for(let x=Math.floor(cx-w/512);x<=Math.floor(cx+w/512);x++){
        const xx=((x%n)+n)%n,k=[style,zoom,xx,y].join('/');visible.add(k);
        let t=resident.get(k);if(!t){
          t={controller:new AbortController()};resident.set(k,t);
          const abort=AbortSignal.any([signal,t.controller.signal]);
          const url=style==='cover'?coverURL(zoom,xx,y):tileURL(sources[style],zoom,xx,y);
          const task=style==='imagery'?aerialTile(zoom,xx,y,abort,-6):fetchTile(url,abort,-6,false);
          task.then(blob=>createImageBitmap(blob)).then(img=>{if(abort.aborted){img.close();return;}t.img=img;invalidate();})
            .catch(()=>{
              if(abort.aborted||style==='transport')return;
              // Fallback to OSM streets if a specialized layer fails at this zoom level
              fetchTile(tileURL(sources.osm,zoom,xx,y),abort,-4,false).then(b=>createImageBitmap(b)).then(img=>{
                if(abort.aborted){img.close();return;}t.img=img;invalidate();
              }).catch(()=>{});
            });
        }
        if(t.img)g.drawImage(t.img,Math.round(w/2+(x-cx)*256),Math.round(h/2+(y-cy)*256),256,256);
      }
    }
    for(const [k,t] of resident)if(!visible.has(k)){t.controller.abort();t.img?.close();resident.delete(k);}
    function mark(p,color,r,label=''){
      if(!p)return;
      const sx=w/2+(p.u-center.u)*n*256,sy=h/2+(p.v-center.v)*n*256;
      if(sx<-40||sx>w+40||sy<-40||sy>h+40)return;
      g.beginPath();g.arc(sx,sy,r,0,Math.PI*2);g.fillStyle=color;g.fill();
      g.strokeStyle='#ffffff';g.lineWidth=2;g.stroke();
      if(label){
        g.font='600 11px system-ui,sans-serif';
        g.fillStyle='rgba(8,12,18,0.82)';
        const tw=g.measureText(label).width+10;
        g.fillRect(sx-tw/2,sy-r-20,tw,16);
        g.fillStyle='#f3f5f8';
        g.fillText(label,sx-tw/2+5,sy-r-8);
      }
    }
    // Draw remote online multiplayer drivers on the Live Atlas!
    const peers=actions.getPeers?.()??[];
    for(const peer of peers){
      if(Number.isFinite(peer.lat)&&Number.isFinite(peer.lon)){
        mark(mercator(peer.lat,peer.lon),'#34d399',5,peer.name||'Driver');
      }
    }
    mark(data.uv(player?.x??0,player?.z??0),'#38bdf8',6,'You');
    mark(pin,'#e54d33',7,'Target');
  }
  function zoomBy(delta){zoom=Math.min(18,Math.max(3,zoom+delta));invalidate();}
  listen(get('out'),'click',()=>zoomBy(-1));listen(get('in'),'click',()=>zoomBy(1));listen(layer,'change',invalidate);
  listen(canvas,'wheel',e=>{e.preventDefault();zoomBy(-Math.sign(e.deltaY));});
  listen(canvas,'pointerdown',e=>{canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,...center};});
  listen(canvas,'pointermove',e=>{if(drag){const s=256*2**zoom;center={u:drag.u-(e.clientX-drag.x)/s,v:Math.min(.999,Math.max(.001,drag.v-(e.clientY-drag.y)/s))};invalidate();}});
  function select(p,label=''){
    pin=p;
    const {lat,lon}=geographic(p.u,p.v);
    note.textContent=(label?label+' · ':'')+lat.toFixed(5)+'°, '+lon.toFixed(5)+'°';
    get('go').disabled=get('waypoint').disabled=false;
    invalidate();
  }
  listen(canvas,'pointerup',e=>{if(drag&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5){
    const r=canvas.getBoundingClientRect(),s=256*2**zoom;
    select({u:center.u+(e.clientX-r.left-r.width/2)/s,v:center.v+(e.clientY-r.top-r.height/2)/s});
  }drag=null;});listen(canvas,'pointercancel',()=>{drag=null;});
  listen(picker,'change',()=>{
    if(picker.value==='')return;
    if(picker.value.startsWith('dock')){
      const dock=data.marinas[Number(picker.value.slice(4))];
      center=data.uv(dock.x,dock.z);zoom=15;select({...center,dock},dock.name);return;
    }
    if(picker.value.startsWith('q')){
      const [label,a,b]=quickStates[Number(picker.value.slice(1))];
      center=mercator(a,b);zoom=14;select(center,label);return;
    }
    const [label,a,b]=destinations[Number(picker.value)];
    center=mercator(a,b);zoom=15;select(center,label);
  });
  // Allow typing coordinates ("39.5, -116.5") or US state/city keywords to jump immediately!
  if(searchInput){
    listen(searchInput,'keydown',e=>{
      if(e.key!=='Enter')return;
      e.preventDefault();
      const q=searchInput.value.trim();
      if(!q)return;
      const coord=q.match(/(-?\d+(?:\.\d+)?)\s*[,\s]+\s*(-?\d+(?:\.\d+)?)/);
      if(coord){
        const lat=Number(coord[1]),lon=Number(coord[2]);
        if(lat>=-85&&lat<=85&&lon>=-180&&lon<=180){
          center=mercator(lat,lon);zoom=14;select(center,'GPS Point');return;
        }
      }
      const lower=q.toLowerCase();
      const hit=quickStates.find(([n])=>n.toLowerCase().includes(lower))||destinations.find(([n])=>n.toLowerCase().includes(lower));
      if(hit){center=mercator(hit[1],hit[2]);zoom=14;select(center,hit[0]);}
      else note.textContent='Tip: pick a US state or enter GPS coordinates like 39.5, -116.5';
    });
  }
  const point=()=>pin.dock??({...data.local(pin.u,pin.v),heading:0,name:'GPS destination',livePoint:true});
  listen(get('go'),'click',async()=>{if(!pin||busy)return;busy=true;get('go').disabled=true;note.textContent='Streaming 3D terrain, roads & biome…';
    try{await actions.move(point());dialog.close();}
    catch{note.textContent='Destination could not load. Try another point.';}
    finally{busy=false;get('go').disabled=false;}});
  listen(get('waypoint'),'click',()=>{if(pin){actions.waypoint(point());dialog.close();}});
  listen(get('close'),'click',()=>dialog.close());listen(dialog,'cancel',e=>{if(busy)e.preventDefault();});
  listen(dialog,'close',()=>{controller.abort();cancelAnimationFrame(frame);for(const t of resident.values())t.img?.close();actions.close();});
  get('go').disabled=get('waypoint').disabled=true;
  note.textContent='Drag to pan, click anywhere in the US (roads, lakes, forests, cities), or enter GPS lat, lon.';
  dialog.showModal();invalidate();
}
