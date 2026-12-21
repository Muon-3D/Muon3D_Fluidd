var t={id:"shaders",name:"Unique shaders",idea:"The hanging vase print, twisted flutes and all, is re-skinned per step: thin-film iridescence, hatching, toon, 1-bit dither, CRT.",by:"Sonnet",origin:"jack",kind:"gl",families:["banner"],default:!1,uniforms:{u_text:({colors:e})=>e.lin.fg},frag:`
uniform vec3 u_text;
#define u_fg u_text
#define main storyboardScene

const float PI = 3.14159265, TOP = 2.75, LEN = 5.2;
float gTw, gAng, gRep;                   // flute twist, turntable angle, 1 when the slot is wide (a row of vases)

/* a family step -> a material style 0..4 */
int styleOf(float s) {
  int f = int(u_family + 0.5), i = int(s + 0.5);
  if (f == 0) { int T[8] = int[8](0, 1, 2, 3, 4, 0, 4, 3); return T[clamp(i, 0, 7)]; }   // signin: done = film, error = CRT, wait = dither
  if (f == 1) { int T[5] = int[5](1, 3, 4, 0, 2); return T[clamp(i, 0, 4)]; }          // phone
  return 0;
}
float twistOf(int s) { float T[5] = float[5](0.8, 2.2, -1.2, 3.0, 0.3); return T[s]; }

float sdBox(vec3 p, vec3 b) { vec3 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0); }
vec2 rot2(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }

/* the vase: radius profile along the print height t (0 at the plate, the foot; 1 at the mouth) times flutes that twist with t */
float vaseSD(vec3 q, float cid) {
  q.xy = rot2(q.xy - vec2(0.0, TOP), 0.03 * sin(u_time * 0.6 + cid)) + vec2(0.0, TOP);   // a slow sway from the plate
  q.xz = rot2(q.xz, gAng + cid * 1.7);
  float t = clamp((TOP - q.y) / LEN, 0.0, 1.0);
  float belly = sin(PI * pow(clamp(t / 0.86, 0.0, 1.0), 0.85));
  float R = 0.38 + 0.6 * belly + 0.28 * smoothstep(0.9, 1.0, t);
  float th = atan(q.z, q.x);
  float r = R * (1.0 + (0.06 + 0.04 * belly) * cos(6.0 * th - gTw * t * 5.0));
  float d = (length(q.xz) - r) * 0.72;
  return max(d, (TOP - LEN) - q.y);                    // flat cut at the mouth
}
/* x: distance, y: 0 vase, 1 plate */
vec2 map(vec3 p) {
  float plate = sdBox(p - vec3(0.0, 3.2, 0.0), vec3(80.0, 0.45, 1.3));
  vec3 q = p; float cid = 0.0;
  if (gRep > 0.5) { cid = floor((p.x + 1.3) / 2.6); q.x = p.x - cid * 2.6; }
  float dB = max(length(q.xz) - 1.5, max(q.y - TOP, (TOP - LEN) - q.y));     // bounding cylinder: exact SDF only when close
  float dv = dB > 0.3 ? dB : vaseSD(q, cid);
  return dv < plate ? vec2(dv, 0.0) : vec2(plate, 1.0);
}

vec3 hiTone() { return mix(u_bg, u_fg, u_dark); }      // the page's light tone
vec3 dkTone() { return mix(u_fg, u_bg, u_dark); }      // the page's dark tone
float stripeLine(float c, float sp) { float f = abs(fract(c / sp) - 0.5) * sp; return 1.0 - smoothstep(0.45, 0.45 + 1.0 / u_px, f); }

/* One material. hit: did the ray hit the object; minD: closest approach (for outlines); everything in linear colour. */
vec3 material(int sid, bool hit, float id, vec3 p, vec3 n, vec3 rd, float minD, vec2 uv) {
  vec3 L = normalize(vec3(-0.5, 0.6, -0.7));
  vec3 paper = u_bg;
  float ow = 1.6 * 6.0 * u_px / u_res.y;                                 // outline width in world units, about 1.6 design px
  float edge = 1.0 - smoothstep(0.0, ow, minD);
  float lam = 0.0, fres = 0.0, lum = 0.0;
  if (hit) {
    lam = clamp(dot(n, L), 0.0, 1.0); fres = pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 3.0);
    lum = clamp(0.16 + 0.84 * lam + 0.12 * fres, 0.0, 1.0);
  }
  float dens = mix(1.0 - lum, lum, u_dark);                              // how much ink: dark areas on light pages, lit areas on dark ones
  vec2 gp = gl_FragCoord.xy / u_px;                                      // design pixels
  if (sid == 0) {                                                        // thin-film iridescence, banded through the theme colours
    if (!hit) return paper;
    float ph = dot(n, vec3(0.6, 0.9, 0.4)) * 1.3 + vnoise(p.xy * vec2(2.0, 1.2) + u_time * 0.1) * 0.9 + fres * 1.4 + u_time * 0.03;
    vec3 w = 0.5 + 0.5 * cos(6.28318 * (ph + vec3(0.0, 0.33, 0.67))); w *= w; w /= (w.x + w.y + w.z);
    vec3 film = w.x * u_accent + w.y * mix(u_bg, u_fg, 0.85) + w.z * mix(u_bg, u_muted, 0.6);
    float spec = pow(max(dot(reflect(rd, n), L), 0.0), 28.0);
    return mix(film * (0.5 + 0.6 * lum), hiTone(), spec * 0.6) ;
  }
  if (sid == 1) {                                                        // cross-hatching: three stroke directions as the ink deepens
    float ink = 0.0;
    if (hit) {
      ink = stripeLine(gp.x + gp.y, 6.0) * step(0.22, dens);
      ink = max(ink, stripeLine(gp.x - gp.y, 6.0) * step(0.5, dens));
      ink = max(ink, stripeLine(gp.y, 5.0) * step(0.78, dens));
    }
    ink = max(ink, edge * 0.9);
    return mix(paper, u_fg, ink * 0.85);
  }
  if (sid == 2) {                                                        // toon: three flat bands, a spec dot and an ink outline
    vec3 bandCol = paper;
    if (hit) {
      vec3 mid = u_accent;
      bandCol = lum < 0.36 ? mix(mid, dkTone(), 0.4) : (lum < 0.7 ? mid : mix(mid, hiTone(), 0.4));
      bandCol = mix(bandCol, hiTone(), step(0.95, pow(max(dot(reflect(rd, n), L), 0.0), 20.0)) * 0.8);
    }
    float line = max(edge, hit ? step(clamp(dot(n, -rd), 0.0, 1.0), 0.2) : 0.0);
    return mix(bandCol, u_fg, line * 0.9);
  }
  if (sid == 3) {                                                        // 1-bit ordered dither with a dithered halo
    float cell = max(1.0, floor(u_px * 2.0 + 0.5));
    float bay = bayer8(floor(gl_FragCoord.xy / cell));
    float tone = hit ? dens : (1.0 - smoothstep(0.0, 1.4, minD)) * 0.3;
    float on = step(bay + 0.004, tone);
    return mix(paper, mix(u_fg, u_accent, 0.35), on);
  }
  /* 4: CRT. Phosphor scanlines, an RGB-ish mask, a rolling bar and grain over the whole frame. */
  float scan = 0.5 + 0.5 * cos(gp.y * 6.28318 / 3.0);
  float mask = 0.9 + 0.1 * cos((gp.x + vec3(0.0, 1.0, 2.0)) * 6.28318 / 3.0).x;
  float inten = hit ? dens * 0.9 + 0.1 : edge * 0.6;
  vec3 phos = mix(u_accent, u_fg, 0.2);
  vec3 col = mix(paper, phos, inten * (0.5 + 0.5 * scan) * mask);
  col *= 1.0 - 0.06 * (1.0 - scan);
  col *= 1.0 - 0.05 * smoothstep(0.0, 0.12, fract(uv.y * 0.6 - u_time * 0.1));
  col += (hash12(gl_FragCoord.xy + floor(u_time * 24.0)) - 0.5) * 0.02;
  return col;
}

void main() {
  vec2 uv = uvTop();
  float aspect = u_res.x / u_res.y;
  gRep = aspect > 1.6 ? 1.0 : 0.0;
  int sa, sb; float gM;
  if (u_family < 1.5) { sa = styleOf(u_prev); sb = styleOf(u_step); gM = u_stepMix; }
  else { float tt = (u_time - 6.0) / 4.0; sa = int(mod(floor(tt), 5.0)); sb = int(mod(float(sa) + 1.0, 5.0)); gM = smoothstep(0.8, 1.0, fract(tt)); }
  float e = gM * gM * (3.0 - 2.0 * gM);
  gTw = mix(twistOf(sa), twistOf(sb), e);
  gAng = u_time * 0.22 + u_seed * 6.0 + mix(float(sa), float(sb), e) * 0.7;
  vec3 ro = vec3(0.0, 0.0, -12.0);
  vec3 rd = normalize(vec3((uv.x - 0.5) * aspect * 6.0, (0.5 - uv.y) * 6.0, 0.0) - ro);
  float t0 = (-1.8 - ro.z) / rd.z, t1 = (1.8 - ro.z) / rd.z;
  float t = t0, hitId = -1.0, minD = 1e3;
  for (int k = 0; k < 56; k++) {                                         // march only the slab that holds the vase
    vec2 m = map(ro + rd * t);
    minD = min(minD, m.x);
    if (m.x < 0.0025 * t) { hitId = m.y; break; }
    t += m.x;
    if (t > t1) break;
  }
  bool hit = hitId > -0.5;
  vec3 p = ro + rd * t, n = vec3(0.0, 0.0, -1.0);
  if (hit) {
    vec2 h = vec2(1.0, -1.0) * 0.002;
    n = normalize(h.xyy * map(p + h.xyy).x + h.yyx * map(p + h.yyx).x + h.yxy * map(p + h.yxy).x + h.xxx * map(p + h.xxx).x);
  }
  float w = sb == sa ? 1.0 : smoothstep(0.0, 0.35, gM * 1.35 - uv.y * 0.35);   // the sweep runs down from the plate
  vec3 col = material(sb, hit, hitId, p, n, rd, minD, uv);
  if (w < 0.999) col = mix(material(sa, hit, hitId, p, n, rd, minD, uv), col, w);
  col = mix(col, u_bg, 0.5 * quiet(uv));                                  // calm where the text sits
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
`};export{t as default};
