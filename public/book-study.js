import * as T from '/three.module.js';
const $=s=>document.querySelector(s), stage=$('#stage'), main=$('main'), cue=$('#cue'), action=$('#action');
const lerp=T.MathUtils.lerp, ease=(n,a=0,b=1)=>T.MathUtils.smootherstep(n,a,b);
const vec=(x,y,z)=>new T.Vector3(x,y,z);
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const name='长日将尽';
let seed=574391;
function rand(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
function texture(w,h,paint){
  const c=document.createElement('canvas');c.width=w;c.height=h;
  paint(c.getContext('2d'),w,h);
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=6;return t;
}
function cloth(ctx,w,h,color){
  ctx.fillStyle=color;ctx.fillRect(0,0,w,h);
  for(let x=0;x<w;x+=2){ctx.fillStyle=x%4?'#efd4a324':'#130e0b22';ctx.fillRect(x,0,1,h)}
  for(let y=0;y<h;y+=2){ctx.fillStyle=y%4?'#cdb79820':'#0c090916';ctx.fillRect(0,y,w,1)}
}
function wood(ctx,w,h){
  const cells=96, bands=Array.from({length:cells+3},()=>rand());
  const pix=ctx.createImageData(w,h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=x/w,v=y/h;
    const warp=(u+.015*Math.sin(v*4.9+u*6)+.007*Math.sin(v*14+u*12)+.006*Math.sin(v*29+u*46))*cells+3;
    const a=Math.max(0,Math.min(cells+1,Math.floor(warp))), t=warp-Math.floor(warp);
    const n=lerp(bands[a],bands[a+1],t*t*(3-2*t));
    const fine=Math.sin(warp*9+v*2)*2.1+(rand()-.5)*7;
    const grain=(n-.5)*27+fine+7*Math.sin(u*40+v*1.5)+4*Math.sin(v*13+u*2);
    const i=(y*w+x)*4;
    pix.data[i]=103+grain;pix.data[i+1]=67+grain*.72;pix.data[i+2]=43+grain*.45;pix.data[i+3]=255;
  }ctx.putImageData(pix,0,0);
}
function paper(ctx,w,h){
  ctx.fillStyle='#d7c6a4';ctx.fillRect(0,0,w,h);
  for(let i=0;i<7500;i++){ctx.fillStyle=i%3?'#5e42201b':'#fff4d241';ctx.fillRect(rand()*w,rand()*h,.8+rand()*2,1)}
  const edge=ctx.createLinearGradient(0,0,w,0);
  edge.addColorStop(0,'#402b2466');edge.addColorStop(.16,'#4f37290b');edge.addColorStop(.88,'#644f3200');edge.addColorStop(1,'#573b312d');
  ctx.fillStyle=edge;ctx.fillRect(0,0,w,h);
}
function titleArt(which){
  if(which==='spine')return texture(112,640,(c,w,h)=>{
    cloth(c,w,h,'#48352d');c.strokeStyle='#ba955c';c.lineWidth=1.5;c.strokeRect(11,14,w-22,h-28);
    for(let i=0;i<4;i++){c.fillStyle='#d7bb80';c.textAlign='center';c.font='36px serif';c.fillText(name[i],w/2,125+i*58)}
    c.font='15px serif';c.fillText('K. ISHIGURO',w/2,544);
  });
  return texture(512,704,(c,w,h)=>{
    if(which==='cover'){
      cloth(c,w,h,'#48352d');
      c.strokeStyle='#c8a469';c.lineWidth=2;c.strokeRect(27,25,w-54,h-50);
      c.strokeRect(35,33,w-70,h-66);
      c.fillStyle='#ddbf83';c.textAlign='center';c.font='48px serif';c.fillText(name,w/2,183);
      c.font='22px Georgia';c.fillText('THE REMAINS OF THE DAY',w/2,230);
      c.font='24px serif';c.fillText('石黑一雄',w/2,575);
      c.beginPath();c.arc(w/2,398,45,0,Math.PI*2);c.stroke();
      c.moveTo(w/2-66,448);c.lineTo(w/2+66,448);c.stroke();
      return;
    }
    paper(c,w,h);c.fillStyle='#4c392c';c.font='18px Georgia';c.fillText('H A B I T A T     /     R E A D I N G   R O O M',64,105);
    c.font='43px serif';c.fillText(which==='left'?name:'阅读札记',64,218);
    c.strokeStyle='#786345';c.beginPath();c.moveTo(63,269);c.lineTo(448,269);c.stroke();
    c.font='24px serif';const lines=which==='left'?['石黑一雄','The Remains of the Day']:['有些故事不是讲完的，','是把最后一页合上以后，','才在房间里慢慢响起来。'];
    lines.forEach((line,i)=>c.fillText(line,64,322+i*51));c.font='19px Georgia';c.fillText(which==='left'?'01':'02',246,628);
  });
}
function build(){
  const renderer=new T.WebGLRenderer({antialias:true,alpha:false,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.65));
  renderer.setClearColor('#282421');
  renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;
  renderer.shadowMap.autoUpdate=false;
  stage.append(renderer.domElement);
  const scene=new T.Scene();scene.background=new T.Color('#272825');
  scene.fog=new T.Fog('#272825',6,13);
  const camera=new T.PerspectiveCamera(34,1,.035,22);
  const std=(color,roughness=.82,o={})=>new T.MeshStandardMaterial({color,roughness,...o});
  const grain=texture(440,720,wood);
  const bump=grain.clone();bump.colorSpace=T.NoColorSpace;bump.needsUpdate=true;
  const walnut=std('#ded3be',.56,{map:grain,bumpMap:bump,bumpScale:.0034});
  const endgrain=std('#805537',.68,{map:grain,bumpMap:bump,bumpScale:.002});
  const warm=std('#996743',.65,{map:grain,bumpMap:bump,bumpScale:.002});
  const wall=std('#53544b',.97), niche=std('#483329',.91,{map:grain,bumpMap:bump,bumpScale:.002});
  const brass=std('#9a7444',.37,{metalness:.56}), black=std('#302925',.93);
  function finish(g,m,parent,x,y,z,shadow=true){
    const o=new T.Mesh(g,m);o.position.set(x,y,z);parent.add(o);
    o.castShadow=shadow;o.receiveShadow=true;return o;
  }
  function box(w,h,d,m,x,y,z,parent=scene,shadow=true){return finish(new T.BoxGeometry(w,h,d),m,parent,x,y,z,shadow)}
  function rounded(w,h,d,r,m,x,y,z,parent=scene,shadow=true){
    const a=w/2-r,b=h/2-r;
    const sh=new T.Shape();sh.moveTo(-a,-b);sh.lineTo(a,-b);sh.lineTo(a,b);sh.lineTo(-a,b);sh.closePath();
    const g=new T.ExtrudeGeometry(sh,{depth:d-2*r,steps:1,bevelEnabled:true,bevelSegments:2,bevelSize:r,bevelThickness:r});
    g.translate(0,0,-d/2+r);
    // Extrusion UVs are world-sized; map the face to the full stock texture.
    const attr=g.getAttribute('uv'),pos=g.getAttribute('position');
    for(let i=0;i<attr.count;i++)attr.setXY(i,pos.getX(i)/w+.5,pos.getY(i)/h+.5);
    return finish(g,m,parent,x,y,z,shadow);
  }
  function cylinder(a,b,h,m,x,y,z,p=scene,shadow=true){return finish(new T.CylinderGeometry(a,b,h,40),m,p,x,y,z,shadow)}
  const hemi=new T.HemisphereLight('#adb8c3','#413835',.91);scene.add(hemi);
  const blue=new T.DirectionalLight('#9bbce9',.78);blue.position.set(-2,2,1.25);scene.add(blue);
  const cabinetLight=new T.SpotLight('#ffd7ad',27,6,1.1,.72,2);
  cabinetLight.position.set(1.66,2.48,2.58);cabinetLight.target.position.set(.24,1.32,.19);scene.add(cabinetLight,cabinetLight.target);
  cabinetLight.castShadow=true;cabinetLight.shadow.mapSize.set(1024,1024);cabinetLight.shadow.camera.near=.45;
  cabinetLight.shadow.camera.far=7;cabinetLight.shadow.bias=-.00013;cabinetLight.shadow.normalBias=.010;
  // A second warm source is mounted inside the table lamp, not bound to the book.
  const inner=new T.PointLight('#ffd29a',4.4,3.9,2);inner.position.set(-.62,1.17,1.62);scene.add(inner);
  const fill=new T.DirectionalLight('#c3b392',.26);fill.position.set(.5,2,3);scene.add(fill);
  box(7,3.7,.11,wall,0,1.83,-.68,scene,false);
  box(.14,3.7,5.6,std('#343f43'),-1.52,1.84,1.4,scene,false);
  box(7,.07,6,endgrain,0,-.042,1,scene,false);
  // A cold window is geometry as well. Its highlights are not from a backdrop.
  const glass=std('#668398',.27,{emissive:'#486980',emissiveIntensity:.73,metalness:.17});
  box(.017,1.62,1.20,glass,-1.437,1.82,.77,scene,false);
  for(const z of [.14,.74,1.38])box(.071,1.70,.032,black,-1.407,1.82,z);
  for(const y of [.99,1.75,2.65])box(.076,.035,1.26,black,-1.407,y,.77);
  for(let i=0;i<85;i++){
    const y=1.0+rand()*1.61,z=.18+rand()*1.17;
    box(.004,.025+rand()*.052,.0015,i%4?glass:std('#b5c0bd',.35,{emissive:'#333c46',emissiveIntensity:.5}),-1.423,y,z,scene,false);
  }
  box(2.61,2.49,.041,niche,.02,1.26,-.48,scene,false);
  for(const x of [-1.29,.82,1.33])rounded(.074,2.53,.54,.009,walnut,x,1.27,-.196);
  for(const y of [.31,.64,.99,1.34,1.70,2.07,2.52])rounded(2.60,.048,.565,.006,walnut,.021,y,-.20);
  for(const s of [-1,1]){
    rounded(1.22,.235,.057,.007,warm,.021+s*.63,.178,.096);
    const knob=cylinder(.026,.022,.024,brass,.021+s*.63,.192,.147);knob.rotation.x=Math.PI/2;
  }
  const clothShades=['#5b4437','#938467','#313f43','#635e4f','#74534a','#8c795c','#4d5042','#422e28','#b0a183','#746c53'];
  const stacks=[[.667,-1.218,-.37],[.667,.29,1.25],[1.017,-1.218,1.25],
    [1.367,-1.218,-.68],[1.367,-.42,.279],[1.367,.351,1.25],
    [1.727,-1.218,.28],[1.727,.78,1.25],[2.097,-1.218,-.55],[2.097,-.03,1.25]];
  const ceramic=std('#7e7865',.42);
  const vaseProfile=[[0,0],[.075,0],[.087,.042],[.084,.106],[.055,.144],[.026,.163],[.025,.185],[.018,.185],[.016,.171]].map(([r,h])=>new T.Vector2(r,h));
  finish(new T.LatheGeometry(vaseProfile,36),ceramic,scene,-.555,1.367,.015);
  for(let i=0;i<4;i++){const o=rounded(.229,.028+i*.003,.16,.003,std(clothShades[i+2]),-.08+i*.019,.689+i*.030,.019);o.rotation.y=i*.07;}
  const pictureFrame=rounded(.223,.274,.024,.005,endgrain,.53,1.867,-.010);
  pictureFrame.rotation.set(-.14,.08,-.05);
  box(.184,.233,.005,std('#95866c'),0,0,.015,pictureFrame);
  box(.121,.161,.005,std('#5f675d'),0,.005,.018,pictureFrame);
  const spines=new Map();
  for(const [y,min,max] of stacks){
    let x=min;
    while(x<max-.043){
      const w=Math.min(.025+rand()*.068,max-x),h=.16+rand()*(y>2.09?.17:.11);
      const shade=clothShades[Math.floor(rand()*clothShades.length)], book=std(shade,.95);
      const motif=Math.floor(rand()*3), spineKey=shade+motif;
      const z=-.046+(rand()-.5)*.08,d=.178+rand()*.05;
      if(!spines.has(spineKey))spines.set(spineKey,texture(28,188,(c,tw,th)=>{
        cloth(c,tw,th,shade);c.strokeStyle='#bfac7766';c.strokeRect(4,7,tw-8,th-14);
        c.fillStyle=motif===1?'#d1b99278':'#d5b983aa';
        for(let i=0;i<3+motif*3;i++)c.fillRect(8,18+i*7,6+rand()*8,1+rand()*2);
        c.fillRect(6,th-32,tw-12,2);
      }));
      const facing=std('#fff4dc',.94,{map:spines.get(spineKey)});const side=std('#b5a487',.94);
      const mesh=box(w,h,d,[book,book,side,book,facing,book],x+w/2,y+h/2,z);
      mesh.rotation.y=(rand()-.48)*.14;mesh.rotation.z=(rand()-.5)*.012;
      x+=w+.005+rand()*.010;if(x>.79 && x<.857)x=.86;
    }
  }
  // Desk surface, lamp, coaster, pencil and closed notebook share this geometry and light.
  rounded(2.16,.086,1.29,.014,walnut,.09,.774,1.68);
  for(const x of [-.87,1.04])for(const z of [1.15,2.21])rounded(.075,.76,.075,.008,endgrain,x,.372,z);
  cylinder(.128,.152,.038,brass,-.62,.838,1.62);
  cylinder(.019,.024,.357,brass,-.62,1.023,1.62);
  const shadeMat=std('#bba47d',.89,{emissive:'#6c3b14',emissiveIntensity:.67,side:T.DoubleSide});
  finish(new T.CylinderGeometry(.074,.176,.16,56,1,true),shadeMat,scene,-.62,1.258,1.62,false);
  cylinder(.078,.078,.011,brass,-.62,1.344,1.62);
  const mugMat=std('#ada394',.42);
  const mugProfile=[new T.Vector2(0,0),new T.Vector2(.049,0),new T.Vector2(.060,.050),new T.Vector2(.062,.084),new T.Vector2(.056,.086),new T.Vector2(.055,.068),new T.Vector2(.044,.011),new T.Vector2(0,.011)];
  finish(new T.LatheGeometry(mugProfile,36),mugMat,scene,.77,.821,1.41);
  const handle=finish(new T.TorusGeometry(.028,.0075,9,24),mugMat,scene,.829,.865,1.41);handle.rotation.y=-.25;
  cylinder(.074,.075,.007,endgrain,.77,.818,1.41);
  const pencil=box(.009,.010,.143,std('#7a5741',.64),.697,.822,1.94);pencil.rotation.y=.49;
  rounded(.19,.023,.268,.005,std('#493d31',.86),-.43,.830,1.79);
  // The hero book is built from boards, spine, paper block, and a working hinge.
  const hero=new T.Group();scene.add(hero);
  const W=.203,H=.274,D=.036,edge=.0032;
  const coverMap=titleArt('cover'),leftArt=titleArt('left'),rightArt=titleArt('right');
  const leather=std('#746257',.78), face=std('#fff5e5',.79,{map:coverMap});
  const paperSide=texture(160,96,(c,w,h)=>{
    c.fillStyle='#cbb794';c.fillRect(0,0,w,h);
    for(let y=1;y<h;y+=2){c.fillStyle=y%6===1?'#67503772':'#8d6d3b43';c.fillRect(0,y,w,1);}
  });
  const leaf=std('#fff2cf',.88,{map:paperSide});
  // Rotated UVs put the page lines through the thickness rather than along its height.
  const leafY=paperSide.clone();leafY.rotation=Math.PI/2;leafY.center.set(.5,.5);leafY.needsUpdate=true;
  const trim=std('#f7e4c5',.89,{map:leafY});
  box(W-.013,H-.016,.025,[trim,trim,leaf,leaf,leaf,leaf],.002,0,-.002,hero);
  rounded(W,H,.006,.002,leather,0,0,-D/2+edge,hero);
  box(.006,H,.037,[std('#f1e0ba',.84,{map:titleArt('spine')}),leather,leather,leather,leather,leather],-W/2+.003,0,0,hero);
  const hinge=new T.Group();hero.add(hinge);hinge.position.set(-W/2+.002,0,D/2-.004);
  box(W-.003,H,.005,[leather,leather,leather,leather,face,leather],W/2-.003,0,0,hinge);
  box(W-.016,H-.021,.002,[leaf,leaf,leaf,leaf,std('#fff1d7',.89,{map:rightArt}),leaf],.004,0,.0122,hero);
  box(W-.015,H-.020,.0017,[leaf,leaf,leaf,leaf,leaf,std('#fff1d7',.89,{map:leftArt})],W/2-.001,0,-.0036,hinge);
  const bookmark=box(.013,.035,.001,std('#8e4835',.92),.041,-H/2-.009,.008,hero);bookmark.rotation.z=.11;
  // Six keyframes keep the draw, the turn, and the desk landing distinct.
  const shelf=vec(.317,1.368+H/2,-.034), pull=vec(.317,1.368+H/2,.29), free=vec(.36,1.554,.74);
  const carry=vec(.37,1.16,1.55), land=vec(.40,.817+D/2,1.77);
  const upright=new T.Quaternion().setFromEuler(new T.Euler(0,Math.PI*.50,.004));
  const tilt=new T.Quaternion().setFromEuler(new T.Euler(-.25,.46,-.14));
  const flat=new T.Quaternion().setFromEuler(new T.Euler(-Math.PI/2,-.14,0));
  const frames=[
    [0,shelf,upright],[.72,shelf,upright],[1.51,pull,upright],[2.12,free,tilt],[2.94,carry,flat],[3.55,land,flat],[4.78,land,flat]
  ];
  const cameraFrames=[
    [0,vec(.69,1.66,2.82),vec(-.03,1.48,.09),37],
    [.79,vec(.54,1.56,1.84),vec(.29,1.50,.12),34],
    [1.58,vec(.63,1.61,1.96),vec(.31,1.49,.22),34],
    [2.13,vec(.84,1.76,2.29),vec(.29,1.34,.83),35],
    [2.94,vec(.77,2.14,2.78),vec(.23,1.01,1.57),35],
    [3.83,vec(.58,1.79,2.63),vec(.26,.815,1.75),32],
    [4.78,vec(.59,1.76,2.65),vec(.198,.83,1.69),32]
  ];
  let phase='shelf',time=0, frame=0, animation=0;
  const point=new T.Vector3(), eye=new T.Vector3(), look=new T.Vector3();
  function sample(keys,t){
    const idx=keys.findIndex(k=>k[0]>t), b=idx<0?keys.length-1:idx,a=Math.max(0,b-1);
    return [keys[a],keys[b],ease(t,keys[a][0],keys[b][0])||0];
  }
  function render(t){
    time=t;
    const [a,b,k]=sample(frames,t);
    hero.position.lerpVectors(a[1],b[1],k);
    hero.quaternion.slerpQuaternions(a[2],b[2],k);
    const progress=ease(t,3.65,4.75);
    hinge.rotation.y=-Math.PI*.963*progress;
    const [ca,cb,ck]=sample(cameraFrames,t);
    eye.lerpVectors(ca[1],cb[1],ck);
    look.lerpVectors(ca[2],cb[2],ck);
    if(camera.aspect<.9) eye.add(point.subVectors(eye,look).multiplyScalar(lerp(.14,.46,ease(t,2.4,4.6))));
    camera.position.copy(eye);camera.lookAt(look);
    camera.fov=lerp(ca[3],cb[3],ck)+(camera.aspect<.85?5:0);camera.updateProjectionMatrix();
    renderer.shadowMap.needsUpdate=true;
    renderer.render(scene,camera);
  }
  function paint(){
    const w=stage.clientWidth,h=stage.clientHeight;if(!w||!h)return;
    camera.aspect=w/h;renderer.setSize(w,h,false);render(time);
  }
  function show(state){
    phase=state;main.dataset.phase=state;
    action.disabled=state==='drawing'||state==='returning';
    cue.textContent=state==='shelf'?'书架上的《长日将尽》':state==='open'?'桌上的《长日将尽》':'';
    action.textContent=state==='open'?'合上，放回书架':'抽出这本书';
  }
  function travel(to){
    cancelAnimationFrame(frame);
    const start=performance.now(), from=time, id=++animation;
    const sec=Math.abs(to-from), forward=to>from;
    show(forward?'drawing':'returning');
    function tick(now){
      if(id!==animation)return;
      const p=reduced.matches?1:Math.min(1,(now-start)/(sec*(forward?1000:760)));
      render(lerp(from,to,p));
      if(p<1)frame=requestAnimationFrame(tick);
      else {show(forward?'open':'shelf');action.focus({preventScroll:true});}
    }frame=requestAnimationFrame(tick);
  }
  action.addEventListener('click',()=>travel(phase==='open'?0:4.78));
  const ray=new T.Raycaster(), pointer=new T.Vector2();
  renderer.domElement.addEventListener('click',e=>{
    if(phase!=='shelf')return;
    const r=renderer.domElement.getBoundingClientRect();pointer.set(2*(e.clientX-r.left)/r.width-1,1-2*(e.clientY-r.top)/r.height);
    ray.setFromCamera(pointer,camera);if(ray.intersectObject(hero,true).length)travel(4.78);
  });
  window.addEventListener('keydown',e=>{if(e.key==='Escape'&&time>0){e.preventDefault();travel(0);}});
  window.addEventListener('resize',paint,{passive:true});
  renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();cancelAnimationFrame(frame);action.disabled=true;cue.textContent='3D 画面已中断，请刷新重试。';});
  paint();show('shelf');
}
try{build();}catch(e){console.warn('3D study unavailable',e);cue.textContent='这台设备暂时无法打开实时 3D。请使用支持 WebGL 的浏览器。';}
