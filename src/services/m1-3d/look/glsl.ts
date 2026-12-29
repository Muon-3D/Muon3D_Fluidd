// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Muon 3D Technologies Limited. First made for Muon3D's website, and given here under this project's licence.
/**
 * The live printer's shaders. The light belongs to the camera, like a studio in which the machine stands on a turntable: a
 * wide soft light above and a little behind, two tall teal strips at the back corners, a weak fill, and the heat at the
 * nozzle. By night the room is dark; by day it is a bright one, with the same strips.
 */
import { MARK, TOOTH } from './belts'
import { OPENINGS } from './fittings'
import { HOSE, HOUSING } from './shapes'

const xy = ({ x, y }: { x: number, y: number }) => `${x.toFixed(2)},${y.toFixed(2)}`
const size = ({ wide, high }: { wide: number, high: number }) => `${wide.toFixed(2)},${high.toFixed(2)}`
/** Where the bend of the housing's corner has its middle. */
const BEND = `vec2(${(HOUSING.left + HOUSING.round).toFixed(3)},${(HOUSING.front - HOUSING.round).toFixed(3)})`

export const HEAD = `#version 300 es
precision highp float;precision highp int;precision highp sampler2DShadow;
uniform float uDay,uPale;
// The film: from light to what is seen. uPale takes the colour and the depth out of it, for a printer nobody hears from.
vec3 grade(vec3 x){x=x*(2.51*x+.03)/(x*(2.43*x+.59)+.14);x=pow(clamp(x,0.,1.),vec3(1./2.2));
  return uPale>0.?mix(x,vec3(dot(x,vec3(.3,.59,.11)))*.45+(uDay>.5?.50:.075),uPale):x;}
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
vec3 mirrored(vec3 c,float y){return c*exp(-(y+157.)*.013);}
// A part's own light (clips/look.ts), g its colour by its amount, strongest along the outline as seen. By night it shines; by
// day nothing shines on a white shell, so there the surface takes the colour.
vec3 glowing(vec3 c,vec3 g,float nv){
  float a=max(g.r,max(g.g,g.b));if(a<=0.)return c;float rim=pow(1.-clamp(nv,0.,1.),2.);
  return uDay>.5?mix(c,g/a*.62,clamp(a*(.34+.80*rim),0.,.92)):c+g*(.05+.55*rim);
}
const vec3 HOT=vec3(1.,.42,.075),WARM=vec3(1.,.62,.26),TEAL=vec3(.30,.95,.90);
`
/** The strips under the deck: what shines there now. */
const LED = `uniform sampler2D uLeds;
// The strips under the deck, pixel by pixel along the trough; x below 0 is the left one. As a real one looks: several times as
// bright as the room, so that the strip itself is nearly white and its colour lies on what is round it; and its blue lights
// are stronger to the eye than their number, which makes the printer's warm white a pink one.
vec3 led(vec3 p){
  vec3 c=texture(uLeds,vec2((p.z+104.)/231.,p.x<0.?.25:.75)).rgb;c*=c;float m=max(c.r,max(c.g,c.b));if(m<.002)return vec3(0.);
  vec3 q=pow(c,vec3(2.2))*vec3(1.,1.,3.6);return q*(3.*m/max(q.r,max(q.g,q.b)));
}
// Their light on a surface as it is without it; w: how much of it that sends on. By day light alone is lost on a white shell,
// so there the surface takes its colour too.
vec3 withStrips(vec3 c,vec3 p,float w){
  vec3 l=led(p);float m=max(l.r,max(l.g,l.b));if(w<=0.||m<=0.)return c;
  return c*mix(vec3(1.),l/m,uDay*min(w*m*.6,.85))+l*w+m*w*w*.015;
}
`
/** The lights and what they do to a surface. Every shader that is lit has this in it. TAPS 0: no soft shadow (moving fast on a slow computer). */
const LIGHT = `
uniform vec3 uEye,uKey,uFill,uRimA,uRimB,uTop,uRim,uEnvHi,uEnvLo,uAmb,uHeat,uNoz;
uniform float uFront;uniform mat4 uSun;uniform sampler2DShadow uShadow;uniform sampler2D uDepth;
// Lobe of a light with a given size on a surface with a given roughness, both as round soft lobes.
float lobe(float c,float size,float a,float nv){float m=2./(a*a)/(4.*max(nv,.3)),l=2./(size*size),s=m*l/(m+l);return m/(m+l)*exp(s*(c-1.));}
// A tall strip: the nearest point of it to the reflected ray.
vec3 strip(vec3 p,vec3 r,vec3 c,float h){vec3 a=c-vec3(0,h,0)-p,d=vec3(0,2.*h,0);float rd=dot(r,d),t=clamp((dot(r,a)*rd-dot(a,d))/(dot(d,d)-rd*rd),0.,1.);return a+d*t;}
// Soft shadow from the light above: wider the further away what throws it is.
float sun(vec3 p,vec3 n){
#if TAPS==0
  return 1.;
#else
  vec4 q=uSun*vec4(p+n*1.1,1.);vec3 s=q.xyz*.5+.5;if(s.x<=0.||s.x>=1.||s.y<=0.||s.y>=1.)return 1.;
  float a=ign(gl_FragCoord.xy)*6.2831853,b=0.,k=0.;mat2 m=mat2(cos(a),sin(a),-sin(a),cos(a));
  for(int i=0;i<BLOCK;i++){float f=(float(i)+.5)/float(BLOCK),g=float(i)*2.4;vec2 o=m*vec2(cos(g),sin(g))*sqrt(f)*.075;float d=texture(uDepth,s.xy+o).r;if(d<s.z-.0015){b+=d;k++;}}
  if(k<.5)return 1.;
  float w=clamp((s.z-b/k)*.62,.0016,.075),v=0.;
  for(int i=0;i<TAPS;i++){float f=(float(i)+.5)/float(TAPS),g=float(i)*2.4;v+=texture(uShadow,vec3(s.xy+m*vec2(cos(g),sin(g))*sqrt(f)*w,s.z-.0012-w*.02));}
  return v/float(TAPS);
#endif
}
struct Mat{vec3 base,f0;float a,metal;};
${LED}// How much of their light comes up out of the trough onto what is over it: the toolhead, the rail, the belts. It ends at 62 mm
// (engine.ts STRIPS_LIGHT).
vec3 spill(vec3 p,vec3 n,Mat m){
  vec3 to=vec3(clamp(p.x,-13.,13.),-119.,clamp(p.z,-98.,122.))-p;float far=length(to);
  return (m.base*1.6+m.f0*.10)*max(dot(n,to/far)+.12,0.)*exp(-max(far-12.,0.)*.030)*(1.-smoothstep(38.,62.,far))*1.5;
}
/** x: openness at rest, yzw: towards where. */
float open(vec4 v,vec3 d){return clamp(v.x+dot(v.yzw,d),0.,1.);}
vec3 lit(vec3 p,vec3 n,vec3 v,Mat m,vec4 vis,float sh){
  float nv=max(dot(n,v),.02);vec3 r=reflect(-v,n),c=vec3(0);
  vec3 f=m.f0+(1.-m.f0)*pow(1.-nv,5.)*(1.-m.a*.7);
  vec3 k=normalize(uKey-p),l=normalize(uFill-p),ra=strip(p,r,uRimA,230.),rb=strip(p,r,uRimB,210.);
  ra=normalize(ra);rb=normalize(rb);
  float vr=open(vis,r);vr=mix(vr,vr*vr,.5);
  // What shines back.
  c+=f*uTop*3.0*lobe(dot(r,k),.36,m.a,nv)*vr*mix(sh,1.,.35);
  c+=f*uTop*uFront*3.4375*lobe(dot(r,l),.46,m.a,nv)*vr;
  c+=f*uRim*(4.6*lobe(dot(r,ra),.13,m.a,nv)*open(vis,ra)+4.0*lobe(dot(r,rb),.13,m.a,nv)*open(vis,rb));
  // The room itself: a little light from above, less from the table.
  float av=clamp(vis.x+.5*dot(vis.yzw,n),0.,1.);av=mix(av,sqrt(av),uDay*.6);
  c+=f*mix(uEnvLo,uEnvHi,smoothstep(-.5,.9,r.y))*mix(av,vr,.5);
  // What scatters.
  vec3 ka=normalize(uRimA-p),kb=normalize(uRimB-p);
  vec3 d=uTop*(max(dot(n,k)*.85+.15,0.)*.95*open(vis,k)*sh+max(dot(n,l)*.7+.3,0.)*uFront*open(vis,l))+uAmb*av*(.75+.25*n.y)
        +uRim*(max(dot(n,ka)*.8+.2,0.)*.42*open(vis,ka)+max(dot(n,kb)*.8+.2,0.)*.36*open(vis,kb));
  c+=m.base*d;
  // The nozzle's heat falls on what is near it.
  vec3 h=uNoz-p;float q=dot(h,h);h/=sqrt(q);float o=open(vis,h),e=1./(1.+q*.0042);
  c+=uHeat*o*e*(m.base*max(dot(n,h),0.)*1.5+f*lobe(dot(r,h),.10,m.a,nv)*2.2+m.metal*f*max(dot(n,h),0.)*.16);
  return c;
}
`
export type Quality = 'fine' | 'plain' | 'quick'
const TAPS: Record<Quality, [number, number]> = { fine: [12, 18], plain: [7, 9], quick: [0, 0] }
export const lightCode = (q: Quality) => `#define BLOCK ${TAPS[q][0]}\n#define TAPS ${TAPS[q][1]}\n${LIGHT}`

/** The M1: one mesh whose parts move. Shade was worked out once per vertex, and turns with its part. */
export const bodyV = `${HEAD}
layout(location=0) in vec3 p;layout(location=1) in uint id;layout(location=2) in vec2 n;layout(location=3) in vec4 s;
uniform mat4 uView,uPart[11];uniform float uFlip;uniform vec3 uStep;
out vec3 vP,vN,vO;out vec4 vS;flat out int vK,vPart;
void main(){
  int part=int(id>>4u);vK=int(id&15u);vPart=part;
  vec3 q=p*uStep.x;vec2 e=n*uStep.y;vec3 m=vec3(e,1.-abs(e.x)-abs(e.y));float t=max(-m.z,0.);m.x+=m.x>=0.?-t:t;m.y+=m.y>=0.?-t:t;m=normalize(m);
  mat4 M=uPart[part];vO=q;
  vec4 w=M*vec4(q,1.);mat3 R=mat3(M);vP=w.xyz;vN=R*m;vS=vec4(s.x,R*s.yzw)*uStep.z;
  if(uFlip>0.)w.y=-314.-w.y;
  gl_Position=uView*w;
}`
export const bodyF = (light: string) => `${HEAD}${light}
in vec3 vP,vN,vO;in vec4 vS;flat in int vK,vPart;out vec4 o;
uniform float uFlip,uHeadSeen,uPlateSeen,uAcross,uApart;uniform vec4 uHeadBox;uniform vec3 uGlow[11],uGlowScreen;uniform sampler2D uScreen,uMark;
// The materials by their number in the model: how much they shine back and how rough they are; their own colour and whether they are metal.
// A table, not branches: without a graphics chip each branch makes the shader slower to build. 8 is the black behind openings.
const vec4 F0_A[12]=vec4[12](vec4(.56,.585,.60,.40),vec4(.50,.53,.555,.30),vec4(.76,.775,.77,.15),vec4(.04,.04,.04,.30),vec4(.04,.04,.04,.46),vec4(.04,.04,.04,.30),
  vec4(1.,.72,.32,.20),vec4(.04,.04,.04,.13),vec4(0),vec4(.04,.04,.04,.50),vec4(.04,.04,.04,.50),vec4(.74,.76,.76,.20));
const vec4 BASE_METAL[12]=vec4[12](vec4(.055,.055,.055,1.),vec4(.03,.03,.03,1.),vec4(.01,.01,.01,1.),vec4(.016,.016,.016,0.),vec4(.010,.010,.010,0.),vec4(.32,.33,.34,0.),
  vec4(.05,.03,.01,1.),vec4(.008,.008,.008,0.),vec4(0),vec4(.42,.42,.42,0.),vec4(.55,.24,.03,0.),vec4(.02,.02,.02,1.));
void main(){
  float seen=vPart==3||vPart==4?uHeadSeen:vPart==10?uPlateSeen:1.;
  if(seen<1.&&ign(gl_FragCoord.xy)>=seen)discard;
  if(uFlip>0.&&vP.y<-157.5)discard;
  vec3 v=normalize(uEye-vP),n=normalize(vN);if(uFlip>0.)v=normalize(vec3(uEye.x,-314.-uEye.y,uEye.z)-vP);
  if(!gl_FrontFacing)n=-n;
  vec4 s=vS;Mat m;vec3 glow=vec3(0);
#if TAPS>0
  float grain=noise(vO.xz*2.1+vO.y*1.7)*.5+noise(vO.xy*4.3-vO.z*3.1)*.5;
#else
  float grain=.5;
#endif
  if(vK==8){o=vec4(grade(vec3(.0012)),1.);return;}
  float cut=0.;
  if(vPart==4&&vK==0&&n.y>.97&&vO.y>-76.){
    // Cut into the toolhead's top beside the nozzle: the sign for heat, a triangle with round corners, three waves and a line.
    vec2 q=vec2(vO.x-18.5,-3.6-vO.z);
    if(abs(q.x)<8.&&abs(q.y)<9.){
      float px=max(fwidth(vO.x)+fwidth(vO.z),1e-3)*.5;vec2 t=vec2(abs(q.x)-5.05,q.y+5.05/1.7320508);if(t.x+1.7320508*t.y>0.)t=vec2(t.x-1.7320508*t.y,-1.7320508*t.x-t.y)*.5;
      t.x-=clamp(t.x,-10.1,0.);float d=abs(-length(t)*sign(t.y)-1.2)-.36;
      float i=clamp(floor(q.x/1.75+.5),-1.,1.),y=clamp(q.y,-1.3,1.9);d=min(d,length(vec2(q.x-i*1.75-.38*sin(y*2.1),q.y-y))-.29);
      d=min(d,length(vec2(q.x-clamp(q.x,-2.7,2.7),q.y+2.35))-.29);
      cut=1.-smoothstep(-px,px,d);
    }
  }
  // The name, as it is printed on the plate: cut into its clip, small, and large into the base's deck, right of the channel.
  if(n.y>.9&&(vPart==10||vPart==0)){
    vec2 word=vPart==0?vec2((vO.x-32.5)/80.,(vO.z+5.2)/11.2):vec2((vO.x+10.6)/21.2,(vO.z+81.6)/2.97),wx=dFdx(vO.xz)*(vPart==0?1./80.:1./21.2),wy=dFdy(vO.xz)*(vPart==0?1./80.:1./21.2);
    if(word==clamp(word,0.,1.)&&(vPart==0?vK==0&&vO.y>-108.3:vO.y>7.)){vec2 k=vec2(.445,.0694),g=vec2(1.,922./129.);cut=textureGrad(uMark,vec2(.28,.4444)+word*k,wx*k*g,wy*k*g).a;}
  }
  vec4 fa=F0_A[vK],bm=BASE_METAL[vK];m.f0=fa.rgb;m.a=fa.a;m.base=bm.rgb;m.metal=bm.a;
  if(vK==0)m.a+=grain*.05;
  // The slot by the nozzle: a sunken window of dark grey glass.
  if(vPart==4&&vK==0&&abs(vO.x-.4)<9.4&&vO.z>8.&&vO.z<16.&&vO.y<-75.5&&vO.y>-84.){m.f0=vec3(.05);m.base=vec3(.085,.10,.11);m.metal=0.;m.a=.13;}
  // The pulleys on the rail turn with the belt: three faint spokes on each show it.
  if(vPart==3&&vK==3){vec2 q=abs(vO.x)>110.?vec2(abs(vO.x)-118.9,vO.y+98.85):vec2(abs(vO.x)-10.2,6.6-vO.z);float d=length(q);if(d<7.&&d>2.2)m.base+=.020*smoothstep(.55,.95,cos((atan(q.y,q.x)*sign(vO.x)+uAcross/5.5)*3.));}
  if(cut>0.){m.base=mix(m.base,vec3(.010),cut);m.f0=mix(m.f0,vec3(.022),cut);m.metal*=1.-cut;}
#if TAPS>0
  if(vK==11){
    // The lead screw's thread, until it is finer than a pixel.
    float a=atan(vO.z+119.6,vO.x+24.1)/6.2831853,t=(vO.y/4.+a)*6.2831853,w=1.-smoothstep(1.2,2.8,fwidth(vO.y/4.)*6.28);
    n=normalize(n+vec3(0,1,0)*cos(t)*.8*w);s.x*=.75+.25*sin(t)*w;
  }
#endif
  // The shell's large flat faces: their shade is worked out here. Kept in their few far corners it would show as streaks.
  if(vPart==0&&vK==0){
    vec2 h=abs(vec2(vO.x+vO.z,vO.x-vO.z)*.7071)-vec2(97.)+31.;float hull=length(max(h,0.))+min(max(h.x,h.y),0.)-31.,t=clamp((vO.y+157.)/50.,0.,1.);
    if(n.y>.97&&vO.y>-108.3){vec2 d=max(abs(vO.xz-vec2(0.,-108.))-vec2(17.,10.),0.);s=vec4(mix(.52,.95,smoothstep(0.,34.,length(d))),0.,.12,.04);}
    else if(abs(n.y)<.12&&hull>-1.6)s=vec4(mix(.60,.76,t),n.x*.15,mix(.44,.26,t),n.z*.15);
  }
  if(vPart==4&&vK==0&&n.y>.97&&vO.y>-76.){vec2 d=max(abs(vO.xz-vec2(.6,-2.6))-vec2(7.,8.5),0.);s=vec4(mix(.62,.95,smoothstep(0.,9.,length(d))),0.,.1,0.);}
  // Its corner and its front by the hose's connector: what the file has there was worked out with that on it.
  if(vPart==4&&vK==0&&vO.z>56.&&n.y<.97)s=mix(s,vec4(.80,0.,.14,.10),smoothstep(56.,64.,vO.z));
  // The head hangs close over the deck and keeps light off it.
  if(vP.y<-104.&&vO.y>-108.5&&vO.y<-106.&&uHeadBox.w>0.){vec2 q=abs(vP.xz-uHeadBox.xy)-vec2(35.,51.)+14.;float d=length(max(q,0.))+min(max(q.x,q.y),0.)-14.;s*=mix(1.,mix(.28,1.,smoothstep(-16.,20.,d)),uHeadBox.w);}
  vec3 c=lit(vP,n,v,m,s,sun(vP,n));
  // strips: how much of the strips' light it sends on. (The table's reflection looks up at the base from below: nothing.)
  vec3 strips=vec3(0.);
  if(uFlip>0.);
  else if(vK==5)strips=vec3((.8+.2*smoothstep(.1,.9,n.y))*(vO.y<-100.?1.:0.));
  else if(vPart==3||vPart==4)strips=spill(vP,n,m);
  if(vK!=5&&uFlip<=0.&&vO.y<-104.&&vP.y<-100.){
    // Light from the two guides in the trough falls on what is beside them.
    float dx=max(abs(vP.x)-15.,0.),dz=max(max(-104.-vP.z,vP.z-127.),0.);
    if(vPart==0){
      // Of the base only on the trough itself and softly on the deck along it: its shell, 4 mm of metal at the front, keeps
      // the light in. rim: how far outside of the base's own outline, seen from above.
      vec2 h=abs(vec2(vO.x+vO.z-2.83,vO.x-vO.z+2.83)*.7071)-69.;float rim=length(max(h,0.))+min(max(h.x,h.y),0.)-31.;
      s.x=(s.x+.2)*(1.-smoothstep(-3.4,-2.4,rim))*(vO.y>-108.6?smoothstep(.5,.9,n.y):step(abs(vO.x),21.5)*smoothstep(-136.,-134.5,vO.y))-.2;
    }
    strips=max(strips,(m.base*1.6+m.f0*.10)*clamp(s.x+.2,0.,1.)*(vO.y<-108.6?1.5*exp(-(dx+dz)*.09):.45*exp(-(dx+dz)*.055)*(1.-smoothstep(38.,58.,dx+dz))));
  }
  if(vK==7){
    // The round screen under its window.
    vec2 q=(vO.xz-vec2(-97.35,2.95))/26.6;float r=length(q);
    vec3 t=texture(uScreen,q*.5+.5).rgb;t*=t;
    c=c*mix(.8,.22,uDay)+t*smoothstep(1.,.985,r)*1.25;
  }
  // A light on the round screen tints its paper; what is written on it stays dark.
  if(vK==7){float a=max(uGlowScreen.r,max(uGlowScreen.g,uGlowScreen.b));if(a>0.)c*=mix(vec3(1.),uGlowScreen/a,min(a,1.)*.16);}
  else c=glowing(c,uGlow[vPart],dot(n,v));
  // In a picture that is kept their light is not laid on but told, as what is missing in alpha: it breathes all the time (keptF).
  float sent=min(dot(strips,vec3(.3333)),1.);c=c+glow;if(uApart<=0.)c=withStrips(c,vP,sent);
  c=grade(c);o=vec4(uFlip>0.?mirrored(c,vP.y):c,1.-uApart*sent);
}`
export const bodyDepthV = `${HEAD}
layout(location=0) in vec3 p;layout(location=1) in uint id;uniform mat4 uSun,uPart[11];uniform vec3 uStep;
void main(){int part=int(id>>4u);vec3 q=p*uStep.x;gl_Position=uSun*uPart[part]*vec4(q,1.);}`
export const thingDepthV = `${HEAD}
layout(location=0) in vec3 p;uniform mat4 uSun,uAt;void main(){gl_Position=uSun*uAt*vec4(p,1.);}`
export const noneF = `${HEAD}void main(){}`

/**
 * The hose: milky, so that what is in it is seen softly, with a light grey rib that runs round it in one long spiral. Between its turns one sees into it: the
 * black data cable and beside it the filament in its colour, as far as that has come (uFilled, 0 at the base to 1 at the
 * head; uInkAt is where a new colour is). Both are worked out here, by where the line of sight meets them inside a tube: no
 * second clear layer, and the same without a graphics chip.
 */
export const hoseV = `${HEAD}
layout(location=0) in vec3 p;layout(location=1) in vec3 n;layout(location=2) in vec2 g;layout(location=3) in vec3 d;uniform mat4 uView;uniform float uFlip;out vec3 vP,vN,vD;out vec2 vG;
void main(){vP=p;vN=n;vG=g;vD=d;vec4 w=vec4(p,1.);if(uFlip>0.)w.y=-314.-w.y;gl_Position=uView*w;}`
export const hoseF = (light: string) => `${HEAD}${light}
const float LONG=${HOSE.long.toFixed(1)},RIBS=${HOSE.ribs.toFixed(1)},WALL=${HOSE.wall.toFixed(2)},TURN=6.2831853;
in vec3 vP,vN,vD;in vec2 vG;out vec4 o;uniform float uFlip,uInkAt,uFilled;uniform vec3 uGlowOne,uInk,uInkWas;
// Mm from the middle of the rib, along the hose: g is the angle round it and how far along.
float rib(vec2 g){return (fract(g.y*RIBS-g.x/TURN)-.5)*LONG/RIBS;}
void main(){
  vec3 v=normalize(uEye-vP);if(uFlip>0.)v=normalize(vec3(uEye.x,-314.-uEye.y,uEye.z)-vP);
  vec3 N=normalize(vN),D=normalize(vD-N*dot(vD,N)),S=cross(D,N);float px=max(length(dFdx(vP)),length(dFdy(vP)))*.7+1e-3;
  float x=rib(vG),wide=1.45,on=1.-smoothstep(wide-px*.5,wide+px*.5,abs(x)),low=smoothstep(-157.,-135.,vP.y+N.y*4.);
  // Across the hose, the line of sight from here on: e, and how far along it goes for each mm of that.
  vec2 e=vec2(-dot(v,N),-dot(v,S));e.x=min(e.x,-.03);float l=length(e),up=-dot(v,D)/l;e/=l;vec2 from=vec2(WALL,0.);
  vec3 b=vec3(.53,.555,.55),k=normalize(uKey-vP);
#if TAPS>0
  // The rib again on the far side, through both walls.
  float back=-2.*from.x*e.x;vec2 q=from+e*back;float far=rib(vec2(vG.x+atan(q.y,q.x),vG.y+back*up/LONG));b*=1.-.34*(1.-smoothstep(wide-px,wide+px,abs(far)));
#else
  b*=.90;
#endif
  b*=mix(1.,.74,pow(1.-max(dot(N,v),0.),3.));
  float gloss=0.,dark=0.;
  for(int i=0;i<2;i++){
    // They lie loose in it, and wander a little.
    float a=(i==0?1.35:-1.25)+.55*sin(vG.y*17.+float(i)*2.)-vG.x,r=i==0?2.75:1.6;vec2 c=vec2(cos(a),sin(a))*(i==0?2.7:3.9),m=c-from;
    float w=m.x*e.y-m.y*e.x,h=sqrt(max(r*r-w*w,0.)),t=dot(m,e)-h,at=vG.y+t*up/LONG,seen=clamp((r-abs(w))/(px+0.15)+.5,0.,1.)*0.92;
    vec2 f=(from+e*t-c)/r;vec3 n=normalize(N*f.x+S*f.y+v*.02);
    vec3 ink=i==0?vec3(.006):mix(uInkWas,uInk,step(.35+.65*at,uInkAt))*1.1+.012;
    if(i==1)seen*=step(at,uFilled)*step(.0005,uFilled);
    b=mix(b,mix(ink*(.50+.75*max(dot(n,k),0.)),vec3(.60),i==0?.012:.03),seen);
    dark=max(dark,seen);gloss=mix(gloss,i==0?.55*pow(max(dot(reflect(-v,n),k),0.),18.):0.,seen);
  }
  // The rib: a round wire of soft grey plastic.
  float s=clamp(x/wide,-1.,1.);vec3 n=normalize(N+(N*(sqrt(max(1.-s*s,.0))-1.)+D*s*.9)*on);
  Mat m;m.metal=0.;m.f0=vec3(.042)*(1.-.55*dark*(1.-on));m.a=mix(.20,.44,on);m.base=mix(b,vec3(.30,.295,.275),on);
  // The rib keeps some light off the wall beside it.
  float shade=mix(mix(.72,1.,smoothstep(wide,wide+1.6,abs(x))),1.,on);
  vec3 c=lit(vP,n,v,m,vec4(.92*shade*mix(.55,1.,low),0.,.12,0.),sun(vP,N));
  c+=uTop*gloss*(1.-on)*.10;
  c=glowing(c,uGlowOne,dot(n,v));
  c=grade(c);o=vec4(uFlip>0.?mirrored(c,vP.y):c,1.);
}`

/**
 * The spool, the filament on and off it, and the small things of fittings.ts: c is its colour, and w what it is (0 plastic, 1
 * filament, 2 rubber, from 3 metal and the rougher the more over 3, 4 silicone, 5 finely grained plastic, 6 a lamp, lit by
 * uLamp, 7 the belt with its teeth and 8 its smooth back, 9 the base's shell, 10 the toolhead's); of what is wound, c.b is 1.
 */
export const thingV = `${HEAD}
layout(location=0) in vec3 p;layout(location=1) in vec3 n;layout(location=2) in vec4 c;uniform mat4 uView,uAt;uniform float uFlip;out vec3 vP,vN,vO;out vec4 vC;
void main(){vec4 w=uAt*vec4(p,1.);vP=w.xyz;vN=mat3(uAt)*n;vC=c;vO=p;if(uFlip>0.)w.y=-314.-w.y;gl_Position=uView*w;}`
export const thingF = (light: string) => `${HEAD}${light}
in vec3 vP,vN,vO;in vec4 vC;out vec4 o;uniform float uFlip,uInkAt,uDoubt,uSeen,uLamp,uApart;
uniform vec3 uInk,uInkWas,uGlowOne,uMarks;uniform vec2 uSpool,uRun;
// The openings in the toolhead's housing (fittings.ts OPENINGS): how far outside of one of them a point is, seen along the way
// it is cut in: x and y for the first three, z and y for the screw's hole; below 0 it is in it.
float bar(vec2 p,vec2 c,vec2 h,float r){vec2 q=abs(p-c)-h+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
float outside(vec2 p,int which){
  return which==0?bar(p,vec2(${xy(OPENINGS.upper)}),vec2(${size(OPENINGS.upper)}),${OPENINGS.upper.round.toFixed(2)})
    :which==1?bar(p,vec2(${xy(OPENINGS.lower.mouth)}),vec2(${size(OPENINGS.lower.mouth)}),${OPENINGS.lower.mouth.high.toFixed(2)})
    :which==2?length(p-vec2(${xy(OPENINGS.round)}))-${OPENINGS.round.r.toFixed(2)}
    :length(p-vec2(${OPENINGS.screw.z.toFixed(2)},${OPENINGS.screw.y.toFixed(2)}))-${OPENINGS.screw.r.toFixed(2)};
}
void main(){
  if(uSeen<1.&&ign(gl_FragCoord.xy)>=uSeen)discard;
  // A thread nobody can vouch for: grey dashes along its way.
  if(uDoubt>.5&&fract(vC.r*13.)>.5)discard;
  vec3 v=normalize(uEye-vP),n=normalize(vN);if(uFlip>0.)v=normalize(vec3(uEye.x,-314.-uEye.y,uEye.z)-vP);
  if(dot(n,v)<0.)n=-n;
  Mat m;m.metal=0.;m.f0=vec3(.04);m.base=vC.rgb;m.a=.62;vec4 s=vec4(.92,0,0,0);
  if(vC.w>.5&&vC.w<1.5){m.base=mix(uInkWas,uInk,vC.b>.5?smoothstep(0.,.16,uInkAt):step(vC.r*.35,uInkAt));m.a=.26;
    if(uDoubt>.5)m.base=vec3(.30,.35,.36);
    if(vC.b>.5){
      // Strand by strand: side by side round the outside, over each other as its sides show them. Each has a shade of its own, so
      // that they are to be told apart also where one is hardly wider than a pixel.
      bool side=abs(vN.z)>.7;float at=(side?length(vO.xy):vO.z+.35*sin(atan(vO.y,vO.x)*3.))/2.3,w=1.-smoothstep(.45,1.,fwidth(at)),t=(fract(at)-.5)*2.,own=hash(vec2(floor(at),side?3.:7.));
      n=normalize(n+(side?vec3(vP.xy-uSpool,0.)/max(length(vO.xy),1.):vec3(0,0,1))*t*.95*w);
      s.x*=(side?.55:.85)*mix(.84,1.-.62*t*t,w);m.base*=mix(1.,.72+.5*own,w);
    }
  }
  else if(vC.w<.5){m.f0=vec3(.046);m.a=.36;s.x=.86;}
  else if(vC.w>9.5){
    // The toolhead's own shell, as bodyF draws it, round its corner and along its front.
    m.f0=vec3(.56,.585,.60);m.base=vec3(.055);m.metal=1.;m.a=.425;s=vec4(.80,0.,.14,.10);
    if(vO.x<6.&&vO.y>-96.){
      // The nearest of its openings, and which way it is cut in.
      int which=0;float d=99.;for(int i=0;i<4;i++){float e=outside(i==3?vO.zy:vO.xy,i);if(e<d&&(i<3||vO.x<-12.)){d=e;which=i;}}
      bool side=which==3;vec2 p=side?vO.zy:vO.xy;vec3 X=side?vec3(0,0,1):vec3(1,0,0),W=side?vec3(1,0,0):vec3(0,0,-1);
      vec2 b=vO.xz-${BEND};vec3 N=normalize(vec3(min(b.x,0.),0.,max(b.y,0.)));
      vec2 g=vec2(outside(p+vec2(.03,0.),which),outside(p+vec2(0.,.03),which))-d;g/=max(length(g),1e-4);
      // On the shell itself it is further than seen along the cut, the more the shell leans away from that.
      float lean=max(-dot(N,W),.15),slope=g.x*dot(N,X)/lean,away=d*sqrt(1.+slope*slope),px=max(min(length(vec2(dFdx(away),dFdy(away))),max(length(dFdx(vO)),length(dFdy(vO)))),.004)*.75;
      // (Halfway between two openings the one that is nearest changes, and how far it is jumps: the second of these doesn't.)
      if(which==1){
        // The metal rim that fills its cut: a hair of shadow round it.
        float cut_=bar(p,vec2(${xy(OPENINGS.lower)}),vec2(${size(OPENINGS.lower)}),${OPENINGS.lower.round.toFixed(2)}),q=max(min(fwidth(cut_),px*2.),.004),rim=1.-smoothstep(-q,q,cut_);
        m.f0=mix(m.f0,vec3(.66,.68,.69),rim);m.a=mix(m.a,.30,rim);s*=1.-.75*(1.-smoothstep(.06,.06+q*1.5,abs(cut_)));
      }
      float bevel=(1.-smoothstep(.32-px,.32+px,away))*step(-px,away);
      n=normalize(mix(n,normalize(N-(X*g.x+vec3(0.,g.y,0.))*.55),bevel*(1.-smoothstep(.5,1.4,px))));m.f0=mix(m.f0,vec3(.60,.62,.635),bevel);m.a=mix(m.a,.48,bevel);
      float in_=1.-smoothstep(-px,px,away);
      if(in_>0.){
        // Into it along the line of sight, to its side or to its end: t is how far, deep how far in that is.
        vec3 w=-v;vec2 u=vec2(dot(w,X),w.y);float per=max(length(u),1e-3),t=0.;for(int i=0;i<9;i++)t+=max(-outside(p+u*t,which),0.)/per;
        float into=max(dot(w,W),.02),deep=into*t;vec3 dark=vec3(mix(.050,.004,smoothstep(0.,2.6,deep)));vec3 f=vec3(.004);float a=.7,metal=0.;vec3 k=N;
        if(which==2){
          // The fitting: flush with the front, its bore, and a dark gap round it. It sits a little low to the right, as a photo has it.
          vec2 c=p-vec2(${xy(OPENINGS.round)})-vec2(.22,-.22);float o=length(c),e=max(fwidth(o),.004),on=(1.-smoothstep(${OPENINGS.round.fitting.toFixed(2)}-e,${OPENINGS.round.fitting.toFixed(2)}+e,o))*smoothstep(${OPENINGS.round.bore.toFixed(2)}-e,${OPENINGS.round.bore.toFixed(2)}+e,o);
          dark=mix(dark,vec3(.34,.345,.35),on);f=mix(f,vec3(.042),on);a=mix(a,.38,on);
        }
        if(side){
          // The screw's head, 1.3 mm in, with its socket; and the hole's end behind it.
          float h=(1.3-(vO.x+${(-HOUSING.left).toFixed(2)}))/into;vec2 c=p+u*h-vec2(${OPENINGS.screw.z.toFixed(2)}-.45,${OPENINGS.screw.y.toFixed(2)});float o=length(c),e=max(fwidth(o),.01);
          float on=h>0.&&h<t?1.-smoothstep(${OPENINGS.screw.head.toFixed(2)}-e,${OPENINGS.screw.head.toFixed(2)}+e,o):0.,key=smoothstep(1.25-e,1.25+e,o);
          dark=mix(dark,vec3(.012),on);f=mix(f,vec3(.20,.21,.22),on*key);a=mix(a,.36,on);metal=on*key;k=normalize(mix(N,vec3(-1,0,0),on));
        }
        n=normalize(mix(n,k,in_));m.base=mix(m.base,dark,in_);m.f0=mix(m.f0,f,in_);m.metal=mix(m.metal,metal,in_);m.a=mix(m.a,a,in_);s.x*=mix(1.,.8,in_);
      }
    }
  }
  else if(vC.w>8.5){
    // The base's own shell, as bodyF draws it.
    float t=clamp((vO.y+157.)/50.,0.,1.);m.f0=vec3(.56,.585,.60);m.base=vec3(.055);m.metal=1.;m.a=.425;s=vec4(mix(.60,.76,t),n.x*.15,mix(.44,.26,t),n.z*.15);
  }
  else if(vC.w>6.5){
    // The toothed belt (belts.ts): which point of it this is, in mm from the toolhead's hold on it, whatever that does.
    float own=vC.r+vC.g*uRun.y+vC.b*uRun.x,px=fwidth(own),seen=vC.g<=0.?uMarks.x:vC.b>0.?uMarks.y:uMarks.z,teeth=vC.w<7.5?1.:.15;
    m.base=vec3(.050,.018,.015);m.f0=vec3(.030);m.a=.55;s.x=.86;
    m.base*=mix(.92,mix(.30,1.35,smoothstep(.25,.75,.5+.5*cos(own*${(Math.PI * 2 / TOOTH).toFixed(5)}))),teeth*(1.-smoothstep(.45,1.1,px)));
    // Finer than a pixel its teeth show nothing of how it runs: a faint mark does.
    m.base*=1.+1.05*seen*(1.-smoothstep(4.,9.,px))*smoothstep(.62,.95,cos(own*${(Math.PI * 2 / MARK).toFixed(5)}));
  }
  else if(vC.w>5.5){m.base*=.03;m.a=.2;}
  else if(vC.w>4.5){
    m.a=.50;s.x=.84;m.f0=vec3(.032);
#if TAPS>0
    // Finely grained, until the grain is finer than a pixel.
    float w=1.-smoothstep(.25,.9,length(fwidth(vO)));vec3 b=abs(vN);vec2 g=(b.y>max(b.x,b.z)?vO.xz:b.x>b.z?vO.yz:vO.xy)*2.7;
    n=normalize(n+vec3(noise(g)-.5,noise(g+17.)-.5,noise(g.yx+41.)-.5)*.75*w);
#endif
  }
  else if(vC.w>3.5){m.a=.44;s.x=.80;}
  else if(vC.w>2.5){m.f0=vC.rgb;m.base=vC.rgb*.06;m.a=.17+(vC.w-3.);m.metal=1.;s.x=1.;}
  vec3 c=lit(vP,n,v,m,s,sun(vP,n));
  // In the dark a thin cool line along the edge of both sides, so that the spool reads as one round thing.
  if(vC.w<.5)c+=vec3(.034,.10,.11)*(1.-uDay)*smoothstep(97.4,99.,length(vO.xy));
  if(vC.w>5.5&&vC.w<6.5)c+=vC.rgb*uLamp*(uDay>.5?1.6:1.);
  // The belts and the toolhead's front stand over the strips.
  vec3 strips=uFlip<=0.&&(vC.w>9.5||(vC.w>6.5&&vC.w<8.5))?spill(vP,n,m):vec3(0.);
  c=glowing(c,uGlowOne,dot(n,v));
  float sent=min(dot(strips,vec3(.3333)),1.);if(uApart<=0.)c=withStrips(c,vP,sent);
  c=grade(c);o=vec4(uFlip>0.?mirrored(c,vP.y):c,1.-uApart*sent);
}`

/** The room and its table, behind everything. What stands on the table is drawn mirrored first. */
export const roomV = `${HEAD}
layout(location=0) in vec2 q;uniform mat4 uBack;out vec3 vR;out vec2 vQ;void main(){vec2 n=q*2.-1.;vQ=n;vec4 a=uBack*vec4(n,1.,1.);vR=a.xyz/a.w;gl_Position=vec4(n,1.,1.);}`
export const roomF = (light: string) => `${HEAD}${light}
in vec3 vR;in vec2 vQ;out vec4 o;uniform vec4 uHeadBox;uniform vec3 uWall,uHalo;uniform float uWide;
void main(){
  vec3 d=normalize(vR-uEye);float mirror=0.,near=exp(-dot(vQ*vec2(uWide,1.),vQ*vec2(uWide,1.))*.85);
  float t=0.,far=0.,e=0.,ao=1.;vec3 p=vec3(0);bool table=d.y<-.0005&&uEye.y>-157.;
  if(table){
    t=max((-157.-uEye.y)/d.y,0.);p=uEye+d*t;float r=length(p.xz-vec2(0.,20.));far=exp(-r*r/300000.);
    // The base is a square with round corners, stood on its corner: near it the table is dark.
    vec2 q=vec2(p.x+p.z,p.x-p.z)*.7071;vec2 b=abs(q)-vec2(97.)+31.;e=length(max(b,0.))+min(max(b.x,b.y),0.)-31.;
    ao=mix(.16,1.,smoothstep(-6.,58.,e))*mix(.55,1.,smoothstep(-10.,8.,e));
  }
  if(uDay>.5){
    // By day: a bright sweep of paper. What falls on it is shadow, and the strips leave a breath of teal beside the machine.
    vec3 c=mix(uWall,uHalo,near);
    if(table){float sh=sun(p,vec3(0,1,0)),a=mix(1.,ao,.62),w=mix(1.,sh,.46);
      c*=mix(vec3(1.),mix(vec3(.44,.57,.60),vec3(1.),a*w),far);}
    o=vec4(c+(hash(gl_FragCoord.xy)-.5)*.006,0.);return;
  }
  // Behind the machine the strips leave light on the wall, and the light above a pool of it.
  vec3 c=uWall+uHalo*near;
  c+=(uRim*.012+uTop*.005)*exp(-pow(abs(d.y+.02)*2.6,2.));
  if(table){
    vec3 n=normalize(vec3(noise(p.xz*.09)-.5,0.,noise(p.xz*.09+40.)-.5)*.012+vec3(0,1,0));float r=length(p.xz-vec2(0.,20.));
    Mat m;m.metal=0.;m.f0=vec3(.04);m.a=.26;m.base=vec3(.017,.019,.020);
    vec3 l=lit(p,n,-d,m,vec4(ao*.8,0.,ao*.2,0.),sun(p,vec3(0,1,0)))*mix(1.,.42,smoothstep(60.,520.,r));
    c=mix(c,l+uWall*.6+uHalo*near*.5*ao,far);
    mirror=far*(.05+.62*pow(1.-max(-d.y,0.),4.));
  }
  o=vec4(grade(c)+(hash(gl_FragCoord.xy)-.5)*.012,mirror);
}`

/**
 * The print, from the job's own lines: each is a bead between two points of the printer's millimetres, hanging from the
 * glass. far: how much line there is up to its end, for what is still hot.
 */
export const pathV = `${HEAD}
layout(location=0) in vec3 a;layout(location=1) in vec3 b;layout(location=2) in float far;
layout(location=3) in vec2 dimensions;out float vHalf,vLow;
uniform mat4 uView,uAt;uniform vec3 uLook,uBead;uniform float uFat,uFlip;out vec3 vP,vD,vW;out vec2 vS;out float vFar,vZ;
void main(){
  int corner=gl_VertexID&3;bool end=corner>1;float s=(corner&1)==0?-1.:1.;
  vec2 halfSize=dimensions.y>0.?dimensions*.5:uBead.xy;
  vHalf=halfSize.y;
  // z is the nozzle's height for this line; the bead's middle is half a layer above it.
  vec3 A=vec3(a.x-100.,-a.z+halfSize.y,a.y-90.),B=vec3(b.x-100.,-b.z+halfSize.y,b.y-90.);
  vec3 d=B-A;float l=length(d);d=l>1e-4?d/l:vec3(1,0,0);
  A=(uAt*vec4(A,1.)).xyz;B=(uAt*vec4(B,1.)).xyz;d=mat3(uAt)*d;
  vec3 v=normalize(uLook-(A+B)*.5),side=cross(d,v);float k=length(side);side=k>1e-3?side/k:vec3(0,1,0);
  float r=max(length(vec2(side.y*halfSize.y,sqrt(max(1.-side.y*side.y,0.))*halfSize.x)),uFat);
  vP=(end?B+d*halfSize.x*.7:A-d*halfSize.x*.7)+side*r*s;vD=side*s;
  vec3 w=cross(d,vec3(0,1,0));w=length(w)>.05?normalize(w):v;if(dot(w,v)<0.)w=-w;
  // The first layer, seen from above through the glass, faces up.
  if(a.z<=halfSize.y*2.+.02&&v.y>.12)w=normalize(mix(w,vec3(0,1,0),.9));
  vW=w;vS=vec2(s,halfSize.y*2./max(r*2.,1e-3));vFar=far-(end?0.:l);vZ=b.z;
  // How far it stays from the glass: a line with a size of its own reaches down by its height, so a thick purge line touches it.
  vLow=dimensions.y>0.?max(b.z-dimensions.y,0.):b.z;
  vec4 q=vec4(vP,1.);if(uFlip>0.)q.y=-314.-q.y;gl_Position=uView*q;
}`
export const pathF = (light: string) => `${HEAD}${light}
in vec3 vP,vD,vW;in vec2 vS;in float vFar,vZ;out vec4 o;uniform float uNow,uHigh,uFresh,uLit,uFat,uSeen,uNear;uniform vec3 uInk;in float vHalf,vLow;
void main(){
  // Over the satin glass once more: what touches it from below stays clear, what hangs further from it is lost in it.
  float near=uNear>0.?exp(-vLow/uNear):1.;if(near<.04)discard;
  if(uSeen<1.&&ign(gl_FragCoord.xy)>=uSeen)discard;
  vec3 v=normalize(uEye-vP),w=normalize(vW),n;float s=clamp(vS.x,-1.,1.);
  // Beads while they are wider than a pixel, a smooth wall when they are not.
  float amp=1.-smoothstep(.20,.50,uFat/vHalf);
  n=normalize(w*sqrt(max(1.-s*s*.92,.05))+normalize(vD*sign(s+1e-6))*s*.95*amp);
  // Finer than a pixel the layers would only flicker: then as many of them make one ridge as it takes to be seen.
  float every=max(ceil(uFat*5.6/(vHalf*2.)),1.)*vHalf*2.,g=fract(vZ/every-.25)-.5,far=(1.-amp)*(1.-abs(w.y));
  n=normalize(n+vec3(0,1,0)*g*1.15*far);
  if(dot(n,v)<0.)n=normalize(n-v*dot(n,v)*1.02);
  float bead=mix(1.,1.-.62*pow(abs(s),3.),amp)*(1.-.50*pow(abs(g*2.),3.)*far);
  Mat m;m.metal=0.;m.f0=vec3(.045);m.a=.26;m.base=uInk*mix(1.,.74,uDay);
  vec3 c=lit(vP,n,v,m,vec4(.93*bead,0,0,0),sun(vP,w));
  // The nozzle's light in the plastic: near it the wall glows through.
  vec3 T=uNoz-vP;float q=dot(T,T);float e=1./(1.+q*.00075),up=max(vZ-uHigh+44.,0.)/44.;
  c+=uLit*WARM*mix(uInk*1.4+.06,vec3(.95,.56,.30),smoothstep(.10,.8,e))*e*up*up*(.35+.65*bead);
  // Just laid, it is still hot.
  float age=max(uNow-vFar,0.);
  c+=vec3(2.,.84,.18)*HOT*(exp(-age*.045)*.55+exp(-age*.0045)*.07)*uFresh;
  o=vec4(grade(c)*near,near);
}`
/** Light spills from the line while it is hot: a wide soft band along the last of it. */
export const haloF = `${HEAD}
in vec3 vP,vD,vW;in vec2 vS;in float vFar,vZ;out vec4 o;uniform float uNow,uFresh;
void main(){float age=max(uNow-vFar,0.),k=exp(-vS.x*vS.x*4.5)*(1.-smoothstep(.8,1.,abs(vS.x)))*exp(-age*.03)*uFresh*.065;
  o=vec4(vec3(.62,.235,.045)*k*(uDay>.5?1.3:1.),uDay*k*.9);}`

/**
 * The glass: satin on its faces, sea green on its edges. g: 0 a face, 1 an edge; the rest is where on it. With `satin` it
 * softens the picture behind it (uBehind, with smaller and smaller copies of it); without, it lays a veil over that.
 */
export const glassV = `${HEAD}
layout(location=0) in vec3 p;layout(location=1) in vec3 n;layout(location=2) in vec3 g;uniform mat4 uView,uAt;uniform float uFlip;out vec3 vP,vN,vG,vO;
void main(){vec4 w=uAt*vec4(p,1.);vP=w.xyz;vN=mat3(uAt)*n;vG=g;vO=p;if(uFlip>0.)w.y=-314.-w.y;gl_Position=uView*w;}`
export const glassF = (light: string, satin: boolean) => `${HEAD}${satin ? '#define SATIN\n' : ''}${light}
in vec3 vP,vN,vG,vO;out vec4 o;uniform float uK,uPlain,uPx;uniform vec4 uHeadBox;uniform vec3 uWarm,uGlowOne;uniform sampler2D uMark,uBehind;
void main(){
  vec3 v=normalize(uEye-vP),n=normalize(vN);if(dot(n,v)<0.)n=-n;float nv=max(dot(n,v),.02),fr=.04+.96*pow(1.-nv,5.);
  vec3 r=reflect(-v,n),T=uNoz-vP;float heat=1./(1.+dot(T,T)*.0016);
  if(vG.x>.5){
    float e=abs(vG.y*2.-1.),line=smoothstep(.55,1.,e),run=pow(.5+.5*sin(vG.z*4.3+dot(vP,vec3(.021,0,.017))+.4),3.);
    vec3 c;float a;
    if(uDay>.5){c=mix(vec3(.018,.17,.155),vec3(.16,.55,.52),line*.65+run*.25);a=.80;c+=vec3(.9,1.,.98)*pow(run,3.)*line*.35;}
    else{c=vec3(.045,.17,.15)*(uRim*(.24+.46*run)+uTop*.16)+vec3(.62,.96,.9)*line*(uRim*(.16+.80*run)+uTop*.10);a=.72;}
    // Warmth is an amber line along the lower rim, where the print hangs; above it the glass stays green.
    float low=smoothstep(.42,.95,vG.y);c=mix(c,uWarm*(.35+1.5*low),clamp(uWarm.r*2.6,0.,1.)*low);
    c+=uHeat*heat*vec3(.5,.28,.10)+uGlowOne*(.10+.35*line);
    o=vec4(grade(c)*a/.72*.72,a)*uK;
    if(uDay>.5)o=vec4(grade(c)*a,a)*uK;
  }else{
    // One face alone, the one that is looked at: what is printed on the plate is read from above, and mirrored from below.
    if(dot(vN,v)<0.)discard;
    vec4 mark=texture(uMark,vec2(vO.x/200.+.5,vO.z/180.+.5));
    vec3 k=normalize(uKey-vP);
#ifdef SATIN
    if(uPlain<.5){
      // The glass is satin: what is behind it is soft, the more so the further away it is. How far, down to the toolhead, the
      // base or the table.
      vec3 d=-v;float t=d.y<-.02?(-157.-vP.y)/d.y:260.;
      if(d.y<-.02){vec3 b=vP+d*((-107.-vP.y)/d.y);if(abs(b.x)+abs(b.z)<137.)t=(-107.-vP.y)/d.y;b=vP+d*((-70.2-vP.y)/d.y);if(uHeadBox.w>.5&&abs(b.x-uHeadBox.x)<37.&&abs(b.z-uHeadBox.y)<51.)t=min(t,(-70.2-vP.y)/d.y);}
      float rough=clamp(abs(t)*.060+.35,.5,9.)*uPx,turn=ign(gl_FragCoord.xy)*6.2831853,lod=max(log2(rough*.62),0.);vec2 px=1./vec2(textureSize(uBehind,0));vec3 c=vec3(0);
      vec2 grit=vec2(noise(vO.xz*3.1),noise(vO.xz*3.1+31.))-.5;
      for(int i=0;i<12;i++){float g=float(i)*2.4+turn;c+=textureLod(uBehind,(gl_FragCoord.xy+(vec2(cos(g),sin(g))*sqrt((float(i)+.5)/12.)+grit*.8)*rough)*px,lod).rgb;}
      c/=12.;
      float grain=noise(vO.xz*2.3)*.5+noise(vO.xz*5.9)*.5-.5,shine=lobe(dot(r,k),.40,.34,nv);
      if(uDay>.5){c=mix(c,vec3(.865,.905,.90),.30)+grain*.030+shine*fr*.9;c=mix(c,vec3(1.,.62,.30),clamp(heat*uHeat.r*.10,0.,.4))+uWarm*.05;}
      else{
        vec3 ra=normalize(strip(vP,r,uRimA,230.)),rb=normalize(strip(vP,r,uRimB,210.));
        vec3 veil=vec3(.60,.74,.74)*(uTop*(.050+.030*grain)+uRim*(.020+.016*grain))+fr*(uTop*.8*lobe(dot(r,k),.40,.34,nv)+uRim*1.1*(lobe(dot(r,ra),.12,.30,nv)+lobe(dot(r,rb),.12,.30,nv)));
        c=c*.80+grade((veil+uHeat*heat*vec3(.030,.013,.004)+uWarm*.005));
      }
      c+=uGlowOne*.05;c=c*(1.-mark.a)+mark.rgb*(uDay>.5?1.:.42);
      o=vec4(c,1.)*uK;return;
    }
#endif
    // Simply drawn: a veil over what is behind it, and the same print.
    float shine=lobe(dot(r,k),.40,.30,nv);vec3 c;float a;
    if(uDay>.5){c=mix(vec3(.80,.86,.855),vec3(1.),clamp(shine*fr*6.,0.,1.))+uWarm*.05;c=mix(c,vec3(1.,.62,.30),clamp(heat*uHeat.r*.10,0.,.4));a=.40+.4*fr;}
    else{c=grade((vec3(.60,.74,.74)*(uTop*.20+uRim*.09)+fr*uTop*.8*shine+uHeat*heat*vec3(.030,.013,.004)+uWarm*.005));a=.30+.3*fr;}
    if(uPlain>.5)a*=.5;
    c+=uGlowOne*.08;
    o=vec4(c*a*(1.-mark.a)+mark.rgb*(uDay>.5?1.:.42),a*(1.-mark.a)+mark.a)*uK;
  }
}`
/**
 * The strips' light in the plate's satin glass: two broad bands over the trough, the broader and the weaker the higher the
 * plate is, with the toolhead's shadow in them. Laid over the glass, so that it can change alone. uSeen: how much of it shows.
 */
export const shineV = `${HEAD}
layout(location=0) in vec2 q;uniform mat4 uView;uniform vec3 uAt,uRight,uUpward;uniform vec2 uSize;out vec2 v;out vec3 vP;
void main(){v=q*2.-1.;vP=uAt+uRight*v.x*uSize.x+uUpward*v.y*uSize.y;gl_Position=uView*vec4(vP,1.);}`
export const shineF = `${HEAD}${LED}
in vec2 v;in vec3 vP;out vec4 o;uniform vec4 uHeadBox;uniform float uSeen;uniform sampler2D uMark;
void main(){
  float high=max(vP.y+107.,1.),z=clamp(vP.z,-104.,127.),wide=9.+high*.22,past=(vP.z-z)/(wide*1.6);
  vec3 l=vec3(0.);
  for(float side=-1.;side<2.;side+=2.){float x=(vP.x-side*15.)/wide;l+=led(vec3(side,0.,z))*exp(-x*x);}
  // Close over them it is plain to see; a hand's breadth higher little of it is left, as on a real plate.
  l*=exp(-past*past)/(1.+pow(high/40.,1.8))*(.86+.28*noise(v*vec2(230.,207.)));
  // The toolhead stands in it, softer the further it is from the glass.
  vec2 q=abs(vP.xz-uHeadBox.xy)-vec2(35.,51.);float d=length(max(q,0.))+min(max(q.x,q.y),0.);
  l*=mix(1.,smoothstep(-14.-high*.12,10.+high*.12,d),uHeadBox.w);
  // What is printed on the glass stays dark, and its rim is left free.
  l*=(1.-.8*texture(uMark,v*.5+.5).a)*(1.-smoothstep(.95,.995,max(abs(v.x),abs(v.y))))*uSeen*(1.-uPale);
  float m=max(l.r,max(l.g,l.b));if(m<.004)discard;
  float k=1.-exp(-m*(uDay>.5?.55:.42));o=vec4(pow(l/m,vec3(.56))*k,uDay>.5?k:k*.6);
}`
/** Round soft light, added on top. */
export const glowV = `${HEAD}
layout(location=0) in vec2 q;uniform mat4 uView;uniform vec3 uAt,uRight,uUpward;uniform vec2 uSize;out vec2 v;
void main(){v=q*2.-1.;gl_Position=uView*vec4(uAt+uRight*v.x*uSize.x+uUpward*v.y*uSize.y,1.);}`
export const glowF = `${HEAD}
in vec2 v;out vec4 o;uniform vec4 uTint;uniform float uSharp;
void main(){float d=length(v);float k=exp(-d*d*uSharp)*(1.-smoothstep(.75,1.,d));o=uTint*k;}`
/** A ring on the glass. uSharp: 0 a thin ring, 1 a disc. */
export const ringF = `${HEAD}
in vec2 v;out vec4 o;uniform vec4 uTint;uniform float uSharp;
void main(){float d=length(v),k=(1.-smoothstep(.80,1.,d))*mix(smoothstep(.55,.80,d),1.,uSharp);o=uTint*k;}`
/** Colours laid over the glass, smooth between the points they stand for. */
export const heightsF = `${HEAD}
in vec2 v;out vec4 o;uniform sampler2D uCells;uniform vec4 uTint;
// Blended over four by four cells, not two by two: there the slope would break at every cell's edge, and that is seen as a line.
vec4 cells(vec2 uv){
  vec2 n=vec2(textureSize(uCells,0)),q=uv*n-.5,f=fract(q);q-=f;
  vec2 a=(1.-f)*(1.-f)*(1.-f)/6.,b=(4.-6.*f*f+3.*f*f*f)/6.,d=f*f*f/6.,c=1.-a-b-d,s=a+b,t=c+d;
  vec2 l=(q+b/s-.5)/n,h=(q+1.5+d/t)/n;
  return (texture(uCells,vec2(l.x,l.y))*s.x+texture(uCells,vec2(h.x,l.y))*t.x)*s.y+(texture(uCells,vec2(l.x,h.y))*s.x+texture(uCells,vec2(h.x,h.y))*t.x)*t.y;
}
void main(){vec4 c=cells(v*.5+.5);float t=c.r*2.-1.;
  // Blue below, green level, red above, as the page's own marks (live-state.ts tapColour); through the middle without a crease.
  float low=t<0.?t*t*(3.+2.*t):0.,high=t>0.?t*t*(3.-2.*t):0.;
  low=mix(low,max(-t,0.),.5);high=mix(high,max(t,0.),.5);
  vec3 ink=vec3(.361,.788,.561)+low*(vec3(.290,.561,.878)-vec3(.361,.788,.561))+high*(vec3(.941,.420,.380)-vec3(.361,.788,.561));
  float k=c.a*uTint.a;o=vec4(ink*k,k);}`
/** A fan under its opening: seven swept blades round a hub. uTurn: radians. Or the foam that lies over one. */
export const fanF = `${HEAD}
in vec2 v;out vec4 o;uniform float uTurn,uFoam;uniform vec3 uTint3;
void main(){float r=length(v);if(r>1.)discard;
  // Under black foam nothing of a fan is seen: fine soft grain, darker where the rim of its opening keeps the light off.
  if(uFoam>.5){float k=noise(v*34.)*.55+noise(v*83.+7.)*.45;o=vec4(grade(uTint3*(.030+.075*k*k)*(1.-.45*smoothstep(.55,.95,r))+vec3(.0006)),1.);return;}
  float a=atan(v.y,v.x)-uTurn+r*1.1,b=abs(fract(a/6.2831853*7.)-.5)*2.;
  float blade=smoothstep(.30,.42,b)*smoothstep(.34,.38,r)*(1.-smoothstep(.93,.97,r)),hub=1.-smoothstep(.33,.36,r);
  // The light catches the raised edge of each blade.
  float edge=blade*smoothstep(.72,.98,b)*(.35+.65*r);
  vec3 c=uTint3*(blade*(.22+.18*b)+hub*(.34-.22*r)+edge*.9)+vec3(.0008);
  o=vec4(grade(c),1.);}`
/**
 * The kept picture with its depth, put back under what moves. The nozzle's light is not in it, since that moves too: it is
 * laid on here, by how far each point is from the nozzle, most on what hangs above it. uLit: how much, uHigh: the nozzle.
 * Nor is the strips' light in it, which breathes: alpha says how much of it a point sends on (bodyF). uStrips: lay it on.
 */
export const keptV = `${HEAD}
layout(location=0) in vec2 q;out vec2 v;void main(){v=q;gl_Position=vec4(q*2.-1.,0.,1.);}`
export const keptF = `${HEAD}
${LED}in vec2 v;out vec4 o;uniform sampler2D uPic,uDeep;uniform mat4 uBack;uniform vec3 uNoz,uInk;uniform float uLit,uStrips;
// What grade makes of light, back to the light.
vec3 ungraded(vec3 y){
  if(uPale>0.){float g=(dot(y,vec3(.3,.59,.11))-uPale*(uDay>.5?.50:.075))/(1.-.55*uPale);y=(y-uPale*(g*.45+(uDay>.5?.50:.075)))/max(1.-uPale,.05);}
  y=pow(clamp(y,0.,.995),vec3(2.2));vec3 a=2.51-2.43*y,b=.59*y-.03;
  return (b+sqrt(b*b+.56*a*y))/(2.*a);
}
void main(){
  o=texture(uPic,v);float d=texture(uDeep,v).r;gl_FragDepth=d;
  if(d>=1.)return;
  vec4 a=uBack*vec4(vec3(v,d)*2.-1.,1.);vec3 at=a.xyz/a.w;
  // Only where the light can fall (engine.ts STRIPS_LIGHT).
  if(uStrips>0.&&o.a<.998&&at.y>-137.&&at.y<-57.&&abs(at.x)<75.&&at.z>-160.&&at.z<184.)o.rgb=grade(withStrips(ungraded(o.rgb),at,1.-o.a));
  if(uLit<=0.)return;
  vec3 T=uNoz-at;float q=dot(T,T);if(q>14000.)return;
  float e=1./(1.+q*.00075),over=-T.y,up=max(44.-over,0.)/44.;
  vec3 g=over>-3.?mix(uInk*1.4+.06,vec3(.95,.56,.30),smoothstep(.10,.8,e))*e*up*up*.85:vec3(.07)/(1.+q*.0042);
  o.rgb=1.-(1.-o.rgb)*(1.-grade(WARM*uLit*g));
}`
