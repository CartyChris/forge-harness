/* 73-shaders — 16 raw-WebGL fragment-shader wallpapers. No libraries, no textures: one fullscreen triangle + one program per scene.
   Engine: adaptive resolution (EMA frame time), fps cap, pause when hidden, calm + half fps while typing, reduced-motion = one still frame,
   context-loss → CSS still. Thumbs share ONE offscreen GL context, freed after 5 s idle. Agent hooks drive uEnergy/uMood; taps drive uRip. Service: forge.shaders { probe, compileErrors, stats, sampleLive, ids }. */
const SH_HEAD = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n'
  + 'uniform vec2 uRes; uniform float uTime; uniform vec2 uMouse; uniform vec3 uAcc; uniform vec3 uVio; uniform vec3 uBg; uniform float uCalm; uniform float uGrain; uniform float uGlow; uniform float uEnergy; uniform vec3 uMood; uniform vec4 uRip[4];\n'
  + 'float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}\n'
  + 'float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1.,0.)),f.x),mix(h21(i+vec2(0.,1.)),h21(i+vec2(1.,1.)),f.x),f.y);}\n'
  + 'float fbm(vec2 p){float a=.5,s=0.;mat2 m=mat2(1.6,1.2,-1.2,1.6);for(int i=0;i<5;i++){s+=a*vn(p);p=m*p;a*=.5;}return s;}\n'
  + 'float n3(vec3 p){float i=floor(p.z),f=fract(p.z);f=f*f*(3.-2.*f);return mix(vn(p.xy+i*17.3),vn(p.xy+(i+1.)*17.3),f);}\n'
  + 'vec3 stars(vec2 p,float d){vec2 g=floor(p*d),f=fract(p*d)-.5;float r=h21(g);vec2 o=(vec2(h21(g+7.1),h21(g+3.7))-.5)*.6;float s=smoothstep(.09,0.,length(f-o))*step(.88,r);return vec3(.9,.95,1.)*s*(.55+.45*sin(uTime*2.+r*60.));}\n';
const SH_FOOT = '\nvec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}\n'
  + 'float b2(vec2 a){a=floor(a);return fract(a.x*.5+a.y*a.y*.75);}\n'
  + 'void main(){vec2 uv=gl_FragCoord.xy/uRes;vec2 p=(gl_FragCoord.xy-.5*uRes)/uRes.y;float rl=0.;for(int i=0;i<4;i++){vec4 k=uRip[i];if(k.w>0.){vec2 d=p-k.xy;float r=length(d),x=r-k.z*.55;float w=exp(-x*x*260.)*k.w*exp(-k.z*1.6);p+=d/(r+.02)*w*.035;rl+=w;}}'
  + 'uv=p*uRes.y/uRes+.5;vec3 c=max(scene(p,uv),0.);uv=gl_FragCoord.xy/uRes;c+=mix(uAcc,vec3(1.),.4)*rl*.05;'
  + 'float ml=dot(c,vec3(.333));c=mix(c,c*.55+uMood*(ml*1.25+.035),uEnergy*.42)*(1.+.22*uEnergy);'
  + 'c+=c*c*.35*uGlow;c=aces(c*1.15);c=pow(c,vec3(1./2.2));float L=dot(c,vec3(.2126,.7152,.0722));c=mix(vec3(L),c,1.25);c=clamp(c,0.,1.);c=mix(c,c*c*(3.-2.*c),.35);vec2 v=uv-.5;c*=1.-.6*dot(v,v);'
  + 'c+=(h21(gl_FragCoord.xy+fract(uTime*7.)*131.)-.5)*uGrain*(1.-.5*uCalm);vec2 fc=gl_FragCoord.xy;c+=(b2(fc*.25)*.0625+b2(fc*.5)*.25+b2(fc)-.65)/255.;gl_FragColor=vec4(c,1.);}\n';

const SH_SCENES = {
  aurora: { label: 'Aurora (GPU)', cat: 'gpu', fb: 'aurora', still: 'linear-gradient(180deg,#020814,#06303a 45%,#0a1a2a 55%,#03070c)', glsl: `
vec3 sky(vec2 q){float hz=-.18;vec3 c=uBg*.25+vec3(.005,.012,.03)+vec3(.0,.02,.05)*(1.-q.y);
 c+=stars(q+uMouse*.02,70.)*smoothstep(hz,hz+.25,q.y);vec3 a=vec3(0.);
 for(int i=0;i<9;i++){float fi=float(i);float yb=hz+.14+fi*.028+.16*fbm(vec2(q.x*1.3+fi*.37-uTime*.04+uMouse.x*.15,fi*.21+uTime*.02));
  float d=q.y-yb;float w=smoothstep(-.01,.012,d)*exp(-max(d,0.)*(7.+fi))*(.55+.45*sin(q.x*9.+fi*1.3+uTime*.3));
  a+=mix(uAcc,uVio,fi/8.)*w*.16;}
 return c+a*(1.-.3*uCalm);}
vec3 scene(vec2 p,vec2 uv){float hz=-.18;if(p.y>hz)return sky(p);
 float rip=fbm(vec2(p.x*4.,p.y*40.+uTime*.2))-.5;vec2 q=vec2(p.x+rip*.02,2.*hz-p.y+rip*.015);
 vec3 r=sky(q)*.55;r+=vec3(.02,.035,.05)*vn(p*vec2(30.,90.))*smoothstep(hz,hz-.4,p.y);return r;}` },
  nebula: { label: 'Nebula (GPU)', cat: 'gpu', fb: 'warp', still: 'radial-gradient(circle at 40% 45%,#5a2a7a,#1a0f3a 45%,#04040c)', glsl: `
vec3 scene(vec2 p,vec2 uv){float t=uTime*.015;vec2 q=p*1.3+uMouse*.08;
 float d=fbm(q*1.4+vec2(t,-t));float e=fbm(q*2.6+d*2.2+vec2(-t,t*.5));float g=fbm(q*5.+e*1.5);
 vec3 c=uBg*.15+vec3(.006,.004,.015);c+=mix(uVio,uAcc,e)*pow(d,2.6)*2.4;c+=uAcc*pow(e*g,3.)*2.;c+=vec3(1.,.85,.7)*pow(g*d,6.)*6.;
 c*=.4+.8*smoothstep(.2,.8,fbm(q*.8-t));c+=stars(p+uMouse*.03,45.)*.8+stars(p*1.7+uMouse*.11,70.)*.6;return c;}` },
  chrome: { label: 'Liquid chrome (GPU)', cat: 'gpu', fb: 'orbs', still: 'radial-gradient(circle at 45% 40%,#e8eef8,#7a8aa8 25%,#1a2236 55%,#05070c)', glsl: `
float sm(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
float map(vec2 p){float d=length(p-uMouse*vec2(.75,.45))-.16;
 for(int i=0;i<5;i++){float fi=float(i);vec2 c=vec2(.55*sin(uTime*.31+fi*1.7),.33*cos(uTime*.27+fi*2.3));d=sm(d,length(p-c)-.09-.025*fi,.22);}return d;}
vec3 scene(vec2 p,vec2 uv){float d=map(p);vec2 e=vec2(.003,0.);vec2 g=vec2(map(p+e.xy)-map(p-e.xy),map(p+e.yx)-map(p-e.yx))/.006;
 vec3 n=normalize(vec3(g,max(-d*9.,.04)));vec3 r=reflect(vec3(0.,0.,-1.),n);
 vec3 env=mix(uBg*.3+.03,uAcc*.9,smoothstep(-.3,.7,r.y));env+=uVio*smoothstep(.2,1.,-r.x)*.7;env+=vec3(1.3)*smoothstep(.03,0.,abs(r.y-.15))*.8;env+=vec3(2.)*pow(max(dot(r,normalize(vec3(.4,.6,.7))),0.),40.);
 vec3 bg=uBg*.3+.015+uAcc*.12*exp(-max(d,0.)*9.);return mix(bg,env,smoothstep(.004,-.004,d));}` },
  synth: { label: 'Synthwave (GPU)', cat: 'gpu', fb: 'grid', still: 'linear-gradient(180deg,#12002a,#5a1060 46%,#ff7a3a 50%,#14002a 52%,#050010)', glsl: `
vec3 scene(vec2 p,vec2 uv){p.x+=uMouse.x*.06;float hz=-.04;vec3 c;
 if(p.y>hz){c=mix(uVio*.55+vec3(.15,0.,.1),vec3(.02,0.,.06),clamp((p.y-hz)*2.2,0.,1.));c+=stars(p,60.)*smoothstep(.1,.4,p.y);
  vec2 sp=p-vec2(0.,.17);float r=length(sp);float sun=smoothstep(.27,.265,r);
  float band=step(.0,fract(sp.y*16.-uTime*.25)-clamp(-sp.y*3.2,0.,1.));sun*=sp.y>0.?1.:band;
  c+=mix(vec3(1.,.85,.35),uAcc*1.4+vec3(.4,0.,.2),clamp(.5-sp.y*2.,0.,1.))*sun*1.6;c+=uVio*.35*exp(-r*4.5)+vec3(1.,.4,.6)*.12*exp(-r*2.);
  float m=hz+.035+.09*fbm(vec2(p.x*2.5+3.,1.))*smoothstep(0.,.6,abs(p.x));
  if(p.y<m)c=vec3(.03,0.,.05)+uVio*.12*(m-p.y)*8.;c+=uAcc*smoothstep(.006,0.,abs(p.y-m))*.7;}
 else{float dz=hz-p.y;float z=.22/(dz+.002);vec2 gr=vec2(p.x*z,z+uTime*1.2);vec2 f=abs(fract(gr)-.5);
  float w=.04+.02*z*.1;float l=max(smoothstep(.5-w,.5,f.x),smoothstep(.5-w*1.5,.5,f.y))*exp(-z*.05);
  c=vec3(.02,0.,.04)+uAcc*l*1.3+uVio*.5*exp(-dz*10.)+vec3(1.,.5,.3)*.1*exp(-dz*30.)*exp(-abs(p.x)*4.);}
 return c;}` },
  ocean: { label: 'Ocean dusk (GPU)', cat: 'gpu', fb: 'aurora', still: 'linear-gradient(180deg,#1a1440,#c25a3a 48%,#2a1a30 52%,#050a14)', glsl: `
float sea(vec2 p){float h=0.,a=.32,f=.55;mat2 m=mat2(.8,.6,-.6,.8);for(int i=0;i<5;i++){h+=a*sin(p.x*f+uTime*(.9+.2*float(i)))*sin(p.y*f*.8+uTime*.6);p=m*p;f*=1.85;a*=.45;}return h;}
vec3 skyc(vec3 rd,vec3 sd){float s=max(dot(rd,sd),0.);vec3 c=mix(uVio*.35+vec3(.45,.18,.1),vec3(.03,.03,.09)+uBg*.2,clamp(rd.y*3.5,0.,1.));
 return c+vec3(1.,.55,.25)*pow(s,6.)*.5+vec3(1.,.8,.5)*pow(s,500.)*4.;}
vec3 scene(vec2 p,vec2 uv){vec3 ro=vec3(0.,1.4,uTime*.6);vec3 rd=normalize(vec3(p.x+uMouse.x*.12,p.y-.12+uMouse.y*.05,1.));vec3 sd=normalize(vec3(0.,.07,1.));
 if(rd.y>-.003)return skyc(rd,sd);float t=(ro.y-.4)/-rd.y*.6;float d=0.;
 for(int i=0;i<48;i++){vec3 q=ro+rd*t;d=q.y-sea(q.xz);if(abs(d)<.002*t||t>80.)break;t+=d*.7;}
 vec3 q=ro+rd*t;vec2 e=vec2(.05,0.);vec3 n=normalize(vec3(sea(q.xz-e.xy)-sea(q.xz+e.xy),2.*e.x,sea(q.xz-e.yx)-sea(q.xz+e.yx)));
 float fr=pow(1.-max(dot(n,-rd),0.),4.);vec3 rf=reflect(rd,n);rf.y=abs(rf.y);vec3 c=mix(vec3(.01,.03,.05)+uAcc*.04,skyc(rf,sd),.25+.75*fr);
 c+=vec3(1.,.7,.4)*pow(max(dot(rf,sd),0.),120.)*3.;return mix(c,skyc(vec3(rd.x,0.,rd.z),sd),smoothstep(10.,70.,t));}` },
  tunnel: { label: 'Plasma tunnel (GPU)', cat: 'gpu', fb: 'warp', still: 'radial-gradient(circle,#fff 0,#7a5cff 6%,#2a1060 22%,#0a2a55 48%,#03020a 78%)', glsl: `
vec3 scene(vec2 p,vec2 uv){vec2 q=p-uMouse*.18;float r=length(q)+.001;float a=atan(q.y,q.x);float z=.42/r+uTime*.75;
 vec2 ring=vec2(cos(a),sin(a));float w=fbm(ring*1.7+vec2(z*.55,z*.23));
 float bands=.5+.5*sin(z*9.+w*5.);float ribs=pow(.5+.5*sin(a*6.+z*1.3),8.);
 vec3 c=mix(uVio,uAcc,bands)*(.18+1.1*w*w)+uAcc*ribs*.55;
 float depth=smoothstep(.02,.85,r);c*=.25+depth*1.25;
 float id=floor((a+3.14159265)*19.0986);float sp=pow(fract(z*.35+h21(vec2(id,1.))),26.)*step(.82,h21(vec2(id,5.)));
 c+=mix(uAcc,vec3(1.),.6)*sp*depth*2.;c+=mix(uAcc,vec3(1.),.5)*.022/(r*r+.012);return c*(1.-.35*uCalm);}` },
  crystal: { label: 'Voronoi crystal (GPU)', cat: 'gpu', fb: 'constellation', still: 'linear-gradient(135deg,#0a1a2a,#2a5a8a 40%,#6a3aa8 70%,#0a0a1a)', glsl: `
vec2 vor(vec2 x){vec2 n=floor(x),f=fract(x);float a=8.,b=8.;vec2 id=vec2(0.);
 for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 g=vec2(float(i),float(j));vec2 o=vec2(h21(n+g),h21(n+g+19.3));o=.5+.45*sin(uTime*.35+6.2831*o);vec2 r=g+o-f;float d=dot(r,r);
  if(d<a){b=a;a=d;id=n+g;}else if(d<b)b=d;}return vec2(sqrt(b)-sqrt(a),h21(id));}
vec3 scene(vec2 p,vec2 uv){vec2 q=p*3.6+uMouse*.25;vec2 vr=vor(q*1.004+.01),vg=vor(q),vb=vor(q*.996-.01);
 vec3 edge=vec3(exp(-vr.x*28.),exp(-vg.x*28.),exp(-vb.x*28.));vec3 tint=mix(uAcc,uVio,vg.y);
 float ca=pow(abs(sin(fbm(q*1.3+uTime*.12+vg.y*4.)*9.)),6.);
 vec3 c=uBg*.2+tint*(.12+.25*vg.y)+tint*ca*.55*(1.-edge.g)+edge*1.3*(.7+.3*sin(uTime*1.3+vg.y*30.));return c;}` },
  blackhole: { label: 'Black hole (GPU)', cat: 'gpu', fb: 'warp', still: 'radial-gradient(ellipse at 50% 50%,#000 0 9%,#ffb46a 10%,#a8401a 16%,#1a0a1a 30%,#020206 70%)', glsl: `
vec3 scene(vec2 p,vec2 uv){vec2 q=p-uMouse*.08;float r=max(length(q),.001);float rs=.11;
 vec2 bp=q*(1.-rs*rs*2.2/(r*r));vec3 bg=stars(bp*1.2,55.)+mix(uVio,uAcc,fbm(bp*2.))*pow(fbm(bp*1.6+3.),3.)*.7+uBg*.1;
 vec3 c=bg+vec3(1.,.8,.55)*exp(-abs(r-rs*1.5)*90.)*.9;
 vec2 hp=vec2(q.x,(q.y-rs*.3)/.55);float hr=length(hp);c+=mix(uAcc,vec3(1.,.7,.4),.5)*smoothstep(rs*1.2,rs*1.6,hr)*smoothstep(rs*3.2,rs*1.7,hr)*step(0.,q.y)*.6;
 c*=smoothstep(rs,rs*1.06,r);
 vec2 dp=vec2(q.x,q.y/.22);float dr=length(dp);float an=atan(dp.y,dp.x)-uTime*.5/max(dr*6.,.3);
 float dd=smoothstep(rs*1.4,rs*2.,dr)*smoothstep(rs*5.,rs*2.,dr)*(.45+.55*fbm(vec2(cos(an),sin(an))*2.5+dr*14.));dd*=1.+.7*(dp.x/max(dr,.001));
 if(q.y<0.||r>rs*1.08)c+=mix(uAcc*1.2,vec3(1.,.85,.6),clamp(dd,0.,1.))*dd*1.8;return c;}` },
  ink: { label: 'Ink smoke (GPU, calm)', cat: 'calm', fb: 'orbs', still: 'radial-gradient(circle at 35% 40%,#3a2a5a,#141024 50%,#05050a)', glsl: `
vec3 scene(vec2 p,vec2 uv){float t=uTime*.025;vec2 q=p*1.1+uMouse*.04;
 vec2 a=vec2(fbm(q+vec2(t,0.)),fbm(q+vec2(5.2,1.3)-t));vec2 b=vec2(fbm(q+2.8*a+vec2(1.7,9.2)+t*.5),fbm(q+2.8*a+vec2(8.3,2.8)));float f=fbm(q+3.*b);
 vec3 c=mix(uBg*.5+.015,uVio*.55,clamp(f*f*2.2,0.,1.));c=mix(c,uAcc*.75,clamp(length(b)*.6-.35,0.,1.)*f);c*=.55+.6*f;return c;}` },
  lattice: { label: 'Gyroid lattice (GPU)', cat: 'gpu', fb: 'constellation', still: 'radial-gradient(circle,#123a5a,#0a1626 45%,#020408)', glsl: `
vec2 path(float z){return vec2(sin(z*.18)*.8,cos(z*.14)*.8);}
float map(vec3 p){vec3 g3=p*2.2;float g=(abs(dot(sin(g3),cos(g3.yzx)))-.09)*.28;float tun=.42-length(p.xy-path(p.z));return max(g,tun);}
vec3 scene(vec2 p,vec2 uv){float T=uTime*.55;float zc=T*1.6;vec3 ro=vec3(path(zc),zc);vec3 fw=normalize(vec3(path(zc+1.)-path(zc),1.));vec3 rt=normalize(cross(vec3(0.,1.,0.),fw)),up=cross(fw,rt);
 vec2 pp=p+uMouse*.3;float cr=cos(T*.12),sr=sin(T*.12);pp=mat2(cr,-sr,sr,cr)*pp;vec3 rd=normalize(fw*1.25+rt*pp.x+up*pp.y);
 float t=0.,g=0.,d=1.;for(int i=0;i<56;i++){vec3 q=ro+rd*t;d=map(q);g+=exp(-abs(d)*38.)*.018;if(d<.0015||t>13.)break;t+=d*.85;}
 vec3 q=ro+rd*t;vec2 e=vec2(.003,0.);vec3 n=normalize(vec3(map(q+e.xyy)-map(q-e.xyy),map(q+e.yxy)-map(q-e.yxy),map(q+e.yyx)-map(q-e.yyx)));
 float hit=step(t,13.);float dif=clamp(dot(n,normalize(vec3(.4,.7,-.6))),0.,1.);float fr=pow(1.-abs(dot(n,rd)),3.);
 vec3 base=mix(uVio,uAcc,.5+.5*sin(q.z*.35+T*.3));float lines=smoothstep(.035,0.,abs(fract(q.z*.22-T*.35)-.5))*(.4+.6*fr);
 vec3 c=hit*(base*(.02+.32*dif)+uAcc*fr*1.1+mix(uAcc,vec3(1.),.35)*lines*1.4)+base*g*.9;
 float fog=1.-exp(-t*.28);return mix(c,uBg*.35,fog)*(1.-.3*uCalm);}` },
  galaxy: { label: 'Spiral galaxy (GPU)', cat: 'gpu', fb: 'warp', still: 'radial-gradient(ellipse 70% 40% at 50% 50%,#fff0d0,#c08a6a 10%,#4a3a8a 32%,#0c0a24 62%,#020208)', glsl: `
vec3 scene(vec2 p,vec2 uv){vec3 c=stars(p+uMouse*.02,50.)*.7+stars(p*1.6+uMouse*.06,75.)*.5+uBg*.06+vec3(.003,.004,.012);
 vec2 q=p-uMouse*.05;q=mat2(.92,-.39,.39,.92)*q;q.y/=.46+.06*uMouse.y;float r=length(q)+.001;float lg=log(r+.03);float th=lg*2.7-uTime*.05;
 vec2 w=mat2(cos(th),-sin(th),sin(th),cos(th))*q;float a=atan(w.y,w.x);float n=fbm(w*7.+3.),m=fbm(w*19.);
 float arm=pow(.5+.5*cos(a*2.+(n-.5)*2.2),2.2);float disc=exp(-r*3.4)*smoothstep(1.15,.35,r);
 float dust=smoothstep(.42,.7,fbm(w*11.+9.))*pow(.5+.5*cos(a*2.+.9),2.)*smoothstep(.06,.2,r);
 vec3 tint=mix(vec3(1.,.78,.5),mix(uVio,uAcc,n)*1.3+.12,smoothstep(.03,.42,r));
 c+=tint*disc*(.12+2.6*arm*(.35+n*m*2.));c+=vec3(1.,.35,.5)*pow(m,5.)*arm*disc*9.;c+=stars(w,46.)*arm*disc*(5.+6.*uEnergy);
 c*=1.-.82*dust*smoothstep(1.,.3,r);c+=vec3(1.,.86,.62)*(exp(-r*r*95.)*1.7+exp(-r*11.)*.55)*(1.+.5*uEnergy);return c;}` },
  rain: { label: 'Rain on glass (GPU)', cat: 'gpu', fb: 'orbs', still: 'radial-gradient(circle at 25% 65%,#c8783a 0,transparent 14%),radial-gradient(circle at 70% 60%,#3a7ac8 0,transparent 16%),linear-gradient(180deg,#060a18,#1c1830 60%,#07080f)', glsl: `
vec3 city(vec2 p){vec3 c=mix(vec3(.045,.028,.045),vec3(.005,.01,.028),smoothstep(-.4,.38,p.y));c+=vec3(.5,.22,.08)*exp(-abs(p.y+.12)*9.)*.13;
 for(int l=0;l<4;l++){float fl=float(l);float s=2.6+fl*1.9;vec2 q=p*s+vec2(fl*3.7+uMouse.x*(.5-.1*fl),fl*1.9);vec2 id=floor(q),f=fract(q)-.5;float r=h21(id+fl*13.),r2=h21(id+fl*7.+3.);
  vec2 o=(vec2(h21(id+3.1),h21(id+8.3))-.5)*.36;float d=length(f-o);float R=.13+.17*r2;float disc=smoothstep(R,R-.045,d)*(.5+.5*smoothstep(R*.45,R,d));
  float sk=.22*h21(vec2(floor(q.x),fl+2.))-.02;float on=step(.4,r)*smoothstep(sk+.05,sk-.12,p.y);vec3 h=r>.9?vec3(1.,.13,.08):r>.8?uAcc:r>.72?uVio:mix(vec3(1.,.42,.1),vec3(1.,.8,.5),r2);
  c+=h*disc*on*(.5-.07*fl)*(.35+.65*r2)*(.9+.1*sin(uTime*(.5+r)+r*40.));}return c;}
vec3 blur(vec2 p){float g=vn(p*3.5+2.);return mix(vec3(.012,.02,.045),mix(vec3(.75,.33,.1),mix(uAcc,uVio,g)*.6,smoothstep(.45,.75,vn(p*2.3+9.))),smoothstep(.2,-.3,p.y)*(.25+.75*g));}
vec4 drops(vec2 p,float s,float v){vec2 q=p*vec2(s*2.,s);float cx=floor(q.x);q.y+=uTime*v*(.6+h21(vec2(cx,1.)))+h21(vec2(cx,4.))*9.;vec2 id=floor(q),f=fract(q)-.5;float r=h21(id);float on=step(.55,r);
 float wob=(r-.77)*.9+.05*sin(q.y*5.+r*6.);vec2 d=vec2((f.x-wob)*.5,f.y+.22);d.y*=d.y>0.?.62:1.;float R=.055+.035*h21(id+2.);float l=length(d)/R;float m=smoothstep(1.,.8,l)*on;
 float tr=smoothstep(.022,.0,abs(d.x))*smoothstep(0.,.08,d.y)*smoothstep(.42,.05,d.y)*on;return vec4(d/R*m,m,tr);}
vec3 scene(vec2 p,vec2 uv){vec4 a=drops(p,2.4,.2+.3*uEnergy),b=drops(p+3.3,4.6,.11+.2*uEnergy);vec2 g=p*24.;vec2 id=floor(g),f=fract(g)-.5;float r=h21(id);vec2 o=(f-(vec2(r,h21(id+5.))-.5)*.5)/(.07+.13*h21(id+9.));
 float tiny=smoothstep(1.,.75,length(o))*step(.6,r)*smoothstep(0.,.5,sin(uTime*.2+r*40.));vec4 D=a.z>.01?a:b.z>.01?b:vec4(o*tiny,tiny,0.);float m=D.z,trail=max(a.w,b.w);
 vec3 c=city(p)*(.8+.2*fbm(p*3.));c=mix(c,blur(p)*1.25+c*.35,trail*.6);vec2 n=D.xy;float rr=dot(n,n);
 vec3 rf=blur(p-n*.34)*1.5+vec3(.01,.015,.03);rf*=1.-.75*smoothstep(.45,1.,rr);rf+=vec3(.9,.95,1.)*smoothstep(.3,.0,length(n-vec2(-.3,.42)))*.55;rf+=vec3(1.,.6,.3)*smoothstep(-.35,-.95,n.y)*.35;return mix(c,rf,m*.95);}` },
  clouds: { label: 'Sunrise clouds (GPU)', cat: 'gpu', fb: 'aurora', still: 'linear-gradient(180deg,#27406e,#c98a8a 42%,#ffc27a 54%,#8a5a78 72%,#2a2444)', glsl: `
float ctop(vec2 x){return -.35+1.15*smoothstep(.3,.9,vn(x*.42+3.));}
float den(vec3 q,float top){float n=n3(q*1.25)*.54+n3(q*2.7+4.)*.29+n3(q*6.)*.17;return clamp((n-.3-smoothstep(top-1.1,top+.3,q.y)*.42)*3.,0.,1.)*smoothstep(top+.38,top+.05,q.y);}
vec3 scene(vec2 p,vec2 uv){vec3 rd=normalize(vec3(p.x+uMouse.x*.1,p.y-.12+uMouse.y*.05,1.1));vec3 sd=normalize(vec3(.3,.13,1.));float s=max(dot(rd,sd),0.);
 vec3 sky=mix(vec3(.36,.13,.085),vec3(.022,.05,.15)+uVio*.05,smoothstep(-.04,.42,rd.y));sky+=vec3(.75,.32,.1)*pow(s,14.)*.42+vec3(1.,.75,.45)*pow(s,1600.)*4.;
 vec3 ro=vec3(uTime*.07,1.2,uTime*.24);float T=1.;vec3 c=vec3(0.);float j=fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));float t=.7;
 for(int i=0;i<50;i++){float st=.07+t*.045;vec3 q=ro+rd*(t+st*j);if(q.y<1.2){float top=ctop(q.xz);float d=den(q,top);if(d>.01){float sh=den(q+sd*.3+vec3(0.,.12,0.),top);
   float l=clamp(smoothstep(top-.8,top+.2,q.y)*1.25-sh*.8+.1,0.,1.);vec3 k=mix(vec3(.03,.028,.085)+uVio*.035,vec3(.56,.215,.135),l*l);k+=vec3(.8,.34,.12)*pow(s,16.)*(1.-d)*.3;
   k=mix(k,sky,1.-exp(-t*t*.011));float a=1.-exp(-d*st*9.);c+=k*a*T;T*=1.-a;if(T<.03)break;}}t+=st;}
 return c+sky*T;}` },
  deepsea: { label: 'Bioluminescent sea (GPU)', cat: 'gpu', fb: 'orbs', still: 'radial-gradient(circle at 35% 45%,#2ad0d8 0,transparent 12%),radial-gradient(circle at 70% 60%,#7a5cff 0,transparent 12%),linear-gradient(180deg,#0a3a55,#03101f 60%,#01040a)', glsl: `
vec3 scene(vec2 p,vec2 uv){vec3 c=mix(vec3(.002,.008,.02),vec3(.01,.09,.14),smoothstep(-.5,.7,p.y));
 float ry=p.x*3.+p.y*.9;c+=vec3(.05,.22,.27)*pow(fbm(vec2(ry+uTime*.05,uTime*.07)),3.)*smoothstep(-.45,.5,p.y)*1.6;
 for(int i=0;i<7;i++){float fi=float(i);float z=.45+.13*fi;float ph=uTime*(.5+.06*fi)+fi*2.1;float pu=sin(ph*1.6);
  vec2 o=vec2(.75*sin(fi*2.4+uTime*.035),mod(fi*.29+uTime*.022+.02*pu,1.5)-.75)+uMouse*.06*z;vec2 q=(p-o)/(.13*z);q.x+=.12*sin(ph*.5);
  vec2 b=q*vec2(1.-.12*pu,1.1+.12*pu);float r=length(b);float dome=smoothstep(1.,.9,r)*smoothstep(-.22,-.05,b.y+.06*cos(b.x*14.));
  float rim=smoothstep(.55,.98,r)*dome;float ribs=.6+.4*cos(atan(b.x,b.y+.3)*16.);vec3 h=mix(uAcc,uVio,fract(fi*.37))*1.1+.06;
  float ty=clamp(-b.y/3.4,0.,1.);float sw=.16*sin(b.y*2.6+ph*1.5)*ty*2.;float tx=(b.x-sw)/(1.-.35*ty);float ten=pow(.5+.5*cos(tx*15.),10.)*smoothstep(.85,.6,abs(tx))*step(b.y,-.05)*(1.-ty)*(1.-ty);
  float k=(.45+.5*z)*(1.+.9*uEnergy);c+=h*(dome*.2*ribs+rim*.85+ten*.5+exp(-r*1.5)*.16)*k;c+=vec3(1.,.95,.9)*exp(-dot(b-vec2(0.,.25),b-vec2(0.,.25))*14.)*.4*k;}
 for(int l=0;l<2;l++){float fl=float(l);vec2 g=p*(13.+8.*fl)+vec2(sin(uTime*.1+fl),-uTime*.12);vec2 id=floor(g);float r=h21(id+fl);vec2 f=fract(g)-.5-(vec2(r,h21(id+4.))-.5)*.7;c+=mix(uAcc,vec3(.5,1.,.9),.5)*exp(-dot(f,f)*220.)*step(.6,r)*(.5+.5*sin(uTime+r*50.));}
 return c;}` },
  ice: { label: 'Ice cavern (GPU)', cat: 'gpu', fb: 'constellation', still: 'radial-gradient(circle at 50% 50%,#e8fbff 0,#7accea 12%,#1f6a9a 38%,#0a2a4a 65%,#020812)', glsl: `
vec2 pth(float z){return vec2(sin(z*.21)*.9,cos(z*.17)*.6);}
float ic(vec3 q){vec2 d=q.xy-pth(q.z);float n=n3(q*1.3)*.75+abs(n3(q*2.9)-.5)*.5;return (1.25-length(d*vec2(.85,1.1))-n*.75)*.55;}
vec3 scene(vec2 p,vec2 uv){float zc=uTime*.45;vec3 ro=vec3(pth(zc),zc);vec3 fw=normalize(vec3(pth(zc+1.4)-pth(zc),1.4));vec3 rt=normalize(cross(vec3(0.,1.,0.),fw)),up=cross(fw,rt);vec2 pp=p+uMouse*.2;
 vec3 rd=normalize(fw*.95+rt*pp.x+up*pp.y);float t=.05,g=0.;for(int i=0;i<44;i++){float d=ic(ro+rd*t);g+=exp(-abs(d)*9.)*.012;if(d<.004||t>11.)break;t+=d*.9;}
 vec3 q=ro+rd*t;vec2 e=vec2(.02,0.);vec3 n=normalize(vec3(ic(q+e.xyy)-ic(q-e.xyy),ic(q+e.yxy)-ic(q-e.yxy),ic(q+e.yyx)-ic(q-e.yyx)));
 float dif=clamp(dot(n,normalize(vec3(.2,.7,.55))),0.,1.),bk=clamp(dot(n,fw),0.,1.),fr=pow(1.-clamp(-dot(n,rd),0.,1.),3.);float vein=pow(1.-abs(n3(q*3.4+7.)*2.-1.),9.);
 vec3 deep=mix(vec3(.01,.09,.2),uAcc*.35,.3);vec3 c=deep*(.5+dif)+vec3(.25,.62,.82)*(dif*dif*.4+bk*.45)+vec3(.75,.95,1.)*(fr*.45+vein*.22*(1.+2.*uEnergy));
 c+=vec3(1.)*pow(max(dot(reflect(rd,n),normalize(vec3(.2,.5,.8))),0.),40.)*.8;return mix(c,vec3(.6,.88,1.)*.95,1.-exp(-t*t*.022))+g*vec3(.1,.35,.5);}` },
  topo: { label: 'Living topography (GPU)', cat: 'gpu', fb: 'grid', still: 'repeating-radial-gradient(ellipse at 40% 70%,#1a6a7a 0 1px,#07131e 2px 16px)', glsl: `
float hgt(vec2 q){return (vn(q*.55+uTime*.03)*.62+vn(q*1.2-uTime*.045)*.28+vn(q*2.6)*.1)*1.7;}
vec3 scene(vec2 p,vec2 uv){vec3 ro=vec3(uMouse.x*.5,2.35,uTime*.16);vec3 rd=normalize(vec3(p.x,p.y-.42+uMouse.y*.05,1.));vec3 sky=mix(uBg*.4+uVio*.16+.01,uBg*.2+.004,smoothstep(0.,.35,rd.y));
 float t=.6,d=1.;for(int i=0;i<52;i++){vec3 q=ro+rd*t;d=q.y-hgt(q.xz);if(d<.002*t||t>16.)break;t+=d*.62;}if(t>16.)return mix(mix(uBg*.4+uVio*.16+.01,mix(uVio,uAcc,.5)*.12,.35),sky+stars(p,60.)*.4,smoothstep(-.12,.1,rd.y));
 vec3 q=ro+rd*t;float h=hgt(q.xz);vec2 e=vec2(.03,0.);vec3 n=normalize(vec3(hgt(q.xz-e.xy)-hgt(q.xz+e.xy),.06,hgt(q.xz-e.yx)-hgt(q.xz+e.yx)));
 float sl=length(n.xz)/max(n.y,.2);float w=clamp(.0022*t*(sl+.25)*14./max(-rd.y,.25)*.6,.02,.4);float k=h*14.;float l=smoothstep(w*1.6,w*.4,abs(fract(k)-.5));float k5=h*2.8+.4;float L=smoothstep(w*.5,w*.12,abs(fract(k5)-.5));
 vec3 hc=mix(uVio,uAcc,smoothstep(.45,1.15,h));float dif=clamp(dot(n,normalize(vec3(-.6,.6,-.3))),0.,1.);float pd=fract(h*.8-uTime*.12)-.5;float pulse=exp(-pd*pd*90.);float far=smoothstep(4.,9.,t);l=mix(l,.3,far);L=mix(L,.12,far);
 vec3 c=hc*(.03+.17*dif*dif)+hc*l*(.45+.9*uEnergy)+mix(hc,vec3(1.),.45)*L*.75+hc*pulse*(.12+.5*uEnergy);return mix(mix(uBg*.4+uVio*.16+.01,hc*.12,.35),c,exp(-t*t*.03));}` }
};

DS.plugin({ name: 'forge.shaders', title: 'GPU shader wallpapers', version: '1.1.0', tags: ['ui', 'gpu', 'generative'],
  description: '16 raw-WebGL fragment-shader wallpapers (no libraries, no textures, one fullscreen triangle each): adaptive resolution, fps cap, pauses when hidden, calms while typing, reduced-motion still frame, context-loss → CSS still.',
  apply(ctx) {
    const root = document.documentElement;
    const sysReduced = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    const VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
    const live = new Set(); const st = { starts: 0, stops: 0, lost: 0, scale: 0, ema: 0, frames: 0, id: '' };
    let lostToast = false, cur = null;

    /* theme colours → uniforms (canvas2d parse handles any CSS colour) */
    let COL = null; const pc = document.createElement('canvas'); pc.width = pc.height = 1; const pg = pc.getContext('2d', { willReadFrequently: true });
    const parse = (s, d) => { try { pg.fillStyle = '#000'; pg.fillStyle = s || d; pg.clearRect(0, 0, 1, 1); pg.fillRect(0, 0, 1, 1); const v = pg.getImageData(0, 0, 1, 1).data; return [v[0] / 255, v[1] / 255, v[2] / 255]; } catch (e) { return [0, 0, 0]; } };
    function readCols() { const cs = getComputedStyle(root), g = k => (cs.getPropertyValue(k) || '').trim(); const acc = g('--accent') || '#4a8ac4'; COL = { acc: parse(acc), vio: parse(g('--violet') || acc), bg: parse(g('--bg') || '#000') }; return COL; }
    readCols();
    ctx.effect(() => DS.bus.on('themes:change', () => setTimeout(readCols, 30)));
    ctx.effect(() => DS.bus.on('backdrops:recolor', readCols));

    /* pointer (window, passive) → smoothed uMouse in [-1,1] */
    let tx = 0, ty = 0;
    const onP = e => { const pt = e.touches ? e.touches[0] : e; if (!pt) return; tx = (pt.clientX / innerWidth) * 2 - 1; ty = 1 - (pt.clientY / innerHeight) * 2; };
    addEventListener('pointermove', onP, { passive: true }); addEventListener('touchmove', onP, { passive: true });
    ctx.effect(() => () => { removeEventListener('pointermove', onP); removeEventListener('touchmove', onP); });
    /* agent reactivity: hooks set targets, the draw loop eases towards them (no allocation per frame) */
    const M0 = new Float32Array([.6, .7, .9]), R0 = new Float32Array(16), mood = new Float32Array(M0), rip = new Float32Array(16);
    const MOODS = { think: [.55, .3, 1], web: [.15, .5, 1], file: [.2, .9, .45], app: [1, .5, .12], error: [1, .12, .12], wait: [1, .72, .1] };
    let react = ctx.data.get('react', true) !== false, fps30 = !!ctx.data.get('fps30', false), energy = 0, pulse = 0, moodT = M0, moodId = 'neutral', moodNext = '', moodHold = 0, ripN = 0, ripAt = 0; const runs = new Set();
    const setMood = (id, p, hold) => { moodId = id; moodNext = ''; moodT = MOODS[id] || M0; moodHold = performance.now() + (hold || 0); if (p) pulse = Math.min(.45, pulse + p); };
    const thenMood = id => { if (performance.now() >= moodHold) setMood(id); else moodNext = id; };
    const tid = t => (t && t.id) || 'main';
    const toolMood = n => /^(fs|gh|ide|repo)_|file|patch|grep|glob|^(read|write|edit|list)/i.test(n) ? 'file' : /^app_|artifact|preview|genart|canvas|render_|generate_/i.test(n) ? 'app' : /web|fetch|search|http|browse|cloud_/i.test(n) ? 'web' : 'think';
    ctx.hook('run:start', d => { runs.add(tid(d && d.thread)); setMood('think', .2); }, { order: 90 });
    ctx.hook('beforeTool', d => { setMood(toolMood(String((d && d.name) || '')), .3, 1400); }, { order: 90 });
    ctx.hook('afterTool', d => { const r = d && d.result; if (r && (r.error || r.ok === false || (typeof r === 'string' && /^error\b/i.test(r)))) setMood('error', .3, 2500); thenMood(runs.size ? 'think' : 'neutral'); }, { order: 90 });
    ctx.hook('run:end', d => { runs.delete(tid(d && d.thread)); if (d && d.msg && d.msg.error) setMood('error', .3, 2500); if (!runs.size) thenMood('neutral'); }, { order: 90 });
    /* a failed tool never reaches afterTool — its part just turns 'err', so watch the newest part */
    const errSeen = new WeakSet();
    ctx.on('msg:update', d => { const ps = d && d.msg && d.msg.parts, p = ps && ps[ps.length - 1]; if (p && p.type === 'tool' && p.status === 'err' && !errSeen.has(p)) { errSeen.add(p); setMood('error', .3, 2500); thenMood(runs.size ? 'think' : 'neutral'); } });
    ctx.on('approval:open', () => setMood('wait', .2)); ctx.on('approval:result', () => thenMood(runs.size ? 'think' : 'neutral'));
    const ease = dt => { if (moodNext && performance.now() >= moodHold) setMood(moodNext); const k = Math.min(1, dt * 2.2); pulse *= Math.max(0, 1 - dt * 1.4); const eT = react ? Math.min(1, (runs.size ? .5 : 0) + pulse) : 0; energy += (eT - energy) * k; if (energy < .001) energy = 0; for (let i = 0; i < 3; i++) mood[i] += (moodT[i] - mood[i]) * k; for (let i = 2; i < 16; i += 4) if (rip[i + 1] > 0) { rip[i] += dt; if (rip[i] > 3) rip[i + 1] = 0; } };
    /* ripples: passive window listeners only — the wallpaper never takes a click from the UI */
    const addRip = (x, y, a) => { const i = ripN++ % 4 * 4; rip[i] = (x - innerWidth / 2) / innerHeight; rip[i + 1] = .5 - y / innerHeight; rip[i + 2] = 0; rip[i + 3] = a; };
    const onDown = e => { const t = e.target; if (t && t.closest && t.closest('button,a,input,textarea,select,label,summary,pre,iframe,.card,.wp-card,[role],[contenteditable]')) return; addRip(e.clientX, e.clientY, 1); };
    const onMove = e => { const n = performance.now(); if (n - ripAt > 700 && e.pointerType === 'mouse') { ripAt = n; addRip(e.clientX, e.clientY, .3); } };
    addEventListener('pointerdown', onDown, { passive: true }); addEventListener('pointermove', onMove, { passive: true });
    ctx.effect(() => () => { removeEventListener('pointerdown', onDown); removeEventListener('pointermove', onMove); });
    const typing = () => { const B = ctx.service('forge.backdrops'); return !!(B && B.typing && B.typing()); };

    /* fully covered = an opaque UI layer over all 15 sample points; checked once a second, never per frame */
    const opaqueAt = (x, y) => { let hit = false; for (let e = document.elementFromPoint(x, y); e && e !== document.body && e !== root; e = e.parentElement) { const c = getComputedStyle(e); if (+c.opacity < 1) return false; if (!hit && /^rgb\(/.test(c.backgroundColor)) hit = true; } return hit; };
    function covered(host) { if (host.id !== 'fx-bd') return false; for (let i = 0; i < 15; i++) if (!opaqueAt((i % 3 + .5) / 3 * innerWidth, ((i / 3 | 0) + .5) / 5 * innerHeight)) return false; return true; }
    function makeGL(cv, pdb) { const o = { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'low-power', preserveDrawingBuffer: !!pdb };
      let gl = null; try { gl = cv.getContext('webgl2', o); } catch (e) {} if (!gl) try { gl = cv.getContext('webgl', o) || cv.getContext('experimental-webgl', o); } catch (e) {} return gl; }
    function build(gl, key) {
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) { const m = gl.getShaderInfoLog(s); gl.deleteShader(s); throw new Error(key + ' compile: ' + m); } return s; };
      const vs = sh(gl.VERTEX_SHADER, VS); let fs; try { fs = sh(gl.FRAGMENT_SHADER, SH_HEAD + SH_SCENES[key].glsl + SH_FOOT); } catch (e) { gl.deleteShader(vs); throw e; }
      const pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.bindAttribLocation(pr, 0, 'a'); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS) && !gl.isContextLost()) { const m = gl.getProgramInfoLog(pr); gl.deleteProgram(pr); throw new Error(key + ' link: ' + m); }
      gl.detachShader(pr, vs); gl.detachShader(pr, fs); gl.deleteShader(vs); gl.deleteShader(fs);
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const L = {}; for (const n of ['uRes', 'uTime', 'uMouse', 'uAcc', 'uVio', 'uBg', 'uCalm', 'uGrain', 'uGlow', 'uEnergy', 'uMood', 'uRip']) L[n] = gl.getUniformLocation(pr, n);
      return { pr, buf, draw(W, H, t, mx, my, calm, grain, en, mood, rip) { gl.viewport(0, 0, W, H); gl.useProgram(pr); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        const c = COL || readCols(); gl.uniform2f(L.uRes, W, H); gl.uniform1f(L.uTime, t); gl.uniform2f(L.uMouse, mx, my); gl.uniform3fv(L.uAcc, c.acc); gl.uniform3fv(L.uVio, c.vio); gl.uniform3fv(L.uBg, c.bg);
        gl.uniform1f(L.uCalm, calm); gl.uniform1f(L.uGrain, grain); gl.uniform1f(L.uGlow, .6); gl.uniform1f(L.uEnergy, en || 0); gl.uniform3fv(L.uMood, mood || M0); gl.uniform4fv(L.uRip, rip || R0); gl.drawArrays(gl.TRIANGLES, 0, 3); },
        dispose() { try { gl.deleteProgram(pr); gl.deleteBuffer(buf); } catch (e) {} } };
    }
    const lose = gl => { try { const x = gl.getExtension('WEBGL_lose_context'); x && x.loseContext(); } catch (e) {} };
    const sample = (gl, W, H) => { const n = 12, px = new Uint8Array(4); let s = 0, s2 = 0, k = 0, hsh = 0; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { gl.readPixels(Math.floor((x + .5) / n * W), Math.floor((y + .5) / n * H), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const l = px[0] + px[1] + px[2]; s += l; s2 += l * l; k++; hsh = (hsh * 31 + l) | 0; } const m = s / k; return { mean: +m.toFixed(1), variance: +(s2 / k - m * m).toFixed(1), hash: hsh }; };

    /* ---------- live runner ---------- */
    function start(key, host, o) {
      o = o || {}; const sc = SH_SCENES[key]; const cv = document.createElement('canvas'); cv.className = 'fx-gl fx-shader'; cv.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;display:block';
      host.appendChild(cv); const gl = makeGL(cv, false); if (!gl) { cv.remove(); throw new Error('WebGL unavailable'); }
      let P; try { P = build(gl, key); } catch (e) { lose(gl); cv.remove(); throw e; }
      live.add(gl); st.starts++; st.id = 'gl-' + key;
      const qc = o.quality === 'high' ? 1 : o.quality === 'low' ? .5 : .65; let scale = qc; const dpr = o.dpr || Math.min(devicePixelRatio || 1, 2);
      const reduced = !!(o.reduced || sysReduced()); let raf = 0, alive = true, lost = false, last = 0, ema = 0, goodMs = 0, T = 3 + Math.random() * 20, mx = tx, my = ty, calm = 0, frames = 0, want = null, slow = false, chk = 0, cov = false;
      const size = () => { const W = Math.max(2, Math.round((host.clientWidth || innerWidth) * dpr * scale)), H = Math.max(2, Math.round((host.clientHeight || innerHeight) * dpr * scale)); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } };
      const draw = () => { size(); P.draw(cv.width, cv.height, T, mx, my, calm, .035, energy, mood, rip); frames++; st.frames++; if (want) { const w = want; want = null; w(Object.assign(sample(gl, cv.width, cv.height), { frames, scale })); } };
      const step = n => { if (!alive) return; raf = requestAnimationFrame(step); if (document.hidden || lost) { last = 0; return; } if (n - chk > 1000) { chk = n; cov = covered(host); st.covered = cov; } if (cov) { last = 0; return; }
        const ty_ = typing(); const fps = ((o.quality === 'low' || fps30 || slow) ? 30 : 60) / (ty_ ? 2 : 1); const target = 1000 / fps;
        if (last && n - last < target - 2) return; const dms = last ? n - last : target; last = n; const dt = Math.min(.1, dms / 1000);
        ema = ema ? ema * .9 + dms * .1 : dms; st.ema = Math.round(ema * 10) / 10;
        /* adaptive resolution: slow → step down; keeping up for 2 s → step up (cap = quality) */
        if (ema > Math.max(22, target * 1.35) && scale > .35) { scale = Math.max(.35, scale * .85); goodMs = 0; ema = target; }
        else if (ema > 30 && !slow && scale <= .35) { slow = true; st.stepDowns = (st.stepDowns || 0) + 1; ema = 1000 / 30; }
        else if (ema < Math.max(12, target * 1.1)) { goodMs += dms; if (goodMs > 2000 && scale < qc) { scale = Math.min(qc, scale * 1.1); goodMs = 0; } } else goodMs = 0;
        st.scale = Math.round(scale * 1000) / 1000; calm += ((ty_ ? 1 : 0) - calm) * Math.min(1, dt * 3); mx += (tx - mx) * Math.min(1, dt * 4); my += (ty - my) * Math.min(1, dt * 4);
        ease(dt); T += dt * (o.speed || 1) * (1 - .6 * calm) * (1 + .5 * energy); st.fps = Math.round(1000 / ema); draw(); };
      const onLost = e => { e.preventDefault(); lost = true; st.lost++; cancelAnimationFrame(raf); host.style.background = sc.still; cv.style.display = 'none'; if (!lostToast) { lostToast = true; ctx.toast('The GPU dropped the shader wallpaper — showing a still image instead.', 'warn', 5000); } };
      cv.addEventListener('webglcontextlost', onLost, false);
      if (reduced) draw(); else raf = requestAnimationFrame(step);
      const stop = () => { if (!alive) return; alive = false; cancelAnimationFrame(raf); cv.removeEventListener('webglcontextlost', onLost); P.dispose(); lose(gl); live.delete(gl); cv.width = cv.height = 1; cv.remove(); st.stops++; if (cur && cur.stop === stop) cur = null; };
      cur = { stop, key, sampleNext: () => new Promise(r => { if (reduced || !alive) { try { r(Object.assign(sample(gl, cv.width, cv.height), { frames, scale, note: 'immediate' })); } catch (e) { r(null); } } else want = r; }), frames: () => frames, reduced };
      return stop;
    }

    /* ---------- thumbs + probe: ONE shared offscreen GL context ---------- */
    const TH = { cv: null, gl: null, progs: new Map(), t: 0 };
    const freeThumbs = () => { clearTimeout(TH.t); for (const P of TH.progs.values()) P.dispose(); TH.progs.clear(); if (TH.gl) lose(TH.gl); TH.gl = TH.cv = null; };
    function thumbGL(W, H) { clearTimeout(TH.t); TH.t = setTimeout(freeThumbs, 5000); if (TH.gl && TH.gl.isContextLost()) { TH.gl = null; TH.progs.clear(); } if (!TH.gl) { TH.cv = document.createElement('canvas'); TH.gl = makeGL(TH.cv, true); } if (TH.gl) { TH.cv.width = W; TH.cv.height = H; } return TH.gl; }
    function thumbRender(key, W, H, t, m, x) { const gl = thumbGL(W, H); if (!gl) throw new Error('WebGL unavailable'); let P = TH.progs.get(key); if (!P) { P = build(gl, key); TH.progs.set(key, P); } P.draw(W, H, t, m ? m[0] : 0, m ? m[1] : 0, 0, 0, x && x.energy, x && x.mood, x && x.rip); return gl; }
    function thumb(key, cv2d) { try { const W = cv2d.width || 240, H = cv2d.height || 150; thumbRender(key, W, H, 9.5, null); const g = cv2d.getContext('2d'); g.drawImage(TH.cv, 0, 0, W, H); return true; } catch (e) { ctx.log('warn', 'shader thumb ' + key + ': ' + e.message); return false; } }
    function probe(id, o) { o = o || {}; const key = String(id).replace(/^gl-/, ''); if (!SH_SCENES[key]) return { ok: false, err: 'unknown ' + id };
      try { const gl = thumbRender(key, 160, 100, o.t != null ? o.t : 7.3, o.mouse, o); return Object.assign({ ok: true, id: 'gl-' + key }, sample(gl, 160, 100)); } catch (e) { return { ok: false, id: 'gl-' + key, err: e.message }; } }
    function compileErrors() { const out = {}; for (const k of Object.keys(SH_SCENES)) { const r = probe(k); if (!r.ok) out['gl-' + k] = r.err; } return out; }
    ctx.effect(() => () => { freeThumbs(); if (cur) cur.stop(); });

    for (const [key, sc] of Object.entries(SH_SCENES)) ctx.backdrop({ id: 'gl-' + key, label: sc.label, group: 'gpu', cat: sc.cat, calm: sc.cat === 'calm', still: sc.still, fallback: sc.fb,
      start: (host, o) => start(key, host, o), thumb: cv => thumb(key, cv) });

    ctx.provide('forge.shaders', { ids: () => Object.keys(SH_SCENES).map(k => 'gl-' + k), probe, compileErrors, thumb: (id, cv) => thumb(String(id).replace(/^gl-/, ''), cv),
      start: (id, host, o) => start(String(id).replace(/^gl-/, ''), host, o), sampleLive: () => cur ? cur.sampleNext() : Promise.resolve(null), current: () => cur ? { id: 'gl-' + cur.key, frames: cur.frames(), reduced: cur.reduced } : null,
      stats: () => Object.assign({}, st, { live: live.size, thumbContext: !!TH.gl, thumbPrograms: TH.progs.size, react, fps30, energy: +energy.toFixed(3), mood: moodId }),
      options: o => { if (o && 'react' in o) ctx.data.set('react', react = !!o.react); if (o && 'fps30' in o) ctx.data.set('fps30', fps30 = !!o.fps30); return { react, fps30 }; } });
    ctx.intent({ id: 'gpu-wallpapers', order: 45, match: t => /\b(gpu|shader)\b.*\bwallpapers?\b|\bwallpapers?\b.*\b(gpu|shader)/i.test(t), script: () => [{ say: 'Opening the Wallpapers gallery (GPU shaders)…', tool: { name: 'wallpaper_set', args: { open: true } } }, { final: () => '**16 GPU shader wallpapers** (raw WebGL, no libraries) are in the **GPU shaders** tab. They adapt resolution to keep frame time low and pause when the tab is hidden.' }] });
    ctx.suggest({ id: 'gpu-wallpapers', emoji: '✨', title: 'GPU shader wallpapers', sub: 'Aurora, black hole, synthwave… raw WebGL', prompt: 'show gpu shader wallpapers' });
  } });
