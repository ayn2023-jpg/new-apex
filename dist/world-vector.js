import {architecture,wallEdges,HOUSE,STONE,GLASS,LOFT,ROW,SHED,BALCONY} from './us-architecture.js';
import * as T from './vendor/three.module.js';
import Pbf from './vendor/pbf.js';
import {VectorTile,classifyRings} from './vendor/vector-tile.js';
import {mergeGeometries} from './vendor/utils/BufferGeometryUtils.js';
import {fetchTile,sources,tileURL} from './world-sources.js';
import {composeSemanticGrid,computeCoastDistanceField,smoothRoadHeights} from './world-elevation.js';

const tileJsonCache=new Map();
async function getTileTemplate(source,signal){
  let cached=tileJsonCache.get(source);
  if(!cached){
    const json=JSON.parse(await (await fetchTile(source,signal,-3)).text());
    cached={template:json.tiles[0],maxzoom:json.maxzoom??14};
    tileJsonCache.set(source,cached);
  }
  return cached;
}

async function vectorBlob(source,t,signal){
  const {template,maxzoom}=await getTileTemplate(source,signal);
  if(t.z>maxzoom)throw Error('Vector zoom exceeds source maximum');
  return fetchTile(new URL(tileURL(template,t.z,t.x,t.y),source).href,signal,-2,true,true);
}

export async function vectors(t,signal){
  let blob=null;
  try{blob=await vectorBlob(sources.vector,t,signal);}
  catch{
    signal.throwIfAborted();
    try{blob=await vectorBlob(sources.secondary,t,signal);}
    catch{
      signal.throwIfAborted();
      // Rural wilderness tiles (Nevada, Minnesota, Utah) may legitimately have no vector features.
      return {};
    }
  }
  if(!blob||!blob.size)return {};
  try{
    return new VectorTile(new Pbf(new Uint8Array(await blob.arrayBuffer()))).layers??{};
  }catch{
    return {};
  }
}

export function estimateBuildingHeight(tags,area,seed){
  const levels=Number(tags['building:levels']??tags.levels);
  const measured=Number.parseFloat(tags.render_height??tags.height);
  if(Number.isFinite(measured)&&measured>=2.2)return Math.min(700,measured);
  if(Number.isFinite(levels)&&levels>0)return Math.min(700,levels*3.25);
  const use=[tags.building,tags.class,tags.use,tags['building:use']].join(' ').toLowerCase();
  if(/garage|shed|barn|hut|cabin|bungalow/.test(use))return 4.2+seed*2.2;
  if(/detached|house\b|semidetached|terrace|residential/.test(use))return area<160?5.2+seed*2.4:6.8+seed*3.4;
  if(/warehouse|industrial|hangar|supermarket|retail/.test(use))return 6.8+seed*4.2;
  if(/apartments|hotel|dormitory/.test(use))return 12.5+seed*11.0;
  if(/office|commercial|civic|hospital|university/.test(use))return 11.5+seed*14.5;
  if(/church|cathedral/.test(use))return 14.0+seed*8.5;
  // Realistic area-based inference so rural/suburban homes aren't 9m cubes and urban blocks have depth
  if(area<110)return 4.6+seed*2.2;
  if(area<240)return 5.8+seed*2.9;
  if(area<520)return 8.0+seed*5.5;
  if(area<1400)return 10.5+seed*9.5;
  return 9.0+seed*12.0;
}

export function buildVectorTile(tile,layers={},materials){
  const {size,group,height}=tile,dimension=1024;
  function makeLayerCanvas(){
    const canvas=new OffscreenCanvas(dimension,dimension);
    const c=canvas.getContext('2d',{willReadFrequently:true});
    c.scale(dimension/size,dimension/size);
    return {canvas,ctx:c};
  }
  const parkLayer=makeLayerCanvas();
  const waterLayer=makeLayerCanvas();
  const buildingLayer=makeLayerCanvas();
  const roadLayer=makeLayerCanvas();
  const aerowayLayer=makeLayerCanvas();
  const heightLayer=makeLayerCanvas();
  heightLayer.ctx.fillStyle='rgb(0,0,0)';
  heightLayer.ctx.fillRect(0,0,size,size);

  const roofCanvas=new OffscreenCanvas(512,512),roofContext=roofCanvas.getContext('2d');
  const roofAtlas=new T.CanvasTexture(roofCanvas);roofAtlas.colorSpace=T.SRGBColorSpace;roofAtlas.anisotropy=4;
  const building=materials.building.clone();building.onBeforeCompile=materials.building.onBeforeCompile;
  building.userData={roofAtlas,span:size,base:new T.Vector2(tile.x*16,tile.y*16)};tile.buildingMaterial=building;tile.roofAtlas=roofAtlas;
  tile.addRoofImage=(image)=>{
    if(!image.texture?.image)return;
    const x=(image.x&1)*256,y=(image.y&1)*256;
    roofContext.save();roofContext.translate(x,y+256);roofContext.scale(1,-1);
    roofContext.drawImage(image.texture.image,0,0,256,256);roofContext.restore();roofAtlas.needsUpdate=true;
  };
  const water=materials.water.clone();Object.assign(water.uniforms,materials.common);
  water.uniforms.tileSize={value:size};
  tile.waterMaterial=water;
  const batches=new Map(),walls=[],roads=[],trees=[],fixtures=[],strips=[];
  const minimapRoads=[],minimapWater=[],minimapBuildings=[];
  function batch(material,geo){
    const plain=geo.index?geo.toNonIndexed():geo;if(plain!==geo)geo.dispose();
    if(!batches.has(material))batches.set(material,[]);batches.get(material).push(plain);
  }
  function paintMask(targetCtx,rings,fillStyle='#fff'){
    targetCtx.beginPath();
    for(const ring of rings){ring.forEach(([x,z],i)=>i?targetCtx.lineTo(x,z):targetCtx.moveTo(x,z));targetCtx.closePath();}
    targetCtx.fillStyle=fillStyle;
    targetCtx.fill('evenodd');
  }
  function shape(rings){
    const paths=rings.map(r=>r.map(([x,z])=>new T.Vector2(x,-z)));
    const s=new T.Shape(paths[0]);s.holes=paths.slice(1).map(p=>new T.Path(p));return s;
  }
  function polygons(layer,visit){
    if(!layer)return;
    for(let i=0;i<layer.length;i++){
      const f=layer.feature(i);if(f.type!==3)continue;
      for(const polygon of classifyRings(f.loadGeometry())){
        const clipped=polygon.map(r=>clip(r.map(p=>[p.x*size/f.extent,p.y*size/f.extent]),size));
        if(clipped[0]?.length>=3)visit(clipped.filter(r=>r.length>=3),f.properties,f.id);
      }
    }
  }
  polygons(layers.landcover??layers.land??layers.landuse,(rings,p)=>{
    if(!/wood|forest|grass|park|scrub|meadow/.test(p.class??p.kind))return;
    paintMask(parkLayer.ctx,rings);
  });
  polygons(layers.water??layers.water_polygons,(rings)=>{
    paintMask(waterLayer.ctx,rings);
    if(rings[0]?.length>=3)minimapWater.push(rings[0]);
    const flat=new T.ShapeGeometry(shape(rings)).rotateX(-Math.PI/2);
    const geom=subdivideWater(flat,Math.max(22,size/56));flat.dispose();
    const pos=geom.attributes.position;
    for(let j=0;j<pos.count;j++)pos.setY(j,height(pos.getX(j),pos.getZ(j))+.16);
    batch(water,geom);
  });
  polygons(layers.building??layers.buildings,(rings,p,id)=>{
    const outer=rings[0],cx=outer.reduce((v,a)=>v+a[0],0)/outer.length,cz=outer.reduce((v,a)=>v+a[1],0)/outer.length;
    const rawArea=Math.abs(outer.reduce((acc,pt,i)=>{const q=outer[(i+1)%outer.length];return acc+pt[0]*q[1]-q[0]*pt[1];},0))*.5;
    const preSeed=Math.abs(Math.sin(cx*0.137+cz*0.291+tile.x*1.7));
    const top=estimateBuildingHeight(p,rawArea,preSeed);
    const bottom=Math.max(0,Number(p.render_min_height??p.min_height)||0);
    if(bottom>=top)return;
    if(bottom<2){
      paintMask(buildingLayer.ctx,rings);
      paintMask(heightLayer.ctx,rings,'rgb('+Math.min(255,Math.floor(top/3))+','+Math.floor(top%3)*80+',0)');
      if(minimapBuildings.length<1400&&outer.length>=3)minimapBuildings.push(outer);
    }
    const base=Math.min(...outer.map(a=>height(...a)))-.32,roof=height(cx,cz)+top;
    const profile=architecture(p,id,outer,tile,top),seed=profile.seed;
    const unique=outer.filter((a,i)=>!i||a[0]!==outer[i-1][0]||a[1]!==outer[i-1][1]);
    if(unique.length>1&&unique[0][0]===unique.at(-1)[0]&&unique[0][1]===unique.at(-1)[1])unique.pop();
    const intact=rings.length===1&&unique.every(([x,z])=>x>.02&&x<size-.02&&z>.02&&z<size-.02);
    const rectangle=intact&&unique.length===4&&unique.every((q,i)=>{
      const a=unique[(i+3)%4],b=unique[(i+1)%4],ax=a[0]-q[0],az=a[1]-q[1],bx=b[0]-q[0],bz=b[1]-q[1];
      return Math.abs(ax*bx+az*bz)<.11*Math.hypot(ax,az)*Math.hypot(bx,bz);
    });
    const roofShape=p['roof:shape']??p.roof_shape;
    const whole=bottom===0&&!p['building:part'];
    const hipped=rectangle&&((whole&&profile.kind===HOUSE&&!roofShape&&seed>.48)||/^(hipped|pyramidal)$/.test(roofShape));
    const gabled=rectangle&&!hipped&&((whole&&profile.kind===HOUSE&&!roofShape&&seed>.08)||/^(gabled|gable)$/.test(roofShape));
    const terrace=rectangle&&whole&&!roofShape&&(profile.kind===STONE||profile.kind===GLASS||profile.kind===BALCONY)&&top>28&&profile.area>180&&seed>.26;
    const tieredCrown=terrace&&top>62&&seed>.48;
    const roofHeight=Number.parseFloat(p['roof:height']??p.roof_height);
    const crown=Math.min(
      (top-bottom)*.48,
      (gabled||hipped)?(roofHeight>0?roofHeight:Math.min(3.6,top*.28)):
      tieredCrown?Math.min(18,top*.19):
      terrace?Math.min(10,top*.13):0
    );
    const eaves=roof-crown,start=base+bottom;
    function skin(geometry){
      const count=geometry.attributes.position.count,style=new Float32Array(count*4);
      for(let i=0;i<count;i++){style[4*i]=profile.kind;style[4*i+1]=seed;style[4*i+2]=profile.bay;style[4*i+3]=profile.floor;}
      geometry.setAttribute('facadeClass',new T.Float32BufferAttribute(style,4));
      geometry.setAttribute('streetLevel',new T.Float32BufferAttribute(new Float32Array(count).fill(start),1));
      batch(building,geometry);
    }
    function mass(paths,lo,hi){
      // Subtle bevel on podium/body edges softens harsh blocky silhouettes
      const extrude=new T.ExtrudeGeometry(shape(paths),{depth:Math.max(.25,hi-lo),bevelEnabled:false});
      extrude.rotateX(-Math.PI/2);extrude.translate(0,lo,0);
      skin(extrude);
      walls.push(...wallEdges(paths[0],lo,hi,profile,size));
    }
    mass(rings,start,eaves);
    let roofOutline=outer;
    let roofTop=roof;
    if(terrace){
      const center=unique.reduce((v,q)=>[v[0]+q[0]/4,v[1]+q[1]/4],[0,0]);
      const scale1=.74+.13*seed;
      const tier1=outer.map(q=>q.map((n,i)=>center[i]+(n-center[i])*scale1));
      if(tieredCrown){
        const midY=eaves+crown*.54;
        mass([tier1],eaves,midY);
        const scale2=.50+.14*seed;
        const tier2=outer.map(q=>q.map((n,i)=>center[i]+(n-center[i])*scale2));
        mass([tier2],midY,roof);
        roofOutline=tier2;
      }else{
        mass([tier1],eaves,roof);
        roofOutline=tier1;
      }
      for(let j=1;j<outer.length;j++){
        const [x,z]=outer[j-1],[xx,zz]=outer[j],len=Math.hypot(xx-x,zz-z);
        if(len<1||(x===xx&&(x===0||x===size))||(z===zz&&(z===0||z===size)))continue;
        batch(materials.trim,new T.BoxGeometry(len+.22,.48,.40).rotateY(-Math.atan2(zz-z,xx-x)).translate((xx+x)/2,eaves+.14,(zz+z)/2));
      }
    }
    if(gabled||hipped){
      const pts=unique.map(q=>new T.Vector3(q[0],eaves,q[1]));
      if(pts[0].distanceTo(pts[1])>pts[1].distanceTo(pts[2]))pts.push(pts.shift());
      const centerRoof=pts[0].clone().add(pts[1]).add(pts[2]).add(pts[3]).multiplyScalar(.25);
      // Generous overhanging residential eaves (1.07x) for authentic 3D depth & shadow line
      const eavePts=pts.map(pt=>pt.clone().sub(centerRoof).multiplyScalar(1.07).add(centerRoof));
      for(const pt of eavePts)pt.y=eaves-.10;
      let r0=eavePts[0].clone().lerp(eavePts[1],.5),r1=eavePts[3].clone().lerp(eavePts[2],.5);
      if(hipped){
        const inset=.22;
        const a=r0.clone().lerp(r1,inset),b=r1.clone().lerp(r0,inset);
        r0=a;r1=b;
      }
      r0.y=r1.y=roof;
      const verts=[];
      const tris=[[eavePts[0],r0,r1],[eavePts[0],r1,eavePts[3]],[r0,eavePts[1],eavePts[2]],[r0,eavePts[2],r1],[eavePts[0],eavePts[1],r0],[eavePts[3],r1,eavePts[2]]];
      for(const tri of tris){
        if(new T.Vector3().subVectors(tri[1],tri[0]).cross(new T.Vector3().subVectors(tri[2],tri[0])).y<0)tri.reverse();
        for(const v of tri)verts.push(v.x,v.y,v.z);
      }
      const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(verts,3));
      g.setAttribute('uv',new T.Float32BufferAttribute(new Float32Array(verts.length*2/3),2));g.computeVertexNormals();skin(g);
      // Subtle brick chimney on residential pitched roofs
      if(seed>.44&&top<14){
        const chx=centerRoof.x+(r0.x-centerRoof.x)*.45,chz=centerRoof.z+(r0.z-centerRoof.z)*.45;
        batch(materials.trim,new T.BoxGeometry(.65,crown+.9,.65).translate(chx,eaves+crown*.65,chz));
      }
    }
    // Parapets, stepped setbacks, rooftop penthouses, cedar water tanks, and landmark spires
    if(!gabled&&!hipped&&top>8&&roofOutline.length<48){
      const rise=top>45?.78:top>16?.52:.36;
      for(let j=1;j<roofOutline.length;j++){
        const [x,z]=roofOutline[j-1],[xx,zz]=roofOutline[j],len=Math.hypot(xx-x,zz-z);
        if(len<.6||(x===xx&&(x===0||x===size))||(z===zz&&(z===0||z===size)))continue;
        batch(materials.trim,new T.BoxGeometry(len+.12,rise,.34).rotateY(-Math.atan2(zz-z,xx-x)).translate((xx+x)/2,roofTop+rise/2,(zz+z)/2));
      }
      if(top>18){
        const inside=(x,z)=>(terrace?[roofOutline]:rings).reduce((hit,ring)=>{
          for(let i=0,j=ring.length-1;i<ring.length;j=i++){
            const a=ring[i],b=ring[j];
            if((a[1]>z)!==(b[1]>z)&&x<(b[0]-a[0])*(z-a[1])/(b[1]-a[1])+a[0])hit=!hit;
          }
          return hit;
        },false);
        const serial=seed-Math.floor(seed);
        const dx=outer[1][0]-outer[0][0],dz=outer[1][1]-outer[0][1],yaw=-Math.atan2(dz,dx);
        if(top>34&&[[4.5,4.5],[-4.5,4.5],[4.5,-4.5],[-4.5,-4.5],[0,0]].every(([a,b])=>inside(cx+a,cz+b))){
          const mh=2.6+serial*2.8;
          const mw=4.8+serial*3.5,md=3.8+serial*2.4;
          batch(materials.trim,new T.BoxGeometry(mw,mh,md).rotateY(yaw).translate(cx,roofTop+mh*.5,cz));
          if(top>85&&seed>.42){
            const spireH=Math.min(34,top*.16+8);
            batch(materials.spire,new T.CylinderGeometry(.08,.48,spireH,8).translate(cx,roofTop+mh+spireH*.5,cz));
            batch(materials.spire,new T.BoxGeometry(1.4,1.2,1.4).rotateY(yaw).translate(cx,roofTop+mh+.6,cz));
          }
        }
        if((profile.kind===ROW||profile.kind===LOFT||profile.kind===STONE)&&top>22&&top<75&&seed>.62&&inside(cx+2.4,cz+2.4)&&inside(cx-2.4,cz-2.4)){
          const wx=cx+2.2*Math.cos(yaw),wz=cz-2.2*Math.sin(yaw);
          if(inside(wx,wz)){
            batch(materials.roofVent,new T.CylinderGeometry(.18,.22,2.1,6).translate(wx,roofTop+1.05,wz));
            batch(materials.woodTank,new T.CylinderGeometry(1.25,1.28,2.6,12).translate(wx,roofTop+3.3,wz));
            batch(materials.roofVent,new T.ConeGeometry(1.38,.95,12).translate(wx,roofTop+5.05,wz));
          }
        }
        const count=1+Math.floor(serial*3);
        for(let k=0;k<count;k++){
          const offset=(k-(count-1)*.5)*4.2,x=cx+offset*Math.cos(yaw),z=cz-offset*Math.sin(yaw);
          if(![[2.5,2.5],[-2.5,2.5],[2.5,-2.5],[-2.5,-2.5],[0,0]].every(([a,b])=>inside(x+a,z+b)))continue;
          const h=.85+serial*.72;
          batch(materials.trim,new T.BoxGeometry(2.8,h,1.7).rotateY(yaw).translate(x,roofTop+h*.5,z));
          for(const side of [-1,1])batch(materials.roofVent,new T.CylinderGeometry(.52,.58,.14,10)
            .translate(x+side*.68*Math.cos(yaw),roofTop+h+.07,z-side*.68*Math.sin(yaw)));
        }
      }
    }
  });

  function ribbon(points,width,offset,raise,material,ground,centerHeights=null){
    const pos=[],uv=[];let previous=null;let dist=0;
    for(let i=0;i<points.length;i++){
      const p=points[i],a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];
      if(i>0)dist+=Math.hypot(p.x-a.x,p.z-a.z);
      const before=Math.hypot(p.x-a.x,p.z-a.z),after=Math.hypot(b.x-p.x,b.z-p.z);
      const ax=before?(a.z-p.z)/before:0,az=before?(p.x-a.x)/before:0;
      const bx=after?(p.z-b.z)/after:ax,bz=after?(b.x-p.x)/after:az;
      const length=Math.hypot(ax+bx,az+bz)||1,nx=(ax+bx)/length,nz=(az+bz)/length;
      const miter=1/Math.max(.64,nx*bx+nz*bz);
      const centerY=centerHeights?centerHeights[i]:ground(p.x,p.z);
      const section=[-.5,.5].map(side=>{
        const x=p.x+nx*(offset+side*width)*miter,z=p.z+nz*(offset+side*width)*miter;
        const edgeY=ground(x,z);
        const y=centerHeights?(centerY*.62+edgeY*.38):edgeY;
        return [x,y+raise,z];
      });
      if(previous){const corners=[...previous,...section];for(const tri of [[0,1,2],[2,1,3]]){
        const verts=tri.map(k=>corners[k]);
        if(verts.every(([x,,z])=>x>=0&&x<=size&&z>=0&&z<=size)){
          for(const k of tri){pos.push(...corners[k]);uv.push(k%2,(dist-(k<2?before:0))*.12);}
        }else{
          const polygon=clip(verts.map(([x,y,z])=>[x,z,y]),size);
          for(let j=2;j<polygon.length;j++)for(const [x,z,y] of [polygon[0],polygon[j-1],polygon[j]]){
            pos.push(x,y,z);uv.push(x*.1,z*.1);
          }
        }
      }}
      previous=section;
    }
    if(!pos.length)return;
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.computeVertexNormals();batch(material,g);
  }
  function dashedRibbon(points,dashLen,gapLen,width,offset,raise,material,ground,centerHeights){
    const cycle=dashLen+gapLen;
    const pos=[],uv=[];
    let acc=0;
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i];
      const seg=Math.hypot(b.x-a.x,b.z-a.z);
      if(seg<.05){continue;}
      const dx=(b.x-a.x)/seg,dz=(b.z-a.z)/seg;
      const nx=-dz,nz=dx;
      const ha=centerHeights?centerHeights[i-1]:ground(a.x,a.z);
      const hb=centerHeights?centerHeights[i]:ground(b.x,b.z);
      let s=0;
      while(s<seg){
        const phase=(acc+s)%cycle;
        const step=phase<dashLen?Math.min(seg-s,dashLen-phase):Math.min(seg-s,cycle-phase);
        if(phase<dashLen&&step>.35){
          const t0=s/seg,t1=(s+step)/seg;
          const x0=a.x+dx*s+nx*offset,z0=a.z+dz*s+nz*offset;
          const x1=a.x+dx*(s+step)+nx*offset,z1=a.z+dz*(s+step)+nz*offset;
          if(x0>0&&x0<size&&z0>0&&z0<size&&x1>0&&x1<size&&z1>0&&z1<size){
            const y0=(ha+(hb-ha)*t0)*.62+ground(x0,z0)*.38+raise;
            const y1=(ha+(hb-ha)*t1)*.62+ground(x1,z1)*.38+raise;
            const hw=width*.5;
            const c0=[x0-nx*hw,y0,z0-nz*hw],c1=[x0+nx*hw,y0,z0+nz*hw];
            const c2=[x1-nx*hw,y1,z1-nz*hw],c3=[x1+nx*hw,y1,z1+nz*hw];
            for(const v of [c0,c1,c2,c2,c1,c3]){pos.push(...v);uv.push(0,0);}
          }
        }
        s+=Math.max(.1,step);
      }
      acc+=seg;
    }
    if(!pos.length)return;
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.computeVertexNormals();batch(material,g);
  }
  function crosswalkAt(pt,dirX,dirZ,roadW,ground,centerY){
    const nx=-dirZ,nz=dirX;
    const stripes=Math.max(4,Math.floor((roadW-1.2)/1.05));
    const span=(stripes-1)*1.02;
    const pos=[],uv=[];
    for(let k=0;k<stripes;k++){
      const lat=-span*.5+k*1.02;
      const cx=pt.x+nx*lat,cz=pt.z+nz*lat;
      if(cx<2||cx>size-2||cz<2||cz>size-2)continue;
      const y=centerY*.62+ground(cx,cz)*.38+.135;
      const halfL=1.25,halfW=.23;
      const p0=[cx-dirX*halfL-nx*halfW,y,cz-dirZ*halfL-nz*halfW];
      const p1=[cx-dirX*halfL+nx*halfW,y,cz-dirZ*halfL+nz*halfW];
      const p2=[cx+dirX*halfL-nx*halfW,y,cz+dirZ*halfL-nz*halfW];
      const p3=[cx+dirX*halfL+nx*halfW,y,cz+dirZ*halfL+nz*halfW];
      for(const v of [p0,p1,p2,p2,p1,p3]){pos.push(...v);uv.push(0,0);}
    }
    if(!pos.length)return;
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.computeVertexNormals();batch(materials.white,g);
  }
  for(const [layer,air] of [[layers.transportation??layers.streets,false],[layers.aeroway,true]]){
    if(!layer)continue;
    for(let i=0;i<layer.length;i++){
      const f=layer.feature(i),p=f.properties,kind=p.class??p.kind??p.type;
      if(f.type!==2||p.brunnel==='tunnel'||(!air&&!/motorway|trunk|primary|secondary|tertiary|minor|residential|service|street|unclassified|track/.test(kind)))continue;
      for(const line of f.loadGeometry()){
        const way=line.map(q=>new T.Vector3(q.x*size/f.extent,0,q.y*size/f.extent));
        if(way.length<2)continue;
        const highway=/motorway|trunk/.test(kind),arterial=/primary|secondary/.test(kind);
        const w=air?(kind==='runway'?46:18):highway?16.2:arterial?11.8:kind==='track'?5.8:7.4;
        const curve=new T.CatmullRomCurve3(way,false,'centripetal'),length=curve.getLength();
        if(length<1)continue;
        const points=curve.getPoints(Math.min(400,Math.max(way.length-1,Math.ceil(length/7))));
        const mid=way[Math.floor(way.length/2)],elev=height(mid.x,mid.z);
        const ground=air?()=>elev:height;
        const smoothY=air?points.map(()=>elev):smoothRoadHeights(points,points.map(pt=>height(pt.x,pt.z)),3,.22);
        if(air)strips.push({points,width:w,elev,name:p.ref??p.name});
        const targetCtx=air?aerowayLayer.ctx:roadLayer.ctx;
        targetCtx.beginPath();
        points.forEach((v,j)=>j?targetCtx.lineTo(v.x,v.z):targetCtx.moveTo(v.x,v.z));
        targetCtx.strokeStyle='#fff';
        targetCtx.lineCap='round';
        targetCtx.lineJoin='round';
        targetCtx.lineWidth=air?w+2:w+1.6;
        targetCtx.stroke();
        ribbon(points,w,0,.095,materials.road,ground,smoothY);
        if(air){
          ribbon(points,.46,0,.13,materials.white,ground,smoothY);
          ribbon(points,.24,w*.46,.13,materials.white,ground,smoothY);
          ribbon(points,.24,-w*.46,.13,materials.white,ground,smoothY);
        }else{
          // Store crisp road polylines for accurate corner minimap rendering
          const compactPts=[];
          for(let j=0;j<points.length;j+=Math.max(1,Math.floor(points.length/24)))compactPts.push([points[j].x,points[j].z]);
          const lastPt=points.at(-1);
          if(compactPts.length&&compactPts.at(-1)[0]!==lastPt.x)compactPts.push([lastPt.x,lastPt.z]);
          minimapRoads.push({points:compactPts,tier:highway?2:arterial?1:0});

          if(highway){
            ribbon(points,.13,.16,.128,materials.yellow,ground,smoothY);
            ribbon(points,.13,-.16,.128,materials.yellow,ground,smoothY);
            dashedRibbon(points,3.6,6.4,.13,w*.24,.128,materials.white,ground,smoothY);
            dashedRibbon(points,3.6,6.4,.13,-w*.24,.128,materials.white,ground,smoothY);
            ribbon(points,.15,w*.465,.128,materials.white,ground,smoothY);
            ribbon(points,.15,-w*.465,.128,materials.white,ground,smoothY);
          }else if(arterial){
            ribbon(points,.12,.14,.128,materials.yellow,ground,smoothY);
            ribbon(points,.12,-.14,.128,materials.yellow,ground,smoothY);
            dashedRibbon(points,3.0,5.2,.12,w*.245,.128,materials.white,ground,smoothY);
            dashedRibbon(points,3.0,5.2,.12,-w*.245,.128,materials.white,ground,smoothY);
            ribbon(points,.13,w*.465,.128,materials.white,ground,smoothY);
            ribbon(points,.13,-w*.465,.128,materials.white,ground,smoothY);
          }else if(kind!=='track'){
            dashedRibbon(points,2.8,4.6,.12,0,.126,materials.yellow,ground,smoothY);
            ribbon(points,.10,w*.465,.126,materials.white,ground,smoothY);
            ribbon(points,.10,-w*.465,.126,materials.white,ground,smoothY);
          }
          if(!highway&&kind!=='track'&&length>30&&points.length>=4){
            const sIdx=Math.min(points.length-2,1);
            const eIdx=Math.max(1,points.length-2);
            const d0=points[sIdx+1].clone().sub(points[sIdx-1]).normalize();
            const d1=points[eIdx+1].clone().sub(points[eIdx-1]).normalize();
            crosswalkAt(points[sIdx],d0.x,d0.z,w,ground,smoothY[sIdx]);
            crosswalkAt(points[eIdx],d1.x,d1.z,w,ground,smoothY[eIdx]);
          }
          roads.push({points,width:w,mode:p.oneway===1?1:p.oneway===-1?2:0,speed:highway?31:arterial?17:12});
          if(highway){
            ribbon(points,.34,w*.5+.16,.18,materials.trim,ground,smoothY);
            ribbon(points,.34,-w*.5-.16,.18,materials.trim,ground,smoothY);
          }else if(kind!=='track'){
            ribbon(points,arterial?1.65:1.25,w*.5+(arterial?.86:.66),.175,materials.sidewalk,ground,smoothY);
            ribbon(points,arterial?1.65:1.25,-w*.5-(arterial?.86:.66),.175,materials.sidewalk,ground,smoothY);
            ribbon(points,.22,w*.5+.09,.205,materials.trim,ground,smoothY);
            ribbon(points,.22,-w*.5-.09,.205,materials.trim,ground,smoothY);
          }
          let next=14,idx=0;for(let j=1;j<points.length;j++){
            next-=points[j].distanceTo(points[j-1]);if(next>0)continue;next+=highway?36:30;
            const v=points[j],d=v.clone().sub(points[j-1]).normalize();
            const side=(idx++%2===0||highway)?1:-1;
            fixtures.push({
              x:v.x-d.z*(w*.5+1.15)*side,
              z:v.z+d.x*(w*.5+1.15)*side,
              angle:Math.atan2(d.z,d.x)+(side<0?Math.PI:0),
              highway,
              arterial,
              variant:idx%4,
            });
          }
        }
      }
    }
  }
  polygons(layers.aeroway,(rings,p)=>{
    if(!['runway','taxiway','apron'].includes(p.class??p.type))return;
    const ring=rings[0],cx=ring.reduce((sum,v)=>sum+v[0],0)/ring.length,cz=ring.reduce((sum,v)=>sum+v[1],0)/ring.length;
    const elev=height(cx,cz);paintMask(aerowayLayer.ctx,rings);
    const g=new T.ShapeGeometry(shape(rings)).rotateX(-Math.PI/2).translate(0,elev+.065,0);
    batch(materials.road,g);strips.push({polygon:ring,elev,width:0,points:[],name:p.ref??p.name});
  });

  const cells=composeSemanticGrid(dimension*dimension,{
    parkAlpha:parkLayer.ctx.getImageData(0,0,dimension,dimension).data,
    waterAlpha:waterLayer.ctx.getImageData(0,0,dimension,dimension).data,
    buildingAlpha:buildingLayer.ctx.getImageData(0,0,dimension,dimension).data,
    roadAlpha:roadLayer.ctx.getImageData(0,0,dimension,dimension).data,
    aerowayAlpha:aerowayLayer.ctx.getImageData(0,0,dimension,dimension).data,
  });
  const heightData=heightLayer.ctx.getImageData(0,0,dimension,dimension).data;
  const gridIdx=(x,z)=>Math.min(dimension-1,Math.max(0,Math.floor(z/size*dimension)))*dimension+Math.min(dimension-1,Math.max(0,Math.floor(x/size*dimension)));
  const cell=(x,z)=>cells[gridIdx(x,z)];

  const coast=computeCoastDistanceField((x,z)=>cell(x,z)===10,size,256,52);
  const shore=(x,z)=>coast[Math.max(0,Math.min(255,Math.floor(z/size*256)))*256+Math.max(0,Math.min(255,Math.floor(x/size*256)))]/255;
  const borders=[];
  const tex=new T.DataTexture(coast,256,256,T.RedFormat);tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearFilter;tex.needsUpdate=true;
  water.uniforms.coast={value:tex};tile.coast=tex;
  for(let z=4;z<size;z+=8)for(let x=4;x<size;x+=8)if(cell(x,z)===4){
    const seed=Math.sin(x*4.75+z*11.13)*43758.5,u=x+(seed-Math.floor(seed)-.5)*7,v=z+Math.sin(seed)*3;
    if(cell(u,v)===4)trees.push({x:u,z:v,seed:Math.abs(Math.sin(seed)),biome:10});
  }
  for(const [material,list] of batches){
    const geometry=mergeGeometries(list);for(const g of list)g.dispose();
    if(geometry){
      geometry.computeBoundingSphere();
      const mesh=new T.Mesh(geometry,material);mesh.castShadow=material===building;
      mesh.receiveShadow=material!==water;group.add(mesh);
      if(material===building||material===materials.spire||material===materials.woodTank)continue;
      const p=geometry.attributes.position,vertices=[];
      for(let i=0;i<p.count;i++){
        const x=p.getX(i),z=p.getZ(i),y=p.getY(i);
        if(Math.min(x,z,size-x,size-z)>size/128 || cell(x,z)===8)continue;
        const offset=y-height(x,z);
        if(Math.abs(offset)<.65)vertices.push(i,offset);
      }
      if(vertices.length)borders.push({geometry,vertices});
    }
  }
  function refreshBorders(){
    for(const {geometry,vertices} of borders){
      const p=geometry.attributes.position;
      for(let k=0;k<vertices.length;k+=2){const i=vertices[k];p.setY(i,height(p.getX(i),p.getZ(i))+vertices[k+1]);}
      p.needsUpdate=true;geometry.computeBoundingSphere();
    }
  }
  return {
    walls,roads,trees,fixtures,strips,cell,shore,refreshBorders,
    minimapRoads,minimapWater,minimapBuildings,
    roofHeight(x,z){const i=gridIdx(x,z)*4;return Math.max(3,heightData[i]*3+heightData[i+1]/80);}
  };
}
function clip(points,size){
  for(const [axis,edge,sign] of [[0,0,1],[1,0,1],[0,size,-1],[1,size,-1]]){
    const out=[];let a=points.at(-1);if(!a)break;
    for(const b of points){
      const insideA=(a[axis]-edge)*sign>=0,insideB=(b[axis]-edge)*sign>=0;
      if(insideA!==insideB){const t=(edge-a[axis])/(b[axis]-a[axis]);out.push(a.map((v,i)=>v+t*(b[i]-v)));}
      if(insideB)out.push(b);a=b;
    }points=out;
  }return points;
}

function subdivideWater(flat,limit){
  const verts=flat.attributes.position,idx=flat.index.array,pos=[],uv=[];
  const p=i=>[verts.getX(i),verts.getZ(i)];
  function triangle(a,b,c){
    const edges=[[a,b,c],[b,c,a],[c,a,b]];
    const length=e=>(e[0][0]-e[1][0])**2+(e[0][1]-e[1][1])**2;
    const [u,v,w]=edges.reduce((best,e)=>length(e)>length(best)?e:best);
    if(length([u,v])>limit*limit){
      const m=[(u[0]+v[0])*.5,(u[1]+v[1])*.5];triangle(u,m,w);triangle(m,v,w);return;
    }
    for(const v of [a,b,c]){pos.push(v[0],0,v[1]);uv.push(0,0);}
  }
  for(let i=0;i<idx.length;i+=3)triangle(p(idx[i]),p(idx[i+1]),p(idx[i+2]));
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.computeVertexNormals();return g;
}
