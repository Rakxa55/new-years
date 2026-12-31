const $ = (id) => document.getElementById(id),
  ui = $("ui"),
  au = $("au"),
  wait = (s) => new Promise((r) => setTimeout(r, s * 1000));
let gl;
try {
  gl = await import("./scene.js");
} catch (e) {
  console.warn(e);
  gl = {
    burst() {},
    ballShow() {},
    fly: () => wait(2),
    say: (s) => {
      ui.innerHTML = s ? `<h1>${s}</h1>` : "";
    },
  };
}
const C = await (await fetch("/api/config")).json();
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const el = (html, parent = ui) => {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return parent.appendChild(t.content.firstChild);
};
// Audio: coba autoplay, kalau ditolak tunggu interaksi pertama
au.src = C.defaultSongUrl;
au.loop = C.loopAudio;
au.volume = 0;
$("vol").value = C.defaultVolume;
const events = ["pointerdown", "click", "touchstart", "keydown"];
let ramp;
function play() {
  return au
    .play()
    .then(() => {
      events.forEach((e) => removeEventListener(e, play));
      $("hint").textContent = "";
      if (ramp) return;
      const t0 = performance.now();
      ramp = setInterval(() => {
        const k = Math.min(1, (performance.now() - t0) / 1200);
        au.volume = k * $("vol").value;
        if (k === 1) clearInterval(ramp);
      }, 40);
    })
    .catch(() => {
      $("hint").textContent = "Klik untuk aktifkan suara";
      events.forEach((e) => addEventListener(e, play));
    });
}
play();
$("vol").oninput = () => {
  clearInterval(ramp);
  au.volume = $("vol").value;
};
$("mute").onclick = () => {
  au.muted = !au.muted;
  $("mute").textContent = au.muted ? "🔇" : "🔊";
};
$("full").onclick = () =>
  document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen?.();
const BOW_SVG = `<svg class="bow-svg" viewBox="0 0 80 50" aria-hidden="true"><path d="M40 24 C26 8, 8 6, 12 22 C15 32, 30 28, 40 25 Z" fill="#8e2034" stroke="#5a0c19" stroke-width="1.5"/><path d="M40 24 C54 8, 72 6, 68 22 C65 32, 50 28, 40 25 Z" fill="#a0243b" stroke="#5a0c19" stroke-width="1.5"/><path d="M36 25 L22 46 L31 41 L37 46 L40 27 Z" fill="#7a1829"/><path d="M44 25 L58 46 L49 41 L43 46 L40 27 Z" fill="#6b1220"/><ellipse cx="40" cy="24" rx="6.5" ry="5.5" fill="#b32a43" stroke="#5a0c19" stroke-width="1.4"/></svg>`;
const BOW_BOTTOM_SVG = BOW_SVG.replace('class="bow-svg"', 'class="bow-svg bottom"');
const POL_THEMES = [
  ["#f5efe2", "#3a241888", "#3a181c"], // cream with dark dots
  ["#5c1626", "#f5efe288", "#f7f1e5"], // maroon with cream dots
  ["#3a2418", "#f5efe277", "#f7f1e5"], // chocolate brown with cream dots
];
const bg = (p) =>
  p.url ? `style="background-image:url('${esc(p.url)}')"` : "";
const pol = (p, i, css = "") => {
  const [c, d, t] = POL_THEMES[i % 3];
  return `<div class="pol" style="--c:${c};--d:${d};--t:${t};${css}"><i ${bg(p)}></i>${esc(p.label)}</div>`;
};
const letter = (title, msg) =>
  `<div class="paper letter">${BOW_SVG}<h2>${esc(title)}</h2><p>${esc(msg)}</p><p class="sig">from ${esc(C.sender)} <span class="to">to</span> ${esc(C.recipient)}</p>${BOW_BOTTOM_SVG}</div>`;
const SHAPES = [
  "0 0,50% 0,100% 0,100% 100%,0 100%",
  "0 50%,50% 0,100% 0,100% 100%,0 100%",
  "0 50%,50% 0,100% 50%,100% 100%,0 100%",
  "50% 50%,50% 0,100% 50%,100% 100%,50% 100%",
  "0 55%,100% 30%,62% 52%,55% 78%,42% 60%",
];
const STEPS = [
  ["Lipat sudut kiri atas ke tengah", -1, -1, 0, -0.3],
  ["Lipat sudut kanan atas ke tengah", 1, -1, 0, -0.3],
  ["Lipat kartu jadi dua", -1, 0, 1, 0],
  ["Tarik sayap jadi pesawat kertas", 0, 1, 0, -1],
];
function fold(card) {
  return new Promise((done) => {
    const layer = el(
        `<div class="fold"><svg class="fold-guide"><line x1="0" y1="0" x2="0" y2="0" stroke="#4b83ff" stroke-width="2.5" stroke-dasharray="6 6" stroke-linecap="round"/></svg><i class="goal"></i><i class="dot"></i><p></p></div>`,
        document.body,
      ),
      [svg, goal, dot, p] = layer.children,
      guideLine = svg.querySelector("line");
    const dots = el(
      '<div class="fprog">' + "····".split("").map(() => '<i></i>').join("") + "</div>",
      document.body,
    );
    let i = 0,
      drag = false,
      gx = 0,
      gy = 0;
    const place = (n, x, y) => {
      n.style.left = x + "px";
      n.style.top = y + "px";
    };
    const updateGuide = (x1, y1, x2, y2) => {
      guideLine.setAttribute("x1", x1);
      guideLine.setAttribute("y1", y1);
      guideLine.setAttribute("x2", x2);
      guideLine.setAttribute("y2", y2);
    };
    function show() {
      const [txt, a, b, c, d] = STEPS[i],
        r = card.getBoundingClientRect(),
        pt = (x, y) => [
          r.x + (r.width * (1 + x * 0.9)) / 2,
          r.y + (r.height * (1 + y * 0.9)) / 2,
        ];
      const [dx, dy] = pt(a, b);
      [gx, gy] = pt(c, d);
      place(dot, dx, dy);
      place(goal, gx, gy);
      updateGuide(dx, dy, gx, gy);
      p.textContent = `${i + 1}/4 · ${txt} (seret atau klik)`;
      for (let x = 0; x < 4; x++)
        dots.children[x].className = x === i ? "on" : "";
    }
    function step() {
      card.style.clipPath = `polygon(${SHAPES[++i]})`;
      if (i < 4) show();
      else {
        layer.remove();
        dots.remove();
        setTimeout(done, 700);
      }
    }
    let sx, sy;
    dot.onpointerdown = (e) => {
      drag = true;
      sx = e.clientX;
      sy = e.clientY;
      dot.setPointerCapture(e.pointerId);
    };
    dot.onpointermove = (e) => {
      if (!drag) return;
      place(dot, e.clientX, e.clientY);
      updateGuide(e.clientX, e.clientY, gx, gy);
    };
    dot.onpointerup = (e) => {
      drag = false;
      const g = goal.getBoundingClientRect();
      Math.hypot(e.clientX - g.x - 15, e.clientY - g.y - 15) < 70 ||
      Math.hypot(e.clientX - sx, e.clientY - sy) < 8
        ? step()
        : show();
    };
    layer.onclick = (e) => e.target !== dot && step();
    show();
  });
}
const fade = (el, to, dur = 0.5) =>
  new Promise((r) => {
    const start = +el.style.opacity || 1;
    const t0 = performance.now();
    const tick = () => {
      const k = Math.min(1, (performance.now() - t0) / (dur * 1000));
      el.style.opacity = start + (to - start) * k;
      if (k === 1) r();
      else requestAnimationFrame(tick);
    };
    tick();
  });

async function run() {
  ui.innerHTML = "";
  // Bersihkan elemen dari jalannya sebelumnya
  document.querySelectorAll('.fprog, .fold').forEach(e => e.remove());

  gl.say("");
  gl.ballShow(true);
  gl.burst();

  // 1. Opening Hero — fade out saat klik
  const hero = el(
    `<div><h1>${esc(C.heroTitle)}</h1><br><button class="paper" style="margin-top:26px">${BOW_SVG}Start Countdown</button></div>`,
  );
  await new Promise((go) => {
    hero.querySelector("button").onclick = go;
  });
  await fade(hero, 0, 0.5);
  ui.innerHTML = "";
  gl.ballShow(false);

  // 2. Countdown 10 → 1 (~0.35s per angka, sesuai ritme cepat video 00:01–00:04)
  for (let n = 10; n; n--) {
    gl.say(String(n));
    await wait(0.35);
  }
  gl.say("");
  await wait(0.25);

  // 3. Sapaan "Happy New Year" 3 baris warna-warni, lalu meledak (00:05–00:06)
  gl.say("Happy\nNew\nYear");
  for (let i = 0; i < 4; i++) gl.burst();
  await wait(1.7);
  gl.say("");
  for (let i = 0; i < 5; i++) gl.burst();
  await wait(0.6);

  // 4. Surat 1 terbang dari ledakan + 12 Polaroid di sekitar (00:07–00:13)
  const wrap1 = el('<div class="letter-wrap"></div>');
  const card = el(letter(`Happy New Year, ${C.recipient}!`, C.letter1), wrap1);
  Object.assign(wrap1.style, { opacity: 0 });
  await new Promise((r) => {
    wrap1.animate(
      [
        { opacity: 0, transform: "translate(-50%, -56%) scale(.18) rotate(-14deg)" },
        { opacity: 1, transform: "translate(-50%, -50%) scale(1) rotate(0deg)" },
      ],
      { duration: 900, easing: "cubic-bezier(0.22,1,0.36,1)", fill: "both" },
    ).onfinish = r;
  });

  // Polaroid di sekitar surat 1. Di layar lebar: kanan-kiri. Di ponsel: atas-bawah
  // agar tidak menutupi teks surat yang ada di tengah layar.
  const mob = window.innerWidth < 768;
  const polWidth = mob ? "clamp(56px, 11vw, 96px)" : "clamp(100px,14vw,160px)";
  const mobSlots = [
    { a: "top", b: 4, c: "left:6%" }, { a: "top", b: 4, c: "right:6%" },
    { a: "top", b: 17, c: "left:11%" }, { a: "top", b: 17, c: "right:11%" },
    { a: "top", b: 30, c: "left:16%" }, { a: "top", b: 30, c: "right:16%" },
    { a: "bottom", b: 6, c: "left:8%" }, { a: "bottom", b: 6, c: "right:8%" },
    { a: "bottom", b: 19, c: "left:13%" }, { a: "bottom", b: 19, c: "right:13%" },
    { a: "bottom", b: 32, c: "left:18%" }, { a: "bottom", b: 18, c: "right:18%" },
  ];
  const leftSlots = [
    { x: 2, y: 5 },
    { x: 16, y: 9 },
    { x: 3, y: 22 },
    { x: 18, y: 26 },
    { x: 4, y: 57 },
    { x: 17, y: 61 },
  ];
  const rightSlots = [
    { x: 16, y: 5 },
    { x: 2, y: 11 },
    { x: 17, y: 22 },
    { x: 3, y: 26 },
    { x: 16, y: 57 },
    { x: 4, y: 62 },
  ];
  const polaroids = C.photos.map((p, i) => {
    const deg = +(Math.random() * 20 - 10).toFixed(1);
    let css;
    if (mob) {
      const s = mobSlots[i];
      css = `position:fixed;${s.c};${s.a}:${s.b}%;opacity:0;transform:scale(.4) rotate(${deg}deg);z-index:2;width:${polWidth}`;
    } else {
      const right = i > 5;
      const slot = right ? rightSlots[i - 6] : leftSlots[i];
      css = `position:fixed;${right ? "right" : "left"}:${slot.x}%;top:${slot.y}%;opacity:0;transform:scale(.4) rotate(${deg}deg);z-index:2;width:${polWidth}`;
    }
    const n = el(pol(p, i, css), document.body);
    n.animate(
      [
        { opacity: 0, transform: `scale(.35) rotate(${deg * 1.4}deg)` },
        { opacity: 1, transform: `scale(1) rotate(${deg}deg)` },
      ],
      { duration: 520, delay: i * 95, easing: "cubic-bezier(0.22,1,0.36,1)", fill: "both" },
    );
    return n;
  });
  await wait(1.2);

  await new Promise((r) => {
    const b = el('<button class="paper">Lipat surat</button>', wrap1);
    b.onclick = () => {
      b.remove();
      r();
    };
  });
  await Promise.all(polaroids.map((n) => fade(n, 0, 0.35)));
  polaroids.forEach((n) => n.remove());

  // 5. Lipat #1 (4 langkah interaktif)
  await fold(card);
  wrap1.remove();

  // 6. Tunnel Polaroid kanan → kiri (00:21–00:30, 3 kartu terlihat bersamaan di atas pesawat)
  gl.ballShow(false);
  gl.plane.visible = true;
  gl.plane.position.set(-1.5, -2.5, 3);
  gl.plane.quaternion.setFromUnitVectors(gl.V(1, 0, 0), gl.V(1, 0, 0));

  // Pesawat melayang perlahan di atas skyline sepanjang conveyor
  gl.fly(
    [
      [-1.5, -2.5, 3],
      [0.2, -2.2, 2.6],
      [1.2, -2.4, 3.0],
      [0.0, -2.2, 3.2],
    ],
    9.5,
  );

  // 12 Polaroid melintas mulus kanan -> kiri di top: 12%–18%
  const tun = C.photos.map((p, i) => {
    const topPct = [12, 16, 14, 18, 13, 17][i % 6];
    const deg = i % 2 ? -5 : 5;
    const n = el(
      pol(
        p,
        i,
        `position:fixed;top:${topPct}%;width:clamp(115px,15vw,185px);opacity:0;z-index:2;pointer-events:none;left:112%;transform:rotate(${deg}deg)`,
      ),
      document.body,
    );
    return n;
  });
  tun.forEach((n, i) => {
    const deg = i % 2 ? -5 : 5;
    n.animate(
      [
        { left: "112%", opacity: 0.9, transform: `rotate(${deg}deg)` },
        { left: "40%", opacity: 1, transform: `rotate(${deg * 0.4}deg)` },
        { left: "-32%", opacity: 0.9, transform: `rotate(${-deg}deg)` },
      ],
      { duration: 3200, delay: i * 720, easing: "linear", fill: "both" },
    );
  });

  // Tunggu conveyor selesai (~10.5s total)
  await wait(10.5);

  // 7. Transisi cepat pesawat → Surat 2 terbuka (00:31–00:32)
  await Promise.all(tun.map((n) => fade(n, 0, 0.3)));
  tun.forEach((n) => n.remove());
  gl.plane.visible = true;
  gl.plane.position.set(0, -2.2, 3.2);
  gl.plane.quaternion.setFromUnitVectors(gl.V(1, 0, 0), gl.V(0, 1, 0));
  await wait(0.75);
  gl.plane.visible = false;

  const wrap2 = el('<div class="letter-wrap"></div>');
  const card2 = el(letter("Goodbye 2026 <3", C.letter2), wrap2);
  Object.assign(wrap2.style, { opacity: 0 });
  await new Promise((r) => {
    wrap2.animate(
      [
        { opacity: 0, transform: "translate(-50%, -50%) scale(.5) rotateY(70deg)" },
        { opacity: 1, transform: "translate(-50%, -50%) scale(1) rotateY(0deg)" },
      ],
      { duration: 650, easing: "cubic-bezier(0.22,1,0.36,1)", fill: "both" },
    ).onfinish = r;
  });
  await new Promise((r) => {
    const b = el('<button class="paper">Lipat surat</button>', wrap2);
    b.onclick = () => {
      b.remove();
      r();
    };
  });
  await fold(card2);
  wrap2.remove();

  // 8. Pesawat rear-view terbang menjauh ke arah kota lalu meledak jadi bintang (00:39–00:42)
  gl.plane.visible = true;
  gl.plane.position.set(0, -1.5, 4);
  gl.plane.quaternion.setFromUnitVectors(gl.V(1, 0, 0), gl.V(0, 0, -1));
  for (let i = 0; i < 6; i++) gl.burst();
  await gl.fly(
    [
      [0, -1.5, 4],
      [0.35, 2.2, -5],
      [0, 1.0, -14],
      [0, -1.4, -21],
    ],
    3.2,
  );
  gl.plane.visible = false;
  gl.burst(gl.V(0, -1.4, -21), 240, 5.5, 0xf6d88e);
  await wait(0.95);

  // 9. Finale "2027" + Slideshow cepat di bagian atas (00:43–00:52)
  gl.say("2027");
  for (let i = 0; i < 3; i++) gl.burst();
  const s = el('<div id="slide" style="opacity:0"></div>');
  for (const p of C.photos) {
    s.style.backgroundImage = p.url ? `url('${p.url}')` : "";
    s.textContent = p.url ? "" : p.label;
    await fade(s, 1, 0.1);
    await wait(0.45);
    await fade(s, 0, 0.1);
  }
  s.remove();

  // "2027" berkilau solo di atas kota sebelum meledak jadi kembang api (00:50–00:52)
  for (let i = 0; i < 5; i++) gl.burst();
  await wait(1.8);
  gl.say("");
  for (let i = 0; i < 8; i++) gl.burst();
  await wait(1.6);

  // 10. Replay button (00:53–00:55)
  const rep = el('<button id="replay">Putar Ulang</button>');
  rep.onclick = run;
}
run();
