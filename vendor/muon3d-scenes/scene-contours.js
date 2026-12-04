function gt(r){return function(){r|=0,r=r+1831565813|0;var t=Math.imul(r^r>>>15,1|r);return t=t+Math.imul(t^t>>>7,61|t)^t,((t^t>>>14)>>>0)/4294967296}}var wt=[{x:.085,r:.1,ly:1.6,sk:.05,tier:1},{x:.26,r:.135,ly:1.75,sk:-.03,tier:.12},{x:.37,r:.052,ly:1.35,sk:.04,tier:.62},{x:.52,r:.07,ly:2.1,sk:-.05,tier:.28},{x:.69,r:.15,ly:1.85,sk:-.04,tier:1},{x:.875,r:.062,ly:1.3,sk:.05,tier:.6},{x:.99,r:.1,ly:1.9,sk:-.03,tier:.15}];function Mt(r){var t=[[1,0,1,0],[0,1,0,1],[1,0,0,1],[0,1,1,0]][Math.floor(r()*4)],a=t.map(function(h){return h?{r:.095+.055*r(),ly:1.5+.45*r(),tier:1}:{r:.05+.02*r(),ly:1.25+.2*r(),tier:.58+.06*r()}}),e=r()<.6?r()<.5?-1:1:0,n=e?Math.floor(r()*3):-1,l=[0,1,2].map(function(h){var p=r();return h!==n?.1+.05*p:t[h]===t[h+1]?.005+.02*p:-.03+.045*p}),i=e<0?.085+.03*r():-.03+.04*r(),o=e>0?.925+.02*r():.955+.05*r(),x=l[0]+l[1]+l[2],u=i,f=[];a.forEach(function(h){x+=2*h.r});var s=(o-i)/x;a.forEach(function(h,p){h.r*=s,h.x=u+h.r,u+=2*h.r+(p<3?l[p]*s:0),f.push(h)}),[0,1,2].forEach(function(h){if(h!==n){var p=a[h].x+a[h].r,m=a[h+1].x-a[h+1].r;f.push({x:.5*(p+m)+.02*(r()-.5),r:.5*(m-p)+.012+.058*r(),ly:1.6+.55*r(),tier:.12+.17*r()})}}),e&&f.push({x:e<0?.015-.02*r():.985+.02*r(),r:.085+.03*r(),ly:1.6+.55*r(),tier:.12+.17*r()}),f.forEach(function(h){h.sk=(r()<.5?-1:1)*(.03+.02*r())});var c=a.some(function(h){return h.x>.52&&h.x<.72}),w=a.some(function(h){return Math.min(h.x+h.r,.2)-Math.max(h.x-h.r,.11)>.045});return s>.86&&s<1.18&&c&&w?f.sort(function(h,p){return h.x-p.x}):null}function tt(r){var t=r.filter(function(n){return n.tier>=1}),a=r.filter(function(n){return n.tier>.5&&n.tier<1});function e(n){return Math.min.apply(null,t.map(function(l){return Math.abs(l.x-n.x)}))}return a.sort(function(n,l){return e(l)-e(n)}),t.concat(a.slice(0,3-t.length)).sort(function(n,l){return n.x-l.x})}var yt=.066,ut=6,N=1.22,ht=340,st=1280,rt=[.5,.4,.3,.22],F=[[.83,.17],[.46,.15],[.85,.54]],_t=[[0,.62],[2,.45],[2,.5]],kt=.031,at=.19,nt=.81,Et=.72,bt=.28,ct=1.1,Y=new Map;function T(r){var t=Y.get(r);if(t)return t;var a,e,n,l,i,o=gt(r),x=0,u,f;for(u=0,a=null;u<400&&!a;u++){var s=Mt(o),c=s&&tt(s);s&&c.some(function(d){return d.x>.08&&d.x<.24})&&c.some(function(d){return d.x>.56&&d.x<.74})&&(a=s)}a||(a=wt.map(function(d){return Object.assign({},d)})),e=tt(a);var w=a.length;for(a.forEach(function(d,M){d.ix=M,d.ph=o()*6.2832,d.hr=[],d.hi=[];var _=[],E=[],y=0,v=0;for(f=2;f<=5;f++)_.push(.27/f*(.4+o())),E.push(o()*6.2832),y+=_[f-2],v+=f*_[f-2];var A=Math.min(1,.41/y,1.22/v);for(f=0;f<4;f++)d.hr.push(A*_[f]*Math.cos(E[f])),d.hi.push(A*_[f]*Math.sin(E[f]));d.tau=Math.PI*.5*(d.ly+1)*d.r/yt,d.id=Math.floor(o()*5)}),u=0;u<w;u++){var h=a[u],p=a[(u+1)%w],m=Math.abs(p.x-p.r-(h.x+h.r));h.t0=x,h.gap=Math.min(1.7,.5+1.3*m),x+=h.tau+h.gap}n=x,l=o()*n,i=a.slice().sort(function(d,M){return d.tier-M.tier||d.ix-M.ix}),i.forEach(function(d,M){d.ord=M}),e.forEach(function(d){d.fo=d.tier>=1?.82-1.35*d.r:.74,d.fi=d.fo*(d.tier>=1?.62:.7)});var k={PEND:a,MAINS:e,ORDER:i,CYCLE:n,TOFF:l,PLANS:{},NPLAN:0};return Y.set(r,k),Y.size>8&&Y.delete(Y.keys().next().value),k}function At(r){var t=r.ORDER,a=r.CYCLE,e=r.TOFF;function n(i){var o=(Math.round(i*1e5)/1e5).toString();return/[.e]/.test(o)?o:o+".0"}function l(i,o){return"const vec4 "+i+"[NP] = vec4[NP]("+t.map(function(x){return"vec4("+o(x).map(n).join(", ")+")"}).join(", ")+`);
`}return"#define NP "+t.length+`
const float CYCLE = `+n(a)+`;
const float TOFF = `+n(e)+`;
const float GAM = `+n(N)+`;
const float MIN_W = `+n(ht)+`;
const float POP_W = `+n(st)+`;
`+l("PA",function(i){return[i.x,i.r,i.ly,i.tier]})+l("PB",function(i){return[i.ph,i.t0,i.tau,i.id]})+l("HR",function(i){return i.hr})+l("HI",function(i){return i.hi})}function Pt(r,t,a){return r+(t-r)*a}function X(r){return r<0?0:r>1?1:r}function L(r,t){return 1+.007*Math.sin(.17*t+r.ph*2.3)}function $(r){function t(a){return function(e){for(var n=T(e.seedInt),l=e.t+n.TOFF,i=[0,0,0,0],o=0;o<4;o++)n.ORDER[a+o]&&(i[o]=r(n.ORDER[a+o],l));return i}}return[t(0),t(4)]}function J(r,t){return r.sk+.012*Math.sin(.21*t+r.ph*1.3)}function Z(r,t){return .16*Math.sin(.13*t+r.ph*1.7)}var et=$(J),it=$(Z),ot=$(L);function dt(r){var t=Math.max(r.width,r.family==="popup"?st:ht),a=Math.max(r.height,t*.625),e=X((a/t-.625)/.85);return{VW:t,SC:t*(1+.3*e),LY:1+.55*e,sp0:Math.min(4.6+.0063*t,14),H:r.height,deep:Math.max(.8*r.height-4,12),speed:kt*t,room:4.5+B(.0035*t,1.5,3.5),top:Math.min(.2*r.height,.019*t)}}function R(r,t){return(r%t+t)%t}function B(r,t,a){return r<t?t:r>a?a:r}function K(r,t){return r.r*t.SC/(t.sp0*Pt(.74,1.12,r.tier))}function It(r,t){for(var a=.5*(r+1),e=.5*(r-1),n=0,l=Math.PI,i=(1-t)*a*Math.PI,o,x=0;x<22;x++)o=.5*(n+l),a*o+e*Math.sin(o)*Math.cos(o)<i?n=o:l=o;return .5*(n+l)}function I(r,t,a,e,n){var l=r.ly*t.LY,i=Math.pow(Math.max(e,.001),N),o=It(l,n),x=Math.cos(o),u=Math.sin(o),f=0,s=0,c;for(c=0;c<4;c++){var w=(c+2)*o,h=Math.cos(w),p=Math.sin(w);f+=r.hr[c]*h-r.hi[c]*p,s+=r.hr[c]*p+r.hi[c]*h}var m=Z(r,a)+.6*(1-i),k=1-.5*m*m*(1-m*m/12),d=m*(1-m*m/6),M=Math.max(1+Math.min(i,1.5)*u*(k*f-d*s),.4),_=i*M;for(c=0;c<4;c++)_=i*M*(1+.016*Math.sin(.42*a+r.ph-3.6*_));var E=r.r*t.SC*L(r,a)*_,y=E*u*l;return[r.x*t.VW+E*x+J(r,a)*y,y]}function ft(r,t,a){for(var e=0;e<4;e++){var n=I(r,t,0,Math.pow(a,1/N),.5)[1];n>t.deep&&(a*=t.deep/n)}return a}function z(r,t,a,e,n,l){var i=K(t,a),o=(l-t.t0)/r.CYCLE,x=Math.floor(o),u=o-x,f=Math.min(Math.ceil(1.6-i+u),0),s=B(Math.round((Math.pow(e,1/N)-1)*i+u),f,0),c=s;return n&&(c=B(Math.round((Math.pow(n,1/N)-1)*i+u),f,0),c>=s&&(c=s-1,c<f&&(c=f,s=Math.min(f+1,0)))),[s+x,c+x]}function j(r,t,a,e,n){var l=(n-t.t0)/r.CYCLE,i=Math.floor(l),o=e-i;return{m:o,fe1:1+(o-(l-i))/K(t,a)}}function H(r,t,a,e,n){var l=t.ly*a.LY,i=n[0]-t.x*a.VW-J(t,e)*n[1],o=n[1]/l,x=Math.hypot(i,o)||1e-6,u=x/(t.r*a.SC*L(t,e));if(u>1.95)return null;var f=i/x,s=o/x,c=f*f-s*s,w=2*f*s,h=0,p=0,m,k=u,d=(e-t.t0)/r.CYCLE;for(m=0;m<4;m++){h+=t.hr[m]*c-t.hi[m]*w,p+=t.hr[m]*w+t.hi[m]*c;var M=c*f-w*s;w=c*s+w*f,c=M}var _=1+.016*Math.sin(.42*e+t.ph-3.6*u),E=Z(t,e);for(m=0;m<3;m++){var y=E+.6*(1-k),v=1-.5*y*y*(1-y*y/12),A=y*(1-y*y/6);k=u/(_*Math.max(1+Math.min(k,1.5)*s*(v*h-A*p),.4))}return(Math.pow(Math.max(k,.001),1/N)-1)*K(t,a)+d-Math.floor(d)}function Nt(r,t,a,e){if(e[0]<8||e[0]>a.VW-8)return!1;for(var n=t.ord+1;n<r.ORDER.length;n++){var l=r.ORDER[n],i=H(r,l,a,0,e);if(i!==null){var o=H(r,l,a,0,[e[0]+.5,e[1]]),x=H(r,l,a,0,[e[0],e[1]+.5]);if(o!==null&&x!==null&&(1-i)/Math.max(2*Math.hypot(o-i,x-i),1e-5)+a.room>0)return!1}}return!0}function S(r,t,a,e){for(var n=Math.pow(a,1/N),l=0;l<12&&Math.abs(e-.5)>.1&&I(r,t,0,n,e)[1]<t.top;l++)e+=e<.5?.03:-.03;return e}function lt(r,t,a,e,n,l){for(var i=Math.pow(e,1/N),o=.6/K(t,a),x=0;x<=6;x++)for(var u=-1;u<=1;u++)if(!Nt(r,t,a,I(t,a,0,i+u*o,n+(l-n)*x/6)))return!1;return!0}function xt(r,t){var a=t.VW+"|"+t.H+"|"+t.SC;if(r.PLANS[a])return r.PLANS[a];++r.NPLAN>40&&(r.PLANS={},r.NPLAN=1);var e={};return r.MAINS.forEach(function(n){e[n.ix]=!0}),r.PLANS[a]=r.MAINS.map(function(n,l){var i=ft(n,t,n.fo),o=0,x,u,f,s=null;for(x=0;x<4&&!lt(r,n,t,i,at,nt);x++)i*=.82;var c=n.fi*i/n.fo,w=r.PEND.filter(function(v){return!e[v.ix]&&Math.abs(v.x-n.x)<.3}).sort(function(v,A){return Math.abs(v.x-n.x)-Math.abs(A.x-n.x)}).slice(0,3);for(x=0;x<w.length&&!s;x++)for(u=0;u<rt.length&&!s;u++)for(f=0;f<F.length&&!s;f++){var h=w[x],p=h.x>n.x,m=ft(h,t,rt[u]),k=S(h,t,m,p?F[f][0]:1-F[f][0]),d=S(h,t,m,p?F[f][1]:1-F[f][1]);Math.abs(d-k)>.24&&lt(r,h,t,m,k,d)&&(s={p:h,f:m,a0:k,a1:d,way:p?1:-1})}s||(s={p:n,f:.5*(i+c),a0:S(n,t,.5*(i+c),.8),a1:S(n,t,.5*(i+c),.2),way:1}),e[s.p.ix]=!0;var M=function(v){return s.way>0?v:1-v},_={still:_t[l%3]},E=[{p:n,f:i,pair:[i,c],which:0,a0:S(n,t,i,M(at)),a1:S(n,t,i,M(nt))},{p:s.p,f:s.f,pair:[s.f,0],which:0,a0:s.a0,a1:s.a1},{p:n,f:c,pair:[i,c],which:1,a0:S(n,t,c,M(Et)),a1:S(n,t,c,M(bt))}];E.forEach(function(v,A){var P=E[(A+1)%3],C=Math.abs(v.a1-v.a0),O=Math.PI*.5*(v.p.ly*t.LY+1)*v.p.r*t.SC*v.f*C,W=I(v.p,t,0,Math.pow(v.f,1/N),v.a1),g=I(P.p,t,0,Math.pow(P.f,1/N),P.a0);v.t0=o,v.dur=B(O/t.speed,4.4,9),v.sw=B(.9+Math.hypot(g[0]-W[0],g[1]-W[1])/(3*t.speed),ct+.2,3),v.warm=(v.a1<v.a0?-1:1)*O/(C*Math.min(.12*t.VW,.8*O)),v.ramp=Math.min(.3,.6/v.dur),o+=v.dur+v.sw});var y=E[_.still[0]];return{legs:E,T:o,off:y.t0+_.still[1]*y.dur}})}function mt(r,t){var a=r.ramp,e=2*a*(1-a);return t<a?t*t/e:t>1-a?1-(1-t)*(1-t)/e:(t-.5*a)/(1-a)}var V=typeof WeakMap=="function"?new WeakMap:null;function q(r,t){var a=V&&t.el?V.get(t.el):null;if(a&&a.t===t.t&&a.w===t.width&&a.h===t.height&&a.f===t.family)return a.v;var e=dt(t),n=t.t+r.TOFF,l={ring:{},fly:[],on:[0,0,0]};return xt(r,e).forEach(function(i,o){var x=R(t.t-ut+i.off,i.T);l.fly[o]=[0,0,0,0],i.legs.forEach(function(u,f){var s=R(x-u.t0,i.T),c=s/u.dur,w=s-u.dur,h=j(r,u.p,e,z(r,u.p,e,u.pair[0],u.pair[1],n-s)[u.which],n),p;if(c<=1?p=2:(p=1-X(w/ct),p*=p*(3-2*p)),p>0&&!(l.ring[u.p.ix]&&l.ring[u.p.ix].el<s)&&(l.ring[u.p.ix]={el:s,u:[h.m+u.a0,c<=1?u.a0+(u.a1-u.a0)*mt(u,c):u.a1,u.warm,p]}),w>0&&w<u.sw){var m=i.legs[(f+1)%3],k=j(r,m.p,e,z(r,m.p,e,m.pair[0],m.pair[1],n-w+u.sw)[m.which],n),d=I(u.p,e,n,h.fe1,u.a1),M=I(m.p,e,n,k.fe1,m.a0),_=Math.hypot(M[0]-d[0],M[1]-d[1]),E=.5*(d[1]+M[1]),y=Math.max(Math.min(E+B(.2*_+6,8,.07*e.VW),e.H-10),E+2),v=.5*(d[0]+M[0]),A=2*y-E,P=w/u.sw,C=function(g){g=X(g),g=g*g*(3-2*g);var b=1-g;return[b*b*d[0]+2*g*b*v+g*g*M[0],b*b*d[1]+2*g*b*A+g*g*M[1]]},O=C(P),W=C(P-.3/u.sw);l.fly[o]=[O[0],O[1],W[0],W[1]],l.on[o]=1+Math.sin(Math.PI*P)}})}),V&&t.el&&V.set(t.el,{t:t.t,w:t.width,h:t.height,f:t.family,v:l}),l}function Tt(r){return function(t){var a=T(t.seedInt),e=a.ORDER[r],n=e?q(a,t).ring[e.ix]:null;return n?n.u:[0,0,0,0]}}function Q(r){return function(t){return q(T(t.seedInt),t).fly[r]}}function G(r){return function(t){var a=/([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(t.colors[r]||"");return a?[a[1]/255,a[2]/255,a[3]/255]:t.colors.lin[r].map(function(e){return e<=.0031308?e*12.92:1.055*Math.pow(e,1/2.4)-.055})}}function Ot(r){var t=1.04+.34*Math.sin(.11*(r.t+T(r.seedInt).TOFF)+1.2);return[Math.cos(t),Math.sin(t)]}function St(r){var t=T(r),a=t.ORDER,e="uniform vec4 "+a.map(function(l,i){return"u_tr"+i}).join(", ")+";",n="vec4 TR[NP] = vec4[NP]("+a.map(function(l,i){return"u_tr"+i}).join(", ")+");";return At(t)+`
uniform vec3 u_sbg, u_sfg, u_smu, u_sac, u_flyOn;
uniform vec4 u_leanA, u_leanB, u_driftA, u_driftB, u_swellA, u_swellB, u_fly0, u_fly1, u_fly2;
${e}
uniform vec2 u_light;
const float PI = 3.14159265;
vec3 toLin(vec3 c){ return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
float pick(vec4 A, vec4 B, int i){ return i < 4 ? A[i] : B[i - 4]; }
/* acos without trig (Abramowitz and Stegun 4.4.45, good to 1e-4) */
float acosA(float x){ float ax = min(abs(x), 1.0), r = sqrt(1.0 - ax) * (1.5707288 + ax * (-0.2121144 + ax * (0.0742610 - 0.0187293 * ax))); return x < 0.0 ? PI - r : r; }
/* 1 inside the text rect, 0 well outside, with a wide feather measured in pixels (the same in x and y, so no seam) */
float calm(vec2 p, vec2 S){
  if (u_quiet.z <= 0.0 || u_quiet.w <= 0.0) return 0.0;
  vec2 lo = u_quiet.xy * S, hi = lo + u_quiet.zw * S, d = max(lo - p, p - hi);
  float o = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  float fe = clamp(0.22 * min(S.x, S.y), 16.0, 72.0);
  return 1.0 - smoothstep(-0.25 * fe, fe, o);
}
/* a trace swinging to its next ring: the point and a short tail. g = the point, the tail's end; on = 0, or 1 + lift */
float fly(vec2 P, vec4 g, float on){
  if (on <= 0.0) return 0.0;
  float lift = on - 1.0;
  vec2 pa = P - g.xy, ba = g.zw - g.xy;
  float td = length(pa), tk = 1.0 / (1.0 + td * td / 30.0);
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-3), 0.0, 1.0), ds = length(pa - ba * h);
  float tail = 0.45 * (1.0 - h) * (1.0 - h) * clamp((1.0 - ds) * u_px + 0.5, 0.0, 1.0);
  return max(max(mix(0.26, 0.18, lift) * tk * tk, clamp((2.2 - 0.4 * lift - td) * u_px + 0.5, 0.0, 1.0)), tail) * (1.0 - 0.2 * lift);
}
void main(){
  vec2 S = u_res / u_px, P0 = pxTop(), P = P0;
  /* the one composition: as wide as the slot (never under MIN_W), with a full-screen aspect; the slot is a crop of it */
  float VW = max(S.x, u_family == 3.0 ? POP_W : MIN_W);
  float anchor = u_family == 3.0 ? mix(0.6, 0.12, clamp(mix(u_prev, u_step, u_stepMix) - 1.0, 0.0, 1.0)) : 0.6;
  P.x += (VW - S.x) * anchor;
  float VH = max(S.y, VW * 0.625);
  float tall = clamp((VH / VW - 0.625) / 0.85, 0.0, 1.0);
  float SC = VW * (1.0 + 0.3 * tall), LY = 1.0 + 0.55 * tall;       /* a tall slot gets longer drips */
  float sp0 = min(4.6 + 0.0063 * VW, 14.0);                           /* ring spacing, design px */
  float wS = u_px * mix(0.84, 1.0, smoothstep(340.0, 1100.0, VW));    /* a small slot gets slightly finer lines */
  float t = u_time + TOFF, ipx = 1.0 / u_px;
  float qz = calm(P0, S), lineQ = mix(1.0, 0.2, qz), tealQ = mix(1.0, 0.45, qz);
  lineQ *= mix(1.0, 0.55, smoothstep(0.45, 1.0, P0.y / S.y) * step(S.y + 1.0, VH));   /* a cropped band thins towards its lower edge */
  /* the pendants are worked out nearest first: acc is what is in front so far, see is how much still shows through it.
     Once a near pendant covers a pixel, the pendants it hides are skipped there. The result is the same as painting
     them far to near, and it costs less */
  vec3 acc = vec3(0.0); float see = 1.0;
  ${n}
  for (int i = NP - 1; i >= 0; i--) {
    if (see < 0.003) continue;
    vec4 a = PA[i], b = PB[i], tr = TR[i];
    float tier = a.w, R = a.y * SC * pick(u_swellA, u_swellB, i), ly = a.z * LY;
    vec2 q = vec2(P.x - a.x * VW - pick(u_leanA, u_leanB, i) * P.y, P.y / ly);
    float rho = length(q), f0 = rho / R;
    if (f0 > 1.95) continue;
    float sk = pick(u_leanA, u_leanB, i), K = a.y * SC / (sp0 * mix(0.74, 1.12, tier));
    float u = (t - b.y) / CYCLE, fr = fract(u), grow = smoothstep(0.0, 1.0, fr * CYCLE / b.z);   /* how far this pendant's new ring has faded in */
    float cs = q.x / rho, sn = q.y / rho;
    /* the lobes: sum of A_k e^(i(k theta + phi_k)), k = 2..5, by recurrence (no trig), with its derivative in theta */
    vec4 hr = HR[i], hi = HI[i];
    vec2 ek = vec2(cs * cs - sn * sn, 2.0 * cs * sn);
    float X = 0.0, Y = 0.0, Xd = 0.0, Yd = 0.0;
    for (int k = 0; k < 4; k++) {
      float re = hr[k] * ek.x - hi[k] * ek.y, im = hr[k] * ek.y + hi[k] * ek.x, kk = float(k + 2);
      X += re; Y += im; Xd -= kk * im; Yd += kk * re;
      ek = vec2(ek.x * cs - ek.y * sn, ek.x * sn + ek.y * cs);
    }
    /* ring coordinate f: rho = R f B (1 + f sin(theta) G(theta, f)); the lobes grow with each ring and vanish at the plate.
       B is the breath: a slow wave that runs down the rings */
    float B = 1.0 + 0.016 * sin(0.42 * t + b.x - 3.6 * f0), d0 = pick(u_driftA, u_driftB, i);
    float f = f0, dl, cd, sd, G;
    for (int k = 0; k < 3; k++) {
      dl = d0 + 0.6 * (1.0 - f); cd = 1.0 - 0.5 * dl * dl * (1.0 - dl * dl / 12.0); sd = dl * (1.0 - dl * dl / 6.0);
      G = cd * X - sd * Y; f = f0 / (B * max(1.0 + min(f, 1.5) * sn * G, 0.4));
    }
    dl = d0 + 0.6 * (1.0 - f); cd = 1.0 - 0.5 * dl * dl * (1.0 - dl * dl / 12.0); sd = dl * (1.0 - dl * dl / 6.0);
    G = cd * X - sd * Y;
    float Gt = cd * Xd - sd * Yd, Gf = 0.6 * (sd * X + cd * Y), fc = min(f, 1.5);
    float M = B * max(1.0 + fc * sn * G, 0.4), den = max(M + fc * B * sn * (G + fc * Gf), 0.3);
    float f_th = -f * B * fc * (cs * G + sn * Gt) / den;
    vec2 grho = vec2(cs, -sk * cs + sn / ly), gth = vec2(-sn, sn * sk + cs / ly) / rho;   /* per design px, y down */
    float fs = max(f, 1e-3), fe1 = pow(fs, 1.0 / GAM);                 /* ring k of K sits at f = (k / K)^GAM */
    vec2 gx = (grho / (R * den) + f_th * gth) * (K * fe1 / (GAM * fs)) * ipx;   /* gradient of the ring index, per device px */
    float gd = max(length(gx), 1e-5);
    float xi = (fe1 - 1.0) * K + fr;                                   /* rings sit on the integers; 1 is the new ring */
    /* the pendant hides what hangs behind it, with a clear halo around its outline */
    float halo = u_px * mix(2.5, 4.5, tier);
    float cover = max(clamp(-xi / gd + halo + 0.5, 0.0, 1.0), grow * clamp((1.0 - xi) / gd + halo + 0.5, 0.0, 1.0));
    /* the rings: hairline on the lit side, bold on the shadow side; every fifth is an index contour */
    float m = min(floor(xi + 0.5), 1.0), d = abs(xi - m) / gd, live = step(0.5, m);
    float sh = 0.5 + 0.5 * dot(gx / gd, u_light);
    float key = step(mod(m + floor(u) + b.w, 5.0), 0.5);
    float w = wS * mix(0.68, 1.55, sh * sh) * mix(0.8, 1.1, tier) * (1.0 + 0.3 * key);
    float al = mix(0.34, 0.88, sh) * mix(0.46, 1.0, tier) * (1.0 + 0.15 * key);
    al *= smoothstep(0.2, 1.4, fe1 * K) * mix(1.0, grow, live);
    /* the trace on this pendant: the stretch of its ring behind the point is warm, and the point itself */
    float hot = 0.0, pt = 0.0, mt = floor(tr.x);
    if (tr.w > 0.0 && abs(xi - mt) < max(0.5, 14.0 * u_px * gd)) {
      /* position along the ring, 0 at the left end on the plate .. 1 at the right end, about even in arc length */
      float Aa = 0.5 * (ly + 1.0), Bb = 0.5 * (ly - 1.0), dr = sign(tr.z);
      float ap = 1.0 - (Aa * acosA(cs) + Bb * cs * sn) / (Aa * PI);
      float ga = max((Aa + Bb * (cs * cs - sn * sn)) / (Aa * PI) * length(gth) * ipx, 1e-6);
      float back = (tr.y - ap) * dr, hk = 1.0 / (1.0 + 3.0 * back * back * tr.z * tr.z);   /* how far behind the point, in warm stretches */
      hot = step(abs(m - mt), 0.5) * clamp(back / ga + 0.5, 0.0, 1.0) * clamp((ap - tr.x + mt) * dr / ga + 0.5, 0.0, 1.0) * hk * hk * min(tr.w, 1.0);
      float dd = length(vec2((ap - tr.y) / ga, (xi - mt) / gd)) * ipx, gk = 1.0 / (1.0 + dd * dd / 30.0);   /* design px from the point */
      pt = step(1.5, tr.w) * max(0.26 * gk * gk, clamp((2.2 - dd) * u_px + 0.5, 0.0, 1.0));
    }
    vec3 lc = mix(mix(u_smu, u_sfg, mix(0.3, 1.0, tier)), u_sac, hot);
    al = mix(min(al, 1.0) * lineQ, 0.95 * tealQ, hot);
    w += hot * 0.5 * u_px;
    float la = clamp(0.5 * max(w, 1.0) + 0.5 - d, 0.0, 1.0) * min(w, 1.0) * al, pa = pt * tealQ;
    /* this pendant over whatever hangs behind it: the cover, then its line, then the point */
    acc += see * ((u_sbg * cover * (1.0 - la) + lc * la) * (1.0 - pa) + u_sac * pa);
    see *= (1.0 - cover) * (1.0 - la) * (1.0 - pa);
  }
  vec3 col = acc + see * u_sbg;
  /* the plate: a hairline along the top edge */
  col = mix(col, u_sfg, 0.3 * clamp((1.25 - P0.y) * u_px + 0.5, 0.0, 1.0));
  /* the traces that are swinging across to their next ring */
  col = mix(col, u_sac, max(fly(P, u_fly0, u_flyOn.x), max(fly(P, u_fly1, u_flyOn.y), fly(P, u_fly2, u_flyOn.z))) * tealQ);
  emit(toLin(col));
}`}var vt={u_sbg:G("bg"),u_sfg:G("fg"),u_smu:G("muted"),u_sac:G("accent"),u_leanA:et[0],u_leanB:et[1],u_driftA:it[0],u_driftB:it[1],u_swellA:ot[0],u_swellB:ot[1],u_fly0:Q(0),u_fly1:Q(1),u_fly2:Q(2),u_flyOn:function(r){return q(T(r.seedInt),r).on},u_light:Ot};for(D=0;D<8;D++)vt["u_tr"+D]=Tt(D);var D,Wt={id:"contours",name:"Hanging contours",idea:"Growth rings hang from the plate at three depths, shaded by line weight; three small teal traces run round the contours and swing down and across from one to the next. The composition is new on every page load. A banner shows the top band of one full-screen composition.",by:"scaffold: Sonnet; final design: Fable 5.2 (high)",origin:"jack",kind:"gl",families:["banner","popup","sheet"],seedInShader:!0,uniforms:vt,frag:St};function U(r){return dt({width:r.W,height:r.H,family:"banner"})}var pt=1;function Ct(r,t,a){var e=T(r),n=U(a),l=t+e.TOFF;function i(o,x){for(var u=x-ut+o.off,f=R(u,o.T),s=0,c=0;c<o.legs.length;c++)o.legs[c].t0<=f&&(s=c);return{j:s,tau:f,n:Math.floor(u/o.T)*o.legs.length+s}}return xt(e,n).map(function(o,x){var u=i(o,t),f=o.legs[u.j],s=u.tau-f.t0,c=s/f.dur,w=c<=1,h=s-f.dur,p,m,k=null,d=j(e,f.p,n,z(e,f.p,n,f.pair[0],f.pair[1],l-s)[f.which],l);if(w){var M=I(f.p,n,l,d.fe1,f.a0+(f.a1-f.a0)*mt(f,c));p=M[0],m=M[1],k=d.m}else{var _=o.legs[(u.j+1)%o.legs.length],E=j(e,_.p,n,z(e,_.p,n,_.pair[0],_.pair[1],l-h+f.sw)[_.which],l),y=I(f.p,n,l,d.fe1,f.a1),v=I(_.p,n,l,E.fe1,_.a0),A=Math.hypot(v[0]-y[0],v[1]-y[1]),P=.5*(y[1]+v[1]),C=Math.max(Math.min(P+B(.2*A+6,8,.07*n.VW),n.H-10),P+2),O=.5*(y[0]+v[0]),W=2*C-P,g=X(h/f.sw);g=g*g*(3-2*g);var b=1-g;p=b*b*y[0]+2*g*b*O+g*g*v[0],m=b*b*y[1]+2*g*b*W+g*g*v[1]}return{trace:x,legId:u.n-i(o,0).n,leg:w?"ring":"swing",visible:!0,x:p,y:m,pendant:f.p.ix,ring:k,outer:w&&k===pt}})}var Bt={pendants:function(r,t){var a=U(t);return T(r).PEND.map(function(e){return{ix:e.ix,x:e.x*a.VW,length:e.r*a.SC}}).sort(function(e,n){return e.x-n.x})},traces:Ct,ringIndexAt:function(r,t,a,e,n,l){var i=T(r),o=i.PEND.filter(function(x){return x.ix===e})[0];return o?H(i,o,U(t),a,[n,l]):null},OUTER_RING:pt};export{Bt as debug,Wt as default};
