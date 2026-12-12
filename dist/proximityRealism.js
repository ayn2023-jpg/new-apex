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
    float recess=curtainWall?.085:loft?.32:.23;
    vec2 inner=uv+through*recess/styleId.zw;
    float jamb=1.-smoothstep(.0,.038,min(min(inner.x-frame.x,1.-frame.x-inner.x),min(inner.y-frame.y,1.-frame.y-inner.y)));
    vec2 back=clamp(inner+through*(.18+.52*seed),0.,1.);
    if(shed)pane*=step(.66,uv.y)*step(.26,seed);
    if(house)pane*=step(.06,seed);
    // Richer parallax interior rooms with ceiling strip lighting, warm/cool temperatures, and blinds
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
    vec3 glassTint=mix(vec3(.34,.52,.66),vec3(.62,.66,.60),variation);
    vec3 skyReflect=mix(uHorizon*.75,vec3(.22,.40,.64),smoothstep(0.,.75,max(0.,reflected.y)));
    float sunGlint=pow(max(0.,dot(reflected,uSunDir)),48.)*(1.-dark)*.65;
    vec3 reflection=(reflectedCity*.72+skyReflect*.52)*glassTint+uSunColor*sunGlint;
    vec3 glazing=mix(room*.48,reflection,(.50+.42*grazing)*(.82+.18*tower))*(1.-dark*.64);
    float spandrel=(1.-smoothstep(.035,.078+aa.y,border.y))*tower;
    wall=mix(wall,glassTint*.34,spandrel);
    float curtain=float(curtainWall);
    float ribbons=float(ribbonBlock);
    vec3 blueGlass=mix(vec3(.11,.24,.32),vec3(.30,.46,.55),reflectedCity.r);
    glazing=mix(glazing,(blueGlass*(.65+.55*max(0.,reflected.y))+uSunColor*sunGlint*.8)*(1.-dark*.72),curtain*.52);
    wall=mix(wall,glazing*.82,curtain*.88);
    wall=mix(wall,vec3(.24,.26,.27),ribbons*.62);
    float floorBand=1.-smoothstep(.04,.085+aa.y,border.y);
    wall+=floorBand*(ribbons*.12+curtain*.04);
    if(rows||loft)wall*=mix(vec3(.74,.44,.32),vec3(1.16,.84,.64),variation);
    if(stoneBlock)wall*=mix(vec3(.82,.73,.60),vec3(1.14,1.09,1.00),variation);
    if(house)wall=mix(vec3(.36,.44,.45),vec3(.74,.62,.47),variation)*(.72+.28*smoothstep(.0,.16,fract(heightAboveStreet*5.6)));
    if(shed)wall=mix(vec3(.44,.47,.46),vec3(.52,.41,.31),variation)*(.84+.16*cos(wallMeters.x*35.)*(1.-smoothstep(.04,.20,fwidth(wallMeters.x))));
    float bar=loft?min(abs(fract(uv.x*3.)-.5),abs(uv.y-.56)):abs(uv.x-.5);
    float mullion=(1.-smoothstep(.009,.009+aa.x,bar))*float(!shed&&!curtainWall);
    glazing=mix(glazing,wall*.32,mullion*.85);
    glazing=mix(glazing,wall*(.40+.22*max(0.,dot(ray,n))),jamb*.88);
    // Ground-floor architectural base & storefront framing
    if(shop)wall*=mix(.48,.94,smoothstep(.08,.22,uv.y));
    float floorDirt=1.-smoothstep(0.,1.5,heightAboveStreet);
    vec3 side=mix(wall*(1.-floorDirt*.24),glazing,pane);
    float seam=max(1.-smoothstep(.006,.017+aa.x,border.x),1.-smoothstep(.006,.021+aa.y,border.y));
    side=mix(side,vec3(.24,.27,.28),tower*seam*.62);
    vec2 roofUV=vec2(roomPos.x/footprintSpan,1.-roomPos.z/footprintSpan);
    vec4 photo=texture2D(roofAtlas,roofUV);
    vec2 subTile=roomPos.xz/footprintSpan*16.;
    if(all(lessThan(abs(floor(subTile)+tileBase-roofCenter),vec2(1.5)))&&n.y>.65){
      vec2 detailUV=subTile*.25;vec4 detail=texture2D(roofDetail,vec2(detailUV.x,1.-detailUV.y));
      photo=mix(photo,detail,detail.a);
    }
    vec3 shingle=mix(vec3(.22,.20,.19),vec3(.38,.27,.21),variation)*(.86+.14*fract(sin(dot(floor(roomPos.xz*4.),vec2(12.9,78.2)))*4375.5));
    vec3 baseRoof=house?shingle:vec3(.26+.16*variation)*(.84+.28*stone.r);
    vec3 roofing=mix(baseRoof,photo.rgb,photo.a*(house?.35:.90));
    diffuseColor.rgb*=mix(side,roofing,smoothstep(.42,.82,n.y));
    `).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,mix(.18,.11,curtain),pane);')
      .replace('#include <metalnessmap_fragment>','#include <metalnessmap_fragment>\nmetalnessFactor=mix(.06,mix(.42,.72,curtain),pane);')
      .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n totalEmissiveRadiance+=dark*pane*(step(.58,seed)*room*2.7+float(shop)*vec3(1.,.72,.38)*.42);');
  };

  const road=standard(0x3f434a,.86);
  road.polygonOffset=true;road.polygonOffsetFactor=-2;road.polygonOffsetUnits=-2;
  road.onBeforeCompile=s=>{
    s.uniforms.wet=wet;s.vertexShader='varying vec3 pavement;varying float meters;varying vec2 roadUv;\n'+s.vertexShader
      .replace('#include <project_vertex>','#include <project_vertex>\npavement=position;meters=length(mvPosition.xyz);roadUv=uv;');
    s.fragmentShader='uniform float wet;varying vec3 pavement;varying float meters;varying vec2 roadUv;\n'+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
    vec2 p=pavement.xz;float closeDetail=1.-smoothstep(45.,110.,meters);
    float grain=fract(sin(dot(floor(p*24.),vec2(12.81,78.23)))*4375.1);
    float micro=fract(sin(dot(floor(p*64.),vec2(41.2,17.9)))*2713.7);
    float patchTone=(sin(p.x*.09+cos(p.y*.07)*1.4)*cos(p.y*.08-sin(p.x*.06)))*.045;
    float tireWear=exp(-pow((abs(roadUv.x-.5)-.22)*8.5,2.))*.13;
    float puddle=smoothstep(.12,.74,sin(p.x*.21+cos(p.y*.16))*cos(p.y*.27))*wet;
    diffuseColor.rgb*=1.-tireWear+patchTone+closeDetail*((grain-.5)*.14+(micro-.5)*.08)-.28*puddle;
    `).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n roughnessFactor=mix(roughnessFactor,.08,puddle);')
    .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n normal=normalize(normal+vec3((grain-.5)*.045*closeDetail,0.,(micro-.5)*.028*closeDetail));');
  };

  // Hyper-realistic physically-inspired US water shader with live sun reflections,
  // Beer-Lambert depth absorption, Gerstner ripples, organic shore foam, and horizon fog.
  const water=new T.ShaderMaterial({side:T.DoubleSide,transparent:true,depthWrite:false,forceSinglePass:true,uniforms:common,
    vertexShader:`varying vec3 sea;varying vec2 localWater;uniform float time,wet;uniform vec2 origin;void main(){
      localWater=position.xz;vec4 wp=modelMatrix*vec4(position,1.);sea=wp.xyz;vec2 p=wp.xz+origin;
      float dist=length(cameraPosition-wp.xyz);
      float damp=1.-smoothstep(180.,1400.,dist);
      float a=dot(p,vec2(.32,.23))-time*1.45+sin(dot(p,vec2(-.095,.112))+time*.42)*.52;
      float b=dot(p,vec2(-.28,.61))+time*2.05;
      float c=dot(p,vec2(.78,-.41))-time*2.55;
      float wave=(.12*sin(a)+.026*sin(2.*a+.45)+.065*sin(b)+.028*sin(c))*(1.+wet*.65)*damp;
      wp.y+=wave;
      wp.xz+=vec2(.09,.06)*cos(a)*damp;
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
      // 5-octave directional wave normals with automatic distance anti-aliasing
      vec2 wind=normalize(vec2(.82,.43));
      vec2 n=vec2(0.);
      float distAtten=1.-smoothstep(180.,2800.,viewDist);
      for(int i=0;i<5;i++){
        float fi=float(i);
        float freq=.18+fi*fi*.21+.14*fi;
        float speed=1.15+fi*.52;
        float phase=dot(p,wind)*freq-time*speed+sin(dot(p,vec2(-wind.y,wind.x))*freq*.35)*.6;
        float aa=1.-smoothstep(.42,2.2,fwidth(phase));
        n+=wind*cos(phase)*(.088/(1.+fi*.95))*(1.+wet*.45)*aa;
        wind=mat2(.64,-.77,.77,.64)*wind;
      }
      n*=distAtten*.9+.1;
      vec2 forward=vec2(sin(heading),cos(heading)),d=p-wake.xy;
      float behind=-dot(d,forward);
      float across=dot(d,vec2(forward.y,-forward.x));
      float wakeMask=smoothstep(0.,3.5,behind)*(1.-smoothstep(7.,68.,behind))*wake.z;
      float ripple=sin(behind*1.75-time*4.2)*exp(-abs(across)*.22);
      n+=forward*ripple*wakeMask*.16;
      vec3 N=normalize(vec3(n.x,1.,n.y));
      // Schlick Fresnel (F0 = 0.02 for realistic water)
      float NoV=clamp(dot(N,V),0.001,1.);
      float fres=0.02+0.98*pow(1.-NoV,5.);
      // Smooth chamfer shoreline depth sampling (0 at shore -> 1 deep)
      vec2 uv=clamp(localWater/tileSize,vec2(.004),vec2(.996));
      vec2 off=vec2(3.2/tileSize,0.);
      float deep=(texture2D(coast,uv).r*.4+
        (texture2D(coast,clamp(uv+off,vec2(.004),vec2(.996))).r+
         texture2D(coast,clamp(uv-off,vec2(.004),vec2(.996))).r+
         texture2D(coast,clamp(uv+off.yx,vec2(.004),vec2(.996))).r+
         texture2D(coast,clamp(uv-off.yx,vec2(.004),vec2(.996))).r)*.15);
      // Beer-Lambert depth absorption: shallow coastal sand/teal -> rich deep marine blue
      vec3 shallowCol=vec3(.095,.25,.24);
      vec3 midCol=vec3(.024,.125,.165);
      vec3 deepCol=vec3(.011,.048,.092);
      vec3 waterBody=mix(shallowCol,midCol,smoothstep(.04,.35,deep));
      waterBody=mix(waterBody,deepCol,smoothstep(.32,.95,deep));
      // Subtle subsurface sunlit emerald scatter in wave crests
      float sss=pow(max(0.,dot(V,-sunDir+N*.5)),3.)*max(0.,n.x+n.y+.3)*(1.-night)*.16;
      waterBody+=vec3(.04,.18,.16)*sss;
      // Dynamic sky reflection matching live time-of-day sky dome
      vec3 R=reflect(-V,N);
      float reflY=clamp(R.y,0.,1.);
      vec3 skyRefl=mix(horizonColor*.92,zenithColor*1.12,pow(reflY,.55));
      skyRefl=mix(skyRefl,vec3(.02,.038,.072),night*.88);
      vec3 color=mix(waterBody,skyRefl,clamp(fres*.92+.06,0.,1.));
      // Dual-lobe solar specular reflection (sparkling glints + broad golden sheen)
      vec3 H=normalize(sunDir+V);
      float NoH=max(0.,dot(N,H));
      float specTight=pow(NoH,420.)*2.4;
      float specBroad=pow(NoH,44.)*.34;
      color+=sunColor*(specTight+specBroad)*(1.-night*.92)*(1.-wet*.55);
      // Organic breaking shoreline foam + boat V-wake foam
      float shoreline=1.-smoothstep(.015,.22,deep);
      float waveNoise=sin(p.x*.17+sin(p.y*.13)*1.6)*cos(p.y*.19-time*.45);
      float surfBands=smoothstep(.25,.88,sin(deep*26.-time*2.1+waveNoise*2.2));
      float edgeFoam=(1.-smoothstep(0.,.055,deep))*.65+shoreline*surfBands*.52;
      float foam=edgeFoam*(1.-smoothstep(220.,1800.,viewDist));
      foam+=(1.-smoothstep(.0,1.65,abs(abs(across)-max(0.,behind)*.25-1.35)))*wakeMask;
      for(int i=0;i<12;i++){
        float age=time-trail[i].z;
        if(age>=0.&&age<5.){
          float reach=length(p-trail[i].xy);
          foam+=.20*trail[i].w*(1.-smoothstep(.3,1.7,abs(reach-age*2.4)))*(1.-age*.2);
        }
      }
      // Whitecaps on windy/rainy open water
      float chop=smoothstep(.12,.24,length(n))*(.12+wet*.36)*smoothstep(.2,.6,deep)*(1.-smoothstep(160.,900.,viewDist));
      foam=clamp(foam+chop,0.,1.);
      vec3 foamCol=mix(vec3(.86,.91,.93),vec3(.96,.83,.72),sunset*.55)*(1.-night*.78);
      color=mix(color*(1.-night*.70),foamCol,foam*.84);
      // Exponential atmospheric fog so distant water merges seamlessly with horizon
      float fogFactor=1.-exp(-pow(viewDist*max(fogDensity,.000012),2.));
      vec3 fogCol=mix(horizonColor,vec3(.032,.048,.075),night);
      color=mix(color,fogCol,clamp(fogFactor,0.,1.));
      float opacity=mix(.46,.985,smoothstep(0.,.55,deep));
      opacity=mix(opacity,1.,clamp(fres*1.2+foam*.7+fogFactor,0.,1.));
      gl_FragColor=vec4(color,opacity);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`});

  const white=standard(0xf2f0e6,.64);white.polygonOffset=true;white.polygonOffsetFactor=-3;white.polygonOffsetUnits=-3;
  const yellow=standard(0xebb948,.70);yellow.polygonOffset=true;yellow.polygonOffsetFactor=-3;yellow.polygonOffsetUnits=-3;
  return {
    building,water,road,
    roofVent:standard(0x42484d,.80,.18),
    spire:standard(0xb9c2c8,.32,.78),
    woodTank:standard(0x70553e,.88,.04),
    white,
    yellow,
    trim:standard(0x989386,.82,.08),
    common
  };
}

export function detailBubble(scene){
  const root=new T.Group();scene.add(root);
  const parts=[];
  function pool(geometry,color,max,roughness=.85,metalness=0){
    const mat=new T.MeshStandardMaterial({color,roughness,metalness});
    const mesh=new T.InstancedMesh(geometry,mat,max);mesh.count=0;mesh.frustumCulled=false;
    root.add(mesh);parts.push(mesh);return mesh;
  }
  function cast(list){
    const geometry=mergeGeometries(list);for(const part of list)part.dispose();return geometry;
  }
  // Multi-cluster botanical tree crown, branched oak trunk, organic layered shrub, and tufted grass blades
  const crowns=pool(cast([
    new T.IcosahedronGeometry(.78,1).scale(1.12,.76,1.04).translate(0,.22,0),
    new T.IcosahedronGeometry(.62,1).scale(1.06,.72,.96).translate(.54,-.08,.26),
    new T.IcosahedronGeometry(.58,1).scale(.98,.74,1.08).translate(-.50,-.05,.32),
    new T.IcosahedronGeometry(.60,1).scale(1.04,.70,1.00).translate(.18,-.12,-.52),
    new T.IcosahedronGeometry(.54,1).scale(.96,.72,.94).translate(-.38,-.14,-.38),
    new T.IcosahedronGeometry(.48,1).scale(.92,.68,.92).translate(.05,.62,.04),
  ]),0xffffff,1400,.92);
  const trunks=pool(cast([
    new T.CylinderGeometry(.14,.28,1,7),
    new T.CylinderGeometry(.06,.11,.46,5).rotateZ(.48).translate(.16,.44,.04),
    new T.CylinderGeometry(.055,.10,.44,5).rotateZ(-.44).rotateY(2.1).translate(-.14,.42,.08),
    new T.CylinderGeometry(.055,.095,.42,5).rotateX(.42).translate(.02,.46,-.12),
  ]),0x46392e,1400,.95);
  const bushes=pool(cast([
    new T.IcosahedronGeometry(.62,1).scale(1.22,.64,1.14),
    new T.IcosahedronGeometry(.48,1).scale(1.08,.58,.96).translate(.42,-.06,.22),
    new T.IcosahedronGeometry(.46,1).scale(1.02,.56,1.08).translate(-.36,-.08,-.18),
  ]),0x3a4f2d,1000,.93);
  const rocks=pool(new T.DodecahedronGeometry(1),0x6e6c63,400,.94);
  const grass=pool(cast([
    new T.PlaneGeometry(.42,.38).rotateY(0).translate(0,.19,0),
    new T.PlaneGeometry(.42,.38).rotateY(Math.PI/3).translate(0,.19,0),
    new T.PlaneGeometry(.42,.38).rotateY(Math.PI*2/3).translate(0,.19,0),
  ]),0x485832,2048,.94);
  grass.material.side=T.DoubleSide;
  const wind={value:0};crowns.material.onBeforeCompile=s=>{s.uniforms.wind=wind;s.vertexShader='uniform float wind;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n transformed.x+=.038*sin(wind*1.4+instanceMatrix[3].x*.4)*position.y;');};
  const poles=pool(cast([
    new T.CylinderGeometry(.055,.105,6.9,12),
    new T.CylinderGeometry(.15,.19,.39,12).translate(0,-3.28,0),
    new T.CylinderGeometry(.043,.057,1.37,10).rotateZ(-1.38).translate(.65,3.54,0),
    new T.SphereGeometry(.23,16,8).scale(1.6,.40,.74).translate(1.36,3.60,0),
  ]),0x4f575f,220,.46,.68);
  const bulbs=pool(new T.SphereGeometry(.2,12,6).scale(1.50,.23,.69),0xffe8c9,220,.25);
  const hydrants=pool(cast([
    new T.CylinderGeometry(.116,.139,.46,16),
    new T.SphereGeometry(.124,16,10).scale(1,.82,1).translate(0,.22,0),
    new T.CylinderGeometry(.164,.17,.049,16).translate(0,-.22,0),
    new T.CylinderGeometry(.139,.139,.036,16).translate(0,.15,0),
    new T.CylinderGeometry(.082,.082,.33,12).rotateZ(Math.PI/2),
    new T.CylinderGeometry(.086,.089,.045,8).rotateZ(Math.PI/2).translate(.174,0,0),
    new T.CylinderGeometry(.086,.089,.045,8).rotateZ(Math.PI/2).translate(-.174,0,0),
  ]),0xa83a2a,60,.45,.25);
  const rails=pool(new T.BoxGeometry(1,.32,.15),0x9ea5aa,420,.48,.62);
  const light=new T.PointLight(0xffdca0,0,42);root.add(light);
  const transform=new T.Object3D(),tint=new T.Color();let lastX=Infinity,lastZ=Infinity,lastVersion=-1;
  function place(mesh,x,y,z,a=1,b=1,c=1,yaw=0,col=null){
    if(mesh.count>=mesh.instanceMatrix.count)return;
    transform.rotation.y=yaw;transform.position.set(x,y,z);transform.scale.set(a,b,c);transform.updateMatrix();
    mesh.setMatrixAt(mesh.count,transform.matrix);
    if(col)mesh.setColorAt(mesh.count,col);
    mesh.count++;
  }
  return {update(pos,tiles,version,t,dark){
    wind.value=t;bulbs.material.emissive.setHex(0xffc97a);bulbs.material.emissiveIntensity=dark*2.4;
    light.intensity=dark*48;
    if(Math.hypot(lastX-pos.x,lastZ-pos.z)<10&&version===lastVersion)return;
    lastX=pos.x;lastZ=pos.z;lastVersion=version;root.position.set(pos.x,0,pos.z);
    for(const part of parts)part.count=0;let nearest=Infinity;
    for(const tile of tiles){if(!tile.features||pos.x<tile.ox-88||pos.z<tile.oz-88||pos.x>tile.ox+tile.size+88||pos.z>tile.oz+tile.size+88)continue;
      for(const p of [...tile.features.trees,...tile.features.fixtures]){
        const x=tile.ox+p.x-pos.x,z=tile.oz+p.z-pos.z,r=Math.hypot(x,z);if(r>86)continue;
        const y=tile.height(p.x,p.z);
        if(p.seed!==undefined){
          const h=4.2+p.seed*5.2;
          place(trunks,x,y+h*.30,z,1,h*.60,1,p.seed*6.28);
          tint.setHSL(.27+.065*(p.seed-.5),.28+.11*p.seed,.18+.08*p.seed);
          place(crowns,x,y+h*.68,z,h*.36,h*.38,h*.35,p.seed*6.28,tint);
          place(bushes,x+1.1,y+.38,z+1.1,.95,.76,.95,p.seed*4.1);
          place(grass,x-1,y+.02,z+1,.9,.85,.9,p.seed*3.7);
          if(p.seed>.72)place(rocks,x+2,y+.16,z-1,.75,.36,.54,p.seed*5.2);
        }else{
          if(p.highway){const a=p.angle??0;for(const offset of [-10,0,10]){place(rails,x+Math.cos(a)*offset,y+.82,z+Math.sin(a)*offset,10,1,1,-a);}}
          const yaw=-p.angle-Math.PI/2;
          place(poles,x,y+3.5,z,1,1,1,yaw);
          place(bulbs,x+1.36*Math.cos(yaw),y+7.04,z-1.36*Math.sin(yaw));
          if(!p.highway)place(hydrants,x+Math.cos(p.angle)*1.3,y+.25,z+Math.sin(p.angle)*1.3,1,1,1,yaw);
          if(r<nearest){nearest=r;light.position.set(x,y+6.7,z);}
        }
      }
    }
    light.visible=Number.isFinite(nearest);
    for(const m of parts){m.instanceMatrix.needsUpdate=true;if(m.instanceColor)m.instanceColor.needsUpdate=true;}
  },dispose(){scene.remove(root);for(const m of parts){m.geometry.dispose();m.material.dispose();m.dispose();}}};
}
