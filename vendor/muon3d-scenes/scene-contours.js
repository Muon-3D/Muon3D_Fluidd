function tt(e){return function(){e|=0,e=e+1831565813|0;var t=Math.imul(e^e>>>15,1|e);return t=t+Math.imul(t^t>>>7,61|t)^t,((t^t>>>14)>>>0)/4294967296}}var et=[{x:.085,r:.1,ly:1.6,sk:.05,tier:1},{x:.26,r:.135,ly:1.75,sk:-.03,tier:.12},{x:.37,r:.052,ly:1.35,sk:.04,tier:.62},{x:.52,r:.07,ly:2.1,sk:-.05,tier:.28},{x:.69,r:.15,ly:1.85,sk:-.04,tier:1},{x:.875,r:.062,ly:1.3,sk:.05,tier:.6},{x:.99,r:.1,ly:1.9,sk:-.03,tier:.15}];function nt(e){var t=[[1,0,1,0],[0,1,0,1],[1,0,0,1],[0,1,1,0]][Math.floor(e()*4)],n=t.map(function(f){return f?{r:.095+.055*e(),ly:1.5+.45*e(),tier:1}:{r:.05+.02*e(),ly:1.25+.2*e(),tier:.58+.06*e()}}),a=e()<.6?e()<.5?-1:1:0,i=a?Math.floor(e()*3):-1,u=[0,1,2].map(function(f){var v=e();return f!==i?.1+.05*v:t[f]===t[f+1]?.005+.02*v:-.03+.045*v}),o=a<0?.085+.03*e():-.03+.04*e(),r=a>0?.925+.02*e():.955+.05*e(),c=u[0]+u[1]+u[2],h=o,l=[];n.forEach(function(f){c+=2*f.r});var d=(r-o)/c;n.forEach(function(f,v){f.r*=d,f.x=h+f.r,h+=2*f.r+(v<3?u[v]*d:0),l.push(f)}),[0,1,2].forEach(function(f){if(f!==i){var v=n[f].x+n[f].r,m=n[f+1].x-n[f+1].r;l.push({x:.5*(v+m)+.02*(e()-.5),r:.5*(m-v)+.012+.058*e(),ly:1.6+.55*e(),tier:.12+.17*e()})}}),a&&l.push({x:a<0?.015-.02*e():.985+.02*e(),r:.085+.03*e(),ly:1.6+.55*e(),tier:.12+.17*e()}),l.forEach(function(f){f.sk=(e()<.5?-1:1)*(.03+.02*e())});var s=n.some(function(f){return f.x>.52&&f.x<.72}),g=n.some(function(f){return Math.min(f.x+f.r,.2)-Math.max(f.x-f.r,.11)>.045});return d>.86&&d<1.18&&s&&g?l.sort(function(f,v){return f.x-v.x}):null}function V(e){var t=e.filter(function(i){return i.tier>=1}),n=e.filter(function(i){return i.tier>.5&&i.tier<1});function a(i){return Math.min.apply(null,t.map(function(u){return Math.abs(u.x-i.x)}))}return n.sort(function(i,u){return a(u)-a(i)}),t.concat(n.slice(0,3-t.length)).sort(function(i,u){return i.x-u.x})}var rt=.066,F=1.22,X=340,j=1280,N=1,Q=.6,at=[.35,.5,.65],it=.031,ot=1.1,b=new Map;function M(e){var t=b.get(e);if(t)return t;var n,a,i,u,o,r=tt(e),c=0,h,l;for(h=0,n=null;h<400&&!n;h++){var d=nt(r),s=d&&V(d);d&&s.some(function(x){return x.x>.08&&x.x<.24})&&s.some(function(x){return x.x>.56&&x.x<.74})&&(n=d)}n||(n=et.map(function(x){return Object.assign({},x)})),a=V(n);var g=n.length;for(n.forEach(function(x,w){x.ix=w,x.ph=r()*6.2832,x.hr=[],x.hi=[];var _=[],k=[],p=0,P=0;for(l=2;l<=5;l++)_.push(.27/l*(.4+r())),k.push(r()*6.2832),p+=_[l-2],P+=l*_[l-2];var S=Math.min(1,.41/p,1.22/P);for(l=0;l<4;l++)x.hr.push(S*_[l]*Math.cos(k[l])),x.hi.push(S*_[l]*Math.sin(k[l]));x.tau=Math.PI*.5*(x.ly+1)*x.r/rt,x.id=Math.floor(r()*5)}),h=0;h<g;h++){var f=n[h],v=n[(h+1)%g],m=Math.abs(v.x-v.r-(f.x+f.r));f.t0=c,f.gap=Math.min(1.7,.5+1.3*m),c+=f.tau+f.gap}i=c,u=r()*i,o=n.slice().sort(function(x,w){return x.tier-w.tier||x.ix-w.ix});var y={PEND:n,MAINS:a,ORDER:o,CYCLE:i,TOFF:u,PLANS:{},NPLAN:0};return b.set(e,y),b.size>8&&b.delete(b.keys().next().value),y}function lt(e){var t=e.ORDER,n=e.CYCLE,a=e.TOFF;function i(o){var r=(Math.round(o*1e5)/1e5).toString();return/[.e]/.test(r)?r:r+".0"}function u(o,r){return"const vec4 "+o+"[NP] = vec4[NP]("+t.map(function(c){return"vec4("+r(c).map(i).join(", ")+")"}).join(", ")+`);
`}return"#define NP "+t.length+`
const float CYCLE = `+i(n)+`;
const float TOFF = `+i(a)+`;
const float GAM = `+i(F)+`;
const float MIN_W = `+i(X)+`;
const float POP_W = `+i(j)+`;
`+u("PA",function(o){return[o.x,o.r,o.ly,o.tier]})+u("PB",function(o){return[o.ph,o.t0,o.tau,o.id]})+u("HR",function(o){return o.hr})+u("HI",function(o){return o.hi})}function B(e,t,n){return e+(t-e)*n}function K(e){return e<0?0:e>1?1:e}function W(e,t){return 1+.007*Math.sin(.17*t+e.ph*2.3)}function Y(e){function t(n){return function(a){for(var i=M(a.seedInt),u=a.t+i.TOFF,o=[0,0,0,0],r=0;r<4;r++)i.ORDER[n+r]&&(o[r]=e(i.ORDER[n+r],u));return o}}return[t(0),t(4)]}function L(e,t){return e.sk+.012*Math.sin(.21*t+e.ph*1.3)}function G(e,t){return .16*Math.sin(.13*t+e.ph*1.7)}var q=Y(L),z=Y(G),H=Y(W);function U(e){var t=Math.max(e.width,e.family==="popup"?j:X),n=Math.max(e.height,t*.625),a=K((n/t-.625)/.85);return{VW:t,SC:t*(1+.3*a),LY:1+.55*a,sp0:Math.min(4.6+.0063*t,14),speed:it*t}}function T(e,t){return(e%t+t)%t}function ft(e,t,n){return e<t?t:e>n?n:e}function R(e,t){return e.r*t.SC/(t.sp0*B(.74,1.12,e.tier))}function ut(e,t){for(var n=.5*(e+1),a=.5*(e-1),i=0,u=Math.PI,o=(1-t)*n*Math.PI,r,c=0;c<22;c++)r=.5*(i+u),n*r+a*Math.sin(r)*Math.cos(r)<o?i=r:u=r;return .5*(i+u)}function st(e,t,n,a,i){var u=e.ly*t.LY,o=Math.pow(Math.max(a,.001),F),r=ut(u,i),c=Math.cos(r),h=Math.sin(r),l=0,d=0,s;for(s=0;s<4;s++){var g=(s+2)*r,f=Math.cos(g),v=Math.sin(g);l+=e.hr[s]*f-e.hi[s]*v,d+=e.hr[s]*v+e.hi[s]*f}var m=G(e,n)+.6*(1-o),y=1-.5*m*m*(1-m*m/12),x=m*(1-m*m/6),w=Math.max(1+Math.min(o,1.5)*h*(y*l-x*d),.4),_=o*w;for(s=0;s<4;s++)_=o*w*(1+.016*Math.sin(.42*n+e.ph-3.6*_));var k=e.r*t.SC*W(e,n)*_,p=k*h*u;return[e.x*t.VW+k*c+L(e,n)*p,p]}function ht(e,t,n,a){var i=(a-t.t0)/e.CYCLE;return 1+(N-(i-Math.floor(i)))/R(t,n)}function ct(e,t,n,a,i){var u=t.ly*n.LY,o=i[0]-t.x*n.VW-L(t,a)*i[1],r=i[1]/u,c=Math.hypot(o,r)||1e-6,h=c/(t.r*n.SC*W(t,a));if(h>1.95)return null;var l=o/c,d=r/c,s=l*l-d*d,g=2*l*d,f=0,v=0,m,y=h,x=(a-t.t0)/e.CYCLE;for(m=0;m<4;m++){f+=t.hr[m]*s-t.hi[m]*g,v+=t.hr[m]*g+t.hi[m]*s;var w=s*l-g*d;g=s*d+g*l,s=w}var _=1+.016*Math.sin(.42*a+t.ph-3.6*h),k=G(t,a);for(m=0;m<3;m++){var p=k+.6*(1-y),P=1-.5*p*p*(1-p*p/12),S=p*(1-p*p/6);y=h/(_*Math.max(1+Math.min(y,1.5)*d*(P*f-S*v),.4))}return(Math.pow(Math.max(y,.001),1/F)-1)*R(t,n)+x-Math.floor(x)}function $(e,t){var n=t.VW+"|"+t.SC+"|"+t.LY;if(e.PLANS[n])return e.PLANS[n];++e.NPLAN>40&&(e.PLANS={},e.NPLAN=1);var a=e.MAINS.length;return e.PLANS[n]=e.MAINS.map(function(i,u){for(var o=[],r=0,c=0;c<a;c++){var h=e.MAINS[(u+c)%a],l=c%2,d=1-l,s=Math.PI*.5*(h.ly*t.LY+1)*h.r*t.SC,g=ft(s/t.speed,4.4,9),f=(d-l)*s/Math.min(.12*t.VW,.8*s);o.push({leg:"ring",p:h,a0:l,a1:d,t0:r,dur:g,warm:f,ramp:Math.min(.3,.6/g)}),o.push({leg:"offscreen",t0:r+g}),r+=g+Q}return{legs:o,T:r,off:u*r/a,still:at[u]*o[0].dur}})}function J(e,t){var n=e.ramp,a=2*n*(1-n);return t<n?t*t/a:t>1-n?1-(1-t)*(1-t)/a:(t-.5*n)/(1-n)}var E=typeof WeakMap=="function"?new WeakMap:null;function D(e,t){var n=E&&t.el?E.get(t.el):null;if(n&&n.t===t.t&&n.w===t.width&&n.h===t.height&&n.f===t.family&&n.seed===t.seedInt&&n.reduced===t.reducedMotion)return n.v;var a=U(t),i={ring:{},fly:[[0,0,0,0],[0,0,0,0],[0,0,0,0]],on:[0,0,0]};return $(e,a).forEach(function(u){var o=t.reducedMotion?u.still:T(t.t+u.off,u.T);u.legs.forEach(function(r){if(r.leg==="ring"){var c=T(o-r.t0,u.T),h=c/r.dur,l;h<1?l=2:(l=1-K((c-r.dur)/ot),l*=l*(3-2*l)),l>0&&!(i.ring[r.p.ix]&&i.ring[r.p.ix].el<c)&&(i.ring[r.p.ix]={el:c,u:[N+Math.min(r.a0,.999999),h<1?B(r.a0,r.a1,J(r,h)):r.a1,r.warm,l]})}})}),E&&t.el&&E.set(t.el,{t:t.t,w:t.width,h:t.height,f:t.family,seed:t.seedInt,reduced:t.reducedMotion,v:i}),i}function dt(e){return function(t){var n=M(t.seedInt),a=n.ORDER[e],i=a?D(n,t).ring[a.ix]:null;return i?i.u:[0,0,0,0]}}function O(e){return function(t){return D(M(t.seedInt),t).fly[e]}}function I(e){return function(t){var n=/([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(t.colors[e]||"");return n?[n[1]/255,n[2]/255,n[3]/255]:t.colors.lin[e].map(function(a){return a<=.0031308?a*12.92:1.055*Math.pow(a,1/2.4)-.055})}}function mt(e){var t=1.04+.34*Math.sin(.11*(e.t+M(e.seedInt).TOFF)+1.2);return[Math.cos(t),Math.sin(t)]}function xt(e){var t=M(e),n=t.ORDER,a="uniform vec4 "+n.map(function(u,o){return"u_tr"+o}).join(", ")+";",i="vec4 TR[NP] = vec4[NP]("+n.map(function(u,o){return"u_tr"+o}).join(", ")+");";return lt(t)+`
uniform vec3 u_sbg, u_sfg, u_smu, u_sac, u_flyOn;
uniform vec4 u_leanA, u_leanB, u_driftA, u_driftB, u_swellA, u_swellB, u_fly0, u_fly1, u_fly2;
${a}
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
  ${i}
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
}`}var Z={u_sbg:I("bg"),u_sfg:I("fg"),u_smu:I("muted"),u_sac:I("accent"),u_leanA:q[0],u_leanB:q[1],u_driftA:z[0],u_driftB:z[1],u_swellA:H[0],u_swellB:H[1],u_fly0:O(0),u_fly1:O(1),u_fly2:O(2),u_flyOn:function(e){return D(M(e.seedInt),e).on},u_light:mt};for(A=0;A<8;A++)Z["u_tr"+A]=dt(A);var A,vt={id:"contours",name:"Hanging contours",idea:"Growth rings hang from the plate at three depths, shaded by line weight; small teal traces run along the outer rings and pause offscreen between pendants. The composition is new on every page load. A banner shows the top band of one full-screen composition.",by:"scaffold: Sonnet; final design: Fable 5.2 (high)",origin:"jack",kind:"gl",families:["banner","popup","sheet"],seedInShader:!0,uniforms:Z,frag:xt};function C(e){return U({width:e.W,height:e.H,family:"banner"})}function gt(e,t,n){var a=M(e),i=C(n),u=t+a.TOFF;function o(r,c){for(var h=c+r.off,l=T(h,r.T),d=0,s=1;s<r.legs.length;s++)r.legs[s].t0<=l&&(d=s);return{j:d,tau:l,n:Math.floor(h/r.T)*r.legs.length+d}}return $(a,i).map(function(r,c){var h=o(r,t),l=r.legs[h.j],d=h.tau-l.t0,s=l.leg==="ring",g=s?l:r.legs[(h.j+1)%r.legs.length],f=s?u:u+Q-d,v=s?B(l.a0,l.a1,J(l,d/l.dur)):g.a0,m=st(g.p,i,f,ht(a,g.p,i,f),v);return{trace:c,legId:h.n-o(r,0).n,leg:l.leg,visible:s,x:m[0],y:s?m[1]:-16,pendant:g.p.ix,ring:s?N:null,outer:s}})}var pt={pendants:function(e,t){var n=C(t);return M(e).PEND.map(function(a){return{ix:a.ix,x:a.x*n.VW,length:a.r*n.SC}}).sort(function(a,i){return a.x-i.x})},traces:gt,ringIndexAt:function(e,t,n,a,i,u){var o=M(e),r=o.PEND.filter(function(c){return c.ix===a})[0];return r?ct(o,r,C(t),n+o.TOFF,[i,u]):null},OUTER_RING:N};export{pt as debug,vt as default};
