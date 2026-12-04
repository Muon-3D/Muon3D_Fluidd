import{util as Ne}from"./core.js";function Xe(e,l,c,s){function T($,j){var M=e.createShader($);if(e.shaderSource(M,j),e.compileShader(M),!e.getShaderParameter(M,e.COMPILE_STATUS)){var F=e.getShaderInfoLog(M);throw e.deleteShader(M),new Error(s+`: shader did not compile
`+F)}return M}var f=e.createProgram(),w=T(e.VERTEX_SHADER,l),O=T(e.FRAGMENT_SHADER,c);if(e.attachShader(f,w),e.attachShader(f,O),e.linkProgram(f),!e.getProgramParameter(f,e.LINK_STATUS))throw new Error(s+`: link failed
`+e.getProgramInfoLog(f));return e.deleteShader(w),e.deleteShader(O),f}var He=`#version 300 es
void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`,Ge=["#version 300 es","precision highp float;","out vec4 o;","uniform vec2 u_res; uniform float u_time, u_step, u_prev, u_mix, u_family, u_px, u_dark, u_seed, u_lite;","uniform vec3 u_bg, u_fg, u_muted, u_accent; uniform vec4 u_quiet;","const float TAU = 6.2831853;","vec3 toS(vec3 c){ return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0001)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }","void emitC(vec3 c){ o = vec4(toS(c), 1.0); }","/* perceptual mix (the theme colours are linear) */","vec3 gmix(vec3 a, vec3 b, float k){ return pow(mix(pow(max(a, vec3(0.0)), vec3(0.4545)), pow(max(b, vec3(0.0)), vec3(0.4545)), clamp(k, 0.0, 1.0)), vec3(2.2)); }","float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }","float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y); }","float quiet(vec2 uv){ if (u_quiet.z <= 0.0 || u_quiet.w <= 0.0) return 0.0; vec2 d = max(u_quiet.xy - uv, uv - u_quiet.xy - u_quiet.zw); return 1.0 - smoothstep(0.0, 0.06, max(d.x, d.y)); }","/* family step -> phase 0..7 on the sign-in scale (0 choose ... 5 done, 6 error, 7 wait) */","int phaseOf(float s){","  int f = int(u_family + 0.5), i = int(s + 0.5);","  if (f == 0) return clamp(i, 0, 7);","  if (f == 1) { int P[5] = int[5](1, 3, 4, 5, 0); return P[clamp(i, 0, 4)]; }","  if (f == 3) return i == 0 ? 5 : (i == 1 ? 0 : 3);","  if (f == 4) return 5;","  if (f == 5) return 2;","  if (f == 6) return 3;","  return 0;","}"].join(`
`)+`
`;function Te(e,l,c,s){var T=Xe(e,He,Ge+l,s),f={};return["u_res","u_time","u_step","u_prev","u_mix","u_family","u_px","u_dark","u_seed","u_lite","u_bg","u_fg","u_muted","u_accent","u_quiet"].concat(c||[]).forEach(function(w){f[w]=e.getUniformLocation(T,w)}),{prog:T,U:f,vao:e.createVertexArray()}}function Oe(e,l){var c={from:l,to:l,t0:0,dur:0};return{set:function(s,T){c.from=c.to,c.to=s,c.t0=performance.now(),c.dur=T},state:function(){var s=c.dur?Math.min(1,(performance.now()-c.t0)/c.dur):1;return{prev:c.from,step:c.to,mix:e.ease(s)}}}}function be(e,l,c,s){var T=s.colors.lin,f=l.U,w={signin:0,phone:1,sheet:2,popup:3,banner:4,gate:5,hero:6}[s.family]||0;e.useProgram(l.prog),e.bindVertexArray(l.vao),e.uniform2f(f.u_res,s.W*s.scale,s.H*s.scale),e.uniform1f(f.u_time,s.t),e.uniform1f(f.u_prev,c.prev),e.uniform1f(f.u_step,c.step),e.uniform1f(f.u_mix,c.mix),e.uniform1f(f.u_family,w),e.uniform1f(f.u_px,s.scale),e.uniform1f(f.u_dark,s.colors.dark?1:0),e.uniform1f(f.u_seed,s.seed),e.uniform1f(f.u_lite,s.lite?1:0),e.uniform3fv(f.u_bg,T.bg),e.uniform3fv(f.u_fg,T.fg),e.uniform3fv(f.u_muted,T.muted),e.uniform3fv(f.u_accent,T.accent),e.uniform4f(f.u_quiet,s.quiet[0],s.quiet[1],s.quiet[2],s.quiet[3])}function Ie(e,l,c){var s=e.createTexture();return e.bindTexture(e.TEXTURE_2D,s),e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,!1),e.pixelStorei(e.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!1),e.texImage2D(e.TEXTURE_2D,0,e.RGBA,e.RGBA,e.UNSIGNED_BYTE,l),c&&e.generateMipmap(e.TEXTURE_2D),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,c?e.LINEAR_MIPMAP_LINEAR:e.LINEAR),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MAG_FILTER,e.LINEAR),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_S,e.CLAMP_TO_EDGE),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_T,e.CLAMP_TO_EDGE),s}var Ve={id:"ascii-print",name:"ASCII printer",idea:"The M1 as fine ASCII, printing upside down: the part hangs from the glass plate and grows down a layer at a time while the toolhead runs real toolpaths (perimeter, then infill); the newest layer glows teal. A vase, a gear and a hook, on a loop.",by:"Fable 5.2",origin:"new",kind:"webgl",families:["hero"],create:function(e,l){var c={W:l.width,H:l.height,scale:l.pxWidth/l.width,colors:l.colors,quiet:l.quiet,family:l.family,seed:l.seed,lite:l.lite,t:0},s=Oe(Ne,l.step),T=Math.PI*2,f=.45,w=7.7,O=25,$=1.5,j=0,M=-Math.PI/2,F=40,se=.16,I=1,V=1.2,Y=.6,ee=1,K=[4.4,-3.2],ye=.4,Ee=+(l.data||{}).asciiT||0;function L(i,o,r){return i<o?o:i>r?r:i}function S(i){return i=L(i,0,1),i*i*(3-2*i)}function k(i,o,r){return i+(o-i)*r}function we(i){return 1.8+1.35*Math.sin(Math.PI*Math.min(i,4.9)/4.9)-.35*S((i-3.6)/1.8)+.7*S((i-5.5)/1.25)}var te=[{layers:15,feed:30},{layers:7,feed:40},{layers:13,feed:22}];function Re(i,o){return function(r){return Math.min(i/Math.max(Math.abs(Math.cos(r)),1e-4),o/Math.max(Math.abs(Math.sin(r)),1e-4))}}function Pe(i,o){var r=(o+.5)*f;if(i===0)return[{cx:0,r:function(n){return we(r)*(1+.045*Math.cos(9*n+.5*r))}}];if(i===1){var u=o<4;return[{cx:0,r:function(n){return u?3.35+.35*L(1.8*Math.cos(12*n),-1,1):1.9},hole:1.1,disc:u?2.6:1.5,stripes:u?5:3,ang:o%2?.785:2.356}]}function t(n,h){var x=(h-n)/2;return{cx:(n+h)/2,r:Re(x,.85),rect:x>.6?x-.3:0}}var a=1.9-r;if(a>0){var v=Math.sqrt(Math.max(4-a*a,.04)),d=a<1?Math.sqrt(1-a*a):0;return d>0?[t(-v,-d),t(d,v)]:[t(-v,v)]}return r<2.9?[t(-2,-1),t(1,2)]:[t(1,2)]}function Ue(i,o){var r=[],u=[],t,a;Pe(i,o).forEach(function(n){var h=r.length;for(t=0;t<=F;t++){a=M+t/F*T;var x=n.r(a);r.push([n.cx+x*Math.cos(a),x*Math.sin(a)])}if(u.push({cx:n.cx,i0:h}),n.hole)for(t=0;t<=16;t++)a=M+t/16*T,r.push([n.cx+n.hole*Math.cos(a),n.hole*Math.sin(a)]);if(n.stripes){var A=Math.cos(n.ang),R=Math.sin(n.ang),P=n.disc;for(t=0;t<n.stripes;t++){var b=-P+(t+.5)*2*P/n.stripes,E=Math.sqrt(P*P-b*b)*(t%2?-1:1);r.push([n.cx-R*b-A*E,A*b-R*E],[n.cx-R*b+A*E,A*b+R*E])}}n.rect&&r.push([n.cx-n.rect,-.3],[n.cx+n.rect,-.3],[n.cx+n.rect,.3],[n.cx-n.rect,.3])});var v=[0];for(t=1;t<r.length;t++)v.push(v[t-1]+Math.hypot(r[t][0]-r[t-1][0],r[t][1]-r[t-1][1]));var d=v[v.length-1];return{pts:r,cum:v,len:d,marks:u,feed:te[i].feed,dur:d/te[i].feed+se}}function qe(i,o){for(var r=i.cum,u=1;u<r.length-1&&r[u]<o;)u++;var t=i.pts[u-1],a=i.pts[u],v=r[u]-r[u-1],d=v>0?L((o-r[u-1])/v,0,1):0;return[t[0]+(a[0]-t[0])*d,t[1]+(a[1]-t[1])*d,u-1+d]}var J=0,Z=te.map(function(i,o){for(var r=[],u=0,t=0;t<i.layers;t++){var a=Ue(o,t);a.t0=u,u+=a.dur,r.push(a)}return J+=u+I+V+Y+ee,{layers:r,print:u,total:u+I+V+Y+ee}});function Ae(i){for(var o=((i+ye)%J+J)%J,r=0;r<2&&o>=Z[r].total;)o-=Z[r].total,r++;var u=Z[r],t=u.layers.length,a={kind:r,n:0,xa:0,fa:0,xb:0,fb:0,yB:w+f,x:0,z:0,cool:1,diss:0},v,d,n;if(o<u.print){for(var h=0;h<t-1&&o>=u.layers[h+1].t0;)h++;d=u.layers[h];var x=o-d.t0,A=x*d.feed,R=d.marks[0],P=d.marks[d.marks.length-1];if(a.n=h,a.xa=R.cx,a.xb=P.cx,a.yB=w+(h+1)*f,A<d.len)v=qe(d,A),a.fa=L((v[2]-R.i0)/F,0,1),a.fb=L((v[2]-P.i0)/F,0,1);else{var b=S((x-d.len/d.feed)/se);n=d.pts[d.pts.length-1];var E=h+1<t?u.layers[h+1].pts[0]:n;v=[k(n[0],E[0],b),k(n[1],E[1],b)],a.fa=a.fb=1,a.yB+=f*b}}else{var m=o-u.print,p=I+V+Y;if(d=u.layers[t-1],n=d.pts[d.pts.length-1],a.n=t,m<p){a.yB=k(w+(t+1)*f,O,S(m/I)),a.cool=Math.exp(-m/.5),a.diss=L((m-I-V)/Y,0,1);var _=S(m/.8);v=[k(n[0],K[0],_),k(n[1],K[1],_)]}else{var U=(m-p)/ee,D=Z[(r+1)%3].layers[0].pts[0],H=S((U-.3)/.7);a.kind=-1,a.n=0,a.cool=0,a.yB=k(O,w+f,S(U)),v=[k(K[0],D[0],H),k(K[1],D[1],H)]}}return a.x=$+v[0],a.z=j+v[1],a}var ae=50,W=[-.2079117,0,-.9781476],re=[.9781476,0,-.2079117],g=[1-W[0]*ae,21,-.5-W[2]*ae],N=32,X=64,Me=16,de='600 50px "IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace',ze=document.fonts&&document.fonts.load?Promise.race([document.fonts.load(de,"M0#").catch(function(){}),new Promise(function(i){setTimeout(i,900)})]):Promise.resolve();return ze.then(function(){var i=document.createElement("canvas");i.width=N*Me,i.height=X*3;var o=i.getContext("2d",{willReadFrequently:!0});o.fillStyle="#fff",o.strokeStyle="#fff",o.lineWidth=2,o.lineJoin="round",o.textAlign="center",o.textBaseline="middle",o.font=de;function r(m,p,_){o.strokeText(m,p,_),o.fillText(m,p,_)}function u(m){o.clearRect(0,0,N,X),r(m,N/2,X/2+2);for(var p=o.getImageData(0,0,N,X).data,_=0,U=3;U<p.length;U+=4)_+=p[U];return _}function t(m){return" "+m.split("").map(function(p){return[p,u(p)]}).sort(function(p,_){return p[1]-_[1]}).map(function(p){return p[0]}).join("")}var a=t(".,:;+*coxae%#@"),v=t(".-~=zE#"),d=[a,"|/-\\_",v];o.clearRect(0,0,i.width,i.height),d.forEach(function(m,p){for(var _=0;_<m.length;_++)r(m.charAt(_),_*N+N/2,p*X+X/2+2)});var n=Ie(e,i,!0),h=Te(e,`
uniform vec3 u_eye, u_fwd, u_rgt, u_hose[10];
uniform vec4 u_cam, u_plate, u_isl, u_hoseB;
uniform vec2 u_cell, u_head;
const float LH = 0.45, YN = 7.7;
const vec2 PC = vec2(1.5, 0.0), TA = vec2(-7.6, -6.6), TB = vec2(10.4, -6.6), TC = vec2(-4.0, 5.2);     // the middle of the plate; the base's plan
int gId = 0;
#define U(i) if (e < d) { d = e; gId = i; }
float sdBox(vec3 p, vec3 b){ vec3 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0); }
float sdBox2(vec2 p, vec2 b){ vec2 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
float sdCylY(vec3 p, float r, float h){ vec2 q = vec2(length(p.xz) - r, abs(p.y) - h); return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)); }
float sdTri(vec2 p){
  vec2 e0 = TB - TA, e1 = TC - TB, e2 = TA - TC, v0 = p - TA, v1 = p - TB, v2 = p - TC;
  vec2 q0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0.0, 1.0), q1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0.0, 1.0), q2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0.0, 1.0);
  float s = sign(e0.x * e2.y - e0.y * e2.x);
  vec2 m = min(min(vec2(dot(q0, q0), s * (v0.x * e0.y - v0.y * e0.x)), vec2(dot(q1, q1), s * (v1.x * e1.y - v1.y * e1.x))), vec2(dot(q2, q2), s * (v2.x * e2.y - v2.y * e2.x)));
  return -sqrt(m.x) * sign(m.y);
}
float vaseR(float h){ return 1.8 + 1.35 * sin(3.14159265 * min(h, 4.9) / 4.9) - 0.35 * smoothstep(3.6, 5.4, h) + 0.7 * smoothstep(5.5, 6.75, h); }
/* the part: q.xz from the middle of the plate, q.y the depth below it. Whole layers above the cut; the current layer only where the nozzle has been */
float partD(vec3 q){
  int kind = int(u_plate.y + 0.5); float h = q.y, r = length(q.xz), th = atan(q.z, q.x), d;
  if (kind == 0) {                                                            // a fluted vase, foot on the plate, hollow below the first layer
    d = r - vaseR(clamp(h, 0.0, 6.75)) * (1.0 + 0.045 * cos(9.0 * th + 0.5 * h));
    if (h > 0.5) d = abs(d + 0.2) - 0.2;
    d *= 0.7;
  } else if (kind == 1) {                                                     // a gear with a hub
    float R = h < 1.8 ? 3.35 + 0.35 * clamp(1.8 * cos(12.0 * th), -1.0, 1.0) : 1.9;
    d = max(r - R, 0.9 - r) * 0.6;
  } else {                                                                    // a hook, hanging by the top of its crook
    vec2 c = vec2(q.x, h - 1.9);
    float arc = max(abs(length(c) - 1.5) - 0.5, c.y);
    float tip = sdBox2(vec2(q.x + 1.5, h - 2.3), vec2(0.2, 0.3)) - 0.3;
    float stem = sdBox2(vec2(q.x - 1.5, h - 3.8), vec2(0.2, 1.75)) - 0.3;
    d = max(min(arc, min(tip, stem)), abs(q.z) - 0.85);
  }
  vec2 ic = q.x < 0.0 ? u_isl.xy : u_isl.zw;
  float a = fract((atan(q.z, q.x - ic.x) + 1.5707963) / TAU);
  float cut = LH * (u_plate.z + step(a + 0.0005, ic.y));
  return max(d, max(h - cut, -h));
}
float map(vec3 p){
  float d = 1e9, e; gId = 0;
  if (p.y < 9.0) {                                                            // everything on the base
    vec2 w = vec2(sdTri(p.xz) - 2.2, abs(p.y - 1.7) - 1.7) + 0.25;
    e = min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - 0.25; U(1)
    e = sdCylY(p - vec3(-4.0, 1.75, 5.2), 2.38, 0.85) - 0.04; U(12)             // the dial, on the front-left corner
    e = sdBox(p - vec3(3.0, 3.75, -6.0), vec3(8.5, 0.35, 0.55)); U(2)           // the rail along the back
    e = sdBox(p - vec3(u_head.x + 3.7, 4.45, -0.4), vec3(0.5, 0.35, 6.0)); U(3) // the cross beam
    vec3 q = p - vec3(u_head.x + 1.1, 5.45, u_head.y + 0.5);
    e = sdBox(q, vec3(1.85, 1.1, 1.55)) - 0.25; U(4)                            // the toolhead
    e = min(sdCylY(q - vec3(0.75, 1.4, 0.35), 0.8, 0.1), sdCylY(q - vec3(0.95, 1.42, -1.15), 0.3, 0.12)); U(5)   // its indicator disc and the small button
    vec3 nq = p - vec3(u_head.x, YN - 0.45, u_head.y);
    e = min(sdCylY(nq, 0.3, 0.45), sdBox(nq + vec3(0.0, 0.3, 0.0), vec3(0.5, 0.16, 0.5))); U(6)                  // the nozzle, pointing up
    float hb = length(p - u_hoseB.xyz) - u_hoseB.w;
    if (hb < 0.6) {
      for (int i = 0; i < 9; i++) {
        vec3 a = u_hose[i], ba = u_hose[i + 1] - a, pa = p - a; float hh = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
        e = length(pa - ba * hh) - 0.7; U(7)
      }
    } else d = min(d, hb);
  } else d = p.y - 8.3;
  if (p.x < -2.8) {                                                           // the spine, the spool behind it, the plate's carriage
    e = sdBox(p - vec3(-7.6, 14.0, -6.6), vec3(0.65, 13.9, 0.8)) - 0.1; U(8)
    vec3 s = p - vec3(-7.6, 17.5, -9.0); vec2 sw = vec2(abs(length(s.xy) - 2.5) - 1.3, abs(s.z) - 1.0);
    e = min(max(sw.x, sw.y), 0.0) + length(max(sw, 0.0)); U(9)
    e = min(sdBox(p - vec3(-7.6, u_plate.x - 0.3, -6.6), vec3(1.15, 1.1, 1.3)), sdBox(p - vec3(-5.6, u_plate.x - 0.55, -5.6), vec3(1.2, 0.4, 1.2))); U(10)
  } else d = min(d, p.x + 3.8);
  if (u_plate.y > -0.5) {                                                     // the part
    vec3 q = vec3(p.x - PC.x, u_plate.x - p.y, p.z - PC.y); float rb = length(q.xz) - 3.9;
    if (rb < 0.5 && q.y > -0.6) { e = partD(q); U(11) } else d = min(d, max(rb, -q.y));
  }
  return d;
}
float tone(float L){ return clamp(mix(0.06 + 0.94 * pow(1.0 - L, 1.1), 0.05 + 0.8 * pow(L, 1.4), u_dark), 0.1, 1.0); }
void main(){
  vec2 p = gl_FragCoord.xy * u_cell * 0.5;                                    // design px from the top-left: buffer row 0 is the top row
  vec3 ro = u_eye, rd = normalize(u_fwd * u_cam.z + u_rgt * (p.x - u_cam.x) + vec3(0.0, u_cam.y - p.y, 0.0));
  float t = 31.0, d = 0.0; bool hit = false; int nMax = u_lite > 0.5 ? 44 : 64;
  for (int i = 0; i < 64; i++) { if (i >= nMax) break; d = map(ro + rd * t); if (d < 0.02) { hit = true; break; } t += d; if (t > 78.0) break; }
  float dens = 0.0, hot = 0.0, nk = 0.5; int id = 0;
  if (hit) {
    vec3 pos = ro + rd * t; id = gId;
    vec2 k = vec2(1.0, -1.0) * 0.03;
    vec3 n = normalize(k.xyy * map(pos + k.xyy) + k.yyx * map(pos + k.yyx) + k.yxy * map(pos + k.yxy) + k.xxx * map(pos + k.xxx));
    float ao = u_lite > 0.5 ? 1.0 : clamp(map(pos + n * 0.7) / 0.7, 0.0, 1.0), a = 0.9;
    nk = 0.5 + 0.5 * dot(n, vec3(0.42, 0.57, 0.71));
    if (id == 1) { float tt = sdTri(pos.xz) - 2.2; a = n.y > 0.5 ? (tt < -1.3 ? 0.8 : 0.95) : 0.93; }                // the deck is a shade darker inside its rim
    else if (id == 2) a = 0.22;
    else if (id == 3) a = 0.3;
    else if (id == 4) a = pos.y < 4.75 ? 0.4 : 0.95;
    else if (id == 5) { a = 0.1; nk = 0.5; }
    else if (id == 6) { a = 0.8; nk = 0.5; }
    else if (id == 7) { a = 0.82; nk = 0.5; }
    else if (id == 8) a = (n.z > 0.5 && abs(pos.x + 7.6) < 0.3) ? 0.12 : (pos.y > 27.3 ? 0.5 : 0.9);          // the mirror strip up the spine
    else if (id == 9) { float r = length(pos.xy - vec2(-7.6, 17.5)); a = r > 3.35 ? 0.92 : 0.42 + 0.05 * r; }            // the filament between the flanges
    else if (id == 10) a = 0.78;
    else if (id == 11) a = mix(0.62, 0.8, u_dark);
    else if (id == 12) { a = n.y > 0.5 ? 0.85 : 0.45; nk = n.y > 0.5 ? 0.9 : 0.4; }
    vec3 Ld = normalize(0.15 * u_rgt + vec3(0.0, 0.8, 0.0) - 0.45 * u_fwd);
    float L = a * (0.3 + 0.7 * pow(0.5 + 0.5 * dot(n, Ld), 1.2)) * (0.6 + 0.4 * ao);
    dens = tone(L);
    if (id == 6) { hot = 1.0; dens = 0.92; }
    if (id == 11) {                                                           // the print: the newest layers are hot
      float age = max(u_plate.z - floor((u_plate.x - pos.y) / LH), 0.0);
      hot = exp(-age * 0.8) * u_plate.w;
      dens = mix(dens, 0.96, hot * 0.6);
    }
  }
  /* the glass plate: the edge is solid, the faces only tint what is behind them */
  vec3 pc = vec3(PC.x, u_plate.x + 0.18, PC.y), m = 1.0 / (rd + vec3(1e-6)), n0 = m * (ro - pc), kk = abs(m) * vec3(6.5, 0.18, 6.5), t1 = -n0 - kk, t2 = -n0 + kk;
  float tN = max(max(t1.x, t1.y), t1.z), tF = min(min(t2.x, t2.y), t2.z);
  if (tN < tF && tF > 0.0 && (!hit || tN < t)) {
    if (t1.y < max(t1.x, t1.z)) { dens = tone(0.62); hot = 0.0; id = 13; nk = t1.x > t1.z ? 0.3 : 0.62; }
    else {
      vec3 pp = ro + rd * tN;
      dens = dens * 0.92 + 0.12 * step(0.88, fract((pp.x - pp.z) * 0.11 + 0.2));       // a few glints
      if (!hit) { id = 13; nk = 0.9; }
    }
  }
  o = vec4(dens, hot, float(id) / 31.0, nk);
}`,["u_eye","u_fwd","u_rgt","u_hose","u_cam","u_plate","u_isl","u_hoseB","u_cell","u_head"],"ascii-print model"),x=Te(e,`
uniform sampler2D u_buf, u_atlas; uniform vec2 u_cell, u_grid; uniform vec4 u_noz; uniform float u_diss; uniform vec2 u_nl;
const float NCOL = 16.0, NROW = 3.0, ATLAS_CH = 64.0;
vec4 T(ivec2 c){ return texelFetch(u_buf, clamp(c, ivec2(0), ivec2(u_grid) * 2 - 1), 0); }
float gTh = 0.07;
float dif(vec4 a, vec4 b){ return float(abs(a.b - b.b) > 0.016 || abs(a.a - b.a) > gTh); }
float isPart(vec4 a){ return float(abs(a.b * 31.0 - 11.0) < 0.5); }
float glyph(float col, float row, vec2 loc){
  vec2 auv = (vec2(col, row) + clamp(loc, 0.02, 0.98)) / vec2(NCOL, NROW);
  return smoothstep(0.14, 0.62, textureLod(u_atlas, auv, max(log2(ATLAS_CH / (u_cell.y * u_px)) - 0.7, 0.0)).a);
}
void main(){
  vec2 p = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y) / u_px, cid = floor(p / u_cell), loc = fract(p / u_cell), cc = (cid + 0.5) * u_cell;
  ivec2 b = ivec2(cid) * 2;
  vec4 a0 = T(b), a1 = T(b + ivec2(1, 0)), a2 = T(b + ivec2(2, 0)), b0 = T(b + ivec2(0, 1)), b1 = T(b + ivec2(1, 1)), b2 = T(b + ivec2(2, 1)), c0 = T(b + ivec2(0, 2)), c1 = T(b + ivec2(1, 2)), c2 = T(b + ivec2(2, 2));
  float q = quiet(cc * u_px / u_res);
  float dens = (a0.r + a1.r + b0.r + b1.r) * 0.25 * (1.0 - 0.85 * q), hot = (a0.g + a1.g + b0.g + b1.g) * 0.25;
  float part = max(max(isPart(a0), isPart(a1)), max(isPart(b0), isPart(b1)));
  float inPart = isPart(a0) * isPart(a1) * isPart(a2) * isPart(b0) * isPart(b1) * isPart(b2) * isPart(c0) * isPart(c1) * isPart(c2);
  gTh = inPart > 0.5 ? 0.2 : 0.07;                                            // inside the print only hard creases draw a line: the rest is layers
  /* an outline runs along the direction in which the neighbours agree */
  float V = dif(a0, a1) + dif(a1, a2) + dif(b0, b1) + dif(b1, b2) + dif(c0, c1) + dif(c1, c2);
  float H1 = dif(a0, b0) + dif(a1, b1) + dif(a2, b2), H2 = dif(b0, c0) + dif(b1, c1) + dif(b2, c2);
  float D1 = dif(a0, b1) + dif(b1, c2) + dif(a1, b2) + dif(b0, c1), D2 = dif(a2, b1) + dif(b1, c0) + dif(a1, b0) + dif(b2, c1);
  bool edge = V + H1 + H2 >= 2.0 && q < 0.5;
  float nl = part > 0.5 ? u_nl.y : u_nl.x, gi = floor(clamp(dens, 0.0, 0.999) * nl), row = part > 0.5 ? 2.0 : 0.0;
  if (edge) {
    float sH = V / 6.0, sV = (H1 + H2) / 6.0, sB = D1 / 4.0, sS = D2 / 4.0, mn = min(min(sH, sV), min(sB, sS)) + 0.001;
    gi = sV <= mn ? 0.0 : (sH <= mn ? (H2 > H1 ? 4.0 : 2.0) : (sS <= mn ? 1.0 : 3.0));
    row = 1.0; dens = max(dens, 0.62);
  }
  vec2 dn = (cc - u_noz.xy) / u_noz.z;
  hot = max(hot, 0.85 * exp(-dot(dn, dn)) * step(0.02, dens));                // the nozzle warms what is next to it
  float scr = floor(nl * (0.45 + 0.54 * hash12(cid + floor(u_time * 16.0))));
  if (hot > 0.8 && !edge) gi = max(gi, scr);                                  // fresh plastic: the glyphs have not settled
  float a = 1.0;
  if (part > 0.5 && u_diss > 0.0) {                                           // a finished part is taken off the plate: it de-rezzes
    if (hash12(cid + 3.7) < u_diss * 1.15) a = 0.0; else { gi = scr; row = 2.0; }
  }
  a *= glyph(gi, row, loc) * step(0.5, gi + (row == 1.0 ? 1.0 : 0.0));
  vec3 ink = gmix(u_muted, u_fg, 0.4 + 0.6 * dens);
  ink = gmix(ink, u_accent, clamp(hot * 1.5, 0.0, 1.0));
  ink = gmix(ink, u_fg, 0.3 * u_dark * smoothstep(0.7, 1.0, hot));
  float al = a * (0.5 + 0.5 * smoothstep(0.0, 0.55, dens + hot));
  emitC(gmix(u_bg, ink, pow(clamp(al, 0.0, 1.0), mix(0.55, 1.0, u_dark))));   // thin dark strokes on a light page need the lift
}`,["u_buf","u_atlas","u_cell","u_grid","u_noz","u_diss","u_nl"],"ascii-print type"),A=e.createFramebuffer(),R=e.createTexture(),P=0,b=0,E=new Float32Array(30);return e.bindTexture(e.TEXTURE_2D,R),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,e.NEAREST),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MAG_FILTER,e.NEAREST),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_S,e.CLAMP_TO_EDGE),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_T,e.CLAMP_TO_EDGE),{resize:function(m,p,_){c.W=m,c.H=p,c.scale=_},theme:function(m){c.colors=m},quality:function(m){c.lite=m==="lite"},step:function(m,p){s.set(m,p)},frame:function(m){c.t=m;var p=c.W,_=c.H,U=Math.min(p/22.8,_/33.4),D=Math.max(7*L(U/23.9,.8,1),7/c.scale),H=D*.6,ie=Math.ceil(p/H),ne=Math.ceil(_/D),y=Ae(m+Ee),he=s.state(),Q=e.getParameter(e.VIEWPORT),oe=U*ae,me=p/2-1.19*U,ve=_/2-9.74*U,q;(ie*2!==P||ne*2!==b)&&(P=ie*2,b=ne*2,e.bindTexture(e.TEXTURE_2D,R),e.texImage2D(e.TEXTURE_2D,0,e.RGBA8,P,b,0,e.RGBA,e.UNSIGNED_BYTE,null),e.bindFramebuffer(e.FRAMEBUFFER,A),e.framebufferTexture2D(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0,e.TEXTURE_2D,R,0));var pe=[.634,.774],ce=[5.12,1.7,.18],ke=[ce[0]+9*pe[0],-.6,ce[2]+9*pe[1]],fe=[y.x+1.5,5.2,y.z+2.1],Le=[fe[0]+1.2,2.2,fe[2]+6.5],B=[0,0,0],ue=0;for(q=0;q<10;q++)for(var C=q/9,G=1-C,Se=G*G*G,De=3*G*G*C,Be=3*G*C*C,Ce=C*C*C,z=0;z<3;z++)E[q*3+z]=Se*ce[z]+De*ke[z]+Be*Le[z]+Ce*fe[z],B[z]+=E[q*3+z]/10;for(q=0;q<10;q++)ue=Math.max(ue,Math.hypot(E[q*3]-B[0],E[q*3+1]-B[1],E[q*3+2]-B[2]));e.bindFramebuffer(e.FRAMEBUFFER,A),e.viewport(0,0,P,b),be(e,h,he,c),e.uniform3fv(h.U.u_eye,g),e.uniform3fv(h.U.u_fwd,W),e.uniform3fv(h.U.u_rgt,re),e.uniform3fv(h.U.u_hose,E),e.uniform4f(h.U.u_cam,me,ve,oe,0),e.uniform4f(h.U.u_plate,y.yB,y.kind,y.n,y.cool),e.uniform4f(h.U.u_isl,y.xa,y.fa,y.xb,y.fb),e.uniform4f(h.U.u_hoseB,B[0],B[1],B[2],ue+.8),e.uniform2f(h.U.u_cell,H,D),e.uniform2f(h.U.u_head,y.x,y.z),e.drawArrays(e.TRIANGLES,0,3),e.bindFramebuffer(e.FRAMEBUFFER,null),e.viewport(Q[0],Q[1],Q[2],Q[3]),be(e,x,he,c);var le=y.x-g[0],Fe=w-g[1],_e=y.z-g[2],xe=le*W[0]+_e*W[2];e.uniform4f(x.U.u_noz,me+oe*(le*re[0]+_e*re[2])/xe,ve-oe*Fe/xe,.85*U,0),e.uniform2f(x.U.u_cell,H,D),e.uniform2f(x.U.u_grid,ie,ne),e.uniform1f(x.U.u_diss,y.diss),e.uniform2f(x.U.u_nl,a.length,v.length),e.activeTexture(e.TEXTURE0),e.bindTexture(e.TEXTURE_2D,R),e.uniform1i(x.U.u_buf,0),e.activeTexture(e.TEXTURE1),e.bindTexture(e.TEXTURE_2D,n),e.uniform1i(x.U.u_atlas,1),e.drawArrays(e.TRIANGLES,0,3),e.bindVertexArray(null),e.activeTexture(e.TEXTURE0)},destroy:function(){e.deleteProgram(h.prog),e.deleteProgram(x.prog),e.deleteTexture(n),e.deleteTexture(R),e.deleteFramebuffer(A),e.deleteVertexArray(h.vao),e.deleteVertexArray(x.vao)}}})}};export{Ve as default};
