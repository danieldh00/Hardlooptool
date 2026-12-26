/** Shaders of the year map. One low sun lights sky, land, water and haze, so everything belongs to the same moment. */
const NOISE = `
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return noise(p)*.5+noise(p*2.03+7.1)*.27+noise(p*4.1+3.3)*.15+noise(p*8.2+1.7)*.08;}`

const SKY = `
uniform vec3 sun;
vec3 sky(vec3 d){float h=max(d.y,0.),s=max(dot(d,sun),0.);
vec3 c=mix(vec3(.98,.84,.76),vec3(.62,.72,.92),smoothstep(0.,.12,h));c=mix(c,vec3(.20,.36,.74),smoothstep(.06,.42,h));c=mix(c,vec3(.07,.09,.30),smoothstep(.45,1.,h));
c=mix(c,vec3(1.,.72,.46),pow(s,5.)*.55*(1.-smoothstep(0.,.5,h)));return c+vec3(1.,.82,.55)*(pow(s,60.)*.35+pow(s,900.)*1.5);}`

export const SKY_VERTEX = `attribute vec2 a;varying vec2 v;void main(){v=a;gl_Position=vec4(a,0.,1.);}`
export const SKY_FRAGMENT = `precision highp float;varying vec2 v;uniform vec3 right,up,forward;uniform vec3 lens;uniform float t;${NOISE}${SKY}
void main(){vec3 d=normalize(forward+right*v.x*lens.x*lens.y+up*(v.y-lens.z)*lens.x);vec3 c=sky(d);
if(d.y>.015){vec2 q=d.xz/(d.y+.12);float n=fbm(q*1.1+t*.012),m=smoothstep(.50,.82,n)*smoothstep(.015,.16,d.y);c=mix(c,mix(vec3(1.,.90,.80),vec3(.80,.72,.86),smoothstep(.55,.9,n)),m*.75);}
gl_FragColor=vec4(c,1.);}`

export const LAND_VERTEX = `attribute vec3 g;attribute vec3 h;uniform mat4 m;uniform vec3 box;uniform float rise;varying vec2 uv;varying vec3 w;varying vec3 s;
void main(){uv=g.xy;w=vec3(box.x+g.x*box.z,h.x*rise/1000.,box.y+g.y*box.z);w.y-=dot(w.xz,w.xz)/12742.+g.z*box.z*.05;s=vec3(-h.y*rise,h.x,-h.z*rise);gl_Position=m*vec4(w,1.);}`
export const LAND_FRAGMENT = `precision highp float;varying vec2 uv;varying vec3 w;varying vec3 s;uniform sampler2D map;uniform vec3 eye,here;uniform float t,haze,ring,photo;${NOISE}${SKY}
void main(){vec3 c=texture2D(map,uv*(255./256.)+.5/256.).rgb,n=normalize(vec3(s.x,1.,s.z)),e=w-eye;float d=length(e);e/=d;
float grey=dot(c,vec3(.3,.59,.11)),wet=(1.-smoothstep(.0,.03,length(s.xz)))*smoothstep(-.02,.05,c.b-c.r)*(1.-smoothstep(.16,.30,grey));
c=mix(pow(c,vec3(.72))*1.30,pow(c,vec3(1.06))*1.12,photo);wet*=1.-photo;c=mix(vec3(dot(c,vec3(.3,.59,.11))),c,1.14);
float flat_=sun.y,l=max(dot(n,sun),0.);float cloud=smoothstep(.52,.74,fbm(w.xz*.05+vec2(t*.006,t*.003)))*.34;
float k0=l/flat_;k0=k0/(1.+max(k0-1.,0.)*.55);vec3 lit=vec3(1.12,1.,.84)*k0*.58*(1.-cloud)+vec3(.46,.49,.60)*(.7+.3*n.y);c*=lit;c=c/(1.+max(c-.72,0.)*.55);
if(wet>.01){vec2 q=w.xz*9.;vec3 r=normalize(vec3((noise(q+t*.8)-.5)*.05,1.,(noise(q*1.3-t*.7)-.5)*.05));vec3 f=reflect(e,r);f.y=abs(f.y);float k=.10+.75*pow(1.-max(dot(-e,r),0.),4.);c=mix(c,mix(c*.8+vec3(.0,.03,.06),sky(f),k),wet);}
if(ring>0.){float r=distance(w.xz,here.xz)/ring,p=fract(t*.45);float q=exp(-pow((r-p)*14.,2.))*(1.-p)+exp(-r*r*60.)*.9;c+=vec3(1.,.74,.20)*q*1.1;}
float low=exp(-max(w.y,0.)*1.6)*.35;float f=1.-exp(-pow(d/haze,1.45)*(1.+low));vec3 a=mix(vec3(.56,.68,.90),sky(normalize(vec3(e.x,max(e.y,.0)+.015,e.z))),smoothstep(.35,.95,f));c=mix(c,a,clamp(f,0.,1.));
gl_FragColor=vec4(c,1.);}`

export const LINE_VERTEX = `attribute vec3 p,q;attribute vec2 s;uniform mat4 m;uniform vec3 offset,size,eye;uniform vec2 screen;uniform float wide,near_;varying float k,e;varying float far_;
vec3 place(vec3 a){vec3 b=vec3((a.x+offset.x)*size.x,a.y*size.y/1000.+size.z,(a.z+offset.z)*size.x);b.y-=dot(b.xz,b.xz)/12742.;return b;}
void main(){vec3 a=place(p),b=place(q);vec4 A=m*vec4(a,1.),B=m*vec4(b,1.);far_=distance(a,eye);
vec2 d=normalize((B.xy/max(B.w,.001)-A.xy/max(A.w,.001))*screen+vec2(1e-5,0.));vec2 n=vec2(-d.y,d.x)*s.y;
vec3 c=a+normalize(eye-a)*(near_*.04+far_*.03);vec4 C=m*vec4(c,1.);A.z=C.z/max(C.w,.001)*A.w;A.xy+=n*wide/screen*A.w;gl_Position=A;k=s.x;e=s.y;}`
export const LINE_FRAGMENT = `precision highp float;varying float k,e;varying float far_;uniform float at,t,total,alpha,haze,edge;
void main(){float dn=step(k,at),x=abs(e);float core=1.-smoothstep(.42,.52,x),glow=(1.-x)*(1.-x);float km=k*total;
float dash=smoothstep(.30,.42,abs(fract(km/edge)-.5)*2.);vec3 gold=vec3(1.,.80,.20);float pulse=exp(-pow((fract((at-k)*total/(edge*14.)+t*.22)-.5)*9.,2.));
vec3 c=mix(vec3(1.),gold+vec3(.3,.25,.3)*pulse,dn);float a=mix(core*dash*.9,max(core,glow*.55),dn)*alpha*exp(-pow(far_/(haze*1.5),2.));gl_FragColor=vec4(c*a,a*mix(1.,.72+.28*core,dn));}`

export const BEAM_VERTEX = `attribute vec2 a;uniform mat4 m;uniform vec3 base,right;uniform vec2 beam;varying vec2 v;void main(){v=a;vec3 p=base+right*a.x*beam.x+vec3(0.,(a.y*.5+.5)*beam.y,0.);gl_Position=m*vec4(p,1.);}`
export const BEAM_FRAGMENT = `precision highp float;varying vec2 v;uniform float t,show;void main(){float x=abs(v.x),y=v.y*.5+.5;float c=exp(-x*x*90.)*1.2+exp(-x*x*9.)*.38;c*=pow(1.-y,1.4)*(1.+.12*sin(y*40.-t*5.))*(1.-smoothstep(.8,1.,x));vec3 k=mix(vec3(1.,.95,.75),vec3(1.,.70,.18),smoothstep(0.,.35,x));gl_FragColor=vec4(k*c*show,0.);}`

export const GLOBE_VERTEX = `attribute vec2 a;uniform mat4 m;varying vec3 n;void main(){float lo=a.x*6.2831853,la=(a.y-.5)*3.14159265;n=vec3(cos(la)*sin(lo),sin(la),cos(la)*cos(lo));gl_Position=m*vec4(n,1.);}`
export const GLOBE_FRAGMENT = `precision highp float;varying vec3 n;uniform sampler2D map;uniform vec3 eye;uniform float t;${NOISE}
void main(){vec3 N=normalize(n),V=normalize(eye-N),L=normalize(eye*.75+vec3(eye.z,1.1,-eye.x)*1.1);float lo=atan(N.x,N.z);vec2 u=vec2(lo/6.2831853+.5,.5-asin(clamp(N.y,-1.,1.))/3.14159265);
vec3 c=texture2D(map,u).rgb;float g=dot(c,vec3(.3,.59,.11)),sea=smoothstep(.0,.07,c.b-c.r)*(1.-smoothstep(.16,.26,g));c=pow(c,vec3(.78))*1.12;c=mix(c,c*vec3(.55,.95,1.25)+vec3(.0,.03,.07),sea);
float hx=dot(texture2D(map,u+vec2(.0009,0.)).rgb-texture2D(map,u-vec2(.0009,0.)).rgb,vec3(.33));c*=1.+hx*1.3*(1.-sea);
float l=dot(N,L),day=smoothstep(-.18,.55,l);c*=mix(vec3(.05,.06,.16),vec3(1.12,1.03,.93),day);c+=vec3(1.,.82,.55)*pow(max(dot(reflect(-L,N),V),0.),40.)*.5*sea;
vec2 q=vec2(N.x*2.6+N.z*1.7+t*.006,N.y*4.6+N.z*2.1-N.x*.9);float cl=smoothstep(.52,.85,fbm(q*2.+fbm(q*3.)*1.3))*(.30+.70*day);c=mix(c,vec3(1.)*(.12+.95*day),cl*.42);
float r=pow(1.-max(dot(N,V),0.),2.6);c+=mix(vec3(.25,.45,1.),vec3(1.,.62,.40),smoothstep(.6,.0,l))*r*(.25+.85*day);gl_FragColor=vec4(c,1.);}`
export const SPACE_FRAGMENT = `precision highp float;varying vec2 v;uniform vec3 right,up,forward,lens,eye;uniform float t;${NOISE}
void main(){vec3 d=normalize(forward+right*v.x*lens.x*lens.y+up*(v.y-lens.z)*lens.x);float b=-dot(eye,d);vec3 near_=eye+d*b;float r=length(near_);
vec3 c=mix(vec3(.085,.043,.135),vec3(.035,.02,.08),smoothstep(-.6,.8,d.y));vec2 q=vec2(atan(d.x,d.z)*70.,d.y*70.);vec2 i=floor(q);float s=hash(i),o=length(fract(q)-.5-.6*(vec2(hash(i+3.),hash(i+9.))-.5));c+=vec3(1.,.95,.9)*step(.93,s)*smoothstep(.09,.0,o)*(.35+.5*sin(t*1.3+s*90.)*sin(t*.7+s*40.)+.2);
vec3 L=normalize(eye*.75+vec3(eye.z,1.1,-eye.x)*1.1);float g=exp(-max(r-1.,0.)*9.)*(.30+.70*smoothstep(-.4,.7,dot(normalize(near_),L)));c+=vec3(.30,.52,1.)*g*.9+vec3(1.,.55,.4)*exp(-max(r-1.,0.)*26.)*.25;gl_FragColor=vec4(c,1.);}`
export const ARC_VERTEX = `attribute vec3 p,q;attribute vec2 s;uniform mat4 m;uniform vec2 screen;uniform float wide;varying float k,e;void main(){vec4 A=m*vec4(p,1.),B=m*vec4(q,1.);vec2 d=normalize((B.xy/B.w-A.xy/A.w)*screen+vec2(1e-5,0.)),n=vec2(-d.y,d.x)*s.y;A.xy+=(n+d*.4)*wide/screen*A.w;gl_Position=A;k=s.x;e=s.y;}`
export const ARC_FRAGMENT = `precision highp float;varying float k,e;uniform float t,on;void main(){float x=abs(e),a=mix((1.-smoothstep(.4,1.,x))*.75,max(1.-smoothstep(.3,.42,x),(1.-x)*(1.-x)*.7),on);vec3 c=mix(vec3(1.,.93,.85),vec3(1.,.80,.20)+vec3(.4)*exp(-pow((fract(k-t*.4)-.5)*8.,2.)),on);gl_FragColor=vec4(c*a,a*.8);}`
