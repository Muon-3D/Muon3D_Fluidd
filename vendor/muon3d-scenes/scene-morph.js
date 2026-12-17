var t=3.14159,r=[[[-.8,.7,0,.9,0,0],[.9,1.5,-.3,.65,0,t],[.7,-.6,0,.85,.3,0],[-1,-1.9,.2,.8,-.4,0],[1.1,-2,.1,.75,.3,.1],[-.4,-.2,.7,.8,.2,.25],[.1,2,-.6,.35,0,0]],[[.2,1.3,0,.8,0,0],[-1.1,.3,0,.7,.5,t+.3],[-.2,-.8,0,.8,-.2,0],[1,-1.9,.1,.8,.6,0],[-.9,-2,.2,.7,0,-.2],[.9,0,.5,.85,-.3,-.3],[-1.1,1.8,-.4,.3,0,0]],[[-1,1.4,0,.7,0,0],[-.1,.8,-.2,.6,.8,t-.5],[.6,-.1,0,.8,.9,0],[1.1,-1.2,.1,.7,-.8,0],[-.9,-1,.2,.75,.2,.7],[.2,1.8,.5,.75,.1,.5],[.9,1.2,-.5,.3,0,0]],[[-.9,1.3,0,.6,0,0],[.9,1.4,0,.6,0,t],[0,-.1,0,.9,0,0],[-1,-1.9,.2,.7,0,0],[1,-1.8,.1,.7,0,0],[0,-2.1,.5,.7,0,0],[0,-.5,-.1,.38,0,0]],[[0,.6,0,.7,0,0],[0,1.8,0,.55,0,t],[0,-.7,0,.75,1.57,0],[0,-2,0,.8,0,0],[-1.2,.2,.2,.6,1.2,1.57],[1.2,-.5,.2,.6,1.2,0],[1.1,1,-.4,.3,0,0]],[[0,1.2,0,.8,0,0],[-1.2,0,0,.6,0,t],[0,-1.1,0,.9,0,0],[1.1,-2.1,.2,.55,3.14,0],[-1.1,-2.1,.2,.55,0,0],[1.2,0,.2,.6,0,0],[0,-1.5,-.1,.38,0,0]],[[1,-1.8,0,.9,0,0],[-1,-1.7,.2,.7,.6,1.9],[-.1,.4,0,.8,.8,.9],[.2,-2.1,.3,.7,2,.4],[-1.2,.9,0,.7,-.7,2.6],[.9,.6,.6,.75,.9,-.7],[-.3,-2.3,-.5,.35,0,0]]];function a(i){return i.toFixed(3)}var c=[],n=[];r.forEach(function(i){i.forEach(function(e){c.push("vec4("+[e[0],e[1],e[2],e[3]].map(a).join(",")+")"),n.push("vec4("+a(e[4])+","+a(e[5])+",0.0,0.0)")})});var o=r.length*7,s="const vec4 LA["+o+"] = vec4["+o+"]("+c.join(",")+`);
const vec4 LB[`+o+"] = vec4["+o+"]("+n.join(",")+`);
`,l={id:"morph",name:"Morphing geometry",idea:"A Bauhaus still life of spheres, arches, stairs and a checkered slab hangs from the plate; every step glides it into a new composition.",by:"Sonnet",origin:"jack",kind:"gl",families:["banner"],default:!1,uniforms:{u_text:({colors:i})=>i.lin.fg},frag:`
uniform vec3 u_text;
#define u_fg u_text
#define main storyboardScene
`+s+`
const float PI = 3.14159265;
vec3 gP[7]; vec4 gR[7]; float gS[7];     // per-piece position, (cosY, sinY, cosZ, sinZ), scale: set once per pixel by setup()
float gH, gCy;                           // view height in world units, view centre y (the plate stays on the top edge)

/* a family step -> a composition index in the table above */
int compOf(float s) {
  int f = int(u_family + 0.5), i = int(s + 0.5);
  if (f == 0) { int T[8] = int[8](0, 1, 2, 3, 4, 5, 6, 2); return T[clamp(i, 0, 7)]; }   // signin
  if (f == 1) { int T[5] = int[5](1, 3, 4, 5, 0); return T[clamp(i, 0, 4)]; }          // phone
  return 0;
}
float ease3(float x) { return x * x * (3.0 - 2.0 * x); }

void setup(float aspect) {
  int ca = compOf(u_prev), cb = compOf(u_step);
  gH = aspect > 2.0 ? 3.6 : 6.0;                 // wide slots: zoom in, and compress the still life towards the plate
  gCy = 3.0 - gH * 0.5;
  float ys = gH / 6.0, spread = clamp(aspect * gH / 4.05, 0.7, 6.0);
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    vec4 A0 = LA[ca * 7 + i], A1 = LB[ca * 7 + i], B0 = LA[cb * 7 + i], B1 = LB[cb * 7 + i];
    float t = ease3(clamp((u_stepMix - 0.05 * fi) / 0.7, 0.0, 1.0));      // staggered glide
    float hop = sin(PI * t);
    vec3 pos = mix(A0.xyz, B0.xyz, t);
    float s = mix(A0.w, B0.w, t);
    float ry = mix(A1.x, B1.x, t) + hop * 0.5 * (mod(fi, 2.0) - 0.5), rz = mix(A1.y, B1.y, t);
    pos.y += hop * (0.35 + 0.08 * fi) + 0.05 * sin(u_time * 0.8 + fi * 1.9);   // hop in transit, slow idle bob
    ry += 0.12 * sin(u_time * 0.5 + fi * 2.3);
    pos.x *= spread; pos.y = 3.0 - (3.0 - pos.y) * ys; s *= ys;
    gP[i] = pos; gS[i] = s; gR[i] = vec4(cos(ry), sin(ry), cos(rz), sin(rz));
  }
}

float sdBox(vec3 p, vec3 b) { vec3 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0); }
float sdBox2(vec2 p, vec2 b) { vec2 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
float sdCone(vec3 p, float h, float r1, float r2) {     // capped cone, axis y, r1 at the bottom
  vec2 q = vec2(length(p.xz), p.y), k1 = vec2(r2, h), k2 = vec2(r2 - r1, 2.0 * h);
  vec2 ca = vec2(q.x - min(q.x, (q.y < 0.0) ? r1 : r2), abs(q.y) - h);
  vec2 cb = q - k1 + k2 * clamp(dot(k1 - q, k2) / dot(k2, k2), 0.0, 1.0);
  return ((cb.x < 0.0 && ca.y < 0.0) ? -1.0 : 1.0) * sqrt(min(dot(ca, ca), dot(cb, cb)));
}
vec3 loc(int i, vec3 p) {                  // world -> the piece's unit-scale local frame
  vec3 q = p - gP[i]; vec4 r = gR[i];
  q.xz = vec2(r.x * q.x - r.y * q.z, r.y * q.x + r.x * q.z);
  q.xy = vec2(r.z * q.x - r.w * q.y, r.w * q.x + r.z * q.y);
  return q / gS[i];
}
float prim(int i, vec3 q) {
  if (i == 0 || i == 6) return length(q) - 1.0;                                       // spheres
  if (i == 1) return sdCone(q, 1.0, 0.9, 0.04);                                       // cone
  if (i == 2) {                                                                       // arch: a 2D arch extruded
    vec2 a = q.xy;
    float o = min(length(a) - 1.0, sdBox2(a - vec2(0.0, -0.6), vec2(1.0, 0.6)));
    float n = min(length(a) - 0.5, sdBox2(a - vec2(0.0, -0.6), vec2(0.5, 0.7)));
    vec2 w = vec2(max(o, -n), abs(q.z) - 0.35);
    return min(max(w.x, w.y), 0.0) + length(max(w, 0.0));
  }
  if (i == 3) {                                                                       // stairs: four stepped boxes
    float d = 1e3;
    for (int k = 0; k < 4; k++) { float h = 0.125 * float(k + 1); d = min(d, sdBox(q - vec3(-0.75 + 0.5 * float(k), -0.5 + h, 0.0), vec3(0.25, h, 0.5))); }
    return d;
  }
  if (i == 4) {                                                                       // half-cylinder on its flat
    vec2 c = vec2(length(q.xy) - 1.0, abs(q.z) - 0.5);
    return max(min(max(c.x, c.y), 0.0) + length(max(c, 0.0)), -q.y);
  }
  return sdBox(q, vec3(1.0, 0.7, 0.1));                                               // 5: checkered slab
}
/* x: distance, y: material id (0..6 pieces, 7 rod, 8 plate) */
vec2 map(vec3 p) {
  vec2 r = vec2(sdBox(p - vec3(0.0, 3.2, 0.0), vec3(80.0, 0.45, 1.3)), 8.0);        // the plate, along the top edge
  for (int i = 0; i < 7; i++) {
    float bd = length(p - gP[i]) - 1.75 * gS[i];                                    // bounding sphere: skip the exact SDF when far
    float d = bd > 0.35 ? bd : prim(i, loc(i, p)) * gS[i];
    if (d < r.x) r = vec2(d, float(i));
  }
  for (int k = 0; k < 3; k++) {                                                      // thin rods hang spheres and cone from the plate
    int i = k == 0 ? 0 : (k == 1 ? 6 : 1);
    vec3 c = p - gP[i]; c.y -= clamp(c.y, 0.0, max(2.8 - gP[i].y, 0.0));
    float d = length(c) - 0.022;
    if (d < r.x) r = vec2(d, 7.0);
  }
  return r;
}
float shadow(vec3 ro, vec3 rd) {                                                     // iq soft shadow
  float res = 1.0, t = 0.04;
  for (int i = 0; i < 10; i++) { float h = map(ro + rd * t).x; res = min(res, 9.0 * h / t); t += clamp(h, 0.12, 0.9); if (res < 0.002 || t > 7.0) break; }
  res = clamp(res, 0.0, 1.0); return res * res * (3.0 - 2.0 * res);
}
float ao(vec3 p, vec3 n) {
  float o = 0.0, s = 1.0;
  for (int i = 0; i < 2; i++) { float h = 0.08 + 0.14 * float(i); o += (h - map(p + n * h).x) * s; s *= 0.7; }
  return clamp(1.0 - 1.8 * o, 0.0, 1.0);
}
vec3 pieceCol(int i, vec3 p) {
  if (i == 0 || i == 6) return u_accent;                                              // the accent: two spheres only
  if (i == 1) return mix(u_bg, u_fg, 0.82);
  if (i == 2) return mix(u_bg, u_muted, 0.8);
  if (i == 3) return mix(u_bg, u_fg, 0.4);
  if (i == 4) { vec3 q = loc(4, p); return mix(mix(u_bg, u_muted, 0.5), u_bg, step(0.5, fract(q.x * 2.5)) * 0.8); }   // Memphis stripes
  vec3 q = loc(5, p) * 3.0;                                                           // 5: 3D checker
  return mix(mix(u_bg, u_fg, 0.85), mix(u_bg, u_fg, 0.12), mod(floor(q.x) + floor(q.y) + floor(q.z), 2.0));
}

void main() {
  vec2 uv = uvTop();
  float aspect = u_res.x / u_res.y;
  setup(aspect);
  vec3 ro = vec3(0.0, gCy, -12.0);
  vec3 rd = normalize(vec3((uv.x - 0.5) * aspect * gH, gCy + (0.5 - uv.y) * gH, 0.0) - ro);
  vec3 L = normalize(vec3(-0.35, 0.55, -1.0));
  vec3 wallCol = mix(u_bg, u_muted, 0.06);
  float t0 = (-2.3 - ro.z) / rd.z, t1 = (2.0 - ro.z) / rd.z, tw = (2.5 - ro.z) / rd.z;
  float t = t0, hitId = -1.0;
  for (int k = 0; k < 34; k++) {                                                      // march only the slab that holds the pieces
    vec2 m = map(ro + rd * t);
    if (m.x < 0.0025 * t) { hitId = m.y; break; }
    t += m.x * 0.95;
    if (t > t1) break;
  }
  vec3 col;
  float shDark = mix(0.74, 0.5, u_dark);
  if (hitId < 0.0) {                                                                  // the wall, with the soft shadows on it
    vec3 pw = ro + rd * tw;
    float sh = shadow(pw + vec3(0.0, 0.0, -0.02), L);
    col = wallCol * mix(shDark, 1.0, sh);
  } else {
    vec3 p = ro + rd * t;
    vec2 e = vec2(1.0, -1.0) * 0.0015;
    vec3 n = normalize(e.xyy * map(p + e.xyy).x + e.yyx * map(p + e.yyx).x + e.yxy * map(p + e.yxy).x + e.xxx * map(p + e.xxx).x);
    float sh = shadow(p + n * 0.01, L), occ = ao(p, n), dif = clamp(dot(n, L), 0.0, 1.0);
    vec3 base = hitId > 7.5 ? mix(u_fg, u_bg, 0.55) : (hitId > 6.5 ? u_fg : pieceCol(int(hitId + 0.5), p));
    float rim = pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 3.0);
    col = base * (0.5 * occ + 0.62 * dif * sh) + mix(u_bg, u_fg, u_dark) * rim * 0.08;
  }
  col = mix(col, wallCol, 0.55 * quiet(uv));                                          // calm where the text sits
  emit(col);
}
#undef main
void main() {
  vec2 edge = min(gl_FragCoord.xy, u_res - gl_FragCoord.xy);
  float corner = 1.0 - smoothstep(3.0, 12.0, max(edge.x, edge.y) / u_px);
  if (corner < 1.0) storyboardScene();
  else emit(u_bg);
  fragColor.rgb = mix(fragColor.rgb, toSrgb(u_bg), corner);
}
`};export{l as default};
