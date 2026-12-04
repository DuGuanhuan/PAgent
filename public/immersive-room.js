import * as T from '/three.module.js';

const sets = {
  records: {width:.32,height:.35,depth:.024,label:'唱片',step:.34,row:.72,front:.43,focus:[0,.93,.19],eye:[.24,.52,2.36]},
  books:   {width:.23,height:.32,depth:.041,label:'书',step:.25,row:1.36,front:.44,focus:[0,1.38,.27],eye:[.17,.37,1.90]},
  films:   {width:.18,height:.26,depth:.065,label:'录像带',step:.20,row:.48,front:.36,focus:[0,.74,.20],eye:[.24,.36,1.62]}
};
const pigments = [
  ['#302f27','#ddcead'],['#6d493c','#f0dbb7'],['#424d4e','#e9dec9'],['#4d513d','#f0e1c1'],
  ['#69543d','#f1dfbd'],['#473843','#ecdac3']
];

function wrap(ctx,text,x,y,width,lineHeight,max) {
  const characters=Array.from(text);
  let line='',lines=0;
  for(const char of characters) {
    if(char==='\n' || (line && ctx.measureText(line+char).width>width)) {
      if(++lines===max) {ctx.fillText(line+'…',x,y);return;}
      ctx.fillText(line,x,y);line='';y+=lineHeight;
    }
    if(char!=='\n')line+=char;
  }
  if(line)ctx.fillText(line,x,y);
}

function makeArtwork(asset,kind,width,height,wake,backs) {
  const canvas=document.createElement('canvas');
  canvas.width=Math.round(560*width/height);canvas.height=560;
  const ctx=canvas.getContext('2d');
  const w=canvas.width,h=canvas.height;
  const seed=Array.from(asset.title).reduce((sum,ch)=>sum+ch.codePointAt(0),0);
  const [ground,ink]=pigments[seed%pigments.length];
  function base() {
    ctx.fillStyle=backs?'#d7c8ab':ground;ctx.fillRect(0,0,w,h);
    const texture=ctx.getImageData(0,0,w,h);
    for(let i=0;i<texture.data.length;i+=4){
      const n=((Math.imul(i+seed,16807)>>>8)&15)-7;
      texture.data[i]+=n;texture.data[i+1]+=n;texture.data[i+2]+=n;
    }
    ctx.putImageData(texture,0,0);
    ctx.strokeStyle=backs?'#86694d6b':'#f4dfb167';
    ctx.strokeRect(14,14,w-28,h-28);
  }
  base();
  const x=32;
  if(backs){
    ctx.fillStyle='#584331';ctx.font='600 21px system-ui';
    ctx.fillText(asset.sample?'试听札记':kind==='books'?'阅读札记':kind==='films'?'观影札记':'收藏札记',x,62);
    ctx.font='26px Georgia, serif';
    wrap(ctx,asset.title,x,111,w-64,34,3);
    ctx.strokeStyle='#987d5d';ctx.beginPath();ctx.moveTo(x,188);ctx.lineTo(w-x,188);ctx.stroke();
    ctx.fillStyle='#40372a';ctx.font='23px system-ui';
    wrap(ctx,asset.sample?asset.caption:(asset.note || '还没有留下一句笔记。'),x,228,w-64,34,7);
    ctx.font='17px system-ui';ctx.fillText('HABITAT  /  ' + (asset.sample?'待试听':'个人收藏'),x,h-31);
  } else if(kind==='records'){
    // A printed design for uncatalogued sleeves, not a claim about the album's original cover.
    const palettes = [
      ['#d2be98','#756b53','#494d40','#333c34'],
      ['#d0b08c','#8b6d57','#685448','#433c35'],
      ['#c5c4aa','#788276','#53685f','#394d46'],
      ['#c9b79f','#8b786b','#635c5f','#413d41']
    ];
    const [paper,far,mid,near]=palettes[seed%palettes.length];
    ctx.fillStyle=paper;ctx.fillRect(0,0,w,h);
    ctx.fillStyle=far;ctx.globalAlpha=.67;
    ctx.beginPath();ctx.arc(w*.74,h*.365,w*.072,0,Math.PI*2);ctx.fill();
    ctx.globalAlpha=1;
    for(const [i,paint] of [far,mid,near].entries()){
      ctx.fillStyle=paint;ctx.beginPath();ctx.moveTo(0,h);
      for(let px=0;px<=w+4;px+=4){
        const n=px/w;
        const height=h*(.56+i*.11+Math.sin(n*6.7+seed*.048+i)*.069+
          Math.sin(n*15+i)*.022+Math.sin(n*53+i*8)*.009);
        ctx.lineTo(px,height);
      }
      ctx.lineTo(w,h);ctx.fill();
    }
    const texture=ctx.getImageData(0,0,w,h);
    for(let i=0;i<texture.data.length;i+=4){
      const n=((Math.imul(i+seed,2654435761)>>>13)&15)-7;
      for(let c=0;c<3;c++)texture.data[i+c]+=n;
    }
    ctx.putImageData(texture,0,0);
    ctx.strokeStyle='#332e2557';ctx.strokeRect(12,12,w-24,h-24);
    ctx.fillStyle='#312d21';ctx.font='500 15px system-ui';ctx.fillText('H A B I T A T  /  S L E E V E',x,43);
    ctx.font='36px Georgia, serif';wrap(ctx,asset.title,x,103,w-64,43,3);
    ctx.font='16px system-ui';wrap(ctx,asset.creator || '个人收藏',x,157,w-64,21,2);
  } else {
    ctx.fillStyle=ink;ctx.font='500 19px system-ui';
    ctx.fillText(asset.sample?'HABITAT  /  待试听':'HABITAT  /  '+sets[kind].label,x,62);
    ctx.font='38px Georgia, serif';
    wrap(ctx,asset.title,x,125,w-64,46,4);
    ctx.font='19px system-ui';
    wrap(ctx,asset.creator || (asset.sample?'编辑推荐':'个人收藏'),x,330,w-64,27,3);
    ctx.strokeStyle='#f0e0b652';ctx.lineWidth=1.1;
    for(let i=1;i<16;i++){
      ctx.beginPath();ctx.arc(w*.80,h*.88,i*9.2,0,Math.PI*2);ctx.stroke();
    }
  }
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
  if(!backs && /^(?:https:\/\/|\/api\/cover\?)/i.test(asset.cover || '')){
    const image=new Image();image.crossOrigin='anonymous';
    image.onload=()=>{
      if(map.userData.closed)return;
      ctx.fillStyle=ground;ctx.fillRect(0,0,w,h);
      const factor=Math.min(w/image.naturalWidth,h/image.naturalHeight);
      const a=image.naturalWidth*factor,b=image.naturalHeight*factor;
      ctx.drawImage(image,(w-a)/2,(h-b)/2,a,b);map.needsUpdate=true;wake();
    };
    image.src=asset.cover;
  }
  return map;
}
function disposePiece(piece){
  piece.mesh.geometry.dispose();
  for(const material of new Set(piece.mesh.material)){
    if(material.map){material.map.userData.closed=true;material.map.dispose();}
    material.dispose();
  }
  piece.mesh.removeFromParent();
}

const photoShots = {
  records:{x:.838,y:.762,frameX:.59,frameY:.60,zoom:1.88,extent:.265,yaw:-.27,roll:-.095},
  books:{x:.398,y:.401,frameX:.50,frameY:.56,zoom:1.77,extent:.28,yaw:-.095,roll:-.036},
  films:{x:.620,y:.577,frameX:.54,frameY:.62,zoom:1.71,extent:.229,yaw:.09,roll:.035}
};
const photoRatio=1500/844;
const mountPhotoLight=()=>{
  const world=new T.Scene();
  world.add(new T.HemisphereLight(0xf2dac3,0x605a52,1.65));
  const lamp=new T.DirectionalLight(0xffc587,2.15);
  lamp.position.set(1.6,2.2,2.7);
  world.add(lamp);
  return world;
};

export class ImmersiveRoom {
  constructor(room,change,reduced,done) {
    this.room=room;this.change=change;this.reduced=reduced;this.done=done;
    this.camera=room.viewCamera.clone();
    this.photoPlate=room.host.querySelector('.photo-plate');
    this.photoLip=room.host.querySelector('.photo-lip');
    if(this.photoPlate){
      this.photoWorld=mountPhotoLight();
      this.camera.position.set(0,0,0);this.camera.quaternion.identity();
      this.photoProgress=0;
    }
    this.ray=new T.Raycaster();
    this.items=[];this.assets=[];this.offset=0;this.phase='home';this.index=0;this.face=0;this.turn=0;this.isolation=0;
  }
  notify(){this.change(this.phase,this.key,this.items[this.index]?.asset,this.offset+this.index,this.assets.length,this.face);}
  draw(){
    if(this.phase==='home' || !this.room.host?.isConnected)return false;
    const view=this.room.viewCamera;
    if(this.photoPlate){
      const pose=this.photoFrame(this.photoProgress);
      if(!pose)return true;
      if(this.phase==='inspect' && !this.moving && this.items[this.index])this.snapInspect();
      if(this.phase==='browse' && !this.moving)for(const item of this.items)this.photoSlot(item,this.photoProgress);
      this.room.renderer.render(this.photoWorld,this.camera);
      return true;
    }
    this.camera.aspect=view.aspect;this.camera.fov=view.fov;
    this.camera.updateProjectionMatrix();
    if(this.phase==='inspect' && !this.moving && this.items[this.index])this.snapInspect();
    // Keep the prop in the same scene; a restrained distance fade draws the
    // eye to the object without replacing the room with a dialog backdrop.
    const fog=this.room.scene.fog;
    const near=fog?.near,far=fog?.far;
    if(fog && this.isolation){
      fog.near=T.MathUtils.lerp(near,.84,this.isolation);
      fog.far=T.MathUtils.lerp(far,7.5,this.isolation);
    }
    this.room.renderer.render(this.room.scene,this.camera);
    if(fog){fog.near=near;fog.far=far;}
    return true;
  }
  photoFrame(progress) {
    const {clientWidth:w,clientHeight:h}=this.room.host;
    const shot=photoShots[this.key];
    if(!shot || !w || !h)return;
    this.camera.aspect=w/h;
    this.camera.fov=33;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    const width=Math.max(w,h*photoRatio);
    const height=width/photoRatio;
    const factor=T.MathUtils.lerp(1,shot.zoom,progress);
    const fullW=width*factor, fullH=height*factor;
    const mobile=w/h<.95;
    const defaultX=-(width-w)*(mobile?.58:.5),defaultY=-(height-h)*.5;
    const left=T.MathUtils.clamp(T.MathUtils.lerp(defaultX,w*(mobile?.50:shot.frameX)-fullW*shot.x,progress),w-fullW,0);
    const top=T.MathUtils.clamp(T.MathUtils.lerp(defaultY,h*shot.frameY-fullH*shot.y,progress),h-fullH,0);
    const transform='translate('+left+'px,'+top+'px) scale('+factor+')';
    for(const layer of [this.photoPlate,this.photoLip]){
      layer.style.width=width+'px';layer.style.height=height+'px';layer.style.transform=transform;
    }
    this.room.host.style.setProperty('--photo-focus',this.isolation);
    this.photoLip.hidden=this.key!=='records' || progress<.09 || this.isolation>.23;
    const x=(left+fullW*shot.x)/w, y=(top+fullH*shot.y)/h;
    const tan=Math.tan(T.MathUtils.degToRad(this.camera.fov/2));
    const rule=sets[this.key];
    const safeExtent=Math.min(shot.extent,w/h*.65*rule.height/rule.width);
    const extent=safeExtent*(.64+.36*progress);
    const depth=rule.height/(2*tan*extent);
    return new T.Vector3((2*x-1)*depth*tan*w/h,(1-2*y)*depth*tan,-depth);
  }
  photoSlot(item,progress,stowed=0){
    const pos=this.photoFrame(progress);
    if(!pos)return;
    pos.y-=stowed*sets[this.key].height*.40;
    pos.z-=stowed*.13;
    item.mesh.position.copy(pos);item.slot.copy(pos);
  }
  animate(duration,paint,finish){
    const id=++this.turn;
    const start=performance.now();
    this.moving=true;
    this.room.host.dataset.spatialMoving='true';
    const tick=()=>{
      if(this.turn!==id || !this.room.host?.isConnected)return;
      const t=this.reduced.matches?1:Math.min((performance.now()-start)/duration,1);
      paint(T.MathUtils.smootherstep(t,0,1));
      if(t<1){this.draw();requestAnimationFrame(tick);}
      else {this.moving=false;this.room.host.dataset.spatialMoving='false';finish?.();this.draw();}
    };
    tick();
  }
  createPieces(key,assets){
    const rule=sets[key],origin=this.room.objects[key].position;
    const selected=assets.slice(this.offset,this.offset+this.pageSize());
    this.items=selected.map((asset,i)=>{
      const front=makeArtwork(asset,key,rule.width,rule.height,()=>this.draw(),false);
      const back=makeArtwork(asset,key,rule.width,rule.height,()=>this.draw(),true);
      const edges=new T.MeshStandardMaterial({color:key==='films'?0x30241d:0x9b8668,roughness:.92});
      const mesh=new T.Mesh(new T.BoxGeometry(rule.width,rule.height,rule.depth),[
        edges,edges,edges,edges,new T.MeshBasicMaterial({map:front,toneMapped:false}),new T.MeshBasicMaterial({map:back,toneMapped:false})
      ]);
      const slot=origin.clone().add(new T.Vector3((i-(selected.length-1)/2)*rule.step,rule.row,rule.front-.012*i));
      const angle=new T.Quaternion().setFromEuler(new T.Euler(-.10,(i-(selected.length-1)/2)*.085,(i%2?.025:-.026)));
      const home=slot.clone().add(new T.Vector3(0,-.08,-.18));
      mesh.position.copy(home);mesh.quaternion.copy(angle);
      if(this.photoPlate){
        const shot=photoShots[key];
        mesh.quaternion.setFromEuler(new T.Euler(-.10,shot.yaw,shot.roll));
        (this.photoWorld).add(mesh);
        const item={asset,mesh,slot,home,angle:mesh.quaternion.clone()};
        this.photoSlot(item,this.photoProgress,1-this.photoProgress);
        return item;
      }
      mesh.castShadow=true;this.room.scene.add(mesh);
      return {asset,mesh,slot,home,angle};
    });
  }
  pageSize(){return this.photoPlate?1:this.key==='films'?4:5;}
  open(key,assets){
    if(this.phase!=='home' || !sets[key] || !this.room.objects[key]?.visible)return false;
    this.key=key;this.assets=assets;this.index=0;this.offset=0;this.face=0;this.phase='browse';
    if(this.photoPlate){
      this.photoProgress=0;
      this.createPieces(key,assets);
      this.notify();
      this.animate(780,t=>{
        this.photoProgress=t;
        for(const item of this.items){
          this.photoSlot(item,t,1-T.MathUtils.smoothstep(t,.25,.94));
          item.mesh.visible=t>.14;
        }
      });
      return true;
    }
    this.camera.copy(this.room.viewCamera);this.createPieces(key,assets);
    const from=this.camera.position.clone(), facing=this.camera.quaternion.clone();
    const rule=sets[key],pos=this.room.objects[key].position;
    const target=pos.clone().add(new T.Vector3(...rule.focus));
    const into=target.clone().add(new T.Vector3(...rule.eye));
    if(this.camera.aspect<.85)into.z+=.44;
    const dest=this.camera.clone();dest.position.copy(into);dest.lookAt(target);
    this.notify();
    this.animate(575,t=>{
      this.camera.position.lerpVectors(from,into,t);this.camera.quaternion.slerpQuaternions(facing,dest.quaternion,t);
      const lift=T.MathUtils.smoothstep(t,.27,.94);
      for(const item of this.items)item.mesh.position.lerpVectors(item.home,item.slot,lift);
    });
    return true;
  }
  inspectPose(item) {
    const size=sets[this.key];
    const frameHeight=Math.max(size.height/(this.photoPlate?.58:.67),size.width/.73/Math.min(this.camera.aspect,1));
    const distance=frameHeight/(2*Math.tan(T.MathUtils.degToRad(this.camera.fov/2)));
    const position=new T.Vector3(0,.025,-distance).applyQuaternion(this.camera.quaternion).add(this.camera.position);
    const base=this.camera.quaternion.clone().multiply(new T.Quaternion().setFromEuler(new T.Euler(.07,-.16,-.047)));
    return {position,quaternion:base.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),this.face*Math.PI))};
  }
  snapInspect(){
    const item=this.items[this.index],pose=this.inspectPose(item);
    item.mesh.position.copy(pose.position);item.mesh.quaternion.copy(pose.quaternion);
  }
  pick(clientX,clientY){
    if(this.phase!=='browse' || this.moving || !this.items.length)return false;
    const bounds=this.room.host.getBoundingClientRect();
    this.camera.updateMatrixWorld();
    this.ray.setFromCamera(new T.Vector2((clientX-bounds.left)/bounds.width*2-1,1-(clientY-bounds.top)/bounds.height*2),this.camera);
    const hit=this.ray.intersectObjects(this.items.map(x=>x.mesh),false)[0];
    if(!hit)return false;
    this.inspect(this.items.findIndex(x=>x.mesh===hit.object));
    return true;
  }
  step(amount){
    if(this.phase!=='browse' || this.moving || !this.items.length)return;
    const before=this.items[this.index];
    const position=(this.offset+this.index+amount+this.assets.length)%this.assets.length;
    const offset=Math.floor(position/this.pageSize())*this.pageSize();
    if(offset!==this.offset){
      this.items.forEach(disposePiece);
      this.offset=offset;this.createPieces(this.key,this.assets);
      this.items.forEach(item=>item.mesh.position.copy(item.slot));
    }
    this.index=position-this.offset;
    const next=this.items[this.index];
    this.notify();
    if(before===next)return;
    const start=next.mesh.position.clone();
    this.animate(175,t=>{
      before.mesh.position.copy(before.slot);
      next.mesh.position.lerpVectors(start,next.slot,t);
      next.mesh.position.z+=Math.sin(Math.PI*t)*.12;
    });
  }
  inspect(index=this.index){
    if(this.phase!=='browse' || this.moving || !this.items[index])return;
    this.index=index;this.phase='inspect';this.face=0;
    const item=this.items[index],from=item.mesh.position.clone(),angle=item.mesh.quaternion.clone(),pose=this.inspectPose(item);
    this.notify();
    this.animate(350,t=>{
      this.isolation=t;
      item.mesh.position.lerpVectors(from,pose.position,t);
      item.mesh.position.y+=Math.sin(Math.PI*t)*.11;
      item.mesh.quaternion.slerpQuaternions(angle,pose.quaternion,t);
    });
  }
  flip(){
    if(this.phase!=='inspect' || this.moving)return;
    const item=this.items[this.index],angle=item.mesh.quaternion.clone();
    this.face=1-this.face;this.notify();
    const dest=this.inspectPose(item).quaternion;
    this.animate(290,t=>item.mesh.quaternion.slerpQuaternions(angle,dest,t));
  }
  back(){
    if(this.phase==='home' || this.phase==='return')return;
    if(this.phase==='inspect'){
      const item=this.items[this.index],from=item.mesh.position.clone(),angle=item.mesh.quaternion.clone();
      const shade=this.isolation;
      this.phase='stowing';this.notify();
      this.animate(295,t=>{
        this.isolation=shade*(1-t);
        item.mesh.position.lerpVectors(from,item.slot,t);
        item.mesh.quaternion.slerpQuaternions(angle,item.angle,t);
      },()=>{this.phase='browse';this.face=0;this.notify();});
      return;
    }
    this.phase='return';this.notify();
    if(this.photoPlate){
      const progress=this.photoProgress;
      this.animate(690,t=>{
        this.photoProgress=progress*(1-t);
        for(const item of this.items){
          this.photoSlot(item,this.photoProgress,T.MathUtils.smoothstep(t,.12,.7));
          item.mesh.visible=t<.86;
        }
      },()=>this.finish());
      return;
    }
    const home=this.room.viewCamera,from=this.camera.position.clone(),angle=this.camera.quaternion.clone();
    const pieces=this.items.map(item=>item.mesh.position.clone());
    const shade=this.isolation;
    this.animate(445,t=>{
      this.isolation=shade*(1-t);
      this.camera.position.lerpVectors(from,home.position,t);
      this.camera.quaternion.slerpQuaternions(angle,home.quaternion,t);
      this.items.forEach((item,i)=>item.mesh.position.lerpVectors(pieces[i],item.home,t));
    },()=>this.finish());
  }
  finish(){
    const key=this.key;
    this.dispose();
    this.notify();
    this.room.draw();
    this.done(key);
  }
  dispose(){
    ++this.turn;
    for(const item of this.items)disposePiece(item);
    this.items=[];this.assets=[];this.phase='home';this.moving=false;this.isolation=0;
    if(this.photoPlate){
      for(const layer of [this.photoPlate,this.photoLip])layer.removeAttribute('style');
      this.photoLip.hidden=true;this.room.host?.style.removeProperty('--photo-focus');
      this.photoProgress=0;
    }
  }
}
