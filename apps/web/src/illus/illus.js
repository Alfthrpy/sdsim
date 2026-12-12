/* Lesson illustrations for SD Lab Unit 0. Each one is drawn from what its section says.
   Keys are "<concept id>:<section index>". viewBox width is always 400. */
export const ILLUS = (() => {
  const r1 = (v) => Math.round(v * 10) / 10;
  const T = (x, y, s, c = "", a = "start", ex = "") =>
    `<text x="${r1(x)}" y="${r1(y)}"${c ? ` class="${c}"` : ""}${a !== "start" ? ` text-anchor="${a}"` : ""}${ex ? " " + ex : ""}>${s}</text>`;
  const R = (x, y, w, h, c, ex = "") =>
    `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(Math.max(0, w))}" height="${r1(h)}" class="${c}"${ex ? " " + ex : ""}/>`;
  const Ln = (x1, y1, x2, y2, c = "ln", ex = "") =>
    `<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" class="${c}"${ex ? " " + ex : ""}/>`;
  const Ar = (x1, y1, x2, y2, c = "ln", ex = "") => {
    const a = Math.atan2(y2 - y1, x2 - x1),
      h = 8,
      w = 4.5,
      bx = x2 - h * Math.cos(a),
      by = y2 - h * Math.sin(a);
    return (
      Ln(x1, y1, bx, by, c, ex) +
      `<path d="M${r1(bx - w * Math.sin(a))} ${r1(by + w * Math.cos(a))}L${r1(x2)} ${r1(y2)}L${r1(bx + w * Math.sin(a))} ${r1(by - w * Math.cos(a))}Z" class="${/lr/.test(c) ? "ahr" : /lf/.test(c) ? "ahf" : "ah"}"/>`
    );
  };
  const N = (d, s) => `<g class="nw" style="--d:${d}">${s}</g>`;
  const G = (cls, d, s) => `<g class="${cls}" style="--d:${d}">${s}</g>`;
  const cyl = (cx, y, w, h, c = "bx") => {
    const rx = w / 2,
      ry = 7;
    return `<path d="M${r1(cx - rx)} ${y}v${h}a${rx} ${ry} 0 0 0 ${w} 0v${-h}" class="${c}"/><ellipse cx="${cx}" cy="${y}" rx="${rx}" ry="${ry}" class="${c}"/>`;
  };
  const xmark = (x, y, s = 7, c = "lr") =>
    `<path d="M${x - s} ${y - s}L${x + s} ${y + s}M${x + s} ${y - s}L${x - s} ${y + s}" class="${c}"/>`;
  const check = (x, y, c = "lk") => `<path d="M${x - 7} ${y}l5 5l10 -11" class="${c}"/>`;
  // a dot that moves along a path at a steady, real-time pace (SMIL); removed when motion is reduced
  const mv = (path, { dur = 2, begin = 0, r = 4.5, c = "fr", kp = "", kt = "" } = {}) =>
    `<g class="mv"><circle r="${r}" class="${c}"><animateMotion path="${path}" dur="${dur}s" begin="${-begin}s" repeatCount="indefinite"${kp ? ` keyPoints="${kp}" keyTimes="${kt}" calcMode="linear"` : ""}/></circle></g>`;
  const fr = (cap, svg) => ({ cap, svg });
  const I = {};

  /* ---------- 1. Siklus hidup request ---------- */
  I["request-lifecycle:0"] = {
    h: 150,
    alt: "Lima tahap request berurutan membentuk waktu sampai byte pertama",
    frames: [
      fr(
        "Satu request melewati tahap-tahap ini berurutan. Waktu sampai byte pertama adalah jumlah waktunya. Lebar tiap tahap di gambar ini sama, di request nyata tidak.",
        ["DNS", "TCP + TLS", "Proxy", "Aplikasi", "Database"]
          .map((t, i) => {
            const x = 10 + i * 76;
            return (
              N(i * 3, T(x + 37, 30, i + 1, "s", "middle")) +
              G("gx", i * 3, R(x, 40, 74, 40, "fk") + T(x + 37, 65, t, "w b", "middle"))
            );
          })
          .join("") +
          N(
            16,
            `<path d="M10 92v8h380v-8" class="ln"/>${T(200, 124, "Waktu sampai byte pertama", "b", "middle")}${T(200, 142, "jumlah waktu semua tahap", "s", "middle")}`,
          ),
      ),
    ],
  };

  {
    const k = 380 / 900,
      dns = 50 * k,
      tls = 200 * k,
      rq = 650 * k,
      k2 = 380 / 650,
      p = 10 * k2,
      a = 80 * k2,
      d = 560 * k2;
    const top = (lbl) =>
      T(10, 20, "Dari browser", "b") +
      T(390, 20, "DNS 50 ms · koneksi + TLS 200 ms", "s", "end") +
      R(10, 30, dns - 2, 34, "fg") +
      R(10 + dns, 30, tls - 2, 34, "fg") +
      R(10 + dns + tls, 30, rq, 34, "fk") +
      T(10 + dns + tls + rq / 2, 52, lbl, "w b", "middle");
    const bot = (red) =>
      `<path d="M${r1(10 + dns + tls)} 66L10 104M390 66L390 104" class="ln dash"/>` +
      R(10, 104, p - 1, 34, "fg") +
      R(10 + p, 104, a - 2, 34, "fg") +
      R(10 + p + a, 104, d, 34, red ? "fr" : "fk") +
      T(10 + p + a + d / 2, 126, "Database 560 ms", "w b", "middle") +
      T(10, 156, "Dari log server: proxy 10 ms, aplikasi 80 ms", "s");
    I["request-lifecycle:2"] = {
      h: 192,
      alt: "Waktu satu request 900 ms dipecah per tahap, database memegang 560 ms",
      frames: [
        fr(
          "Browser hanya melihat DNS, koneksi dan TLS, lalu satu fase request sampai byte pertama. Isi fase itu tertutup.",
          top("Request ?"),
        ),
        fr(
          "Log atau timer di server membuka fase itu menjadi proxy, aplikasi, dan database.",
          top("Request 650 ms") + N(0, bot(false)),
        ),
        fr(
          "Database memegang lebih dari separuh total, jadi ia kandidat pertama. Ukur ulang sebelum mengubah apa pun.",
          top("Request 650 ms") +
            bot(true) +
            N(
              1,
              T(10, 182, "Database memegang 560 dari 900 ms", "b tr") +
                T(390, 182, "kandidat pertama", "s", "end"),
            ),
        ),
      ],
    };
  }
  {
    const X = (s) => 10 + (s / 3) * 380,
      k = 300 / 900;
    const f1 =
      R(X(0), 40, X(0.8) - X(0) - 2, 14, "fk") +
      R(X(0.8), 40, X(1.8) - X(0.8) - 2, 14, "fg") +
      R(X(1.8), 40, X(3) - X(1.8), 14, "fr") +
      T(X(0.4), 30, "Baik", "b", "middle") +
      T(X(1.3), 30, "Di antara", "s", "middle") +
      T(X(2.4), 30, "Buruk", "b tr", "middle") +
      T(10, 74, "0", "s") +
      T(X(0.8), 74, "0,8 s", "s", "middle") +
      T(X(1.8), 74, "1,8 s", "s", "middle") +
      T(390, 74, "3 s", "s", "end");
    I["request-lifecycle:3"] = {
      h: 180,
      alt: "Patokan waktu sampai byte pertama dan perbandingan request pertama dengan pengukuran ulang",
      frames: [
        fr(
          "Patokan kasar untuk halaman web: 0,8 detik atau kurang tergolong baik, di atas 1,8 detik tergolong buruk.",
          f1,
        ),
        fr(
          "Request pertama membayar DNS dan koneksi, pengukuran ulang tidak. Bandingkan request yang sejenis.",
          f1 +
            N(
              0,
              T(10, 106, "Request pertama: 900 ms", "b") +
                R(10, 114, 50 * k - 2, 18, "fg") +
                R(10 + 50 * k, 114, 200 * k - 2, 18, "fg") +
                R(10 + 250 * k, 114, 650 * k, 18, "fk") +
                T(10 + 250 * k + 8, 127, "proxy, aplikasi, database", "w s2"),
            ) +
            N(
              2,
              T(10, 152, "Diukur ulang: DNS dan koneksi sudah ada", "b") +
                R(10, 160, 650 * k, 18, "fk") +
                T(18, 173, "proxy, aplikasi, database", "w s2"),
            ),
        ),
      ],
    };
  }

  /* ---------- 2. Aplikasi dan database ---------- */
  {
    const box = (x, y, w, big, sm, ink, d) =>
      N(
        d,
        R(x, y, w, 54, ink ? "fk" : "bx") +
          T(x + w / 2, y + 26, big, (ink ? "w " : "") + "h", "middle") +
          T(x + w / 2, y + 44, sm, ink ? "w s2" : "s", "middle"),
      );
    const f1 =
      box(10, 14, 112, "50.000", "pengguna per hari", 0, 0) +
      N(1, T(134, 46, "×", "h", "middle")) +
      box(146, 14, 100, "40", "request/orang", 0, 2) +
      N(3, T(258, 46, "=", "h", "middle")) +
      box(270, 14, 120, "2.000.000", "request per hari", 0, 4) +
      N(5, T(22, 128, "÷", "h", "middle")) +
      box(36, 96, 140, "86.400", "detik per hari", 0, 6) +
      N(7, T(190, 128, "≈", "h", "middle")) +
      box(204, 96, 186, "23 RPS", "request per detik, rata-rata", 1, 8);
    const pts = [
        [0, 8],
        [3, 4],
        [6, 8],
        [9, 20],
        [12, 28],
        [15, 40],
        [18, 70],
        [21, 38],
        [24, 10],
      ],
      X = (h) => 40 + (h / 24) * 350,
      Y = (v) => 150 - (v / 80) * 120;
    let path = `M${X(0)} ${Y(8)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)],
        p1 = pts[i],
        p2 = pts[i + 1],
        p3 = pts[Math.min(pts.length - 1, i + 2)];
      path += `C${r1(X(p1[0] + (p2[0] - p0[0]) / 6))} ${r1(Y(p1[1] + (p2[1] - p0[1]) / 6))} ${r1(X(p2[0] - (p3[0] - p1[0]) / 6))} ${r1(Y(p2[1] - (p3[1] - p1[1]) / 6))} ${r1(X(p2[0]))} ${r1(Y(p2[1]))}`;
    }
    const f2 =
      N(
        0,
        Ln(40, 150, 390, 150, "ln") +
          T(40, 168, "00.00", "s", "middle") +
          T(X(12), 168, "12.00", "s", "middle") +
          T(390, 168, "24.00", "s", "end") +
          T(10, 16, "Request per detik sepanjang hari", "b") +
          T(390, 16, "bentuk ilustrasi", "s", "end"),
      ) +
      `<path d="${path}" pathLength="1" class="lk dr"/>` +
      N(
        6,
        Ln(40, Y(23), 390, Y(23), "lg dash") +
          T(46, Y(23) - 6, "rata-rata 23", "s") +
          Ln(X(18) - 40, Y(70), X(18) + 40, Y(70), "lr dash") +
          T(X(18) + 46, Y(70) + 4, "puncak ≈ 70 RPS", "b tr"),
      );
    const f3 =
      N(0, T(10, 40, "Puncak 70 RPS", "b") + T(390, 40, "kapasitas terukur 300 RPS", "b", "end")) +
      R(10, 52, 380, 34, "ff") +
      G("gx", 1, R(10, 52, (380 * 70) / 300, 34, "fk")) +
      N(
        4,
        Ln(390, 44, 390, 94, "lr") +
          T(10, 108, "0", "s") +
          T(10 + 380 / 3, 108, "100", "s", "middle") +
          T(10 + 760 / 3, 108, "200", "s", "middle") +
          T(390, 108, "300", "s", "end"),
      ) +
      N(
        7,
        T(10, 140, "Puncak baru memakai sekitar seperempat kapasitas.", "b") +
          T(10, 160, "Kapasitas 300 RPS di sini angka hipotetis, ukur milikmu sendiri.", "s"),
      );
    I["app-plus-database:1"] = {
      h: 180,
      alt: "Hitungan beban toko dari pengguna harian sampai puncak, dibandingkan dengan kapasitas terukur",
      frames: [
        fr("Dari pengguna harian ke request per detik: rata-ratanya sekitar 23 RPS.", f1),
        fr(
          "Trafik menumpuk di jam yang sama. Dengan asumsi puncak 3 kali rata-rata, puncaknya sekitar 70 RPS.",
          f2,
        ),
        fr(
          "Puncak 70 RPS baru memakai sekitar seperempat kapasitas terukur, jadi satu mesin masih cukup. Jangan rencanakan berjalan di 100%.",
          f3,
        ),
      ],
    };
  }
  {
    const proc = (state) =>
      R(10, 30, 180, 124, state === "gone" ? "bxr dash" : "bx") +
      T(22, 52, "Proses aplikasi", "b") +
      R(22, 62, 156, 80, "fs") +
      T(30, 80, "Memori", "s");
    const chip = (x, y, w, t, red) =>
      R(x, y, w, 28, red ? "fr" : "fk") + T(x + w / 2, y + 18, t, "w s2b", "middle");
    const ghost = (x, y, w) => R(x, y, w, 28, "lr dash", 'fill="none"');
    const db =
      cyl(302, 40, 176, 104) +
      T(302, 72, "Database", "b", "middle") +
      chip(246, 84, 112, "pesanan");
    I["app-plus-database:2"] = {
      h: 168,
      alt: "Keranjang dan sesi di memori proses hilang saat restart, pesanan di database selamat",
      frames: [
        fr(
          "Keranjang dan sesi login disimpan di memori proses aplikasi. Pesanan ditulis ke database, yang berjalan terpisah.",
          T(10, 18, "Sebelum deploy", "b") +
            proc() +
            chip(30, 94, 76, "keranjang") +
            chip(110, 94, 62, "sesi") +
            db,
        ),
        fr(
          "Deploy me-restart proses. Isi memorinya hilang, jadi keranjang kosong dan pengguna harus login ulang. Pesanan selamat.",
          N(0, T(10, 18, "Deploy sore: proses di-restart", "b tr")) +
            proc("gone") +
            N(1, ghost(30, 94, 76) + ghost(110, 94, 62) + T(100, 136, "kosong", "b tr", "middle")) +
            db,
        ),
        fr(
          "Simpan yang harus bertahan di database. Restart berikutnya tidak mengosongkan apa pun. Harganya, tiap request yang butuh keranjang membaca database.",
          N(0, T(10, 18, "Keranjang dan sesi pindah ke database", "b")) +
            proc() +
            N(1, T(100, 112, "nilai sementara saja", "s", "middle")) +
            db +
            N(2, chip(222, 116, 82, "keranjang", 1) + chip(308, 116, 70, "sesi", 1)),
        ),
      ],
    };
  }

  /* ---------- 3. Index dan dasar query ---------- */
  const scan = (y, rows, red, loop = true) => {
    let s = "";
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < 38; c++) s += R(10 + c * 10, y + r * 10, 8, 8, "ff");
    const H = rows * 10;
    s += loop
      ? `<rect x="10" y="${y - 2}" width="380" height="${H + 2}" class="fk" opacity=".16"><animate attributeName="width" values="0;380;380" keyTimes="0;.85;1" dur="5s" repeatCount="indefinite"/></rect>` +
        `<rect x="388" y="${y - 4}" width="3" height="${H + 6}" class="fr"><animate attributeName="x" values="10;388;388" keyTimes="0;.85;1" dur="5s" repeatCount="indefinite"/></rect>`
      : "";
    return s + red.map(([c, r]) => R(10 + c * 10, y + r * 10, 8, 8, "fr")).join("");
  };
  I["indexes-query-basics:0"] = {
    h: 166,
    alt: "Full scan membaca seluruh tabel untuk menemukan sedikit baris",
    frames: [
      fr(
        "Tanpa index, database membaca dari baris pertama sampai terakhir. Waktunya naik sebanding dengan ukuran tabel.",
        T(10, 18, "SELECT * FROM orders WHERE customer_id = 42", "m") +
          scan(32, 8, [
            [5, 2],
            [21, 6],
            [33, 1],
          ]) +
          T(10, 134, "Semua 2.000.000 baris dibaca", "b") +
          T(10, 154, "untuk 30 baris milik pelanggan 42", "s") +
          R(300, 126, 8, 8, "fr") +
          T(314, 134, "yang dicari", "s"),
      ),
    ],
  };
  {
    const leaves = ["…", "39", "40", "41", "42", "43", "…"],
      lx = (i) => 12 + i * 54;
    const tree =
      R(175, 30, 50, 20, "bx") +
      [60, 175, 290].map((x) => R(x, 66, 50, 20, "bx")).join("") +
      [85, 200, 315].map((x) => Ln(200, 50, x, 66, "lf")).join("") +
      leaves
        .map((v, i) => {
          const m = i < 3 ? 85 : i < 5 ? 200 : 315;
          return (
            Ln(m, 86, lx(i) + 25, 104, "lf") +
            R(lx(i), 104, 50, 22, i === 4 ? "fr" : "bx") +
            T(lx(i) + 25, 120, v, i === 4 ? "w b" : "b", "middle")
          );
        })
        .join("");
    I["indexes-query-basics:1"] = {
      h: 214,
      alt: "Seq Scan membaca seluruh tabel, Index Scan menuruni struktur terurut ke nilai 42",
      frames: [
        fr(
          "EXPLAIN menunjukkan Seq Scan: database membaca seluruh tabel lalu menyaring customer_id = 42.",
          T(10, 18, "Seq Scan on orders", "m b") +
            T(390, 18, "tanpa index", "s", "end") +
            scan(34, 10, [
              [5, 2],
              [21, 6],
              [33, 1],
              [12, 8],
            ]) +
            T(10, 150, "Filter: (customer_id = 42)", "m s"),
        ),
        fr(
          "Setelah CREATE INDEX, database menuruni struktur yang terurut langsung ke nilai 42, lalu mengikuti penunjuknya ke 30 baris.",
          T(10, 18, "Index Scan using idx_orders_customer", "m b") +
            tree +
            `<path d="M200 50V66M200 86L${lx(4) + 25} 104" pathLength="1" class="lr dr"/>` +
            T(10, 152, "Tabel orders", "s") +
            scan(
              160,
              3,
              [
                [6, 1],
                [19, 0],
                [31, 2],
              ],
              false,
            ) +
            N(
              6,
              [
                [6, 1],
                [19, 0],
                [31, 2],
              ]
                .map(([c, r]) => Ar(lx(4) + 25, 126, 14 + c * 10, 158 + r * 10, "lr dash"))
                .join(""),
            ) +
            N(8, T(390, 204, "turun ke 42, ambil barisnya", "b tr", "end")),
        ),
      ],
    };
  }
  {
    const data = [
        ["41", "open"],
        ["41", "paid"],
        ["42", "cancel"],
        ["42", "open"],
        ["42", "open"],
        ["42", "paid"],
        ["43", "open"],
      ],
      cx = (i) => 10 + i * 54;
    const chips = data
      .map(([id, st], i) => {
        const hot = id === "42" && st === "open";
        return (
          R(cx(i), 40, 50, 40, hot ? "fr" : "bx") +
          T(cx(i) + 25, 58, id, hot ? "w b" : "b", "middle") +
          T(cx(i) + 25, 73, st, hot ? "w s2" : "s", "middle")
        );
      })
      .join("");
    I["indexes-query-basics:2"] = {
      h: 190,
      alt: "Selektivitas kolom dan urutan index multi-kolom",
      frames: [
        fr(
          "Kolom yang menyisakan sedikit baris paling berguna diberi index. Kolom status menyisakan sekitar sepertiga tabel, jadi sendirian ia jarang layak.",
          T(10, 18, "customer_id = 42", "m b") +
            R(10, 26, 380, 22, "ff") +
            R(10, 26, 3, 22, "fr") +
            T(10, 66, "30 dari 2.000.000 baris (garis merah diperbesar)", "s") +
            N(2, T(10, 100, "status = 'open'", "m b") + R(10, 108, 380, 22, "ff")) +
            G("gx", 3, R(10, 108, 127, 22, "fr")) +
            N(5, T(10, 148, "sekitar sepertiga tabel", "s")),
        ),
        fr(
          "Index (customer_id, status) terurut menurut kolom pertama dulu, lalu kolom kedua. Ia terpakai mulai dari kolom paling kiri.",
          T(10, 16, "Index (customer_id, status), terurut kiri ke kanan", "b") +
            chips +
            N(2, `<path d="M${cx(2)} 34v-6h${4 * 54 - 4}v6" class="ln"/>`) +
            N(4, `<path d="M${cx(3)} 86v6h104v-6" class="lr"/>`) +
            N(
              6,
              [0, 3, 4, 6]
                .map((i) => `<circle cx="${cx(i) + 25}" cy="104" r="4" class="fg"/>`)
                .join(""),
            ) +
            N(
              4,
              R(10, 124, 16, 4, "fr") +
                T(34, 130, "42 dan open: berdampingan, langsung ketemu", "s"),
            ) +
            N(
              2,
              `<path d="M10 154v-5h16v5" class="ln"/>` +
                T(34, 154, "hanya customer_id 42: satu kelompok, bisa", "s"),
            ) +
            N(
              6,
              `<circle cx="18" cy="174" r="4" class="fg"/>` +
                T(34, 178, "hanya status open: tersebar, umumnya full scan", "s"),
            ),
        ),
      ],
    };
  }
  {
    const names = ["tabel orders", "index customer_id", "index ke-2", "index ke-3", "index ke-4"],
      ty = (i) => 14 + i * 30;
    const tgt = (i) =>
      R(250, ty(i), 140, 24, "bx") +
      T(262, ty(i) + 16, names[i], i ? "s2b" : "b") +
      Ar(122, 82, 248, ty(i) + 12, "lf") +
      mv(`M122 82L248 ${ty(i) + 12}`, { dur: 1.4, begin: i * 0.2 });
    const base =
      R(10, 60, 112, 44, "bx") +
      T(66, 80, "INSERT", "m b", "middle") +
      T(66, 96, "pesanan baru", "s", "middle");
    I["indexes-query-basics:3"] = {
      h: 170,
      alt: "Satu insert menulis ke tabel dan setiap index",
      frames: [
        fr(
          "Setiap insert menulis ke tabel dan ke setiap index-nya, supaya index tetap terurut.",
          base +
            tgt(0) +
            tgt(1) +
            T(10, 142, "2 tulisan", "big") +
            T(10, 162, "per pesanan baru", "s"),
        ),
        fr(
          "Makin banyak index, makin banyak tulisan per insert. Index yang tidak pernah dipakai tetap membayar biaya ini, jadi hapus.",
          base +
            tgt(0) +
            tgt(1) +
            N(0, tgt(2)) +
            N(2, tgt(3)) +
            N(4, tgt(4)) +
            N(5, T(10, 142, "5 tulisan", "big tr")) +
            T(10, 162, "per pesanan baru", "s"),
        ),
      ],
    };
  }

  /* ---------- 4. Connection pooling ---------- */
  I["connection-pooling:0"] = {
    h: 176,
    alt: "Tanpa pool, setiap request membuka koneksi baru lalu membuangnya",
    frames: [
      fr(
        "Setiap request membayar ulang TLS, latensi jaringan, dan proses baru di PostgreSQL, lalu semuanya dibuang. Lebar bagian hanya ilustrasi.",
        T(10, 16, "Tanpa pool: tiap request membuka koneksi baru", "b") +
          [30, 76, 122]
            .map(
              (y, i) =>
                T(10, y + 20, `Request ${i + 1}`, "s") +
                G(
                  "gx",
                  i * 4,
                  R(80, y, 196, 30, "fg") +
                    T(178, y + 19, "buka: TLS, jaringan, proses", "w s2b", "middle"),
                ) +
                G(
                  "gx",
                  i * 4 + 2,
                  R(278, y, 58, 30, "fk") + T(307, y + 19, "query", "w b", "middle"),
                ) +
                N(i * 4 + 3, xmark(356, y + 15)),
            )
            .join("") +
          N(14, xmark(16, 165, 5) + T(30, 170, "koneksi ditutup, biaya bukanya terbuang", "s")),
      ),
    ],
  };
  I["connection-pooling:1"] = {
    h: 170,
    alt: "Pool menyimpan tiga koneksi terbuka yang dipinjam bergantian",
    frames: [
      fr(
        "Koneksi di pool tetap terbuka. Request meminjam satu, memakainya, lalu mengembalikannya, jadi biaya membuka tidak dibayar lagi.",
        T(20, 24, "request", "s") +
          R(150, 30, 110, 110, "bx") +
          T(205, 22, "Pool", "b", "middle") +
          cyl(345, 46, 80, 76) +
          T(345, 158, "PostgreSQL", "s", "middle") +
          [46, 76, 106]
            .map((y, i) => {
              const b = i * 1.1;
              return (
                R(166, y, 78, 22, "ff") +
                `<rect x="166" y="${y}" width="78" height="22" class="fk" opacity="0"><animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="0;.3;.33;.67;.7;1" dur="3.3s" begin="${-b}s" repeatCount="indefinite"/></rect>` +
                Ln(244, y + 11, 305, y + 11, "ln") +
                Ln(20, y + 11, 150, y + 11, "lf dash") +
                mv(`M20 ${y + 11}H160`, { dur: 3.3, begin: b, kp: "0;1;1;0", kt: "0;.33;.67;1" })
              );
            })
            .join("") +
          T(205, 158, "3 koneksi tetap terbuka", "s", "middle"),
      ),
    ],
  };
  {
    const X = (v) => 10 + (v / 12) * 380;
    const box = (x, w, big, sm, ink, d) =>
      N(
        d,
        R(x, 40, w, 56, ink ? "fk" : "bx") +
          T(x + w / 2, 68, big, (ink ? "w " : "") + "h", "middle") +
          T(x + w / 2, 86, sm, ink ? "w s2" : "s", "middle"),
      );
    I["connection-pooling:2"] = {
      h: 180,
      alt: "Throughput naik lalu turun, hitungan kebutuhan koneksi, dan rentang ukuran pool",
      frames: [
        fr(
          "Menambah koneksi menaikkan throughput sampai sumber daya database penuh, lalu throughput turun. Kelebihan pekerjaan sebaiknya antre di pool.",
          Ln(30, 150, 390, 150, "ln") +
            Ln(30, 20, 30, 150, "ln") +
            T(36, 18, "throughput", "s") +
            T(390, 18, "bentuk ilustrasi", "s", "end") +
            T(390, 168, "koneksi bersamaan", "s", "end") +
            `<path d="M30 148C90 70 170 50 230 50S340 72 390 98" pathLength="1" class="lk dr"/>` +
            N(
              6,
              `<circle cx="230" cy="50" r="6" class="fr"/>` +
                T(230, 36, "sumber daya penuh", "b tr", "middle"),
            ),
        ),
        fr(
          "Little's law: koneksi terpakai rata-rata sama dengan RPS dikali lama satu request memegang koneksi. Tambahkan sedikit ruang untuk lonjakan.",
          T(10, 20, "Little's law", "b") +
            box(10, 100, "70", "RPS puncak", 0, 0) +
            N(1, T(124, 74, "×", "h", "middle")) +
            box(138, 100, "0,05 s", "lama pegang", 0, 2) +
            N(3, T(252, 74, "=", "h", "middle")) +
            box(266, 124, "3,5", "koneksi terpakai", 1, 4) +
            N(6, T(10, 130, "50 ms adalah angka contoh", "s")),
        ),
        fr(
          "Acuan untuk mesin 4 core dengan satu disk adalah 2 × 4 + 1 = 9. Pool seluruh toko yang masuk akal ada di antara 4 dan 9, lalu uji beban di sekitarnya.",
          Ln(10, 80, 390, 80, "ln") +
            Array.from(
              { length: 13 },
              (_, i) => Ln(X(i), 76, X(i), 84, "ln") + T(X(i), 102, i, "s", "middle"),
            ).join("") +
            G(
              "gx",
              2,
              R(X(4), 62, X(9) - X(4), 36, "fr") +
                T((X(4) + X(9)) / 2, 85, "pool: 4 sampai 9", "w b", "middle"),
            ) +
            N(0, Ln(X(3.5), 50, X(3.5), 80, "lk") + T(X(3.5), 42, "kebutuhan 3,5", "s", "middle")) +
            N(
              4,
              Ln(X(9), 98, X(9), 122, "lk") +
                T(X(9), 138, "acuan 2 × 4 core + 1 disk = 9", "b", "end"),
            ),
        ),
      ],
    };
  }
  {
    const cells = (ink, red) =>
      Array.from({ length: 100 }, (_, k) =>
        R(
          12 + (k % 25) * 15,
          34 + Math.floor(k / 25) * 15,
          13,
          13,
          k < 3 ? "fg" : k < 3 + ink ? "fk" : k < 3 + ink + red ? "fr" : "ff",
        ),
      ).join("");
    const key = (x, c, t) => R(x, 112, 12, 12, c) + T(x + 18, 122, t, "s");
    I["connection-pooling:3"] = {
      h: 190,
      alt: "Tiga proses dengan pool masing-masing dan batas max_connections PostgreSQL",
      frames: [
        fr(
          "Toko menjalankan 3 proses, dan pool milik tiap proses. Batas atas 9 dibagi tiga: pool 3 koneksi per proses.",
          [10, 140, 270]
            .map((x, i) =>
              N(
                i,
                R(x, 24, 120, 62, "bx") +
                  T(x + 12, 44, `Proses ${i + 1}`, "b") +
                  [0, 1, 2].map((j) => R(x + 12 + j * 24, 56, 18, 18, "fk")).join("") +
                  Ar(x + 60, 86, 200, 124, "ln"),
              ),
            )
            .join("") +
            N(4, cyl(200, 130, 150, 24) + T(200, 182, "9 koneksi ke PostgreSQL", "b", "middle")),
        ),
        fr(
          "max_connections umumnya 100, dengan 3 dicadangkan untuk admin. Tersisa 97 slot, jadi total 9 aman.",
          T(10, 20, "max_connections = 100", "m b") +
            N(0, cells(9, 0)) +
            key(10, "fg", "3 untuk admin") +
            key(140, "fk", "9 dipakai toko") +
            key(270, "ff", "88 kosong") +
            T(10, 160, "97 slot tersedia untuk aplikasi", "s"),
        ),
        fr(
          "Saat deploy, 3 proses lama dan 3 proses baru bisa hidup bersamaan: 18 koneksi, masih jauh di bawah 97.",
          T(10, 20, "max_connections = 100", "m b") +
            cells(9, 0) +
            N(0, cells(9, 9)) +
            key(10, "fg", "3 untuk admin") +
            key(140, "fk", "9 proses lama") +
            key(270, "fr", "9 proses baru") +
            N(3, T(10, 160, "Saat deploy: 18 koneksi", "b")),
        ),
      ],
    };
  }
  {
    const scene = (slow) =>
      T(10, 16, slow ? "Kemungkinan lain: query lambat" : "Pool habis", "b") +
      R(170, 34, 90, 104, "bx") +
      T(215, 52, "pool", "s", "middle") +
      [60, 86, 112]
        .map((y) => R(182, y, 66, 18, slow ? "fr" : "fk") + Ln(248, y + 9, 305, y + 9, "ln"))
        .join("") +
      cyl(340, 58, 70, 60) +
      T(340, 150, "database", "s", "middle") +
      T(20, 70, "menunggu", "s") +
      Array.from({ length: 8 }, (_, i) =>
        G("pp", i * 2, `<circle cx="${150 - i * 16}" cy="90" r="5" class="fk"/>`),
      ).join("") +
      [0, 1]
        .map(
          (i) =>
            `<circle cx="${70 - i * 30}" cy="102" r="5" class="fr fall" style="--d:${i * 6}"/>`,
        )
        .join("") +
      T(20, 136, "gagal saat batas waktu lewat", "s tr") +
      T(10, 170, "lama pegang", "s") +
      (slow
        ? G("gx", 4, R(86, 160, 250, 12, "fr")) +
          N(8, T(390, 170, "jauh lebih lama", "b tr", "end"))
        : R(86, 160, 46, 12, "fk") + T(140, 170, "normal", "s"));
    I["connection-pooling:4"] = {
      h: 182,
      alt: "Pool habis: request antre, dibedakan lewat lama pegang koneksi",
      frames: [
        fr(
          "Semua koneksi sedang dipinjam, jadi request berikutnya menunggu dan gagal bila batas waktunya lewat. Kalau lama pegang normal tetapi antrean tetap ada, pool kekecilan.",
          scene(false),
        ),
        fr(
          "Kalau koneksi dipegang jauh lebih lama dari biasanya, kemungkinan ada query lambat atau koneksi yang tidak dikembalikan. Menambah pool tidak menyelesaikannya.",
          scene(true),
        ),
      ],
    };
  }

  /* ---------- 5. Backup dan pemulihan ---------- */
  I["backup-recovery:0"] = {
    h: 170,
    alt: "DELETE tanpa WHERE menghapus semua baris tabel orders",
    frames: [
      fr(
        "Satu DELETE tanpa WHERE menghapus semua pesanan sekaligus.",
        N(0, T(10, 18, "DELETE FROM orders;", "m b tr")) +
          T(10, 44, "orders", "b") +
          Array.from({ length: 6 }, (_, i) => {
            const y = 54 + i * 16;
            return G(
              "gone",
              6 + i,
              R(10, y, 380, 12, "fs") +
                R(16, y + 3, 48, 6, "fg") +
                R(76, y + 3, 120, 6, "fg") +
                R(210, y + 3, 70, 6, "fg"),
            );
          }).join("") +
          N(14, T(10, 162, "0 baris tersisa", "b tr")),
      ),
    ],
  };
  {
    const full = (cx) => [0, 1, 2].map((j) => R(cx - 34, 62 + j * 13, 68, 7, "fg")).join(""),
      empty = (cx) => T(cx, 92, "kosong", "b tr", "middle");
    const frame = (st) =>
      T(70, 30, "Mesin utama", "b", "middle") +
      cyl(70, 48, 110, 70) +
      T(210, 30, "Replica", "b", "middle") +
      cyl(210, 48, 110, 70) +
      Ar(126, 84, 152, 84, st ? "lr" : "ln") +
      T(140, 150, "menyalin tiap perubahan", "s", "middle") +
      R(290, 40, 100, 80, "bx dash") +
      T(340, 30, "Backup", "b", "middle") +
      full(340) +
      T(340, 136, "diambil kemarin", "s", "middle");
    I["backup-recovery:1"] = {
      h: 190,
      alt: "Replica ikut terhapus, backup kemarin masih utuh",
      frames: [
        fr(
          "Replica menyalin setiap perubahan dari mesin utama secara otomatis. Backup diambil pada satu saat dan disimpan terpisah.",
          frame(0) + full(70) + full(210),
        ),
        fr(
          "DELETE tadi ikut tersalin ke replica dalam hitungan detik. Backup kemarin tidak berubah. Replica melindungi dari matinya satu mesin, bukan dari data yang salah.",
          frame(1) +
            N(0, empty(70)) +
            N(3, empty(210)) +
            N(5, T(10, 180, "DELETE ikut tersalin", "b tr")),
        ),
        fr(
          "Pesanan kemarin dipulihkan dari backup. Simpan backup di mesin atau lokasi lain, karena backup di disk yang sama ikut hilang saat disk itu rusak.",
          frame(0) +
            N(3, full(70)) +
            empty(210) +
            `<path d="M300 122C260 176 120 176 84 128" pathLength="1" class="lr dr"/>` +
            N(5, T(200, 184, "pulihkan dari backup", "b tr", "middle")),
        ),
      ],
    };
  }
  {
    const X = (h) => 20 + (h / 24) * 360,
      X2 = (h) => 20 + (h / 4) * 360;
    const axis =
      Ln(20, 60, 380, 60, "ln") +
      [0, 6, 12, 18, 24]
        .map(
          (h) =>
            Ln(X(h), 56, X(h), 64, "ln") +
            T(X(h), 82, String(h).padStart(2, "0") + ".00", "s", "middle"),
        )
        .join("");
    const dia = (x) => `<path d="M${x} 50l8 10l-8 10l-8-10Z" class="fk"/>`;
    I["backup-recovery:2"] = {
      h: 170,
      alt: "Jadwal backup dibandingkan dengan RPO dan lama pemulihan dibandingkan dengan RTO",
      frames: [
        fr(
          "Backup harian pukul 02.00, lalu DELETE pukul 17.00: pesanan 15 jam hilang, jauh melewati RPO satu jam.",
          axis +
            dia(X(2)) +
            T(X(2) - 8, 40, "backup 02.00", "s") +
            G("gx", 2, R(X(2), 57, X(17) - X(2), 6, "fr")) +
            N(4, xmark(X(17), 60) + T(X(17), 40, "DELETE 17.00", "b tr", "middle")) +
            N(
              6,
              T(10, 120, "15 jam pesanan hilang", "big tr") +
                T(10, 144, "RPO toko ini hanya mengizinkan 1 jam", "s"),
            ),
        ),
        fr(
          "Backup penuh di jam sepi, lalu incremental tiap jam dari log perubahan. Yang hilang paling banyak satu jam.",
          axis +
            dia(X(2)) +
            T(X(2) - 8, 40, "penuh 02.00", "s") +
            Array.from({ length: 14 }, (_, i) => N(i, R(X(3 + i) - 1.5, 52, 3, 16, "fk"))).join(
              "",
            ) +
            G("gx", 14, R(X(16), 57, X(17) - X(16), 6, "fr")) +
            xmark(X(17), 60) +
            T(X(17), 40, "DELETE 17.00", "b tr", "middle") +
            N(
              15,
              T(10, 120, "Paling banyak 1 jam hilang", "big") +
                T(10, 144, "garis kecil: incremental tiap jam", "s"),
            ),
        ),
        fr(
          "Memuat backup penuh butuh tiga jam, melewati RTO dua jam. Backup yang lebih sering tidak mempercepatnya: perlu metode lebih cepat atau salinan lebih dekat.",
          T(10, 20, "Waktu memuat backup penuh ke mesin baru", "b") +
            G("gx", 0, R(20, 40, X2(2) - 20, 28, "fk")) +
            G("gx", 4, R(X2(2), 40, X2(3) - X2(2), 28, "fr")) +
            N(7, T(X2(3) + 6, 59, "3 jam", "b")) +
            Ln(X2(2), 30, X2(2), 80, "lr dash") +
            T(X2(2), 96, "RTO 2 jam", "b tr", "middle") +
            [0, 1, 2, 3, 4].map((h) => T(X2(h), 124, h + " jam", "s", "middle")).join("") +
            T(10, 156, "angka contoh dari materi", "s"),
        ),
      ],
    };
  }
  {
    const B = [
      [10, 20, "1  Pulihkan backup", "ke mesin terpisah"],
      [210, 20, "2  Periksa datanya", "misalnya jumlah baris orders"],
      [210, 100, "3  Catat lamanya", "berapa jam sampai bisa dipakai"],
      [10, 100, "4  Bandingkan dengan RTO", "lalu ulangi berkala"],
    ];
    let grid = "";
    for (let k = 0; k < 883; k++)
      grid += R(12 + (k % 63) * 6, 74 + Math.floor(k / 63) * 6, 4, 4, "fr");
    I["backup-recovery:3"] = {
      h: 196,
      alt: "Siklus latihan pemulihan dan skala kejadian 883 situs",
      frames: [
        fr(
          "Latihan pemulihan: pulihkan, periksa, catat lamanya, bandingkan dengan RTO. Mulai manual, lalu otomatiskan.",
          B.map(
            ([x, y, a, b], i) =>
              R(x, y, 180, 54, "bx") +
              `<rect x="${x}" y="${y}" width="180" height="54" class="bxr" fill="none" opacity="0"><animate attributeName="opacity" values="0;1;1;0;0" keyTimes="0;.03;.23;.26;1" dur="6s" begin="${-(6 - i * 1.5) % 6}s" repeatCount="indefinite"/></rect>` +
              T(x + 12, y + 24, a, "b") +
              T(x + 12, y + 42, b, "s"),
          ).join("") +
            Ar(190, 47, 208, 47) +
            Ar(300, 74, 300, 98) +
            Ar(210, 127, 192, 127) +
            Ar(100, 100, 100, 76) +
            T(
              200,
              186,
              "skrip yang selesai tanpa error belum membuktikan pemulihan",
              "s",
              "middle",
            ),
        ),
        fr(
          "Latih dengan ukuran sebenarnya. Atlassian bisa memulihkan satu situs, tetapi saat skrip keliru menghapus 883 situs pada April 2022, sebagian pelanggan menunggu sampai 14 hari.",
          T(10, 18, "Pernah dilatih", "s") +
            R(10, 28, 12, 12, "fk") +
            T(30, 39, "1 situs", "b") +
            T(10, 64, "Terhapus sekaligus, April 2022", "s") +
            T(390, 64, "883 situs", "b tr", "end") +
            N(1, grid) +
            N(4, T(10, 186, "Sebagian pelanggan menunggu sampai 14 hari", "b")),
        ),
      ],
    };
  }

  /* ---------- 6. Deploy sederhana ---------- */
  I["simple-deploys:0"] = {
    h: 140,
    alt: "Menimpa file aplikasi menghilangkan versi lama",
    frames: [
      fr(
        "Cara tercepat: timpa file aplikasi dengan versi baru, lalu restart prosesnya.",
        T(10, 18, "Folder aplikasi", "s") +
          R(10, 30, 180, 70, "bx") +
          T(100, 62, "versi 1", "h", "middle") +
          T(100, 84, "berjalan", "s", "middle") +
          N(
            2,
            Ar(196, 65, 244, 65, "ln") +
              R(250, 30, 140, 70, "bx dash") +
              T(320, 62, "versi 2", "h", "middle") +
              T(320, 84, "menimpa versi 1", "s", "middle"),
          ),
      ),
      fr(
        "Kalau versi baru rusak, versi lama sudah tidak ada untuk dijalankan kembali.",
        T(10, 18, "Folder aplikasi", "s") +
          N(
            0,
            R(10, 30, 180, 70, "bxr") +
              T(100, 62, "versi 2", "h", "middle") +
              T(100, 84, "rusak", "b tr", "middle"),
          ) +
          N(
            2,
            R(250, 30, 140, 70, "lf dash", 'fill="none"') +
              T(320, 62, "versi 1", "s", "middle") +
              T(320, 82, "sudah tidak ada", "s", "middle"),
          ) +
          N(4, T(10, 128, "Tidak ada jalan kembali", "b tr")),
      ),
    ],
  };
  {
    const RX = [30, 150, 270];
    const rel = (i, st) =>
      R(RX[i], 70, 100, 44, st === "new" ? "bx dash" : st === "bad" ? "bxr" : "bx") +
      T(RX[i] + 50, 97, `release ${i + 1}`, "b", "middle");
    const cur = (i, red) =>
      R(RX[i] + 10, 14, 80, 26, red ? "fr" : "fk") +
      T(RX[i] + 50, 32, "current", "w b", "middle") +
      Ar(RX[i] + 50, 40, RX[i] + 50, 68, red ? "lr" : "ln");
    const db = (cols) => cyl(200, 146, 200, 34) + T(110, 172, "Database", "s") + cols;
    const col = (x, t, c) =>
      R(x, 154, 70, 22, c) +
      T(x + 35, 169, t, c === "fk" || c === "fr" ? "w s2b" : "s2b", "middle");
    I["simple-deploys:1"] = {
      h: 200,
      alt: "Urutan deploy dengan folder release dan penunjuk current",
      frames: [
        fr(
          "Langkah 1: taruh kode baru di folder release baru. Nilai konfigurasi dibaca dari luar, tidak tertanam di kode.",
          rel(0) + rel(1) + N(0, rel(2, "new")) + cur(1) + db(col(190, "phone", "fk")),
        ),
        fr(
          "Langkah 2: jalankan migration dari release baru. Migration ini hanya menambah, karena kode lama masih jalan dan membaca struktur lamanya.",
          rel(0) +
            rel(1) +
            rel(2, "new") +
            cur(1) +
            db(col(190, "phone", "fk") + N(2, col(270, "+ mobile", "fr"))) +
            N(0, Ln(320, 114, 300, 152, "lr dash")),
        ),
        fr(
          "Langkah 3: pindahkan current ke release baru, lalu restart proses.",
          rel(0) +
            rel(1) +
            rel(2) +
            N(0, cur(2)) +
            db(col(190, "phone", "fk") + col(270, "mobile", "fk")),
        ),
        fr(
          "Langkah 4: buka beberapa halaman toko dan periksa log.",
          rel(0) +
            rel(1) +
            rel(2) +
            cur(2) +
            db(col(190, "phone", "fk") + col(270, "mobile", "fk")) +
            N(0, check(300, 128) + T(312, 133, "halaman dan log", "s")),
        ),
        fr(
          "Langkah 5: kalau ada yang salah, arahkan current kembali ke release sebelumnya, lalu restart.",
          rel(0) +
            rel(1) +
            rel(2, "bad") +
            N(0, cur(1, 1)) +
            db(col(190, "phone", "fk") + col(270, "mobile", "fk")),
        ),
        fr(
          "Rollback kode tidak membalik migration. Kalau migration mengganti nama phone jadi mobile, kode lama langsung error. Tambah dulu, hapus yang lama di deploy terpisah.",
          rel(0) +
            rel(1) +
            rel(2, "bad") +
            cur(1, 1) +
            db(
              col(270, "mobile", "fk") +
                N(
                  2,
                  R(190, 154, 70, 22, "lr dash", 'fill="none"') +
                    T(225, 169, "phone?", "s2b tr", "middle"),
                ),
            ) +
            N(
              4,
              Ln(200, 114, 220, 150, "lr dash") +
                T(10, 134, "release 2 membaca phone: error", "b tr"),
            ),
        ),
      ],
    };
  }
  I["simple-deploys:2"] = {
    h: 184,
    alt: "Celah saat restart dan peralihan blue/green tanpa celah",
    frames: [
      fr(
        "Restart lewat systemd berjalan sebagai stop lalu start. Request yang datang di celahnya gagal.",
        R(10, 80, 170, 24, "fk") +
          T(95, 96, "proses lama", "w b", "middle") +
          R(184, 80, 52, 24, "lr dash", 'fill="none"') +
          R(240, 80, 150, 24, "fk") +
          T(315, 96, "proses baru", "w b", "middle") +
          T(182, 70, "stop", "s", "end") +
          T(238, 70, "start", "s") +
          T(210, 124, "celah", "b tr", "middle") +
          [40, 100, 150, 196, 224, 290, 350]
            .map((x, i) => {
              const bad = x > 182 && x < 238;
              return (
                G(
                  "drop",
                  i * 2,
                  `<circle cx="${x}" cy="${bad ? 70 : 72}" r="5" class="${bad ? "fr" : "fk"}"/>`,
                ) + (bad ? N(i * 2 + 2, xmark(x, 48, 5)) : "")
              );
            })
            .join("") +
          T(10, 160, "Titik: request yang datang. Merah: gagal di celah.", "s"),
      ),
      fr(
        "Blue/green di satu mesin: dua salinan aplikasi di port berbeda, dan proxy dialihkan ke salinan baru. Tidak ada celah. Memori terpakai dua kali selama keduanya hidup.",
        R(10, 62, 90, 44, "bx") +
          T(55, 89, "proxy", "b", "middle") +
          R(250, 20, 140, 46, "bx") +
          T(320, 40, "salinan lama", "b", "middle") +
          T(320, 56, "port A", "s", "middle") +
          R(250, 102, 140, 46, "bxr") +
          T(320, 122, "salinan baru", "b", "middle") +
          T(320, 138, "port B", "s", "middle") +
          Ar(100, 76, 248, 44, "lf dash") +
          N(2, Ar(100, 92, 248, 124, "lr")) +
          mv("M100 92L248 124", { dur: 1.2 }) +
          T(10, 172, "Keduanya berbagi satu database.", "s"),
      ),
    ],
  };
  I["simple-deploys:3"] = {
    h: 184,
    alt: "Konfigurasi di dalam kode dibandingkan dengan environment variable",
    frames: [
      fr(
        "Kalau alamat dan password database tertulis di kode, memindahkan database berarti mengubah kode, dan password ikut tersimpan di repositori.",
        R(10, 20, 244, 92, "fs") +
          T(22, 44, "db_host = 'db.toko.example'", "m") +
          T(22, 66, "db_password = 'rahasia'", "m tr") +
          T(22, 88, "def checkout(): ...", "m s") +
          Ar(256, 66, 288, 66, "lr") +
          R(290, 40, 100, 52, "bx") +
          T(340, 62, "repositori", "b", "middle") +
          T(340, 80, "password ikut", "s tr", "middle") +
          T(10, 140, "Uji: kalau repositori dibuka untuk umum,", "s") +
          T(10, 158, "apakah ada kredensial yang bocor?", "s"),
      ),
      fr(
        "Config disimpan sebagai environment variable. Kode yang sama jalan di laptop, staging, dan produksi, hanya nilainya yang berbeda.",
        R(130, 12, 140, 38, "fk") +
          T(200, 36, "kode yang sama", "w b", "middle") +
          ["laptop", "staging", "produksi"]
            .map((t, i) => {
              const x = 10 + i * 130;
              return N(
                i * 2,
                Ar(200, 50, x + 60, 86, "ln") +
                  R(x, 88, 120, 64, "bx") +
                  T(x + 60, 108, t, "b", "middle") +
                  R(x + 10, 118, 100, 24, "fs") +
                  T(x + 60, 135, "DATABASE_URL", "m s", "middle") +
                  T(x + 60, 172, ["nilai lokal", "nilai uji", "nilai produksi"][i], "s", "middle"),
              );
            })
            .join(""),
      ),
    ],
  };

  /* ---------- 7. Monitoring dasar ---------- */
  I["basic-monitoring:0"] = {
    h: 150,
    alt: "Log, metric, dan health check menjawab tiga pertanyaan berbeda",
    frames: [
      fr(
        "Tiga alat untuk satu masalah: log menjawab apa yang terjadi, metric menjawab seberapa sering, health check menjawab apakah service bisa dipakai sekarang.",
        [
          ["Log", "Apa yang terjadi?"],
          ["Metric", "Seberapa sering?"],
          ["Health check", "Bisa dipakai kini?"],
        ]
          .map(([a, b], i) => {
            const x = 10 + i * 132;
            const glyph =
              i === 0
                ? [0, 1, 2, 3]
                    .map((j) => R(x, 62 + j * 14, [110, 80, 100, 64][j], 7, j === 2 ? "fr" : "fg"))
                    .join("")
                : i === 1
                  ? `<path d="M${x} 112H${x + 56}L${x + 60} 76H${x + 116}" class="lr"/>` +
                    Ln(x, 116, x + 116, 116, "lf")
                  : `<circle cx="${x + 30}" cy="92" r="22" class="bx"/>` + check(x + 30, 91);
            return N(i * 3, T(x, 24, a, "h") + T(x, 44, b, "s") + glyph);
          })
          .join(""),
      ),
    ],
  };
  {
    const X = (m) => 30 + m * 12,
      Y = (v) => 130 - v * 2;
    I["basic-monitoring:1"] = {
      h: 168,
      alt: "Satu baris log, grafik error, dan health check untuk masalah checkout pukul 14.05",
      frames: [
        fr(
          "Log mencatat satu kejadian: kapan, apa, dan pada request mana. Satu baris tidak memberi tahu apakah itu terjadi sekali atau di setiap request.",
          T(10, 18, "Log: satu kejadian", "b") +
            R(10, 28, 380, 58, "fs") +
            T(20, 50, "14:05:12 req=a81f", "m") +
            T(20, 72, "checkout gagal: koneksi database ditolak", "m tr") +
            N(
              2,
              Ln(20, 92, 80, 92, "lk") +
                T(20, 108, "kapan", "s") +
                Ln(86, 92, 144, 92, "lk") +
                T(86, 108, "request mana", "s") +
                Ln(180, 92, 290, 92, "lk") +
                T(180, 108, "apa yang terjadi", "s"),
            ) +
            N(4, T(10, 144, "Jangan catat password, token, atau data kartu.", "s")),
        ),
        fr(
          "Metric menjawab seberapa sering dan sejak kapan: request gagal 0% sampai 14.05, lalu 40%.",
          T(10, 16, "Metric: request gagal (%)", "b") +
            Ln(30, 130, 390, 130, "ln") +
            T(24, Y(0) + 4, "0", "s", "end") +
            T(24, Y(40) + 4, "40", "s", "end") +
            Ln(30, Y(40), 390, Y(40), "lf dash") +
            T(30, 148, "13.50", "s", "middle") +
            T(X(15), 148, "14.05", "b", "middle") +
            T(390, 148, "14.20", "s", "end") +
            `<path d="M30 ${Y(0)}H${X(15)}V${Y(40)}H390" pathLength="1" class="lr dr"/>` +
            N(6, T(X(15) + 8, Y(40) - 8, "sejak 14.05: 40% gagal", "b tr")),
        ),
        fr(
          "Health check dipanggil monitor tiap menit dan hanya menjawab sehat atau tidak, saat ini. Ia tidak menjelaskan sebab dan tidak menyimpan riwayat.",
          T(10, 16, "Health check: GET /health tiap menit", "b") +
            Array.from(
              { length: 10 },
              (_, i) =>
                `<circle cx="${30 + i * 30}" cy="80" r="7" class="fg" opacity="${(0.12 + i * 0.08).toFixed(2)}"/>`,
            ).join("") +
            `<circle cx="360" cy="80" r="11" class="fk"/><g class="mv"><circle cx="360" cy="80" r="11" class="lk" fill="none"><animate attributeName="r" values="11;22" dur="1.6s" repeatCount="indefinite"/><animate attributeName="opacity" values="1;0" dur="1.6s" repeatCount="indefinite"/></circle></g>` +
            T(30, 116, "jawaban sebelumnya tidak disimpan", "s") +
            T(360, 116, "sekarang", "b", "middle"),
        ),
      ],
    };
  }
  {
    const mini = (x, t, sub, path, red) =>
      R(x, 40, 120, 80, "fs") +
      T(x, 26, t, "h") +
      `<path d="${path}" pathLength="1" class="${red ? "lr" : "lk"} dr"/>` +
      T(x, 140, sub, "s");
    let dots = "";
    for (let i = 0; i < 100; i++)
      dots +=
        i === 57
          ? `<circle cx="${14 + (i % 20) * 19}" cy="${36 + Math.floor(i / 20) * 18}" r="7" class="fr"/>`
          : `<circle cx="${14 + (i % 20) * 19}" cy="${36 + Math.floor(i / 20) * 18}" r="3.5" class="fk"/>`;
    I["basic-monitoring:2"] = {
      h: 196,
      alt: "Tiga metric RED dan jebakan rata-rata",
      frames: [
        fr(
          "Mulai dengan tiga metric per service: rate, error, duration. Di toko tadi error naik ke 40%, sedangkan rate dan duration normal.",
          mini(10, "Rate", "request per detik", "M10 84H130") +
            mini(140, "Error", "persen gagal", "M140 114H200V64H260", 1) +
            mini(270, "Duration", "lama request", "M270 96H390") +
            N(6, T(10, 172, "Request yang gagal cepat tidak menaikkan duration.", "s")),
        ),
        fr(
          "Rata-rata bisa menyembunyikan pembeli yang menunggu lama. Pada 1.000 request per detik, satu dari seratus berarti sekitar 10 pembeli tiap detik.",
          T(10, 16, "100 request", "b") +
            dots +
            N(
              3,
              T(10, 150, "Rata-rata: sekitar 100 ms", "b") +
                T(10, 172, "1 dari 100 menunggu 5 detik", "b tr") +
                T(10, 190, "Lihat sebarannya, bukan rata-ratanya saja.", "s"),
            ),
        ),
      ],
    };
  }
  {
    const base = (dep) =>
      R(10, 58, 80, 40, "bx") +
      T(50, 83, "monitor", "b", "middle") +
      Ar(90, 78, 148, 78, "ln") +
      T(119, 70, "/health", "m s", "middle") +
      R(150, 48, 100, 60, "bx") +
      T(200, 74, "aplikasi", "b", "middle") +
      T(200, 92, "proses hidup", "s", "middle") +
      cyl(335, 56, 90, 44) +
      T(335, 124, "database bermasalah", "s tr", "middle") +
      (dep ? "" : Ln(250, 78, 290, 78, "lf") + xmark(270, 78, 6));
    I["basic-monitoring:3"] = {
      h: 184,
      alt: "Liveness check tetap hijau, dependency check menjadi merah",
      frames: [
        fr(
          "Liveness check hanya memeriksa proses ada dan port menjawab. Pukul 14.05 /health tetap hijau, padahal checkout gagal.",
          base(0) +
            N(2, check(50, 28) + T(64, 32, "200 OK", "b")) +
            N(4, T(10, 156, "Liveness: tetap hijau", "b")),
        ),
        fr(
          "Dependency check juga menjalankan SELECT 1 ke database, jadi berubah merah pukul 14.05. Pakai hasilnya untuk memberi tahu kamu, bukan untuk restart otomatis.",
          base(1) +
            N(0, Ar(250, 78, 288, 78, "lr dash") + T(269, 70, "SELECT 1", "m s tr", "middle")) +
            N(3, xmark(50, 26) + T(64, 32, "gagal", "b tr")) +
            N(
              5,
              T(10, 156, "Dependency check: merah sejak 14.05", "b tr") +
                T(10, 176, "Restart aplikasi tidak menghidupkan database.", "s"),
            ),
        ),
      ],
    };
  }
  I["basic-monitoring:4"] = {
    h: 178,
    alt: "Perlengkapan monitoring yang cukup untuk toko kecil",
    frames: [
      fr(
        "Untuk toko kecil ini sudah cukup: satu dashboard RED, log dengan request id, satu dependency check, dan alert ke chat atau email.",
        N(
          0,
          R(10, 10, 186, 74, "bx") +
            T(22, 30, "Dashboard", "b") +
            ["R", "E", "D"]
              .map(
                (t, i) =>
                  R(22 + i * 58, 40, 50, 32, "fs") +
                  T(28 + i * 58, 54, t, "s2b") +
                  Ln(26 + i * 58, 66, 68 + i * 58, i === 1 ? 50 : 62, i === 1 ? "lr" : "lk"),
              )
              .join(""),
        ) +
          N(
            2,
            R(204, 10, 186, 74, "bx") +
              T(216, 30, "Log", "b") +
              T(216, 52, "req=a81f …", "m s") +
              T(216, 70, "req=a820 …", "m s"),
          ) +
          N(
            4,
            R(10, 94, 186, 74, "bx") +
              T(22, 114, "Dependency check", "b") +
              T(22, 136, "SELECT 1 ke database", "m s") +
              T(22, 156, "satu saja", "s"),
          ) +
          N(
            6,
            R(204, 94, 186, 74, "bx") +
              T(216, 114, "Alert", "b") +
              T(216, 136, "ke chat atau email", "s") +
              T(216, 156, "buka dashboard tiap hari", "s"),
          ),
      ),
    ],
  };

  /* ---------- 8. Batas satu mesin ---------- */
  {
    const G4 = [
      ["CPU", 100, 1],
      ["Memori", 55],
      ["Disk", 20],
      ["Koneksi", 50],
    ];
    I["single-machine-limits:0"] = {
      h: 178,
      alt: "Empat resource mesin terisi, CPU penuh lebih dulu",
      frames: [
        fr(
          "Satu mesin kehabisan satu resource lebih dulu daripada yang lain. Resource itu disebut bottleneck. Tinggi isian di gambar ini ilustrasi.",
          G4.map(([n, v, red], i) => {
            const x = 30 + i * 95,
              h = v;
            return (
              R(x, 30, 50, 100, "bx") +
              `<rect x="${x + 4}" y="${130 - h + 4}" width="42" height="${h - 8}" class="${red ? "fr" : "fk"}"><animate attributeName="height" values="${Math.max(0, h * 0.3 - 8)};${h - 8};${h - 8}" keyTimes="0;.7;1" dur="5s" repeatCount="indefinite"/><animate attributeName="y" values="${130 - h * 0.3 + 4};${130 - h + 4};${130 - h + 4}" keyTimes="0;.7;1" dur="5s" repeatCount="indefinite"/></rect>` +
              T(x + 25, 150, n, "b", "middle")
            );
          }).join("") + T(55, 170, "penuh lebih dulu", "s tr", "middle"),
        ),
      ],
    };
  }
  {
    let pts = [],
      sum = 0;
    for (let i = 0; i < 60; i++) {
      const spike = [12, 13, 31, 32, 33, 48].includes(i);
      const v = spike ? 100 : 77.8 + 3 * Math.sin(i * 0.9) + 2 * Math.sin(i * 2.3);
      pts.push(v);
      sum += v;
    }
    const X = (i) => 30 + (i / 59) * 360,
      Y = (v) => 150 - ((v - 40) / 60) * 120;
    const line = "M" + pts.map((v, i) => `${r1(X(i))} ${r1(Y(v))}`).join("L");
    const rows = [
      ["CPU", "97%", "antrean panjang", 1],
      ["Memori", "–", "tanpa swapping"],
      ["Disk", "15%", "–"],
      ["Koneksi", "5 dari 9", "tidak ada yang menunggu"],
    ];
    I["single-machine-limits:1"] = {
      h: 196,
      alt: "USE method untuk empat resource toko, CPU menjadi bottleneck",
      frames: [
        fr(
          "USE method mengajukan tiga pertanyaan untuk setiap resource: seberapa sibuk, apakah ada yang antre, dan berapa kali gagal.",
          [
            ["Utilization", "seberapa sibuk"],
            ["Saturation", "ada yang harus antre"],
            ["Errors", "berapa kali gagal"],
          ]
            .map(([a, b], i) => {
              const x = 10 + i * 132;
              const g =
                i === 0
                  ? R(x, 70, 110, 16, "ff") + G("gx", 2, R(x, 70, 72, 16, "fk"))
                  : i === 1
                    ? [0, 1, 2, 3, 4]
                        .map(
                          (j) =>
                            `<circle cx="${x + 8 + j * 16}" cy="78" r="6" class="${j ? "fk" : "fr"}"/>`,
                        )
                        .join("")
                    : xmark(x + 12, 78, 9);
              return N(i * 2, T(x, 28, a, "h") + T(x, 48, b, "s") + g);
            })
            .join("") +
            T(10, 130, "Langkahnya: daftar semua resource,", "s") +
            T(10, 148, "periksa tiap satu, catat yang mencurigakan.", "s"),
        ),
        fr(
          "Pukul 14.30: CPU 97% dengan antrean panjang. Resource lain rendah dan tanpa antrean, jadi bisa dicoret. Bottleneck-nya CPU.",
          T(10, 20, "Resource", "s") +
            T(120, 20, "Utilization", "s") +
            T(220, 20, "Saturation", "s") +
            rows
              .map(([a, b, c, hot], i) => {
                const y = 32 + i * 32;
                return N(
                  i,
                  (hot ? R(4, y, 392, 30, "fs") : "") +
                    Ln(4, y + 30, 396, y + 30, "lf") +
                    T(10, y + 20, a, "b") +
                    T(120, y + 20, b, hot ? "b tr" : "") +
                    T(220, y + 20, c, hot ? "b tr" : "s"),
                );
              })
              .join("") +
            N(5, T(10, 184, "Bottleneck: CPU", "b tr")),
        ),
        fr(
          "Rata-rata lima menit bisa menunjukkan CPU paling tinggi 80%, padahal CPU 100% selama beberapa detik. Periksa saturation, dan pakai rata-rata yang pendek.",
          T(10, 16, "CPU per 5 detik, lima menit", "b") +
            Ln(30, 150, 390, 150, "ln") +
            T(24, Y(100) + 4, "100%", "s", "end") +
            T(24, Y(40) + 4, "40%", "s", "end") +
            Ln(30, Y(100), 390, Y(100), "lf dash") +
            `<path d="${line}" pathLength="1" class="lk dr"/>` +
            N(
              6,
              pts
                .map((v, i) =>
                  v === 100 ? `<circle cx="${r1(X(i))}" cy="${r1(Y(v))}" r="4" class="fr"/>` : "",
                )
                .join(""),
            ) +
            N(
              8,
              Ln(30, Y(sum / 60), 390, Y(sum / 60), "lr dash") +
                T(
                  390,
                  Y(sum / 60) + 18,
                  `rata-rata 5 menit: ${Math.round(sum / 60)}%`,
                  "b tr",
                  "end",
                ),
            ) +
            T(30, 172, "titik merah: CPU 100%", "s"),
        ),
      ],
    };
  }
  {
    const U = 90;
    I["single-machine-limits:2"] = {
      h: 190,
      alt: "Beban promo dibandingkan dengan mesin 4 vCPU dan 16 vCPU, serta harga tiap ukuran",
      frames: [
        fr(
          "CPU sudah 97% dan antre, jadi beban sebenarnya lebih tinggi. Promo tiga kali lebih ramai berarti paling sedikit 291% dari kapasitas mesin 4 vCPU.",
          T(10, 18, "Mesin 4 vCPU sekarang", "b") +
            R(10, 28, U, 30, "bx") +
            G("gx", 0, R(10, 28, U * 0.97, 30, "fk")) +
            T(U + 18, 48, "97%", "b") +
            T(10, 90, "Promo 3 kali lebih ramai", "b") +
            G("gx", 3, R(10, 100, U, 30, "fk") + R(10 + U, 100, U * 1.91, 30, "fr")) +
            Ln(10 + U, 94, 10 + U, 136, "lk dash") +
            N(8, T(10 + U * 2.91 + 8, 120, "≥ 291%", "b tr")) +
            T(10 + U, 152, "batas mesin 4 vCPU", "s", "middle"),
        ),
        fr(
          "Mesin 16 vCPU punya empat kali kapasitas, jadi CPU di sana paling sedikit sekitar 73%, dan bisa lebih. Hitungan ini hanya untuk CPU. Resize mematikan toko beberapa menit.",
          T(10, 18, "Mesin 16 vCPU: empat kali kapasitas", "b") +
            R(10, 28, U * 4, 30, "bx") +
            G("gx", 0, R(10, 28, U * 2.91, 30, "fk")) +
            T(18, 48, "≥ 73%", "w b") +
            [1, 2, 3].map((k) => Ln(10 + U * k, 28, 10 + U * k, 58, "lf")).join("") +
            T(10, 76, "garis tipis: kapasitas satu mesin 4 vCPU", "s") +
            N(
              4,
              T(10, 116, "Resize: mesin mati beberapa menit", "b tr") +
                T(10, 136, "Memori, disk, dan jaringan dicek sendiri dengan USE.", "s"),
            ),
        ),
        fr(
          "Di keluarga m7i harga naik sebanding ukuran. Plafon tipe umum jauh di atas kebutuhan toko, jadi untuk toko ini vertical scaling cukup.",
          [
            ["m7i.xlarge · 4 vCPU", "≈ USD 147/bulan", 147],
            ["m7i.4xlarge · 16 vCPU", "≈ USD 589/bulan", 589],
            ["m8i.96xlarge · 384 vCPU", "≈ USD 14.800/bulan", 14800],
          ]
            .map(([a, b, p], i) => {
              const y = 22 + i * 46;
              return (
                N(i * 2, T(10, y, a, "b") + T(390, y, b, "s", "end")) +
                G(
                  "gx",
                  i * 2 + 1,
                  R(10, y + 8, Math.max(3, (p / 14800) * 380), 14, i === 2 ? "fr" : "fk"),
                )
              );
            })
            .join("") +
            T(10, 166, "Harga per November 2026, panjang batang sebanding harga.", "s") +
            T(10, 184, "Satu mesin besar tetap satu titik kegagalan.", "s"),
        ),
      ],
    };
  }
  return I;
})();
