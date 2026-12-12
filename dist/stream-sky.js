import * as T from './vendor/three.module.js';

// Atmospheric sky dome with Rayleigh/Mie horizon scattering, lit cumulus cloud layers, and night stars.
export function streamSky(scene) {
  const size=256, pixels=new Uint8Array(size*size);
  let seed=17431;
  for(let i=0;i<pixels.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;pixels[i]=seed>>>24;}
  const noise=new T.DataTexture(pixels,size,size,T.RedFormat);
  noise.wrapS=noise.wrapT=T.RepeatWrapping;noise.generateMipmaps=true;
  noise.minFilter=T.LinearMipmapLinearFilter;noise.magFilter=T.LinearFilter;noise.needsUpdate=true;
  const uniforms={noiseMap:{value:noise},clock:{value:0},night:{value:0},rain:{value:0},mist:{value:0},
    sunset:{value:0},sunDir:{value:new T.Vector3()},cloudLayer:{value:1},wind:{value:new T.Vector2()}};
  const material=new T.ShaderMaterial({side:T.BackSide,depthWrite:false,uniforms,
    vertexShader:'varying vec3 direction;void main(){direction=position;vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position=p.xyww;}',
    fragmentShader:`varying vec3 direction;uniform sampler2D noiseMap;uniform vec2 wind;
    uniform float clock,night,rain,mist,sunset,cloudLayer;uniform vec3 sunDir;
    float hash3(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
    float cloudFbm(vec2 p){
      float a=texture2D(noiseMap,p).r*.54;
      a+=texture2D(noiseMap,p*2.17+vec2(.37,.71)).r*.27;
      a+=texture2D(noiseMap,p*4.83+vec2(.81,.19)).r*.13;
      a+=texture2D(noiseMap,p*10.1-vec2(.42,.63)).r*.06;
      return a;
    }
    void main(){
      vec3 ray=normalize(direction);
      float h=max(0.,ray.y);
      float facing=max(0.,dot(ray,sunDir));
      // Rayleigh + Mie atmospheric gradient
      vec3 dayHorizon=vec3(.64,.77,.88);
      vec3 goldenHorizon=vec3(.96,.55,.32);
      vec3 stormHorizon=vec3(.44,.50,.56);
      vec3 horizon=mix(dayHorizon,goldenHorizon,sunset*(.35+.65*pow(facing,1.5)));
      horizon=mix(horizon,stormHorizon,rain*.72);
      vec3 dayZenith=vec3(.11,.32,.62);
      vec3 goldenZenith=vec3(.18,.23,.42);
      vec3 zenith=mix(dayZenith,goldenZenith,sunset);
      zenith=mix(zenith,vec3(.23,.29,.36),rain*.78);
      vec3 sky=mix(horizon,zenith,pow(h,.52));
      // Warm atmospheric horizon band
      float band=exp(-h*9.5);
      sky+=mix(vec3(.14,.16,.18),vec3(.34,.18,.08),sunset)*band*(1.-rain*.7)*(1.-night*.92);
      // Night twilight & clear deep-navy night sky
      vec3 nightSky=mix(vec3(.032,.052,.092),vec3(.008,.015,.036),pow(h,.6));
      sky=mix(sky,nightSky,night);
      // Sun disk & Mie forward-scattering aureole
      vec3 sunTint=mix(vec3(1.,.92,.78),vec3(1.,.62,.32),sunset);
      sky+=sunTint*(pow(facing,8500.)*5.2+pow(facing,180.)*.48+pow(facing,16.)*.18)*(1.-night)*(1.-rain*.88);
      // Crisp twinkling night stars
      if(night>.35&&h>.04){
        vec2 starGrid=vec2(atan(ray.x,ray.z),ray.y)*540.;
        float s=hash3(vec3(floor(starGrid),19.7));
        float twinkle=.72+.28*sin(clock*2.8+s*90.);
        sky+=vec3(.88,.93,1.)*step(.9983,s)*smoothstep(.05,.38,h)*twinkle*smoothstep(.35,.85,night)*(1.-rain*.85);
      }
      // Layered volumetric-look cumulus clouds with sun-lit silver lining
      if(h>.012&&cloudLayer>.5){
        vec2 p=ray.xz/(h+.14)*.024+wind+vec2(clock*.00014,clock*.00005);
        float c0=cloudFbm(p);
        float cSun=cloudFbm(p+sunDir.xz*.012);
        float density=smoothstep(.48-.16*rain,.73-.10*rain,c0)*smoothstep(.012,.15,h);
        float selfLit=clamp(1.-(cSun-c0)*3.8,.15,1.25);
        vec3 baseCol=mix(vec3(.42,.50,.60),vec3(.24,.28,.34),rain*.8);
        vec3 litCol=mix(vec3(.99,.97,.93),vec3(1.,.74,.52),sunset);
        litCol=mix(litCol,vec3(.52,.58,.64),rain*.78);
        vec3 cloud=mix(baseCol,litCol,clamp(selfLit*.78+pow(facing,5.)*.42,0.,1.));
        // Silver-lining rim near the sun
        cloud+=sunTint*pow(facing,9.)*smoothstep(.2,.6,density)*(1.-density*.65)*.55*(1.-rain*.7);
        cloud*=1.-night*.91;
        sky=mix(sky,cloud,density*(1.-smoothstep(.0,.02,rain)*0.0));
      }
      // Distant horizon mist veil
      vec3 fogTint=mix(horizon,vec3(.04,.06,.09),night);
      sky=mix(sky,fogTint,clamp(mist*.82*(1.-h*.55),0.,1.));
      gl_FragColor=vec4(sky,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`});
  const mesh=new T.Mesh(new T.SphereGeometry(900,32,16),material);
  mesh.frustumCulled=false;mesh.renderOrder=-100;scene.add(mesh);
  return {update(camera,t,night,rain,fog,sunset,sun,cinematic){
    mesh.position.copy(camera.position);uniforms.clock.value=t;uniforms.night.value=night;
    uniforms.rain.value=rain;uniforms.mist.value=fog;uniforms.sunset.value=sunset;
    uniforms.sunDir.value.copy(sun);uniforms.cloudLayer.value=cinematic?0:1;
    uniforms.wind.value.set(camera.position.x*.000002,camera.position.z*.000002);
  },dispose(){mesh.removeFromParent();mesh.geometry.dispose();material.dispose();noise.dispose();}};
}
