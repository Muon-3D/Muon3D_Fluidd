var B="scaffold: Sonnet; final design: Fable 5.2 (high)",d=function(e){return(+e).toFixed(4)};function N(e,a){return a===0&&e>=0&&e<=4?4-e:e===0&&a<0&&a>=-4?4-a:a===-4&&(e===1||e===2)?8+e:e===2&&a===-3?11:-1}function T(e){var a=e.wu/2.4494898,t=Math.floor(e.ca-a)-1,s=Math.ceil(e.ca+a)+2-t,m=e.DM/2,h=[],l;for(l=0;l<s*m;l++)h.push(0);e.towers.forEach(function(o,f){var u=(o[1]+o[0])/2,i=(o[1]-o[0])/2,c=o[5]==null?f/e.towers.length:o[5];if(u%1)throw new Error("arch-25d "+e.id+": tower "+f+" is off the lattice (u and D must have the same parity)");for(var M=0;M<o[2];M++)for(var R=0;R<o[2];R++){var z=u+M,j=i+R,D=z-j-t,y=z+j,H=D*m+(y>>1),$=z-2,O=j-3;if(!(D<0||D>=s||y<0||y>=e.DM)){if(h[H]||N($,O)>=0||e.rr&&O===0&&$>4||e.rl&&$===0&&O>0)throw new Error("arch-25d "+e.id+": tower "+f+" collides");h[H]=Math.round(o[3]*3)|y-o[1]<<8|Math.round(c*31)<<11|(o[4]?1:0)<<16}}});var p=[],v=[],C=e.hb3/3,_=[];for(l=0;l<s;l++)p.push(0),v.push(0),_.push(99);function x(o,f,u){var i=o-f-t,c=o+f;i<0||i>=s||c<0||c>=e.DM||(p[i]=Math.max(p[i],u),v[i]=Math.max(v[i],c+2),_[i]=Math.min(_[i],c))}for(var r=-30;r<40;r++)for(var n=-30;n<40;n++){var b=N(r-2,n-3),w;b>=0?x(r,n,C-(e.even&&b<8?2*Math.floor(b/2):b)/3-(r+n)+.4):e.rr&&n===3&&r>6?(w=r-6,x(r,n,C-e.rr*w/3-(r+n))):e.rl&&r===2&&n>3&&(w=n-3,x(r,n,C-4/3-e.rl*w/3-(r+n)))}e.towers.forEach(function(o){for(var f=(o[1]+o[0])/2,u=(o[1]-o[0])/2,i=0;i<o[2];i++)for(var c=0;c<o[2];c++)x(f+i,u+c,o[3]-(i+c))});var q={};for(l=0;l<h.length;l+=4)q["u_tt["+l/4+"]"]=[h[l],h[l+1]||0,h[l+2]||0,h[l+3]||0];for(l=0;l<s;l++)q["u_cb["+l+"]"]=[p[l],v[l],_[l],0];return{U0:t,NU:s,ND:m,NT:Math.ceil(h.length/4),un:q}}function U(e,a){var t=!!e.screens,s=t?"mix(g_acc, u_accent, g_brk)":"u_accent",m=t?"g_acc":"u_accent";return`
uniform sampler2D u_logo;
uniform vec2 u_logoSize;
const float CX = 1.2247449, FX = 1.5811388, KE = 1.5491933, KH = 0.7745967;   // screen x per unit of (x - z); a cell edge; true screen distance per unit on an end / up a wall
const float RB = 0.30, M = 0.33333333;                                       // M is the module: a third of a cell
const float S0 = ${d(540/e.wu)}, CA = ${d(e.ca)}, HB = ${e.hb3}.0 * M, LIM = ${d(e.lim)}, DM = ${e.DM}.0, HM = ${d(e.lim+e.DM+2)}, U0 = ${a.U0}.0, NU = ${a.NU}.0;
const int ND = ${a.ND};
const vec2 O = vec2(2.0, 3.0);                                               // the ring's corner cell
const float NTR = ${e.even?"8.0":"12.0"};                                // treads round the ring
uniform vec4 u_tt[${a.NT}];                                                   // the towers: four cells to a vec4, over (u, D / 2)
uniform vec4 u_cb[${a.NU}];                                                   // per cell column: the lowest anything hangs on screen, its nearest D and its farthest
const int NUI = ${a.NU};
float g_S, g_sc, g_P, g_win, g_lit, g_brk, g_wt, g_fl, g_hit, g_edge;
vec3 g_bgc;${t?`
float g_sh, g_mid, g_nb, g_slip;                                             // screens: how far the picture is short of the gap (design pixels), the middle of the panel, how many balls, the slip at the break
vec3 g_acc;                                                                  // the accent as it is now (grey at error)
const float UF = 1.0;                                                        // error: the fault, where x - z = UF; on screen the line runs straight up the picture
float sideF(vec2 c) { float u = c.x - c.y - UF; return u < 0.0 ? 0.0 : (u < 0.5 ? 1.0 : 2.0); }   // 0 the side that held, 1 the cells on the fault itself, 2 the side that slipped
float g_fall;                                                                // error: how far a loose tread has fallen
uniform float u_from;                                                        // error: the step the print was at when it failed (kept per slot, see fromStep)`:""}

/* x how much is printed, y how many windows are lit, z the lights are on (done) */
vec3 stateOf(float s) {
  int i = clamp(int(s + 0.5), 0, 7);
  vec3 B[8] = ${t?"vec3[8](vec3(0.40, 0.12, 0.0), vec3(0.52, 0.28, 0.0), vec3(0.64, 0.44, 0.0), vec3(0.76, 0.60, 0.0), vec3(0.88, 0.78, 0.0), vec3(1.0), vec3(0.80, 0.0, 0.0), vec3(0.68, 0.34, 0.0))":"vec3[8](vec3(0.30, 0.20, 0.0), vec3(0.40, 0.26, 0.0), vec3(0.50, 0.34, 0.0), vec3(0.62, 0.46, 0.0), vec3(0.80, 0.64, 0.3), vec3(1.0), vec3(0.62, 0.05, 0.0), vec3(0.0))"};
  ${t?`if (i == 6) return vec3(B[clamp(int(u_from + 0.5), 0, 7)].x, 0.0, 0.0);   // error: the print stays as far as it had got, and its lights go out
  `:""}return B[i];
}
/* x error, y wait */
vec2 moodOf(float s) { int i = int(s + 0.5); return vec2(i == 6 ? 1.0 : 0.0, i == 7 ? 1.0 : 0.0); }
float h21(vec2 p) { return hash12(p + ${d(e.seed||0)}); }
float gro(float a) { float k = clamp((g_P - 0.06 - 0.74 * a) / 0.2, 0.0, 1.0); return k * k * (3.0 - 2.0 * k); }   // a is the part's place in the print order
float snap(float y) { return floor(y * 3.0 + 0.5) * M; }
/* printing: a column of height h that shows 'drop' below the top edge. At g = 1 it is whole; below that it has only been printed part of the way down, in whole layers */
float prt(float h, float drop, float g) { return snap(h - (1.0 - g) * (drop + 2.0)); }
/* the ring: tread index 0..11 of a cell (relative to O), or -1. Flights of 4, 4, 2 and 2 treads, each one module lower */
float ringK(vec2 r) {
  if (r.y == 0.0 && r.x >= 0.0 && r.x <= 4.0) return 4.0 - r.x;
  if (r.x == 0.0 && r.y < 0.0 && r.y >= -4.0) return 4.0 - r.y;
  if (r.y == -4.0 && (r.x == 1.0 || r.x == 2.0)) return 8.0 + r.x;
  if (r.x == 2.0 && r.y == -3.0) return 11.0;
  return -1.0;
}
${e.even?`/* even steps: every side of the ring has two steps and three treads. On the two long sides a tread is two cells deep and rises two modules, on the two
   short sides it is one cell and one module, so the slope is the same all the way round and the loop still closes along the view direction (12 modules).
   Opposite sides of a true endless stair cannot have the same number of cells in this projection: the difference is what makes it endless. */
float rise(float k) { return k < 7.5 ? 2.0 * floor(k * 0.5) : k; }           // how many modules a cell is below the top tread
float treadOf(float k) { return k < 7.5 ? floor(k * 0.5) : k - 4.0; }`:`
float rise(float k) { return k; }
float treadOf(float k) { return k; }`}
/* x: how far the cell's mass hangs (0 = none), y: kind (1 ring, 2 flight, 3 tower, 4 pale tower), z: where the mass starts (0 = at the plate) */
vec3 ${t?"H0":"H"}(vec2 c) {
  float D = c.x + c.y, ui = c.x - c.y - U0;
  if (D < 0.0 || D >= DM || ui < 0.0 || ui >= NU) return vec3(0.0);
  vec2 r = c - O;
  float k = ringK(r);
  if (k >= 0.0) {
    float h = HB - rise(k) * M${t?"":" - g_brk * M * (k > 10.5 ? 7.0 : floor(3.0 * h21(c) - 1.0))"};
    bool pier = k == 0.0 || k == 4.0 || k == 8.0${e.even?" || k == 10.0":""};   // a pier under each corner
    return vec3(h, 1.0, pier ? 0.0 : h - 1.0);
  }${e.rr?`
  if (r.y == 0.0 && r.x > 4.0) {                                     // the right flight: a stepped deck on piers, printed from the plate down to the ring
    float n = r.x - 4.0, hf = HB - ${d(e.rr)} * M * n, h = prt(hf, hf - D, gro(0.10 - 0.012 * n));
    return vec3(h, 2.0, mod(n, 3.0) == 0.0 ? 0.0 : h - 4.0 * M);
  }`:""}${e.rl?`
  if (r.x == 0.0 && r.y > 0.0) {                                     // the left flight
    float n = r.y, hf = HB - 4.0 * M - ${d(e.rl)} * M * n, h = prt(hf, hf - D, gro(0.14 - 0.012 * n));
    return vec3(h, 2.0, mod(n, 3.0) == 0.0 ? 0.0 : h - 4.0 * M);
  }`:""}
  int ti = int(ui) * ND + int(D * 0.5), t = int(u_tt[ti >> 2][ti & 3]);   // the towers, placed by hand
  if (t == 0) return vec3(0.0);
  float T = float(t & 255) * M, Dr = D - float((t >> 8) & 7);
  return vec3(prt(T + Dr, T, gro(float((t >> 11) & 31) / 31.0)), (t & 65536) != 0 ? 4.0 : 3.0, 0.0);
}${t?`
/* screens, error: one clean fault through the whole print, and a gap along it. Everything on the far side has slipped g_slip towards the gap, so the
   endless stair no longer closes. The cells on the fault itself have come away: a tread of each long flight has fallen out (six and eight layers, so
   the two hang one under the other below the gap they left), and the corner of the tower in front has snapped off two cells short */
vec3 H(vec2 c) {
  vec3 q = H0(c);
  if (g_slip > 0.0 && q.x > 0.0) {
    float sd = sideF(c);
    if (sd > 1.5) { q.x += g_slip; if (q.z > 0.0) q.z += g_slip; }
    else if (sd > 0.5) {
      if (q.z > 0.0) { float d = (c.x + c.y >= 5.0 ? 0.75 : 1.0) * g_fall; q.x += d; q.z += d; }
      else q.x = max(q.x - 0.75 * g_fall, M);
    }
  }
  return q;
}`:""}
bool cov(vec3 q, float y) { return y <= q.x && y >= q.z; }
float hazeOf(float kind, float D) { return kind > 3.5 ? 0.50 : 0.26 * clamp(1.0 - D / 13.0, 0.0, 1.0); }   // air between us and the far columns
/* the centre of tread k (the last one is tread 0 seen one view-step deeper) */
${e.even?`vec3 ringC(float j) {
  vec2 r = j < 1.5 ? vec2(3.5 - 2.0 * j, 0.0) : (j < 3.5 ? vec2(0.0, 3.5 - 2.0 * j) : (j < 6.5 ? vec2(j - 4.0, -4.0) : (j < 7.5 ? vec2(2.0, -3.0) : vec2(1.5, -2.0))));
  return vec3(O.x + r.x + 0.5, HB - (j < 3.5 ? 2.0 * j : j + 4.0) * M, O.y + r.y + 0.5);
}`:`vec3 ringC(float k) {
  vec2 r = k < 4.5 ? vec2(4.0 - k, 0.0) : (k < 8.5 ? vec2(0.0, 4.0 - k) : (k < 10.5 ? vec2(k - 8.0, -4.0) : (k < 11.5 ? vec2(2.0, -3.0) : vec2(2.0, -2.0))));
  return vec3(O.x + r.x + 0.5, HB - k * M, O.y + r.y + 0.5);
}`}
float ballTau(float m) { return mod(u_time * 0.7 + m * NTR / 3.0 + g_fl * 2.0, NTR); }      // three balls, a third of the loop apart${t?`
/* screens: where a ball is at tau: one unbroken, eased arc per tread, so it only touches down */
vec3 hopC(float tau) {
  float k = floor(tau), e = smoothstep(0.06, 0.94, fract(tau));
  vec3 C = mix(ringC(k), ringC(k + 1.0), e) + vec3(0.0, RB + 0.44 * sin(3.14159 * e), 0.0);
  if (k > NTR - 1.5 && e > 0.5) C += vec3(2.0, 4.0, 2.0);                            // the same place on screen, now on the near side
  return C;
}`:""}
/* the light a ball leaves on tread k: it swells as the ball lands and decays behind it; continuous across the loop's seam */
float trail(float tau, float k, float fade) {
  float m = mod(tau - k + 0.12, NTR);
  return mix(exp(-(NTR - 0.34) * fade), exp(-max(m - 0.34, 0.0) * fade), smoothstep(0.0, 0.34, m));
}
float E(float d) { return 1.0 - smoothstep(0.30 / g_S, 1.20 / g_S, d); }      // half an ink line; d is the true distance on screen
float ln(float d) { return 1.0 - smoothstep(0.35, 1.25, d * g_sc); }          // a flat hairline; d in design pixels
float edgeX(vec2 uv) { return smoothstep(0.0, 0.075, min(uv.x, 1.0 - uv.x)); }
/* the plain MUON3D wordmark, flat on the picture plane: q is measured from its centre and w is its width, in design pixels.
   The asset is a signed distance field of the Krona One outlines (alpha 0.5 on the edge, 16 texels each way), so the edge is
   cut where the field crosses 0.5 and antialiased over one screen pixel: smooth like vector art at any size (Jack, 7 Dec) */
float logoA(vec2 q, float w) {
  if (u_logoSize.x < 4.0) return 0.0;
  vec2 lu = vec2(q.x / w, q.y * u_logoSize.x / (w * u_logoSize.y)) + 0.5;
  float d = texture(u_logo, clamp(lu, 0.0, 1.0)).a - 0.5;          // outside the box the clamped edge texels read as far outside
  float aw = 0.7 * fwidth(d) + 1e-5;
  return smoothstep(-aw, aw, d);
}

/* pp is in design pixels of the 540-wide panel */
vec3 scene(vec2 pp) {
  float a = (pp.x - 270.0) / (S0 * CX) + CA;                         // x - z
  float Yd = pp.y / S0;                                              // y - (x + z)
  float sD = HM - Yd, x0 = (a + sD) * 0.5, z0 = (sD - a) * 0.5;
  float lam = 0.0, face = -1.0, last = 0.0;
  vec2 cell = vec2(0.0); vec3 hk = vec3(0.0);
  float sil = 1e3, silH = -1.0, silZ = 0.0;                          // the nearest end or deck-top silhouette the ray passed, its height and its haze
  float dv = abs(fract(a + 0.5) - 0.5) * CX, vZ = 0.0, vZp = 0.0;    // the distance to the nearest upright lattice line
  bool nearV = dv < 1.4 / g_S, vOk = false, vPend = false;
  /* the cell columns this ray can meet: its own two, and on a lattice line the one beyond on each side as well. (The own column used to be left out
     on a lattice line, so the march stopped short there: that was the thin line down the diagonal of an end cap.) */
  int ci = int(floor(a) - U0), c0 = clamp(ci, 0, NUI - 1), c1 = clamp(ci + 1, 0, NUI - 1), c2 = clamp(nearV ? ci - 1 : ci, 0, NUI - 1), c3 = clamp(nearV ? ci + 2 : ci + 1, 0, NUI - 1);
  vec3 cb0 = u_cb[c0].xyz, cb1 = u_cb[c1].xyz, cb2 = u_cb[c2].xyz, cb3 = u_cb[c3].xyz;
  float cT = max(max(cb0.x, cb1.x), max(cb2.x, cb3.x)), cD = max(max(cb0.y, cb1.y), max(cb2.y, cb3.y)), cN = min(min(cb0.z, cb1.z), min(cb2.z, cb3.z));
  if (Yd > -0.5 && Yd < cT + 0.2${t?" + (a < UF - 1.5 ? 0.0 : (a < UF + 1.5 ? g_fall : g_slip))) {   // screens: room under the fault for what fell, and beyond it for what slipped":") {"}
    lam = max(0.0, (sD - cD) * 0.5 - 0.01);                          // start in front of the nearest column there can be
    cell = floor(vec2(x0 - lam, z0 - lam));
    for (int i = 0; i < ${e.DM+4}; i++) {
      float lx = x0 - cell.x, lz = z0 - cell.y, lout = min(lx, lz), yout = HM - 2.0 * lout, e = lx - lz;
      bool side = nearV && abs(e) < 0.5;                             // the ray runs along an upright lattice line: look at the column that stands on it too
      vec3 w = vec3(0.0);
      int nj = side ? 2 : 1;                                         // one call site for H (the shader compiles in a fraction of the time)
      for (int j = 0; j < nj; j++) {
        vec3 hq = H(j == 0 ? cell : cell + (e > 0.0 ? vec2(-1.0, 0.0) : vec2(0.0, -1.0)));
        if (j == 0) hk = hq; else w = hq;
      }
      if (hk.x > 0.0) {
        float yin = HM - 2.0 * lam;
        if (hk.x > yout) {
          if (yin > hk.x) { face = 2.0; lam = (HM - hk.x) * 0.5; break; }
          if (yin >= hk.z) { face = last; break; }
          float d = (hk.z - yin) * KH;                               // the ray passes over a deck: its top edge
          if (d < sil) { sil = d; silH = -1.0; silZ = hazeOf(hk.y, cell.x + cell.y); }
        } else {
          vec2 q = vec2(lx, lz) - (HM - hk.x) * 0.5;                 // the ray passes under the column's end: its far edges
          float d = KE * (max(q.x, q.y) < 0.0 ? length(q) : -min(q.x, q.y));
          if (d < sil) { sil = d; silH = hk.x; silZ = hazeOf(hk.y, cell.x + cell.y); }
        }
      }
      if (side) {                                                    // does a column's upright edge stand on the line here?
        if (vPend) { vOk = true; vZ = vZp; }                         // the last one was a real silhouette: the wall did not carry on behind it
        vPend = cov(w, yout); vZp = hazeOf(w.y, cell.x + cell.y);
      }
      lam = lout;
      if (lx < lz) { cell.x -= 1.0; last = 0.0; } else { cell.y -= 1.0; last = 1.0; }
      if (cell.x + cell.y < cN) break;
    }
  }
  if (face >= 0.0 && face < 1.5) vPend = false;                      // it ended on a wall: a crease or the same wall carrying on, and the wall draws that itself
  if (vPend) { vOk = true; vZ = vZp; }
  if (face > 1.5 && abs(hk.x - silH) < 0.01) sil = 1e3;              // the same flat end carrying on: no edge

  vec3 ink = mix(u_bg, u_fg, mix(0.78, 0.30, u_dark));
  vec3 col = g_bgc;
  float tau0 = ballTau(0.0), tau1 = ballTau(1.0), tau2 = ballTau(2.0);
  float b1 = ${t?"clamp(g_nb - 1.0, 0.0, 1.0)":"smoothstep(0.45, 0.62, g_P)"}, b2 = ${t?"clamp(g_nb - 2.0, 0.0, 1.0)":"smoothstep(0.5, 1.0, g_lit)"}, live = clamp(1.0 - g_brk - g_wt, 0.0, 1.0);${t?`
  float orb = g_lit * g_lit * (3.0 - 2.0 * g_lit);                   // done: the balls leave the stairs for the gap`:""}
  float top = 1.0 - 0.42 * (1.0 - smoothstep(0.0, ${d(e.ft)} * S0, pp.y));   // the city dissolves towards the plate, so what hangs lowest carries the picture${t?`
  top *= 1.0 - 0.36 * g_brk;                                         // error: the whole print sinks back towards the background`:""}
  g_hit = face >= 0.0 ? 1.0 : 0.0; g_edge = 0.0;
  if (face >= 0.0) {
    vec3 p = vec3(x0 - lam, HM - 2.0 * lam, z0 - lam);
    float h = hk.x, kind = hk.y, line = 0.0, tone, y = p.y;
    vec3 tint = vec3(0.0); float tintA = 0.0, glowW = 0.0;
    vec3 nb[5];                                                      // the neighbours that decide which edges are real: again one call site for H
    int nn = face > 1.5 ? 4 : 5;
    for (int j = 0; j < nn; j++) {
      vec2 of;
      if (face > 1.5) of = j == 0 ? vec2(-1, 0) : (j == 1 ? vec2(1, 0) : (j == 2 ? vec2(0, -1) : vec2(0, 1)));
      else if (face < 0.5) of = j == 0 ? vec2(0, -1) : (j == 1 ? vec2(0, 1) : (j == 2 ? vec2(1, 0) : (j == 3 ? vec2(1, -1) : vec2(1, 1))));
      else of = j == 0 ? vec2(-1, 0) : (j == 1 ? vec2(1, 0) : (j == 2 ? vec2(0, 1) : (j == 3 ? vec2(-1, 1) : vec2(1, 1))));
      nb[j] = H(cell + of);
    }
    if (face > 1.5) {                                                // the end of a column: a tread
      vec2 f = clamp(p.xz - cell, 0.0, 1.0);
      float hxm = nb[0].x, hxp = nb[1].x, hzm = nb[2].x, hzp = nb[3].x;
      line = max(max(E(f.x * KE) * step(0.01, abs(hxm - h)), E((1.0 - f.x) * KE) * step(0.01, abs(hxp - h))), max(E(f.y * KE) * step(0.01, abs(hzm - h)), E((1.0 - f.y) * KE) * step(0.01, abs(hzp - h))));
      tone = mix(0.035, kind < 1.5 ? 0.085 : 0.056, u_dark);          // on dark, the city's ends sit back so the ring leads
      if (kind < 1.5) {                                              // the ball leaves light on the treads it has touched
        float k = ringK(cell - O), kt = treadOf(k), fade = mix(1.1, 0.22, g_lit);
        float gl = (trail(tau0, kt, fade) + b1 * trail(tau1, kt, fade) + b2 * trail(tau2, kt, fade)) / (1.0 + 1.2 * g_lit);
        float wv = 0.5 + 0.5 * sin(u_time * 1.2 - k * 0.5236);       // wait: one slow wave of light, exactly once round the ring
        tint = ${m}; tintA = clamp(mix(0.46, 0.30, u_dark) + 0.55 * gl * live${t?" * (1.0 - orb) + 0.20 * orb * (0.8 + 0.2 * sin(u_time * 0.8 - kt * 0.7853982))":""} + 0.18 * g_lit + 0.30 * g_wt * wv * wv, 0.0, 1.0) * (1.0 - ${t?"0.92":"0.75"} * g_brk);
${e.even?`        float ev2 = mod(k, 2.0) < 0.5 ? 1.0 : 0.0, tl = max(abs(f.x - 0.5), abs(f.y - 0.5));   // an inlaid tile; on a long side it runs the two cells of the tread
        if (k < 3.5) tl = max(abs(f.x + ev2 - 1.0) - 0.5, abs(f.y - 0.5)); else if (k < 7.5) tl = max(abs(f.y + ev2 - 1.0) - 0.5, abs(f.x - 0.5));
        tintA *= 1.0 - 0.25 * smoothstep(0.30, 0.38, tl);`:"        tintA *= 1.0 - 0.25 * smoothstep(0.30, 0.38, max(abs(f.x - 0.5), abs(f.y - 0.5)));   // an inlaid tile"}
      }
    } else {
      float b; vec3 qA = nb[0], qB = nb[1], qF = nb[2], qFA = nb[3], qFB = nb[4];
      if (face < 0.5) { b = clamp(p.z - cell.y, 0.0, 1.0); tone = mix(0.18, 0.034, u_dark); }
      else            { b = clamp(p.x - cell.x, 0.0, 1.0); tone = mix(0.29, 0.016, u_dark); }   // three flat tones: end, lit side, shaded side
      line = max(E((h - y) * KH), max(E(abs(y - qF.x) * KH) * step(0.01, qF.x), E((y - hk.z) * KH) * step(0.01, hk.z)));
      line = max(line, E(b * CX) * ((!cov(qA, y) || cov(qFA, y)) ? 1.0 : 0.0));
      line = max(line, E((1.0 - b) * CX) * ((!cov(qB, y) || cov(qFB, y)) ? 1.0 : 0.0));
      float ya = h - y;                                              // distance up from the column's end
      tone += mix(0.045, -0.012, u_dark) * smoothstep(4.0, 0.0, ya);                      // the ends catch a little more
      if (kind > 2.5) {                                              // arcades of arched windows up from each tower's end (two rows on a pale one): upright, though the tower hangs
        float wy = mod(ya - 0.8, 2.8), row = floor((ya - 0.8) / 2.8);
        float inR = step(0.8, ya) * step(row, kind > 3.5 ? 1.0 : 4.0);
        float wq = g_fl > 0.5 ? 1.2 - wy : wy;                       // in a half that stands on the bottom edge the arch still points up
        float bx = abs(b - 0.5) * FX, arch = wq < 0.85 ? bx - 0.27 : length(vec2(bx, wq - 0.85)) - 0.27;
        float win = (1.0 - smoothstep(-0.6 / g_S, 0.6 / g_S, arch)) * step(wy, 1.2) * inR * step(0.04, wy);
        float lit = smoothstep(0.0, 0.14, g_win * 1.04 - 1.0 + h21(cell * 3.1 + row * 7.0 + face + g_fl * 13.0)) * (0.84 + 0.16 * sin(u_time * 0.7 + h21(cell + row) * 40.0));   // the lights come up one by one, softly${t?`
        if (g_brk > 0.0 && win > 0.0) {                                // error (Jack 2 Dec 23:55Z, 7 Dec x2): both halves follow one rule, so top and bottom flicker alike
          float wn = h21(cell * 5.3 + row * 3.0 + face * 9.0 + g_fl * 7.0), wm = hash12(vec2(wn * 91.7, 3.1));
          float P = 10.0 + 10.0 * wm, t = u_time + wn * 97.0, cyc = floor(t / P), tb = t - cyc * P;   // a quiet spell of 10 to 20 s, then a burst
          float nb = 1.0 + floor(2.999 * hash12(vec2(cyc, wn * 53.0)));                               // of one, two or three flickers
          float off = step(wn, 0.16) * (tb < nb * 0.45 ? step(fract(tb / 0.45), 0.4) : 0.0);          // each dark for 0.18 s of 0.45 s: at most 2.2 flashes a second (WCAG 2.3.1)
          lit = mix(lit, step(wn, 0.48) * 0.85 * (1.0 - off), g_brk);  // about half the windows stay lit, and a third of those flicker; the rest are dark
        }`:""}
        tone = mix(tone, mix(0.46, 0.004, u_dark), win * 0.8);
        tint = ${s}; tintA = win * lit * mix(0.85, 0.95, u_dark); glowW = tintA;
        line = max(line, (1.0 - smoothstep(0.5 / g_S, 1.4 / g_S, abs(arch))) * step(wy, 1.2) * inR * 0.6);
      }
    }
    col = mix(u_bg, u_fg, clamp(tone, 0.0, 1.0));
    col = mix(col, tint, tintA);
    col = mix(col, ink, line * mix(0.9, 0.75, u_dark));
    g_edge = line;
    col = mix(col, u_bg, hazeOf(kind, p.x + p.z - 1.0));
    col = mix(col, ${s}, glowW * mix(0.55, 0.45, u_dark));          // a lit window carries through the haze
    col = mix(u_bg, col, top);${t?`
    col = mix(col, u_accent, 0.6 * glowW * g_brk);                      // error: a window that is alight stands out of the dark`:""}
  }
  /* the outside half of every silhouette line, over whatever lies behind it */
  float lop = mix(0.9, 0.75, u_dark) * top;
  col = mix(col, mix(ink, u_bg, silZ), E(sil) * lop);
  if (vOk) col = mix(col, mix(ink, u_bg, vZ), E(dv) * lop);
  g_edge = max(g_edge, max(E(sil), vOk ? E(dv) : 0.0));

${t?`  /* the balls: lit spheres hopping down the endless stair. Screens: at done they leave it for the gap and take their places on one slow ring
     round the wordmark, three from each stair. Each half also draws the other half's balls (j = 1: the same ball, half a turn round the middle
     of the panel), so a ball that is crossing the middle is never cut. At error they drop with the stair and go dull: one on each
     tread that fell and one on the far corner that slipped. At wait a second set (bn > 2) takes over and drifts down the stair at a quarter of the pace */
  vec2 sp = vec2(a * CX, Yd), oc = vec2(CA * CX, (g_mid + g_sh) / S0);
  for (int bn = 0; bn < 6; bn++) {
    int m = bn > 2 ? bn - 3 : bn;
    float al = (m == 0 ? 1.0 : (m == 1 ? b1 : b2)) * (bn > 2 ? g_wt : 1.0 - g_wt);
    if (al < 0.01) continue;
    float tau = bn > 2 ? mod(u_time * 0.18 + float(m) * NTR / 3.0 + g_fl * 2.0 + 1.4, NTR) : (m == 0 ? tau0 : (m == 1 ? tau1 : tau2));
    vec3 C = hopC(tau), C2 = C;
    if (g_brk > 0.0) {                                                               // error: each drops with what gave way under it and comes to rest there
      vec3 Cr = m == 0 ? vec3(O.x + 2.5, HB - 2.0 * M + 0.75 * g_fall, O.y + 0.5) : (m == 1 ? ringC(4.0) + vec3(0.0, g_slip, 0.0) : vec3(O.x + 0.5, HB - 6.0 * M + g_fall, O.y - 1.5));
      C = mix(C, Cr + vec3(0.0, RB, 0.0), g_brk * g_brk * (3.0 - 2.0 * g_brk));
    }
    if (orb > 0.0) C2 = hopC(mod(tau + 2.0 - 4.0 * g_fl, NTR));                      // the other half's ball: its stair runs two treads apart from this one
    float th = mod(u_time * 0.07 + float(m) * 1.0471976 + 0.45, 3.1415927), R = RB * 1.7321;
    vec2 ob = vec2(cos(th) * 212.0, -sin(th) * 50.0) / S0;                           // its place on the ring round the wordmark
    vec2 bq = mix(vec2((C.x - C.z) * CX, C.y - (C.x + C.z)), oc + ob, orb), bo = mix(vec2((C2.x - C2.z) * CX, C2.y - (C2.x + C2.z)), oc + ob, orb);
    int nj = orb > 0.0 ? 2 : 1;
    for (int j = 0; j < nj; j++) {
      vec2 dq = sp - (j == 0 ? bq : 2.0 * oc - bo);
      float d = length(dq), aj = al;
      if (d > R * 5.0) continue;
      float lc = ((x0 - C.x) + 2.0 * (HM - C.y) + (z0 - C.z)) / 6.0 - sqrt(max(R * R - d * d, 0.0)) / 4.2426;
      float vis = j == 0 ? mix((face < 0.0 || lc < lam + 0.03) ? 1.0 : 0.0, 1.0, orb) : 1.0;
      float halo = exp(-d * d / (R * R * 3.5)) * aj * (1.0 + 0.25 * orb * sin(u_time * 0.9 + float(m) * 2.1)) * (1.0 - g_brk);
      col = mix(col, g_acc, halo * mix(0.30, 0.55, u_dark) * mix(0.35, 1.0, vis));
      vec3 n = vec3(dq * (1.0 - 2.0 * g_fl) / R, sqrt(max(1.0 - d * d / (R * R), 0.0)));   // the light stays top left in a half that is turned round
      float li = clamp(dot(n, normalize(vec3(-0.45, 0.60, 0.66))) * 0.6 + 0.4, 0.0, 1.0);
      vec3 bc = mix(mix(g_acc, u_fg, mix(0.45, 0.0, u_dark)), mix(g_acc, mix(u_bg, u_fg, u_dark), 0.55), li * li);
      bc = mix(bc, mix(u_bg, u_fg, u_dark), pow(max(dot(n, normalize(vec3(-0.35, 0.45, 0.82))), 0.0), 24.0) * (1.0 - 0.7 * g_brk));
      bc = mix(bc, mix(u_bg, u_fg, mix(0.30, 0.22, u_dark)), 0.55 * g_brk);         // error: a dead lamp
      col = mix(col, bc, (1.0 - smoothstep(R - 0.7 / g_S, R + 0.7 / g_S, d)) * vis * aj);
      if (abs(d - R) < 1.6 / g_S) g_edge = 1.0;
    }
  }
`:`  /* the balls: lit spheres hopping down the endless stair */
  vec2 sp = vec2(a * CX, Yd);
  for (int m = 0; m < 3; m++) {
    float al = (m == 0 ? 1.0 : (m == 1 ? b1 : b2)) * live, tau = m == 0 ? tau0 : (m == 1 ? tau1 : tau2);
    if (al < 0.01) continue;
    float k = floor(tau), e = smoothstep(0.06, 0.94, fract(tau));               // one unbroken, eased arc per tread: it only touches down
    vec3 C = mix(ringC(k), ringC(k + 1.0), e) + vec3(0.0, RB + 0.44 * sin(3.14159 * e), 0.0);
    if (k > NTR - 1.5 && e > 0.5) C += vec3(2.0, 4.0, 2.0);                          // the same place on screen, now on the near side
    vec2 dq = sp - vec2((C.x - C.z) * CX, C.y - (C.x + C.z));
    float R = RB * 1.7321, d = length(dq);
    if (d > R * 5.0) continue;
    float lc = ((x0 - C.x) + 2.0 * (HM - C.y) + (z0 - C.z)) / 6.0 - sqrt(max(R * R - d * d, 0.0)) / 4.2426;
    float vis = (face < 0.0 || lc < lam + 0.03) ? 1.0 : 0.0;
    float halo = exp(-d * d / (R * R * 3.5)) * al;
    col = mix(col, u_accent, halo * mix(0.30, 0.55, u_dark) * mix(0.35, 1.0, vis));
    vec3 n = vec3(dq * (1.0 - 2.0 * g_fl) / R, sqrt(max(1.0 - d * d / (R * R), 0.0)));   // the light stays top left in a half that is turned round
    float li = clamp(dot(n, normalize(vec3(-0.45, 0.60, 0.66))) * 0.6 + 0.4, 0.0, 1.0);
    vec3 bc = mix(mix(u_accent, u_fg, mix(0.45, 0.0, u_dark)), mix(u_accent, mix(u_bg, u_fg, u_dark), 0.55), li * li);
    bc = mix(bc, mix(u_bg, u_fg, u_dark), pow(max(dot(n, normalize(vec3(-0.35, 0.45, 0.82))), 0.0), 24.0));
    col = mix(col, bc, (1.0 - smoothstep(R - 0.7 / g_S, R + 0.7 / g_S, d)) * vis * al);
    if (abs(d - R) < 1.6 / g_S) g_edge = 1.0;
  }
`}${t?"":`  /* wait: one ball rests on a tread and breathes */
  if (g_wt > 0.01) {
    vec3 C = ringC(2.0) + vec3(0.0, RB + 0.15 + 0.15 * sin(u_time * 1.2 - 1.57), 0.0);
    vec2 dq = sp - vec2((C.x - C.z) * CX, C.y - (C.x + C.z));
    float R = RB * 1.7321, d = length(dq), pulse = 0.6 + 0.4 * sin(u_time * 1.2);
    col = mix(col, u_accent, exp(-d * d / (R * R * (3.0 + 4.0 * pulse))) * 0.5 * g_wt);
    col = mix(col, mix(u_accent, mix(u_bg, u_fg, u_dark), 0.35 * (1.0 - d / R)), (1.0 - smoothstep(R - 0.7 / g_S, R + 0.7 / g_S, d)) * g_wt);
  }
`}  return col;
}
/* two samples across a pixel that has an edge in it, one where the first found none within a line's width; lite mode always takes one. A loop, so the scene is compiled once */
vec3 shot(vec2 q) {
  int ns = u_lite < 0.5 ? 2 : 1;
  float dx = ns == 1 ? 0.0 : 0.33 / (u_px * g_sc);
  vec3 c = vec3(0.0);
  for (int k = 0; k < ns; k++) {
    vec3 s = scene(q + vec2(k == 0 ? dx : -dx, 0.0));
    if (k == 0 && g_edge < 0.004) return s;
    c += s / float(ns);
  }
  return c;
}
${e.pre||""}
void main() {
  vec2 pp = pxTop(), uv = uvTop();
  g_sc = u_res.x / (u_px * 540.0); g_S = S0 * g_sc;                 // the piece is laid out on a 540-wide panel and scales with the slot's width
  float Hd = u_res.y / (u_px * g_sc);
  vec2 dp = pp / g_sc;
  vec3 st = mix(stateOf(u_prev), stateOf(u_step), u_stepMix);
  vec2 md = mix(moodOf(u_prev), moodOf(u_step), u_stepMix);
  float cyc = 0.5 - 0.5 * cos(u_time * 0.55 + 0.9);                // wait: the print cycles (0.75 in the still)
  g_P = st.x + md.y * mix(0.14, 0.86, cyc); g_win = st.y + md.y * 0.4; g_lit = st.z; g_brk = md.x; g_wt = md.y;
  g_fl = 0.0; g_bgc = u_bg; g_hit = 0.0;${t?`
  g_sh = 0.0; g_mid = 0.5 * Hd; g_nb = 3.0; g_slip = 0.0; g_fall = 0.0; g_acc = u_accent;`:""}
  vec3 ink = mix(u_bg, u_fg, mix(0.90, 0.94, u_dark)), col;         // the wordmark's ink
${e.main}
  emit(mix(col, u_bg, 0.93 * quiet(uv)));
}`}var g={id:"iso-converge",name:"Converge",idea:"Two Penrose stairs, one hanging from the top and one rising from the bottom, a half turn apart, with lit towers round the sides. The plain MUON3D wordmark sits in the gap where they meet.",wu:24,ca:1.5,hb3:55,lim:15.6,ft:9,DM:20,rr:2,rl:2,even:!0,screens:!0,towers:[[-6,0,1,15,1,.22],[-4,2,1,11,1,.32],[8,2,1,14,1,.27],[9,5,2,8,0,.42],[0,10,2,7,0,.58],[-3,13,2,4,0,.74],[4,14,2,3,0,.86]],pre:`
/* x: how many layers the print is short of the gap, y: how many balls are on each stair */
vec2 state2(float s) {
  int i = clamp(int(s + 0.5), 0, 7);
  vec2 B[8] = vec2[8](vec2(20.0, 1.0), vec2(16.0, 1.0), vec2(12.0, 2.0), vec2(8.0, 2.0), vec2(4.0, 3.0), vec2(0.0, 3.0), vec2(9.0, 2.0), vec2(10.0, 2.0));
  if (i == 6) return B[clamp(int(u_from + 0.5), 0, 7)];            // error: where the print was, with the balls it had
  return B[i];
}
float layer(float v) { return floor(v) + smoothstep(0.3, 0.7, fract(v)); }   // one whole layer at a time, with a short rest on each`,main:`
  float mid = 0.5 * Hd;
  vec2 s2 = mix(state2(u_prev), state2(u_step), u_stepMix);
  float cw = 2.0 * md.y * (0.5 - 0.5 * cos(u_time * 0.4 - 0.63)) - md.y;   // wait: -1..1, slowly (0.2 in the still)
  g_P = st.x + 0.16 * cw; g_win = st.y + 0.2 * cw;                 // the towers and their windows go with it
  g_nb = s2.y; g_mid = mid; g_sh = layer(s2.x - 4.0 * cw) * M * S0;
  g_slip = layer(5.0 * g_brk) * M;                                 // error: the far side of the fault slips five layers towards the gap
  g_fall = layer(8.0 * g_brk) * M;                                 // and the treads on the fault fall up to eight
  g_acc = mix(u_accent, mix(u_bg, u_fg, 0.45), 0.9 * g_brk);       // and the colour drains out of everything
  g_fl = dp.y > mid ? 1.0 : 0.0;                                   // the lower half is the same city turned half a turn: it stands on the bottom edge
  col = shot((g_fl > 0.5 ? vec2(540.0, Hd) - dp : dp) + vec2(0.0, g_sh));
  /* error: bits of the print fall as square pixels. Every particle is one or two "pixels" square on a grid of G whole device pixels (about 5
     design pixels), and it moves a whole grid square at a time, so its edges are always crisp: no soft edge, no round shape. Jack (2 Dec 23:55Z,
     7 Dec, twice): fewer of them and less often, slower, spread evenly across the width (no clump at the fault) from varied heights, and each
     one starts fading as soon as it appears, gone well before the wordmark */
  if (g_brk > 0.01) {
    float kq = u_res.x / 540.0, G = max(2.0, floor(5.0 * kq + 0.5)), gd = G / kq;
    vec2 D = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y);
    if (g_fl > 0.5) D = u_res - D;
    vec2 gc = floor(D / G);
    float xc = 270.0 + (UF - CA) * S0 * CX;                         // the fault on the panel
    float hy = D.y / kq, gx = (gc.x + 0.5) * gd;                    // only the rows a particle can be in
    if (gx > 16.0 && gx < 524.0 && hy > 2.0 * S0 - g_sh - 2.0 * gd && hy < min(22.5 * S0 - g_sh, mid - 30.0) + 3.0 * gd) {
      for (int n = 0; n < 4; n++) {
        float c = gc.x - float(n / 2), j = float(n - 2 * (n / 2));
        float hA = hash12(vec2(c, 17.0 + j * 5.0 + g_fl * 37.0));
        if (hA > 0.13) continue;                                     // even across the width: no clump at the fault
        float hB = hash12(vec2(c, 61.0 + j * 9.0 + g_fl * 11.0));
        float ph = u_time * (0.035 + 0.045 * hB) + hA * 31.0, cy = floor(ph), fall = (ph - cy) / 0.6;   // slow, and gone for the last 40% of its cycle
        if (fall > 1.0) continue;
        float hC = hash12(vec2(c + cy * 3.7, 5.0 + j)), hD = hash12(vec2(cy + j * 2.0, c * 1.3 + 9.0));
        float y0 = (2.0 + 11.0 * hC) * S0 - g_sh, yp = y0 + fall * (3.0 + 5.0 * hD) * S0;
        float sz = hD > 0.72 ? 2.0 : 1.0, ry = gc.y - floor(yp / gd);
        if (gc.x - c >= sz || ry < 0.0 || ry >= sz) continue;
        float en = smoothstep(0.0, 0.08, fall) * (1.0 - smoothstep(0.45, 1.0, fall)) * clamp(1.0 - (yp - y0) / max(0.6 * (mid - 40.0 - y0), 1.0), 0.0, 1.0);   // fades from the start, gone well before the wordmark
        col = mix(col, mix(u_bg, u_fg, mix(0.30, 0.70, hC)), g_brk * floor(en * 6.0 + 0.5) / 6.0);
      }
    }
  }
  col = mix(u_bg, col, edgeX(uv) * smoothstep(-0.008, 0.05, min(uv.y, 1.0 - uv.y)));
  vec2 gq = (dp - vec2(270.0, mid)) / vec2(170.0, 58.0);
  col = mix(col, u_accent, 0.09 * g_lit * exp(-dot(gq, gq)) * edgeX(uv));      // done: a soft light in the gap where the two prints meet
  col = mix(col, mix(ink, u_accent, g_lit), logoA(dp - vec2(270.0, mid), 284.0));`},k=typeof WeakMap=="function"?new WeakMap:null;function A(e){var a=e&&e.el,t=k&&a?k.get(a):null;return e&&e.step!==6&&(t=e.step),t==null&&(t=3),k&&a&&k.set(a,t),t}var S=T(g);S.un.u_from=A;function E(e){var a=!!e.even,t=a?[2,2,2,2]:[4,4,2,2],s=[0,4,8].concat(a?[10]:[]).length;return{stepsPerSide:t,piers:s,treads:a?8:12}}var F={id:g.id,name:g.name,idea:g.idea,by:B,origin:"new",kind:"gl",families:["signin"],textures:{u_logo:new URL("./assets/muon3d-logo.png",import.meta.url).href.split("/").pop()},uniforms:S.un,frag:U(g,S)},X={GEOMETRY:E(g),geometryOf:E};export{X as debug,F as default};
