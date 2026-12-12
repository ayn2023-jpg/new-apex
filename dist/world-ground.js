import * as T from './vendor/three.module.js';
import {sources,tileURL,fetchTile,pixels,coverURL} from './world-sources.js';
import {computeCoastDistanceField} from './world-elevation.js';

export function groundDetail(material,wet){
  material.onBeforeCompile=s=>{
    s.uniforms.groundWet=wet;
    s.vertexShader='varying vec3 closePos;varying float rangeM;varying vec3 worldN;\n'+s.vertexShader
      .replace('#include <project_vertex>','#include <project_vertex>\nclosePos=position;rangeM=length(mvPosition.xyz);worldN=normalize(normal);');
    s.fragmentShader='varying vec3 closePos;varying float rangeM;varying vec3 worldN;uniform float groundWet;\n'+s.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
      vec3 terrainN=normalize(cross(dFdx(closePos),dFdy(closePos)));
      vec3 weights=pow(abs(terrainN),vec3(4.));weights/=max(.0001,weights.x+weights.y+weights.z);
      vec3 grain=fract(sin(vec3(dot(floor(closePos.yz*10.),vec2(17.3,41.7)),dot(floor(closePos.xz*11.),vec2(21.9,51.2)),dot(floor(closePos.xy*10.),vec2(73.2,13.5))))*4375.54);
      vec3 fineGrain=fract(sin(vec3(dot(floor(closePos.yz*36.),vec2(31.1,67.3)),dot(floor(closePos.xz*38.),vec2(47.2,19.8)),dot(floor(closePos.xy*36.),vec2(53.7,29.1))))*3179.4);
      float closeMask=1.-smoothstep(38.,135.,rangeM);
      float microMask=1.-smoothstep(12.,48.,rangeM);
      float detailNoise=dot(grain-.5,weights)*closeMask*.72+dot(fineGrain-.5,weights)*microMask*.28;
      float slope=1.-clamp(abs(worldN.y),0.,1.);
      // Detect vegetated/grass pixels in linear color space and enrich with natural meadow variation & lawn blade texture
      float lum=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
      float greenness=smoothstep(.003,.042,diffuseColor.g-max(diffuseColor.r*.92,diffuseColor.b*1.02))*smoothstep(.015,.08,lum)*(1.-smoothstep(.45,.78,lum));
      float meadowWave=sin(closePos.x*.052+sin(closePos.z*.039)*1.6)*cos(closePos.z*.048-sin(closePos.x*.035)*1.4);
      float turfBlade=sin(closePos.x*9.2+grain.y*5.2)*cos(closePos.z*9.2+fineGrain.y*4.8);
      vec3 richTurf=mix(vec3(.028,.072,.016),vec3(.062,.118,.026),meadowWave*.5+.5);
      vec3 warmSoil=vec3(.082,.058,.034);
      vec3 grassTone=mix(richTurf,warmSoil,smoothstep(.24,.62,slope)*.55);
      diffuseColor.rgb*=mix(.86,.95,smoothstep(.04,.22,lum));
      diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*.48+grassTone*.56,greenness*(.48+.24*closeMask));
      diffuseColor.rgb*=1.+greenness*turfBlade*.095*microMask;
      // Layered sedimentary rock strata on steep canyon walls and coastal cliffs (linear RGB)
      float strata=sin(closePos.y*2.2+sin(closePos.x*.075+closePos.z*.06)*2.1)*.5+.5;
      vec3 rockCol=mix(vec3(.095,.078,.062),vec3(.195,.148,.105),strata);
      float cliffMask=smoothstep(.24,.62,slope);
      diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*.52+rockCol*.50,cliffMask*.68);
      diffuseColor.rgb*=1.+detailNoise*.24;
      diffuseColor.rgb*=1.-groundWet*.18;
    `).replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\nnormal=normalize(normal+vec3(detailNoise*.13+greenness*turfBlade*.05*microMask,0.,detailNoise*.085));')
      .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.96,greenness*.65*(1.-groundWet));roughnessFactor=mix(roughnessFactor,.30,groundWet*.68);');
  };
}
// Semantic classes use the actual ESA categorical raster; highway labels and
// blue text on cartographic maps are not vector collision geometry.
export async function enrichLandscape(c,materials,onChange){
  const signal=c.controller.signal;
  const requests=await Promise.allSettled([
    fetchTile(tileURL(sources.hydro,14,c.x,c.y),signal,7).then(pixels),
    fetchTile(coverURL(14,c.x,c.y),signal,7).then(pixels),
    fetchTile(tileURL(sources.transport,14,c.x,c.y),signal,8,false).then(pixels)
  ]);
  if(signal.aborted)return;
  const [hydro,cover,transport]=requests.map(r=>r.status==='fulfilled'?r.value:null);
  if(!hydro&&!cover)return;
  const old=c.features.cell,water=[],uv=[],spacing=c.size/96;
  function sample(image,x,z){
    if(!image)return -1;
    return 4*(Math.min(image.height-1,Math.max(0,Math.floor(z/c.size*image.height)))*image.width+Math.min(image.width-1,Math.max(0,Math.floor(x/c.size*image.width))));
  }
  const roadInk=(x,z)=>{const i=sample(transport,x,z);if(i<0)return false;
    const rgba=transport.data;return rgba[i+3]>160&&Math.max(rgba[i],rgba[i+1],rgba[i+2])-Math.min(rgba[i],rgba[i+1],rgba[i+2])>35;};
  const blue=(x,z)=>{const i=sample(hydro,x,z),p=hydro?.data;
    return i>=0&&p[i+3]>170&&p[i+2]>p[i]+22&&p[i+2]>p[i+1]+3;};
  const biome=(x,z)=>{const i=sample(cover,x,z);return i<0||cover.data[i+3]===0?0:cover.data[i];};
  // Only add raster water where vector water is completely absent nearby (prevents stair-step Z-fighting fringes along smooth vector shores).
  const nearVectorWater=(x,z)=>{
    const r=spacing*1.15;
    return old(x,z)===10||old(x+r,z)===10||old(x-r,z)===10||old(x,z+r)===10||old(x,z-r)===10;
  };
  const wet=(x,z)=>{
    if(old(x,z)!==1||nearVectorWater(x,z))return false;
    const b=biome(x,z);
    return b===80||(!b&&blue(x,z)&&blue(x+8,z)&&blue(x,z+8));
  };
  const rawWet=new Uint8Array(96*96);
  for(let j=0;j<96;j++)for(let i=0;i<96;i++){
    const u=(i+.5)*spacing,v=(j+.5)*spacing;
    if(wet(u,v))rawWet[j*96+i]=1;
  }
  // Remove single-cell noise speckles so rural ponds/lakes look coherent rather than jagged confetti.
  const wetCells=new Uint8Array(96*96);
  for(let j=0;j<96;j++)for(let i=0;i<96;i++){
    const idx=j*96+i;
    if(!rawWet[idx])continue;
    let neighbors=0;
    if(i>0&&rawWet[idx-1])neighbors++;
    if(i<95&&rawWet[idx+1])neighbors++;
    if(j>0&&rawWet[idx-96])neighbors++;
    if(j<95&&rawWet[idx+96])neighbors++;
    if(neighbors>=2)wetCells[idx]=1;
  }
  for(let j=0;j<96;j++)for(let i=0;i<96;i++){
    const x=i*spacing,z=j*spacing,u=x+spacing/2,v=z+spacing/2;
    if(wetCells[j*96+i]){
      for(const [dx,dz] of [[0,0],[0,1],[1,1],[0,0],[1,1],[1,0]]){
        const a=x+dx*spacing,b=z+dz*spacing;water.push(a,c.height(a,b)+.15,b);uv.push(dx,dz);
      }
    }else if(old(u,v)===1&&biome(u,v)===10&&!roadInk(u,v)){
      c.features.trees.push({x:u,z:v,seed:Math.abs(Math.sin(i*.73+j*1.34))});
    }
  }
  c.features.trees=c.features.trees.filter(p=>!roadInk(p.x,p.z)&&!wetCells[Math.min(95,Math.max(0,Math.floor(p.z/spacing)))*96+Math.min(95,Math.max(0,Math.floor(p.x/spacing)))]);
  c.features.cell=(x,z)=>{const k=old(x,z);if(k!==1)return k;
    const i=Math.min(95,Math.max(0,Math.floor(x/spacing))),j=Math.min(95,Math.max(0,Math.floor(z/spacing)));
    return wetCells[j*96+i]?10:k;};
  if(water.length){
    // Recompute smooth shore distance field (never overwrite with raw 0/255!)
    const updatedCoast=computeCoastDistanceField((x,z)=>c.features.cell(x,z)===10,c.size,256,52);
    c.coast.image.data.set(updatedCoast);
    c.coast.needsUpdate=true;
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(water,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.computeVertexNormals();c.group.add(new T.Mesh(g,c.waterMaterial));
  }
  onChange();
}
export async function reliefTexture(t){
  const signal=t.controller.signal;
  // Relief sources provide lighting only. Elevations always come from Terrarium.
  const y=t.y>>1,x=t.x>>1,z=14;
  let relief;
  try{relief=await pixels(await fetchTile(tileURL(sources.relief,z,x,y),signal,9));}
  catch{signal.throwIfAborted();relief=await pixels(await fetchTile(tileURL(sources.hillshade,z,x,y),signal,9,false));}
  const normal=await pixels(await fetchTile(tileURL(sources.normals,z,x,y),signal,9));
  signal.throwIfAborted();
  const w=128,bytes=new Uint8Array(4*w*w);
  for(let j=0;j<w;j++)for(let i=0;i<w;i++){
    const u=((t.x%2)+(i+.5)/w)/2,v=((t.y%2)+1-(j+.5)/w)/2;
    const at=p=>4*(Math.floor(v*p.height)*p.width+Math.floor(u*p.width));
    const a=at(normal),b=at(relief),k=(j*w+i)*4,shade=(relief.data[b]-128)*.09;
    bytes[k]=128+(normal.data[a]-128)*.6+shade;bytes[k+1]=128-(normal.data[a+1]-128)*.6;bytes[k+2]=245;bytes[k+3]=255;
  }
  const tex=new T.DataTexture(bytes,w,w);tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearFilter;tex.needsUpdate=true;return tex;
}
