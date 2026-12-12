import {facadeRelief} from './us-architecture.js';
import {roofImagery} from './roof-imagery.js';
import {streamSky} from './stream-sky.js';
import {makeEnvironment} from './landscape.js?v=15';
import {groundDetail,reliefTexture,enrichLandscape,makeBiomeFallbackTexture} from './world-ground.js';
import * as T from './vendor/three.module.js';
import {tileURL,mercator,geographic,sources,fetchTile,aerialTile,pixels} from './world-sources.js';
import {vectors,buildVectorTile} from './world-vector.js';
import {detailBubble,worldMaterials} from './proximityRealism.js';
import {makeAirports} from './airports.js?v=25';
import {decodeTerrariumDEM,sampleBilinearDEM,buildConnectedRoadGraph} from './world-elevation.js';

export const usa={id:'usa',name:'United States',kind:'Live open world',tag:'Live 3D USA terrain, coastlines & cities · Internet required',weather:'dynamic'};
export const destinations=[
  ['Midtown Manhattan, NY',40.7580,-73.9855],
  ['San Francisco Bay, CA',37.8065,-122.4215],
  ['Miami Beach, FL',25.7825,-80.1304],
  ['Las Vegas Strip, NV',36.1147,-115.1728],
  ['Reno / Highway 50, NV',39.5296,-119.8138],
  ['Salt Lake City, UT',40.7608,-111.8910],
  ['Moab Red Rock, UT',38.5733,-109.5498],
  ['Minneapolis Lakes, MN',44.9480,-93.3110],
  ['Northern Forest, MN',47.2372,-93.5302],
  ['Chicago Loop, IL',41.882,-87.624],
  ['Seattle Waterfront, WA',47.609,-122.337],
  ['Denver Downtown, CO',39.7392,-104.9903],
  ['Austin Congress Ave, TX',30.2672,-97.7431],
  ['Grand Canyon, AZ',36.059,-112.137],
  ['JFK Airport, NY',40.6441,-73.7817],
  ['LaGuardia Airport, NY',40.7734,-73.8722],
  ['Los Angeles Intl Airport, CA',33.9425,-118.4081],
  ['Anchorage, AK',61.217,-149.90],
  ['Honolulu, HI',21.307,-157.858]
];
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const sleep=ms=>new Promise(done=>setTimeout(done,ms));

export function computeStreamConfig(renderScale=1.35){
  const rd=clamp(Number(renderScale)||1.35,0.5,2.5);
  return {
    rd,
    nearRadius:Math.round(clamp(1.6+rd*1.35,2,5)),      // z=15 tiles: 5x5 -> 11x11
    vectorRadius:rd>=1.85?3:rd>=1.05?2:1,              // z=14 vector buildings/roads ring
    chunkKeep:rd>=1.85?3:2,                             // z=14 DEM keep radius
    midRadius:Math.round(clamp(2.0+rd*1.25,2,5)),       // z=10 horizon mountain ring
    farRadius:Math.round(clamp(1.5+rd*0.95,2,4)),       // z=8 continental horizon ring
    bubbleRadius:Math.round(clamp(82+rd*62,92,235)),    // trees & street props radius
    reliefRadius:Math.round(clamp(112+rd*58,125,255)),  // 3D facade relief radius
    cameraFar:Math.round(clamp(100000+rd*68000,120000,270000)),
    fogScale:1/clamp(rd*0.85,0.52,2.15),
  };
}

export function liveData(start=destinations[0]){
  const center=mercator(start[1],start[2]),span=40075016.6856*Math.cos(start[1]*Math.PI/180);
  const local=(u,v)=>({x:(u-center.u)*span,z:(v-center.v)*span});
  const uv=(x,z)=>({u:center.u+x/span,v:center.v+z/span});
  const points=destinations.map(([name,lat,lon],i)=>{const {u,v}=mercator(lat,lon);return {...local(u,v),name,id:i+1,heading:.5};});
  const startPoint={...local(center.u,center.v),name:start[0],id:100,heading:.51};
  const chunks=new Map(),images=new Map();
  function lookup(x,z){const {u,v}=uv(x,z);return chunks.get(Math.floor(u*16384)+'/'+Math.floor(v*16384));}
  function cell(x,z){const c=lookup(x,z);return c?.features?.cell(x-c.ox,z-c.oz)??1;}
  function height(x,z){
    const c=lookup(x,z);if(!c)return 0;
    const u=x-c.ox,v=z-c.oz;
    if(c.features?.cell(u,v)===8){
      for(const strip of c.features.strips){
        for(const p of strip.points)if(Math.hypot(p.x-u,p.z-v)<strip.width*.57)return strip.elev;
        if(strip.polygon){let inside=false;const a=strip.polygon;
          for(let i=0,j=a.length-1;i<a.length;j=i++)if((a[i][1]>v)!==(a[j][1]>v)&&u<(a[j][0]-a[i][0])*(v-a[i][1])/(a[j][1]-a[i][1])+a[i][0])inside=!inside;
          if(inside)return strip.elev;}
      }
    }
    return c.height(u,v);
  }
  const data={live:true,spec:usa,uv,local,span,chunks,images,startPoint,
    meta:{spawns:[startPoint,...points],landmarks:[],airports:[],minX:-span*center.u,minZ:-span*center.v,width:span,depth:span},
    getCell:cell,getHeight:height,
    waterDepth:(x,z)=>{
      if(cell(x,z)!==10)return 0;
      const c=lookup(x,z);
      const s=c?.features?.shore?.(x-c.ox,z-c.oz);
      if(s!==undefined&&s>0)return Math.max(.45,s*14);
      for(const r of [2,6,18,42])if(cell(x-r,z)!==10||cell(x+r,z)!==10||cell(x,z-r)!==10||cell(x,z+r)!==10)return r*.23;
      return 14;
    },
    getWaterLevel:(x,z)=>height(x,z)+.16,
    isCoastalLand:(x,z)=>cell(x,z)!==10,
    obstacleHeight:(x,z)=>{const c=lookup(x,z);return c?.features?.roofHeight(x-c.ox,z-c.oz)??18;},
    traffic:{points:[],edges:[]},version:0,toGPS:(x,z)=>{const {u,v}=uv(x,z);return geographic(u,v);}};
  data.marinas=[
    ['Hudson River',40.7135,-74.0207],
    ['San Francisco Bay',37.808,-122.397],
    ['Miami Biscayne Bay',25.774,-80.175],
    ['Seattle Waterfront',47.607,-122.353]
  ].map(([name,lat,lon],i)=>{const q=mercator(lat,lon);return {...local(q.u,q.v),id:'live-dock-'+i,name,heading:0,marina:true};});
  return data;
}
function terrainTexture(blob){
  return createImageBitmap(blob,{imageOrientation:'flipY'}).then(image=>{
    const t=new T.Texture(image);t.colorSpace=T.SRGBColorSpace;t.needsUpdate=true;t.anisotropy=4;return t;
  });
}
function disposeTexture(texture){texture?.image?.close?.();texture?.dispose();}
function release(tile){
  tile.roofAtlas?.dispose();tile.buildingMaterial?.dispose();tile.coast?.dispose();tile.waterMaterial?.dispose();
  tile.controller.abort();tile.group.removeFromParent();
  tile.group.traverse(m=>{m.geometry?.dispose();if(m.userData.ownMaterial){
    disposeTexture(m.material.map);disposeTexture(m.material.normalMap);m.material.dispose();
  }});
}
export async function makeStreamWorld(scene,renderer,course,quality,options){
  const data=course.data,tiles=data.chunks,images=data.images,roofs=roofImagery(),materials=worldMaterials(roofs),bubble=detailBubble(scene),relief=facadeRelief(scene);
  const airports=await makeAirports(scene,course);
  const ambient=new T.HemisphereLight(0xd9eafb,0x857862,1.65),sun=new T.DirectionalLight(0xffe5c2,2.95);
  sun.castShadow=true;sun.shadow.mapSize.set(quality.shadow,quality.shadow);
  Object.assign(sun.shadow.camera,{left:-120,right:120,top:120,bottom:-120,near:5,far:1400});
  sun.shadow.normalBias=.14;sun.shadow.bias=-.00014;
  scene.add(ambient,sun,sun.target);scene.fog=new T.FogExp2(0xafc6d6,.0000072);scene.background=new T.Color(0x9fbcd4);
  const sky=streamSky(scene);
  const environment=makeEnvironment(renderer,[0x4b82b2,0xb8ccd8],false);
  scene.environment=environment.texture;
  const sunDirection=new T.Vector3();
  const dayHorizon=new T.Color(0x9fc0d8),goldenHorizon=new T.Color(0xdf8c5c),nightHorizon=new T.Color(0x0b1525),stormHorizon=new T.Color(0x6c7a88);
  const dayZenith=new T.Color(0x1f569c),goldenZenith=new T.Color(0x313c6b),nightZenith=new T.Color(0x050a18);
  let roofRetryKey='',trailTime=-1,trailIndex=0;
  let stopped=false,centerKey='',rain=0,dark=0,graphDirty=false,failures=0,graphTime=0,originX=0,originZ=0;
  // Store absolute Float64 bounds and upload origin-relative Float32 bounds so Nevada/Utah (3,700km away!) have millimeter precision.
  const absNearBounds=[0,0,0,0],absMiddleBounds=[0,0,0,0];
  const nearBounds={value:new T.Vector4()},middleBounds={value:new T.Vector4()};
  let streamCfg=computeStreamConfig(options.renderDistance??1.35);
  const info=document.getElementById('world-source-status');if(info)info.hidden=false;

  function syncOriginUniforms(){
    nearBounds.value.set(absNearBounds[0]-originX,absNearBounds[1]-originZ,absNearBounds[2]-originX,absNearBounds[3]-originZ);
    middleBounds.value.set(absMiddleBounds[0]-originX,absMiddleBounds[1]-originZ,absMiddleBounds[2]-originX,absMiddleBounds[3]-originZ);
    for(const t of images.values()){
      if(t.tileOffset)t.tileOffset.value.set(t.ox-originX,t.oz-originZ);
    }
  }

  function makeTile(x,y,z){
    const size=data.span/2**z,{x:ox,z:oz}=data.local(x/2**z,y/2**z),group=new T.Group();
    group.position.set(ox,0,oz);scene.add(group);
    return {x,y,z,size,ox,oz,group,controller:new AbortController(),height:()=>0,retry:0,demLoaded:false,vectorsRequested:false};
  }

  function refreshOverlappingImages(cx,cy){
    for(const image of images.values()){
      if(image.z!==15)continue;
      const dx=(image.x>>1)-cx,dy=(image.y>>1)-cy;
      if(Math.abs(dx)<=1&&Math.abs(dy)<=1)displace(image,dx!==0||dy!==0);
    }
    for(const neighbor of tiles.values()){
      if(Math.abs(neighbor.x-cx)<=1&&Math.abs(neighbor.y-cy)<=1)neighbor.features?.refreshBorders();
    }
  }

  function loadVectorsForChunk(c){
    if(c.vectorsRequested||c.controller.signal.aborted)return c.vectorTask??Promise.resolve();
    c.vectorsRequested=true;
    const signal=c.controller.signal;
    c.vectorTask=(async()=>{
      if(c.demTask)await c.demTask.catch(()=>{});
      signal.throwIfAborted();
      const layers=await vectors(c,signal);
      signal.throwIfAborted();
      c.features=buildVectorTile(c,layers,materials);
      for(const image of images.values())if(image.z===15&&(image.x>>1)===c.x&&(image.y>>1)===c.y)c.addRoofImage(image);
      graphDirty=true;data.version++;renderer.shadowMap.needsUpdate=true;
      refreshOverlappingImages(c.x,c.y);
      c.enrichTask=enrichLandscape(c,materials,()=>{
        data.version++;
        refreshOverlappingImages(c.x,c.y);
      }).catch(()=>{});
    })().catch(()=>{
      if(!signal.aborted){
        // Fallback: still create empty features & run ESA WorldCover enrichment so rural tiles never stay blank!
        if(!c.features){
          c.features=buildVectorTile(c,{},materials);
          c.enrichTask=enrichLandscape(c,materials,()=>{
            data.version++;
            refreshOverlappingImages(c.x,c.y);
          }).catch(()=>{});
        }
        c.retry=performance.now()+35000;
        failures++;
      }
    });
    return c.vectorTask;
  }

  function requestChunk(x,y,needVectors=true){
    const key=x+'/'+y;let c=tiles.get(key);
    if(c&&(!c.retry||performance.now()<c.retry)){
      if(needVectors&&!c.vectorsRequested)loadVectorsForChunk(c);
      return c;
    }
    if(c)release(c);
    c=makeTile(x,y,14);tiles.set(key,c);
    const signal=c.controller.signal;
    c.demTask=(async()=>{
      const raw=await fetchTile(tileURL(sources.height,14,x,y),signal,needVectors?-4:3).then(pixels);
      signal.throwIfAborted();
      const {width:w,height:h,data:rgb}=raw;
      const heights=decodeTerrariumDEM(rgb,w,h,2);
      c.dem={heights,w,h};
      c.demLoaded=true;
      const neighborSample=(ix,iy)=>{
        const dx=Math.floor(ix/w),dy=Math.floor(iy/h);
        const neighbor=tiles.get((c.x+dx)+'/'+(c.y+dy))?.dem;
        if(neighbor&&neighbor.w===w&&neighbor.h===h)return neighbor.heights[(iy-dy*h)*w+(ix-dx*w)];
        return null;
      };
      c.height=(lx,lz)=>sampleBilinearDEM(heights,w,h,lx/c.size,lz/c.size,neighborSample);
      refreshOverlappingImages(x,y);
    })().catch(()=>{
      if(!signal.aborted){
        c.demLoaded=true;
        c.retry=performance.now()+30000;
        failures++;
      }
    });

    if(needVectors){
      c.task=Promise.allSettled([c.demTask,loadVectorsForChunk(c)]);
    }else{
      c.task=c.demTask;
    }
    return c;
  }

  function displace(t,borderOnly=false){
    const g=t.surface?.geometry;if(!g)return;
    const p=g.attributes.position;
    const chunk=tiles.get((t.x>>1)+'/'+(t.y>>1));
    if(!chunk||!chunk.demLoaded)return;
    const edge=t.size/64+.01;
    for(let i=0;i<p.count;i++){
      const u=p.getX(i),v=p.getZ(i);
      if(borderOnly&&u>edge&&v>edge&&u<t.size-edge&&v<t.size-edge)continue;
      const x=t.ox+u,z=t.oz+v;
      const lx=x-chunk.ox,lz=z-chunk.oz;
      const surface=chunk.features?.cell(lx,lz);
      const h=data.getHeight(x,z);
      const bed=surface===10?.48+1.55*(chunk.features.shore(lx,lz)??1):0;
      const roadCut=(surface===2||surface===8)?.085:.025;
      p.setY(i,h-bed-roadCut);
    }
    p.needsUpdate=true;g.computeVertexNormals();g.computeBoundingSphere();
  }

  function imageTile(x,y,z,priority){
    if(y<0||y>=2**z||x<0||x>=2**z)return;
    const key=[z,x,y].join('/');let t=images.get(key);
    if(t&&(!t.retry||performance.now()<t.retry))return t;
    if(t)release(t);t=makeTile(x,y,z);images.set(key,t);
    const geoGeo=geographic((x+.5)/2**z,(y+.5)/2**z);
    const isArid=geoGeo.lon<-102&&geoGeo.lat>30&&geoGeo.lat<43.5;
    const div=z===15?48:z===10?26:16,geo=new T.PlaneGeometry(t.size,t.size,div,div).rotateX(-Math.PI/2).translate(t.size/2,0,t.size/2);
    const baseTint=isArid?0x8a755b:z===15?0x3f4e39:0x3f4e48;
    const mat=new T.MeshStandardMaterial({color:baseTint,roughness:.92,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:2});
    if(z===15){
      groundDetail(mat,materials.common.wet);
    }else{
      t.tileOffset={value:new T.Vector2(t.ox-originX,t.oz-originZ)};
      mat.onBeforeCompile=s=>{
        s.uniforms.inner=z===10?nearBounds:middleBounds;
        s.uniforms.tileOffset=t.tileOffset;
        s.vertexShader='uniform vec2 tileOffset;varying vec2 terrainRel;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nterrainRel=position.xz+tileOffset;');
        s.fragmentShader='uniform vec4 inner;varying vec2 terrainRel;\n'+s.fragmentShader.replace('#include <clipping_planes_fragment>','#include <clipping_planes_fragment>\nif(all(greaterThanEqual(terrainRel,inner.xy))&&all(lessThan(terrainRel,inner.zw))) discard;');
      };
    }
    const mesh=new T.Mesh(geo,mat);mesh.receiveShadow=z===15;mesh.userData.ownMaterial=true;t.group.add(mesh);t.surface=mesh;
    if(z===15)displace(t);else{mesh.position.y=z===10?-120:-520;mesh.visible=false;}
    const signal=t.controller.signal;
    if(z!==15){
      fetchTile(tileURL(sources.height,z,x,y),signal,12).then(pixels).then(raw=>{
        if(signal.aborted)return;
        const heights=decodeTerrariumDEM(raw.data,raw.width,raw.height,1);
        const p=geo.attributes.position;
        for(let i=0;i<p.count;i++){
          const h=sampleBilinearDEM(heights,raw.width,raw.height,p.getX(i)/t.size,p.getZ(i)/t.size);
          p.setY(i,h);
        }
        p.needsUpdate=true;geo.computeVertexNormals();geo.computeBoundingSphere();
        mesh.position.y=z===10?-.45:-1.8;
        if(t.texture)mesh.visible=true;
      }).catch(()=>{});
    }
    t.task=aerialTile(z,x,y,signal,priority).then(terrainTexture).then(texture=>{
      if(signal.aborted){disposeTexture(texture);return;}
      t.texture=texture;
      if(z===15){
        tiles.get((x>>1)+'/'+(y>>1))?.addRoofImage?.(t);
        displace(t);
      }
      mat.map=texture;mat.color.set(0xffffff);mat.needsUpdate=true;mesh.visible=true;
    }).catch(()=>{
      if(!signal.aborted){
        // Procedural biome fallback texture guarantees zero white/blank tiles even when an upstream CDN hiccups!
        const fb=makeBiomeFallbackTexture(geoGeo.lat,geoGeo.lon);
        t.texture=fb;
        mat.map=fb;mat.color.set(0xffffff);mat.needsUpdate=true;mesh.visible=true;
        if(z===15)displace(t);
        t.retry=performance.now()+35000;
        failures++;
      }
    });
    return t;
  }

  function schedule(p,first=false){
    const {u,v}=data.uv(p.x,p.z),a=Math.floor(u*32768),b=Math.floor(v*32768);
    const radius=first?Math.min(2,streamCfg.nearRadius):streamCfg.nearRadius;
    const midRad=first?1:streamCfg.midRadius;
    const farRad=streamCfg.farRadius;
    function setBounds(z,r,target){
      const n=2**z,x=Math.floor(u*n),y=Math.floor(v*n),pa=data.local((x-r)/n,(y-r)/n),pb=data.local((x+r+1)/n,(y+r+1)/n);
      target[0]=pa.x;target[1]=pa.z;target[2]=pb.x;target[3]=pb.z;
    }
    setBounds(15,radius,absNearBounds);
    setBounds(10,midRad,absMiddleBounds);
    syncOriginUniforms();

    for(let r=0;r<=radius;r++)for(let dz=-r;dz<=r;dz++)for(let dx=-r;dx<=r;dx++){
      if(Math.max(Math.abs(dx),Math.abs(dz))!==r)continue;
      const x=a+dx,y=b+dz;
      imageTile(x,y,15,r);
      requestChunk(x>>1,y>>1,r<=(first?1:streamCfg.vectorRadius));
      if(!first&&r===0){const tile=images.get([15,x,y].join('/'));
        if(tile&&!tile.normalRequested){tile.normalRequested=true;reliefTexture(tile).then(tex=>{if(tile.controller.signal.aborted)tex.dispose();else{tile.surface.material.normalMap=tex;tile.surface.material.needsUpdate=true;}}).catch(()=>{});}}
    }
    // Request mid-horizon z=10 tiles immediately (even on first=true) so high-elevation NV/UT spawns never stare into blank fog!
    for(const [z,rad] of first?[[10,1]]:[[10,midRad],[8,farRad]]){
      const x=Math.floor(u*2**z),y=Math.floor(v*2**z);
      for(let r=0;r<=rad;r++)for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++)
        if(Math.max(Math.abs(i),Math.abs(j))===r)imageTile(x+i,y+j,z,10+r);
    }
    for(const [key,t] of images){
      const r=t.z===8?farRad:t.z===10?midRad:radius;
      if(Math.abs(t.x-Math.floor(u*2**t.z))>r||Math.abs(t.y-Math.floor(v*2**t.z))>r){release(t);images.delete(key);}
    }
    const keep=Math.max(streamCfg.chunkKeep,Math.ceil(radius/2)+1);
    for(const [key,c] of tiles)if(Math.abs(c.x-(a>>1))>keep||Math.abs(c.y-(b>>1))>keep){release(c);tiles.delete(key);graphDirty=true;data.version++;}
  }

  function roads(){
    data.traffic=buildConnectedRoadGraph(tiles.values(),2.6);
    graphDirty=false;
    const fields=[];
    for(const c of tiles.values())for(const strip of c.features?.strips??[]){
      if(strip.width<30||strip.points.length<2)continue;const first=strip.points[0],last=strip.points.at(-1);
      const a=[first.x+c.ox,first.z+c.oz],b=[last.x+c.ox,last.z+c.oz],terminal=[(a[0]+b[0])/2,(a[1]+b[1])/2];
      const near=data.meta.spawns.filter(p=>p.name.includes('Airport')).sort((p,q)=>Math.hypot(p.x-terminal[0],p.z-terminal[1])-Math.hypot(q.x-terminal[0],q.z-terminal[1]))[0];
      const code=near&&Math.hypot(near.x-terminal[0],near.z-terminal[1])<5000?({15:'KJFK',16:'KLGA',17:'KLAX'}[near.id]??'Local'):'Local';
      fields.push({code,terminal,runways:[{name:strip.name||'Runway',a,b,width:strip.width}]});
    }data.meta.airports=fields;
  }

  async function prepare(p){
    // Snap floating origin immediately to the target destination so Float32 precision is millimeter-accurate anywhere in the USA!
    originX=p.x;originZ=p.z;centerKey='';
    schedule(p,true);
    const {u,v}=data.uv(p.x,p.z);
    const cx=Math.floor(u*16384),cy=Math.floor(v*16384);
    const ix=Math.floor(u*32768),iy=Math.floor(v*32768);
    const c=requestChunk(cx,cy,true);
    const centerImg=images.get([15,ix,iy].join('/'));
    const waits=[c.task,centerImg?.task].filter(Boolean);
    await Promise.race([Promise.allSettled(waits),sleep(p.livePoint?4800:3400)]);
    // If clicking a rural/lake/forest GPS point in Live Atlas, wait briefly for ESA WorldCover so lakes & forests are live immediately!
    if(p.livePoint&&c.enrichTask){
      await Promise.race([c.enrichTask,sleep(2100)]);
    }
    // Guarantee every loaded z=15 tile around p is displaced to exact DEM height before the first frame renders!
    for(const image of images.values())if(image.z===15)displace(image);
    if(graphDirty)roads();
    if(c.features){
      const currentCell=c.features.cell(p.x-c.ox,p.z-c.oz);
      // If user explicitly clicked a lake/river on the map (cell===10), spawn them RIGHT IN THE WATER!
      if(p.livePoint&&currentCell===10){
        return;
      }
      let best=Infinity;
      for(const r of c.features.roads)for(let i=1;i<r.points.length;i++){
        const a=r.points[i-1],b=r.points[i],dx=b.x-a.x,dz=b.z-a.z;
        const f=clamp(((p.x-c.ox-a.x)*dx+(p.z-c.oz-a.z)*dz)/(dx*dx+dz*dz||1),0,1);
        const x=c.ox+a.x+dx*f,z=c.oz+a.z+dz*f,gap=Math.hypot(x-p.x,z-p.z);
        if(gap<best){best=gap;c.spawn={x,z,heading:Math.atan2(dx,dz)};}
      }
      // For explicit GPS clicks, only snap if they clicked near a road (<28m); otherwise honor exact forest/desert click!
      const snapRadius=p.livePoint?28:180;
      if(best<snapRadius&&!p.marina){
        Object.assign(p,c.spawn);
      }else if(currentCell===5){
        // Gently nudge out of a building footprint to nearest open ground
        for(const rad of [6,12,20,32]){
          let found=false;
          for(let k=0;k<12;k++){
            const ang=k*Math.PI/6,nx=p.x+Math.cos(ang)*rad,nz=p.z+Math.sin(ang)*rad;
            if(data.getCell(nx,nz)!==5){p.x=nx;p.z=nz;found=true;break;}
          }
          if(found)break;
        }
      }
    }
  }
  airports.nearest=(x,z)=>data.meta.airports.find(f=>Math.hypot(x-f.terminal[0],z-f.terminal[1])<1700);
  await prepare(data.startPoint);course.spawn(data.startPoint);
  return {
    airports,prepare,
    setSnow(amount){materials.common.snow=amount;},
    setRenderDistance(scale){
      streamCfg=computeStreamConfig(scale);
      centerKey='';
    },
    get night(){return dark>.55;},
    get wetness(){return rain;},
    update(camera,p,t,wet,fog,state){
      if(stopped)return;
      const {u,v}=data.uv(p.x,p.z),key=Math.floor(u*32768)+'/'+Math.floor(v*32768)+'/'+Math.floor(t/12);
      if(key!==centerKey){centerKey=key;schedule(p);}
      if(Math.floor(u*262144)!==roofs.center.x||Math.floor(v*262144)!==roofs.center.y||key!==roofRetryKey){roofs.update(u,v);roofRetryKey=key;}
      if(graphDirty&&t-graphTime>2){roads();graphTime=t;}
      rain=wet;dark=options.daylight==='night'?1:options.daylight==='cycle'?(1-Math.cos(t*.006))*.5:0;
      const sunset=options.daylight==='golden'?1:options.daylight==='cycle'?Math.pow(Math.sin(t*.006),2)*.88:0;
      const angle=options.daylight==='cycle'?t*.006:0;
      sunDirection.set(-.60*Math.cos(angle)+.42*Math.sin(angle),Math.max(.09,.65-sunset*.51),.44).normalize();
      ambient.intensity=(1.65-dark*1.25)*(1-.22*wet);
      sun.intensity=(3.05-dark*2.75)*(1-.48*wet);
      sun.target.position.copy(p);sun.position.copy(p).addScaledVector(sunDirection,850);
      sun.color.setRGB(1,.92-.25*sunset,.81-.42*sunset);
      scene.environmentIntensity=(.95-.78*dark)*(1-.28*wet);
      sky.update(camera,t,dark,wet,fog,sunset,sunDirection,options.ultraFx==='on');
      const horiz=materials.common.horizonColor.value;
      horiz.copy(dayHorizon).lerp(goldenHorizon,sunset*.82).lerp(stormHorizon,wet*.68).lerp(nightHorizon,dark);
      materials.common.zenithColor.value.copy(dayZenith).lerp(goldenZenith,sunset).lerp(nightZenith,dark);
      scene.background.copy(horiz);scene.fog.color.copy(horiz);
      const density=(.0000064*streamCfg.fogScale)+fog*.00058+wet*.000036;
      scene.fog.density=density;
      if(camera.far!==streamCfg.cameraFar){camera.far=streamCfg.cameraFar;camera.updateProjectionMatrix();}
      const uniforms=materials.common;
      uniforms.time.value=t;uniforms.wet.value=wet;uniforms.night.value=dark;
      uniforms.sunset.value=sunset;uniforms.fogDensity.value=density;
      uniforms.sunDir.value.copy(sunDirection);uniforms.sunColor.value.copy(sun.color);
      uniforms.wake.value.set(p.x,p.z,state?.boat?clamp(Math.abs(state.v)/8,0,1):0,0);uniforms.heading.value=state?.yaw??0;
      if(state?.boat&&Math.abs(state.v)>1&&t-trailTime>.35){
        uniforms.trail.value[trailIndex++%12].set(p.x,p.z,t,Math.min(1,Math.abs(state.v)/10));trailTime=t;
      }
      const geoPos=geographic(u,v);
      bubble.update(p,tiles.values(),data.version,t,dark,geoPos.lat,geoPos.lon,streamCfg.bubbleRadius);
      relief.update(camera.position,tiles.values(),data.version,streamCfg.reliefRadius);
      if(info)info.textContent=(failures?'Live USA · Some layers retrying':'Live USA')+' · USGS / AWS / OpenFreeMap © OpenMapTiles © OpenStreetMap contributors · Esri';
    },
    render(camera,draw){
      if(Math.hypot(camera.position.x-originX,camera.position.z-originZ)>2000){
        originX=camera.position.x;originZ=camera.position.z;
        syncOriginUniforms();
      }
      materials.common.origin.value.set(originX,originZ);
      const x=camera.position.x,z=camera.position.z;
      scene.position.set(-originX,0,-originZ);camera.position.x-=originX;camera.position.z-=originZ;
      try{draw();}finally{camera.position.x=x;camera.position.z=z;scene.position.set(0,0,0);if(originX||originZ)scene.updateMatrixWorld(true);camera.updateMatrixWorld();}
    },
    dispose(){stopped=true;if(info)info.hidden=true;for(const t of [...tiles.values(),...images.values()])release(t);tiles.clear();images.clear();
      relief.dispose();roofs.dispose();sun.shadow.dispose();scene.environment=null;environment.dispose();sky.dispose();bubble.dispose();for(const m of Object.values(materials))m.dispose?.();scene.remove(ambient,sun,sun.target);}
  };
}
