import * as T from './vendor/three.module.js';

// Material families select genuinely different bay, floor, and 3D facade relief construction.
export const ROW=0, STONE=1, GLASS=2, RIBBON=3, LOFT=4, HOUSE=5, SHED=6, BALCONY=7;
export function architecture(tags,id,ring,tile,height) {
  const area=Math.abs(ring.reduce((a,p,i)=>{const q=ring[(i+1)%ring.length];return a+p[0]*q[1]-q[0]*p[1];},0))*.5;
  let hash=2166136261;
  const key=String(id??[tile.x,tile.y,Math.round(ring[0][0]),Math.round(ring[0][1])].join('/'));
  for(let i=0;i<key.length;i++)hash=Math.imul(hash^key.charCodeAt(i),16777619);
  hash=Math.imul(hash^(hash>>>16),2246822507);
  const seed=((hash^(hash>>>13))>>>0)/4294967296;
  const use=[tags.building,tags.class,tags.use,tags['building:use'],tags['building:material']].join(' ').toLowerCase();
  let kind;
  if(/warehouse|industrial|hangar|supermarket/.test(use))kind=SHED;
  else if(/detached|bungalow|house\b|cabin/.test(use)&&height<17)kind=HOUSE;
  else if(/glass/.test(use))kind=GLASS;
  else if(/brick/.test(use))kind=height>16?LOFT:ROW;
  else if(/apartments|residential|hotel/.test(use)&&height>19)kind=seed<.54?BALCONY:STONE;
  else if(height>50)kind=seed<.30?STONE:seed<.64?GLASS:seed<.86?RIBBON:BALCONY;
  else if(height>18)kind=seed<.34?LOFT:seed<.58?STONE:seed<.82?RIBBON:BALCONY;
  else if(area<240&&height<13)kind=HOUSE;
  else if(area>1800&&height<14)kind=SHED;
  else kind=seed<.42?ROW:seed<.72?LOFT:STONE;
  const levels=Number(tags['building:levels']??tags.levels);
  const floor=levels>0?T.MathUtils.clamp(height/levels,2.45,5.5):[3.05,3.65,3.85,3.55,3.62,2.95,5.2,3.12][kind]*(.95+.12*seed);
  const bay=[2.35,3.15,1.62,2.75,3.48,3.1,5.6,3.52][kind]*(.85+.30*seed);
  return {kind,seed,bay,floor,area};
}

export function wallEdges(ring,base,top,profile,size) {
  const edges=[];
  const signed=ring.reduce((v,p,i)=>{const q=ring[(i+1)%ring.length];return v+p[0]*q[1]-q[0]*p[1];},0);
  const outward=signed>0?1:-1;
  for(let i=0;i<ring.length;i++){
    const [x,z]=ring[i],[xx,zz]=ring[(i+1)%ring.length],length=Math.hypot(xx-x,zz-z);
    if(length<2||(x===xx&&(x===0||x===size))||(z===zz&&(z===0||z===size)))continue;
    const tx=(xx-x)/length,tz=(zz-z)/length;
    edges.push({x,z,tx,tz,nx:tz*outward,nz:-tx*outward,length,base,top,profile});
  }
  return edges;
}

// Nearby walls receive crisp 3D architectural relief: deeper pilasters, mullions, cornices,
// cantilevered balconies, residential porches, and street-level storefront canopies & columns.
export function facadeRelief(scene){
  const root=new T.Group(),material=new T.MeshStandardMaterial({roughness:.64,metalness:.20});
  const mesh=new T.InstancedMesh(new T.BoxGeometry(1,1,1),material,24000);
  mesh.name='USA facade relief';mesh.count=0;mesh.frustumCulled=false;mesh.receiveShadow=true;
  root.add(mesh);scene.add(root);
  const transform=new T.Object3D(),color=new T.Color(),last=new T.Vector3(Infinity,0,0);
  let version=-1,lastRadius=0;
  function update(p,tiles,revision,radius=175){
    if(last.distanceToSquared(p)<12*12&&version===revision&&Math.abs(radius-lastRadius)<15)return;
    version=revision;lastRadius=radius;last.copy(p);root.position.copy(p);mesh.count=0;
    const near=[],pad=radius+35;
    for(const t of tiles){
      if(!t.features||p.x<t.ox-pad||p.z<t.oz-pad||p.x>t.ox+t.size+pad||p.z>t.oz+t.size+pad)continue;
      const lx=p.x-t.ox,lz=p.z-t.oz;
      for(const e of t.features.walls){
        const along=T.MathUtils.clamp((lx-e.x)*e.tx+(lz-e.z)*e.tz,0,e.length);
        const side=(lx-e.x)*e.nx+(lz-e.z)*e.nz;
        if(side < -2)continue;
        const d=Math.hypot(lx-e.x-e.tx*along,lz-e.z-e.tz*along,Math.max(e.base-p.y,0,p.y-e.top));
        if(d<radius)near.push({e,t,d,along});
      }
    }
    near.sort((a,b)=>a.d-b.d);
    for(const {e,t,d,along} of near){
      if(mesh.count>=mesh.instanceMatrix.count)break;
      const {kind,seed,floor,bay}=e.profile;
      const x=t.ox+e.x-p.x,z=t.oz+e.z-p.z;
      const finish=[0x896c59,0xb5a895,0x5f747e,0x868e8f,0x7c5747,0xb6ae9c,0x828881,0xb0afa3][kind];
      const awningColors=[0x2c4c3f,0x6e2b27,0x273b56,0x3c3e44,0x6e4e2d];
      transform.rotation.y=-Math.atan2(e.tz,e.tx);
      function beam(a,b,y,h,depth,tint=finish,offset=0){
        a=Math.max(0,a);b=Math.min(b,e.length);
        if(b-a<.035||h<.025||mesh.count>=mesh.instanceMatrix.count)return;
        const m=(a+b)*.5,out=depth*.5+offset;
        transform.position.set(x+e.tx*m+e.nx*out,y-p.y,z+e.tz*m+e.nz*out);
        transform.scale.set(b-a,h,depth);transform.updateMatrix();mesh.setMatrixAt(mesh.count,transform.matrix);
        color.setHex(tint).multiplyScalar(.76+.30*seed);mesh.setColorAt(mesh.count++,color);
      }
      const low=Math.max(0,Math.floor((p.y-e.base-75)/floor)),high=Math.min(Math.floor((e.top-e.base)/floor),Math.ceil((p.y-e.base+100)/floor));
      const start=Math.max(0,along-105),stop=Math.min(e.length,along+105);
      const coord=e.x*e.tx+e.z*e.tz;
      const first=Math.ceil((coord+start)/bay)*bay-coord;
      if(kind===STONE||kind===GLASS||kind===LOFT||kind===SHED){
        const w=kind===GLASS?.085:kind===SHED?.21:kind===LOFT?.38:.48;
        const y0=e.base+low*floor,y1=Math.min(e.top,e.base+(high+1)*floor);
        for(let a=first;a<=stop;a+=bay)beam(a-w/2,a+w/2,(y0+y1)*.5,y1-y0,kind===STONE?.42:kind===GLASS?.18:.28);
      }
      // Street-level retail awning / marquee canopy + flanking storefront pilasters on urban commercial fronts
      if(d<120&&low===0&&(kind===ROW||kind===LOFT||kind===STONE)&&e.length>5.2&&seed>.24&&e.top-e.base>5.5){
        const awningTint=awningColors[Math.floor(seed*awningColors.length)%awningColors.length];
        beam(.55,e.length-.55,e.base+floor*.95,.28,1.25,awningTint,.02);
        beam(0,e.length,e.base+floor*1.06,.26,.34,finish,0);
        beam(0,.34,e.base+floor*.5,floor,.36,finish,0);
        beam(e.length-.34,e.length,e.base+floor*.5,floor,.36,finish,0);
      }
      for(let story=low;story<=high;story++){
        const y=e.base+story*floor;
        if(y+.28>=e.top)break;
        if(kind===RIBBON||kind===GLASS||kind===STONE&&story%3===0||kind===LOFT){
          beam(0,e.length,y+.14,kind===RIBBON?.52:kind===GLASS?.095:.24,kind===RIBBON?.54:.28);
        }else if(d<115){
          for(let a=first-bay;a<stop;a+=bay){
            const mid=a+bay*.5;
            if(kind===BALCONY&&story>0&&((Math.floor((coord+a)/bay)+Math.floor(seed*17))%3!==0)){
              beam(mid-bay*.41,mid+bay*.41,y+.13,.21,1.05);
              beam(mid-bay*.41,mid+bay*.41,y+1.0,.052,.05,0x4e585f,.98);
              for(const side of [-1,0,1])beam(mid+side*bay*.38-.026,mid+side*bay*.38+.026,y+.56,.86,.05,0x4b5154,.96);
            }else if(kind===ROW||kind===HOUSE){
              // Window sill & upper lintel relief for deeper 3D facade shadow play
              beam(mid-bay*.36,mid+bay*.36,y+floor*.23,.14,.28);
              beam(mid-bay*.36,mid+bay*.36,y+floor*.84,.19,.24);
              if(kind===HOUSE&&story===0&&Math.abs(mid-e.length*.5)<bay*.6){
                beam(mid-1.15,mid+1.15,y+2.72,.16,1.10,0x685947);
                beam(mid-1.05,mid-.93,y+1.36,2.68,.13,0xd8d2c6,.92);
                beam(mid+.93,mid+1.05,y+1.36,2.68,.13,0xd8d2c6,.92);
              }
            }
          }
        }
      }
      if(kind===STONE||kind===ROW||kind===LOFT)beam(0,e.length,e.top-.19,.42,.52);
    }
    mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
  }
  return {update,dispose(){mesh.dispose();mesh.geometry.dispose();material.dispose();root.removeFromParent();}};
}
