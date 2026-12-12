import {mergeGeometries} from './vendor/utils/BufferGeometryUtils.js';
import * as T from './vendor/three.module.js';

export function worldMaterials(roofs){
  const time={value:0},wet={value:0},night={value:0},wake={value:new T.Vector4()},heading={value:0};
  const sunDir={value:new T.Vector3(-.52,.62,.46).normalize()};
  const sunColor={value:new T.Color(0xffe6c4)};
  const horizonColor={value:new T.Color(0x9fbcd0)};
  const zenithColor={value:new T.Color(0x1f5596)};
  const fogDensity={value:.000008};
  const sunset={value:0};
  const common={
    time,wet,night,wake,heading,sunDir,sunColor,horizonColor,zenithColor,fogDensity,sunset,
    origin:{value:new T.Vector2()},
    trail:{value:Array.from({length:12},()=>new T.Vector4(0,0,-1e5,0))}
  };
  const standard=(color,roughness,metalness=0)=>new T.MeshStandardMaterial({color,roughness,metalness,side:T.DoubleSide});
  const building=standard(0xeae6dc,.74);
  const loader=new T.TextureLoader();
  const facades=['masonry','facade-glass'].map(name=>{
    const tex=loader.load(new URL('./assets/'+name+'.webp',import.meta.url).href);
    tex.colorSpace=T.SRGBColorSpace;tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.anisotropy=4;return tex;
  });
  building.addEventListener('dispose',()=>facades.forEach(tex=>tex.dispose()));
  building.onBeforeCompile=function(s){
    s.uniforms.roofDetail={value:roofs.map};s.uniforms.roofCenter={value:roofs.center};s.uniforms.tileBase={value:this.userData.base};
    s.uniforms.brickMap={value:facades[0]};s.uniforms.glassMap={value:facades[1]};
    s.uniforms.roofAtlas={value:this.userData.roofAtlas};s.uniforms.footprintSpan={value:this.userData.span};
    s.uniforms.dark=night;s.uniforms.uSunDir=sunDir;s.uniforms.uSunColor=sunColor;s.uniforms.uHorizon=horizonColor;
    s.vertexShader='attribute vec4 facadeClass;attribute float streetLevel;varying vec4 styleId;varying float heightAboveStreet;varying vec3 roomPos;varying vec3 face;varying vec3 eyeDir;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nstyleId=facadeClass;heightAboveStreet=position.y-streetLevel;roomPos=position;face=normal;eyeDir=cameraPosition-(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader='uniform sampler2D brickMap,glassMap,roofAtlas,roofDetail;uniform vec2 tileBase,roofCenter;uniform float footprintSpan,dark;uniform vec3 uSunDir,uSunColor,uHorizon;varying vec4 styleId;varying float heightAboveStreet;varying vec3 roomPos;varying vec3 face;varying vec3 eyeDir;\n'+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
    vec3 n=normalize(face);vec3 tangent=normalize(vec3(-n.z+.0001,0.,n.x));
    float kind=styleId.x,variation=styleId.y;
    bool rows=kind<.5,stoneBlock=kind>.5&&kind<1.5,curtainWall=kind>1.5&&kind<2.5;
    bool ribbonBlock=kind>2.5&&kind<3.5,loft=kind>3.5&&kind<4.5;
    bool house=kind>4.5&&kind<5.5,shed=kind>5.5&&kind<6.5,apartment=kind>6.5;
    float tower=float(curtainWall||ribbonBlock),masonry=float(rows||loft);
    vec2 bay=vec2(dot(tangent,roomPos)/styleId.z,heightAboveStreet/styleId.w);
    vec2 uv=fract(bay),border=min(uv,1.-uv);
    vec2 frame=curtainWall?vec2(.022,.036):ribbonBlock?vec2(.032,.20):loft?vec2(.10,.13):house?vec2(.21,.22):apartment?vec2(.14,.12):vec2(.18,.20);
    bool shop=heightAboveStreet<styleId.w*1.12 && (loft||stoneBlock||rows||apartment)&&variation>.28;
    if(shop)frame=vec2(.065,.09);
    vec2 aa=clamp(fwidth(bay),vec2(.001),vec2(.19));
    vec2 edge=smoothstep(frame-aa,frame+aa,border);
    float pane=edge.x*edge.y*(1.-smoothstep(.25,.7,abs(n.y)));
    float seed=fract(sin(dot(floor(bay),vec2(23.17,71.7)))*4375.6);
    float seed2=fract(sin(dot(floor(bay)+11.3,vec2(91.3,37.1)))*2911.4);
    vec3 ray=normalize(eyeDir);
    vec2 through=-vec2(dot(ray,tangent),ray.y)/max(.16,abs(dot(ray,n)));
    float recess=curtainWall?.085:loft?.34:.25;
    vec2 inner=uv+through*recess/styleId.zw;
    float jamb=1.-smoothstep(.0,.042,min(min(inner.x-frame.x,1.-frame.x-inner.x),min(inner.y-frame.y,1.-frame.y-inner.y)));
    vec2 back=clamp(inner+through*(.18+.52*seed),0.,1.);
    if(shed)pane*=step(.66,uv.y)*step(.26,seed);
    if(house)pane*=step(.06,seed);
    vec3 roomWall=mix(vec3(.085,.135,.165),vec3(.30,.25,.19),step(.24,back.y));
    roomWall*=1.-.32*step(.88,abs(back.x-.5)*2.);
    float furniture=step(.15,back.x)*step(back.x,.72)*step(back.y,.36);
    float ceilingLamp=1.-smoothstep(.04,.16,abs(back.y-.84))*smoothstep(.15,.45,abs(back.x-.5));
    float deskLamp=1.-smoothstep(.02,.095,length(back-vec2(.72,.50)));
    vec3 room=mix(roomWall,vec3(.11,.075,.048),furniture);
    float occupied=smoothstep(.28,.72,seed);
    float blinds=smoothstep(.03,.08,abs(fract(back.y*7.5+seed)-.5))*(1.-smoothstep(.3,1.,fwidth(back.y)*7.5));
    room=mix(room,vec3(.33,.32,.29)*(.84+.16*blinds),step(seed,.28)*step(.28+seed,back.y));
    vec3 lightTemp=mix(vec3(1.,.74,.42),vec3(.78,.89,1.),step(.66,seed2));
    room+=lightTemp*(deskLamp*.75+ceilingLamp*.48)*occupied*(.18+.95*dark);
    if(shop)room=mix(room,vec3(.42,.31,.20)*(1.+.7*seed2),.55);
    float brick=fract(roomPos.y*3.8);
    float joint=fract(dot(tangent,roomPos)*1.68+.5*mod(floor(roomPos.y*3.8),2.));
    float mortar=max(1.-smoothstep(.01,.085+fwidth(bay.y),brick),1.-smoothstep(.008,.047+fwidth(bay.x),joint))*masonry;
    mortar*=1.-smoothstep(.06,.31,max(fwidth(bay.x),fwidth(bay.y)));
    vec3 wall=mix(vec3(.58,.59,.57),vec3(.53,.31,.22),masonry);
    wall=mix(wall,vec3(.70,.67,.62),mortar*.45);
    float grazing=pow(1.-clamp(abs(dot(ray,n)),0.,1.),3.4);
    vec2 wallMeters=vec2(dot(tangent,roomPos),roomPos.y);
    vec3 stone=texture2D(brickMap,wallMeters*vec2(.53,1.06)).rgb;
    wall*=mix(vec3(1.),.60+1.06*stone,.56+.38*masonry);
    wall*=mix(vec3(.82,.80,.74),vec3(1.14,1.07,1.01),variation);
    vec3 reflected=reflect(-ray,n);
    float angle=atan(reflected.z,reflected.x);
    vec2 facingUV=vec2(angle*.72+variation,reflected.y*.67+.3);
    vec3 reflectedCity=texture2D(glassMap,facingUV).rgb;
    vec3 glassTint=mix(mix(vec3(.24,.46,.66),vec3(.56,.52,.44),step(.5,variation)),vec3(.28,.52,.48),smoothstep(.65,.95,variation));
    vec3 skyReflect=mix(uHorizon*.82,vec3(.20,.42,.68),smoothstep(0.,.75,max(0.,reflected.y)));
    float sunGlint=pow(max(0.,dot(reflected,uSunDir)),56.)*(1.-dark)*.88;
    vec3 reflection=(reflectedCity*.78+skyReflect*.56)*glassTint+uSunColor*sunGlint;
    vec3 glazing=mix(room*.46,reflection,(.54+.42*grazing)*(.84+.16*tower))*(1.-dark*.60);
    float spandrel=(1.-smoothstep(.035,.078+aa.y,border.y))*tower;
    wall=mix(wall,glassTint*.32,spandrel);
    float curtain=float(curtainWall);
    float ribbons=float(ribbonBlock);
    vec3 blueGlass=mix(vec3(.09,.22,.34),vec3(.28,.48,.62),reflectedCity.r);
    glazing=mix(glazing,(blueGlass*(.68+.58*max(0.,reflected.y))+uSunColor*sunGlint*.92)*(1.-dark*.68),curtain*.56);
    wall=mix(wall,glazing*.86,curtain*.90);
    wall=mix(wall,vec3(.22,.24,.26),ribbons*.64);
    float floorBand=1.-smoothstep(.04,.085+aa.y,border.y);
    float pilaster=1.-smoothstep(.02,.075+aa.x,border.x);
    wall+=floorBand*(ribbons*.13+curtain*.05)+pilaster*(float(stoneBlock)*.07);
    if(rows||loft)wall*=mix(vec3(.74,.44,.32),vec3(1.16,.84,.64),variation);
    if(stoneBlock)wall*=mix(vec3(.82,.74,.62),vec3(1.14,1.09,1.01),variation);
    if(house)wall=mix(vec3(.36,.44,.45),vec3(.76,.64,.50),variation)*(.72+.28*smoothstep(.0,.16,fract(heightAboveStreet*5.6)));
    if(shed)wall=mix(vec3(.44,.47,.46),vec3(.52,.41,.31),variation)*(.84+.16*cos(wallMeters.x*35.)*(1.-smoothstep(.04,.20,fwidth(wallMeters.x))));
    float bar=loft?min(abs(fract(uv.x*3.)-.5),abs(uv.y-.56)):abs(uv.x-.5);
    float mullion=(1.-smoothstep(.009,.009+aa.x,bar))*float(!shed&&!curtainWall);
    glazing=mix(glazing,wall*.30,mullion*.88);
    glazing=mix(glazing,wall*(.38+.24*max(0.,dot(ray,n))),jamb*.88);
    if(shop)wall*=mix(.46,.95,smoothstep(.08,.22,uv.y));
    float floorDirt=1.-smoothstep(0.,1.7,heightAboveStreet);
    vec3 side=mix(wall*(1.-floorDirt*.26),glazing,pane);
    float seam=max(1.-smoothstep(.006,.017+aa.x,border.x),1.-smoothstep(.006,.021+aa.y,border.y));
    side=mix(side,vec3(.20,.23,.26),tower*seam*.66);
    vec2 roofUV=vec2(roomPos.x/footprintSpan,1.-roomPos.z/footprintSpan);
    vec4 photo=texture2D(roofAtlas,roofUV);
    vec2 subTile=roomPos.xz/footprintSpan*16.;
    if(all(lessThan(abs(floor(subTile)+tileBase-roofCenter),vec2(1.5)))&&n.y>.65){
      vec2 detailUV=subTile*.25;vec4 detail=texture2D(roofDetail,vec2(detailUV.x,1.-detailUV.y));
      photo=mix(photo,detail,detail.a);
    }
    vec3 shingle=mix(vec3(.22,.20,.19),vec3(.40,.28,.21),variation)*(.86+.14*fract(sin(dot(floor(roomPos.xz*4.),vec2(12.9,78.2)))*4375.5));
    vec3 baseRoof=house?shingle:vec3(.26+.16*variation)*(.84+.28*stone.r);
    vec3 roofing=mix(baseRoof,photo.rgb,photo.a*(house?.35:.90));
    diffuseColor.rgb*=mix(side,roofing,smoothstep(.42,.82,n.y));
    `).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,mix(.16,.09,curtain),pane);')
      .replace('#include <metalnessmap_fragment>','#include <metalnessmap_fragment>\nmetalnessFactor=mix(.06,mix(.46,.78,curtain),pane);')
      .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n totalEmissiveRadiance+=pane*(dark*step(.54,seed)*room*2.8+float(shop)*vec3(1.,.74,.40)*(.12+.55*dark));');
  };

  // Weathered American asphalt shader with tire wear tracks, tar crack-seals, expansion joints, and recessed potholes
  const road=standard(0x3f434a,.86);
  road.polygonOffset=true;road.polygonOffsetFactor=-2;road.polygonOffsetUnits=-2;
  road.onBeforeCompile=s=>{
    s.uniforms.wet=wet;
    s.uniforms.uOrigin=common.origin;
    s.vertexShader='varying vec3 pavement;varying vec2 worldPave;varying float meters;varying vec2 roadUv;uniform vec2 uOrigin;\n'+s.vertexShader
      .replace('#include <project_vertex>','#include <project_vertex>\npavement=position;vec4 wpRoad=modelMatrix*vec4(position,1.);worldPave=wpRoad.xz+uOrigin;meters=length(mvPosition.xyz);roadUv=uv;');
    s.fragmentShader='uniform float wet;varying vec3 pavement;varying vec2 worldPave;varying float meters;varying vec2 roadUv;\n'+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
    vec2 p=worldPave;float closeDetail=1.-smoothstep(48.,135.,meters);
    float grain=fract(sin(dot(floor(p*24.),vec2(12.81,78.23)))*4375.1);
    float micro=fract(sin(dot(floor(p*64.),vec2(41.2,17.9)))*2713.7);
    float patchTone=(sin(p.x*.09+cos(p.y*.07)*1.4)*cos(p.y*.08-sin(p.x*.06)))*.048;
    float tireWear=exp(-pow((abs(roadUv.x-.5)-.22)*8.5,2.))*.13;
    // Expansion joint transverse seams (~18.5 m)
    float joint=1.-smoothstep(.0,.14,abs(mod(p.x*.707+p.y*.707,18.5)-9.25));
    // Deterministic weathered tar cracks
    float crackField=abs(sin(p.x*.52+sin(p.y*.48)*1.8)+cos(p.y*.46-sin(p.x*.39)*1.5));
    float tarCrack=(1.-smoothstep(.0,.032,crackField))*smoothstep(.35,.75,sin(p.x*.05+p.y*.04))*closeDetail;
    // Recessed weathered pothole bowls (visual cues matching physics road-surface cells)
    vec2 pCell=floor(p/14.);
    float pSeed=fract(sin(dot(pCell,vec2(127.1,311.7)))*43758.5453);
    float pBowl=0.;float pRim=0.;vec2 pGrad=vec2(0.);
    if(pSeed<.16){
      vec2 pOff=vec2(fract(sin(dot(pCell+17.,vec2(269.5,183.3)))*43758.5),fract(sin(dot(pCell+53.,vec2(113.5,271.9)))*43758.5));
      vec2 pCenter=(pCell+.18+.64*pOff)*14.;
      vec2 dv=p-pCenter;
      float pr=.48+.44*fract(pSeed*19.3);
      float pd=length(dv*vec2(1.,1.18+sin(pSeed*9.)*.2));
      float pt=clamp(1.-pd/pr,0.,1.);
      pBowl=pt*pt*(3.-2.*pt)*closeDetail;
      pRim=smoothstep(.12,.38,pt)*(1.-smoothstep(.38,.68,pt))*closeDetail;
      pGrad=normalize(dv+vec2(.001))*pRim*.38;
    }
    float puddle=smoothstep(.12,.74,sin(p.x*.21+cos(p.y*.16))*cos(p.y*.27))*wet;
    puddle=max(puddle,pBowl*wet*.9);
    diffuseColor.rgb*=1.-tireWear+patchTone+closeDetail*((grain-.5)*.14+(micro-.5)*.08)-.28*puddle;
    diffuseColor.rgb*=1.-joint*.24*closeDetail-tarCrack*.38;
    // Pothole interior exposes darker coarse crushed-stone aggregate & lighter chipped rim
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.07,.068,.064)*(.7+.5*grain),pBowl*.78);
    diffuseColor.rgb+=vec3(.06,.058,.054)*pRim;
    `).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n roughnessFactor=mix(roughnessFactor,.08,puddle);roughnessFactor=mix(roughnessFactor,.97,pBowl*(1.-wet));')
    .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n normal=normalize(normal+vec3((grain-.5)*.045*closeDetail+pGrad.x,0.,(micro-.5)*.028*closeDetail+pGrad.y));');
  };

  // Dynamic, visibly moving, variable US water shader with directional currents,
  // multi-swell Gerstner waves, turquoise-to-sapphire depth scatter, living shore surf, & aerial clarity.
  const water=new T.ShaderMaterial({side:T.DoubleSide,transparent:true,depthWrite:false,forceSinglePass:true,uniforms:common,
    vertexShader:`varying vec3 sea;varying vec2 localWater;uniform float time,wet;uniform vec2 origin;void main(){
      localWater=position.xz;vec4 wp=modelMatrix*vec4(position,1.);sea=wp.xyz;vec2 p=wp.xz+origin;
      float dist=length(cameraPosition-wp.xyz);
      float damp=1.-smoothstep(220.,2200.,dist);
      float a=dot(p,vec2(.28,.21))-time*1.85+sin(dot(p,vec2(-.085,.104))+time*.55)*.62;
      float b=dot(p,vec2(-.26,.54))+time*2.35;
      float c=dot(p,vec2(.72,-.39))-time*3.05;
      float wave=(.18*sin(a)+.042*sin(2.*a+.45)+.095*sin(b)+.042*sin(c))*(1.+wet*.65)*damp;
      wp.y+=wave;
      wp.xz+=vec2(.13,.09)*cos(a)*damp;
      gl_Position=projectionMatrix*viewMatrix*wp;}`,
    fragmentShader:`varying vec3 sea;varying vec2 localWater;
    uniform sampler2D coast;uniform float tileSize;uniform vec4 trail[12];
    uniform float time,night,wet,heading,fogDensity,sunset;
    uniform vec4 wake;uniform vec2 origin;
    uniform vec3 sunDir,sunColor,horizonColor,zenithColor;
    void main(){
      vec2 p=sea.xz+origin;
      float viewDist=length(cameraPosition-sea);
      vec3 V=normalize(cameraPosition-sea);
      vec2 flow=vec2(cos(p.y*.0045+time*.04),sin(p.x*.0045-time*.035))*time*1.35;
      vec2 fp=p+flow;
      vec2 wind=normalize(vec2(.84,.46));
      vec2 n=vec2(0.);
      float distAtten=1.-smoothstep(320.,6400.,viewDist);
      for(int i=0;i<6;i++){
        float fi=float(i);
        float freq=.14+fi*fi*.20+.15*fi;
        float speed=1.45+fi*.68;
        float phase=dot(fp,wind)*freq-time*speed+sin(dot(p,vec2(-wind.y,wind.x))*freq*.38+time*.45)*.72;
        float aa=1.-smoothstep(.45,2.4,fwidth(phase));
        n+=wind*cos(phase)*(.112/(1.+fi*.82))*(1.+wet*.45)*aa;
        wind=mat2(.62,-.78,.78,.62)*wind;
      }
      float broadSwell=sin(dot(p,vec2(.028,.019))-time*.72+sin(p.y*.012)*1.6);
      float crossCurrent=sin(dot(p,vec2(-.018,.034))+time*.54+broadSwell*.85);
      n+=vec2(broadSwell*.032,crossCurrent*.028)*(1.-smoothstep(900.,9500.,viewDist));
      n*=distAtten*.85+.15;
      vec2 forward=vec2(sin(heading),cos(heading)),d=p-wake.xy;
      float behind=-dot(d,forward);
      float across=dot(d,vec2(forward.y,-forward.x));
      float wakeMask=smoothstep(0.,3.5,behind)*(1.-smoothstep(7.,68.,behind))*wake.z;
      float ripple=sin(behind*1.75-time*4.8)*exp(-abs(across)*.22);
      n+=forward*ripple*wakeMask*.18;
      vec3 N=normalize(vec3(n.x*1.18,1.,n.y*1.18));
      float NoV=clamp(dot(N,V),0.001,1.);
      float fres=0.024+0.976*pow(1.-NoV,4.6);
      vec2 uv=clamp(localWater/tileSize,vec2(.004),vec2(.996));
      vec2 off=vec2(3.2/tileSize,0.);
      float deep=(texture2D(coast,uv).r*.4+
        (texture2D(coast,clamp(uv+off,vec2(.004),vec2(.996))).r+
         texture2D(coast,clamp(uv-off,vec2(.004),vec2(.996))).r+
         texture2D(coast,clamp(uv+off.yx,vec2(.004),vec2(.996))).r+
         texture2D(coast,clamp(uv-off.yx,vec2(.004),vec2(.996))).r)*.15);
      float patchVar=.5+.5*(broadSwell*.55+crossCurrent*.45);
      vec3 shallowCol=mix(vec3(.095,.34,.33),vec3(.14,.38,.34),patchVar);
      vec3 midCol=mix(vec3(.022,.16,.21),vec3(.036,.21,.24),patchVar);
      vec3 deepCol=mix(vec3(.010,.058,.118),vec3(.016,.085,.148),patchVar);
      vec3 waterBody=mix(shallowCol,midCol,smoothstep(.04,.38,deep));
      waterBody=mix(waterBody,deepCol,smoothstep(.34,.92,deep));
      float sss=pow(max(0.,dot(V,-sunDir+N*.55)),2.6)*max(0.,n.x+n.y+.38)*(1.-night)*.24;
      waterBody+=vec3(.05,.24,.22)*sss;
      vec3 R=reflect(-V,N);
      float reflY=clamp(R.y,0.,1.);
      vec3 skyRefl=mix(horizonColor*.95,zenithColor*1.16,pow(reflY,.52));
      skyRefl=mix(skyRefl,vec3(.02,.042,.078),night*.88);
      vec3 color=mix(waterBody,skyRefl,clamp(fres*.88+.07,0.,1.));
      vec3 H=normalize(sunDir+V);
      float NoH=max(0.,dot(N,H));
      float specTight=pow(NoH,460.)*3.1;
      float specBroad=pow(NoH,42.)*.42;
      color+=sunColor*(specTight+specBroad)*(1.-night*.92)*(1.-wet*.50);
      float shoreline=1.-smoothstep(.015,.26,deep);
      float waveNoise=sin(p.x*.15+sin(p.y*.12)*1.7)*cos(p.y*.17-time*.68);
      float surfBands=smoothstep(.18,.86,sin(deep*28.-time*2.65+waveNoise*2.4));
      float edgeFoam=(1.-smoothstep(0.,.06,deep))*.72+shoreline*surfBands*.62;
      float foam=edgeFoam*(1.-smoothstep(320.,3200.,viewDist));
      foam+=(1.-smoothstep(.0,1.65,abs(abs(across)-max(0.,behind)*.25-1.35)))*wakeMask;
      for(int i=0;i<12;i++){
        float age=time-trail[i].z;
        if(age>=0.&&age<5.){
          float reach=length(p-trail[i].xy);
          foam+=.22*trail[i].w*(1.-smoothstep(.3,1.7,abs(reach-age*2.4)))*(1.-age*.2);
        }
      }
      float chop=smoothstep(.11,.24,length(n))*(.18+wet*.38)*smoothstep(.18,.55,deep)*(1.-smoothstep(260.,1800.,viewDist));
      float currentStreak=smoothstep(.76,.96,sin(dot(p,vec2(.045,-.032))-time*.95+broadSwell*2.2))*.09*smoothstep(.25,.7,deep);
      foam=clamp(foam+chop+currentStreak,0.,1.);
      vec3 foamCol=mix(vec3(.90,.95,.97),vec3(.98,.86,.75),sunset*.52)*(1.-night*.78);
      color=mix(color*(1.-night*.68),foamCol,foam*.86);
      float fogFactor=1.-exp(-pow(viewDist*max(fogDensity,.0000045),2.));
      vec3 fogCol=mix(horizonColor,vec3(.032,.048,.075),night);
      color=mix(color,fogCol,clamp(fogFactor,0.,1.));
      float opacity=mix(.48,.985,smoothstep(0.,.52,deep));
      opacity=mix(opacity,1.,clamp(fres*1.2+foam*.75+fogFactor,0.,1.));
      gl_FragColor=vec4(color,opacity);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`});

  const white=standard(0xf5f4ec,.58);white.polygonOffset=true;white.polygonOffsetFactor=-3;white.polygonOffsetUnits=-3;
  const yellow=standard(0xf0bd45,.64);yellow.polygonOffset=true;yellow.polygonOffsetFactor=-3;yellow.polygonOffsetUnits=-3;
  const sidewalk=standard(0xb9b4a8,.88,.04);
  sidewalk.polygonOffset=true;sidewalk.polygonOffsetFactor=-1;sidewalk.polygonOffsetUnits=-1;
  sidewalk.onBeforeCompile=s=>{
    s.vertexShader='varying vec3 swPos;\n'+s.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nswPos=position;');
    s.fragmentShader='varying vec3 swPos;\n'+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      float slab=max(1.-smoothstep(.02,.05,abs(fract(swPos.x*.52)-.5)),1.-smoothstep(.02,.05,abs(fract(swPos.z*.52)-.5)));
      float speckle=fract(sin(dot(floor(swPos.xz*18.),vec2(12.9,78.2)))*4375.5);
      diffuseColor.rgb*=(.92+.11*speckle)*(1.-slab*.14);
    `);
  };
  return {
    building,water,road,sidewalk,
    roofVent:standard(0x42484d,.80,.18),
    spire:standard(0xb9c2c8,.32,.78),
    woodTank:standard(0x70553e,.88,.04),
    white,
    yellow,
    trim:standard(0x9b9588,.84,.08),
    common
  };
}

function makeGrassTexture(){
  const c=document.createElement('canvas');c.width=128;c.height=128;
  const ctx=c.getContext('2d');
  ctx.clearRect(0,0,128,128);
  for(let i=0;i<26;i++){
    const bx=12+i*4.2+Math.sin(i*3.7)*3;
    const h=54+Math.abs(Math.sin(i*2.1))*62;
    const lean=(Math.sin(i*4.3))*20;
    const grad=ctx.createLinearGradient(bx,128,bx+lean,128-h);
    grad.addColorStop(0,'#243b18');
    grad.addColorStop(0.55,'#3f6327');
    grad.addColorStop(1,'#678c3a');
    ctx.strokeStyle=grad;
    ctx.lineWidth=3.6;
    ctx.lineCap='round';
    ctx.beginPath();
    ctx.moveTo(bx,128);
    ctx.quadraticCurveTo(bx+lean*.45,128-h*.55,bx+lean,128-h);
    ctx.stroke();
  }
  const tex=new T.CanvasTexture(c);
  tex.colorSpace=T.SRGBColorSpace;
  return tex;
}

export function detailBubble(scene){
  const root=new T.Group();scene.add(root);
  const parts=[];
  function pool(geometry,color,max,roughness=.85,metalness=0,extra=null){
    const mat=new T.MeshStandardMaterial({color,roughness,metalness,...(extra??{})});
    const mesh=new T.InstancedMesh(geometry,mat,max);mesh.count=0;mesh.frustumCulled=false;
    root.add(mesh);parts.push(mesh);return mesh;
  }
  function cast(list){
    const geometry=mergeGeometries(list);for(const part of list)part.dispose();return geometry;
  }
  // Smooth organic foliage (subdivision 2 on hero canopy lobes so trees never look blocky!)
  const crowns=pool(cast([
    new T.IcosahedronGeometry(.82,2).scale(1.14,.74,1.06).translate(0,.22,0),
    new T.IcosahedronGeometry(.64,1).scale(1.08,.70,.98).translate(.56,-.06,.28),
    new T.IcosahedronGeometry(.60,1).scale(.98,.74,1.10).translate(-.52,-.04,.34),
    new T.IcosahedronGeometry(.62,1).scale(1.06,.68,1.02).translate(.18,-.10,-.54),
    new T.IcosahedronGeometry(.56,1).scale(.96,.72,.94).translate(-.40,-.12,-.40),
    new T.IcosahedronGeometry(.52,1).scale(.94,.66,.94).translate(.05,.66,.04),
  ]),0xffffff,2400,.90);
  const trunks=pool(cast([
    new T.CylinderGeometry(.13,.27,1,8),
    new T.CylinderGeometry(.06,.11,.46,6).rotateZ(.48).translate(.16,.44,.04),
    new T.CylinderGeometry(.055,.10,.44,6).rotateZ(-.44).rotateY(2.1).translate(-.14,.42,.08),
    new T.CylinderGeometry(.055,.095,.42,6).rotateX(.42).translate(.02,.46,-.12),
  ]),0x483a2d,2400,.95);
  // Subtropical coastal Palm Trees
  const palmFrondParts=[new T.SphereGeometry(.22,8,6).scale(1,.78,1).translate(0,-.08,0)];
  for(let i=0;i<10;i++){
    const a=i/10*Math.PI*2+(i%2)*.14;
    const lift=(i%2)?.22:.04;
    palmFrondParts.push(
      new T.BoxGeometry(.85,.045,.26).rotateZ(.24+lift).translate(.40,.14+lift*.2,0).rotateY(a),
      new T.BoxGeometry(.95,.038,.22).rotateZ(-.22+lift*.4).translate(1.18,.12+lift*.15,0).rotateY(a),
      new T.BoxGeometry(.82,.028,.14).rotateZ(-.78+lift*.25).translate(1.86,-.28+lift*.1,0).rotateY(a)
    );
  }
  const palmCrowns=pool(cast(palmFrondParts),0xffffff,900,.84);
  const palmTrunks=pool(cast([
    new T.CylinderGeometry(.125,.20,.34,8).translate(0,.17,0),
    new T.CylinderGeometry(.105,.13,.34,8).rotateZ(.07).translate(.025,.50,0),
    new T.CylinderGeometry(.088,.11,.34,8).rotateZ(.13).translate(.07,.82,0),
  ]),0x756652,900,.94);
  // Northern / Mountain Conifer Pines & Spruces (Minnesota, Seattle, Rockies, Anchorage)
  const coniferCrowns=pool(cast([
    new T.ConeGeometry(.78,1.18,9).translate(0,-.25,0),
    new T.ConeGeometry(.64,1.10,9).translate(0,.28,0),
    new T.ConeGeometry(.46,.96,9).translate(0,.78,0),
    new T.ConeGeometry(.26,.68,9).translate(0,1.22,0),
  ]),0xffffff,1800,.92);

  const bushes=pool(cast([
    new T.IcosahedronGeometry(.62,1).scale(1.22,.64,1.14),
    new T.IcosahedronGeometry(.48,1).scale(1.08,.58,.96).translate(.42,-.06,.22),
    new T.IcosahedronGeometry(.46,1).scale(1.02,.56,1.08).translate(-.36,-.08,-.18),
  ]),0xffffff,1800,.92);
  const rocks=pool(new T.IcosahedronGeometry(1,1),0xffffff,700,.94);
  const grassTex=makeGrassTexture();
  const grass=pool(cast([
    new T.PlaneGeometry(.68,.48).rotateY(0).translate(0,.22,0),
    new T.PlaneGeometry(.68,.48).rotateY(Math.PI/3).translate(0,.22,0),
    new T.PlaneGeometry(.68,.48).rotateY(Math.PI*2/3).translate(0,.22,0),
  ]),0xffffff,2800,.92,0,{map:grassTex,alphaTest:.32,side:T.DoubleSide});
  const wind={value:0};
  const applyWind=mat=>{
    mat.onBeforeCompile=s=>{
      s.uniforms.wind=wind;
      s.vertexShader='uniform float wind;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n transformed.x+=.045*sin(wind*1.5+instanceMatrix[3].x*.35+instanceMatrix[3].z*.25)*max(0.,position.y+.3);');
    };
  };
  applyWind(crowns.material);applyWind(palmCrowns.material);applyWind(coniferCrowns.material);applyWind(grass.material);

  const poles=pool(cast([
    new T.CylinderGeometry(.055,.105,6.9,12),
    new T.CylinderGeometry(.15,.19,.39,12).translate(0,-3.28,0),
    new T.CylinderGeometry(.043,.057,1.45,10).rotateZ(-1.38).translate(.68,3.54,0),
    new T.SphereGeometry(.23,16,8).scale(1.6,.40,.74).translate(1.42,3.60,0),
  ]),0x3b454d,320,.42,.74);
  const bulbs=pool(new T.SphereGeometry(.2,12,6).scale(1.50,.23,.69),0xffe8c9,320,.22);
  const streetSigns=pool(cast([
    new T.CylinderGeometry(.032,.038,3.1,8).translate(0,1.55,0),
    new T.BoxGeometry(.78,.22,.04).translate(0,2.98,0),
    new T.BoxGeometry(.04,.22,.68).translate(0,2.72,0),
  ]),0x1e6040,180,.54,.32);
  const benches=pool(cast([
    new T.BoxGeometry(1.65,.08,.48).translate(0,.46,0),
    new T.BoxGeometry(1.65,.36,.07).rotateX(-.18).translate(0,.74,-.21),
    new T.BoxGeometry(.09,.46,.46).translate(-.72,.23,0),
    new T.BoxGeometry(.09,.46,.46).translate(.72,.23,0),
  ]),0x5a4635,140,.78,.15);
  const hydrants=pool(cast([
    new T.CylinderGeometry(.116,.139,.46,16),
    new T.SphereGeometry(.124,16,10).scale(1,.82,1).translate(0,.22,0),
    new T.CylinderGeometry(.164,.17,.049,16).translate(0,-.22,0),
    new T.CylinderGeometry(.139,.139,.036,16).translate(0,.15,0),
    new T.CylinderGeometry(.082,.082,.33,12).rotateZ(Math.PI/2),
    new T.CylinderGeometry(.086,.089,.045,8).rotateZ(Math.PI/2).translate(.174,0,0),
    new T.CylinderGeometry(.086,.089,.045,8).rotateZ(Math.PI/2).translate(-.174,0,0),
  ]),0xb33827,80,.42,.28);
  const rails=pool(new T.BoxGeometry(1,.32,.15),0xa4abb0,560,.44,.66);
  const light=new T.PointLight(0xffdca0,0,46);root.add(light);
  const transform=new T.Object3D(),tint=new T.Color(),rockTint=new T.Color();
  let lastX=Infinity,lastZ=Infinity,lastVersion=-1,lastRadius=0;
  function place(mesh,x,y,z,a=1,b=1,c=1,yaw=0,col=null){
    if(mesh.count>=mesh.instanceMatrix.count)return;
    transform.rotation.y=yaw;transform.position.set(x,y,z);transform.scale.set(a,b,c);transform.updateMatrix();
    mesh.setMatrixAt(mesh.count,transform.matrix);
    if(col)mesh.setColorAt(mesh.count,col);
    mesh.count++;
  }
  return {update(pos,tiles,version,t,dark,lat=40,lon=-95,radius=145){
    wind.value=t;bulbs.material.emissive.setHex(0xffc97a);bulbs.material.emissiveIntensity=dark*2.6;
    light.intensity=dark*52;
    if(Math.hypot(lastX-pos.x,lastZ-pos.z)<10&&version===lastVersion&&Math.abs(radius-lastRadius)<15)return;
    lastX=pos.x;lastZ=pos.z;lastVersion=version;lastRadius=radius;root.position.set(pos.x,0,pos.z);
    for(const part of parts)part.count=0;let nearest=Infinity;
    const aridClimate=lon<-103.5&&lat>31&&lat<43.2;
    const warmClimate=lat<33.8&&!aridClimate;
    const pineClimate=lat>43.2||(lon<-104&&lat>37);
    const bushCol=new T.Color();
    for(const tile of tiles){
      if(!tile.features||pos.x<tile.ox-radius||pos.z<tile.oz-radius||pos.x>tile.ox+tile.size+radius||pos.z>tile.oz+tile.size+radius)continue;
      for(const p of [...tile.features.trees,...tile.features.fixtures]){
        const x=tile.ox+p.x-pos.x,z=tile.oz+p.z-pos.z,r=Math.hypot(x,z);if(r>radius)continue;
        const y=tile.height(p.x,p.z);
        if(p.seed!==undefined){
          const isDesertScrub=(p.biome===20||p.biome===60||(aridClimate&&p.biome!==10&&p.seed<.72));
          if(isDesertScrub){
            // Authentic Nevada / Utah sagebrush, desert juniper scrub & weathered sandstone boulders
            bushCol.setHSL(.22+.05*p.seed,.18+.08*p.seed,.26+.08*p.seed);
            const s=0.85+p.seed*1.35;
            place(bushes,x,y+.35*s,z,s*1.2,s*.72,s*1.15,p.seed*6.28,bushCol);
            if(p.seed>.52){
              rockTint.setHSL(.06+.03*p.seed,.28,.34+.12*p.seed);
              place(rocks,x+1.8,y+.35,z-1.2,1.1+p.seed*1.6,.55+p.seed*.85,.95+p.seed*1.2,p.seed*5.2,rockTint);
            }
          }else if(warmClimate&&p.seed>.22){
            const h=6.4+p.seed*5.4;
            place(palmTrunks,x,y,z,1,h,1,p.seed*6.28);
            tint.setHSL(.28+.04*(p.seed-.5),.44+.12*p.seed,.26+.08*p.seed);
            place(palmCrowns,x+Math.cos(p.seed*6.28)*.06*h,y+h*.97,z-Math.sin(p.seed*6.28)*.06*h,h*.20,h*.18,h*.20,p.seed*6.28,tint);
          }else if(pineClimate&&p.seed>.28){
            const h=6.2+p.seed*7.2;
            place(trunks,x,y+h*.20,z,.85,h*.42,.85,p.seed*6.28);
            tint.setHSL(.34+.04*(p.seed-.5),.30+.10*p.seed,.16+.06*p.seed);
            place(coniferCrowns,x,y+h*.44,z,h*.27,h*.36,h*.27,p.seed*6.28,tint);
          }else{
            const h=4.8+p.seed*5.8;
            place(trunks,x,y+h*.30,z,1,h*.60,1,p.seed*6.28);
            tint.setHSL(.26+.065*(p.seed-.5),.34+.12*p.seed,.21+.08*p.seed);
            place(crowns,x,y+h*.68,z,h*.38,h*.39,h*.36,p.seed*6.28,tint);
          }
          if(!isDesertScrub&&r<Math.min(108,radius*.72)){
            bushCol.setHex(0x344e29);
            place(bushes,x+1.15,y+.36,z+1.1,.95,.78,.95,p.seed*4.1,bushCol);
            place(grass,x-1.05,y+.02,z+.95,1.05,.95,1.05,p.seed*3.7);
            if(p.seed>.45)place(grass,x+.8,y+.02,z-1.15,.9,.82,.9,p.seed*6.1);
            if(p.seed>.74){rockTint.setHex(0x6c685e);place(rocks,x+2.0,y+.16,z-1.0,.75,.36,.54,p.seed*5.2,rockTint);}
          }
        }else{
          if(p.highway){const a=p.angle??0;for(const offset of [-10,0,10]){place(rails,x+Math.cos(a)*offset,y+.82,z+Math.sin(a)*offset,10,1,1,-a);}}
          const yaw=-p.angle-Math.PI/2;
          place(poles,x,y+3.5,z,1,1,1,yaw);
          place(bulbs,x+1.42*Math.cos(yaw),y+7.04,z-1.42*Math.sin(yaw));
          if(!p.highway&&r<110){
            const v=p.variant??0;
            if(v===0)place(hydrants,x+Math.cos(p.angle)*1.3,y+.25,z+Math.sin(p.angle)*1.3,1,1,1,yaw);
            else if(v===1)place(streetSigns,x+Math.cos(p.angle)*1.6,y+.05,z+Math.sin(p.angle)*1.6,1,1,1,yaw);
            else if(v===2)place(benches,x+Math.cos(p.angle)*2.2,y+.08,z+Math.sin(p.angle)*2.2,1,1,1,yaw+Math.PI/2);
          }
          if(r<nearest){nearest=r;light.position.set(x,y+6.7,z);}
        }
      }
    }
    light.visible=Number.isFinite(nearest);
    for(const m of parts){m.instanceMatrix.needsUpdate=true;if(m.instanceColor)m.instanceColor.needsUpdate=true;}
  },dispose(){grassTex.dispose();scene.remove(root);for(const m of parts){m.geometry.dispose();m.material.dispose();m.dispose();}}};
}
