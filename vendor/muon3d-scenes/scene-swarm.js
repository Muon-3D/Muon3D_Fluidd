import{util as ot}from"./core.js";function Bt(t,a,_,f){function r(s,k){var n=t.createShader(s);if(t.shaderSource(n,k),t.compileShader(n),!t.getShaderParameter(n,t.COMPILE_STATUS)){var c=t.getShaderInfoLog(n);throw t.deleteShader(n),new Error(f+`: shader did not compile
`+c)}return n}var i=t.createProgram(),v=r(t.VERTEX_SHADER,a),b=r(t.FRAGMENT_SHADER,_);if(t.attachShader(i,v),t.attachShader(i,b),t.linkProgram(i),!t.getProgramParameter(i,t.LINK_STATUS))throw new Error(f+`: link failed
`+t.getProgramInfoLog(i));return t.deleteShader(v),t.deleteShader(b),i}function nt(t){return t.map(function(a){return a<=.0031308?12.92*a:1.055*Math.pow(a,1/2.4)-.055})}var kt="d09GMgABAAAAAAWoAAwAAAAAC/AAAAVYAAEAgwAAAAAAAAAAAAAAAAAAAAAAAAAABmAWi2AAUhEQCoQYg0wBNgIkAxwLEAAEIAWDHgcgG8EKCK4GbDcdg0A7aDGnQF5luXZ8IzHkvMt/3jqajpBklgdwHN/bPqjQyHNFUoKSFSIcLwv5kpIdyU3UpRty/p0NjYOCY0C3DgB02DZuWBEY+XzfM91DItk9bQtTKZJAIbOjGN6VBCAjmwD84LyWV1oRTu80/BP7/cqQiLx2K2KRmCnlHfRgSayKSf9D+pGhJV2X7n03hQ15idoao9z1qI/UEiL8t7O7dLdIDIYXP8ow+QgZWeNkGbLIOprVBQgt7V9n3ARdgBiyszKyZMtE0J4652mB1Emxubt/7wHPZGSnyTye3XCHVgCC4McU+jnkVtI/kFkg+WKQkvQXDRmQBTnpxkMBFEFJushQAVVQk046NEATtKSDDR3QlXYe9MEADKVNBGMwAVNplcEcLMBSWlSwBhuwlWYd7MEBHKUJgRM4g4s0WuEG7tLggCd4gbfUU4PqoAaoKXW0oDaoA+pKLT2oDxqAhpJhBI1BE9BUaphBc9ACtJRqVtAatAFtpYodtAcdpJIjdAKdQRep4ArdQHfQQ8p5Qi/QG4RIGSiEgXAQIaWQEAWiQYyU8IG+oB/ob64Y1gocrPgrRQiQCJLAACkUCIPAYDBECoTCMDAcjJB8kTAKjAZjhCcWxoHxYIJwJcIkMBlMEY5UmAamC1sGzASzwGxhyYG5YB6YL7QCWAgWgd+F8gP+BH+Bv4X0B/4F/4HFQiiBpWAZWC64ClgJVoHVgqmBtWCdoOphA9gINgmiGbaArWCbwNphB9gJdgmkG/aAvWCfgPrhADgIDolZw3AEHAXHxIxxOAFOimlTAJwBZ8WUOTgPLoCLYtISXAZXwFUxYQ2ugxvgphi3BbfBHXBXjNmD++ABeChGHcFjqDlpGHGa4+IsJ8V5Tr2IMewSXoHX4I0YcgvvwHvwQQx6hE/gM/giBrzCN/Ad/BD9fsHf4B/wr+jzD/4HE7yIiAxUohCyoDT6IflyRVEXbWZs+pnVmnxyul0/qUEA2SBTkHYLLPUNU5IBckAxcnEg/AoAmYAZdQ83FlRWMtGF9e3BRYEU9VWMVFtoGbdGbq+/Lkh+ufpQxF95kZ/0au3RoojVri9Ivl8fIu+Vf95RtZWFVvngyFMYs7cyEUhMgYx064i0jKmCWjFIc4/c2b11L8BWD8stL+ba4VgzxPgmn4yiN9oyjTWMKB/+/z+C+sPZqvtz9Sm0HeWNkTxXt2biJsZn4bpMNzY2RfJf3Z1FHJ+YSVS6Sbkx0Haw6FsyCAlZbyxMsBsMDLTrL4xZ0sml31QUY9sPFL1rGPnvj3qa2PDtXBUB/LS0mvhfVdJOW9VPi9XrJeD0OtIiVnXSTF8B+rs5IqfQPbdMe/e1W/YeQd+bbnRZqXAC61+p6L+qSvFduhnporK3CPZ/9JzjcbljLUeZ/uIilX+9QiHZhS3lRo112XVNW4juk+Vk+Dtd3mCl6uPS8KTu6uWHmlV7EaB9w3GGwbk+DfMMPQCAgGDvea3d6Mai/I125YIbD9Njr7UUSOC9K0jMeQ+QJy73/hrbCgvSvn9m6xpB9z/LiTnk8mQAe3o2sDcVnrcFUFwn7U1Ajm1oLEGpGM3woXmTC5l5OB3ZEpRraImKXWnJMGihMpO2ZKkf9Gdka52IFl9+AmEhwMDhgfh5EQCSJE6CBGEgK76wUBB8gKwF8gMBajgcQxquisLxUXwUoryGMOoSGx3x4ECWT8OBwCKC8AbSFT7wnZjygAFZ42QEW/VI1URzL8iMD4jufhgCNA9YDojRDRqseIHvhcDDQ5+8qghUVSo+O2zLZnEQpBOQBFHilVJrvYcvE8kxCl1XqVUnAAA=",ct=null;function Mt(){return ct||(ct=new Promise(function(t){var a='"Krona One", "Arial Black", Inter, system-ui, sans-serif';try{var _=new FontFace("Muon Wordmark G","url(data:font/woff2;base64,"+kt+")");_.load().then(function(f){document.fonts.add(f),t('"Muon Wordmark G", '+a)},function(){t(a)}),setTimeout(function(){t(a)},1500)}catch{t(a)}})),ct}function St(t,a,_,f){return f=f||["MUON3D"],Mt().then(function(r){var i="400 "+t+"px "+r,v=document.createElement("canvas").getContext("2d");v.font=i;var b=0,s=document.createElement("canvas");f.forEach(function(I){b=Math.max(b,Math.ceil(v.measureText(I).width))}),s.width=b+t,s.height=Math.ceil(t*(1.8+.98*(f.length-1)));var k=s.getContext("2d");k.font=i,k.textBaseline="alphabetic",k.fillStyle="#000",f.forEach(function(I,F){k.fillText(I,t/2,t*(1.25+.98*F))});for(var n=k.getImageData(0,0,s.width,s.height).data,c=s.width,m=0,M=s.height,g=0,x=0;x<s.height;x++)for(var w=0;w<s.width;w++)n[(x*s.width+w)*4+3]>100&&(w<c&&(c=w),w>m&&(m=w),x<M&&(M=x),x>g&&(g=x));m<c&&(c=0,m=s.width-1,M=0,g=s.height-1);var S=document.createElement("canvas");S.width=m-c+1+a*2,S.height=g-M+1+a*2;var W=S.getContext("2d");if(_)try{W.filter="blur("+_+"px)"}catch{}return W.drawImage(s,c,M,m-c+1,g-M+1,a,a,m-c+1,g-M+1),{canvas:S,w:S.width,h:S.height,ink:{x0:a,y0:a,x1:a+m-c,y1:a+g-M}}})}function xt(t,a,_,f,r){if(_)return{x:.5,y:.135+.36*f,width:.72};var i=Math.min(a,160),v=Math.min(.62,.52*i/(f*t)),b=.5,s=.44*i/t,k=.5*f*v;if(r&&r[2]>0&&r[3]>0&&r[1]*a<(s+k)*t&&(r[1]+r[3])*a>(s-k)*t){var n=r[0]-.08,c=.92-r[0]-r[2],m=Math.max(n,c);m>.2&&(v=Math.min(v,m),b=c>=n?.52+.5*(r[0]+r[2]):.5*r[0]-.02)}return{x:b,y:s,width:v}}var Ct={wordmarkBox({W:t,H:a,quiet:_}){let f=t/a<.95,r=f?299/650:133/951,i=xt(t,a,f,r,_),v=i.width/2,b=r*v;return{x0:(i.x-v)*t,y0:(i.y-b)*t,x1:(i.x+v)*t,y1:(i.y+b)*t}}},Et={id:"swarm",name:"Swarm wordmark",idea:"About 30k particles: a murmuration under the plate condenses into a point-cloud MUON3D turning on sprue threads; then the letters string, sag and drip, and at the end let go as long glowing rain.",by:"scaffold: Sonnet; final design: Fable 5.2 (high)",origin:"new",kind:"webgl",families:["banner"],create:function(t,a){var _=3e4,f=13e3,r=ot.rng(Math.floor(a.seed*1e9)+11),i=a.lite?f:_,v={0:[[.3,0,0,0,.5,0,-.42,.26],[.64,0,0,0,.7,0,-.24,.26],[1,0,0,0,1,0,0,.13],[1,.55,0,.12,1,0,.28,.22],[1,1,0,.3,1,0,.42,.22],[1,.2,0,1,1,1,0,.09],[1,0,1,0,0,0,-.55,.3],[.52,.22,0,0,.7,0,.2,.3]],1:[[.64,0,0,0,.7,0,-.24,.26],[1,.55,0,.12,1,0,.28,.22],[1,1,0,.3,1,0,.42,.22],[1,.2,0,1,1,1,0,.09],[.86,0,0,.2,.9,0,.16,.2]]},b=a.family==="phone"?1:0,s=a.family!=="signin"&&a.family!=="phone";function k(P){if(s)return[1,.5,0,.45,1,0,.2,.24];var C=v[b];return C[Math.min(P,C.length-1)].slice()}var n=k(a.step),c=n.slice(),m=n.slice(),M=0,g=0,x=a.width,w=a.height,S=a.pxWidth/a.width,W=a.colors,I=a.quiet,F=a.width/a.height<.95,yt=a.seed*6.2831853,it=17,dt=!1;function ht(P){return St(170,2,0,P?["MUON","3D"]:null)}function _t(P){r=ot.rng(Math.floor(a.seed*1e9)+11);var C=P.w,K=P.h,O=P.canvas.getContext("2d").getImageData(0,0,C,K).data,o=P.ink,B=o.x1-o.x0+1,e=o.y1-o.y0+1,U=(o.x0+o.x1)/2,L=(o.y0+o.y1)/2,u=e/B;function d(z,T){return z|=0,T|=0,z>=0&&T>=0&&z<C&&T<K&&O[(T*C+z)*4+3]>110}function Q(z,T){return!(d(z+1.7,T)&&d(z-1.7,T)&&d(z,T+1.7)&&d(z,T-1.7))}for(var p=[],y=[],A=[],E=o.x0;E<=o.x1;E++){for(var H=-1,G=-1,D=o.y0;D<=o.y1;D++)d(E,D)&&(H<0&&(H=D),G=D);p[E]=H,y[E]=G,H>=0&&A.push(E)}A.length||(A.push(o.x0),p[o.x0]=o.y0,y[o.x0]=o.y1);function N(z){for(var T=o.x0+z*B,ut=A[0],et=0;et<A.length;et++)Math.abs(A[et]-T)<Math.abs(ut-T)&&(ut=A[et]);return ut}var V=22,Z=F?7:13,J=4,j=3,q=[],mt=[],R;for(R=0;R<V;R++){var lt=N((R+.15+.7*r())/V);q.push([(lt-U)/B,(y[lt]-L)/B,r(),Math.pow(r(),1.4)])}for(R=0;R<Z;R++){var vt=N((R+.3+.4*r())/Z);mt.push([(vt-U)/B,(p[vt]-L)/B])}for(var h=new Float32Array(_*it),Y=0,wt=0,bt=0,gt=0;Y<_&&wt<_*400;){wt++;var $=Y%8===1||Y%8===4||Y%8===6,pt=$?++gt:++bt,st=o.x0+(.5+pt*.7548776662466927+($?.37:0))%1*B,ft=o.y0+(.5+pt*.5698402909980532)%1*e;if(!(!d(st,ft)||$&&!Q(st,ft))){var l=Y*it,tt=Math.floor(r()*V),X=q[tt],at=q[(tt+j)%V],rt=r()<(F?.05:.09)?mt[Math.floor(r()*Z)]:null,At=tt+j<V&&tt%2===0&&Math.abs(at[0]-X[0])<.3&&Math.abs(at[1]-X[1])<.2*u;h[l]=(st-U)/B,h[l+1]=(ft-L)/B,h[l+2]=r(),h[l+3]=r(),h[l+4]=r(),h[l+5]=r(),h[l+6]=X[0],h[l+7]=X[1],h[l+8]=X[2],h[l+9]=X[3],h[l+10]=rt?rt[0]:-9,h[l+11]=rt?rt[1]:0,h[l+12]=r(),h[l+13]=r(),h[l+14]=$?(1+Math.floor(r()*J))/J:0,h[l+15]=At?at[0]:-9,h[l+16]=At?at[1]:0,Y++}}return{buf:h,n:Y,ratio:u}}return ht(F).then(function(P){var C=_t(P),K=C.n,O=C.ratio,o=F,B=Bt(t,`#version 300 es
precision highp float;
in vec2 a_t; in vec4 a_r; in vec4 a_s; in vec4 a_u; in vec3 a_e;
uniform vec2 u_res, u_wordC, u_flock;
uniform float u_time, u_px, u_wordW, u_cap, u_asm, u_drip, u_scat, u_glow, u_tight, u_rain, u_bloom, u_yaw, u_depth, u_persp, u_dot, u_raft;
uniform vec4 u_quiet;
out float v_a; out float v_hot; out float v_tone;
const float TAU = 6.2831853;
float gC, gS;
/* word space (widths of the word, centred; z toward the eye) -> slot widths; z is the depth after the turn.
   We look up at the block a little, so what is further back sits higher. */
vec3 proj(vec2 t, float z){
  float x = t.x * gC + z * gS, zz = z * gC - t.x * gS, s = 1.0 / (1.0 - u_persp * zz);
  return vec3(u_wordC + vec2(x, t.y + zz * 0.26) * s * u_wordW, zz);
}
float h1(float x){ return fract(sin(x * 12.9898 + 4.1) * 43758.5453); }
void main(){
  float T = u_time, HW = u_res.y / u_res.x;                               // positions are in slot widths; HW is the slot's height
  gC = cos(u_yaw); gS = sin(u_yaw);
  /* the word: a face point, a wall point (the outline, echoed back in depth), or a point on a sprue thread up to the plate */
  float face = step(a_e.x, 0.001), spr = step(-5.0, a_u.x);
  vec3 wp = proj(a_t, (0.5 - a_e.x) * u_depth);
  vec2 word = wp.xy;
  vec2 att = proj(a_u.xy * spr, 0.0).xy;
  /* a sprue thread flares into a foot where it meets the plate; in wide slots part of them lie on the plate as a raft over the word */
  float sv = sqrt(a_r.w), raft = spr * u_raft * step(a_r.y, 0.45);
  vec2 sprP = vec2(att.x + 0.0012 * sin(a_r.z * 40.0) + u_raft * (a_r.x - 0.5) * 0.010 * pow(1.0 - sv, 3.0), att.y * sv);
  sprP = mix(sprP, vec2(u_wordC.x + (a_r.x - 0.5) * 1.05 * u_wordW, (0.5 + 2.5 * a_r.z) / u_res.x), raft);
  word = mix(word, sprP, spr);
  float rel = clamp(a_t.y / u_cap + 0.5, 0.0, 1.0);                       // 0 at the block's top, 1 at its feet
  float melt = u_drip * (1.0 - u_rain) * (1.0 - spr);
  word.y += melt * 0.034 * u_wordW * rel * rel * (0.35 + 0.65 * (0.5 + 0.5 * sin(a_t.x * 27.0 + 1.7) * sin(a_t.x * 61.0 + T * 0.25)));
  word += 0.0009 * vec2(sin(T * 2.0 + a_r.z * 30.0), cos(T * 2.3 + a_r.w * 30.0)) + (1.0 - u_tight) * 0.010 * (a_r.zw - 0.5);
  /* error: the word bursts and sinks */
  float sa = a_r.z * TAU, sd = u_scat * 0.45 * pow(smoothstep(0.28, 1.0, a_r.w), 1.5);   // a third of the word stays put, as a ghost
  word += sd * vec2(cos(sa), sin(sa) * 0.8) + step(0.28, a_r.w) * vec2(0.012 * u_scat * sin(T * 0.7 + a_r.x * 20.0), u_scat * (0.10 * a_r.x + 0.06 * fract(T * 0.03 + a_r.w)));

  /* strings and drips: a share of the word leaves for the letters' feet */
  float dsel = smoothstep(0.0, 0.05, u_drip * 0.36 - a_r.y) * (1.0 - spr);
  vec2 anc = proj(a_s.xy, 0.5 * u_depth).xy;
  float room = min(max(HW - anc.y, 0.05), max(0.05, 3.0 * u_cap * u_wordW)), Lmax = room * (0.16 + 0.62 * a_s.w) * (0.3 + 0.7 * u_drip);
  float cyc = fract(T * (0.070 + 0.05 * fract(a_s.z * 7.3)) + a_s.z * 3.7);
  float grow = min(cyc / 0.72, 1.0), tip = Lmax * pow(grow, 1.7), dt = max(cyc - 0.72, 0.0) / 0.28;
  float thrL = tip * (1.0 - smoothstep(0.0, 0.55, dt));
  float isBead = step(a_r.z, 0.30), isStr = step(0.30, a_r.z) * step(a_r.z, 0.52) * step(-5.0, a_e.y);
  float v = a_r.w, sway = 0.0035 * sin(T * 1.1 + a_s.z * 30.0 + v * 3.0);
  /* a strand: thin, flaring where it leaves the letter */
  vec2 thP = anc + vec2(sway * v + (a_r.x - 0.5) * (0.0016 + 0.026 * pow(1.0 - v, 9.0)), v * thrL);
  /* the bead: a teardrop, dense at its core */
  float br = 0.0040 + 0.0080 * grow, ba = a_r.w * TAU, bq = a_r.x * br;
  vec2 bdP = anc + vec2(sway + bq * cos(ba), tip + dt * dt * (room - tip + 0.12) + bq * sin(ba) * 1.25 - br * 1.9 * max(-sin(ba), 0.0) * a_r.x);
  /* a string: a fine catenary to the next foot along, sagging more as the letters soften */
  vec2 anb = proj(a_e.yz * step(-5.0, a_e.y), 0.5 * u_depth).xy;
  float sg = (0.16 + 0.34 * a_s.z) * (0.25 + 0.75 * u_drip) * length(anb - anc) + 0.004;
  vec2 stP = mix(anc, anb, v) + vec2((a_r.x - 0.5) * 0.0012, sg * 4.0 * v * (1.0 - v) * (1.0 + 0.06 * sin(T * 0.9 + a_s.z * 20.0)));
  vec2 drP = mix(mix(thP, bdP, isBead), stP, isStr);
  float drA = mix(mix(0.85, 1.0 - smoothstep(0.35, 1.0, dt), isBead), 0.9, isStr);
  /* done: the word lets go of a third of itself; long streaks fall slowly through the whole panel, heads bright, tails fading */
  float colId = floor(fract(a_r.x + a_s.z) * 64.0), cr = h1(colId), cr2 = h1(colId + 71.0);
  float headY = fract(T * (0.022 + 0.030 * cr2) + cr * 7.0) * (HW + 0.36) - 0.04;
  float tail = pow(a_r.w, 1.6), len = 0.07 + 0.20 * cr2;
  vec2 rnP = vec2((colId + 0.15 + 0.7 * cr) / 64.0 + 0.0009 * sin(a_r.z * 50.0), headY - tail * len);
  float rnA = pow(1.0 - tail, 1.5) * (0.55 + 0.45 * cr) * step(0.0, rnP.y) * (1.0 - smoothstep(HW - 0.10, HW, rnP.y));
  float sel = max(dsel, smoothstep(0.0, 1.0, u_rain) * step(a_r.y, 0.30) * (1.0 - spr));
  drP = mix(drP, rnP, u_rain); drA = mix(drA, rnA, u_rain);
  vec2 home = mix(word, drP, sel);

  /* the flock: a murmuration under the plate. Particles fill a leaning, breathing body; four compression waves cross it,
     strong enough to fold it over itself, so density piles into fronts that sweep through, the way they cross a real flock */
  float ta = a_u.z * TAU, tr = 0.60 * pow(a_u.w, 0.46) * (1.0 + 0.9 * pow(a_r.w, 7.0)) * (1.0 + 0.24 * sin(3.0 * ta + T * 0.31) + 0.13 * sin(5.0 * ta - T * 0.23));
  vec2 e0 = tr * vec2(cos(ta), sin(ta));
  float lean = 0.35 * sin(T * 0.17), cl = cos(lean), sl = sin(lean), st = 1.0 + 0.22 * sin(T * 0.21 + 1.0);
  vec2 body = vec2(e0.x * 0.46 * st, e0.y * u_flock.y / st);
  vec2 fr = vec2(0.5 + 0.07 * sin(T * 0.11), u_flock.x + 0.25 * u_flock.y * cos(T * 0.13)) + vec2(body.x * cl - body.y * sl, body.x * sl + body.y * cl);
  fr += vec2( 0.8776,  0.4794) * 0.050 * sin(14.0 * dot(vec2( 0.8776,  0.4794), fr) - 0.50 * T);
  fr += vec2(-0.5048,  0.8632) * 0.026 * sin(22.0 * dot(vec2(-0.5048,  0.8632), fr) + 0.70 * T + 1.0);
  fr += vec2(-0.7259, -0.6878) * 0.015 * sin(31.0 * dot(vec2(-0.7259, -0.6878), fr) - 0.90 * T + 2.0);
  fr += vec2( 0.4685, -0.8835) * 0.078 * sin( 9.0 * dot(vec2( 0.4685, -0.8835), fr) + 0.30 * T + 3.0);
  float z = a_r.x * 2.0 - 1.0;

  /* flock <-> word: the tide slides a threshold back and forth, so a few particles are always commuting */
  float tri = abs(2.0 * fract(a_r.x + T * 0.016) - 1.0);
  float k = smoothstep(0.0, 0.16, u_asm * 1.16 - tri);
  vec2 dlt = home - fr;
  vec2 p = mix(fr, home, k) + vec2(-dlt.y, dlt.x) * sin(3.14159 * k) * 0.35 * (a_r.z - 0.5);
  vec2 uv = vec2(p.x, p.y / HW);

  float q = (u_quiet.z <= 0.0 || u_quiet.w <= 0.0) ? 0.0 : 1.0 - smoothstep(0.0, 0.06, max(max(u_quiet.x - uv.x, uv.x - u_quiet.x - u_quiet.z), max(u_quiet.y - uv.y, uv.y - u_quiet.y - u_quiet.w)));
  float big = step(0.982, fract(a_u.z * 37.0)) * (1.0 - k);               // a few soft, out-of-focus birds near the eye
  float aFlock = (0.50 + 0.35 * a_r.y) * (0.8 + 0.2 * z) * mix(1.0, 0.16, big);
  float near = 0.5 + 0.5 * clamp(wp.z / (0.5 * u_depth + 0.2), -1.0, 1.0); // 0 far side of the block, 1 near side
  float ps = 1.0 / (1.0 - u_persp * wp.z);                                  // the far end packs the same points into less room: thin it, so it does not glow brighter
  float aWord = mix((0.55 + 0.45 * a_r.y) * (0.50 + 0.40 * near), 0.84 + 0.16 * a_r.y, face) * mix(1.0, mix(0.6, 1.0, raft), spr) * clamp(ps * ps, 0.45, 1.25);
  float aHome = mix(aWord, drA, sel) * (1.0 - 0.75 * u_scat * a_r.w);
  /* heat: the drips, the finished glow, and a hot layer line scanning down the block (the M1 lays its layers downward) */
  float scan = exp(-pow((rel - fract(T * 0.055 + 0.21)) / 0.030, 2.0)) * (1.0 - u_rain) * (1.0 - u_scat) * (1.0 - spr) * (1.0 - sel);
  float glow = u_glow * mix(0.30 + 0.25 * near, 0.55 + 0.45 * a_r.x, face);
  v_hot = clamp(k * (sel * (0.9 + 0.1 * u_rain) + glow + 0.85 * scan) + (1.0 - k) * step(0.9, a_r.y) * 0.7, 0.0, 1.0) * (1.0 - u_scat);
  v_a = mix(aFlock, aHome, k) * (1.0 - 0.82 * q) * mix(1.0, 0.012 + 0.05 * v_hot, u_bloom);   // only what is hot blooms: the word stays crisp
  v_tone = mix(a_r.y, mix((0.55 + 0.45 * a_r.y) * (0.30 + 0.35 * near), 0.82 + 0.18 * a_r.y, max(face, sel)), k);
  gl_Position = vec4(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 0.0, 1.0);
  float szF = (1.3 + 1.3 * a_r.z * a_r.z) * (1.0 + 0.2 * z) * mix(1.0, 4.5, big);
  float szD = mix(mix(1.35, 1.9, isBead), 1.25, isStr);
  float szR = 1.2 + 2.4 * pow(1.0 - tail, 6.0);
  float szH = mix(mix(1.2, 1.55 * u_dot, face) * (1.0 + 0.5 * wp.z), mix(szD, szR, u_rain), sel);
  gl_PointSize = u_px * mix(szF, szH, k) * mix(1.0, 6.0, u_bloom);
}`,`#version 300 es
precision mediump float;
in float v_a; in float v_hot; in float v_tone;
uniform vec3 u_fg, u_muted, u_accent; uniform float u_add;
out vec4 o;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0, a = smoothstep(1.0, 0.35, d) * v_a;
  vec3 c = mix(mix(u_muted, u_fg, 0.25 + 0.75 * v_tone), u_accent, v_hot);
  o = vec4(c * a, a * (1.0 - u_add));
}`,"swarm"),e={};["u_res","u_wordC","u_flock","u_time","u_px","u_wordW","u_cap","u_asm","u_drip","u_scat","u_glow","u_tight","u_rain","u_bloom","u_yaw","u_depth","u_persp","u_dot","u_raft","u_quiet","u_fg","u_muted","u_accent","u_add"].forEach(function(u){e[u]=t.getUniformLocation(B,u)});var U=t.createVertexArray(),L=t.createBuffer();return t.bindVertexArray(U),t.bindBuffer(t.ARRAY_BUFFER,L),t.bufferData(t.ARRAY_BUFFER,C.buf,t.STATIC_DRAW),C=null,[["a_t",2,0],["a_r",4,8],["a_s",4,24],["a_u",4,40],["a_e",3,56]].forEach(function(u){var d=t.getAttribLocation(B,u[0]);d<0||(t.enableVertexAttribArray(d),t.vertexAttribPointer(d,u[1],t.FLOAT,!1,it*4,u[2]))}),t.bindVertexArray(null),{resize:function(u,d,Q){x=u,w=d,S=Q;var p=u/d<.95;p!==F&&(F=p,ht(p).then(function(y){if(!(dt||p!==F)){var A=_t(y);t.bindBuffer(t.ARRAY_BUFFER,L),t.bufferData(t.ARRAY_BUFFER,A.buf,t.STATIC_DRAW),K=A.n,O=A.ratio,o=p}}))},theme:function(u){W=u},quality:function(u){i=u==="lite"?f:_},step:function(u,d){var Q=g?Math.min(1,(performance.now()-M)/g):1,p=ot.ease(Q);c=c.map(function(y,A){return y+(m[A]-y)*p}),m=k(u),M=performance.now(),g=d,d||(n=m.slice(),c=m.slice())},frame:function(u){var d=g?Math.min(1,(performance.now()-M)/g):1,Q=ot.ease(d);g&&(n=c.map(function(j,q){return j+(m[q]-j)*Q}));var p=W.lin,y=nt(p.bg),A=Math.max(1,Math.round(S)),E=nt(p.fg);t.clearColor(y[0],y[1],y[2],1),t.clear(t.COLOR_BUFFER_BIT),t.enable(t.SCISSOR_TEST),t.scissor(0,Math.round(w*S)-A,Math.round(x*S)+2,A),t.clearColor(y[0]*.78+E[0]*.22,y[1]*.78+E[1]*.22,y[2]*.78+E[2]*.22,1),t.clear(t.COLOR_BUFFER_BIT),t.disable(t.SCISSOR_TEST),t.enable(t.BLEND),t.blendFunc(t.ONE,t.ONE_MINUS_SRC_ALPHA),t.useProgram(B),t.bindVertexArray(U);var H=w/x,G=xt(x,w,o,O,I),D=s&&!o,N=Math.floor(Math.min(i,K)*Math.min(1,.3+.7*x*w/432e3)),V=D?Math.max(1,Math.min(1.7,.87*G.width*x*Math.sqrt(O/N))):1,Z=n[0]*(D?1-.26*(1-Math.min(w,160)/w):1),J=(n[6]+n[7]*Math.sin(u*.23+yt))*(D?.5:1);t.uniform2f(e.u_res,x,w),t.uniform2f(e.u_wordC,G.x,G.y),t.uniform1f(e.u_wordW,G.width),t.uniform1f(e.u_cap,O),t.uniform2f(e.u_flock,.5*H,(o?.17:.32)*H),t.uniform1f(e.u_time,u),t.uniform1f(e.u_px,S),t.uniform1f(e.u_asm,Z),t.uniform1f(e.u_drip,n[1]),t.uniform1f(e.u_scat,n[2]),t.uniform1f(e.u_glow,n[3]),t.uniform1f(e.u_tight,n[4]),t.uniform1f(e.u_rain,n[5]),t.uniform1f(e.u_yaw,J),t.uniform1f(e.u_dot,V),t.uniform1f(e.u_raft,o?0:1),t.uniform1f(e.u_depth,o?.115:.05),t.uniform1f(e.u_persp,o?.62:.3),t.uniform4f(e.u_quiet,I[0],I[1],I[2],I[3]),t.uniform3fv(e.u_fg,E),t.uniform3fv(e.u_muted,nt(p.muted)),t.uniform3fv(e.u_accent,nt(p.accent)),t.uniform1f(e.u_add,W.dark?.75:0),W.dark&&i===_&&(t.uniform1f(e.u_bloom,1),t.drawArrays(t.POINTS,0,N)),t.uniform1f(e.u_bloom,0),t.drawArrays(t.POINTS,0,N),t.bindVertexArray(null),t.disable(t.BLEND)},destroy:function(){dt=!0,t.deleteProgram(B),t.deleteBuffer(L),t.deleteVertexArray(U)}}})}};export{Ct as debug,Et as default};
