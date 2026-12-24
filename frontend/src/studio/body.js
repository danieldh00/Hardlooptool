import { D, TAU, POSES, clamp, hex, ik, lerp } from './engine.js'

/* 3D athlete: one skinned mesh (athlete.js) that is a man or a woman, dressed in running kit, with training load glowing through the fabric. */
export const makeBody = (A, raw) => {
  // the shader tells the parts of the mesh apart by this order
  const PARTS = ['skin', 'cloth', 'shorts', 'shoe', 'face', 'hairM', 'hairF', 'pony', 'helmet', 'cap']
  const NB = 16,
    UP = 0.85,
    SC = 0.1
  // small 3x4 matrix helpers, row major
  const rx = (a) => {
      const c = Math.cos(a),
        s = Math.sin(a)
      return [1, 0, 0, 0, c, -s, 0, s, c]
    },
    ry = (a) => {
      const c = Math.cos(a),
        s = Math.sin(a)
      return [c, 0, s, 0, 1, 0, -s, 0, c]
    },
    rz = (a) => {
      const c = Math.cos(a),
        s = Math.sin(a)
      return [c, -s, 0, s, c, 0, 0, 0, 1]
    }
  const mm = (a, b) => [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j])),
    mv = (m, v) => [0, 1, 2].map((i) => m[i * 3] * v[0] + m[i * 3 + 1] * v[1] + m[i * 3 + 2] * v[2])
  const PAR = [-1, 0, 1, 2, 2, 4, 5, 2, 7, 8, 0, 10, 11, 0, 13, 14]
  const VS = `precision highp float;attribute vec3 a,b,r,na,nb,j;attribute vec2 w,o;uniform vec4 M[48];uniform float sex,rot,tilt,t,asp,dpr,H,sc,pts,sway;uniform vec2 off;uniform float cd;uniform vec3 la,sa,lc,rc;varying vec3 n,c,p;varying float ao,rnd;
  void main(){c=lc+r*rc;vec3 q=la+mix(a,b,sex)*sa,m=normalize(mix(na,nb,sex));vec3 x=vec3(0.),y=vec3(0.);float w3=max(0.,1.-w.x-w.y);
  if(c.y>15.){float k=c.y-20.;q.x+=sway*k*k;q.z-=abs(sway)*.4*k*k;}
  if(c.y<15.){float br=sin(t*1.5);q+=m*br*.045*smoothstep(3.,4.4,c.y)*(1.-smoothstep(5.,5.6,c.y))*(1.-smoothstep(1.3,1.9,abs(c.x)));}
  for(int i=0;i<3;i++){float g=i==0?w.x:i==1?w.y:w3;int k=int((i==0?j.x:i==1?j.y:j.z)+.5)*3;vec4 A=M[k],B=M[k+1],C=M[k+2],h=vec4(q,1.);x+=g*vec3(dot(A,h),dot(B,h),dot(C,h));y+=g*vec3(dot(A.xyz,m),dot(B.xyz,m),dot(C.xyz,m));}
  float cr=cos(rot),sr=sin(rot),ct=cos(tilt),st=sin(tilt);p=x;x.y-=.92;vec3 v=vec3(x.x*cr+x.z*sr,x.y,-x.x*sr+x.z*cr);v=vec3(v.x,v.y*ct-v.z*st,v.y*st+v.z*ct);y=vec3(y.x*cr+y.z*sr,y.y,-y.x*sr+y.z*cr);n=vec3(y.x,y.y*ct-y.z*st,y.y*st+y.z*ct);
  ao=mix(o.x,o.y,sex);rnd=fract(sin(dot(r,vec3(127.1,311.7,74.7)))*43758.5);float d=cd-v.z;gl_Position=vec4(v.x*sc*cd/d/asp+off.x,v.y*sc*cd/d+off.y,-v.z*.4-pts*.004,1.);gl_PointSize=dpr*H*1.7*cd/d;}`
  const FS = `precision highp float;varying vec3 n,c,p;varying float ao,rnd;uniform float part,sex,t,sel,form,beat,pts,edge;uniform vec3 cz[6],skin,kit,kit2,trim,trim2,hairc;uniform float ld[6],wear,msk;uniform vec3 kcol,rcol,acol;
  float cap(vec3 q,vec3 a,vec3 b){vec3 d=b-a;return length(q-a-d*clamp(dot(q-a,d)/dot(d,d),0.,1.));}
  float hash(vec2 q){return fract(sin(dot(q,vec2(12.9898,78.233)))*43758.5453);}
  float noise(vec2 q){vec2 i=floor(q),f=fract(q);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
  // signed garment shapes in the rest pose: positive is fabric
  float sleeve(vec3 q){vec2 d=q.xy-vec2(1.68,5.25);return dot(d,vec2(-.772,-.636))<.95?dot(d,vec2(.636,-.772)):-1.5;}
  float smax(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return max(a,b)+h*h*k*.25;}
  float hairline(vec3 q){float back=smoothstep(.3,.14,q.z),low=mix(7.1+.42*smoothstep(.45,.95,q.z),6.78,back),fr=1.02-.1*smoothstep(7.75,7.2,q.y);return smax((q.y-8.06+.34*q.x*q.x)*.9,min(fr-q.z,q.y-low),.3);}
  float rim(vec3 q){return 7.68+.2*smoothstep(.2,1.3,q.z)-.12*smoothstep(.1,-.7,q.z);} // lower edge of the helmet
  // a calm, drawn face: dark eyes with one light, soft brows, a small smile
  vec3 face(vec3 q,vec3 al){
    al=mix(al,al*vec3(1.1,.72,.66),.34*(1.-smoothstep(.05,.3,length((q.xy-vec2(.46,6.98))*vec2(1.,1.25))))*step(.8,q.z)*(sex<.5?.6:1.));
    if(wear<1.5||wear>2.5){al=mix(al,hairc*.8,smoothstep(.02,.16,hairline(q))*step(q.x,.77));}
    if(q.z<.95)return al;
    float in1=q.x-.315,bl=mix(1.,.08,smoothstep(.97,1.,sin(t*1.25+.6)*.5+.5));
    float by=7.555+.045*smoothstep(.12,.36,q.x)-.07*smoothstep(.36,.55,q.x),bw=mix(.036,.014,smoothstep(.2,.54,q.x))*(sex<.5?1.15:.78);
    al=mix(al,hairc*.9,(1.-smoothstep(bw*.75,bw*1.25,abs(q.y-by)))*smoothstep(.1,.2,q.x)*(1.-smoothstep(.5,.55,q.x))*.92);
    vec2 e=vec2(in1/.084,(q.y-7.262)/(.112*bl));float d=length(e);
    float lid=7.262+.118*bl-4.5*in1*in1+(sex<.5?0.:.18*max(0.,in1)),lw=sex<.5?.013:.02;
    al=mix(al,al*.5,.55*(1.-smoothstep(.1,.17,length(vec2(in1*.8,q.y-7.275)))));
    al=mix(al,vec3(.045,.03,.03),1.-smoothstep(.9,1.08,d));
    al=mix(al,vec3(.05,.03,.03),(1.-smoothstep(lw*.7,lw*1.3,abs(q.y-lid)))*(1.-smoothstep(.09,.13,abs(in1))));
    float li=length((vec2(c.x-(c.x>0.?.315:-.315),q.y-7.262)-vec2(-.024,.042)));al=mix(al,vec3(1.),(1.-smoothstep(.016,.027,li))*step(.5,bl));
    float my=6.682+1.2*q.x*q.x;
    vec3 lip=al*(sex<.5?vec3(.9,.66,.62):vec3(.95,.46,.45));al=mix(al,lip,(1.-smoothstep(.85,1.1,length(vec2(q.x/.17,(q.y-6.695-.25*q.x*q.x)/.085))))*(sex<.5?.55:.85));
    al=mix(al,vec3(.2,.06,.05),(1.-smoothstep(.008,.017,abs(q.y-my)))*(1.-smoothstep(.17,.215,q.x))*.8);
    return al;
  }
  float top(vec3 q){if(wear>1.5&&wear<2.5&&sex<.5)return -1.;float neck,arm,hem;if(wear>2.5&&wear<3.5){neck=6.05-.3*smoothstep(-.3,1.1,q.z)-q.y;arm=3.9-sleeve(q);hem=q.y-(sex<.5?.15:.9);}else if(sex<.5){neck=6.02-.34*smoothstep(-.3,1.1,q.z)-q.y;arm=1.28-sleeve(q);hem=q.y-.15;}else{neck=.72*(length(vec2(q.x/.86,(q.y-6.2)/mix(.62,1.25,smoothstep(.1,.8,q.z))))-1.);neck=min(neck,6.1-q.y);arm=min(1.46-q.x+.5*smoothstep(4.9,4.3,q.y),length((q.xy-vec2(2.16,4.82))*vec2(1.,.84))-1.0);hem=q.y-1.0;}return min(neck,min(arm,hem));}
  float legs(vec3 q){if(wear>1.5&&wear<2.5)return min(1.75-q.y,q.y+(sex<.5?2.1:.95+.5*(1.9-q.x)*step(9.,q.x)));if(wear>.5&&wear<1.5)return min(1.75-q.y,q.y+2.9);if(wear>2.5)return min(1.75-q.y,q.y+(wear>4.5?5.9:6.9));return sex<.5?-1.:min(1.75-q.y,q.y+6.35);}
  float sock(vec3 q){return wear>4.5||(wear>1.5&&wear<2.5)?-1.:-6.35-q.y;}
  void main(){vec3 q=vec3(abs(c.x),c.yz);float line=form*2.15-.1;if(pts>.5){if(p.y<line||length(gl_PointCoord-.5)>.5||rnd>.55)discard;float f=(1.-smoothstep(.95,1.,form))*smoothstep(0.,.12,form);vec3 g=mix(vec3(.25,.62,1.),vec3(1.,.82,.25),exp(-(p.y-line)*7.));gl_FragColor=vec4(g*f*.75,f*.75);return;}
  if(p.y>line)discard;if(msk>.5){bool fl=c.x>0.&&c.y<.5&&c.y<15.;if((msk<1.5)!=fl)discard;}vec3 N=normalize(n);if(!gl_FrontFacing)N=-N;vec3 al=skin;float ro=.52,spec=.35,fz=0.,sh=0.,cloth=0.;float T=top(q),L=legs(q),S=sock(q);
  bool sk0=part<.5||abs(part-4.)<.5;
  if(part<.5){ // skin; hidden where fabric covers it
    if(max(T,L)>.14||(sex<.5&&(wear<.5||(wear>3.5&&wear<4.5))&&q.y<1.1&&q.y>-1.9&&q.x<3.)||S>.12)discard;
  }else if(part<1.5){ // tight fabric
    float g=max(T,max(L,S));if(g<0.||(q.y<-7.5))discard;bool sk=S>0.,lg=!sk&&L>T;cloth=1.;al=sk?vec3(.85):lg?kit2:kit;ro=.75;spec=.18;sh=.5;
    if(lg){float sd=abs(q.z-.1+.05*q.y);float st=step(1.35-.0*q.y,q.x);al=mix(al,trim,(1.-smoothstep(.05,.075,abs(q.x-1.95-.13*(-q.y-1.)*.55)))*step(q.y,1.)*step(q.z,1.)*0.);if(q.y>1.05)al*=1.35;}
    float seam=g;al*=1.-.4*exp(-pow((seam-.1)*28.,2.));al*=.94+.06*sin(c.y*70.)*sin((c.x+c.z)*70.);if(seam<.03)al*=.55;
  }else if(part<2.5){ // loose shorts
    if(sex>.5||q.y>1.25||q.y<-1.95||!(wear<.5||(wear>3.5&&wear<4.5)))discard;cloth=1.;al=kit2;ro=.8;spec=.12;sh=.6;float sl=smoothstep(.03,.06,q.x-1.72+.05*q.y+.0);al=mix(al,trim,sl*(1.-smoothstep(.2,.23,abs(q.z-.2)))*0.);al*=1.-.35*exp(-pow((q.y+1.85)*22.,2.));al*=.92+.12*noise(vec2(c.x*2.4+c.z,c.y*.9));
  }else if(part<3.5){ // shoes
    if(wear>4.5||(wear>1.5&&wear<2.5))discard;float y=(c.y+8.21)*.085;float b=smoothstep(.024,.027,y+.006*smoothstep(1.2,1.8,c.z));al=mix(vec3(.96,.94,.9),trim,b);al=mix(al,trim2,smoothstep(.0,.03,.06-c.z-1.6*(y-.05)*3.)*b*smoothstep(-.02,.01,y-.045));float wd=c.z-.55-(c.y+7.7)*.9;al=mix(al,trim2,(1.-smoothstep(.1,.12,abs(wd)))*step(.3,abs(abs(c.x)-2.02))*b);if(c.y>-7.12)al=trim2*.8;float lace=step(.7,c.z)*step(c.z,1.35)*(1.-smoothstep(.26,.3,abs(abs(c.x)-2.02)))*step(-7.86,c.y);al=mix(al,vec3(1.),lace*step(.5,fract(c.z*9.)));ro=.55;spec=.3;cloth=.6;if(c.y>-6.93)discard;
  }else if(part<4.5){
    if(top(q)>.14)discard;al=face(q,al);ro=.55;
  }else if(part<7.5){ // hair
    bool pn=part>6.5;if(!pn&&(sex<.5)!=(part<5.5))discard;if(pn&&sex<.5)discard;if(wear>1.5&&wear<2.5)discard;if(!pn&&wear>.5&&wear<1.5&&q.y>rim(c)+.07)discard;
    float u=pn?c.x*5.:q.x*7.+c.y*6.*smoothstep(.3,.7,q.x);float s=noise(vec2(u*3.,pn?c.y*1.5:c.z*1.3))*.6+noise(vec2(u*8.,c.z*2.))*.4;al=hairc*(.8+.7*s);ro=.5;spec=.12;fz=.3*pow(max(0.,1.-abs(N.y-.5)*2.4),3.);if(pn&&c.y<20.1)al=trim;
  }else if(part<8.5){ // helmet
    if(wear<.5||wear>1.5)discard;al=mix(vec3(.93),vec3(.06,.07,.1),max(1.-smoothstep(.02,.05,c.y-rim(c)),smoothstep(.93,.86,length((q-vec3(0.,7.8,.42))/vec3(.93,.98,1.2)))));ro=.35;spec=.5;
  }else{ // swimming cap
    if(wear<1.5||wear>2.5)discard;al=trim;ro=.3;spec=.6;
  }
  if(abs(part-4.)<.5&&wear>.5&&wear<1.5){float gog=(1.-smoothstep(.15,.17,abs(q.y-7.27)*(1.+.5*q.x)))*step(.55,q.z);if(gog>.01&&q.x<.72){al=mix(al,vec3(.02,.02,.05),gog);ro=.16;spec=1.;}}
  if(part>3.5&&wear>1.5&&wear<2.5&&(part<4.5||part>8.5)&&q.z>-.6){float eg=length(vec2(q.x-.32,(q.y-7.28)*1.35)),st=1.-smoothstep(.045,.06,abs(q.y-7.3));al=mix(al,vec3(.03,.05,.12),max(st*step(.4,q.x),(1.-smoothstep(.2,.215,eg))*step(.4,q.z)));if(eg<.17&&q.z>.4){al=vec3(.05,.12,.25);ro=.1;spec=1.;}}
  // load per muscle group, as heat under the surface
  float z0=exp(-pow(length(q-vec3(0.,7.9,1.))/.75,2.))*.0,z1=1.-smoothstep(.45,1.15,cap(q,vec3(1.45,5.45,.1),vec3(2.15,4.7,.15))),z2=(1.-smoothstep(.2,1.,length((q-vec3(.55,4.45,1.1))*vec3(.8,1.15,.8)))),z3=(1.-smoothstep(.35,1.05,cap(q,vec3(.3,3.2,1.),vec3(.25,1.9,1.)))),z4=(1.-smoothstep(.5,1.15,cap(q,vec3(1.25,-.6,.65),vec3(1.5,-2.7,.75)))),z5=(1.-smoothstep(.35,.95,cap(q,vec3(1.65,-4.35,-.35),vec3(1.85,-5.5,-.3))));
  if(part>2.6||c.y>15.){z0=z1=z2=z3=z4=z5=0.;}
  vec3 K=normalize(vec3(.62,.62,.62)),F=normalize(vec3(-.8,.1,.55)),R1=normalize(vec3(-.75,.35,-.62)),R2=normalize(vec3(.85,.2,-.55)),V=vec3(0.,0.,1.);float occ=mix(.22,1.,smoothstep(.12,.92,ao)),wr=sk0?.32:.12;
  float k=clamp((dot(N,K)+wr)/(1.+wr),0.,1.);vec3 kc=kcol*(sk0?1.65:2.)*k;if(sk0)kc*=mix(vec3(1.12,.74,.62),vec3(1.),smoothstep(0.,.42,k));
  vec3 amb=mix(acol*.42,acol,N.y*.5+.5)*1.15;if(sk0)amb*=vec3(1.3,.95,.8);vec3 col=al*(kc*mix(.35,1.,occ)+amb*occ+vec3(.2,.46,.85)*(sk0?.2:.62)*max(0.,dot(N,F))*occ);
  vec3 h=normalize(K+V);float nh=max(0.,dot(N,h)),a2=ro*ro*ro*ro,D=a2/(3.14*pow(nh*nh*(a2-1.)+1.,2.)),fr=pow(1.-max(0.,dot(N,V)),4.);col+=spec*k*D*(.045+.5*fr)*vec3(1.2,1.05,.9)*occ*2.;col+=fz*hairc*2.4*(k+.2)*occ;
  float rm=pow(1.-max(0.,N.z),2.2);col+=(rcol*1.5*pow(max(0.,dot(N,R1)),1.3)+mix(vec3(.45,.6,1.),rcol,.5)*1.35*pow(max(0.,dot(N,R2)),1.3))*rm*(.35+.65*occ)*(.35+al*1.1);col+=sh*al*fr*.55;
  float fib=noise(vec2(q.x*7.+q.z*5.,c.y*.9-q.x*.8))*.65+noise(vec2(q.x*17.+q.z*13.,c.y*1.6))*.35; // muscle fibres run along the limb
  float any=step(0.,sel);for(int i=0;i<6;i++){float z=i==0?z0:i==1?z1:i==2?z2:i==3?z3:i==4?z4:z5,on=1.-step(.5,abs(float(i)-sel)),am=mix(.04+.9*ld[i]*ld[i],mix(.04,1.,on),any)*step(.001,ld[i]);if(i==2)am*=.55+.9*exp(-beat*5.);float pul=.86+.14*sin(t*1.9+c.y*2.2);vec3 e=cz[i]*(.34+.95*clamp(N.z*.8+.2,0.,1.));z=z*z*(3.-2.*z);z*=mix(.3,1.15,z)*(.5+.85*fib)*(abs(part-2.)<.4?.4:1.);{float g=clamp(z*am*pul*1.15,0.,1.);col=col*(1.-.75*g)+e*g*(.85+.9*k+.7*g);}}
  col+=vec3(1.,.72,.2)*exp(-(line-p.y)*26.)*1.6*(1.-smoothstep(.97,1.,form));
  col=col*(2.51*col+.03)/(col*(2.43*col+.59)+.14);gl_FragColor=vec4(pow(clamp(col,0.,1.),vec3(.72)),1.);}`
  const GV = `attribute vec2 v;uniform float rot,tilt,asp,sc;uniform vec2 off;varying vec2 g;void main(){g=v*1.05;float cr=cos(rot),sr=sin(rot),ct=cos(tilt),st=sin(tilt);vec3 q=vec3(g.x*cr+g.y*sr,-.92,-g.x*sr+g.y*cr);q=vec3(q.x,q.y*ct-q.z*st,q.y*st+q.z*ct);float d=4.6-q.z;gl_Position=vec4(q.x*sc*4.6/asp+off.x*d,q.y*sc*4.6+off.y*d,.9*d,d);}`
  const GF = `precision highp float;varying vec2 g;uniform vec4 ft;uniform float t,form;void main(){float r=length(g),ring=0.;for(int i=0;i<3;i++){float k=.42+float(i)*.22;ring+=(1.-smoothstep(.0,.008,abs(r-k)))*(.5-.14*float(i));}float pu=fract(t*.28);ring+=(1.-smoothstep(0.,.05,abs(r-pu)))*(1.-pu)*.35;vec3 c=vec3(.2,.6,.9)*ring+vec3(.08,.3,.46)*.75*exp(-r*r*3.2);float s=.85*exp(-dot(g-ft.xy,g-ft.xy)*70.)+.85*exp(-dot(g-ft.zw,g-ft.zw)*70.)+.5*exp(-r*r*16.);float f=smoothstep(1.05,.55,r)*smoothstep(0.,.3,form);gl_FragColor=vec4(c*(1.-min(s,1.))*f,max(ring*.4,min(s,1.)*.8)*f);}`
  let gl,
    P1,
    P2,
    U = {},
    G = {},
    bufs,
    quad
  const mats = new Float32Array(NB * 12)
  let world = []
  const program = (v, f) => {
    const sh = (t, s) => {
        const o = gl.createShader(t)
        gl.shaderSource(o, s)
        gl.compileShader(o)
        if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(o))
        return o
      },
      p = gl.createProgram()
    gl.attachShader(p, sh(gl.VERTEX_SHADER, v))
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, f))
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(p))
    return p
  }
  const uni = (p, o) => {
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const n = gl.getActiveUniform(p, i).name.replace('[0]', '')
      o[n] = gl.getUniformLocation(p, n)
    }
  }
  return {
    ok: false,
    init(cv) {
      gl = cv.getContext('webgl', { alpha: true, antialias: true, depth: true, premultipliedAlpha: true })
      if (!gl) return
      P1 = program(VS, FS)
      P2 = program(GV, GF)
      uni(P1, U)
      uni(P2, G)
      let at = 0
      const take = (T, n) => {
        const v = new T(raw, at, n)
        at += v.byteLength
        return v
      }
      const n = A.n,
        a = take(Uint16Array, n * 3),
        b = take(Uint16Array, n * 3),
        r = take(Uint16Array, n * 3),
        ix = take(Uint16Array, A.i),
        j = take(Uint8Array, n * 3),
        w = take(Uint8Array, n * 2),
        om = take(Uint8Array, n),
        of = take(Uint8Array, n),
        o = new Uint8Array(n * 2)
      for (let i = 0; i < n; i++) {
        o[i * 2] = om[i]
        o[i * 2 + 1] = of[i]
      }
      const nor = (p) => {
        const N = new Float32Array(n * 3),
          sz = A.hi.map((h, k) => h - A.lo[k]),
          q = new Int16Array(n * 3)
        for (let i = 0; i < ix.length; i += 3) {
          const [x, y, z] = [ix[i] * 3, ix[i + 1] * 3, ix[i + 2] * 3],
            e = [0, 1, 2].map((k) => (p[y + k] - p[x + k]) * sz[k]),
            f = [0, 1, 2].map((k) => (p[z + k] - p[x + k]) * sz[k]),
            c = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]
          for (const v of [x, y, z]) for (let k = 0; k < 3; k++) N[v + k] += c[k]
        }
        for (let i = 0; i < n * 3; i += 3) {
          const m = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1
          for (let k = 0; k < 3; k++) q[i + k] = (N[i + k] / m) * 32767
        }
        return q
      }
      // second set of positions with closed hands: fingers rolled around the knuckle line towards the palm
      const fist = (p, J) => {
        const P = new Uint16Array(p),
          S3 = A.hi.map((h, k) => (h - A.lo[k]) / 65535),
          at = (i) => [0, 1, 2].map((k) => A.lo[k] + p[i * 3 + k] * S3[k]),
          dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2],
          cr = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]],
          un = (v) => {
            const m = Math.hypot(...v)
            return v.map((q) => q / m)
          }
        for (const H of [6, 9]) {
          const W = J[H],
            fa = un(W.map((v, k) => v - J[H - 1][k])),
            vs = []
          for (let i = 0; i < n; i++) {
            let q = 0
            for (const [k, ww] of [
              [0, w[i * 2]],
              [1, w[i * 2 + 1]],
              [2, 255 - w[i * 2] - w[i * 2 + 1]],
            ])
              if (j[i * 3 + k] === H) q += ww
            if (q > 140) {
              const d = at(i).map((v, k) => v - W[k])
              vs.push([i, d, dot(d, fa)])
            }
          }
          if (!vs.length) continue
          const mx = Math.max(...vs.map((v) => v[2])),
            tip = vs.filter((v) => v[2] > mx * 0.8),
            ax = un([0, 1, 2].map((k) => tip.reduce((s, v) => s + v[1][k], 0) / tip.length)),
            L = Math.max(...vs.map((v) => dot(v[1], ax)))
          let best = null
          const e1 = un(cr(ax, [0, 0, 1])),
            e2 = cr(ax, e1),
            pal = vs.filter((v) => {
              const d = dot(v[1], ax) / L
              return d > 0.25 && d < 0.5
            })
          for (let t = 0; t < 180; t += 3) {
            const g = t * D,
              m = e1.map((v, k) => v * Math.cos(g) + e2[k] * Math.sin(g))
            let s = 0,
              q = 0
            for (const v of pal) {
              const d = dot(v[1], m)
              s += d
              q += d * d
            }
            const va = q / pal.length - (s / pal.length) ** 2
            if (!best || va < best[0]) best = [va, m, s / pal.length]
          }
          let nr = best[1],
            c0 = best[2]
          if (nr[0] * W[0] > 0) {
            nr = nr.map((v) => -v)
            c0 = -c0
          }
          const k0 = L * 0.5,
            r = L * 0.165
          for (const [i, d] of vs) {
            const x = dot(d, ax)
            if (x <= k0) continue
            const h = dot(d, nr) - c0,
              th = Math.min((x - k0) / r, 3.5),
              ex = x - k0 - th * r,
              nx = k0 + (r - h) * Math.sin(th) + ex * Math.cos(th),
              nh = r - (r - h) * Math.cos(th) + ex * Math.sin(th)
            for (let k = 0; k < 3; k++) P[i * 3 + k] = clamp((at(i)[k] + ax[k] * (nx - x) + nr[k] * (nh - h) - A.lo[k]) / S3[k], 0, 65535)
          }
        }
        return P
      }
      const a2 = fist(a, A.jm),
        b2 = fist(b, A.jf)
      bufs = [
        ['a', a, 3, gl.UNSIGNED_SHORT, true],
        ['b', b, 3, gl.UNSIGNED_SHORT, true],
        ['r', r, 3, gl.UNSIGNED_SHORT, true],
        ['na', nor(a), 3, gl.SHORT, true],
        ['nb', nor(b), 3, gl.SHORT, true],
        ['j', j, 3, gl.UNSIGNED_BYTE, false],
        ['w', w, 2, gl.UNSIGNED_BYTE, true],
        ['o', o, 2, gl.UNSIGNED_BYTE, true],
        ['a', a2, 3, gl.UNSIGNED_SHORT, true],
        ['b', b2, 3, gl.UNSIGNED_SHORT, true],
        ['na', nor(a2), 3, gl.SHORT, true],
        ['nb', nor(b2), 3, gl.SHORT, true],
      ].map(([k, d, c, t, q]) => {
        const B = gl.createBuffer()
        gl.bindBuffer(gl.ARRAY_BUFFER, B)
        gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW)
        return [gl.getAttribLocation(P1, k), B, c, t, q]
      })
      this.ib = gl.createBuffer()
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ib)
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW)
      quad = gl.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER, quad)
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
      gl.enable(gl.DEPTH_TEST)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      this.ok = true
    },
    // one gait angle set drives sixteen bones
    pose(B, ph, run) {
      const P = run ? POSES.run(ph, 0.55) : POSES.walk(ph, 0.4),
        leg = (o) => [P[o], P[o + 1] - P[o], P[o + 2] - Math.PI / 2 - P[o + 1]],
        lr = leg(4),
        ll = leg(7),
        am = [P[10], P[11] - P[10], P[12], P[13] - P[12]],
        J = A.jm.map((v, i) => v.map((q, k) => lerp(q, A.jf[i][k], B.sex))),
        tw = Math.sin(ph * TAU) * 0.09,
        L = [],
        sub = (a, b) => a.map((v, i) => v - b[i])
      const arm = (s, u, l, sw, el) => {
        const d = sub(J[l], J[u]),
          a = Math.atan2(d[0] * s, -d[1]) - lerp(0.12, 0.2, B.sex),
          Z = rz(-s * a),
          f = mv(Z, sub(J[l + 1], J[l])),
          be = Math.atan2(f[2], -f[1])
        L[u] = mm(rx(-sw * 0.8), Z)
        L[l] = mm(mm(mm(rz(s * a), rx(be - Math.max(0.18, el * 0.9))), ry(-s * 0.25)), Z)
        L[l + 1] = rx(0.12)
      }
      L[0] = ry(tw)
      L[1] = mm(ry(-tw), rx(P[2] * 0.35 + 0.01))
      L[2] = mm(ry(-tw), rx(P[2] * 0.35))
      L[3] = mm(ry(tw), rx(-P[2] * 0.5))
      arm(1, 4, 5, am[0], am[1])
      arm(-1, 7, 8, am[2], am[3])
      const out = (s) => rz(-s * 0.035)
      L[10] = mm(rx(-lr[0]), out(1))
      L[11] = rx(-lr[1])
      L[12] = rx(-lr[2] * 0.9)
      L[13] = mm(rx(-ll[0]), out(-1))
      L[14] = rx(-ll[1])
      L[15] = rx(-ll[2] * 0.9)
      world = []
      for (let i = 0; i < NB; i++) {
        const p = PAR[i]
        if (p < 0) world[i] = { R: L[i], o: J[i] }
        else {
          const W = world[p]
          world[i] = { R: mm(W.R, L[i]), o: mv(W.R, sub(J[i], J[p])).map((v, k) => v + W.o[k]) }
        }
        world[i].j = J[i]
      }
      // keep the lowest sole on the ground
      const sole = (i) =>
          Math.min(
            ...[
              [0, -0.83, -0.62],
              [0, -0.83, 1.75],
            ].map((v) => mv(world[i].R, v)[1] + world[i].o[1]),
          ),
        dy = -8.44 - Math.min(sole(12), sole(15)) + (run ? Math.max(0, Math.sin(ph * TAU * 2)) * 0.5 : 0)
      this.feet = [12, 15].flatMap((i) => {
        const q = mv(world[i].R, [0, -0.8, 0.5])
        return [(q[0] + world[i].o[0]) * SC, (q[2] + world[i].o[2]) * SC]
      })
      world.forEach((W, i) => {
        const T = sub(W.o, mv(W.R, W.j))
        T[1] += dy
        W.t = T
        for (let k = 0; k < 3; k++) {
          for (let c = 0; c < 3; c++) mats[i * 12 + k * 4 + c] = W.R[k * 3 + c] * SC
          mats[i * 12 + k * 4 + 3] = T[k] * SC + (k === 1 ? UP : 0)
        }
      })
    },
    /* side-on figure from the shared pose format; hip lands at the canvas centre. grip = [x, y] below the hip for both hands */
    figure(B, P, o) {
      const [, , to, he, n1, n2, nf, f1, f2, ff, a1, a2, b1, b2] = P,
        J = A.jm.map((v, i) => v.map((q, k) => lerp(q, A.jf[i][k], B.sex))),
        sub = (a, b) => a.map((v, i) => v - b[i]),
        len = (a, b) => Math.hypot(...sub(J[a], J[b])),
        long = o.leg ?? 1, // length of the legs against the rest of the body
        size = (i) => (i === 10 || i === 11 || i === 13 || i === 14 ? long : 1),
        k = 8.7 / (len(13, 14) + len(14, 15)) / long,
        Rw = [],
        O = []
      const tw = clamp(Math.sin(n1) - Math.sin(f1), -1.4, 1.4) * (o.twist ?? 0.13),
        hip = o.hip ?? 0.3
      Rw[0] = mm(rx(to * hip), ry(-tw))
      O[0] = [0, 0, 0]
      const chain = (i, p, R) => {
        O[i] = mv(Rw[p], sub(J[i], J[p])).map((v, q) => v * size(p) + O[p][q])
        Rw[i] = R
      }
      chain(1, 0, mm(rx(to * 0.8), ry(tw * 0.3)))
      chain(2, 1, mm(rx(to), ry(tw * 1.15)))
      chain(3, 2, mm(rx(he * 0.8 + to * 0.1), ry(tw * 0.1)))
      const leg = (s, t, a, b, f) => {
        const Q = rz(-s * 0.055)
        chain(t, 0, mm(rx(-a), Q))
        chain(t + 1, t, mm(rx(-b), Q))
        chain(t + 2, t + 1, rx(-(f - Math.PI / 2)))
      }
      leg(-1, 13, n1, n2, nf)
      leg(1, 10, f1, f2, ff)
      const arm = (s, u, a, b) => {
        const d = sub(J[u + 1], J[u]),
          an = Math.atan2(d[0] * s, -d[1]),
          Z = rz(-s * (an - (o.spread ?? 0.17))),
          f0 = mv(Z, sub(J[u + 2], J[u + 1])),
          be = Math.atan2(f0[2], -f0[1]),
          l1 = len(u, u + 1),
          l2 = Math.hypot(f0[1], f0[2])
        O[u] = mv(Rw[2], sub(J[u], J[2])).map((v, q) => v + O[2][q])
        if (o.grip) {
          ;[a, b] = ik(O[u][2], -O[u][1], (o.grip[0] * 10) / k, (o.grip[1] * 10) / k, l1, l2, -1)
        }
        const bend = clamp(Math.sin((b - a) / 2))
        Rw[u] = mm(rx(-a), Z)
        chain(u + 1, u, mm(mm(rz(-s * (o.cross ?? 0) * bend), rx(be - b)), Z))
        chain(u + 2, u + 1, mm(rx(-(b - be) + (o.wrist ?? 0.1)), Z))
      }
      arm(-1, 7, a1, a2)
      arm(1, 4, b1, b2)
      const mid = O[13].map((v, i) => (v + O[10][i]) / 2),
        K = k * SC
      world = J.map((j, i) => ({ j, R: Rw[i], o: O[i] }))
      this.J3 = (i) => O[i].map((v, q) => (v - mid[q]) * K)
      this.end = (i, v) => mv(Rw[i], v).map((q, n) => (q + O[i][n] - mid[n]) * K)
      for (let i = 0; i < NB; i++) {
        const T = sub(
          O[i],
          mv(Rw[i], J[i]).map((v) => v * size(i)),
        )
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 3; c++) mats[i * 12 + r * 4 + c] = Rw[i][r * 3 + c] * K * size(i)
          mats[i * 12 + r * 4 + 3] = (T[r] - mid[r]) * K + (r === 1 ? 0.92 + (o.y || 0) : 0)
        }
      }
      this.feet = [0, 0, 0, 0]
    },
    // a point given relative to a bone, in the standing pose
    bend(B, bone, v) {
      const W = world[bone],
        p = mv(
          W.R,
          v.map((q, i) => q + W.j[i]),
        )
      return p.map((q, i) => (q + W.t[i]) * SC + (i === 1 ? UP : 0))
    },
    project(B, p, W, H) {
      const cr = Math.cos(B.rot),
        sr = Math.sin(B.rot),
        CD = B.cd || 4.6,
        x = p[0] * cr + p[2] * sr,
        y0 = p[1] - 0.92,
        z0 = -p[0] * sr + p[2] * cr,
        y = y0 * Math.cos(B.tilt) - z0 * Math.sin(B.tilt),
        z = y0 * Math.sin(B.tilt) + z0 * Math.cos(B.tilt),
        d = CD - z,
        k = (B.sc * CD) / d
      return [(((x * k) / B.asp + B.off[0] + 1) / 2) * W, ((1 - (y * k + B.off[1])) / 2) * H, z]
    },
    draw(cv, B, cols, load) {
      if (!this.ok) return
      gl.viewport(0, 0, B.vp || cv.width, B.vp || cv.height)
      if (!B.keep) gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.useProgram(P2)
      gl.disable(gl.DEPTH_TEST)
      gl.bindBuffer(gl.ARRAY_BUFFER, quad)
      for (const b of bufs) gl.disableVertexAttribArray(b[0])
      const v = gl.getAttribLocation(P2, 'v')
      gl.enableVertexAttribArray(v)
      gl.vertexAttribPointer(v, 2, gl.FLOAT, false, 0, 0)
      for (const k of ['rot', 'tilt', 'asp', 'sc', 't', 'form']) if (G[k]) gl.uniform1f(G[k], B[k])
      gl.uniform2f(G.off, ...B.off)
      gl.uniform4f(G.ft, ...this.feet)
      if (!B.bare) gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      gl.disableVertexAttribArray(v)
      gl.enable(gl.DEPTH_TEST)
      gl.useProgram(P1)
      for (const [l, b, c, t, q] of B.fist ? bufs : bufs.slice(0, 8)) {
        gl.bindBuffer(gl.ARRAY_BUFFER, b)
        gl.enableVertexAttribArray(l)
        gl.vertexAttribPointer(l, c, t, q, 0, 0)
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ib)
      for (const k of ['rot', 'tilt', 't', 'form', 'asp', 'dpr', 'sel', 'beat', 'H', 'sc', 'sex']) if (U[k]) gl.uniform1f(U[k], B[k])
      gl.uniform2f(U.off, ...B.off)
      const L = B.light || { k: [1.18, 1.02, 0.88], r: [1, 0.38, 0.55], a: [0.3, 0.44, 0.62] },
        we = B.wear || 0
      gl.uniform3fv(U.kcol, L.k)
      gl.uniform3fv(U.rcol, L.r)
      gl.uniform3fv(U.acol, L.a)
      gl.uniform1f(U.cd, B.cd || 4.6)
      gl.uniform1f(U.wear, we)
      gl.uniform1f(U.msk, B.msk || 0)
      gl.uniform4fv(U.M, mats)
      gl.uniform1f(U.sway, Math.sin((B.ph || 0) * TAU * 2) * 0.35)
      const sz = (a, b) => a.map((q, i) => b[i] - q)
      gl.uniform3fv(U.la, A.lo)
      gl.uniform3fv(U.sa, sz(A.lo, A.hi))
      gl.uniform3fv(U.lc, A.lc)
      gl.uniform3fv(U.rc, sz(A.lc, A.hc))
      gl.uniform3fv(
        U.cz,
        new Float32Array(
          cols
            .slice(0, 6)
            .flat()
            .map((q) => (q / 255) ** 2.4),
        ),
      )
      gl.uniform1fv(U.ld, load)
      const lin = (h) => hex(h).map((q) => (q / 255) ** 1.9),
        f = B.sex > 0.5
      gl.uniform3fv(U.skin, lin(f ? '#cd8d66' : '#bd7f58'))
      gl.uniform3fv(U.kit, lin(B.kit ? B.kit[0] : f ? '#1f5560' : '#24405f'))
      gl.uniform3fv(U.kit2, lin(B.kit ? B.kit[1] : f ? '#18404b' : '#1c2947'))
      gl.uniform3fv(U.trim, lin(B.kit ? B.kit[2] : f ? '#ff6b57' : '#ffc92e'))
      gl.uniform3fv(U.trim2, lin(B.kit ? B.kit[3] : f ? '#ffc92e' : '#ff6b4a'))
      gl.uniform3fv(U.hairc, lin(f ? '#4a2c22' : '#33221d'))
      gl.uniform1f(U.pts, 0)
      const swim = we === 2,
        skip = {
          shorts: f || (we !== 0 && we !== 4),
          shoe: swim || we === 5,
          hairM: f || swim,
          hairF: !f || swim,
          pony: !f || swim,
          helmet: we !== 1,
          cap: !swim,
        }
      A.parts.forEach(([name, at, n]) => {
        if (skip[name]) return // the shader would throw away every pixel, after all the work
        gl.uniform1f(U.part, PARTS.indexOf(name))
        gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_SHORT, at * 2)
      })
      if (B.form < 1) {
        gl.uniform1f(U.pts, 1)
        gl.uniform1f(U.part, 0)
        gl.drawArrays(gl.POINTS, 0, A.points)
      }
    },
  }
}
