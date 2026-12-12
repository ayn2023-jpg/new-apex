import { clamp, mix, wrapAngle } from './data.js';
import { resolveImpact, sweepPose } from './collisions.js?v=38';
import {vehicleEconomy,useEnergy} from './economy.js';
import {
  pacejkaLateralForce,
  computeTireLoadGrip,
  computeSteerLimit,
  computeSelfAlignSteer,
} from './vehicle-dynamics.js';
import { sampleRoadImperfection } from './road-surface.js';

const gravity=9.81;
const approach=(old,target,rate,dt)=>mix(old,target,1-Math.exp(-rate*dt));

export function createVehicle(car,course,traffic=null) {
  const open=course.openWorld===true;
  const economy=vehicleEconomy(car);
  let safePose=null, dryTime=0;
  const state={x:0,z:0,yaw:0,v:0,lateral:0,rotation:0,steer:0,gear:1,rpm:car.idle,shift:0,load:0,slip:0,roll:0,pitch:0,throttle:0,brake:0,hit:0,surface:'road',road:null,reverseHold:0};
  function reset(s=25) {
    const p=open?(s?.recover?safePose:course.spawn(s))||course.spawn():course.sample(s);
    if(!s?.recover) {safePose={...p};dryTime=0;}
    Object.assign(state,{x:p.x,z:p.z,yaw:p.heading,v:0,lateral:0,rotation:0,steer:0,gear:1,rpm:car.idle,shift:0,load:0,slip:0,roll:0,pitch:0,bumpHeave:0,bumpVel:0,potholeHit:0,throttle:0,brake:0,hit:0,reverseHold:0,reverseReady:false,brakeDown:false,parked:false,surface:'road',
      fuel:s?.recover?state.fuel:1,damage:s?.recover?Math.min(.32,state.damage):0,waterDepth:0,flood:0,submergedFor:0,stall:0,repairing:false,panels:[0,0,0,0],damagePoints:new Float32Array([0,1,0,-1,1,0,-1,0]),impact:null,impactSequence:state.impactSequence??0,burnout:0,road:course.locate(p.x,p.z),
      fuelAmount:s?.recover?state.fuelAmount:economy.capacity,fuelUnit:economy.unit,rateUnit:economy.rateUnit,
      systems:{powertrain:0,frontLeft:0,frontRight:0,rearLeft:0,rearRight:0},
      tripEnergy:s?.recover?state.tripEnergy:0,tripMeters:s?.recover?state.tripMeters:0,efficiency:s?.recover?state.efficiency:null});
  }
  function togglePark(){
    if(state.parked){state.parked=false;state.reverseHold=0;state.throttle=0;state.brake=0;return true;}
    if(Math.hypot(state.v,state.lateral)>.85||state.road.waterDepth>0)return false;
    Object.assign(state,{parked:true,v:0,lateral:0,rotation:0,reverseHold:0});
    return true;
  }
  function changeGear(delta) {
    if (state.parked||state.gear<1||state.shift>0) return;
    const next=clamp(state.gear+delta,1,car.gears.length);
    if (next!==state.gear) {
      state.gear=next;
      state.shift=car.profile==='super'?.11:car.profile==='touring'?.14:.17;
    }
  }
  function update(dt,input,wet,manual,assist,autoRepair=true,absEnabled=true,snow=0) {
    const s=state,p=s.road;
    s.absActive=false;
    const speed=Math.abs(s.v);
    const wetDepth=course.data?.waterDepth;
    const center=p.waterDepth??0;
    const axle=car.wheelbase*.47,ax=Math.sin(s.yaw)*axle,az=Math.cos(s.yaw)*axle;
    const frontDepth=wetDepth?wetDepth(s.x+ax,s.z+az):center;
    const rearDepth=wetDepth?wetDepth(s.x-ax,s.z-az):center;
    const sampledDepth=approach(s.waterDepth,center*.38+(frontDepth+rearDepth)*.31,9,dt);
    const depth=s.waterDepth=sampledDepth<.015?0:sampledDepth;
    s.stall=Math.max(0,s.stall-dt);
    const intake=Math.max(.49,.61+(car.rideHeight??0)*.7);
    const bowRise=Math.min(.23,speed*speed*.0014)*Math.min(1,frontDepth/.25);
    const intakeDepth=center*.26+frontDepth*.74+bowRise;
    s.flood=clamp(s.flood+dt*(intakeDepth>intake?Math.min(.76,(intakeDepth-intake)*.48):-Math.min(.43,(intake-intakeDepth)*.87)),0,1);
    s.submergedFor=s.flood>.97&&depth>.61?s.submergedFor+dt:0;
    const damaged=s.systems;
    s.repairing=autoRepair&&s.damageEnabled!==false&&s.impact?.age>7&&speed<8&&depth<.1&&
      (s.panels.some(value=>value>0)||Object.values(damaged).some(value=>value>0));
    if(s.repairing){
      s.damage=Math.max(0,s.damage-dt*.019);
      for(let i=0;i<s.panels.length;i++)s.panels[i]=Math.max(0,s.panels[i]-dt*.046);
      for(const key of Object.keys(damaged))damaged[key]=Math.max(0,damaged[key]-dt*.035);
    }
    const engine=(1-.40*damaged.powertrain**1.3)*(1-s.flood)**1.7*(s.stall>0?.085:1)*Number(s.fuel>0);
    if(open){
      dryTime=depth===0&&s.hit<=0&&p.surface!=='water'?dryTime+dt:0;
      if(dryTime>.72&&speed<29){safePose={x:s.x,z:s.z,heading:s.yaw};dryTime=0;}
    }
    const offroad=open?p.surface==='park'||p.surface==='sand':Math.abs(p.offset)>course.spec.width;
    s.surface=open?p.surface:offroad?'gravel':'road';
    s.hit=Math.max(0,s.hit-dt);
    if(s.impact)s.impact.age+=dt;
    s.shift=Math.max(0,s.shift-dt);
    s.throttle=approach(s.throttle,input.throttle,10,dt);
    s.brake=approach(s.brake,input.brake,15,dt);

    const slope=open?(p.slopeX*Math.sin(s.yaw)+p.slopeZ*Math.cos(s.yaw)):p.slope*Math.cos(wrapAngle(s.yaw-p.heading));
    if(s.parked){
      s.v=s.lateral=s.rotation=s.burnout=0;
      const hit=traffic?.contact(s.x,s.z,s.yaw,car);
      if(hit?.other&&hit.other.vx*hit.nx+hit.other.vz*hit.nz>7){
        resolveImpact(s,car,hit);
        s.parked=false;
        return;
      }
      s.steer=approach(s.steer,input.steer*.49,9,dt);
      s.rpm=approach(s.rpm,s.fuel>0?car.idle+s.throttle*car.redline*.54:0,8,dt);
      useEnergy(economy,car,s,dt,0,s.throttle,s.brake,true);
      s.load=approach(s.load,0,8,dt);
      s.pitch=approach(s.pitch,0,8,dt);s.roll=approach(s.roll,0,8,dt);
      return;
    }
    const brakePressed=!input.assistedBrake&&input.brake>.24;
    if(brakePressed&&!s.brakeDown)s.reverseReady=Math.abs(s.v)<.33;
    s.brakeDown=brakePressed;
    const canReverse=s.reverseReady||Math.abs(slope)<.045;
    if(canReverse&&brakePressed&&Math.abs(s.v)<.25&&s.brake>.25&&s.throttle<.1&&!input.hand) s.reverseHold+=dt;
    else s.reverseHold=0;
    if(s.reverseHold>(Math.abs(slope)>.045?.97:.44)&&s.gear>0) s.gear=-1;
    if (s.v>-.55&&s.throttle>.1&&s.gear<1) s.gear=1;
    const reversing=s.gear<0;
    const burnout=!reversing&&s.throttle>.62&&speed<8&&(input.hand||s.brake>.57);
    s.burnout=approach(s.burnout,burnout?clamp((8-speed)/3,0,1):0,8,dt);
    const ratio=(reversing?3.18:car.gears[s.gear-1])*car.final;
    const coupled=speed*ratio/car.radius*60/(2*Math.PI);
    const freeRev=car.idle+(economy.electric?0:(reversing?s.brake:s.throttle)*1160*(1-clamp(speed/12,0,1)))+s.burnout*car.redline*.76;
    const revTarget=clamp(Math.max(coupled,freeRev),car.idle,car.redline*1.045);
    s.rpm=approach(s.rpm,revTarget*Math.min(1,(1-s.flood)*1.31)*(s.stall>0?.35:1)*Number(s.fuel>0),s.shift>0?22:8,dt);
    if (!manual&&!reversing) {
      if (coupled>car.redline*.93&&s.gear<car.gears.length) changeGear(1);
      if (s.gear>1&&(coupled<car.redline*.34||s.throttle>.8&&coupled<car.redline*.46)) changeGear(-1);
    }

    const loose=(car.gripLoose??.79)*(p.surface==='sand'?.86:1);
    const rainTyres=car.tune?.tyres==='wet';
    const aquaplaning=Math.max(0,speed-16)*wet**2*(rainTyres?.0013:.0041);
    const surfaceGrip=offroad?(open?loose:.66):p.surface==='sidewalk'?.84:1;
    const mu=car.grip*surfaceGrip*mix(1,car.gripSnow??.46,snow)*(1-wet*(car.gripWet??.19))*clamp(1-aquaplaning,.64,1)*mix(1,.26,clamp(depth*.62,0,1));
    const downforce=speed*speed*(car.profile==='super'?.96:car.profile==='touring'?.58:.38);
    const nominalWeight=car.mass*gravity;
    const weight=nominalWeight+downforce;
    const cgHeight=car.commercial?.95:car.profile==='super'?.44:.52;
    const transfer=car.mass*s.load*cgHeight/car.wheelbase;
    const frontLoad=clamp(weight*car.front-transfer,weight*.20,weight*.78);
    const rearLoad=weight-frontLoad;
    const frontGripCap=computeTireLoadGrip(frontLoad,nominalWeight*car.front,mu);
    const rearGripCap=computeTireLoadGrip(rearLoad,nominalWeight*(1-car.front),mu);
    const frontDamage=Math.max(damaged.frontLeft,damaged.frontRight);
    const rearDamage=Math.max(damaged.rearLeft,damaged.rearRight);
    const pull=(damaged.frontRight-damaged.frontLeft)*.013+(damaged.rearRight-damaged.rearLeft)*.005;
    const response=(car.steerResponse??1)*(1-frontDamage*.18);
    const frontAxle=car.wheelbase*(1-car.front);
    const rearAxle=car.wheelbase*car.front;
    const rearSlip=Math.atan2(s.lateral-rearAxle*s.rotation,Math.max(speed,3.2));
    const steerLimit=computeSteerLimit(car.wheelbase,mu,speed,assist);
    const selfAlign=s.v>4.5?computeSelfAlignSteer(rearSlip,speed,input.steer,assist):0;
    const steerRate=(input.steer===0?14.5:mix(13.5,6.8,clamp(speed/36,0,1)))*response;
    const steerTarget=clamp(input.steer*steerLimit+selfAlign+pull*clamp(speed/13,0,1),-steerLimit*1.12,steerLimit*1.12);
    s.steer=approach(s.steer,steerTarget,steerRate,dt);
    const normRPM=s.rpm/car.redline;
    const torqueFactor=clamp(.74+.27*Math.sin(normRPM*Math.PI*.88)-Math.max(0,normRPM-.85)*.95,.48,1.02);
    const drivePedal=reversing?s.brake:s.throttle;
    const brakingPedal=reversing?s.throttle:s.brake;
    const limiter=clamp((car.top/3.6+1.5-speed)/2.5,0,1)*clamp((1.035-normRPM)*24,0,1);
    const drive=drivePedal*car.torque*torqueFactor*ratio*.90/car.radius*limiter*(s.shift>0?.22:1)*(reversing?-.54:1)*engine*(1-.91*s.burnout);
    const incline=-gravity*Math.sin(Math.atan(slope))*(depth>0?0:1);
    const direction=Math.abs(s.v)>.045?Math.sign(s.v):Math.sign(incline);
    const brake=-direction*brakingPedal*car.mass*12.8;
    const frontDrive=car.type.endsWith('AWD')?.46:car.type.endsWith('FWD')?1:0;
    const intervention=clamp(Math.abs(input.steer)*.36+Math.abs(rearSlip)*3.8,0,1);
    const driveLimit=frontGripCap*(assist?mix(.92,.68,intervention):.95);
    const rearDriveLimit=rearGripCap*(assist?mix(.90,.54,intervention):mix(.92,.76,intervention));
    const bias=car.brakeBias??.65;
    const absEligible=absEnabled&&speed>1.8&&brakingPedal>.16&&!input.hand&&depth<.3;
    const steeringDemand=clamp(Math.abs(s.steer)*3.8+Math.abs(rearSlip)*1.5,0,.60);
    const frontBrakeCap=frontGripCap*(.94-steeringDemand*.34);
    const rearBrakeCap=rearGripCap*(.90-steeringDemand*.22);
    s.absActive=absEligible&&(Math.abs(brake*bias)>frontBrakeCap||Math.abs(brake*(1-bias))>rearBrakeCap);
    const targetPressure=s.absActive?.84+.16*Math.cos((s.absCycle??0)*Math.PI*2):1;
    s.absCycle=((s.absCycle??0)+dt*14)%1;
    const frontBrake=absEligible?clamp(brake*bias,-frontBrakeCap,frontBrakeCap)*targetPressure:brake*bias;
    const rearBrake=absEligible?clamp(brake*(1-bias),-rearBrakeCap,rearBrakeCap)*targetPressure:brake*(1-bias);
    const frontLong=clamp(clamp(drive*frontDrive,-driveLimit,driveLimit)+frontBrake,-frontGripCap*.97,frontGripCap*.97);
    const handbrake=input.hand?-Math.sign(s.v)*rearGripCap*.84:0;
    const rearLong=clamp(clamp(drive*(1-frontDrive),-rearDriveLimit,rearDriveLimit)+rearBrake+handbrake,-rearGripCap*.97,rearGripCap*.97);
    const immersion=clamp(depth/1.15,0,1);
    const drag=-s.v*speed*(.61*car.cdA+car.mass*.255*immersion)-s.v*car.mass*.74*immersion;
    const rolling=-Math.tanh(s.v*2)*car.mass*(offroad?.62:.135);
    let longAccel=(frontLong+rearLong+drag+rolling)/car.mass+incline;
    if(speed<.14&&drivePedal<.045&&(brakingPedal>.12||input.hand)&&Math.abs(incline)<mu*gravity*.66)longAccel=-s.v/dt;

    if (s.v>3.5) {
      const blend=clamp((speed-3.5)/3.4,0,1);
      const slipF=Math.atan2(s.lateral+frontAxle*s.rotation,speed)-s.steer;
      const slipR=rearSlip;
      const fCap=Math.sqrt(Math.max(0,frontGripCap**2-frontLong**2))*(1-frontDamage*.34);
      const rCap=Math.sqrt(Math.max(0,rearGripCap**2-rearLong**2))*(input.hand?.36:1)*(1-rearDamage*.26);
      const frontB=car.profile==='super'?10.4:car.profile==='touring'?9.0:8.4;
      const rearB=assist?11.2:9.6;
      const lateralFront=pacejkaLateralForce(slipF,fCap,frontB,1.38,.42);
      const lateralRear=pacejkaLateralForce(slipR,rCap,rearB,1.36,input.hand?.65:.48);
      const yawInertia=car.mass*Math.max(1.22,car.wheelbase*.54);
      const moment=(lateralFront*frontAxle-lateralRear*rearAxle)/yawInertia;
      s.rotation+=moment*blend*dt;
      s.rotation=approach(s.rotation,s.v*Math.tan(s.steer)/car.wheelbase,13*(1-blend),dt);
      const stabilize=assist&&!input.hand?(15+wet*4.8)*Math.max(0,Math.abs(slipR)-.032):0;
      s.rotation*=Math.exp(-((input.hand?.19:.48)+stabilize)*dt);
      // Rotate both velocity components into the turning car's frame.
      longAccel+=s.lateral*s.rotation*blend;
      s.lateral+=((lateralFront+lateralRear)/car.mass-s.v*s.rotation)*blend*dt;
      s.lateral*=Math.exp(-7.5*(1-blend)*dt);
      if(assist&&!input.hand) {
        const limit=mu*gravity/Math.max(s.v,5)*1.06;
        s.rotation=approach(s.rotation,clamp(s.rotation,-limit,limit),18,dt);
        s.lateral*=Math.exp(-(.38+stabilize*1.18)*dt);
      }
      s.slip=approach(s.slip,Math.max(Math.abs(slipF),Math.abs(slipR),input.hand?.30:0),12,dt);
      const latG=(lateralFront+lateralRear)/car.mass;
      s.roll=approach(s.roll,-clamp(latG*.0064,-.08,.08)*(car.bodyRoll??1),9.2*(car.suspensionResponse??1),dt);
    } else {
      s.rotation=approach(s.rotation,s.v*Math.tan(s.steer)/car.wheelbase,16,dt);
      s.lateral=approach(s.lateral,0,13,dt);
      s.slip=approach(s.slip,0,9,dt);
      s.roll=approach(s.roll,0,9,dt);
    }
    s.v=clamp(s.v+longAccel*dt,-11,car.top/3.6+2);
    if(depth>0){s.lateral*=Math.exp(-depth*2.9*dt);s.rotation*=Math.exp(-depth*.95*dt);}
    if (speed<.18&&drivePedal<.08&&(Math.abs(incline)<.14||brakingPedal>.12||input.hand)) s.v=0;
    s.load=approach(s.load,longAccel,7.5,dt);
    // Four-wheel road surface imperfections (potholes, expansion joints, uneven off-road terrain)
    let bumpPitch=0,bumpRoll=0,bumpTarget=0,potholeKick=0;
    if(depth<.05&&speed>.8){
      const fxW=Math.sin(s.yaw),fzW=Math.cos(s.yaw),rxW=fzW,rzW=-fxW;
      const halfL=car.wheelbase*.48,halfT=(car.track??1.62)*.5;
      const fl=sampleRoadImperfection(s.x+fxW*halfL-rxW*halfT,s.z+fzW*halfL-rzW*halfT,s.surface);
      const fr=sampleRoadImperfection(s.x+fxW*halfL+rxW*halfT,s.z+fzW*halfL+rzW*halfT,s.surface);
      const rl=sampleRoadImperfection(s.x-fxW*halfL-rxW*halfT,s.z-fzW*halfL-rzW*halfT,s.surface);
      const rr=sampleRoadImperfection(s.x-fxW*halfL+rxW*halfT,s.z-fzW*halfL+rzW*halfT,s.surface);
      const spdGain=clamp(speed/14,0.2,1.35);
      bumpTarget=(fl.heightOffset+fr.heightOffset+rl.heightOffset+rr.heightOffset)*.25;
      bumpPitch=((fl.heightOffset+fr.heightOffset)-(rl.heightOffset+rr.heightOffset))*.16*spdGain;
      bumpRoll=((fl.heightOffset+rl.heightOffset)-(fr.heightOffset+rr.heightOffset))*.22*spdGain;
      const maxHit=Math.max(Math.abs(fl.bumpImpulse),Math.abs(fr.bumpImpulse),Math.abs(rl.bumpImpulse),Math.abs(rr.bumpImpulse));
      potholeKick=(fl.steerKick+fr.steerKick)*.5*spdGain;
      if((fl.isPothole||fr.isPothole)&&speed>4){
        s.steer=clamp(s.steer+potholeKick*dt*7.5,-.65,.65);
        s.potholeHit=Math.max(s.potholeHit??0,clamp(maxHit*.28*spdGain,0,.42));
      }
    }
    s.potholeHit=Math.max(0,(s.potholeHit??0)-dt*2.8);
    // Damped spring heave so suspension compresses and rebounds naturally over potholes
    const springF=(bumpTarget-(s.bumpHeave??0))*120-(s.bumpVel??0)*14;
    s.bumpVel=clamp((s.bumpVel??0)+springF*dt,-1.6,1.6);
    s.bumpHeave=clamp((s.bumpHeave??0)+s.bumpVel*dt,-.11,.09);
    s.pitch=approach(s.pitch,-clamp(longAccel*.0068,-.065,.065)+clamp(bumpPitch,-.032,.032),9.2*(car.suspensionResponse??1),dt);
    s.roll=clamp(s.roll+clamp(bumpRoll,-.035,.035)*dt*6.5,-.11,.11);
    const oldX=s.x,oldZ=s.z,oldYaw=s.yaw,from={x:oldX,z:oldZ,yaw:oldYaw};
    s.yaw=wrapAngle(s.yaw+s.rotation*dt);
    const fx=Math.sin(s.yaw),fz=Math.cos(s.yaw);
    s.x+=(fx*s.v+fz*s.lateral)*dt;
    s.z+=(fz*s.v-fx*s.lateral)*dt;
    s.road=course.locate(s.x,s.z);

    if(open) {
      const collide=(x,z,yaw)=>course.contact(x,z,yaw,car,from)||traffic?.contact(x,z,yaw,car,from);
      const hit=sweepPose(s,from,collide);
      if(hit) {
        resolveImpact(s,car,hit);
        s.road=course.locate(s.x,s.z);
      }
      useEnergy(economy,car,s,dt,Math.hypot(s.x-oldX,s.z-oldZ),drivePedal,brakingPedal,false);
      return;
    }
    const q=s.road;
    const limit=course.spec.width+3.8;
    if (Math.abs(q.offset)>limit) {
      const direction=Math.sign(q.offset);
      const over=q.offset-limit*direction;
      s.x-=over*q.rx; s.z-=over*q.rz;
      const outward=(fx*s.v+fz*s.lateral)*q.rx+(fz*s.v-fx*s.lateral)*q.rz;
      if (outward*direction>.6) {
        resolveImpact(s,car,{nx:-q.rx*direction,nz:-q.rz*direction,x:s.x+q.rx*direction,z:s.z+q.rz*direction});
        const away=wrapAngle(s.yaw-q.heading)*direction;
        if (away>0&&away<1.47) s.yaw=wrapAngle(s.yaw-direction*Math.min(.27,away*.28));
      }
      s.road=course.locate(s.x,s.z);
    }
    useEnergy(economy,car,s,dt,Math.hypot(s.x-oldX,s.z-oldZ),drivePedal,brakingPedal,false);
  }
  reset();
  return {state,update,reset,recover(){reset({recover:true});},togglePark,changeGear,refuel(){state.fuel=1;state.fuelAmount=economy.capacity;}};
}
