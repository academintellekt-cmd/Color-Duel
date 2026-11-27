const fs=require('fs'),path=require('path'),{EventEmitter}=require('events');
const {validKey}=require('./gamepad-input');
const LANGUAGES=['ru','en','de','fr','zh','ja'];
const COLORS=['red','green','blue','yellow'];
class Technician extends EventEmitter{
  constructor({file,preview=false,language='ru',ledPort}={}){
    super();this.file=file;this.settings={buttons:null,channels:[0,1,2,3,4,5,6,7],ledPort:ledPort??(preview?'off':'auto'),language,debounceMs:60,sideSwap:false};
    this.staff=null;this.blocked=false;this.counters=Array(8).fill(0);this.capture=null;this.capturePending=null;this.calibration=null;this.error='';this.ports=[];this.led={connected:false};this.devices=[];this.active=[];this.initialized=false;this.lastPress={};this.sideTest=null;
    if(file&&fs.existsSync(file)){try{const saved=JSON.parse(fs.readFileSync(file,'utf8'));saved.sideSwap=saved.sideSwap===true;try{this.validate({...this.settings,...saved});this.settings={...this.settings,...saved}}catch{const legacy={...this.settings};for(const key of['language','ledPort','channels'])if(saved[key]!==undefined)legacy[key]=saved[key];legacy.buttons=null;this.validate(legacy);this.settings=legacy;this.error='RECALIBRATION_REQUIRED'}}catch{this.error='SETTINGS_INVALID'}}
  }
  validate(s){
    if(s.buttons!==null){if(!Array.isArray(s.buttons)||s.buttons.length!==8||new Set(s.buttons).size!==8||s.buttons.some(key=>!validKey(key)))throw Error('Invalid button mapping')}
    if(!Array.isArray(s.channels)||s.channels.length!==8||new Set(s.channels).size!==8||s.channels.some(n=>!Number.isInteger(n)||n<0||n>7))throw Error('Invalid LED mapping');
    if(!/^(off|auto|COM[1-9]\d*)$/i.test(s.ledPort)||!LANGUAGES.includes(s.language))throw Error('Invalid settings');
    if(!Number.isInteger(s.debounceMs)||s.debounceMs<0||s.debounceMs>1000)throw Error('Invalid debounce');
    if(typeof s.sideSwap!=='boolean')throw Error('Invalid sides');
  }
  save(patch){const next={...this.settings,...patch};this.validate(next);if(this.file){fs.mkdirSync(path.dirname(this.file),{recursive:true});const tmp=this.file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(next,null,2)+'\n');fs.renameSync(tmp,this.file)}this.settings=next;this.emit('settings',next)}
  snapshot(){return{staff:this.staff,blocked:this.blocked,settings:this.settings,counters:[...this.counters],capture:this.capture,calibration:this.calibration,error:this.error,ports:this.ports,led:this.led,devices:this.devices,sideTest:this.sideTest}}
  publish(){this.emit('change',this.snapshot())}
  gateway({staff=null,blocked=false,error=''}){
    const wasActive=!!this.staff;this.staff=staff?.role==='technician'?staff:null;this.blocked=!!blocked;this.error=error;
    if(this.staff&&!wasActive){this.counters.fill(0);this.emit('enter')}
    if(!this.staff)this.sideTest=null;
    if(!this.staff){this.capture=null;this.capturePending=null;this.calibration=null;if(wasActive)this.emit('calibrate',-1)}
    this.publish();
  }
  ledStatus(status){this.led=status;if(!status.connected&&this.calibration){this.calibration=null;this.error='LED_NOT_CONNECTED';this.emit('calibrate',-1)}this.publish()}
  fallbackButtons(devices=this.devices){try{const base=JSON.parse(devices[0]);return Array.from({length:8},(_,i)=>JSON.stringify([...base,`button:${i}`]))}catch{return null}}
  effectiveButtons(){return this.settings.buttons||this.fallbackButtons(this.devices)}
  input(frame){
    if(!frame||!Array.isArray(frame.active)||!Array.isArray(frame.devices)||frame.active.length>256||frame.devices.length>16||frame.active.some(key=>!validKey(key)))return;
    const active=[...new Set(frame.active)].sort(),devices=[...new Set(frame.devices)].sort();
    const previous=this.active,disconnected=this.devices.some(device=>!devices.includes(device));
    this.active=active;this.devices=devices;
    if(!this.initialized){this.initialized=true;this.publish();return}
    const pressed=active.filter(key=>!previous.includes(key));
    if(this.capture!==null){
      if(disconnected){this.capture=null;this.capturePending=null;this.error='USB_CONTROLLER_LOST'}
      else if(pressed.length){
        const selected=pressed.find(key=>key.includes('"button:'))||pressed[0],target=this.capture;
        const buttons=(this.settings.buttons||this.fallbackButtons(devices)).slice(),source=buttons.indexOf(selected),old=buttons[target];
        buttons[target]=selected;if(source>=0&&source!==target)buttons[source]=old;
        this.save({buttons});this.capture=null;this.capturePending=null;this.error='';
      }
      this.publish();return;
    }
    const buttons=this.effectiveButtons();if(!buttons)return;
    const now=Date.now();
    for(const key of pressed){const slot=buttons.indexOf(key);if(slot<0)continue;
      if(now-(this.lastPress[key]||0)<this.settings.debounceMs)continue;
      this.lastPress[key]=now;
      if(this.staff){this.counters[slot]=(this.counters[slot]+1)%16;this.emit('pulse',slot,COLORS[slot%4])}
      else if(!this.blocked)this.emit('hit',Math.floor(slot/4),COLORS[slot%4]);
    }
    if(this.staff||disconnected)this.publish();
  }
  command(x){
    if(!this.staff)throw Error('Technician bracelet required');this.error='';
    if(x.type==='capture'){if(!Number.isInteger(x.slot)||x.slot<0||x.slot>7)throw Error('Invalid slot');this.capture=x.slot;this.capturePending=null}
    else if(x.type==='cancel'){this.capture=null;this.capturePending=null;this.calibration=null;this.emit('calibrate',-1)}
    else if(x.type==='port'){this.save({ledPort:String(x.port).toUpperCase().replace(/^OFF$/,'off').replace(/^AUTO$/,'auto')});this.calibration=null;this.emit('calibrate',-1);this.emit('port',this.settings.ledPort)}
    else if(x.type==='language')this.save({language:x.language});
    else if(x.type==='side-swap'){this.save({sideSwap:!!x.value});this.emit('side-swap',this.settings.sideSwap)}
    else if(x.type==='side-test'){this.sideTest=['left','right'].includes(x.side)?x.side:null;this.emit('side-test',this.sideTest)}
    else if(x.type==='debounce'){const value=Number(x.value);if(!Number.isInteger(value)||value<0||value>1000)throw Error('Invalid debounce');this.save({debounceMs:value})}
    else if(x.type==='calibrate'){
      if(!this.led.connected)throw Error('LED_NOT_CONNECTED');
      this.capture=null;this.capturePending=null;this.calibration={channel:0,assignments:Array(8).fill(null)};this.emit('calibrate',0);
    }else if(x.type==='corner'){
      if(!Number.isInteger(x.slot)||x.slot<0||x.slot>7)throw Error('Invalid slot');
      if(this.calibration){
        if(!this.led.connected)throw Error('LED_NOT_CONNECTED');
        const draft=this.calibration;if(draft.assignments[x.slot]!==null)throw Error('CORNER_USED');
        const assignments=[...draft.assignments];assignments[x.slot]=draft.channel;
        if(draft.channel===7){this.save({channels:assignments});this.calibration=null;this.emit('calibrate',-1)}
        else{this.calibration={channel:draft.channel+1,assignments};this.emit('calibrate',draft.channel+1)}
      }else this.emit('pulse',x.slot,'white');
    }else if(['close','block','unblock'].includes(x.type))this.emit('gateway-command',x.type);
    else if(x.type==='ports')this.emit('ports');
    else throw Error('Unknown technician command');
    this.publish();return this.snapshot();
  }
}
class Lighting{
  constructor(send,technician){this.send=send;this.technician=technician;this.phase=null;
    technician.on('pulse',(slot,color)=>this.pulse(slot,color));
    technician.on('calibrate',channel=>this.send(channel<0?'CLEAR':`CAL ${channel+1}`));
    technician.on('change',()=>this.update(this.state||{phase:'lobby'}));
  }
  pulse(slot,color){const code={red:'R',green:'G',blue:'B',yellow:'Y',white:'W'}[color];if(code&&Number.isInteger(slot)&&slot>=0&&slot<8){const p=slot<4?slot+4:slot-4;const physical=this.technician.settings.sideSwap?p:slot;this.send(`PULSE ${this.technician.settings.channels[physical]+1} ${code}`)}}
  update(state,force=false){
    this.state=state;const tech=this.technician,swap=!!tech.settings.sideSwap;
    let phase=tech.sideTest?`side-${tech.sideTest}`:tech.staff?'technician':tech.blocked?'blocked':state.phase;
    if(['gameover','results','leaderboard'].includes(phase)){
      const scores=state.mode==='rhythm'?state.accuracy:state.scores;
      const winner=scores?.[0]===scores?.[1]?(state.mode==='rhythm'&&state.scores[0]!==state.scores[1]?(state.scores[0]>state.scores[1]?0:1):2):(scores?.[0]>scores?.[1]?0:1);
      phase=`result-${winner}`;
    }
    if(!force&&phase===this.phase)return;this.phase=phase;this.send('CLEAR');
    if(tech.sideTest){const side=swap?1:0,mask=tech.settings.channels.slice(side*4,side*4+4).reduce((m,c)=>m|(1<<c),0);this.send(`FILL ${mask} W`);return}
    if(phase.startsWith('result-')){
      const winner=Number(phase.slice(-1));
      for(let p=0;p<2;p++){const side=swap?1-p:p,mask=tech.settings.channels.slice(side*4,side*4+4).reduce((m,c)=>m|(1<<c),0);this.send(`FILL ${mask} ${winner===2?'W':winner===p?'G':'R'}`)}
    }else this.send(`IDLE ${['lobby','ready'].includes(phase)?1:0}`);
    if(phase==='technician'&&tech.calibration)this.send(`CAL ${tech.calibration.channel+1}`);
  }
}
module.exports={Technician,Lighting};
