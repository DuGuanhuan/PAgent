import * as T from '/three.module.js';

const palette = {
  fern: [0xd1cbaf, 0x8b917a],
  dusk: [0xb8a7ba, 0x7a687e],
  sand: [0xe6c9aa, 0xb68b72]
};
const anchors = {
  books:  { saved: [24,53], xyz: [-3.78,0,-1.37], height: 2.3 },
  records:{ saved: [71,52], xyz: [2.59,0,-2.54], height: 1.42 },
  films:  { saved: [49,54], xyz: [.05,0,-2.92], height: 1.13 },
  mind:   { saved: [50,35], xyz: [-.42,0,-3.38], height: 2.46 },
  inbox:  { saved: [24,79], xyz: [-3.32,0,2.18], height: 1.01 },
  desk:   { saved: [69,78], xyz: [2.70,0,1.23], height: 1.40 }
};
const artworkPlacements = {
  books: {size:[.29,.435],position:[-.33,2.16,.432],tilt:-.065},
  records: {size:[.44,.44],position:[-.82,1.39,-.26],tilt:.08},
  films: {size:[.73,.43],position:[-.09,.81,.272],tilt:0}
};

function random(seed = 61) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
function texture(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d'), width, height);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}
function woodTexture() {
  return texture(384, 384, (ctx,w,h) => {
    const next = random();
    ctx.fillStyle = '#c09b72';
    ctx.fillRect(0,0,w,h);
    for (let i=0; i<620; i++) {
      const y = next()*h;
      ctx.strokeStyle = next() > .52 ? '#f3d6a520' : '#57351d22';
      ctx.lineWidth = .4 + next()*1.3;
      ctx.beginPath();
      ctx.moveTo(0,y);
      ctx.bezierCurveTo(w*.31,y-4-next()*13,w*.66,y+next()*15,w,y+next()*7);
      ctx.stroke();
    }
  });
}
function rugTexture() {
  return texture(512, 352, (ctx,w,h) => {
    ctx.fillStyle='#9d5546'; ctx.fillRect(0,0,w,h);
    const frames = ['#e1ab83','#633d37','#ce8666','#e5ad7e','#975546'];
    frames.forEach((color,i) => {
      const m=12+i*6;
      ctx.strokeStyle=color; ctx.lineWidth=i%2?2:4;
      ctx.strokeRect(m,m,w-2*m,h-2*m);
    });
    for (let x=67;x<w-36;x+=47) {
      for(let y=64;y<h-38;y+=45) {
        ctx.strokeStyle=(x+y)%3?'#e8b38b9e':'#f1c592d9';
        ctx.lineWidth=1.4;
        ctx.beginPath(); ctx.moveTo(x-10,y); ctx.lineTo(x,y-15); ctx.lineTo(x+10,y); ctx.lineTo(x,y+15); ctx.closePath(); ctx.stroke();
        ctx.fillStyle='#e6a875'; ctx.fillRect(x-1,y-1,2,2);
      }
    }
    const next = random(27);
    for (let i=0;i<14000;i++) {
      ctx.fillStyle=next()>.5?'#54281922':'#ffe2af25';
      ctx.fillRect(next()*w,next()*h,1.4+next()*1.4,1);
    }
  });
}
function viewTexture(art = false) {
  return texture(400, 300, (ctx,w,h) => {
    const sky = ctx.createLinearGradient(0,0,0,h);
    sky.addColorStop(0,art?'#baa89c':'#a8a4bd');
    sky.addColorStop(.73,art?'#e6b481':'#ffc89c');
    sky.addColorStop(1,'#f4bd91');
    ctx.fillStyle=sky;ctx.fillRect(0,0,w,h);
    ctx.fillStyle='#fff0c6';ctx.beginPath();ctx.arc(art?265:286,120,24,0,Math.PI*2);ctx.fill();
    const next=random(art?13:20);
    ['#9a7c91','#7d7185','#60606c','#45494e'].forEach((color,i)=>{
      ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(0,h);
      for(let x=0;x<=w;x+=12) {
        const y=156+i*27+Math.sin(x/47+i*1.3)*22+Math.sin(x/12+i)*6+next()*4;
        ctx.lineTo(x,y);
      }
      ctx.lineTo(w,h);ctx.closePath();ctx.fill();
    });
  });
}
function mirrorTexture() {
  return texture(128, 160, (ctx,w,h) => {
    const gradient=ctx.createLinearGradient(0,h,w,0);
    gradient.addColorStop(0,'#66746e'); gradient.addColorStop(.44,'#a1a79b');
    gradient.addColorStop(.53,'#bfb7a8'); gradient.addColorStop(1,'#788982');
    ctx.fillStyle=gradient;ctx.fillRect(0,0,w,h);
    ctx.fillStyle='#f8e5bb55';ctx.beginPath();ctx.moveTo(0,104);ctx.lineTo(w,22);ctx.lineTo(w,36);ctx.lineTo(0,116);ctx.fill();
  });
}

class Room {
  constructor() {
    this.scene = new T.Scene();
    this.camera = new T.OrthographicCamera(-9,9,6,-6,.1,90);
    this.target = new T.Vector3(.03,1.40,0);
    this.camera.position.set(12,10.7,15.5);
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
    this.viewCamera = this.camera.clone();
    this.orbit = 0;
    this.pivotOffset = new T.Vector3();
    this.verticalAxis = new T.Vector3(0,1,0);
    this.renderer = new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'});
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.7));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.17;
    this.renderer.domElement.className='room-canvas';
    this.renderer.domElement.setAttribute('aria-hidden','true');
    this.materials = new Map();
    this.woodMap = woodTexture();
    this.objects = {};
    this.offset = new T.Vector3();
    this.projector = new T.Vector3();
    this.coords = new T.Vector2();
    this.ray = new T.Raycaster();
    this.picker = new T.Raycaster();
    this.floorPlane = new T.Plane(new T.Vector3(0,1,0));
    this.build();
    this.observer = new ResizeObserver(() => this.resize());
  }
  material(color) {
    if (color?.isMaterial) return color;
    if (!this.materials.has(color)) this.materials.set(color,new T.MeshStandardMaterial({color,roughness:.78}));
    return this.materials.get(color);
  }
  wood(color) {
    return new T.MeshStandardMaterial({color,map:this.woodMap,roughness:.74});
  }
  box(parent,w,h,d,x,y,z,color) {
    const mesh = new T.Mesh(new T.BoxGeometry(w,h,d),this.material(color));
    mesh.position.set(x,y,z);
    mesh.castShadow=mesh.receiveShadow=true;
    parent.add(mesh);
    return mesh;
  }
  cylinder(parent,top,bottom,height,x,y,z,color,segments=24) {
    const mesh = new T.Mesh(new T.CylinderGeometry(top,bottom,height,segments),this.material(color));
    mesh.position.set(x,y,z);mesh.castShadow=mesh.receiveShadow=true;parent.add(mesh);
    return mesh;
  }
  plane(parent,w,h,x,y,z,map) {
    const mesh=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map,toneMapped:false}));
    mesh.position.set(x,y,z); parent.add(mesh);
    return mesh;
  }
  group(key) {
    const group=new T.Group();
    const anchor=anchors[key];
    group.position.set(...anchor.xyz);
    this.objects[key]=group;
    this.scene.add(group);
    return group;
  }
  build() {
    const darkWood=this.wood(0x7f4c37);
    const walnut=this.wood(0xae7152);
    const trim=this.wood(0xe3bf92);
    this.hemisphere=new T.HemisphereLight(0xffe6c4,0x66526d,2.15);
    this.scene.add(this.hemisphere);
    this.sun=new T.DirectionalLight(0xffd8b1,3.15);
    this.sun.position.set(-3,8,5);
    this.sun.castShadow=true;
    Object.assign(this.sun.shadow.camera,{left:-8,right:8,top:8,bottom:-8,near:1,far:24});
    this.sun.shadow.mapSize.set(1536,1536);
    this.sun.shadow.bias=-.00032;
    this.sun.shadow.normalBias=.018;
    this.scene.add(this.sun);
    const fill=new T.DirectionalLight(0x9da9e2,1.0);
    fill.position.set(6,5,-2); this.scene.add(fill);
    const floorMats=[0xf0c496,0xddad7a,0xe7b689,0xdb9f70,0xe3af83,0xe6bb91].map(color=>this.wood(color));
    this.box(this.scene,10.24,.30,7.64,0,-.19,0,darkWood);
    this.box(this.scene,10.3,.055,7.7,0,-.32,0,0x5f4339);
    for (let row=0;row<18;row++) {
      const z=-3.53+row*.414;
      const edges=row%3===0?[-5,-2.8,.4,2.4,5]:row%3===1?[-5,-3.7,-.9,2.03,4.1,5]:[-5,-1.85,.0,3.2,5];
      for (let i=1;i<edges.length;i++) {
        this.box(this.scene,edges[i]-edges[i-1]-.014,.075,.405,(edges[i]+edges[i-1])/2,-.009,z,floorMats[(row+i*2)%floorMats.length]);
      }
    }
    this.wall = new T.MeshStandardMaterial({color:0xd1cbaf,roughness:.94});
    this.sideWall = new T.MeshStandardMaterial({color:0x8b917a,roughness:.94});
    this.box(this.scene,10.15,3.79,.17,0,1.88,-3.68,this.wall);
    this.box(this.scene,.17,3.79,7.45,-5.02,1.88,-.01,this.sideWall);
    this.box(this.scene,10.22,.06,.23,0,3.78,-3.68,trim);
    this.box(this.scene,.23,.06,7.46,-5.02,3.78,-.01,trim);
    for (const y of [.12,1.04]) {
      this.box(this.scene,10,.082,.065,0,y,-3.56,trim);
      this.box(this.scene,.065,.082,7.40,-4.89,y,0,trim);
    }
    for(let x=-4.7;x<5;x+=.30) this.box(this.scene,.016,.88,.025,x,.56,-3.57,trim);
    for(let z=-3.48;z<3.6;z+=.3) this.box(this.scene,.025,.88,.016,-4.91,.56,z,trim);

    const windowX=-2.86;
    this.box(this.scene,2.60,1.77,.09,windowX,2.66,-3.53,darkWood);
    this.plane(this.scene,2.44,1.60,windowX,2.66,-3.475,viewTexture());
    for(const x of [windowX-1.23,windowX,windowX+1.23]) this.box(this.scene,.065,1.67,.09,x,2.66,-3.43,trim);
    for(const y of [1.83,2.56,3.49]) this.box(this.scene,2.53,.068,.09,windowX,y,-3.42,trim);
    this.box(this.scene,2.79,.075,.24,windowX,1.80,-3.39,trim);

    const rug=this.plane(this.scene,5.45,3.62,.26,.042,1.25,rugTexture());
    rug.rotation.x=-Math.PI/2;
    for(let i=0;i<32;i++) {
      const x=-2.36+i*.169;
      for(const z of [-.600,3.095]) this.box(this.scene,.022,.014,.11,x,.039,z,0xc79b79);
    }

    const books=this.group('books');
    this.box(books,1.8,.18,.66,0,.14,0,darkWood);
    for(const x of [-.85,.85]) this.box(books,.10,2.57,.71,x,1.41,0,walnut);
    this.box(books,1.68,2.52,.08,0,1.41,-.31,darkWood);
    for (const y of [.40,1.13,1.86,2.72]) this.box(books,1.84,.075,.77,0,y,0,walnut);
    this.bookColors=[0xab665a,0xd3a06b,0x66827a,0xa98298,0xdbbc91,0x555b6f,0x95614a,0xb7a479];
    this.bookContents=new T.Group(); books.add(this.bookContents);
    this.box(books,.52,.10,.55,-.45,2.81,0,0xb19772);
    this.box(books,.49,.06,.53,-.40,2.89,0,0x7c7771);
    this.plant(books,.51,2.76,0,.48);

    const records=this.group('records');
    for(const x of [-1.05,1.05]) {
      for(const z of [-.32,.32]) this.box(records,.09,.22,.09,x,.13,z,darkWood);
      this.box(records,.085,.87,.77,x,.66,0,walnut);
    }
    this.box(records,2.24,.09,.84,0,.27,0,walnut);
    this.box(records,2.28,.10,.87,0,1.12,0,walnut);
    this.box(records,2.18,.78,.085,0,.67,-.355,darkWood);
    this.box(records,.075,.79,.74,0,.69,0,walnut);
    this.recordContents=new T.Group(); records.add(this.recordContents);
    this.turntable(records,-.31,1.18,0);
    this.box(records,.43,.66,.38,.83,1.49,-.13,0x694837);
    this.box(records,.37,.59,.026,.83,1.49,.071,0x43403f);
    for(const y of [1.39,1.64]) {
      const speaker=this.cylinder(records,y>1.5?.077:.129,y>1.5?.077:.129,.025,.83,y,.092,0x6e665e);
      speaker.rotation.x=Math.PI/2;
    }
    this.plant(this.scene,4.34,.04,-2.83,.95);

    const television = this.group('films');
    this.box(television,1.21,.34,.62,0,.34,0,walnut);
    for (const x of [-.45,.45]) this.box(television,.12,.18,.46,x,.10,0,darkWood);
    this.box(television,1.05,.59,.49,0,.80,0,0x584338);
    this.tvScreen = new T.MeshStandardMaterial({color:0x646e65,emissive:0x749484,emissiveIntensity:.16,roughness:.4});
    this.box(television,.74,.44,.032,-.09,.81,.254,this.tvScreen);
    for (const y of [.74,.90]) {
      const dial = this.cylinder(television,.046,.046,.034,.39,y,.257,0xb89c73);
      dial.rotation.x = Math.PI/2;
    }
    this.box(television,.53,.042,.025,0,.34,.319,0x3d302a);

    const mirror=this.group('mind');
    const frame=new T.Mesh(new T.CircleGeometry(.65,56),this.material(0xac8053));
    frame.scale.y=1.28;frame.position.y=2.40;mirror.add(frame);
    const glass=new T.Mesh(new T.CircleGeometry(.59,56),new T.MeshBasicMaterial({map:mirrorTexture(),toneMapped:false}));
    glass.scale.y=1.28;glass.position.set(0,2.40,.025);mirror.add(glass);
    this.box(mirror,1.65,.095,.37,0,1.24,.11,walnut);
    this.box(mirror,.55,.095,.22,-.36,1.34,.16,0xc38b69);
    this.box(mirror,.42,.061,.22,-.32,1.41,.16,0xf3dabb);

    const mail=this.group('inbox');
    this.box(mail,.94,.09,.69,0,.82,0,walnut);
    for (const x of [-.34,.34]) for(const z of [-.23,.23]) this.box(mail,.078,.78,.078,x,.42,z,darkWood);
    this.box(mail,.68,.27,.47,0,1.00,0,0x9b5643);
    this.box(mail,.68,.052,.50,0,1.151,0,0xb36b53);
    this.box(mail,.35,.026,.012,0,1.055,.242,0x3b2621);
    const letter=this.box(mail,.28,.019,.18,0,1.095,.218,0xf0d0a5);
    letter.rotation.x=-.28;

    const desk=this.group('desk');
    this.box(desk,2.50,.115,1.22,0,.98,0,walnut);
    for(const x of [-1.08,1.08]) for(const z of [-.47,.47]) this.box(desk,.10,.93,.10,x,.50,z,darkWood);
    this.box(desk,.63,.27,.95,.78,.80,0,darkWood);
    this.box(desk,.54,.027,.04,.78,.83,.487,0xb68866);
    this.box(desk,.94,.075,.39,-.10,1.071,-.20,0x655950);
    this.box(desk,.12,.19,.13,-.10,1.171,-.28,0x524943);
    this.box(desk,1.18,.64,.10,-.10,1.55,-.29,0x463c39);
    this.box(desk,1.07,.53,.018,-.10,1.55,-.23,new T.MeshStandardMaterial({color:0x8caa98,emissive:0x466c59,emissiveIntensity:.65,roughness:.4}));
    for(let i=0;i<4;i++) this.box(desk,.25+(i%3)*.09,.018,.009,-.34+(i%3)*.04,1.65-i*.08,-.216,0xb9c3a5);
    this.box(desk,.91,.033,.24,-.08,1.062,.29,0xd3bd9d);
    for(let row=0;row<3;row++) for(let col=0;col<11;col++) this.box(desk,.063,.017,.048,-.47+col*.077,1.088,.22+row*.063,0x8a7e72);
    this.box(desk,.13,.037,.22,.52,1.068,.32,0xd7c5a2);
    this.lamp(desk,-.94,1.05,-.31);

    const chair=new T.Group();chair.position.set(2.74,.01,2.56);this.scene.add(chair);
    this.box(chair,.76,.14,.67,0,.52,0,0x797d65);
    this.box(chair,.74,.58,.11,0,.90,.30,0x848870);
    for(const x of [-.27,.27]) for(const z of [-.23,.23]) this.box(chair,.065,.48,.065,x,.255,z,darkWood);
    this.plant(this.scene,-4.34,.034,2.65,1.12);
    this.frame(1.24,2.84,-3.55,.84,.73,viewTexture(true));
    this.frame(3.31,2.79,-3.55,.55,.76,viewTexture(true));

    const ground = new T.Mesh(new T.PlaneGeometry(28,28),new T.ShadowMaterial({opacity:.16}));
    ground.rotation.x=-Math.PI/2;ground.position.y=-.35;ground.receiveShadow=true;this.scene.add(ground);
  }
  frame(x,y,z,w,h,map) {
    this.box(this.scene,w,h,.055,x,y,z,0x6c4938);
    this.box(this.scene,w-.083,h-.083,.012,x,y,z+.031,0xe4c7a3);
    this.plane(this.scene,w-.17,h-.17,x,y,z+.041,map);
  }
  plant(parent,x,y,z,size) {
    const group=new T.Group();group.position.set(x,y,z);group.scale.setScalar(size);parent.add(group);
    this.cylinder(group,.29,.215,.40,0,.21,0,0x99664d);
    this.cylinder(group,.313,.304,.067,0,.393,0,0xb27b59);
    this.cylinder(group,.268,.268,.027,0,.43,0,0x514632);
    const next=random(29);
    for (let i=0;i<12;i++) {
      const angle=i*2.4;
      const reach=.16+next()*.35;
      const height=.51+next()*.66;
      const end=new T.Vector3(Math.cos(angle)*reach,height,Math.sin(angle)*reach);
      const start=new T.Vector3(0,.43,0);
      const stem=this.cylinder(group,.012,.015,start.distanceTo(end),end.x/2,(end.y+.43)/2,end.z/2,0x6c6b48,8);
      stem.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),end.clone().sub(start).normalize());
      const leaf=new T.Mesh(new T.SphereGeometry(1,12,8),this.material([0x536a50,0x677951,0x7f8c59,0x4d705b][i%4]));
      leaf.scale.set(.11,.051,.25);leaf.position.copy(end);
      leaf.rotation.set(.35+next()*.30,angle,0);
      leaf.castShadow=true;group.add(leaf);
    }
  }
  turntable(parent,x,y,z) {
    this.box(parent,1.18,.125,.68,x,y+.063,z,0xb28664);
    this.box(parent,1.12,.022,.63,x,y+.136,z,0x3c3636);
    this.cylinder(parent,.281,.281,.024,x-.12,y+.161,z,0x202022,44);
    this.cylinder(parent,.071,.071,.029,x-.12,y+.175,z,0xaf785d);
    this.cylinder(parent,.012,.012,.045,x-.12,y+.20,z,0xdcb98c);
    this.cylinder(parent,.031,.031,.066,x+.42,y+.17,z-.20,0x7d7065);
    const arm=this.box(parent,.34,.026,.028,x+.28,y+.213,z-.11,0xc9b9a6);
    arm.rotation.y=-.55;
  }
  lamp(parent,x,y,z) {
    this.cylinder(parent,.17,.20,.046,x,y+.024,z,0x866447);
    this.cylinder(parent,.021,.032,.49,x,y+.26,z,0x9e7951);
    this.lampShade=new T.MeshStandardMaterial({color:0xe8bc82,emissive:0xd18a46,emissiveIntensity:.5,roughness:.9});
    this.cylinder(parent,.105,.246,.23,x,y+.57,z,this.lampShade);
    this.bulb=new T.PointLight(0xffad65,1.7,3,2);
    this.bulb.position.set(x,y+.43,z); parent.add(this.bulb);
  }
  fillCollections(assets) {
    this.tvScreen.emissiveIntensity = assets.some(asset => asset.type === 'film') ? .86 : .16;
    const books = assets.filter(asset => asset.type === 'book').slice(0,21);
    const records = assets.filter(asset => asset.type === 'record').slice(0,12);
    const signature = JSON.stringify([...books, ...records].map(asset => [asset.id,asset.title,asset.category,asset.pages]));
    if (this.contentsSignature === signature) return;
    this.contentsSignature = signature;
    for (const group of [this.bookContents,this.recordContents]) {
      group.traverse(part => part.geometry?.dispose());
      group.clear();
    }
    const color = (asset) => {
      const sum = Array.from(asset.category || asset.title).reduce((total,char) => total + char.codePointAt(0),0);
      return this.bookColors[sum % this.bookColors.length];
    };
    books.forEach((asset,i) => {
      const row = Math.floor(i/7), col = i%7;
      const height = .35 + (asset.title.length%4)*.039;
      const width = asset.pages ? Math.min(.186,.092+asset.pages/4400) : .11+(i%3)*.019;
      const x = -.66+col*.20, y = [.445,1.176,1.905][row];
      const book = new T.Group();
      book.position.set(x,y,.042);
      this.bookContents.add(book);
      this.box(book,width,height,.33,0,height/2,0,color(asset));
      this.box(book,width*.74,.015,.008,0,height-.09,.17,0xceaa7b);
    });
    records.forEach((asset,i) => {
      const x = (i<6?-.90:.14)+(i%6)*.124;
      const sleeve = this.box(this.recordContents,.074,.56,.58,x,.615,.02,color(asset));
      sleeve.rotation.z = -.11;
    });
  }
  mount(element,current,assets,night,focusKey,posterUrl,orbit) {
    if (this.host !== element) {
      this.observer.disconnect();
      this.host = element;
      this.host.prepend(this.renderer.domElement);
      this.host.classList.add('webgl-room');
    }
    this.observer.observe(this.host);
    this.current = current;
    this.focusKey = focusKey;
    this.orbit = orbit;
    this.fillCollections(assets);
    this.applyLight(night);
    if (focusKey) this.showFocusedObject = this.animateObject(focusKey,posterUrl);
    this.resize();
  }
  applyLight(night) {
    this.night=night;
    const [back,side]=palette[this.current.theme] || palette.fern;
    this.wall.color.setHex(back);
    this.sideWall.color.setHex(side);
    this.hemisphere.intensity=night?.95:2.15;
    this.sun.intensity=night?1.35:3.15;
    this.sun.color.setHex(night?0xb3b1e1:0xffd8b1);
    this.bulb.intensity=night?7.5:1.7;
    this.lampShade.emissiveIntensity=night?1.35:.48;
    this.host.classList.toggle('night',night);
  }
  resize() {
    if(!this.host?.isConnected) return;
    const {clientWidth:w,clientHeight:h}=this.host;
    if(!w||!h) return;
    const aspect=w/h;
    const viewport = document.documentElement.clientWidth;
    if (!this.focusKey) this.layoutViewport = {viewport,w,h};
    const layout = this.layoutViewport?.viewport === viewport ? this.layoutViewport :
      {w:viewport,h:Math.max(355,innerHeight-(viewport <= 760 ? 224 : 146))};
    const layoutAspect = layout.w/layout.h;
    const widthWithMargin = layout.w < 600 ? 14.7 : 13.1;
    const height=Math.max(9.35,widthWithMargin/layoutAspect);
    this.camera.left=-height*layoutAspect/2;this.camera.right=height*layoutAspect/2;
    this.camera.top=height/2;this.camera.bottom=-height/2;
    this.camera.updateProjectionMatrix();
    const wide = w >= 1000 && aspect > 1.25;
    const frameHeight = Math.max(wide ? 9.55 : 8.7,(wide ? 18.2 : 13.45)/aspect);
    const frameWidth = frameHeight * aspect;
    const shift = wide ? frameWidth * .100 : 0;
    this.viewCamera.left = -frameWidth/2-shift;
    this.viewCamera.right = frameWidth/2-shift;
    const verticalShift = !this.focusKey && w <= 460 ? frameHeight * .10 :
      aspect < .85 ? frameHeight * .06 : 0;
    this.viewCamera.top = frameHeight/2 + verticalShift;
    this.viewCamera.bottom = -frameHeight/2 + verticalShift;
    this.viewCamera.updateProjectionMatrix();
    this.renderer.setSize(w,h,false);
    this.draw();
  }
  setOrbit(angle) {
    const next = T.MathUtils.clamp(angle,-.31,.33);
    if (next === this.orbit) return;
    this.orbit = next;
    this.draw();
  }
  draw() {
    this.pivotOffset.copy(this.camera.position).sub(this.target).applyAxisAngle(this.verticalAxis,this.orbit);
    this.pivotOffset.y *= .83;
    this.viewCamera.position.copy(this.target).add(this.pivotOffset);
    this.viewCamera.lookAt(this.target);
    this.viewCamera.updateMatrixWorld();
    for (const item of this.current.furniture) {
      const base=anchors[item.key], object=this.objects[item.key];
      object.visible=item.visible;
      this.projector.set(base.xyz[0],base.height,base.xyz[2]).project(this.camera);
      this.coords.set(this.projector.x + (item.x-base.saved[0])*.02,this.projector.y - (item.y-base.saved[1])*.02);
      this.floorPlane.constant=-base.height;
      this.ray.setFromCamera(this.coords,this.camera);
      this.ray.ray.intersectPlane(this.floorPlane,this.offset);
      if (item.key === 'mind') {
        this.floorPlane.normal.set(0,0,1);
        this.floorPlane.constant = -base.xyz[2];
        this.ray.ray.intersectPlane(this.floorPlane,this.offset);
        object.position.set(T.MathUtils.clamp(this.offset.x,-3.9,4.15),T.MathUtils.clamp(this.offset.y-base.height,-.55,.60),base.xyz[2]);
        this.floorPlane.normal.set(0,1,0);
      } else {
        object.position.set(T.MathUtils.clamp(this.offset.x,-4.05,3.88),0,T.MathUtils.clamp(this.offset.z,-3.05,2.86));
      }
      const btn = this.host.querySelector('[data-furniture="'+item.key+'"]');
      if (btn) {
        this.projector.copy(object.position).y += base.height;
        this.projector.project(this.viewCamera);
        btn.style.left = (this.projector.x+1)*50+'%';
        btn.style.top = (1-this.projector.y)*50+'%';
      }
    }
    if (this.focusKey) {
      const camera = this.viewCamera.clone();
      this.frameFurniture(camera,this.furnitureFrame(this.focusKey),1);
      this.showFocusedObject(1);
      this.renderer.render(this.scene,camera);
      this.positionCollectionHotspot(camera);
    } else this.renderer.render(this.scene,this.viewCamera);
  }
  pick(clientX, clientY) {
    if (!this.host?.isConnected) return '';
    const bounds = this.host.getBoundingClientRect();
    this.coords.set((clientX-bounds.left)/bounds.width*2-1,1-(clientY-bounds.top)/bounds.height*2);
    this.picker.setFromCamera(this.coords,this.viewCamera);
    const visible = this.current.furniture.filter(item => item.visible).map(item => this.objects[item.key]);
    const hit = this.picker.intersectObjects(visible,true)[0]?.object;
    if (!hit) return '';
    for (let node=hit; node; node=node.parent) {
      const entry = Object.entries(this.objects).find(([,object]) => object === node);
      if (entry) return entry[0];
    }
    return '';
  }
  furnitureFrame(key) {
    const isBook = key === 'books';
    const isFilm = key === 'films';
    const focus = this.objects[key].position.clone().add(new T.Vector3(0, isBook ? 1.52 : isFilm ? .88 : 1.01, .17));
    const position = focus.clone().add(new T.Vector3(isBook ? 3 : isFilm ? 4 : 6.5, isBook ? 3.4 : 4.6, 15));
    return {focus,position,height:isBook ? 3.42 : isFilm ? 1.87 : 2.67,width:isFilm ? 1.93 : 2.68};
  }
  frameFurniture(camera,frame,progress) {
    const view = this.viewCamera;
    const center = (view.left+view.right)/2;
    const centerY = (view.top+view.bottom)/2;
    const zoom = Math.min((view.top-view.bottom)/frame.height, (view.right-view.left)/frame.width);
    const captionClearance = this.focusKey && this.host.clientWidth <= 460 ? (view.top-view.bottom)*.11/zoom : 0;
    camera.position.lerpVectors(view.position,frame.position,progress);
    camera.lookAt(this.projector.lerpVectors(this.target,frame.focus,progress));
    camera.left = view.left - center * progress;
    camera.right = view.right - center * progress;
    camera.top = view.top - (centerY+captionClearance) * progress;
    camera.bottom = view.bottom - (centerY+captionClearance) * progress;
    camera.zoom = zoom ** progress;
    camera.updateProjectionMatrix();
  }
  positionCollectionHotspot(camera) {
    const control = this.host.querySelector('.collection-hotspot');
    if (!control) return;
    const furniture = this.objects[this.focusKey];
    const {size:[w,h],position:[x,y,z],tilt} = artworkPlacements[this.focusKey];
    const corner = new T.Vector3();
    const sin = Math.sin(tilt), cos = Math.cos(tilt);
    const xs = [], ys = [];
    for (const u of [-w/2,w/2]) {
      for (const v of [-h/2,h/2]) {
        corner.set(x + u*cos - v*sin,y + u*sin + v*cos,z);
        furniture.localToWorld(corner).project(camera);
        xs.push((corner.x+1)*50);
        ys.push((1-corner.y)*50);
      }
    }
    const left = Math.min(...xs), right = Math.max(...xs);
    const top = Math.min(...ys), bottom = Math.max(...ys);
    control.style.left = (left+right)/2 + '%';
    control.style.top = (top+bottom)/2 + '%';
    control.style.width = right-left + '%';
    control.style.height = bottom-top + '%';
    control.hidden = false;
  }
  animateObject(key, posterUrl) {
    const furniture = this.objects[key];
    const isBook = key === 'books';
    const isFilm = key === 'films';
    const contents = isBook ? this.bookContents : this.recordContents;
    // A volume near eye level, or a sleeve near the middle of the record bin.
    const piece = isFilm ? null : contents.children[Math.min(contents.children.length - 1, isBook ? 10 : 3)];
    const startZ = piece?.position.z, startY = piece?.position.y, startTilt = piece?.rotation.x;
    const glow = this.tvScreen.emissiveIntensity;
    let artwork, ended = false;
    if (posterUrl) {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => {
        if (ended) return;
        const map = texture(isBook ? 192 : 288,isFilm ? 172 : 288,(ctx,w,h) => {
          ctx.fillStyle = isFilm ? '#272d28' : '#b3926e';
          ctx.fillRect(0,0,w,h);
          const width = Math.min(w,h * image.naturalWidth / image.naturalHeight);
          const height = width * image.naturalHeight / image.naturalWidth;
          ctx.drawImage(image,(w-width)/2,(h-height)/2,width,height);
          if (isFilm) {
            ctx.fillStyle = '#14221e24';
            for (let y=0;y<h;y+=4) ctx.fillRect(0,y,w,1);
          }
        });
        const placement = artworkPlacements[key];
        artwork = this.plane(furniture,...placement.size,...placement.position,map);
        artwork.rotation.z = placement.tilt;
        artwork.material.transparent = true;
        artwork.material.opacity = 0;
        if (this.focusKey) this.draw();
      };
      image.src = posterUrl;
    }
    this.resetApproach = () => {
      ended = true;
      if (artwork) {
        furniture.remove(artwork);
        artwork.geometry.dispose();
        artwork.material.map.dispose();
        artwork.material.dispose();
      }
      if (piece) { piece.position.z = startZ; piece.position.y = startY; piece.rotation.x = startTilt; }
      this.tvScreen.emissiveIntensity = glow;
      this.resetApproach = null;
    };
    return t => {
      const reveal = T.MathUtils.smoothstep(t,.34,.90);
      if (piece) {
        piece.position.z = startZ + reveal * (isBook ? .24 : .36);
        piece.position.y = startY + reveal * (isBook ? .015 : .19);
        piece.rotation.x = startTilt + reveal * (isBook ? .16 : -.15);
      }
      if (isFilm) this.tvScreen.emissiveIntensity = glow + reveal * 1.5;
      if (artwork) artwork.material.opacity = T.MathUtils.smoothstep(t,.45,.88);
    };
  }
  async approach(key, reduceMotion, posterUrl) {
    const host = this.host;
    const camera = this.viewCamera.clone();
    const frame = this.furnitureFrame(key);
    const showObject = this.animateObject(key,posterUrl);
    const start = performance.now();
    while (host.isConnected && this.host === host && this.resetApproach && !reduceMotion.matches) {
      const t = Math.min((performance.now()-start)/690, 1);
      this.frameFurniture(camera,frame,T.MathUtils.smootherstep(t,0,1));
      showObject(t);
      this.renderer.render(this.scene,camera);
      if (t === 1) break;
      await new Promise(requestAnimationFrame);
    }
  }
  detach() {
    this.observer.disconnect();
    this.resetApproach?.();
    this.orbit = 0;
  }
}
let room;
export function mountRoom(host,state,assets,night,focusKey,posterUrl,orbit) {
  room ||= new Room();
  room.mount(host,state,assets,night,focusKey,posterUrl,orbit);
  return room;
}
