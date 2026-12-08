import{util as tt}from"./core.js";function gt(t,a,p,l){function n(s,E){var o=t.createShader(s);if(t.shaderSource(o,E),t.compileShader(o),!t.getShaderParameter(o,t.COMPILE_STATUS)){var d=t.getShaderInfoLog(o);throw t.deleteShader(o),new Error(l+`: shader did not compile
`+d)}return o}var x=t.createProgram(),R=n(t.VERTEX_SHADER,a),W=n(t.FRAGMENT_SHADER,p);if(t.attachShader(x,R),t.attachShader(x,W),t.linkProgram(x),!t.getProgramParameter(x,t.LINK_STATUS))throw new Error(l+`: link failed
`+t.getProgramInfoLog(x));return t.deleteShader(R),t.deleteShader(W),x}function at(t){return t.map(function(a){return a<=.0031308?12.92*a:1.055*Math.pow(a,1/2.4)-.055})}var Bt="d09GMgABAAAAAAWoAAwAAAAAC/AAAAVYAAEAgwAAAAAAAAAAAAAAAAAAAAAAAAAABmAWi2AAUhEQCoQYg0wBNgIkAxwLEAAEIAWDHgcgG8EKCK4GbDcdg0A7aDGnQF5luXZ8IzHkvMt/3jqajpBklgdwHN/bPqjQyHNFUoKSFSIcLwv5kpIdyU3UpRty/p0NjYOCY0C3DgB02DZuWBEY+XzfM91DItk9bQtTKZJAIbOjGN6VBCAjmwD84LyWV1oRTu80/BP7/cqQiLx2K2KRmCnlHfRgSayKSf9D+pGhJV2X7n03hQ15idoao9z1qI/UEiL8t7O7dLdIDIYXP8ow+QgZWeNkGbLIOprVBQgt7V9n3ARdgBiyszKyZMtE0J4652mB1Emxubt/7wHPZGSnyTye3XCHVgCC4McU+jnkVtI/kFkg+WKQkvQXDRmQBTnpxkMBFEFJushQAVVQk046NEATtKSDDR3QlXYe9MEADKVNBGMwAVNplcEcLMBSWlSwBhuwlWYd7MEBHKUJgRM4g4s0WuEG7tLggCd4gbfUU4PqoAaoKXW0oDaoA+pKLT2oDxqAhpJhBI1BE9BUaphBc9ACtJRqVtAatAFtpYodtAcdpJIjdAKdQRep4ArdQHfQQ8p5Qi/QG4RIGSiEgXAQIaWQEAWiQYyU8IG+oB/ob64Y1gocrPgrRQiQCJLAACkUCIPAYDBECoTCMDAcjJB8kTAKjAZjhCcWxoHxYIJwJcIkMBlMEY5UmAamC1sGzASzwGxhyYG5YB6YL7QCWAgWgd+F8gP+BH+Bv4X0B/4F/4HFQiiBpWAZWC64ClgJVoHVgqmBtWCdoOphA9gINgmiGbaArWCbwNphB9gJdgmkG/aAvWCfgPrhADgIDolZw3AEHAXHxIxxOAFOimlTAJwBZ8WUOTgPLoCLYtISXAZXwFUxYQ2ugxvgphi3BbfBHXBXjNmD++ABeChGHcFjqDlpGHGa4+IsJ8V5Tr2IMewSXoHX4I0YcgvvwHvwQQx6hE/gM/giBrzCN/Ad/BD9fsHf4B/wr+jzD/4HE7yIiAxUohCyoDT6IflyRVEXbWZs+pnVmnxyul0/qUEA2SBTkHYLLPUNU5IBckAxcnEg/AoAmYAZdQ83FlRWMtGF9e3BRYEU9VWMVFtoGbdGbq+/Lkh+ufpQxF95kZ/0au3RoojVri9Ivl8fIu+Vf95RtZWFVvngyFMYs7cyEUhMgYx064i0jKmCWjFIc4/c2b11L8BWD8stL+ba4VgzxPgmn4yiN9oyjTWMKB/+/z+C+sPZqvtz9Sm0HeWNkTxXt2biJsZn4bpMNzY2RfJf3Z1FHJ+YSVS6Sbkx0Haw6FsyCAlZbyxMsBsMDLTrL4xZ0sml31QUY9sPFL1rGPnvj3qa2PDtXBUB/LS0mvhfVdJOW9VPi9XrJeD0OtIiVnXSTF8B+rs5IqfQPbdMe/e1W/YeQd+bbnRZqXAC61+p6L+qSvFduhnporK3CPZ/9JzjcbljLUeZ/uIilX+9QiHZhS3lRo112XVNW4juk+Vk+Dtd3mCl6uPS8KTu6uWHmlV7EaB9w3GGwbk+DfMMPQCAgGDvea3d6Mai/I125YIbD9Njr7UUSOC9K0jMeQ+QJy73/hrbCgvSvn9m6xpB9z/LiTnk8mQAe3o2sDcVnrcFUFwn7U1Ajm1oLEGpGM3woXmTC5l5OB3ZEpRraImKXWnJMGihMpO2ZKkf9Gdka52IFl9+AmEhwMDhgfh5EQCSJE6CBGEgK76wUBB8gKwF8gMBajgcQxquisLxUXwUoryGMOoSGx3x4ECWT8OBwCKC8AbSFT7wnZjygAFZ42QEW/VI1URzL8iMD4jufhgCNA9YDojRDRqseIHvhcDDQ5+8qghUVSo+O2zLZnEQpBOQBFHilVJrvYcvE8kxCl1XqVUnAAA=",ft=null;function kt(){return ft||(ft=new Promise(function(t){var a='"Krona One", "Arial Black", Inter, system-ui, sans-serif';try{var p=new FontFace("Muon Wordmark G","url(data:font/woff2;base64,"+Bt+")");p.load().then(function(l){document.fonts.add(l),t('"Muon Wordmark G", '+a)},function(){t(a)}),setTimeout(function(){t(a)},1500)}catch{t(a)}})),ft}function St(t,a,p,l){return l=l||["MUON3D"],kt().then(function(n){var x="400 "+t+"px "+n,R=document.createElement("canvas").getContext("2d");R.font=x;var W=0,s=document.createElement("canvas");l.forEach(function(z){W=Math.max(W,Math.ceil(R.measureText(z).width))}),s.width=W+t,s.height=Math.ceil(t*(1.8+.98*(l.length-1)));var E=s.getContext("2d");E.font=x,E.textBaseline="alphabetic",E.fillStyle="#000",l.forEach(function(z,F){E.fillText(z,t/2,t*(1.25+.98*F))});for(var o=E.getImageData(0,0,s.width,s.height).data,d=s.width,v=0,g=s.height,w=0,y=0;y<s.height;y++)for(var b=0;b<s.width;b++)o[(y*s.width+b)*4+3]>100&&(b<d&&(d=b),b>v&&(v=b),y<g&&(g=y),y>w&&(w=y));v<d&&(d=0,v=s.width-1,g=0,w=s.height-1);var B=document.createElement("canvas");B.width=v-d+1+a*2,B.height=w-g+1+a*2;var U=B.getContext("2d");if(p)try{U.filter="blur("+p+"px)"}catch{}return U.drawImage(s,d,g,v-d+1,w-g+1,a,a,v-d+1,w-g+1),{canvas:B,w:B.width,h:B.height,ink:{x0:a,y0:a,x1:a+v-d,y1:a+w-g}}})}var Mt={id:"swarm",name:"Swarm wordmark",idea:"About 30k particles: a murmuration under the plate condenses into a point-cloud MUON3D turning on sprue threads; then the letters string, sag and drip, and at the end let go as long glowing rain.",by:"scaffold: Sonnet; final design: Fable 5.2 (high)",origin:"new",kind:"webgl",families:["banner"],create:function(t,a){var p=3e4,l=13e3,n=tt.rng(Math.floor(a.seed*1e9)+11),x=a.lite?l:p,R={0:[[.3,0,0,0,.5,0,-.42,.26],[.64,0,0,0,.7,0,-.24,.26],[1,0,0,0,1,0,0,.13],[1,.55,0,.12,1,0,.28,.22],[1,1,0,.3,1,0,.42,.22],[1,.2,0,1,1,1,0,.09],[1,0,1,0,0,0,-.55,.3],[.52,.22,0,0,.7,0,.2,.3]],1:[[.64,0,0,0,.7,0,-.24,.26],[1,.55,0,.12,1,0,.28,.22],[1,1,0,.3,1,0,.42,.22],[1,.2,0,1,1,1,0,.09],[.86,0,0,.2,.9,0,.16,.2]]},W=a.family==="phone"?1:0,s=a.family!=="signin"&&a.family!=="phone";function E(C){if(s)return[1,.5,0,.45,1,0,.2,.24];var S=R[W];return S[Math.min(C,S.length-1)].slice()}var o=E(a.step),d=o.slice(),v=o.slice(),g=0,w=0,y=a.width,b=a.height,B=a.pxWidth/a.width,U=a.colors,z=a.quiet,F=a.width/a.height<.95,xt=a.seed*6.2831853,et=17,st=!1;function ct(C){return St(170,2,0,C?["MUON","3D"]:null)}function dt(C){n=tt.rng(Math.floor(a.seed*1e9)+11);var S=C.w,O=C.h,Y=C.canvas.getContext("2d").getImageData(0,0,S,O).data,e=C.ink,A=e.x1-e.x0+1,r=e.y1-e.y0+1,L=(e.x0+e.x1)/2,H=(e.y0+e.y1)/2,i=r/A;function u(M,k){return M|=0,k|=0,M>=0&&k>=0&&M<S&&k<O&&Y[(k*S+M)*4+3]>110}function Q(M,k){return!(u(M+1.7,k)&&u(M-1.7,k)&&u(M,k+1.7)&&u(M,k-1.7))}for(var h=[],m=[],_=[],T=e.x0;T<=e.x1;T++){for(var I=-1,N=-1,P=e.y0;P<=e.y1;P++)u(T,P)&&(I<0&&(I=P),N=P);h[T]=I,m[T]=N,I>=0&&_.push(T)}_.length||(_.push(e.x0),h[e.x0]=e.y0,m[e.x0]=e.y1);function X(M){for(var k=e.x0+M*A,ut=_[0],$=0;$<_.length;$++)Math.abs(_[$]-k)<Math.abs(ut-k)&&(ut=_[$]);return ut}var G=22,rt=F?7:9,ht=4,_t=3,ot=[],mt=[],D;for(D=0;D<G;D++){var lt=X((D+.15+.7*n())/G);ot.push([(lt-L)/A,(m[lt]-H)/A,n(),Math.pow(n(),1.4)])}for(D=0;D<rt;D++){var vt=X((D+.3+.4*n())/rt);mt.push([(vt-L)/A,(h[vt]-H)/A])}for(var f=new Float32Array(p*et),V=0,wt=0,yt=0,bt=0;V<p&&wt<p*400;){wt++;var K=V%8===1||V%8===4||V%8===6,At=K?++bt:++yt,it=e.x0+(.5+At*.7548776662466927+(K?.37:0))%1*A,nt=e.y0+(.5+At*.5698402909980532)%1*r;if(!(!u(it,nt)||K&&!Q(it,nt))){var c=V*et,Z=Math.floor(n()*G),q=ot[Z],j=ot[(Z+_t)%G],J=n()<.05?mt[Math.floor(n()*rt)]:null,pt=Z+_t<G&&Z%2===0&&Math.abs(j[0]-q[0])<.3&&Math.abs(j[1]-q[1])<.2*i;f[c]=(it-L)/A,f[c+1]=(nt-H)/A,f[c+2]=n(),f[c+3]=n(),f[c+4]=n(),f[c+5]=n(),f[c+6]=q[0],f[c+7]=q[1],f[c+8]=q[2],f[c+9]=q[3],f[c+10]=J?J[0]:-9,f[c+11]=J?J[1]:0,f[c+12]=n(),f[c+13]=n(),f[c+14]=K?(1+Math.floor(n()*ht))/ht:0,f[c+15]=pt?j[0]:-9,f[c+16]=pt?j[1]:0,V++}}return{buf:f,n:V,ratio:i}}return ct(F).then(function(C){var S=dt(C),O=S.n,Y=S.ratio,e=F,A=gt(t,`#version 300 es
precision highp float;
in vec2 a_t; in vec4 a_r; in vec4 a_s; in vec4 a_u; in vec3 a_e;
uniform vec2 u_res, u_wordC, u_flock;
uniform float u_time, u_px, u_wordW, u_cap, u_asm, u_drip, u_scat, u_glow, u_tight, u_rain, u_bloom, u_yaw, u_depth, u_persp;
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
  word = mix(word, vec2(att.x + 0.0012 * sin(a_r.z * 40.0), mix(0.0, att.y, sqrt(a_r.w))), spr);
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
  float room = max(HW - anc.y, 0.05), Lmax = room * (0.16 + 0.62 * a_s.w) * (0.3 + 0.7 * u_drip);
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
  float aWord = mix((0.55 + 0.45 * a_r.y) * (0.50 + 0.40 * near), 0.84 + 0.16 * a_r.y, face) * mix(1.0, 0.6, spr) * clamp(ps * ps, 0.45, 1.25);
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
  float szH = mix(mix(1.2, 1.55, face) * (1.0 + 0.5 * wp.z), mix(szD, szR, u_rain), sel);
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
}`,"swarm"),r={};["u_res","u_wordC","u_flock","u_time","u_px","u_wordW","u_cap","u_asm","u_drip","u_scat","u_glow","u_tight","u_rain","u_bloom","u_yaw","u_depth","u_persp","u_quiet","u_fg","u_muted","u_accent","u_add"].forEach(function(i){r[i]=t.getUniformLocation(A,i)});var L=t.createVertexArray(),H=t.createBuffer();return t.bindVertexArray(L),t.bindBuffer(t.ARRAY_BUFFER,H),t.bufferData(t.ARRAY_BUFFER,S.buf,t.STATIC_DRAW),S=null,[["a_t",2,0],["a_r",4,8],["a_s",4,24],["a_u",4,40],["a_e",3,56]].forEach(function(i){var u=t.getAttribLocation(A,i[0]);u<0||(t.enableVertexAttribArray(u),t.vertexAttribPointer(u,i[1],t.FLOAT,!1,et*4,i[2]))}),t.bindVertexArray(null),{resize:function(i,u,Q){y=i,b=u,B=Q;var h=i/u<.95;h!==F&&(F=h,ct(h).then(function(m){if(!(st||h!==F)){var _=dt(m);t.bindBuffer(t.ARRAY_BUFFER,H),t.bufferData(t.ARRAY_BUFFER,_.buf,t.STATIC_DRAW),O=_.n,Y=_.ratio,e=h}}))},theme:function(i){U=i},quality:function(i){x=i==="lite"?l:p},step:function(i,u){var Q=w?Math.min(1,(performance.now()-g)/w):1,h=tt.ease(Q);d=d.map(function(m,_){return m+(v[_]-m)*h}),v=E(i),g=performance.now(),w=u,u||(o=v.slice(),d=v.slice())},frame:function(i){var u=w?Math.min(1,(performance.now()-g)/w):1,Q=tt.ease(u);w&&(o=d.map(function(X,G){return X+(v[G]-X)*Q}));var h=U.lin,m=at(h.bg),_=Math.max(1,Math.round(B)),T=at(h.fg);t.clearColor(m[0],m[1],m[2],1),t.clear(t.COLOR_BUFFER_BIT),t.enable(t.SCISSOR_TEST),t.scissor(0,Math.round(b*B)-_,Math.round(y*B)+2,_),t.clearColor(m[0]*.78+T[0]*.22,m[1]*.78+T[1]*.22,m[2]*.78+T[2]*.22,1),t.clear(t.COLOR_BUFFER_BIT),t.disable(t.SCISSOR_TEST),t.enable(t.BLEND),t.blendFunc(t.ONE,t.ONE_MINUS_SRC_ALPHA),t.useProgram(A),t.bindVertexArray(L);var I=b/y,N=e?.72:Math.min(.62,.4*I/Y);t.uniform2f(r.u_res,y,b),t.uniform2f(r.u_wordC,.5,e?.135+.5*Y*N:.46*I),t.uniform1f(r.u_wordW,N),t.uniform1f(r.u_cap,Y),t.uniform2f(r.u_flock,.5*I,(e?.17:.32)*I),t.uniform1f(r.u_time,i),t.uniform1f(r.u_px,B),t.uniform1f(r.u_asm,o[0]),t.uniform1f(r.u_drip,o[1]),t.uniform1f(r.u_scat,o[2]),t.uniform1f(r.u_glow,o[3]),t.uniform1f(r.u_tight,o[4]),t.uniform1f(r.u_rain,o[5]),t.uniform1f(r.u_yaw,o[6]+o[7]*Math.sin(i*.23+xt)),t.uniform1f(r.u_depth,e?.115:.05),t.uniform1f(r.u_persp,e?.62:.3),t.uniform4f(r.u_quiet,z[0],z[1],z[2],z[3]),t.uniform3fv(r.u_fg,T),t.uniform3fv(r.u_muted,at(h.muted)),t.uniform3fv(r.u_accent,at(h.accent)),t.uniform1f(r.u_add,U.dark?.75:0);var P=Math.floor(Math.min(x,O)*Math.min(1,.3+.7*y*b/432e3));U.dark&&x===p&&(t.uniform1f(r.u_bloom,1),t.drawArrays(t.POINTS,0,P)),t.uniform1f(r.u_bloom,0),t.drawArrays(t.POINTS,0,P),t.bindVertexArray(null),t.disable(t.BLEND)},destroy:function(){st=!0,t.deleteProgram(A),t.deleteBuffer(H),t.deleteVertexArray(L)}}})}};export{Mt as default};
