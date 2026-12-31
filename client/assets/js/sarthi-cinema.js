// 4-second page films at 120 BPM: art entrance, meaningful action, title slam, drop, slice-out
const T = Math.PI * 2,
  A = new URL("../", import.meta.url).href;
const cl = (v) => Math.max(0, Math.min(1, v));
const out = (v) => 1 - (1 - cl(v)) ** 4;
const back = (v) => {
  v = cl(v) - 1;
  return 1 + v * v * (2.7 * v + 1.7);
};
const rnd = (i) => Math.abs((Math.sin(i * 91.7) * 4375.85) % 1);

// Uses name.webp if present. Otherwise shrinks name.png in the browser and caches the small copy.
async function load(name) {
  const img = (src) =>
    new Promise((ok) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => ok(null);
      i.src = src;
    });
  const webp = await img(`${A}${name}.webp`);
  if (webp) return webp;
  const png = `${A}${name}.png`,
    id = `${png}?small=1`;
  let store;
  try {
    store = await caches.open("sarthi-art");
    const hit = await store.match(id);
    if (hit) {
      const url = URL.createObjectURL(await hit.blob()),
        i = await img(url);
      URL.revokeObjectURL(url);
      if (i) return i;
    }
  } catch {}
  const big = await img(png);
  if (big && store) {
    const c = document.createElement("canvas"),
      k = Math.min(1, 1600 / Math.max(big.width, big.height));
    c.width = big.width * k;
    c.height = big.height * k;
    c.getContext("2d").drawImage(big, 0, 0, c.width, c.height);
    c.toBlob(
      (b) => b && store.put(id, new Response(b)).catch(() => {}),
      "image/webp",
      0.8,
    );
  }
  return big;
}

// page: art, entrance, effects, battle cry, mood
const FILMS = {
  dashboard: ["chariot", "punch", "embers bolts", "CHARGE!", "war"],
  tasks: ["arrows", "slash", "arrows embers", "CLEAR THEM ALL", "war"],
  planner: ["chakravyuha", "iris", "chakra bolts", "PLAN THE BREACH", "war"],
  timetable: ["krishna-1", "doors", "chakra embers", "OWN THE HOUR", "divine"],
  calendar: ["shankh", "iris", "waves petals", "MARK THE DAY", "divine"],
  focus: ["matsya", "punch", "target", "SEE ONLY THE EYE", "calm"],
  courses: ["gurukul", "doors", "embers waves", "LEARN. RISE.", "divine"],
  explore: ["art-gateway", "doors", "embers chakra", "OPEN THE GATE", "divine"],
  dsa: ["chakravyuha", "tiles", "target bolts", "BREAK THROUGH", "war"],
  tracker: ["chakravyuha", "slash", "chakra arrows", "NEXT GATE", "war"],
  webdev: [
    "mayasabha",
    "tiles",
    "chakra petals",
    "BUILD THE IMPOSSIBLE",
    "divine",
  ],
  academics: ["matsya", "slash", "target embers", "HIT THE MARK", "calm"],
  hackathons: ["shankh", "punch", "waves bolts", "SOUND THE CONCH", "war"],
  reading: ["gurukul", "iris", "petals", "ONE MORE PAGE", "calm"],
  oratory: ["krishna-2", "iris", "waves petals", "SPEAK WITH FIRE", "divine"],
  fitness: ["bhima", "punch", "bolts embers", "CRUSH IT", "war"],
  habits: ["diya", "iris", "embers", "KEEP THE FLAME", "calm"],
  journal: ["diya", "doors", "embers petals", "TELL THE TRUTH", "calm"],
  "reset-room": ["krishna-3", "iris", "petals waves", "BEGIN AGAIN", "calm"],
  evidence: ["logo", "tiles", "chakra embers", "PROOF, NOT PROMISES", "divine"],
  rewards: ["art-today", "punch", "coins", "YOU EARNED IT", "divine"],
  sharemarket: ["chaupar", "tiles", "coins bolts", "PLAY WISE", "war"],
  analytics: ["vishwaroop", "punch", "chakra waves", "SEE IT ALL", "divine"],
  settings: ["krishna-3", "slash", "chakra", "TUNE THE CHARIOT", "calm"],
  styleguide: ["logo", "doors", "chakra petals", "CRAFT IT", "calm"],
};

const circle = (x, a, b, r) => {
  x.beginPath();
  x.arc(a, b, Math.max(0, r), 0, T);
};
const FX = {
  arrows(x, t, w, h) {
    for (let i = 0; i < 34; i++) {
      const k = cl((t - 0.5 - rnd(i) * 1.8) / 0.55);
      if (!k || k === 1) continue;
      const a = -w * 0.3 + rnd(i + 5) * w + k * w * 0.5,
        b = -80 + k * (h + 160);
      x.save();
      x.translate(a, b);
      x.rotate(Math.atan2(h, w * 0.5));
      x.fillRect(-130, -2, 130, 4);
      x.beginPath();
      x.moveTo(22, 0);
      x.lineTo(-4, -9);
      x.lineTo(-4, 9);
      x.fill();
      x.restore();
    }
  },
  chakra(x, t, w, h) {
    const R = Math.min(w, h) * 0.42 * back(t / 1.2);
    x.save();
    x.translate(w / 2, h * 0.42);
    x.rotate(t * t * 0.9);
    x.globalAlpha = 0.75;
    for (const r of [1, 0.86, 0.3]) {
      x.lineWidth = r === 1 ? 7 : 2;
      circle(x, 0, 0, R * r);
      x.stroke();
    }
    for (let i = 0; i < 24; i++) {
      x.rotate(T / 24);
      x.fillRect(R * 0.3, -1, R * 0.56, 2);
      x.beginPath();
      x.moveTo(R * 1.14, 0);
      x.lineTo(R, -8);
      x.lineTo(R, 8);
      x.fill();
    }
    x.restore();
  },
  embers(x, t, w, h) {
    for (let i = 0; i < 110; i++) {
      const b = h - ((rnd(i) * h + t * (90 + rnd(i + 2) * 320)) % h);
      x.fillRect(
        rnd(i + 1) * w + Math.sin(t * 3 + i) * 30,
        b,
        2 + rnd(i + 3) * 3,
        3 + rnd(i + 4) * 9,
      );
    }
  },
  petals(x, t, w, h) {
    for (let i = 0; i < 50; i++) {
      x.save();
      x.translate(
        (rnd(i) * w + t * 110) % w,
        (rnd(i + 1) * h + t * (80 + rnd(i + 2) * 150)) % h,
      );
      x.rotate(t * 2 + i);
      x.fillStyle = "#ffb3c7";
      x.beginPath();
      x.ellipse(0, 0, 11, 5 * Math.abs(Math.cos(t * 4 + i)) + 1, 0, 0, T);
      x.fill();
      x.restore();
    }
  },
  coins(x, t, w, h) {
    for (let i = 0; i < 80; i++) {
      const s = t - 1 - rnd(i) * 0.8;
      if (s < 0) continue;
      const a = w / 2 + (rnd(i + 1) - 0.5) * w * s,
        b = h * 0.55 - (300 + rnd(i + 2) * 500) * s + 520 * s * s;
      x.beginPath();
      x.ellipse(a, b, 12 * Math.abs(Math.cos(t * 9 + i)) + 2, 12, 0, 0, T);
      x.fill();
    }
  },
  bolts(x, t, w, h) {
    x.save();
    x.translate(w / 2, -h * 0.1);
    x.globalAlpha = 0.09 * cl(t);
    for (let i = -4; i <= 4; i++) {
      x.save();
      x.rotate(i * 0.17 + Math.sin(t * 0.6 + i) * 0.04);
      x.beginPath();
      x.moveTo(0, 0);
      x.lineTo(-28, h * 1.4);
      x.lineTo(28, h * 1.4);
      x.fill();
      x.restore();
    }
    x.restore();
  },
  waves(x, t, w, h) {
    for (let i = 0; i < 8; i++) {
      const k = (t - i * 0.5) / 1.1;
      if (k < 0 || k > 1) continue;
      x.save();
      x.globalAlpha = 1 - k;
      x.lineWidth = 16 * (1 - k);
      circle(x, w / 2, h * 0.42, out(k) * Math.max(w, h) * 0.75);
      x.stroke();
      x.restore();
    }
  },
  target(x, t, w, h) {
    const k = out((t - 0.4) / 1.1),
      r = Math.min(w, h) * (0.14 + (1 - k) * 0.8),
      a = w / 2,
      b = h * 0.42;
    x.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      x.save();
      x.translate(a, b);
      x.rotate((1 - k) * 5 * (i % 2 ? 1 : -1));
      x.setLineDash([r * 0.7, r * 0.25]);
      circle(x, 0, 0, r * (1 + i * 0.3));
      x.stroke();
      x.restore();
    }
    const q = cl((t - 1.75) / 0.25) ** 3;
    if (q) {
      const tip = -60 + (a + 60) * q;
      x.fillRect(tip - 260, b - 3, 260, 6);
      x.beginPath();
      x.moveTo(tip + 18, b);
      x.lineTo(tip - 10, b - 14);
      x.lineTo(tip - 10, b + 14);
      x.fill();
    }
  },
};

function cover(x, img, w, h, s, fill) {
  const z =
    (fill
      ? Math.max(w / img.width, h / img.height)
      : Math.max(w / img.width, (h / img.height) * (w < h ? 0.62 : 1))) * s;
  x.drawImage(
    img,
    (w - img.width * z) / 2,
    (h - img.height * z) * (fill ? 0.5 : 0.42),
    img.width * z,
    img.height * z,
  );
}

const veil = (x, k, w, h, draw) => {
  x.globalAlpha = k;
  draw(1.18 - 0.18 * k);
  x.globalAlpha = 1;
};
const bloom = (x, k, w, h, draw) => {
  const r = Math.hypot(w, h) * k;
  x.save();
  circle(x, w / 2, h * 0.42, r);
  x.clip();
  draw(1.12 - 0.12 * k);
  x.restore();
  if (k < 1) {
    x.save();
    x.globalAlpha = 1 - k;
    x.lineWidth = 2;
    circle(x, w / 2, h * 0.42, r);
    x.stroke();
    x.restore();
  }
};
const unfold = (x, k, w, h, draw) => {
  const half = (w / 2) * k;
  x.save();
  x.beginPath();
  x.rect(w / 2 - half, -40, half * 2, h + 80);
  x.clip();
  draw(1.12 - 0.12 * k);
  x.restore();
  if (k < 1) for (const s of [-1, 1]) x.fillRect(w / 2 + s * half, 0, 1.5, h);
};
const ENTER = {
  punch: veil,
  tiles: veil,
  iris: bloom,
  slash: unfold,
  doors: unfold,
};

// Silk funk in raga-flavoured E: round bass, soft drums, electric piano, santoor, bansuri, temple bell, hall reverb.
function score(ac, bus, mood, key) {
  const t = ac.currentTime + 0.03,
    S = 0.125,
    hz = (n) => 82.41 * 2 ** ((n + key) / 12),
    sr = ac.sampleRate;
  const comp = ac.createDynamicsCompressor();
  comp.connect(bus);
  const hall = ac.createConvolver(),
    wet = ac.createGain(),
    ir = ac.createBuffer(2, sr * 1.8, sr);
  for (let c = 0; c < 2; c++)
    ir.getChannelData(c).forEach(
      (_, i, d) => (d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3),
    );
  hall.buffer = ir;
  wet.gain.value = 0.35;
  hall.connect(wet).connect(comp);
  const noise = ac.createBuffer(1, sr, sr);
  noise.getChannelData(0).forEach((_, i, d) => (d[i] = Math.random() * 2 - 1));
  const env = (at, len, vol, att = 0.008, space = 0) => {
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t + at);
    g.gain.exponentialRampToValueAtTime(vol, t + at + att);
    g.gain.exponentialRampToValueAtTime(0.0001, t + at + len);
    g.connect(comp);
    if (space) g.connect(hall);
    return g;
  };
  const osc = (type, f, at, len, to, end) => {
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t + at);
    if (end)
      o.frequency.exponentialRampToValueAtTime(
        end,
        t + at + Math.min(len, 0.12),
      );
    o.connect(to);
    o.start(t + at);
    o.stop(t + at + len);
    return o;
  };
  const hit = (at, len, vol, f, space) => {
    const s = ac.createBufferSource(),
      b = ac.createBiquadFilter();
    b.type = "bandpass";
    b.frequency.value = f;
    b.Q.value = 1.4;
    s.buffer = noise;
    s.connect(b).connect(env(at, len, vol, 0.004, space));
    s.start(t + at);
    s.stop(t + at + len);
  };
  const soft = mood === "calm" ? 0.6 : 1;
  for (let i = 0; i < 30; i++) {
    const at = i * S + (i % 2 ? 0.024 : 0),
      b = i % 16;
    if ([0, 7, 10].includes(b))
      osc("sine", 110, at, 0.3, env(at, 0.3, 0.6 * soft), 48);
    if (b === 4 || b === 12) hit(at, 0.12, 0.3 * soft, 1700, true);
    hit(at, 0.045, (i % 2 ? 0.05 : 0.09) * soft, 9000);
    const n = [
      0,
      null,
      null,
      12,
      null,
      10,
      7,
      null,
      0,
      null,
      3,
      null,
      5,
      null,
      7,
      10,
    ][b];
    if (n !== null) {
      const lp = ac.createBiquadFilter();
      lp.frequency.setValueAtTime(900, t + at);
      lp.frequency.exponentialRampToValueAtTime(160, t + at + 0.2);
      lp.connect(env(at, 0.26, 0.4));
      osc("triangle", hz(n), at, 0.26, lp);
    }
  }
  for (const [at, chord] of [
    [0, [12, 19, 22, 26]],
    [1, [8, 15, 19, 24]],
    [2, [10, 17, 22, 26]],
    [3, [12, 19, 26, 31]],
  ])
    chord.forEach((n, i) =>
      osc(
        "sine",
        hz(n),
        at + i * 0.012,
        0.95,
        env(at + i * 0.012, 0.95, 0.075, 0.02, true),
      ),
    );
  [24, 26, 27, 31, 34, 36, 38, 43].forEach((n, i) => {
    const at = 0.9 + i * 0.09;
    osc("triangle", hz(n), at, 0.5, env(at, 0.5, 0.07, 0.004, true));
  });
  const tune = {
    war: [24, 27, 31, 34, 36],
    divine: [31, 33, 35, 33, 36],
    calm: [31, 29, 27, 26, 24],
  }[mood];
  tune.forEach((n, i) => {
    const at = 0.3 + i * 0.55,
      len = i === 4 ? 1.4 : 0.62,
      g = env(at, len, 0.2, 0.09, true);
    const o = osc("sine", hz(n - 1), at, len, g, hz(n)),
      lfo = ac.createOscillator(),
      depth = ac.createGain();
    lfo.frequency.value = 5.2;
    depth.gain.value = hz(n) * 0.009;
    lfo.connect(depth).connect(o.frequency);
    lfo.start(t + at);
    lfo.stop(t + at + len);
    hit(at, len * 0.6, 0.018, hz(n) * 2, true);
  });
  for (const n of [0, 7]) osc("sine", hz(n), 0, 4, env(0, 4, 0.09, 0.6));
  [1, 2.76, 5.4].forEach((m, i) =>
    osc("sine", hz(24) * m, 3, 1.4, env(3, 1.4, 0.14 / (i + 1), 0.006, true)),
  );
}

export async function playCinema(page, scene) {
  const cfg = FILMS[page];
  if (!cfg || !scene) return;
  const [name, enter, fx, cry, mood] = cfg,
    [title, deva, words] = scene;
  const night = ["dark", "night"].includes(
    document.documentElement.getAttribute("data-theme"),
  );
  const gold = "#ffd45e",
    bg = night ? "#0c0720" : "#2a0d05";
  const key = [...page].reduce((n, c) => n + c.charCodeAt(0), 0) % 5;
  const box = document.createElement("div");
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", `${title}. ${words}`);
  box.style.cssText = `position:fixed;inset:0;z-index:3000;background:${bg}`;
  box.innerHTML = `<canvas style="position:absolute;inset:0;width:100%;height:100%"></canvas><div style="position:absolute;right:16px;top:calc(16px + env(safe-area-inset-top));display:flex;gap:8px"><button type="button"></button><button type="button">Skip</button></div>`;
  const [snd, skip] = box.querySelectorAll("button");
  for (const b of [snd, skip])
    b.style.cssText =
      "min-height:44px;padding:0 18px;border-radius:99px;border:1px solid #e9b44c;background:#180c2ecc;color:#fff;font:700 14px var(--font-body);cursor:pointer";
  document.body.appendChild(box);
  let muted = false,
    ac,
    bus,
    frame,
    start,
    done = false,
    ready = false,
    played = false;
  try {
    muted = localStorage.getItem("sarthi_sound") === "off";
  } catch {}
  const label = () =>
    (snd.textContent = muted
      ? "Music off"
      : ac?.state === "running"
        ? "Music on"
        : "Tap for music");
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // start (or restart) picture and music together
  const play = () => {
    if (done || !ready || played || ac?.state !== "running") return;
    played = true;
    start = undefined;
    score(ac, bus, mood, key);
    label();
  };
  try {
    ac = new AudioContext();
    bus = ac.createGain();
    bus.gain.value = muted ? 0 : 0.8;
    bus.connect(ac.destination);
    ac.onstatechange = () => {
      if (!done) {
        label();
        play();
      }
    };
    ac.resume();
  } catch {}
  label();
  box.addEventListener("pointerdown", () => ac?.resume().then(play));
  snd.onclick = () => {
    if (ac?.state !== "running") muted = false;
    else muted = !muted;
    if (bus) bus.gain.value = muted ? 0 : 0.8;
    ac?.resume().then(play);
    try {
      localStorage.setItem("sarthi_sound", muted ? "off" : "on");
    } catch {}
    label();
  };
  const esc = (e) => e.key === "Escape" && end();
  function end() {
    if (done) return;
    done = true;
    cancelAnimationFrame(frame);
    removeEventListener("keydown", esc);
    box.remove();
    ac?.close();
  }
  skip.onclick = end;
  addEventListener("keydown", esc);
  skip.focus();

  if (!document.getElementById("sc-font")) {
    const l = document.createElement("link");
    l.id = "sc-font";
    l.rel = "stylesheet";
    l.href =
      "https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;1,600&family=Tiro+Devanagari+Sanskrit&display=swap";
    document.head.appendChild(l);
  }
  const fontsReady = () =>
    Promise.all(
      ['600 40px "Cormorant Garamond"', '40px "Tiro Devanagari Sanskrit"'].map(
        (f) => document.fonts.load(f, f.includes("Tiro") ? deva : title),
      ),
    ).catch(() => {});
  const wait = () => new Promise((r) => setTimeout(r, 1500, null));
  const [art, sky] = await Promise.all(
    [name, name === "chariot" ? "krishna-1" : null].map((n) =>
      n ? Promise.race([load(n), wait()]) : null,
    ),
  );
  await Promise.race([fontsReady(), wait()]);
  if (done) return;
  const cv = box.querySelector("canvas"),
    x = cv.getContext("2d");

  const gold_ = (y, size) => {
    const g = x.createLinearGradient(0, y - size, 0, y + size * 0.3);
    g.addColorStop(0, "#fffaf0");
    g.addColorStop(0.55, "#f6d38a");
    g.addColorStop(1, "#c89138");
    return g;
  };
  const text = (s, y, size, font, color, w, alpha) => {
    if (alpha <= 0) return;
    x.save();
    x.globalAlpha = cl(alpha);
    x.font = `${font.replace("#", size + "px")}`;
    x.textAlign = "center";
    x.shadowColor = "#000c";
    x.shadowBlur = 16;
    x.fillStyle = color;
    x.fillText(s, w / 2, y, w - 40);
    x.restore();
  };
  const serif = '"Cormorant Garamond", Georgia, serif';
  let dust, dustKey;
  // sample the Sanskrit word into points so gold dust can gather into it
  const gather = (w, y, size) => {
    const c = document.createElement("canvas"),
      g = c.getContext("2d", { willReadFrequently: true });
    c.width = w;
    c.height = Math.ceil(size * 2);
    g.font = `${size}px "Tiro Devanagari Sanskrit", serif`;
    g.textAlign = "center";
    g.fillText(deva, w / 2, size * 1.35, w - 40);
    const d = g.getImageData(0, 0, c.width, c.height).data,
      pts = [];
    for (let j = 0; j < c.height; j += 3)
      for (let i = 0; i < c.width; i += 3)
        if (d[(j * c.width + i) * 4 + 3] > 128)
          pts.push([i, y - size * 1.35 + j]);
    const step = Math.max(1, pts.length / 1400);
    return Array.from(
      { length: Math.floor(pts.length / step) },
      (_, i) => pts[Math.floor(i * step)],
    );
  };
  const paint = (t) => {
    const w = innerWidth,
      h = innerHeight,
      d = Math.min(devicePixelRatio || 1, 1.5);
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) {
      cv.width = w * d;
      cv.height = h * d;
    }
    x.setTransform(d, 0, 0, d, 0, 0);
    x.globalCompositeOperation = "source-over";
    x.globalAlpha = 1;
    x.fillStyle = bg;
    x.fillRect(0, 0, w, h);
    x.save();
    const zoom = 1 + out(t / 4) * 0.06;
    x.translate(w / 2, h / 2);
    x.scale(zoom, zoom);
    x.translate(-w / 2, -h / 2);
    x.fillStyle = x.strokeStyle = gold;
    const base = sky || art,
      k = out(t / 1.6);
    if (base) {
      x.globalAlpha = 0.3 * k;
      cover(x, base, w, h, 1.12, true);
      x.globalAlpha = 1;
      ENTER[enter](x, k, w, h, (s) => cover(x, base, w, h, s));
    }
    if (sky && art) {
      const s = Math.min(w, 860),
        a = -s + ((w + s) / 2) * out(t / 2.2) + cl((t - 3) / 1) ** 3 * w * 0.5;
      x.globalCompositeOperation = "screen";
      x.drawImage(
        art,
        a,
        h * 0.6 - (s * art.height) / art.width,
        s,
        (s * art.height) / art.width,
      );
      x.globalCompositeOperation = "source-over";
    }
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#0002");
    g.addColorStop(0.45, "#0000");
    g.addColorStop(0.85, bg);
    x.fillStyle = g;
    x.fillRect(-40, -40, w + 80, h + 80);
    x.fillStyle = x.strokeStyle = gold;
    x.shadowColor = "#ffb347";
    x.shadowBlur = 8;
    x.globalAlpha = 0.55;
    for (const f of fx.split(" ")) FX[f](x, t, w, h);
    x.restore();
    x.save();
    const size = Math.min(w / 7, h / 9, 96),
      y = h * 0.66;
    if (dustKey !== w + "x" + h) {
      dustKey = w + "x" + h;
      dust = gather(w, y, size);
    }
    const fade = 1 - cl((t - 2) / 0.5);
    if (fade > 0) {
      x.fillStyle = "#ffe3a3";
      x.globalAlpha = fade * cl(t * 3);
      dust.forEach(([a, b], i) => {
        const q = 1 - out((t - 0.3 - rnd(i) * 0.6) / 1.2),
          ang = rnd(i + 3) * T + q * 4,
          r = q * (120 + rnd(i + 5) * w * 0.6);
        x.fillRect(a + Math.cos(ang) * r, b + Math.sin(ang) * r * 0.6, 2, 2);
      });
      x.globalAlpha = 1;
    }
    text(
      deva,
      y,
      size,
      '# "Tiro Devanagari Sanskrit", serif',
      gold_(y, size),
      w,
      (t - 1.8) / 0.5,
    );
    const ty = y + size * 0.82,
      a2 = out((t - 2.1) / 0.8);
    x.letterSpacing = `${(1 - a2) * 10 + 1}px`;
    text(
      title,
      ty + (1 - a2) * 14,
      size * 0.6,
      `600 # ${serif}`,
      "#fff8e7",
      w,
      a2,
    );
    x.letterSpacing = "0px";
    const line = out((t - 2.5) / 0.7) * Math.min(w * 0.3, 180);
    x.fillStyle = "#e9b44c";
    x.fillRect(w / 2 - line, ty + size * 0.22, line * 2, 1);
    text(
      words,
      ty + size * 0.55,
      Math.max(16, size * 0.22),
      `500 # ${serif}`,
      "#efe2c4",
      w,
      (t - 2.6) / 0.5,
    );
    const c = out((t - 3) / 0.5),
      cs = Math.min(w / 10, 84),
      call = cry[0] + cry.slice(1).toLowerCase();
    text(
      call,
      h * 0.2 + (1 - c) * 18,
      cs,
      `italic 600 # ${serif}`,
      gold_(h * 0.2, cs),
      w,
      c,
    );
    // exit: a soft circle of light opens onto the page
    const q = cl((t - 3.55) / 0.45);
    if (q > 0) {
      box.style.background = "transparent";
      box.style.pointerEvents = "none";
      const r = q * q * Math.hypot(w, h),
        m = x.createRadialGradient(
          w / 2,
          h * 0.42,
          r * 0.6,
          w / 2,
          h * 0.42,
          r + 1,
        );
      m.addColorStop(0, "#000f");
      m.addColorStop(1, "#0000");
      x.globalCompositeOperation = "destination-out";
      x.fillStyle = m;
      x.fillRect(0, 0, w, h);
      cv.style.opacity = 1 - q * q * q;
    } else cv.style.opacity = 1;
    x.restore();
  };
  ready = true;
  if (still) {
    paint(3.5);
    setTimeout(end, 1500);
    return;
  }
  play();
  const tick = (now) => {
    start ??= now;
    const t = (now - start) / 1000;
    try {
      paint(Math.min(t, 4));
    } catch (e) {
      console.warn(e);
      return end();
    }
    if (t < 4) frame = requestAnimationFrame(tick);
    else end();
  };
  frame = requestAnimationFrame(tick);
}
