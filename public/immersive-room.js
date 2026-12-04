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

export class ImmersiveRoom {
  constructor(room,change,reduced,done) {
    this.room=room;this.change=change;this.reduced=reduced;this.done=done;
    this.camera=room.viewCamera.clone();
    this.ray=new T.Raycaster();
    this.items=[];this.assets=[];this.offset=0;this.phase='home';this.index=0;this.face=0;this.turn=0;this.isolation=0;
  }
  notify(){this.change(this.phase,this.key,this.items[this.index]?.asset,this.offset+this.index,this.assets.length,this.face);}
  draw(){
    if(this.phase==='home' || !this.room.host?.isConnected)return false;
    const view=this.room.viewCamera;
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
      const edges=new T.MeshStandardMaterial({color:key==='films'?0x352d26:0x9b8668,roughness:.92});
      const mesh=new T.Mesh(new T.BoxGeometry(rule.width,rule.height,rule.depth),[
        edges,edges,edges,edges,new T.MeshBasicMaterial({map:front,toneMapped:false}),new T.MeshBasicMaterial({map:back,toneMapped:false})
      ]);
      const slot=origin.clone().add(new T.Vector3((i-(selected.length-1)/2)*rule.step,rule.row,rule.front-.012*i));
      const angle=new T.Quaternion().setFromEuler(new T.Euler(-.10,(i-(selected.length-1)/2)*.085,(i%2?.025:-.026)));
      const home=slot.clone().add(new T.Vector3(0,-.08,-.18));
      mesh.position.copy(home);mesh.quaternion.copy(angle);
      mesh.castShadow=true;this.room.scene.add(mesh);
      return {asset,mesh,slot,home,angle};
    });
  }
  pageSize(){return this.key==='films'?4:5;}
  open(key,assets){
    if(this.phase!=='home' || !sets[key] || !this.room.objects[key]?.visible)return false;
    this.key=key;this.assets=assets;this.index=0;this.offset=0;this.face=0;this.phase='browse';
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
    const frameHeight=Math.max(size.height/.67,size.width/.73/Math.min(this.camera.aspect,1));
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
  }
}
