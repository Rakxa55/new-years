const http = require("http"),
  fs = require("fs"),
  path = require("path");
const KEY = process.env.ADMIN_KEY || "ganti-aku",
  PORT = process.env.PORT || 3000;
const ROOT = __dirname,
  CFG = path.join(ROOT, "data/config.json"),
  UP = path.join(ROOT, "data/uploads");
fs.mkdirSync(UP, { recursive: true });
const read = () => JSON.parse(fs.readFileSync(CFG));
const save = (c) => fs.writeFileSync(CFG, JSON.stringify(c, null, 2));
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".json": "application/json",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};
// lagu bawaan sederhana (music box) kalau belum ada unggahan
function tune(f) {
  const R = 22050,
    N = [523, 659, 784, 988, 880, 784, 659, 587],
    n = (R * N.length) / 2,
    b = Buffer.alloc(44 + n * 2);
  b.write("RIFF");
  b.writeUInt32LE(36 + n * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(R, 24);
  b.writeUInt32LE(R * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const k = i % ((R / 2) | 0),
      f0 = N[(i / (R / 2)) | 0] || 523;
    b.writeInt16LE(
      (Math.sin((6.283 * f0 * k) / R) *
        Math.exp((-5 * k) / R) *
        Math.min(1, k / 100) *
        9000) |
        0,
      44 + i * 2,
    );
  }
  fs.writeFileSync(f, b);
}
if (!fs.existsSync(path.join(UP, "default.wav")))
  tune(path.join(UP, "default.wav"));
function send(req, res, file) {
  fs.stat(file, (e, s) => {
    if (e || !s.isFile()) return res.writeHead(404).end();
    const h = {
      "Content-Type": TYPES[path.extname(file)] || "application/octet-stream",
      "Accept-Ranges": "bytes",
    };
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
    let a = 0,
      z = s.size - 1,
      code = 200;
    if (m && (m[1] || m[2])) {
      if (m[1]) {
        a = +m[1];
        if (m[2]) z = Math.min(+m[2], z);
      } else a = Math.max(0, s.size - +m[2]);
      if (a > z)
        return res
          .writeHead(416, { "Content-Range": `bytes */${s.size}` })
          .end();
      code = 206;
      h["Content-Range"] = `bytes ${a}-${z}/${s.size}`;
    }
    h["Content-Length"] = z - a + 1;
    res.writeHead(code, h);
    fs.createReadStream(file, { start: a, end: z }).pipe(res);
  });
}
function body(req, max, cb, res) {
  const c = [];
  let n = 0;
  req.on("data", (d) => {
    n += d.length;
    if (n > max) {
      res.writeHead(413).end("terlalu besar");
      req.destroy();
    } else c.push(d);
  });
  req.on("end", () => n <= max && cb(Buffer.concat(c)));
}
http
  .createServer((req, res) => {
    const u = new URL(req.url, "http://x"),
      p = u.pathname;
    if (p === "/api/config" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": TYPES[".json"] });
      return res.end(JSON.stringify(read()));
    }
    if (req.method === "POST") {
      if (req.headers["x-admin-key"] !== KEY)
        return res.writeHead(401).end("kunci salah");
      if (p === "/api/config")
        return body(
          req,
          1e5,
          (b) => {
            try {
              const n = JSON.parse(b),
                c = read();
              for (const k of [
                "heroTitle",
                "letter1",
                "letter2",
                "sender",
                "recipient",
              ])
                if (typeof n[k] === "string") c[k] = n[k];
              if (n.defaultVolume >= 0 && n.defaultVolume <= 1)
                c.defaultVolume = +n.defaultVolume;
              save(c);
              res.end("ok");
            } catch {
              res.writeHead(400).end("json rusak");
            }
          },
          res,
        );
      if (p === "/api/upload") {
        const i = u.searchParams.get("i"),
          song = i === null,
          ext = path.extname(u.searchParams.get("name") || "").toLowerCase();
        if (
          !(
            song ? [".mp3", ".ogg", ".wav"] : [".jpg", ".png", ".webp"]
          ).includes(ext) ||
          (!song && !(i >= 0 && i < 12))
        )
          return res.writeHead(400).end("tipe tidak didukung");
        return body(
          req,
          song ? 15e6 : 5e6,
          (b) => {
            const name =
              (song ? "song" : "photo" + +i) + "-" + Date.now() + ext;
            fs.writeFileSync(path.join(UP, name), b);
            const c = read();
            if (song) c.defaultSongUrl = "/uploads/" + name;
            else c.photos[+i].url = "/uploads/" + name;
            save(c);
            res.end("ok");
          },
          res,
        );
      }
    }
    if (p.startsWith("/uploads/"))
      return send(req, res, path.join(UP, path.basename(p)));
    send(
      req,
      res,
      path.join(
        ROOT,
        "public",
        p === "/"
          ? "index.html"
          : p === "/admin"
            ? "admin.html"
            : path.basename(p),
      ),
    );
  })
  .listen(PORT, () => console.log(`http://localhost:${PORT}`));
