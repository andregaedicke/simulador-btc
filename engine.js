// Motor de cálculo: indicadores, teste no histórico e carteira simulada. Sem acesso à tela.
(function (root) {
  const ema = (x, n) => { const k = 2 / (n + 1), o = []; let e = x[0]; x.forEach((v, i) => { e = i ? v * k + e * (1 - k) : v; o.push(i < n - 1 ? null : e); }); return o; };

  // RSI e ATR com a suavização de Wilder
  function rsi(c, n) {
    const o = Array(c.length).fill(null); let g = 0, l = 0;
    for (let i = 1; i < c.length; i++) {
      const d = c[i] - c[i - 1], u = Math.max(d, 0), w = Math.max(-d, 0);
      if (i <= n) { g += u / n; l += w / n; } else { g = (g * (n - 1) + u) / n; l = (l * (n - 1) + w) / n; }
      if (i >= n) o[i] = g + l === 0 ? 50 : 100 * g / (g + l);
    }
    return o;
  }
  function atr(k, n) {
    const o = Array(k.length).fill(null); let a = 0;
    for (let i = 1; i < k.length; i++) {
      const p = k[i - 1].c, tr = Math.max(k[i].h - k[i].l, Math.abs(k[i].h - p), Math.abs(k[i].l - p));
      a = i <= n ? a + tr / n : (a * (n - 1) + tr) / n;
      if (i >= n) o[i] = a;
    }
    return o;
  }

  const DEF = { tipo: 'cruzamento', tf: '1d', lado: 'compra', rapida: 12, lenta: 50, rsiN: 14, rsiBaixo: 30, rsiAlto: 60, entradaN: 20, saidaN: 10, filtro: false, stop: 8, alvo: 0, risco: 2, custo: 0.15 };
  const LIM = { rapida: [2, 100], lenta: [5, 200], rsiN: [2, 50], rsiBaixo: [5, 50], rsiAlto: [50, 95], entradaN: [5, 200], saidaN: [2, 100], stop: [0, 50], alvo: [0, 500], risco: [0.1, 100], custo: [0, 2] };
  const INT = ['rapida', 'lenta', 'rsiN', 'entradaN', 'saidaN'];

  // Aceita só opções conhecidas: a resposta da IA nunca vira código
  function normaliza(x) {
    const o = { ...DEF }; x = x && typeof x === 'object' ? x : {};
    if (['cruzamento', 'rsi', 'rompimento'].includes(x.tipo)) o.tipo = x.tipo;
    if (['1d', '4h', '1h', '15m', '5m'].includes(x.tf)) o.tf = x.tf;
    if (['compra', 'ambos'].includes(x.lado)) o.lado = x.lado;
    o.filtro = x.filtro === true;
    for (const k in LIM) {
      const v = Number(x[k]);
      if (x[k] === '' || x[k] == null || !Number.isFinite(v)) continue;
      o[k] = Math.min(LIM[k][1], Math.max(LIM[k][0], INT.includes(k) ? Math.round(v) : v));
    }
    if (o.lenta <= o.rapida) o.lenta = Math.min(200, o.rapida + 1);
    return o;
  }

  function sinais(k, s) {
    const c = k.map(x => x.c), n = k.length, out = Array.from({ length: n }, () => ({ e: 0, sl: false, ss: false }));
    const f = s.tipo === 'cruzamento' ? ema(c, s.rapida) : null, l = f && ema(c, s.lenta);
    const r = s.tipo === 'rsi' ? rsi(c, s.rsiN) : null, m = s.filtro ? ema(c, 200) : null;
    const ext = (i, q, key, fn) => { if (i < q) return null; let v = k[i - q][key]; for (let j = i - q + 1; j < i; j++) v = fn(v, k[j][key]); return v; };
    for (let i = 1; i < n; i++) {
      let e = 0, sl = false, ss = false;
      if (f) {
        if (l[i - 1] == null) continue;
        const up = f[i] > l[i], was = f[i - 1] > l[i - 1];
        if (up && !was) e = 1; if (!up && was) e = -1;
        sl = !up; ss = up;
      } else if (r) {
        if (r[i - 1] == null) continue;
        if (r[i - 1] < s.rsiBaixo && r[i] >= s.rsiBaixo) e = 1;
        if (r[i - 1] > 100 - s.rsiBaixo && r[i] <= 100 - s.rsiBaixo) e = -1;
        sl = r[i] >= s.rsiAlto; ss = r[i] <= 100 - s.rsiAlto;
      } else {
        const H = ext(i, s.entradaN, 'h', Math.max), L = ext(i, s.entradaN, 'l', Math.min), h = ext(i, s.saidaN, 'h', Math.max), w = ext(i, s.saidaN, 'l', Math.min);
        if (H != null && c[i] > H) e = 1; if (L != null && c[i] < L) e = -1;
        sl = w != null && c[i] < w; ss = h != null && c[i] > h;
      }
      if (m && e && (m[i] == null || (e > 0 ? c[i] <= m[i] : c[i] >= m[i]))) e = 0;
      if (e < 0 && s.lado !== 'ambos') e = 0;
      out[i] = { e, sl, ss };
    }
    return out;
  }

  // Saída dentro do candle. Se stop e alvo cabem no mesmo candle, vale o stop (hipótese pior).
  function saida(p, k) {
    const d = p.dir;
    if (p.stop != null && d * (k.o - p.stop) <= 0) return { px: k.o, por: 'stop' };
    if (p.alvo != null && d * (k.o - p.alvo) >= 0) return { px: k.o, por: 'alvo' };
    if (p.stop != null && (d > 0 ? k.l <= p.stop : k.h >= p.stop)) return { px: p.stop, por: 'stop' };
    if (p.alvo != null && (d > 0 ? k.h >= p.alvo : k.l <= p.alvo)) return { px: p.alvo, por: 'alvo' };
    return null;
  }
  // risco e custo em %. Sem alavancagem: a posição nunca passa do saldo.
  function abre(cash, dir, px, stop, alvo, risco, custo, t) {
    const dist = stop != null ? Math.abs(px - stop) / px : 0;
    const not = Math.min(cash / (1 + custo / 100), dist > 0 ? cash * risco / 100 / dist : Infinity);
    const taxa = not * custo / 100;
    return { cash: cash - taxa, pos: { dir, qty: not / px, px, stop: stop ?? null, alvo: alvo ?? null, t, taxa } };
  }
  function fecha(cash, p, px, custo, t, por) {
    const taxa = p.qty * px * custo / 100, bruto = p.dir * p.qty * (px - p.px);
    return { cash: cash + bruto - taxa, op: { dir: p.dir, t0: p.t, t1: t, px0: p.px, px1: px, lucro: bruto - taxa - p.taxa, por } };
  }
  const valor = (cash, p, px) => p ? cash + p.dir * p.qty * (px - p.px) : cash;

  // Sinal no fechamento, execução na abertura seguinte
  function testa(k, cfg, i0 = 0, i1 = k.length - 1, ini = 10000) {
    const s = normaliza(cfg), sg = sinais(k, s), ops = [], curva = [{ t: k[i0].t, v: ini }];
    let cash = ini, p = null, pico = ini, dd = 0, dentro = 0;
    const fim = (px, t, por) => { const r = fecha(cash, p, px, s.custo, t, por); cash = r.cash; ops.push(r.op); p = null; };
    for (let i = i0 + 1; i <= i1; i++) {
      const b = k[i], a = sg[i - 1];
      if (p && (p.dir > 0 ? a.sl || a.e < 0 : a.ss || a.e > 0)) fim(b.o, b.t, 'sinal');
      if (!p && a.e && cash > 0) {
        const r = abre(cash, a.e, b.o, s.stop ? b.o * (1 - a.e * s.stop / 100) : null, s.alvo ? b.o * (1 + a.e * s.alvo / 100) : null, s.risco, s.custo, b.t);
        cash = r.cash; p = r.pos;
      }
      if (p) { dentro++; const x = saida(p, b); if (x) fim(x.px, b.t, x.por); }
      if (i === i1 && p) fim(b.c, b.t, 'fim do período');
      const v = valor(cash, p, b.c); pico = Math.max(pico, v); dd = Math.max(dd, 1 - v / pico);
      curva.push({ t: b.t, v });
    }
    let hp = 0, hdd = 0; const base = k[i0].c;
    for (let i = i0; i <= i1; i++) { hp = Math.max(hp, k[i].c); hdd = Math.max(hdd, 1 - k[i].c / hp); }
    const g = ops.filter(o => o.lucro > 0), G = g.reduce((a, o) => a + o.lucro, 0), P = -ops.filter(o => o.lucro <= 0).reduce((a, o) => a + o.lucro, 0);
    return { cfg: s, ops, curva, ret: (cash / ini - 1) * 100, dd: dd * 100, n: ops.length, acerto: ops.length ? g.length / ops.length * 100 : null, fator: P ? G / P : null, tempo: dentro / Math.max(1, i1 - i0) * 100, hold: (k[i1].c / base - 1) * 100, holdDD: hdd * 100, base };
  }

  // Média simples; no RSI usa 14, o padrão do TradingView
  const sma = (x, n) => { let s = 0, q = 0; return x.map((v, i) => { if (v == null) return null; s += v; q++; if (q > n) s -= x[i - n]; return q >= n ? s / n : null; }); };
  // Junta candles menores em candles de s segundos; o último só entra se estiver completo
  function junta(k, s) {
    const o = [], p = k.length > 1 ? k[1].t - k[0].t : s;
    for (const b of k) {
      const t = b.t - b.t % s, u = o.at(-1);
      if (u && u.t === t) { u.h = Math.max(u.h, b.h); u.l = Math.min(u.l, b.l); u.c = b.c; u.v += b.v; } else o.push({ ...b, t });
    }
    if (o.length && k.at(-1).t + p < o.at(-1).t + s) o.pop();
    return o;
  }
  // Candles de 1 semana, de segunda a domingo (UTC), a partir dos diários. A primeira semana incompleta sai
  function semana(k) {
    const S = 604800, o = [];
    for (const b of k) {
      const t = b.t - (b.t - 345600) % S, x = o.at(-1);
      if (x && x.t === t) { x.h = Math.max(x.h, b.h); x.l = Math.min(x.l, b.l); x.c = b.c; x.v += b.v; }
      else if (x || t === b.t) o.push({ t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v });
    }
    return o;
  }
  // Chance de o candle aberto (o último de k) fechar acima da abertura. falta = parte do tempo que resta, de 0 a 1.
  // Só usa a distância até a abertura, o tempo que falta e a oscilação dos últimos N candles fechados
  function aberto(k, falta, N = 50) {
    const u = k.at(-1), n = k.length; if (n < N + 2 || !(falta > 0)) return null;
    let q = 0; for (let i = n - 1 - N; i < n - 1; i++) q += Math.log(k[i].c / k[i - 1].c) ** 2;
    const z = Math.log(u.c / u.o) / (Math.sqrt(q / N * Math.min(1, falta)) || 1e-9), t = 1 / (1 + .2316419 * Math.abs(z));
    const r = .3989423 * Math.exp(-z * z / 2) * t * (.3193815 + t * (-.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    return z > 0 ? 1 - r : r;
  }
  // Completa o histórico k (candles de s segundos) com os de 5 minutos mais novos, até o instante em.
  // O último candle leva a = 1 quando ainda está aberto
  function emenda(k, m5, s, em) {
    const u = k.at(-1).t, o = [];
    for (const b of m5) {
      const t = b.t - b.t % s; if (t <= u) continue;
      const x = o.at(-1);
      if (x && x.t === t) { x.h = Math.max(x.h, b.h); x.l = Math.min(x.l, b.l); x.c = b.c; x.v += b.v; }
      else { if (b.t !== t || t !== (x ? x.t : u) + s) break; o.push({ ...b, t }); }
    }
    if (o.length && o.at(-1).t + s > em) o.at(-1).a = 1;
    return k.concat(o);
  }
  // Junta ao histórico k os candles ao vivo (outra corretora) de s segundos, lidos no instante em.
  // guardados = candles ao vivo de leituras anteriores, com o volume já ajustado.
  // O volume é multiplicado pela razão entre as duas corretoras nos candles em comum.
  // Devolve k: candles; falta: quantos candles faltam no meio; guarda: o que guardar; f: razão usada
  function aoVivo(k, novos, guardados, s, em, f) {
    const base = k.at(-1).a ? k.slice(0, -1) : k.slice(), u = base.at(-1).t, m = new Map(base.slice(-60).map(b => [b.t, b]));
    let x = 0, y = 0; for (const b of novos) { const q = m.get(b.t); if (q && b.t + s <= em) { x += q.v; y += b.v; } }
    if (y > 0 && x > 0) f = x / y;
    const j = new Map(guardados.filter(b => b.t > u).map(b => [b.t, b]));
    for (const b of novos) if (b.t > u && b.t % s === 0 && b.t <= em) j.set(b.t, { ...b, v: b.v * f });
    const o = [...j.values()].sort((a, b) => a.t - b.t); let falta = 0, ant = u;
    for (const b of o) { falta += (b.t - ant) / s - 1; ant = b.t; }
    const guarda = o.filter(b => b.t + s <= em).slice(-400);
    if (o.length && o.at(-1).t + s > em) o[o.length - 1] = { ...o.at(-1), a: 1 };
    return { k: base.concat(o), falta, guarda, f };
  }
  // Suportes e resistências: preços em que o gráfico virou pelo menos 3 vezes nos últimos 500 candles.
  // Virada = topo ou fundo com 5 candles de cada lado; viradas a até meia oscilação média contam como o mesmo nível
  function niveis(k0, max = 3) {
    const k = k0.slice(-500), N = 5, n = k.length; if (n < 50) return [];
    let am = 0; for (let i = 1; i < n; i++) am += Math.max(k[i].h - k[i].l, Math.abs(k[i].h - k[i - 1].c), Math.abs(k[i].l - k[i - 1].c)) / (n - 1);
    let pv = [];
    for (let i = N; i < n - N; i++) {
      let a = true, b = true;
      for (let j = i - N; j <= i + N; j++) if (j !== i) { if (k[j].h >= k[i].h) a = false; if (k[j].l <= k[i].l) b = false; }
      if (a) pv.push({ p: k[i].h, i }); if (b) pv.push({ p: k[i].l, i });
    }
    const out = [], tol = am / 2;
    while (pv.length) {
      let best = null;
      for (const c of pv) { const g = pv.filter(q => Math.abs(q.p - c.p) <= tol), u = Math.max(...g.map(q => q.i)); if (!best || g.length > best.g.length || (g.length === best.g.length && u > best.u)) best = { g, u }; }
      if (best.g.length < 3) break;
      const p = best.g.reduce((s, q) => s + q.p, 0) / best.g.length;
      if (!out.some(q => Math.abs(q.p - p) < 1.5 * am)) out.push({ p, n: best.g.length });
      pv = pv.filter(q => !best.g.includes(q));
    }
    const c = k[n - 1].c, perto = l => l.sort((x, y) => Math.abs(x.p - c) - Math.abs(y.p - c)).slice(0, max);
    return [...perto(out.filter(q => q.p > c)).map(q => ({ ...q, d: -1 })), ...perto(out.filter(q => q.p <= c)).map(q => ({ ...q, d: 1 }))];
  }
  // Engolfo: o corpo cobre todo o corpo do candle anterior, de cor oposta (folga de 5% na abertura).
  // 1 = alta, -1 = baixa; 2 = fechou também além do pavio do anterior;
  // 3 = muito forte: além disso, corpo e volume de pelo menos 1,5 vez a média dos 20 candles anteriores
  function engolfo(k) {
    return k.map((q, i) => {
      const p = k[i - 1]; if (!p) return 0;
      const d = Math.sign(q.c - q.o), b = Math.abs(p.c - p.o);
      if (!d || Math.sign(p.c - p.o) !== -d || d * (q.o - p.c) > .05 * b || d * (q.c - p.o) <= 0) return 0;
      if (!(d > 0 ? q.c > p.h : q.c < p.l)) return d;
      if (i < 20) return 2 * d;
      let mb = 0, mv = 0; for (let j = i - 20; j < i; j++) { mb += Math.abs(k[j].c - k[j].o) / 20; mv += k[j].v / 20; }
      return d * (Math.abs(q.c - q.o) >= 1.5 * mb && q.v >= 1.5 * mv ? 3 : 2);
    });
  }
  // Divergência do RSI: compara os dois últimos fundos (ou topos) do RSI, com 5 candles de cada lado e no máximo 60 entre eles.
  // Só existe a partir do candle c, 5 depois do segundo ponto
  function diverg(k) {
    const N = 5, r = rsi(k.map(b => b.c), 14), out = [];
    for (const d of [1, -1]) { // 1 = fundos, divergência de alta; -1 = topos, de baixa
      const px = i => d > 0 ? k[i].l : k[i].h; let a = null;
      for (let i = N; i < k.length - N; i++) {
        if (r[i - N] == null) continue;
        let piv = true; for (let j = i - N; j <= i + N && piv; j++) if (j !== i && d * (r[j] - r[i]) <= 0) piv = false;
        if (!piv) continue;
        if (a != null && i - a <= 60 && d * (px(i) - px(a)) < 0 && d * (r[i] - r[a]) > 0) out.push({ d, a, b: i, c: i + N, ra: r[a], rb: r[i], pa: px(a), pb: px(i) });
        a = i;
      }
    }
    return out.sort((x, y) => x.c - y.c || y.d - x.d);
  }
  // TD 9: fechamentos seguidos acima (+) ou abaixo (-) do fechamento de 4 candles antes
  function td(k) {
    const o = Array(k.length).fill(0);
    for (let i = 4; i < k.length; i++) { const d = Math.sign(k[i].c - k[i - 4].c); o[i] = d && d === Math.sign(o[i - 1]) ? o[i - 1] + d : d; }
    return o;
  }
  // Squeeze: Bandas de Bollinger (20, 2) dentro do Canal de Keltner (20, 1.5).
  // lig = comprimido; sol = 1 ou -1 no candle em que solta, pelo sinal do impulso (regressão linear de 20)
  function squeeze(k) {
    const N = 20, n = k.length, lig = Array(n).fill(null), sol = Array(n).fill(0), d = Array(n).fill(null);
    for (let i = N; i < n; i++) {
      let s = 0, q = 0, tr = 0, H = -Infinity, L = Infinity;
      for (let j = i - N + 1; j <= i; j++) { const b = k[j], p = k[j - 1].c; s += b.c; tr += Math.max(b.h - b.l, Math.abs(b.h - p), Math.abs(b.l - p)); H = Math.max(H, b.h); L = Math.min(L, b.l); }
      const m = s / N; for (let j = i - N + 1; j <= i; j++) q += (k[j].c - m) ** 2;
      lig[i] = 2 * Math.sqrt(q / N) < 1.5 * tr / N; d[i] = k[i].c - ((H + L) / 2 + m) / 2;
      if (lig[i - 1] && !lig[i] && i >= 2 * N) {
        let sy = 0, sxy = 0; for (let j = 0; j < N; j++) { const y = d[i - N + 1 + j]; sy += y; sxy += j * y; }
        const mx = (N - 1) / 2, b = (sxy - mx * sy) / (N * (N * N - 1) / 12); sol[i] = sy / N + b * mx > 0 ? 1 : -1;
      }
    }
    return { lig, sol };
  }
  // Cruzamentos de a sobre b: 1 no candle em que passa para cima, -1 para baixo
  const cruza = (a, b) => { let u = 0; return a.map((v, i) => { if (v == null || b[i] == null) return 0; const s = Math.sign(v - b[i]); if (!s) return 0; const o = u && s !== u ? s : 0; u = s; return o; }); };
  // Três sinais de tendência no último candle: d = 1 positivo, -1 negativo, 0 igual
  function slots(tudo) {
    const k = tudo.slice(-1500), i = k.length - 1, c = k.map(x => x.c), e1 = ema(c, 12), e2 = ema(c, 50), q = macd(c), r = rsi(c, 14), m = sma(r, 14);
    const lado = (x, y, j) => x[j] == null || y[j] == null ? null : Math.sign(x[j] - y[j]);
    // h: há quantos candles o sinal virou para o lado atual (0 = no último candle)
    return [['EMA', 'EMA 12', 'EMA 50', e1, e2], ['MACD', 'linha verde', 'linha vermelha', q.m, q.s], ['RSI', 'RSI', 'média amarela', r, m]].map(([n, a, b, x, y]) => { const d = lado(x, y, i); let h = 0; while (h < i && lado(x, y, i - h - 1) === d) h++; return { n, a, b, x: x[i], y: y[i], d, h }; });
  }
  // MACD 12/26/9
  function macd(c) {
    const a = ema(c, 12), b = ema(c, 26), m = c.map((_, i) => b[i] == null ? null : a[i] - b[i]), z = ema(m.map(v => v ?? 0), 9);
    const s = z.map((v, i) => i < 34 ? null : v);
    return { m, s, h: m.map((v, i) => s[i] == null ? null : v - s[i]) };
  }
  // Chance de o próximo candle de 15 min fechar em alta. Regressão logística ajustada em 2024 e 2025;
  // em 2026, que ficou fora do ajuste, acertou 52,1% de 34.003 candles e 55,3% quando a chance foi de 54% ou mais.
  // Candles de 1 minuto quando só chegam poucos: os que faltam antes são estimados pelos fechamentos de 5 minutos (e:1).
  // Servem só para dar o ponto de partida das médias, do RSI e do MACD; não são desenhados e não têm volume
  function minuto(k5, novos, guardados, em) {
    const re = new Map([...guardados, ...novos].filter(b => b.t <= em && b.t % 60 === 0).sort((a, b) => a.t - b.t).map(b => [b.t, b]));
    const pt = new Map(k5.slice(-280).filter(b => !b.a).map(b => [b.t + 240, b.c])); for (const b of re.values()) pt.set(b.t, b.c);
    const p = [...pt].sort((a, b) => a[0] - b[0]), fim = Math.max(...re.keys()), o = []; let c = p[0][1];
    for (let i = 1; i < p.length && p[i][0] <= fim; i++) for (let t = p[i - 1][0] + 60; t <= p[i][0]; t += 60) {
      const r = re.get(t), n = r ? r.c : p[i - 1][1] + (p[i][1] - p[i - 1][1]) * (t - p[i - 1][0]) / (p[i][0] - p[i - 1][0]);
      o.push(r ? { ...r } : { t, o: c, h: Math.max(c, n), l: Math.min(c, n), c: n, v: NaN, e: 1 }); c = n;
    }
    if (o.at(-1).t + 60 > em) o.at(-1).a = 1;
    return { k: o.slice(-1500), guarda: [...re.values()].filter(b => b.t + 60 <= em).slice(-400) };
  }
  // Um ajuste por tempo. ac = % de acerto em candles que o ajuste não viu; diário e semana não mostraram vantagem
  const PROX = {
    '1m': { ac: 51.3, w: [-0.036114, 0.096389, -0.216284, -0.038988, 0.025999, 0.098292, -0.027219] },
    '5m': { ac: 51.7, w: [-0.034832, -0.040416, -0.063832, 0.014809, -0.048953, 0.055518, -0.005514] },
    '15m': { ac: 52.1, w: [-0.020351, -0.032395, -0.230634, 0.04632, -0.113149, 0.193392, 0.008609] },
    '1h': { ac: 52, w: [0.050405, -0.070856, -0.138261, 0.088587, -0.064198, -0.021964, 0.034399] },
    '4h': { ac: 52.1, w: [0.062097, -0.097721, -0.11776, 0.120019, -0.112182, 0.031063, 0.068378] },
    '1d': { ac: 50.9 }, '1s': { ac: 47.6 }
  };
  function proximo(tudo, tf = '15m') {
    const PESOS = PROX[tf].w; if (!PESOS) return .5;
    const k = tudo.slice(-1500), i = k.length - 1; if (i < 200) return null;
    const c = k.map(x => x.c), a = atr(k, 14)[i], e12 = ema(c, 12)[i], e50 = ema(c, 50)[i], q = macd(c);
    if (!a) return null;
    const x = [(e12 - e50) / a, (c[i] - e12) / a, (rsi(c, 14)[i] - 50) / 15, q.h[i] / a * 3, (q.h[i] - q.h[i - 1]) / a * 5, q.m[i] / a];
    return 1 / (1 + Math.exp(-x.reduce((s, v, j) => s + v * PESOS[j], PESOS[6])));
  }

  function leitura(k) {
    const c = k.map(x => x.c), i = k.length - 1, e12 = ema(c, 12)[i], e50 = ema(c, 50)[i], a = atr(k, 14)[i], r = rsi(c, 14)[i], w = k.slice(-20);
    const q = macd(c), res = Math.max(...w.map(x => x.h)), sup = Math.min(...w.map(x => x.l)), px = c[i];
    const tend = px > e12 && e12 > e50 ? 'alta' : px < e12 && e12 < e50 ? 'baixa' : 'indefinida';
    return { t: k[i].t, px, e12, e50, atr: a, rsi: r, rsiMedia: sma(rsi(c, 14), 14)[i], macd: q.m[i], macdSinal: q.s[i], macdHist: q.h[i], res, sup, tend, compra: { entrada: res, stop: res - 1.5 * a, alvo: res + 3 * a }, venda: { entrada: sup, stop: sup + 1.5 * a, alvo: sup - 3 * a } };
  }
  const csv = txt => txt.trim().split('\n').slice(1).map(l => { const [t, o, h, w, c, v] = l.split(',').map(Number); return { t, o, h, l: w, c, v }; });

  const M = { ema, rsi, atr, sma, squeeze, td, diverg, engolfo, junta, semana, aberto, minuto, emenda, aoVivo, niveis, cruza, slots, macd, proximo, PROX, normaliza, sinais, saida, abre, fecha, valor, testa, leitura, csv, DEF, LIM };
  if (typeof module !== 'undefined') module.exports = M; else root.Motor = M;
})(this);
