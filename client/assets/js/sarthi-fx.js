const playCinema = (() => {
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
    timetable: [
      "krishna-1",
      "doors",
      "chakra embers",
      "OWN THE HOUR",
      "divine",
    ],
    calendar: ["shankh", "iris", "waves petals", "MARK THE DAY", "divine"],
    focus: ["matsya", "punch", "target", "SEE ONLY THE EYE", "calm"],
    courses: ["gurukul", "doors", "embers waves", "LEARN. RISE.", "divine"],
    explore: [
      "art-gateway",
      "doors",
      "embers chakra",
      "OPEN THE GATE",
      "divine",
    ],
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
    evidence: [
      "logo",
      "tiles",
      "chakra embers",
      "PROOF, NOT PROMISES",
      "divine",
    ],
    rewards: ["art-today", "punch", "coins", "YOU EARNED IT", "divine"],
    expenses: ["art-today", "punch", "coins", "GUARD YOUR KOSH", "divine"],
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
    noise
      .getChannelData(0)
      .forEach((_, i, d) => (d[i] = Math.random() * 2 - 1));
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

  async function playCinema(page, scene) {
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
        [
          '600 40px "Cormorant Garamond"',
          '40px "Tiro Devanagari Sanskrit"',
        ].map((f) => document.fonts.load(f, f.includes("Tiro") ? deva : title)),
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
          a =
            -s + ((w + s) / 2) * out(t / 2.2) + cl((t - 3) / 1) ** 3 * w * 0.5;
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

  return playCinema;
})();
export const CEREMONY_MODE = "always"; // "always" | "daily" | "off"
const root = document.documentElement;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const phone = () => innerWidth < 769;
const TAU = Math.PI * 2;
const GOLD = "#f6d38a";

function normalizeTheme(theme) {
  if (typeof theme !== "string") return "light";
  const v = theme.trim().toLowerCase();
  return v === "dark" || v === "night" ? "dark" : "light";
}

function applyTheme(theme) {
  const normalized = normalizeTheme(theme);
  if (normalized === "dark") root.setAttribute("data-theme", "dark");
  else root.removeAttribute("data-theme");
  dispatchEvent(
    new CustomEvent("sarthi:themechange", { detail: { theme: normalized } }),
  );
}

let pendingServerTheme = null;
let savingServerTheme = false;
async function persistThemeToServer(theme) {
  pendingServerTheme = theme;
  if (savingServerTheme) return;
  savingServerTheme = true;
  try {
    while (pendingServerTheme !== null) {
      const target = pendingServerTheme;
      pendingServerTheme = null;
      if (!localStorage.getItem("sarthi_token")) break;
      const { api } = await import("./api.js");
      await api.put("/settings", { theme: target }, { keepalive: true });
    }
  } catch {
    // Keep client preference intact if offline or network fails
  } finally {
    savingServerTheme = false;
  }
}

export function toggleTheme() {
  const next = ["dark", "night"].includes(root.getAttribute("data-theme"))
    ? "light"
    : "dark";
  let hasToken = false;
  try {
    localStorage.setItem("sarthi_theme", next);
    hasToken = Boolean(localStorage.getItem("sarthi_token"));
    if (!hasToken) {
      localStorage.setItem("sarthi_guest_theme", next);
    }
  } catch {}
  try {
    sessionStorage.setItem("sarthi_theme_dirty_at", String(Date.now()));
  } catch {}
  applyTheme(next);
  if (hasToken) {
    persistThemeToServer(next);
  }
}

function palette() {
  const s = getComputedStyle(root),
    v = (n) => s.getPropertyValue(n).trim();
  return {
    dark: root.getAttribute("data-theme") === "dark",
    canvas: v("--bg-canvas"),
    ink: v("--text-ink"),
    accent: v("--accent-blue"),
    gold: v("--gold"),
    green: v("--accent-green"),
  };
}
function makeCanvas(cls) {
  const el = document.createElement("canvas"),
    ctx = el.getContext("2d");
  el.className = cls;
  el.setAttribute("aria-hidden", "true");
  document.body.appendChild(el);
  const size = () => {
    const d = Math.min(devicePixelRatio || 1, phone() ? 1.5 : 2);
    el.width = innerWidth * d;
    el.height = innerHeight * d;
    ctx.setTransform(d, 0, 0, d, 0, 0);
  };
  size();
  addEventListener("resize", size);
  return {
    el,
    ctx,
    remove() {
      removeEventListener("resize", size);
      el.remove();
    },
  };
}

/* Fallback ceremony for pages without a scene: vyuha rings open, an arrow of light flies through */
function vyuha(ctx, p, w, h, c) {
  const x = w / 2,
    y = h * 0.45,
    R = Math.min(w, h) * 0.4;
  const gather = Math.min(p / 0.3, 1),
    strike = Math.max(0, Math.min((p - 0.3) / 0.4, 1));
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  for (let i = 0; i < 7; i++) {
    const a = p * (i % 2 ? -3 : 3) + i,
      gap = 0.3 + strike * 1.6;
    ctx.strokeStyle = i % 2 ? c.accent : c.gold;
    ctx.beginPath();
    ctx.arc(
      x,
      y,
      ((R * (i + 1)) / 7) * (1 + strike * 0.2),
      a + gap / 2,
      a + gap / 2 + (TAU - gap) * gather,
    );
    ctx.stroke();
  }
  if (strike > 0) {
    const head = -40 + (w + 80) * (1 - Math.pow(1 - strike, 3));
    const g = ctx.createLinearGradient(head - w * 0.4, y, head, y);
    g.addColorStop(0, "transparent");
    g.addColorStop(1, c.gold);
    ctx.strokeStyle = g;
    ctx.lineWidth = 5;
    ctx.shadowColor = c.gold;
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.moveTo(head - w * 0.4, y);
    ctx.lineTo(head, y);
    ctx.lineTo(head - 16, y - 10);
    ctx.moveTo(head, y);
    ctx.lineTo(head - 16, y + 10);
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
}

/* ------------------------------------------------------------------ */
/*  MAHABHARAT OPENINGS                                                */
/*  Every page opens with its own battlefield act, then its emblem     */
/*  assembles from thousands of lights, the title strikes in, and the  */
/*  seven gates of the Chakravyuha light one by one.                   */
/* ------------------------------------------------------------------ */

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(v, hi));
const out = (v) => 1 - Math.pow(1 - clamp(v), 4);
const inn = (v) => Math.pow(clamp(v), 3);
const lerp = (a, b, t) => a + (b - a) * t;
const hash = (i, s) => {
  const x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

function arrowGlyph(ctx, hx, hy, ux, uy, len, color, fade) {
  const tx = hx - ux * len,
    ty = hy - uy * len,
    px = -uy,
    py = ux;
  if (fade) {
    const g = ctx.createLinearGradient(tx, ty, hx, hy);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(1, color);
    ctx.strokeStyle = g;
  } else ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(hx, hy);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(hx + ux * 10, hy + uy * 10);
  ctx.lineTo(hx + px * 4.5, hy + py * 4.5);
  ctx.lineTo(hx - px * 4.5, hy - py * 4.5);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 1.6;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(tx + ux * 14, ty + uy * 14);
    ctx.lineTo(tx + px * 5 * s - ux * 3, ty + py * 5 * s - uy * 3);
    ctx.stroke();
  }
}

function rathaWheel(ctx, x, y, r, rot) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.moveTo(x + r * 0.9, y);
  ctx.arc(x, y, r * 0.9, 0, TAU);
  ctx.moveTo(x + r * 0.14, y);
  ctx.arc(x, y, r * 0.14, 0, TAU);
  for (let i = 0; i < 8; i++) {
    const a = rot + (i * TAU) / 8;
    ctx.moveTo(x + Math.cos(a) * r * 0.14, y + Math.sin(a) * r * 0.14);
    ctx.lineTo(x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.9);
  }
  ctx.stroke();
}

/* Acts. c = { ctx, a (0..1 until the strike), b (0..1 after), w, h, cx, cy, R, col, gold, vis, rand, opt } */
/* per-theme colours the acts read each frame */
const K = {
  hi: "#fff1c9",
  hi2: "#fff",
  g1: "rgba(8,3,20,0.9)",
  g2: "rgba(5,2,15,0.4)",
  sil: "#0a0418",
};

const ACTS = {
  /* Abhimanyu breaches the seven rings, one gate at a time */
  breach(c) {
    const { ctx, a, b, cx, cy, R, col, gold, vis } = c;
    const rings = 7,
      sp = out(a),
      sr = R * 1.3 * (1 - sp);
    ctx.lineCap = "round";
    for (let i = 0; i < rings; i++) {
      const r = (R * (i + 1)) / rings,
        appear = out(a * 3 - i * 0.18);
      if (appear <= 0) continue;
      const open = clamp((r - sr) / (R * 0.2)),
        gap = 0.35 + open * 1.5,
        rot = (i % 2 ? -1 : 1) * (a * 2.4 + b * 0.8) + i * 1.1,
        tone = i % 2 ? col : gold;
      ctx.strokeStyle = tone;
      ctx.shadowColor = tone;
      ctx.shadowBlur = 14;
      ctx.lineWidth = 3 - i * 0.14;
      ctx.globalAlpha = clamp(appear * (0.95 - open * 0.4)) * vis;
      ctx.beginPath();
      ctx.arc(
        cx,
        cy,
        r * (0.6 + 0.4 * appear),
        rot + gap / 2,
        rot + TAU - gap / 2,
      );
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.setLineDash([1, 9]);
      ctx.lineWidth = 4;
      ctx.globalAlpha = clamp(appear * 0.55) * vis;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 8, rot, rot + TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (let j = 0; j < 26; j++) {
      const s = sp - j * 0.012;
      if (s < 0) break;
      const r = R * 1.3 * (1 - s),
        ang = -2.4 + s * TAU * 1.6;
      ctx.globalAlpha = (1 - j / 26) * 0.9 * vis;
      ctx.fillStyle = j ? gold : K.hi2;
      ctx.beginPath();
      ctx.arc(
        cx + Math.cos(ang) * r,
        cy + Math.sin(ang) * r,
        (1 - j / 26) * 9 + 2,
        0,
        TAU,
      );
      ctx.fill();
    }
    if (a >= 1) {
      ctx.globalAlpha = (1 - b) * vis;
      ctx.fillStyle = K.hi2;
      ctx.beginPath();
      ctx.arc(cx, cy, 8 + Math.sin(b * 30) * 3 + b * 40, 0, TAU);
      ctx.fill();
    }
  },

  /* Arjuna's Baan Varsha: a volley that lands as a line of arrows */
  arrows(c) {
    const { ctx, a, w, cy, R, col, gold, vis, rand } = c;
    const n = phone() ? 14 : 22,
      gy = cy + R * 0.7;
    ctx.lineCap = "round";
    ctx.strokeStyle = gold;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.5 * out(a * 2) * vis;
    ctx.beginPath();
    ctx.moveTo(w / 2 - (w / 2) * out(a * 2), gy);
    ctx.lineTo(w / 2 + (w / 2) * out(a * 2), gy);
    ctx.stroke();
    for (let i = 0; i < n; i++) {
      const lx = w * (0.06 + (0.88 * i) / (n - 1)) + (rand(i) - 0.5) * 30,
        ly = gy + rand(i + 50) * R * 0.12,
        s = rand(i + 100) * 0.5,
        q = clamp((a - s) / 0.5);
      if (q <= 0) continue;
      const sx = lx + w * 0.18 + rand(i + 150) * w * 0.1,
        sy = -40,
        dx = lx - sx,
        dy = ly - sy,
        len = Math.hypot(dx, dy),
        ux = dx / len,
        uy = dy / len,
        f = q < 1 ? Math.pow(q, 1.6) : 1;
      ctx.shadowColor = gold;
      ctx.shadowBlur = 10;
      ctx.globalAlpha = vis;
      arrowGlyph(
        ctx,
        sx + dx * f,
        sy + dy * f,
        ux,
        uy,
        q < 1 ? 90 : 46,
        q < 1 ? K.hi : gold,
        q < 1,
      );
      ctx.shadowBlur = 0;
      if (q >= 1) {
        const t = clamp((a - s - 0.5) / 0.25);
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.globalAlpha = (1 - t) * 0.8 * vis;
        ctx.beginPath();
        ctx.ellipse(lx, ly, 10 + 30 * t, 4 + 10 * t, 0, 0, TAU);
        ctx.stroke();
      }
    }
  },

  /* Drona's test: see only the eye of the bird */
  target(c) {
    const { ctx, a, b, w, cx, cy, R, col, gold, vis } = c;
    const k = out(a * 1.3),
      pulse = b > 0 ? Math.sin(b * TAU * 2) * 6 * (1 - b) : 0;
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 5; i++) {
      const r = R * (0.22 + 0.17 * i) * (1 + (1 - k) * 1.6) + pulse;
      ctx.strokeStyle = i % 2 ? col : gold;
      ctx.globalAlpha = clamp(k * (0.9 - i * 0.1)) * vis;
      if (i % 2) {
        ctx.setLineDash([14, 10]);
        ctx.lineDashOffset = -a * 200 * (i % 4 ? 1 : -1);
      }
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.strokeStyle = gold;
    ctx.globalAlpha = 0.6 * k * vis;
    ctx.lineWidth = 1.5;
    const L = R * 1.1 * k,
      gp = R * 0.1;
    ctx.beginPath();
    ctx.moveTo(cx - L, cy);
    ctx.lineTo(cx - gp, cy);
    ctx.moveTo(cx + gp, cy);
    ctx.lineTo(cx + L, cy);
    ctx.moveTo(cx, cy - L);
    ctx.lineTo(cx, cy - gp);
    ctx.moveTo(cx, cy + gp);
    ctx.lineTo(cx, cy + L);
    ctx.stroke();
    if (a < 1) {
      ctx.globalAlpha = k * vis;
      ctx.strokeStyle = K.hi2;
      ctx.beginPath();
      ctx.moveTo(cx - R * 0.12, cy);
      ctx.quadraticCurveTo(cx, cy - R * 0.1, cx + R * 0.12, cy);
      ctx.quadraticCurveTo(cx, cy + R * 0.1, cx - R * 0.12, cy);
      ctx.stroke();
      ctx.fillStyle = K.hi2;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.03, 0, TAU);
      ctx.fill();
    }
    const f = clamp((a - 0.5) / 0.5);
    if (f > 0) {
      ctx.shadowColor = gold;
      ctx.shadowBlur = 16;
      ctx.globalAlpha = vis;
      arrowGlyph(ctx, lerp(-60, cx, inn(f)), cy, 1, 0, 170, K.hi, f < 1);
      ctx.shadowBlur = 0;
    }
    for (let j = 0; j < 2 && b > 0; j++) {
      const t = out(b * 1.5 - j * 0.2);
      ctx.strokeStyle = gold;
      ctx.globalAlpha = (1 - t) * 0.7 * vis;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.2 * t, 0, TAU);
      ctx.stroke();
    }
  },

  /* Krishna's Sudarshan Chakra: a blazing saw-edged disc */
  sudarshan(c) {
    const { ctx, a, b, cx, cy, R, col, gold, vis } = c;
    const sc = out(a * 1.1) * (1 + b * 0.15),
      rot = a * a * 16 + b * 4,
      N = 48;
    ctx.lineJoin = "round";
    for (let g = 5; g >= 0; g--) {
      const rr = rot - g * 0.12;
      ctx.globalAlpha = (g ? 0.12 : 0.95) * (1 - b * 0.5) * vis;
      ctx.strokeStyle = gold;
      ctx.lineWidth = g ? 1.5 : 3;
      ctx.shadowColor = gold;
      ctx.shadowBlur = g ? 0 : 22;
      ctx.beginPath();
      for (let i = 0; i <= N; i++) {
        const ang = rr + (i * TAU) / N,
          rad = R * 0.95 * sc * (i % 2 ? 0.8 : 1);
        const x = cx + Math.cos(ang) * rad,
          y = cy + Math.sin(ang) * rad;
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 0.85 * (1 - b * 0.5) * vis;
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    for (const k of [0.6, 0.28]) {
      ctx.beginPath();
      ctx.arc(cx, cy, R * k * sc, 0, TAU);
      ctx.stroke();
    }
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const ang = -rot * 0.5 + (i * TAU) / 8;
      ctx.moveTo(
        cx + Math.cos(ang) * R * 0.28 * sc,
        cy + Math.sin(ang) * R * 0.28 * sc,
      );
      ctx.lineTo(
        cx + Math.cos(ang) * R * 0.6 * sc,
        cy + Math.sin(ang) * R * 0.6 * sc,
      );
    }
    ctx.stroke();
  },

  /* Shankhnaad: the conch sounds, ripples roll across the field */
  conch(c) {
    const { ctx, a, b, cx, cy, R, col, gold, vis } = c;
    for (let i = 0; i < 7; i++) {
      const t = a * 1.5 + b * 1.6 - i * 0.16;
      if (t <= 0) continue;
      const q = t - Math.floor(t);
      ctx.strokeStyle = i % 2 ? col : gold;
      ctx.lineWidth = 5 - i * 0.4;
      ctx.globalAlpha = (1 - q) * 0.8 * (1 - b * 0.6) * vis;
      ctx.beginPath();
      ctx.arc(cx, cy, out(q) * R * 1.7, 0, TAU);
      ctx.stroke();
    }
    ctx.strokeStyle = gold;
    ctx.globalAlpha = 0.35 * out(a) * vis;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 28; i++) {
      const ang = (i / 28) * TAU,
        r1 = R * 0.8,
        r2 = R * (0.8 + 0.5 * out(a) * (0.6 + 0.4 * Math.sin(i * 3 + b * 12)));
      ctx.moveTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      ctx.lineTo(cx + Math.cos(ang) * r2, cy + Math.sin(ang) * r2);
    }
    ctx.stroke();
    const maxT = 4 * Math.PI * out(a * 1.2);
    ctx.lineWidth = 3.5;
    ctx.shadowColor = gold;
    ctx.shadowBlur = 18;
    for (let s = 0; s < 2; s++) {
      ctx.strokeStyle = s ? col : gold;
      ctx.globalAlpha = 0.9 * vis;
      ctx.beginPath();
      for (let t = 0; t <= maxT; t += 0.08) {
        const r = R * 0.06 * Math.exp(0.2 * t),
          ang = t + s * Math.PI + b * 1.5;
        const x = cx + Math.cos(ang) * r,
          y = cy + Math.sin(ang) * r;
        if (t) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
  },

  /* Dawn over Kurukshetra: sun rises behind the army and a Ratha chakra */
  dawn(c) {
    const { ctx, a, b, w, h, cx, cy, R, col, gold, vis, rand } = c;
    const gy = cy + R * 0.65,
      k = out(a * 1.2);
    ctx.strokeStyle = gold;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.22 * k * vis;
    rathaWheel(ctx, cx, cy, R, a * 2 + b * 0.3);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, gy);
    ctx.clip();
    const sy = gy + (1 - k) * R * 0.7,
      sr = R * 0.45;
    ctx.fillStyle = gold;
    ctx.globalAlpha = 0.16 * k * vis;
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * TAU + a * 0.9;
      ctx.beginPath();
      ctx.moveTo(cx, sy);
      ctx.arc(cx, sy, Math.max(w, h), ang, ang + 0.1);
      ctx.fill();
    }
    const g = ctx.createRadialGradient(cx, sy, 0, cx, sy, sr);
    g.addColorStop(0, K.hi);
    g.addColorStop(0.5, gold);
    g.addColorStop(1, col);
    ctx.globalAlpha = vis;
    ctx.fillStyle = g;
    ctx.shadowColor = gold;
    ctx.shadowBlur = 40;
    ctx.beginPath();
    ctx.arc(cx, sy, sr, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.globalCompositeOperation = "source-over";
    const ground = ctx.createLinearGradient(0, gy, 0, h);
    ground.addColorStop(0, K.g1);
    ground.addColorStop(1, K.g2);
    ctx.globalAlpha = k * vis;
    ctx.fillStyle = ground;
    ctx.fillRect(0, gy, w, h - gy);
    ctx.strokeStyle = gold;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();
    ctx.strokeStyle = K.sil;
    ctx.fillStyle = K.sil;
    ctx.lineWidth = 2;
    ctx.globalAlpha = vis;
    for (let i = 0; i < 64; i++) {
      const x = (w * i) / 63,
        hh =
          (18 + rand(i) * (phone() ? 40 : 70)) *
          out(a * 1.6 - rand(i + 9) * 0.5);
      if (hh <= 0) continue;
      ctx.beginPath();
      ctx.moveTo(x, gy);
      ctx.lineTo(x, gy - hh);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x, gy - hh);
      ctx.lineTo(x + 12, gy - hh + 4);
      ctx.lineTo(x, gy - hh + 9);
      ctx.fill();
    }
  },

  /* Kaal Chakra: the wheel of time settles on the real current time */
  kaal(c) {
    const { ctx, a, b, cx, cy, R, col, gold, vis, opt } = c;
    const n = opt || 12,
      k = out(a * 1.2);
    ctx.lineCap = "round";
    ctx.strokeStyle = gold;
    ctx.shadowColor = gold;
    ctx.shadowBlur = 16;
    ctx.lineWidth = 3;
    ctx.globalAlpha = vis;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.95, -Math.PI / 2, -Math.PI / 2 + TAU * k);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.5 * k * vis;
    ctx.setLineDash([3, 9]);
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.78, a * 2, a * 2 + TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    const major = n === 12 ? 3 : 5;
    for (let i = 0; i < n; i++) {
      const lit = a * 1.2 > i / n,
        ang = -Math.PI / 2 + (i / n) * TAU,
        r1 = R * 0.88,
        r2 = R * (lit ? 1.04 : 0.95);
      ctx.strokeStyle = lit ? K.hi : gold;
      ctx.lineWidth = i % major === 0 ? 4 : 2;
      ctx.globalAlpha = (lit ? 1 : 0.25) * vis;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      ctx.lineTo(cx + Math.cos(ang) * r2, cy + Math.sin(ang) * r2);
      ctx.stroke();
    }
    const now = new Date(),
      m =
        -Math.PI / 2 + ((now.getMinutes() + now.getSeconds() / 60) / 60) * TAU,
      hr =
        -Math.PI / 2 +
        (((now.getHours() % 12) + now.getMinutes() / 60) / 12) * TAU,
      mA = m + (1 - out(a)) * TAU * 6,
      hA = hr + (1 - out(a)) * TAU * 1.5;
    ctx.shadowColor = gold;
    ctx.shadowBlur = 12;
    ctx.globalAlpha = vis;
    ctx.strokeStyle = K.hi;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(mA) * R * 0.8, cy + Math.sin(mA) * R * 0.8);
    ctx.stroke();
    ctx.strokeStyle = gold;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(hA) * R * 0.52, cy + Math.sin(hA) * R * 0.52);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = K.hi2;
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, TAU);
    ctx.fill();
    for (let i = 0; i < 3; i++) {
      const ang = a * 3 + b * 1.2 + (i * TAU) / 3;
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.8 * k * vis;
      ctx.beginPath();
      ctx.arc(
        cx + Math.cos(ang) * R * 1.12,
        cy + Math.sin(ang) * R * 1.12,
        4,
        0,
        TAU,
      );
      ctx.fill();
    }
  },

  /* Evening camp: a row of seven diyas is lit, one for each day */
  diya(c) {
    const { ctx, a, b, w, cx, cy, R, col, gold, vis, rand } = c;
    const y = cy + R * 0.72,
      sp = Math.min(w * 0.11, 90);
    for (let i = 0; i < 7; i++) {
      const x = cx + (i - 3) * sp;
      ctx.globalAlpha = 0.9 * vis;
      ctx.fillStyle = "#7a4a14";
      ctx.strokeStyle = gold;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x - 16, y);
      ctx.quadraticCurveTo(x, y + 22, x + 16, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      const te = out((a - (0.12 + i * 0.1)) / 0.2);
      if (te <= 0) continue;
      const H = te * (30 + Math.sin((a + b) * 40 + i * 2) * 3);
      const halo = ctx.createRadialGradient(
        x,
        y - H * 0.5,
        0,
        x,
        y - H * 0.5,
        70 * te,
      );
      halo.addColorStop(0, "rgba(255,190,90,0.4)");
      halo.addColorStop(1, "rgba(255,190,90,0)");
      ctx.globalAlpha = vis;
      ctx.fillStyle = halo;
      ctx.fillRect(x - 80, y - 90, 160, 140);
      ctx.fillStyle = "#ffb547";
      ctx.shadowColor = "#ffb547";
      ctx.shadowBlur = 20;
      ctx.beginPath();
      ctx.moveTo(x, y - 1);
      ctx.bezierCurveTo(x - 10, y - H * 0.4, x - 4, y - H * 0.8, x, y - H);
      ctx.bezierCurveTo(x + 4, y - H * 0.8, x + 10, y - H * 0.4, x, y - 1);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = K.hi;
      ctx.beginPath();
      ctx.ellipse(x, y - H * 0.32, 3, H * 0.24, 0, 0, TAU);
      ctx.fill();
      for (let j = 0; j < 3; j++) {
        const f = (b * 1.5 + j * 0.33 + rand(i * 3 + j)) % 1;
        ctx.globalAlpha = (1 - f) * 0.8 * vis;
        ctx.fillStyle = gold;
        ctx.fillRect(x + Math.sin(f * 7 + i + j) * 10, y - H - f * 90, 2, 2);
      }
    }
  },

  /* Gandiv: the string is drawn, released, and the arrow strikes the heart of the page */
  bow(c) {
    const { ctx, a, b, w, cx, cy, R, col, gold, vis } = c;
    const x0 = Math.max(w * 0.14, cx - R * 1.35),
      half = R * 0.85,
      bulge = R * 0.55 * out(a * 3),
      rel = 0.72,
      pull = a < rel ? R * 0.8 * out(a / rel) : 0,
      vib =
        a >= rel
          ? Math.sin((a - rel + b) * 70) *
            R *
            0.1 *
            Math.exp(-(a - rel + b) * 9)
          : 0;
    ctx.lineCap = "round";
    ctx.shadowColor = gold;
    ctx.shadowBlur = 16;
    ctx.globalAlpha = vis;
    ctx.strokeStyle = gold;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(x0, cy - half);
    ctx.quadraticCurveTo(x0 + bulge * 2, cy, x0, cy + half);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = col;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x0, cy - half);
    ctx.quadraticCurveTo(x0 + bulge * 2, cy, x0, cy + half);
    ctx.stroke();
    ctx.strokeStyle = K.hi2;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x0, cy - half);
    ctx.lineTo(x0 - pull + vib, cy);
    ctx.lineTo(x0, cy + half);
    ctx.stroke();
    ctx.shadowColor = gold;
    ctx.shadowBlur = 14;
    if (a < rel) {
      arrowGlyph(ctx, x0 - pull + R * 1.2, cy, 1, 0, R * 1.2, K.hi, false);
    } else {
      const f = clamp((a - rel) / (1 - rel));
      arrowGlyph(
        ctx,
        lerp(x0 + R * 0.4, cx, f * f),
        cy,
        1,
        0,
        R * 1.2,
        K.hi,
        f < 1,
      );
    }
    ctx.shadowBlur = 0;
  },
};

/* Cinematic openings.
   [title, devanagari, line, colour, arrival style, act, emblem path on a 24x24 grid, act option] */
const SCENES = {
  dashboard: [
    "Aaj ka Ran",
    "आज का रण",
    "Today’s circle has a way through. Take the first step.",
    "#ffb547",
    "rise",
    "dawn",
    "M2 18h20M6 18a6 6 0 0 1 12 0M12 3v5M3 9l4 3M21 9l-4 3M5 22h14",
  ],
  tasks: [
    "Baan Varsha",
    "बाण वर्षा",
    "One arrow. One target. Then the next.",
    "#ffd36b",
    "rows",
    "arrows",
    "M12 2v20M8 6l4-4 4 4M6 6v16M3 9l3-3 3 3M18 6v16M15 9l3-3 3 3",
  ],
  planner: [
    "Vyuha Rachana",
    "व्यूह रचना",
    "When the field changes, redraw the formation.",
    "#7fb4ff",
    "burst",
    "breach",
    "M12 2l10 10-10 10L2 12zM12 7l5 5-5 5-5-5z",
  ],
  timetable: [
    "Kaal Chakra",
    "काल चक्र",
    "Give each hour its post and it will guard you.",
    "#8fd3ff",
    "spiral",
    "kaal",
    "M12 2a10 10 0 1 0 .1 0M12 6v6l4 3M12 2v3M22 12h-3M12 22v-3M2 12h3",
    12,
  ],
  calendar: [
    "Panchang",
    "पंचांग",
    "Every date is a door. Walk through this one.",
    "#b9a2ff",
    "burst",
    "kaal",
    "M15 3a9 9 0 1 0 6 13 8 8 0 0 1-6-13M4 3v4M2 5h4M20 4v2",
    30,
  ],
  focus: [
    "Lakshya",
    "लक्ष्य",
    "See only the eye of the bird.",
    "#ffcf5c",
    "spiral",
    "target",
    "M2 12q10-10 20 0-10 10-20 0M12 9a3 3 0 1 0 .1 0",
  ],
  courses: [
    "Gurukul",
    "गुरुकुल",
    "Every master was once at the first page.",
    "#ffc97a",
    "rows",
    "bow",
    "M12 6Q7 2 2 5v14q5-3 10 1 5-4 10-1V5q-5-3-10 1v14",
  ],
  explore: [
    "Anveshan",
    "अन्वेषण",
    "Curiosity is courage without armour.",
    "#c79bff",
    "burst",
    "conch",
    "M12 2l2.5 7.500L22 12l-7.500 2.500L12 22l-2.500-7.500L2 12l7.500-2.500z",
  ],
  dsa: [
    "Chakra Bheda",
    "चक्रभेद",
    "Abhimanyu knew the way in. Learn the way out too.",
    "#5ef0d0",
    "spiral",
    "breach",
    "M12 2a10 10 0 1 1-9 6M12 6a6 6 0 1 1-6 6M12 10a2 2 0 1 1-2 2",
  ],
  webdev: [
    "Maya Sabha",
    "माया सभा",
    "Build what did not exist this morning.",
    "#6ec6ff",
    "rows",
    "sudarshan",
    "M3 22V10l9-8 9 8v12M9 22v-7h6v7M2 22h20",
  ],
  academics: [
    "Pariksha",
    "परीक्षा",
    "Drona asked what Arjuna saw. You have trained for this.",
    "#9fb0ff",
    "burst",
    "target",
    "M7 2q18 10 0 20M7 2v20M2 12h20M18 9l4 3-4 3",
  ],
  hackathons: [
    "Ranbheri",
    "रणभेरी",
    "Enter with an idea. Leave with something real.",
    "#ff9a5c",
    "burst",
    "conch",
    "M5 22V2h15l-4 5 4 5H5",
  ],
  reading: [
    "Vatavriksha",
    "वटवृक्ष",
    "Read slowly. Let it stay.",
    "#9be8a8",
    "fall",
    "diya",
    "M12 22V10M12 14l-5-4M12 12l5-4M3 9a9 7 0 0 1 18 0q-9 4-18 0M6 22h12",
  ],
  oratory: [
    "Sabha",
    "सभा",
    "Speak the truth calmly and the hall will listen.",
    "#ffc061",
    "rows",
    "conch",
    "M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v4M8 22h8",
  ],
  fitness: [
    "Akhada",
    "अखाड़ा",
    "Strength is a promise kept daily.",
    "#ff7a45",
    "rise",
    "bow",
    "M14 10L4 21M17 2a5 5 0 1 0 .1 0M17 4v6M14 7h6",
  ],
  habits: [
    "Sadhana",
    "साधना",
    "Small flames, kept daily, outshine one great fire.",
    "#ffb84d",
    "rise",
    "diya",
    "M3 15h18q-2 7-9 7t-9-7M12 2q6 7 0 11-6-4 0-11",
  ],
  journal: [
    "Shivir",
    "शिविर",
    "The battle is done for today. Set it down gently.",
    "#ffd08a",
    "fall",
    "diya",
    "M4 22C6 12 12 3 21 2c0 9-6 15-14 15M4 22l9-12",
  ],
  "reset-room": [
    "Vishram",
    "विश्राम",
    "Rest is part of the war. Begin again when ready.",
    "#8ee6d6",
    "rise",
    "diya",
    "M12 4q5 7 0 14-5-7 0-14M12 18Q3 18 2 9q8 1 10 9 2-8 10-9-1 9-10 9M4 22h16",
  ],
  evidence: [
    "Vijay Stambh",
    "विजय स्तंभ",
    "Proof that you showed up.",
    "#ffd76a",
    "rise",
    "dawn",
    "M8 22h8M9 22V8l3-6 3 6v14M7 12h10M7 17h10",
  ],
  rewards: [
    "Kosh",
    "कोश",
    "Earned with patience, enjoyed without guilt.",
    "#ffce45",
    "fall",
    "sudarshan",
    "M3 11h18v10H3zM3 11q0-8 9-8t9 8M12 9v6",
  ],
  expenses: [
    "Kosh & Sankalp",
    "कोश",
    "Track every rupee cleanly. Protect your freedom.",
    "#ffce45",
    "fall",
    "sudarshan",
    "M3 6h18v12H3zM16 12h4M7 10h5",
  ],
  sharemarket: [
    "Chaupar",
    "चौपड़",
    "Yudhishthira staked everything. You only paper-trade.",
    "#7ee0b5",
    "rows",
    "kaal",
    "M2 20l6-8 4 4 10-12M16 4h6v6M2 23h20",
    12,
  ],
  analytics: [
    "Sanjaya Drishti",
    "संजय दृष्टि",
    "See the whole field clearly, and kindly.",
    "#8ab8ff",
    "spiral",
    "target",
    "M4 22V12M10 22V5M16 22v-8M22 22V2",
  ],
  settings: [
    "Sarathya",
    "सारथ्य",
    "A tuned chariot carries you further.",
    "#b8c8ff",
    "spiral",
    "sudarshan",
    "M12 2a10 10 0 1 0 .1 0M12 2v20M2 12h20M5 5l14 14M19 5L5 19",
  ],
  styleguide: [
    "Shastragar",
    "शस्त्रागार",
    "One family, one craft.",
    "#ffbd66",
    "burst",
    "arrows",
    "M4 20L20 4M14 4h6v6M4 4l16 16M4 10V4h6",
  ],
};
const CALM = ["reading", "journal", "habits", "reset-room"];

function sceneFor(page) {
  if (page !== "tracker") return SCENES[page];
  const slug = new URLSearchParams(location.search).get("slug") || "yatra";
  const title = slug
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (m) => m.toUpperCase());
  return [
    title,
    "चक्रव्यूह",
    "Every gate you pass is one you cannot be pushed back through.",
    identityFor(slug).accent,
    "rise",
    "breach",
    "M2 22q14-2 8-8t8-8M18 6V2l4 2-4 2M3 22h.1M10 14h.1",
  ];
}

/* ------------------------------------------------------------------ */
/*  CINEMATIC v2: every page opens inside the Pravesh Dwar painting.   */
/*  One shared plate (art-gateway.webp) graded per page and per theme, */
/*  geometry that draws itself, depth, light, a forged title that      */
/*  glides into the page's real heading. Finished without the art too. */
/* ------------------------------------------------------------------ */
const ART_URL = new URL("../art-gateway.webp", import.meta.url).href;
const art = { img: null, at: 0 };
function loadArt() {
  if (art.img) return;
  try {
    const im = new Image();
    im.decoding = "async";
    im.src = ART_URL;
    art.img = im;
  } catch {}
}
const artReady = () =>
  !!(art.img && art.img.complete && art.img.naturalWidth > 0);
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => {
  const x = hexRgb(a),
    y = hexRgb(b);
  return (
    "#" +
    x
      .map((v, i) =>
        Math.round(v + (y[i] - v) * t)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
};
const rgba = (h, al) => {
  const [r, g, b] = hexRgb(h);
  return `rgba(${r},${g},${b},${al})`;
};
const glowSprite = (core, mid) => {
  const s = document.createElement("canvas");
  s.width = s.height = 48;
  const g = s.getContext("2d"),
    r = g.createRadialGradient(24, 24, 0, 24, 24, 24);
  r.addColorStop(0, core);
  r.addColorStop(0.28, mid);
  r.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 48, 48);
  return s;
};

function cinematic(page, [title, deva, line, colour, style, act, path, opt]) {
  const calm = CALM.includes(page),
    HIT = calm ? 0.46 : 0.4;
  let seed = 7;
  for (const ch of page + title) seed = (seed * 31 + ch.charCodeAt(0)) | 0;
  seed = Math.abs(seed) % 1000;
  const rand = (i) => hash(i, seed);
  const emblem = new Path2D(path);
  const focusX = 0.6 + rand(1) * 0.22,
    dir0 = rand(2) < 0.5 ? -1 : 1;
  const motes = Array.from({ length: phone() ? 38 : 84 }, (_, i) => ({
    x: rand(i + 10),
    y: rand(i + 200),
    z: 0.25 + rand(i + 400) * 0.75,
    ph: rand(i + 600) * TAU,
    sp: 0.4 + rand(i + 800),
  }));
  const chars = [...title];
  const colL = mix(colour, "#13233f", 0.5);
  const sprD = glowSprite("#ffffff", "#f6d38a"),
    sprL = glowSprite("#fff4cf", "#d99a1e");
  let buzzed = false;
  loadArt();

  return (ctx, p, w, h) => {
    const dark = root.getAttribute("data-theme") === "dark";
    const now = performance.now();
    if (artReady() && !art.at) art.at = now;
    const col = dark ? colour : colL,
      gold = dark ? GOLD : "#b98015";
    K.hi = dark ? "#fff1c9" : "#82560d";
    K.hi2 = dark ? "#ffffff" : "#13233f";
    K.g1 = dark ? "rgba(8,3,20,0.9)" : "rgba(26,58,102,0.55)";
    K.g2 = dark ? "rgba(5,2,15,0.4)" : "rgba(26,58,102,0.25)";
    K.sil = dark ? "#0a0418" : "#1a3a66";
    const veil = 1 - clamp((p - 0.8) / 0.2),
      cx = w / 2,
      cy = h * 0.4,
      R = Math.min(w, h) * 0.36,
      a = clamp(p / HIT),
      b = clamp((p - HIT) / 0.38),
      hit = clamp((p - HIT) / 0.3),
      L = Math.hypot(w, h),
      add = dark ? "lighter" : "source-over";

    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    if (!calm && p >= HIT && !buzzed) {
      buzzed = true;
      try {
        navigator.vibrate?.([30, 30, 70]);
      } catch {}
    }

    /* ---- camera: a slow push, and one smooth kick at the strike ---- */
    ctx.save();
    const jolt = calm || p < HIT ? 0 : 0.022 * Math.exp(-(p - HIT) * 38);
    const push = 1 + 0.06 * p + jolt;
    ctx.translate(cx, cy);
    ctx.scale(push, push);
    ctx.translate(-cx, -cy);

    /* ---- the plate: sky, then the shared painting graded for this page ---- */
    const base = ctx.createLinearGradient(0, 0, 0, h);
    if (dark) {
      base.addColorStop(0, "#05020f");
      base.addColorStop(0.55, "#150c33");
      base.addColorStop(1, "#2a1660");
    } else {
      base.addColorStop(0, "#f5fbff");
      base.addColorStop(0.6, "#d9ebf8");
      base.addColorStop(1, "#e3f6ec");
    }
    ctx.fillStyle = base;
    ctx.fillRect(-w * 0.1, -h * 0.1, w * 1.2, h * 1.2);
    const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 2.4);
    halo.addColorStop(0, rgba(col, dark ? 0.34 : 0.22));
    halo.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = halo;
    ctx.fillRect(-w * 0.1, -h * 0.1, w * 1.2, h * 1.2);
    if (artReady()) {
      const ar = clamp((now - art.at) / 800) * out(p * 5);
      const im = art.img,
        zoom = 1.12 - 0.05 * p,
        s = Math.max(w / im.naturalWidth, h / im.naturalHeight) * zoom,
        dw = im.naturalWidth * s,
        dh = im.naturalHeight * s;
      let x = -(dw - w) * focusX + dir0 * (p - 0.5) * 36;
      x = Math.min(0, Math.max(w - dw, x));
      const y = -(dh - h) * 0.42;
      ctx.save();
      if (dark) {
        ctx.globalAlpha = 0.86 * ar;
      } else {
        ctx.globalCompositeOperation = "multiply";
        ctx.globalAlpha = 0.5 * ar;
      }
      ctx.drawImage(im, x, y, dw, dh);
      ctx.restore();
    }
    ctx.save();
    ctx.globalCompositeOperation = "soft-light";
    ctx.globalAlpha = dark ? 0.55 : 0.4;
    ctx.fillStyle = col;
    ctx.fillRect(-w * 0.1, -h * 0.1, w * 1.2, h * 1.2);
    ctx.restore();

    /* ---- god rays, brighter at the strike ---- */
    ctx.save();
    ctx.globalCompositeOperation = add;
    ctx.fillStyle = dark ? "#f6d38a" : "#e9b44c";
    ctx.globalAlpha =
      (dark ? 0.09 : 0.11) * out((p - 0.18) / 0.3) * veil * (1 + hit * 0.9);
    for (let i = 0; i < 14; i++) {
      const an = (i / 14) * TAU + p * 0.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(an) * L, cy + Math.sin(an) * L);
      ctx.lineTo(cx + Math.cos(an + 0.07) * L, cy + Math.sin(an + 0.07) * L);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    /* ---- sacred geometry: thin rings that draw themselves ---- */
    ctx.save();
    ctx.globalCompositeOperation = add;
    ctx.lineCap = "round";
    ctx.lineWidth = 1.3;
    for (let i = 0; i < 7; i++) {
      const r = R * (1.12 + 0.13 * i),
        draw = out(a * 1.5 - i * 0.09),
        gap = 0.5 + hit * 1.4,
        rot = (i % 2 ? -1 : 1) * (a * 2.2 + b * 0.5) + i * 1.3;
      if (draw <= 0) continue;
      ctx.strokeStyle = i % 2 ? col : gold;
      ctx.globalAlpha = (0.55 - i * 0.04) * veil;
      ctx.beginPath();
      ctx.arc(cx, cy, r, rot + gap / 2, rot + gap / 2 + (TAU - gap) * draw);
      ctx.stroke();
      ctx.setLineDash([1, 9]);
      ctx.globalAlpha = 0.35 * veil * draw;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 7, rot, rot + TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    /* ---- depth: motes drift upward in three parallax layers ---- */
    ctx.save();
    ctx.globalCompositeOperation = add;
    const spr = dark ? sprD : sprL;
    for (const m of motes) {
      const t = (p * m.sp * 0.9 + m.y) % 1,
        y = h * (1.1 - t * 1.2),
        x =
          m.x * w +
          Math.sin(p * 7 + m.ph) * 22 * m.z +
          (p - 0.5) * 60 * m.z * dir0,
        size = (3 + m.z * 9) * (1 + 0.4 * hit * (1 - hit));
      ctx.globalAlpha =
        veil *
        (0.25 + 0.5 * Math.abs(Math.sin(p * 9 + m.ph))) *
        m.z *
        (dark ? 1 : 0.75);
      ctx.drawImage(spr, x - size / 2, y - size / 2, size, size);
    }
    ctx.restore();

    /* ---- the act of the page ---- */
    ctx.save();
    ctx.globalCompositeOperation = add;
    (ACTS[act] || ACTS.breach)({
      ctx,
      a,
      b,
      p,
      w,
      h,
      cx,
      cy,
      R,
      col,
      gold,
      vis: veil * (1 - 0.5 * out(b * 2)),
      rand,
      opt,
    });
    ctx.restore();

    /* ---- the emblem is drawn in light, line by line ---- */
    {
      const k = out((p - 0.12) / 0.3),
        S = R * 0.62;
      if (k > 0) {
        ctx.save();
        ctx.globalCompositeOperation = add;
        ctx.translate(cx - S / 2, cy - S / 2);
        ctx.scale(S / 24, S / 24);
        ctx.lineCap = ctx.lineJoin = "round";
        for (const [lw, al, blur] of [
          [3.4, 0.22, 0],
          [1.3, 1, 14],
        ]) {
          ctx.lineWidth = lw;
          ctx.globalAlpha = al * veil;
          ctx.strokeStyle = lw > 2 ? col : K.hi;
          ctx.shadowColor = gold;
          ctx.shadowBlur = blur;
          if (k < 1) {
            ctx.setLineDash([100, 100]);
            ctx.lineDashOffset = 100 * (1 - k);
          } else ctx.setLineDash([]);
          ctx.stroke(emblem);
        }
        ctx.restore();
      }
      if (p >= HIT) {
        const bl = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.9);
        bl.addColorStop(0, rgba(dark ? "#fff1c9" : "#e9b44c", 0.55));
        bl.addColorStop(1, rgba(gold, 0));
        ctx.save();
        ctx.globalCompositeOperation = add;
        ctx.globalAlpha = Math.exp(-(p - HIT) * 9) * veil * (calm ? 0.4 : 1);
        ctx.fillStyle = bl;
        ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
        ctx.restore();
      }
    }

    /* ---- the strike: a brightening, shockwaves, an anamorphic streak ---- */
    if (hit > 0) {
      ctx.save();
      ctx.globalCompositeOperation = add;
      ctx.strokeStyle = gold;
      for (let i = 0; i < (calm ? 1 : 3); i++) {
        const k = out(hit * 1.5 - i * 0.22);
        ctx.globalAlpha = (1 - k) * veil * (calm ? 0.45 : 0.8);
        ctx.lineWidth = 5 - i * 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, k * L * 0.55, 0, TAU);
        ctx.stroke();
      }
      const t = clamp((p - HIT) / 0.22);
      if (t < 1) {
        const sw = w * (0.4 + out(t) * 0.9),
          sg = ctx.createLinearGradient(cx - sw / 2, 0, cx + sw / 2, 0);
        sg.addColorStop(0, rgba(col, 0));
        sg.addColorStop(0.5, dark ? "#fff6dc" : "#e0a52c");
        sg.addColorStop(1, rgba(col, 0));
        ctx.globalAlpha = (1 - t) * 0.9 * veil * (calm ? 0.5 : 1);
        ctx.fillStyle = sg;
        ctx.fillRect(cx - sw / 2, cy - 1 - 3 * (1 - t), sw, 2 + 6 * (1 - t));
      }
      const f = 1 - clamp((p - HIT) / 0.05);
      if (f > 0) {
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = f * (calm ? 0.1 : dark ? 0.42 : 0.3) * veil;
        ctx.fillStyle = "#fff6dc";
        ctx.fillRect(-w * 0.1, -h * 0.1, w * 1.2, h * 1.2);
      }
      ctx.restore();
    }
    ctx.restore(); // end camera

    /* ---- frame: the thin gold inner line, and a vignette ---- */
    ctx.save();
    const vg = ctx.createRadialGradient(
      cx,
      h / 2,
      Math.min(w, h) * 0.35,
      cx,
      h / 2,
      L * 0.62,
    );
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, dark ? "rgba(3,1,10,0.6)" : "rgba(19,35,63,0.2)");
    ctx.globalAlpha = veil;
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);
    const per = 2 * (w - 32 + h - 32);
    ctx.setLineDash([per, per]);
    ctx.lineDashOffset = per * (1 - out(p / 0.35));
    ctx.strokeStyle = gold;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.55 * veil;
    ctx.strokeRect(16, 16, w - 32, h - 32);
    ctx.setLineDash([]);
    /* scrim so the words never sit on busy art */
    ctx.translate(cx, h * 0.69);
    ctx.scale(1, 0.55);
    const sc = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 0.58);
    const sk = dark ? "5,2,15" : "245,251,255";
    sc.addColorStop(0, `rgba(${sk},${dark ? 0.62 : 0.7})`);
    sc.addColorStop(1, `rgba(${sk},0)`);
    ctx.globalAlpha = out((p - 0.38) / 0.1) * veil;
    ctx.fillStyle = sc;
    ctx.fillRect(-w, -w, w * 2, w * 2);
    ctx.restore();

    /* ---- the reveal: a growing hole of light opens onto the real page ---- */
    const iris = clamp((p - 0.78) / 0.22);
    if (iris > 0) {
      const R2 = Math.pow(iris, 1.7) * L * 0.85;
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";
      const ig = ctx.createRadialGradient(
        cx,
        cy,
        Math.max(0, R2 * 0.7),
        cx,
        cy,
        R2 + 1,
      );
      ig.addColorStop(0, "rgba(0,0,0,1)");
      ig.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = ig;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      ctx.save();
      ctx.globalCompositeOperation = add;
      ctx.strokeStyle = gold;
      ctx.shadowColor = gold;
      ctx.shadowBlur = 24;
      ctx.lineWidth = 3;
      ctx.globalAlpha = (1 - iris) * 0.9;
      ctx.beginPath();
      ctx.arc(cx, cy, R2 * 0.92, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    /* ---- the name is forged letter by letter, lit by a sweep of light,
            and glides into the page's own heading ---- */
    const big = Math.min(58, w / 10, h / 9),
      small = Math.max(13, Math.min(18, w / 26));
    ctx.save();
    ctx.font = `800 ${big}px Cinzel, Georgia, serif`;
    const sp = big * 0.1,
      ws = chars.map((ch) => ctx.measureText(ch).width + sp),
      total = ws.reduce((s, v) => s + v, 0) - sp,
      fit = Math.min(1, (w - 32) / total);
    let tr = null,
      s2 = 1;
    if (p > 0.66) {
      const el = document.querySelector("main h1, .page-title, h1");
      if (el) {
        const r = el.getBoundingClientRect();
        if (r.width > 20 && r.bottom > 0 && r.top < innerHeight) {
          tr = r;
          s2 = clamp(
            (parseFloat(getComputedStyle(el).fontSize) || 28) / big,
            0.2,
            1,
          );
        }
      }
    }
    const g = tr ? inOut((p - 0.7) / 0.2) : 0,
      tFade = tr ? 1 - clamp((g - 0.82) / 0.18) : veil,
      dl = 1 - clamp((p - 0.7) / 0.1),
      s = lerp(1, s2, g) * fit,
      ty = tr ? lerp(h * 0.66, tr.top + tr.height * 0.72, g) : h * 0.66,
      tx = tr ? lerp(cx, tr.left + (total * s2 * fit) / 2, g) : cx;
    const swp = clamp((p - 0.64) / 0.14),
      band = lerp(-0.2, 1.2, swp);
    const base0 = dark ? "#fff1c9" : "#13233f",
      hot = dark ? "#ffffff" : "#e0a52c";
    const sweepFor = (cl) => {
      const sg = ctx.createLinearGradient(
        -total / 2 - cl,
        0,
        total / 2 - cl,
        0,
      );
      sg.addColorStop(0, base0);
      sg.addColorStop(clamp(band - 0.12), base0);
      sg.addColorStop(clamp(band), hot);
      sg.addColorStop(clamp(band + 0.12), base0);
      sg.addColorStop(1, base0);
      return sg;
    };
    ctx.translate(tx, ty);
    ctx.scale(s, s);
    ctx.textAlign = "left";
    ctx.shadowColor = dark ? col : "rgba(255,255,255,0.95)";
    ctx.shadowBlur = dark ? 26 : 12;
    let x = -total / 2;
    chars.forEach((ch, i) => {
      const t = out((p - HIT - 0.06 - i * 0.014) / 0.1);
      if (t > 0) {
        const cw = ws[i] - sp,
          z = 1 + (1 - t) * (calm ? 0.35 : 1.1);
        ctx.save();
        ctx.translate(x + cw / 2, (1 - t) * big * 0.25);
        ctx.scale(z, z);
        ctx.globalAlpha = t * tFade;
        ctx.fillStyle = t < 0.7 ? hot : sweepFor(x + cw / 2);
        ctx.fillText(ch, -cw / 2, 0);
        ctx.restore();
      }
      x += ws[i];
    });
    ctx.restore();

    /* Devanagari as one whole word, then the line */
    const dShow = out((p - HIT - 0.14) / 0.1) * dl,
      lShow = out((p - HIT - 0.2) / 0.1) * dl,
      dy = h * 0.66 + big * 0.95;
    ctx.save();
    ctx.textAlign = "center";
    if (dShow > 0) {
      ctx.globalAlpha = dShow;
      ctx.shadowColor = dark ? col : "rgba(255,255,255,0.9)";
      ctx.shadowBlur = dark ? 14 : 8;
      ctx.fillStyle = dark ? "#ffd98a" : "#82560d";
      ctx.font = `600 ${Math.round(small * 1.35)}px "Tiro Devanagari Sanskrit", "Noto Serif Devanagari", serif`;
      ctx.fillText(deva, cx, dy + (1 - dShow) * 12, w - 32);
    }
    if (lShow > 0) {
      ctx.globalAlpha = lShow;
      ctx.shadowBlur = dark ? 8 : 4;
      ctx.fillStyle = dark ? "#e9e2ff" : "#2b3f5f";
      ctx.font = `500 ${small}px "Plus Jakarta Sans", sans-serif`;
      const rows = [""];
      for (const word of line.split(" ")) {
        const next = `${rows.at(-1)} ${word}`.trim();
        if (ctx.measureText(next).width > w - 40 && rows.at(-1))
          rows.push(word);
        else rows[rows.length - 1] = next;
      }
      rows.forEach((row, i) =>
        ctx.fillText(row, cx, dy + small * 1.9 + i * small * 1.45),
      );
    }
    ctx.restore();

    /* the seven gates light as the opening advances */
    ctx.save();
    const gy = h * 0.94;
    for (let i = 0; i < 7; i++) {
      const lit = p > 0.04 + i * 0.07,
        gx = cx + (i - 3) * 22;
      ctx.globalAlpha = (lit ? 1 : 0.25) * veil;
      ctx.fillStyle = lit ? gold : dark ? "#6d5fa3" : "#9db4cf";
      ctx.shadowColor = gold;
      ctx.shadowBlur = lit && dark ? 12 : 0;
      ctx.beginPath();
      ctx.moveTo(gx, gy - 6);
      ctx.lineTo(gx + 5, gy);
      ctx.lineTo(gx, gy + 6);
      ctx.lineTo(gx - 5, gy);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  };
}

const played = new Set();
export function ceremony({
  page = "page",
  title = "",
  line = "",
  draw = vyuha,
  duration = 4000,
} = {}) {
  try {
    if (CEREMONY_MODE === "off" || played.has(page)) return;
    played.add(page);
    if (CEREMONY_MODE === "daily") {
      const key = `sarthi_ceremony_${page}`,
        today = new Date().toDateString();
      if (localStorage.getItem(key) === today) return;
      localStorage.setItem(key, today);
    }
    try {
      document.fonts?.load("800 40px Cinzel");
      document.fonts?.load('600 20px "Tiro Devanagari Sanskrit"');
    } catch {}
    const { el, ctx, remove } = makeCanvas("sarthi-ceremony");
    const colours = palette(),
      still = reduced();
    const events = ["pointerdown", "keydown", "wheel", "touchstart"];
    let frame,
      start,
      done = false;
    const end = () => {
      if (done) return;
      done = true;
      el.style.opacity = "0";
      events.forEach((e) => removeEventListener(e, end, true));
      setTimeout(() => {
        cancelAnimationFrame(frame);
        remove();
      }, 320);
    };
    const scene = sceneFor(page);
    const film = scene && cinematic(page, scene);
    const dur = film ? Math.max(duration, 5400) : duration;
    const paint = (p) => {
      if (film) return film(ctx, p, innerWidth, innerHeight);
      const w = innerWidth,
        h = innerHeight;
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.globalAlpha = p > 0.7 && !still ? Math.max(0, (1 - p) / 0.3) : 1;
      draw(ctx, p, w, h, colours);
      ctx.fillStyle = colours.ink;
      ctx.textAlign = "center";
      ctx.shadowColor = colours.canvas;
      ctx.shadowBlur = 14;
      ctx.font = `800 ${Math.min(40, w / 12)}px Cinzel, serif`;
      ctx.fillText(
        typeof title === "function" ? title() : title,
        w / 2,
        h * 0.76,
        w - 32,
      );
      ctx.font = `500 ${Math.min(18, w / 24)}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(line, w / 2, h * 0.76 + 34, w - 32);
      ctx.restore();
    };
    events.forEach((e) =>
      addEventListener(e, end, { capture: true, passive: true }),
    );
    if (still) {
      paint(0.7);
      setTimeout(end, 900);
      return;
    }
    const tick = (now) => {
      start ??= now;
      const p = Math.min((now - start) / dur, 1);
      try {
        paint(p);
      } catch {
        return end();
      }
      if (p < 1 && !done) frame = requestAnimationFrame(tick);
      else end();
    };
    frame = requestAnimationFrame(tick);
  } catch {}
}

let atmo;
export function atmosphere(motif = "waves", accent) {
  try {
    atmo?.stop();
    const { ctx, remove } = makeCanvas("sarthi-atmo");
    let colours = palette(),
      frame,
      last = 0;
    const count = phone() ? 28 : 70;
    const paint = (t) => {
      const w = innerWidth,
        h = innerHeight;
      ctx.clearRect(0, 0, w, h);
      if (colours.dark) {
        ctx.fillStyle = colours.gold;
        for (let i = 0; i < count; i++) {
          ctx.globalAlpha = 0.25 + 0.25 * Math.sin(t / 1400 + i);
          ctx.fillRect((i * 137.5) % w, (i * 89.7) % h, 2, 2);
        }
      }
      ctx.fillStyle = accent || colours.accent;
      ctx.globalAlpha = 0.06;
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w + 24; x += 24)
          ctx.lineTo(
            x,
            h * (0.76 + k * 0.07) +
              Math.sin(x / 190 + t / (2600 + k * 700) + k * 2) * 22,
          );
        ctx.lineTo(w, h);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    const tick = (t) => {
      if (t - last > 40) {
        paint(t);
        last = t;
      }
      frame = requestAnimationFrame(tick);
    };
    const run = () => {
      cancelAnimationFrame(frame);
      if (document.hidden) return;
      if (reduced()) paint(0);
      else frame = requestAnimationFrame(tick);
    };
    const retheme = () => {
      colours = palette();
      run();
    };
    document.addEventListener("visibilitychange", run);
    addEventListener("sarthi:themechange", retheme);
    run();
    atmo = {
      motif,
      stop() {
        cancelAnimationFrame(frame);
        document.removeEventListener("visibilitychange", run);
        removeEventListener("sarthi:themechange", retheme);
        remove();
      },
    };
  } catch {}
}

export function celebrate(element) {
  if (reduced() || !element?.getBoundingClientRect) return;
  const r = element.getBoundingClientRect(),
    x = r.left + r.width / 2,
    y = r.top + r.height / 2;
  for (let i = 0; i < 18; i++) {
    const s = document.createElement("i");
    s.className = "sarthi-spark";
    s.setAttribute("aria-hidden", "true");
    s.style.left = `${x}px`;
    s.style.top = `${y}px`;
    document.body.appendChild(s);
    const a = (i / 18) * TAU,
      d = 50 + (i % 4) * 18;
    s.animate(
      [
        { transform: "scale(1)", opacity: 1 },
        {
          transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d - 30}px) rotate(${i * 40}deg) scale(.4)`,
          opacity: 0,
        },
      ],
      { duration: 900, easing: "cubic-bezier(.16,1,.3,1)" },
    ).onfinish = () => s.remove();
  }
}

const shapes = {
  bow: '<path d="M7 2q18 10 0 20M7 2v20M2 12h19"/>',
  wheel:
    '<circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18M6 6l12 12M18 6 6 18"/>',
  lotus:
    '<path d="M12 4q5 7 0 15-5-8 0-15M12 19Q3 18 2 9q8 1 10 10 2-9 10-10-1 9-10 10"/>',
  conch:
    '<path d="M4 15C3 5 17 1 20 9c2 7-8 10-10 5-1-5 7-6 6-1M4 15l5 7 5-3"/>',
  banner: '<path d="M5 22V3h15l-4 5 4 5H5"/>',
  feather:
    '<path d="M4 22 17 6M8 17C5 7 15 1 20 3c2 6-3 15-12 14"/><circle cx="15" cy="8" r="2"/>',
  vyuha:
    '<path d="M12 2a10 10 0 1 1-9 6M12 6a6 6 0 1 1-6 6M12 10a2 2 0 1 1-2 2"/>',
  lamp: '<path d="M3 14h18q-2 7-9 7t-9-7M12 3q5 6 0 9-5-3 0-9"/>',
  dawn: '<path d="m2 20 7-9 4 5 3-3 6 7H2M8 7a4 4 0 0 1 8 0"/>',
  river: '<path d="M2 7q5-5 10 0t10 0M2 13q5-5 10 0t10 0M2 19q5-5 10 0t10 0"/>',
};
const accents = [
  "#2f80d1",
  "#218a68",
  "#b7791f",
  "#8b5cf6",
  "#c0489f",
  "#d9622b",
  "#0f8b8d",
  "#5b6ee1",
];
export function identityFor(key) {
  let n = 2166136261;
  for (const ch of String(key || "sarthi").toLowerCase())
    n = Math.imul(n ^ ch.charCodeAt(0), 16777619) >>> 0;
  const names = Object.keys(shapes);
  return {
    motif: names[n % names.length],
    accent: accents[(n >>> 8) % accents.length],
  };
}
const mask = (motif) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.5'>${shapes[motif]}</svg>`)}")`;

const CARDS =
  '[data-sarthi-card], .course-card[data-slug], .track-card[data-slug], a[href*="tracker.html?slug="]';
function enhance() {
  document.querySelectorAll(CARDS).forEach((el) => {
    let key = el.dataset.sarthiKey || el.dataset.slug;
    if (!key && el.getAttribute("href"))
      key = new URL(el.href, location.href).searchParams.get("slug");
    if (!key || el.dataset.sarthiDone === key) return;
    const { motif, accent } = identityFor(key);
    el.dataset.sarthiDone = key;
    el.style.setProperty("--sarthi-accent", accent);
    el.style.setProperty("--sarthi-motif", mask(motif));
    if (el.matches(".course-card, .track-card"))
      el.setAttribute("data-sarthi-card", "");
  });
}

function start() {
  try {
    enhance();
    let queued = false;
    // childList only: enhance() changes attributes, so it cannot retrigger itself
    new MutationObserver((records) => {
      records.forEach((r) =>
        r.addedNodes.forEach((n) => {
          if (n.classList?.contains("toast-success")) celebrate(n);
        }),
      );
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        enhance();
      });
    }).observe(document.body, { childList: true, subtree: true });
    const syncFromStorage = () => {
      try {
        const saved = normalizeTheme(localStorage.getItem("sarthi_theme"));
        const cur = ["dark", "night"].includes(root.getAttribute("data-theme"))
          ? "dark"
          : "light";
        if (saved !== cur) applyTheme(saved);
      } catch {}
    };
    addEventListener("storage", (e) => {
      if (e.key === "sarthi_theme") applyTheme(e.newValue);
    });
    addEventListener("pageshow", syncFromStorage);
    atmosphere();
    const page =
      location.pathname
        .split("/")
        .pop()
        .replace(/\.html$/, "") || "dashboard";
    const cine = new URLSearchParams(location.search).get("cine") || page;
    const scene = sceneFor(cine);
    if (scene && CEREMONY_MODE !== "off")
      playCinema(
        cine,
        scene,
        cine === "calendar" ? cinematic(cine, scene) : null,
      );
  } catch {}
}

if (!window.SarthiFX) {
  window.SarthiFX = {
    toggleTheme,
    ceremony,
    atmosphere,
    celebrate,
    identityFor,
  };
  if (document.body) start();
  else addEventListener("DOMContentLoaded", start, { once: true });
}
