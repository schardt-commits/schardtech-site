/* ============================================================
   precos.js — "Preços ao Vivo" (tabela estilo CoinGecko)
   ------------------------------------------------------------
   Lista todos os projetores disponíveis numa tabela ordenável.
   Colunas de variação clicáveis → reordenam por quem caiu mais
   (ou subiu mais) na janela. Link afiliado + cupom na lateral.

   100% front-end. Consome dados que o pipeline diário JÁ gera:
     - PROJETORES_DATA + prices.json  (via prices-overlay.js)
     - data/prices-history.json       (histórico p/ variação+sparkline)

   ⚙️  JANELAS: editar APENAS o array WINDOWS abaixo controla TUDO
       (botões, cabeçalhos da tabela, chips do mobile e o cálculo).
       20d virou 30d em 14/07/2026 (Fase E) — o histórico passou de
       30 dias completos. Espelhar mudança no prerender_precos.py.

   30/12/2026: abre em 7 dias (WIN_PADRAO), ordena também pelo menor preço,
   faixa de preço ao lado da busca, condição do preço embaixo dele e busca
   pelas regras comuns (UI2). As linhas que já vêm prontas no HTML entram na
   conta desde o começo: com a internet lenta, ou com o arquivo de preço fora
   do ar, a tabela não se apaga mais. O test_precos_tabela.py confere que o
   HTML gravado e o que este arquivo desenha são iguais.
   31/12/2026: brilho embaixo do nome, e quem abre um projetor e volta acha a
   lista como deixou.

   Fase E (14/07/2026, junto com o chrome v2 do precos.html):
     - sparkline novo: menor preço POR DIA (sem o zigue-zague das
       4 checagens/dia), janela 30d, curva suave, gradiente, cores
       v2; série estável centralizada (antes colava no rodapé)
     - FLIP no re-sort: trocar janela DESLIZA as linhas (data-k)
     - cascata de entrada (body.pt-anim + .pt-in; busca digitada
       não re-anima; prefers-reduced-motion respeitado)
     - estado vazio da busca
   ============================================================ */
(function () {
  'use strict';

  // ⚙️ ÚNICO lugar pra mexer nas janelas (em dias).
  var WINDOWS = [1, 7, 30];
  var WIN_LABEL = { 1: '24h', 7: '7 dias', 20: '20 dias', 30: '30 dias' };
  // Como a tabela abre. Em 24h quase tudo aparecia "0,0%": no mês passado, 10 dias
  // tinham 5 quedas ou menos pra mostrar; em 7 dias, só 2.
  var WIN_PADRAO = 7;

  var MOTION_OK = !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // ---------- helpers de escape/format ----------
  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function safeUrl(u) {
    if (!u) return '';
    var t = String(u).trim();
    return /^https?:\/\//i.test(t) ? t : '';
  }
  function norm(s) { return String(s || '').trim().toLowerCase(); }
  function winLabel(n) { return WIN_LABEL[n] || (n + ' dias'); }

  // Regras comuns do site (ui-interacoes.js, carregado antes deste). O reserva cobre os
  // minutos em que o navegador ainda tem a versão antiga daquele arquivo guardada.
  var U = window.UI2 || {};
  var combina = U.combina || function (nome, q) { return norm(nome).indexOf(norm(q)) !== -1; };
  var chaveBusca = U.chaveBusca || norm;
  var condicaoPreco = U.condicaoPreco || function () { return {}; };
  var situacao = U.situacao || function () { return { tipo: '', frase: '' }; };
  function fmtBRL(v) {
    if (v == null || isNaN(v)) return '—';
    return 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function fmtPct(p) {
    return Math.abs(p).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
  }

  // "1.755 ANSI", do brilho_ansi do cadastro. Sem número a linha não aparece.
  // Espelhado em prerender_precos.py (ansi_txt).
  function ansiTxt(v) { return typeof v === 'number' && v > 0 ? Math.round(v).toLocaleString('pt-BR') + ' ANSI' : ''; }

  // Thumb do projetor = capa do vídeo do YouTube (não há foto local).
  function ytId(url) {
    if (!url) return '';
    var m = String(url).match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/)([A-Za-z0-9_-]{11})/);
    return m ? m[1] : '';
  }
  function thumbUrl(url) {
    var id = ytId(url);
    return id ? 'https://img.youtube.com/vi/' + id + '/mqdefault.jpg' : '';
  }

  // AliExpress e Mercado Livre são "no", Shopee e Amazon são "na" (NA_LOJA no prerender_precos.py)
  var NA_LOJA = {
    aliexpress: 'no AliExpress',
    shopee: 'na Shopee',
    mercado_livre: 'no Mercado Livre',
    ml: 'no Mercado Livre',
    amazon: 'na Amazon'
  };

  // ---------- variação a partir do histórico ----------
  // Mínimo de preço por dia: 'YYYY-MM-DD' -> menor preco do dia.
  function porDiaMins(pontos) {
    var m = {};
    for (var i = 0; i < pontos.length; i++) {
      var d = String(pontos[i].data).slice(0, 10);
      var p = pontos[i].preco;
      if (p == null) continue;
      if (m[d] == null || p < m[d]) m[d] = p;
    }
    return m;
  }
  function dateMinusDays(n) {
    var d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - n);
    var y = d.getFullYear();
    var mo = ('0' + (d.getMonth() + 1)).slice(-2);
    var da = ('0' + d.getDate()).slice(-2);
    return y + '-' + mo + '-' + da;
  }
  // Soma/subtrai dias de uma data 'YYYY-MM-DD' e devolve string ISO.
  function addDaysStr(dateStr, delta) {
    var p = String(dateStr).split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    d.setDate(d.getDate() + delta);
    var y = d.getFullYear(), mo = ('0' + (d.getMonth() + 1)).slice(-2), da = ('0' + d.getDate()).slice(-2);
    return y + '-' + mo + '-' + da;
  }

  // Variação = (menor preço do dia mais recente − MÉDIA dos menores preços
  // diários dos N dias ANTERIORES) ÷ essa média × 100.
  // Cada "menor do dia" (porDia) já é o mais barato entre TODAS as plataformas
  // (Ali/Shopee/ML) naquele dia. Pra N=1 a média de 1 dia = ontem → "hoje vs ontem".
  // Sem nenhum dia na janela (produto novo demais) → null → célula "—".
  function varNd(porDia, datasAsc, n) {
    if (!datasAsc.length) return null;
    var latest = datasAsc[datasAsc.length - 1];
    var hoje = porDia[latest];
    if (hoje == null) return null;
    var lo = addDaysStr(latest, -n);
    var soma = 0, cont = 0;
    for (var i = 0; i < datasAsc.length; i++) {
      var d = datasAsc[i];
      if (d >= lo && d < latest) { soma += porDia[d]; cont++; }  // dias anteriores na janela
    }
    if (!cont) return null;
    var media = soma / cont;
    if (media === 0) return null;
    return ((hoje - media) / media) * 100;
  }

  // ---------- sparkline v2 (Fase E; espelhado no prerender_precos.py) ----------
  // Menor preço POR DIA nos últimos 30 dias, curva Catmull-Rom suavizada,
  // gradiente sob a linha, cores do v2. Série estável fica no MEIO do svg.
  var sparkSeq = 0;
  function smoothPath(pts, h) {
    if (pts.length < 3) {
      var out = 'M' + pts[0][0] + ' ' + pts[0][1];
      for (var j = 1; j < pts.length; j++) out += 'L' + pts[j][0] + ' ' + pts[j][1];
      return out;
    }
    function cl(y) { return Math.max(1, Math.min(h - 1, y)); }
    var d = 'M' + pts[0][0] + ' ' + pts[0][1];
    for (var i = 0; i < pts.length - 1; i++) {
      var p0 = i > 0 ? pts[i - 1] : pts[i];
      var p1 = pts[i], p2 = pts[i + 1];
      var p3 = (i + 2 < pts.length) ? pts[i + 2] : p2;
      var c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = cl(p1[1] + (p2[1] - p0[1]) / 6);
      var c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = cl(p2[1] - (p3[1] - p1[1]) / 6);
      d += 'C' + c1x.toFixed(1) + ' ' + c1y.toFixed(1) + ',' + c2x.toFixed(1) + ' ' + c2y.toFixed(1) + ',' + p2[0] + ' ' + p2[1];
    }
    return d;
  }
  function sparkSvg(pontos) {
    if (!pontos || !pontos.length) return '';
    var porDia = porDiaMins(pontos);
    var dias = Object.keys(porDia).sort();
    var lim = dateMinusDays(30);
    var janela = dias.filter(function (d) { return d >= lim; });
    if (janela.length < 2) janela = dias;
    if (janela.length < 2) return '';
    var precos = janela.map(function (d) { return porDia[d]; });
    var min = Math.min.apply(null, precos), max = Math.max.apply(null, precos);
    var w = 100, h = 28, pad = 3, range = max - min;
    var pts = janela.map(function (d, i) {
      var x = (i / (janela.length - 1)) * (w - pad * 2) + pad;
      var y = range ? (h - pad - ((porDia[d] - min) / range) * (h - pad * 2)) : h / 2;
      return [Number(x.toFixed(1)), Number(y.toFixed(1))];
    });
    var queda = precos[precos.length - 1] <= precos[0];
    var cor = queda ? '#2FE08A' : '#FF9B7A';
    var gid = 'ptg' + (++sparkSeq);
    var line = smoothPath(pts, h);
    var first = pts[0], last = pts[pts.length - 1];
    var fill = line + 'L' + last[0] + ' ' + (h - 1) + 'L' + first[0] + ' ' + (h - 1) + 'Z';
    return '<svg class="pt-spark" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true">' +
      '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="' + cor + '" stop-opacity="0.28"/>' +
      '<stop offset="1" stop-color="' + cor + '" stop-opacity="0"/></linearGradient></defs>' +
      '<path class="sp-fill" d="' + fill + '" fill="url(#' + gid + ')"/>' +
      '<path class="sp-line" d="' + line + '" fill="none" stroke="' + cor + '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" pathLength="1"/>' +
      '<circle class="sp-dot" cx="' + last[0] + '" cy="' + last[1] + '" r="2.5" fill="' + cor + '"/></svg>';
  }

  // ---------- montagem das linhas ----------
  function buildRows() {
    var data = window.PROJETORES_DATA || [];
    var hist = (window.PRICES_HISTORY && window.PRICES_HISTORY.modelos) || {};
    var histIdx = {};
    for (var k in hist) { if (hist.hasOwnProperty(k)) histIdx[norm(k)] = hist[k]; }

    var rows = [];
    for (var i = 0; i < data.length; i++) {
      var proj = data[i];
      if (proj.preco_atual == null) continue; // indisponível / zerado pelo overlay
      var key = norm(proj.marca) + '|' + norm(proj.modelo);
      var h = histIdx[key] || null;

      var v = {}, spark = '';
      WINDOWS.forEach(function (n) { v[n] = null; });
      v.preco = proj.preco_atual; // ordenar por preço = mais uma coluna
      if (h && h.pontos && h.pontos.length) {
        var porDia = porDiaMins(h.pontos);
        var datasAsc = Object.keys(porDia).sort();
        WINDOWS.forEach(function (n) { v[n] = varNd(porDia, datasAsc, n); });
        spark = sparkSvg(h.pontos);
      }

      var venc = proj.marketplace_vencedor || '';
      var mk = (proj.marketplaces || {})[venc] || {};
      var offerLink = safeUrl(mk.link);
      var offerLabel = NA_LOJA[venc] || 'na loja';
      var cond = condicaoPreco(proj);

      var r = {
        nome: (proj.marca + ' ' + proj.modelo).trim(),
        marca: proj.marca,
        modelo: proj.modelo,
        buscaKey: norm(proj.marca + ' ' + proj.modelo),
        slug: proj.slug || '',
        preLanc: proj.pre_lancamento === true,
        thumb: thumbUrl(proj.video_url),
        ansi: ansiTxt(proj.brilho_ansi),
        preco: proj.preco_atual,
        v: v, spark: spark,
        offerLink: offerLink, offerLabel: offerLabel,
        cond: cond.tipo || '', cupomLojaTira: cond.desconto || null,
        cupomLoja: String(cond.codigo || '').trim(), cupomPlat: String(cond.plataforma || '').trim(),
        cupomLojaVal: venc === 'aliexpress' ? (mk.cupom_validade || null) : null,
        cupomLojaMin: venc === 'aliexpress' ? (mk.cupom_minimo || null) : null,
        cupomPlatVal: venc === 'aliexpress' ? (mk.cupom_plataforma_validade || null) : null,
        cupomPlatMin: venc === 'aliexpress' ? (mk.cupom_plataforma_minimo || null) : null
      };
      r.hNome = nameCell(r);
      r.hCond = condCell(r);
      r.hOferta = offerCell(r);
      rows.push(r);
    }
    return rows;
  }

  // As linhas que já vieram prontas no HTML (prerender_precos.py). Valem até o preço do
  // dia chegar e, se ele não chegar, ficam. Antes a tabela se apagava e dizia "0
  // projetores"; e um toque em "30d" antes de o arquivo chegar fazia a mesma coisa.
  function linhasGravadas() {
    var out = [];
    function pct(el) {
      var s = el ? el.textContent : '';
      var n = parseFloat(s.replace(/[^0-9,]/g, '').replace(',', '.'));
      return isNaN(n) ? null : (s.indexOf('▼') !== -1 ? -n : n);
    }
    function html(el) { return el ? el.innerHTML : ''; }
    document.querySelectorAll('#ptBody tr[data-k]').forEach(function (tr) {
      var celPreco = tr.querySelector('.pt-c-price');
      var celNome = tr.querySelector('.pt-name-txt');
      var m = celPreco && celPreco.textContent.match(/([\d.]+),(\d\d)/);
      if (!m || !celNome) return;
      var nome = celNome.textContent, cond = tr.querySelector('.pt-cond');
      var spark = tr.querySelector('svg.pt-spark'), cels = tr.querySelectorAll('.pt-c-var'), v = {};
      WINDOWS.forEach(function (n, i) { v[n] = pct(cels[i]); });
      v.preco = Number(m[1].replace(/\./g, '') + '.' + m[2]);
      out.push({
        nome: nome, modelo: nome.split(' ').slice(1).join(' '), buscaKey: tr.getAttribute('data-k'),
        preco: v.preco, v: v, spark: spark ? spark.outerHTML : '',
        hNome: html(tr.querySelector('.pt-c-name')), hCond: cond ? cond.outerHTML : '',
        hOferta: html(tr.querySelector('.pt-c-offer'))
      });
    });
    return out;
  }

  // ---------- render de pedaços ----------
  function varCell(p) {
    if (p == null) return '<span class="pt-var pt-na">—</span>';
    if (p > -0.05 && p < 0.05) return '<span class="pt-var pt-flat">0,0%</span>';
    var cls = p < 0 ? 'pt-down' : 'pt-up';
    var arrow = p < 0 ? '▼' : '▲';
    return '<span class="pt-var ' + cls + '">' + arrow + ' ' + fmtPct(p) + '</span>';
  }
  function nameCell(r) {
    var img = r.thumb
      ? '<img class="pt-thumb" src="' + escHtml(r.thumb) + '" alt="" loading="lazy" width="64" height="36">'
      : '<span class="pt-thumb pt-thumb-ph">' + escHtml((r.marca || '?').slice(0, 1)) + '</span>';
    // Brilho e etiqueta fora da .pt-name-txt: o GA lê o textContent dela (prices-overlay.js).
    // Espelhado em prerender_precos.py (name_cell).
    var nome = '<span class="pt-name-txt">' + escHtml(r.nome) + '</span>';
    if (r.ansi) nome = '<span class="pt-name-col">' + nome + ' <span class="pt-ansi">' + r.ansi + '</span></span>';
    var inner = img + nome + (r.preLanc ? '<span class="pa-novo">vídeo em breve</span>' : '');
    if (r.slug) return '<a class="pt-name" href="projetor/' + escHtml(r.slug) + '.html">' + inner + '</a>';
    return '<span class="pt-name">' + inner + '</span>';
  }
  // Validade/mínimo do cupom (etapa 2.1) — espelhado em prerender_precos.py (cupom_meta_txt)
  function cupomMetaTxt(validade, minimo) {
    var partes = [];
    var hoje = false;
    if (validade && /^\d{4}-\d{2}-\d{2}$/.test(String(validade))) {
      var d = new Date();
      var hojeIso = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
      // só chega aqui cupom vivo (UI2.cupomVivo): o de ontem ainda vale até as 5 da manhã
      if (validade <= hojeIso) { partes.push('expira hoje'); hoje = true; }
      else partes.push('válido até ' + validade.slice(8, 10) + '/' + validade.slice(5, 7));
    }
    if (minimo && Number(minimo) > 0) partes.push('pedido mínimo R$ ' + Math.round(Number(minimo)).toLocaleString('pt-BR'));
    return { txt: partes.join(' · '), hoje: hoje };
  }

  // data-cod: clique copia o código (listener no boot) e o prices-overlay manda
  // gtag copy_coupon. Espelhado em prerender_precos.py (cupom_span).
  function cupomSpan(cod, plat, validade, minimo, tira) {
    var meta = cupomMetaTxt(validade, minimo);
    var base = plat ? 'Cupom da plataforma AliExpress' : 'Cupom da loja, já descontado no preço' +
      (tira ? ' (tira R$ ' + Math.round(tira).toLocaleString('pt-BR') + ')' : '');
    var title = base + (meta.txt ? ' · ' + meta.txt : '') + ' · clique para copiar';
    var cls = plat ? 'pt-coupon pt-coupon-plat' : 'pt-coupon';
    var hoje = meta.hoje ? ' <span class="pt-coupon-hoje">(expira hoje)</span>' : '';
    return '<span class="' + cls + '" title="' + escHtml(title) + '" data-cod="' + escHtml(cod) + '"' +
      ' role="button" tabindex="0">' + escHtml(cod) + '</span>' + hoje;
  }

  // A condição do preço, embaixo dele: o do AliExpress já vem com o cupom descontado e o
  // da Shopee é o do Pix. Substitui o código solto que ficava embaixo do botão.
  // Espelhado em prerender_precos.py (cond_cell).
  function condCell(r) {
    var plat = r.cupomPlat ? cupomSpan(r.cupomPlat, true, r.cupomPlatVal, r.cupomPlatMin) : '';
    var txt = '';
    if (r.cond === 'pix') txt = 'no Pix';
    else if (r.cond === 'cupom') {
      txt = 'com o cupom ' + cupomSpan(r.cupomLoja, false, r.cupomLojaVal, r.cupomLojaMin, r.cupomLojaTira) +
        (plat ? ' e o do AliExpress ' + plat : '');
    } else if (r.cond === 'cupom_ali') txt = 'com o cupom do AliExpress ' + plat;
    else if (r.cond === 'cupom_venceu') {
      var vale = r.cupomLoja ? cupomSpan(r.cupomLoja, false, r.cupomLojaVal, r.cupomLojaMin, r.cupomLojaTira) : plat;
      txt = vale ? 'um cupom venceu, pode estar mais caro. Ainda vale ' + vale : 'o cupom venceu, pode estar mais caro';
    }
    return txt ? '<div class="pt-cond">' + txt + '</div>' : '';
  }

  function offerCell(r) {
    if (!r.offerLink) return '<span class="pt-offer-btn pt-offer-off">Ver na loja</span>';
    return '<a class="pt-offer-btn" href="' + escHtml(r.offerLink) + '" target="_blank" rel="noopener sponsored">Ver ' + escHtml(r.offerLabel) + ' ↗</a>';
  }

  function renderTable(rows, win) {
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var vcols = WINDOWS.map(function (n) {
        return '<td class="pt-c-var' + (win === n ? ' pt-active' : '') + '">' + varCell(r.v[n]) + '</td>';
      }).join('');
      out.push(
        '<tr data-k="' + escHtml(r.buscaKey) + '">' +
        '<td class="pt-rank">' + (i + 1) + '</td>' +
        '<td class="pt-c-name">' + r.hNome + '</td>' +
        '<td class="pt-c-price' + (win === 'preco' ? ' pt-active' : '') + '">' + fmtBRL(r.preco) + r.hCond + '</td>' +
        vcols +
        '<td class="pt-c-spark">' + (r.spark || '<span class="pt-na">—</span>') + '</td>' +
        '<td class="pt-c-offer">' + r.hOferta + '</td>' +
        '</tr>'
      );
    }
    return out.join('');
  }

  function renderCards(rows, win) {
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var chips = WINDOWS.map(function (n) {
        return '<div class="pt-chip' + (win === n ? ' pt-active' : '') + '">' +
          '<span class="pt-chip-lbl">' + winLabel(n) + '</span>' + varCell(r.v[n]) + '</div>';
      }).join('');
      out.push(
        '<div class="pt-card" data-k="' + escHtml(r.buscaKey) + '">' +
        '<div class="pt-card-top">' +
        '<div class="pt-card-rank">' + (i + 1) + '</div>' +
        r.hNome +
        '</div>' +
        '<div class="pt-card-mid">' +
        '<div class="pt-card-price">' + fmtBRL(r.preco) + '</div>' +
        // id próprio: com o mesmo da tabela (escondida no celular) o degradê não aparecia
        r.spark.replace(/ptg/g, 'ptc') +
        '</div>' +
        r.hCond +
        '<div class="pt-chips">' + chips + '</div>' +
        '<div class="pt-card-offer">' + r.hOferta + '</div>' +
        '</div>'
      );
    }
    return out.join('');
  }

  // ---------- cabeçalhos gerados a partir de WINDOWS ----------
  function buildHeader() {
    // Segmented control
    var seg = document.getElementById('ptSeg');
    if (seg) {
      seg.innerHTML = WINDOWS.concat('preco').map(function (n) {
        return '<button type="button" data-win="' + n + '" aria-pressed="false">' +
          (n === 'preco' ? 'Menor preço' : winLabel(n)) + '<span class="pt-sort-ind"></span></button>';
      }).join('');
    }
    // Cabeçalho da tabela (desktop)
    var head = document.getElementById('ptHead');
    if (head) {
      var vth = ['preco'].concat(WINDOWS).map(function (n) {
        return '<th' + (n === 'preco' ? '' : ' class="pt-th-var"') + ' data-win="' + n + '" tabindex="0" role="button" aria-pressed="false">' +
          (n === 'preco' ? 'Preço' : winLabel(n)) + '<span class="pt-sort-ind"></span></th>';
      }).join('');
      head.innerHTML = '<tr>' +
        '<th class="pt-th-num">#</th>' +
        '<th>Projetor</th>' +
        vth +
        '<th>Últimos 30 dias</th>' +
        '<th class="pt-th-var">Oferta</th>' +
        '</tr>';
    }
  }

  // ---------- estado + ordenação ----------
  var ALL = [];
  var carregado = false; // true quando as linhas são as do preço do dia, não as gravadas
  // win: janela em dias ou 'preco'. dir: 'queda' = maior queda (ou menor preço) primeiro.
  // max: limite da listinha de faixa de preço, 0 = qualquer preço
  var state = { win: WIN_PADRAO, dir: 'queda', q: '', max: 0 };

  // Cascata de entrada (Fase E): --i vira delay no CSS; body.pt-anim liga o
  // conjunto (linhas + traço do sparkline). Busca digitada passa anim=false
  // pra não re-animar a cada tecla.
  function cascade(raiz, sel) {
    var els = raiz.querySelectorAll(sel);
    for (var i = 0; i < els.length; i++) {
      els[i].style.setProperty('--i', Math.min(i, 22));
      els[i].classList.add('pt-in');
    }
  }

  // FLIP (Fase E): posição antiga − nova = translateY inicial; soltando o
  // transform, a linha DESLIZA pro novo lugar. Linha sem posição antiga
  // (voltou do filtro / 1ª carga) entra por fade (.pt-in).
  function capturaPos(raiz, sel) {
    var m = {}, els = raiz.querySelectorAll(sel), n = 0;
    for (var i = 0; i < els.length; i++) {
      var k = els[i].getAttribute('data-k');
      if (k) { m[k] = els[i].getBoundingClientRect().top; n++; }
    }
    return n ? m : null;
  }
  function flipOuCascata(raiz, sel, oldPos) {
    var els = raiz.querySelectorAll(sel);
    if (!oldPos) { cascade(raiz, sel); return; }
    var moves = [];
    for (var i = 0; i < els.length; i++) {
      var el = els[i], k = el.getAttribute('data-k');
      if (k && oldPos[k] != null) {
        var delta = oldPos[k] - el.getBoundingClientRect().top;
        if (delta) { el.style.transform = 'translateY(' + delta + 'px)'; moves.push(el); }
      } else {
        el.style.setProperty('--i', 0);
        el.classList.add('pt-in');
      }
    }
    if (!moves.length) return;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        for (var j = 0; j < moves.length; j++) {
          moves[j].style.transition = 'transform 550ms cubic-bezier(0.22, 1, 0.36, 1)';
          moves[j].style.transform = '';
        }
        setTimeout(function () {
          for (var j = 0; j < moves.length; j++) { moves[j].style.transition = ''; }
        }, 620);
      });
    });
  }

  function applyView(anim) {
    var animar = MOTION_OK && anim !== false;
    document.body.classList.toggle('pt-anim', animar);

    var achados = ALL.filter(function (r) { return combina(r.nome, state.q); });
    var rows = state.max ? achados.filter(function (r) { return r.preco <= state.max; }) : achados;
    var win = state.win, dir = state.dir;
    rows.sort(function (a, b) {
      // nome inteiro igual ao digitado vem antes ("a 10" casa com 20 nomes)
      var ex = nomeInteiro(b) - nomeInteiro(a);
      if (ex) return ex;
      var pa = a.v[win], pb = b.v[win];
      var na = (pa == null), nb = (pb == null);
      if (na && nb) return a.buscaKey < b.buscaKey ? -1 : 1;
      if (na) return 1;   // "—" sempre no fim
      if (nb) return -1;
      if (pa === pb) return a.buscaKey < b.buscaKey ? -1 : 1;
      return dir === 'queda' ? (pa - pb) : (pb - pa);
    });

    var tbody = document.getElementById('ptBody');
    var cards = document.getElementById('ptCards');

    var fora = state.q ? foraDaTabela() : [];
    var linhaFora = elFora();
    if (linhaFora) {
      linhaFora.innerHTML = rows.length ? htmlFora(fora) : '';
      linhaFora.hidden = !linhaFora.innerHTML;
    }
    clearTimeout(espera);

    if (!rows.length) {
      var msg = htmlFora(fora);
      if (achados.length) {
        msg = 'Achei ' + achados.length + (achados.length > 1 ? ', todos' : ',') + ' acima de R$ ' + state.max.toLocaleString('pt-BR') + '.' +
          '<button type="button" class="pt-sem-limite">Ver em qualquer preço</button>' + (msg ? '<br>' + msg : '');
      } else if (!msg) {
        msg = 'Não achei esse. Tente só a marca ou só o modelo, ou <a href="projetores.html">veja todos os testados</a>.';
        if (carregado) espera = setTimeout(anotaVazio, 1500);
      }
      if (tbody) tbody.innerHTML = '<tr><td class="pt-vazio" colspan="' + (5 + WINDOWS.length) + '">' + msg + '</td></tr>';
      if (cards) cards.innerHTML = '<div class="pt-vazio">' + msg + '</div>';
    } else {
      var posT = animar && tbody ? capturaPos(tbody, 'tr[data-k]') : null;
      var posC = animar && cards ? capturaPos(cards, '.pt-card[data-k]') : null;
      if (tbody) { tbody.innerHTML = renderTable(rows, win); if (animar) flipOuCascata(tbody, 'tr', posT); }
      if (cards) { cards.innerHTML = renderCards(rows, win); if (animar) flipOuCascata(cards, '.pt-card', posC); }
    }

    var count = document.getElementById('ptCount');
    if (count) count.textContent = textoOrdem(rows.length);

    syncControls();
  }

  function nomeInteiro(r) {
    var q = chaveBusca(state.q);
    return q && (chaveBusca(r.modelo) === q || chaveBusca(r.nome) === q) ? 1 : 0;
  }

  // Diz em que ordem a lista está. O prerender grava a mesma frase (texto_ordem).
  function textoOrdem(total) {
    var s = total ? total + (total === 1 ? ' projetor' : ' projetores') : 'Nenhum à venda';
    if (state.max) s += ' até R$ ' + state.max.toLocaleString('pt-BR');
    if (!total && state.q) s += ' com esse nome';
    if (total < 2) return s;
    if (state.win === 'preco') {
      return s + (state.dir === 'queda' ? ', do mais barato pro mais caro' : ', do mais caro pro mais barato');
    }
    return s + ', quem mais ' + (state.dir === 'queda' ? 'caiu' : 'subiu') + ' em ' + winLabel(state.win) + ' primeiro';
  }

  // Quem a pessoa procurou e não está à venda. A tabela só tem quem tem preço, e procurar
  // um esgotado dizia "nenhum projetor", como se ele nunca tivesse sido testado.
  // Com o arquivo de preço fora do ar todo mundo fica sem preco_atual: quem tem linha na
  // tabela gravada está à venda e não entra aqui.
  function foraDaTabela() {
    var naTabela = {};
    ALL.forEach(function (r) { naTabela[r.buscaKey] = true; });
    return (window.PROJETORES_DATA || []).filter(function (p) {
      var nome = p.marca + ' ' + p.modelo;
      return p.preco_atual == null && p.slug && p.listar !== false && !naTabela[norm(nome)] && combina(nome, state.q);
    }).map(function (p) {
      return { nome: p.marca + ' ' + p.modelo, marca: p.marca, modelo: p.modelo, slug: p.slug, sit: situacao(p) };
    }).sort(function (a, b) { return nomeInteiro(b) - nomeInteiro(a); });
  }
  function htmlFora(lista) {
    if (!lista.length) return '';
    function link(p, nome) { return '<a href="projetor/' + escHtml(p.slug) + '.html">' + escHtml(nome) + '</a>'; }
    if (lista.length === 1) {
      var p = lista[0], f = p.sit.frase || '';
      f = f.charAt(0).toLowerCase() + f.slice(1);
      if (p.sit.tipo === 'sem_estoque') return link(p, p.nome) + ' está ' + f + '. A gente avisa quando aparecer.';
      return link(p, p.nome) + (f ? ': ' + f + '.' : ' está sem preço na tabela agora.');
    }
    // vários: um grupo por situação, e só o modelo quando é tudo da mesma marca
    var mesma = lista.every(function (x) { return x.marca === lista[0].marca; });
    var grupos = {}, ordem = [];
    lista.slice(0, 8).forEach(function (x) {
      var f = x.sit.frase || 'Sem preço na tabela agora';
      if (!grupos[f]) { grupos[f] = []; ordem.push(f); }
      grupos[f].push(link(x, mesma ? x.modelo : x.nome));
    });
    return ordem.map(function (f) { return f + ': ' + grupos[f].join(', ') + '.'; }).join(' ') +
      (lista.length > 8 ? ' E mais ' + (lista.length - 8) + '.' : '');
  }
  // precos.html gerado antes de 30/12/2026 não tem o lugar da frase: cria
  function elFora() {
    var el = document.getElementById('ptFora'), count = document.getElementById('ptCount');
    if (el || !count || !count.parentNode) return el;
    el = document.createElement('p');
    el.id = 'ptFora';
    el.className = 'pt-fora';
    count.parentNode.insertBefore(el, count.nextSibling);
    return el;
  }

  // O que procuraram e não existe aqui (30/12/2026). Só depois que a pessoa para de
  // digitar, uma vez por palavra, e nunca o que parece e-mail, telefone ou documento.
  var vazios = {}, espera = null;
  function anotaVazio() {
    var s = norm(state.q).replace(/\s+/g, ' ');
    if (s.length < 2 || s.length > 40 || vazios[s]) return;
    if (s.indexOf('@') !== -1 || /\d{6}/.test(s.replace(/[\s.,\-()\/+]/g, ''))) return;
    vazios[s] = true;
    if (typeof gtag === 'function') gtag('event', 'busca_sem_resultado', { termo: s, onde: 'precos' });
  }

  function winDe(el) {
    var w = el.getAttribute('data-win');
    return w === 'preco' ? w : parseInt(w, 10);
  }
  function syncControls() {
    document.querySelectorAll('[data-win]').forEach(function (el) {
      var w = winDe(el), botao = el.tagName === 'BUTTON';
      var active = (w === state.win);
      el.classList.toggle('pt-active', active);
      el.setAttribute('aria-pressed', active ? 'true' : 'false');
      var ind = el.querySelector('.pt-sort-ind');
      if (!ind) return;
      if (botao && w === 'preco') {
        // o botão de preço troca de nome em vez de ganhar seta
        el.firstChild.nodeValue = active && state.dir === 'alta' ? 'Maior preço' : 'Menor preço';
        ind.textContent = '';
        return;
      }
      // ▼ = maior queda primeiro; no preço, ▲ = do menor pro maior
      var seta = (state.dir === 'queda') === (w === 'preco') ? '▲' : '▼';
      // coluna inativa ganha "↕" apagado — sem isso ninguém descobre que ordena
      ind.textContent = active ? ' ' + seta : (botao ? '' : ' ↕');
    });
  }

  // Estilo do indicador de sort injetado via JS — mantido aqui (e não só no
  // template) pra cobrir o período em que o precos.html publicado ainda é o
  // chrome antigo; duplicar com o CSS do template é inofensivo.
  (function injectSortCss() {
    var st = document.createElement('style');
    st.textContent = '[data-win] .pt-sort-ind{font-size:0.85em}' +
      '[data-win]:not(.pt-active) .pt-sort-ind{opacity:0.45}' +
      '.pt-coupon[data-cod]{cursor:pointer}' +
      '.pt-coupon-hoje{color:rgba(255,155,122,0.95);font-weight:600}';
    if (!document.getElementById('ptFora')) { // página gerada antes de 30/12/2026
      st.textContent += '.pt-cond{font-family:var(--mono);font-size:12px;font-weight:400;color:var(--txt-2);white-space:normal}' +
        '.pt-fora{font-size:13.5px;color:var(--txt-2);margin:0 0 12px}.pt-fora a,.pt-vazio a{color:var(--brand)}' +
        '.pt-ansi{display:block;font-family:var(--mono);font-size:12px;line-height:1.35;color:var(--txt-2)}' +
        '.pt-seglabel{display:none}';
    }
    document.head.appendChild(st);
  })();

  // Cupom copiável (etapa 2.1): clique/Enter copia o código. Delegado no document
  // — cobre tanto as linhas re-renderizadas pelo JS quanto as assadas no HTML
  // estático pelo prerender. O gtag copy_coupon vem do prices-overlay.js.
  (function bindCouponCopy() {
    function copiar(el) {
      var cod = el.getAttribute('data-cod');
      if (!cod || !navigator.clipboard) return;
      // feedback só DEPOIS da cópia confirmada (writeText pode rejeitar em
      // webview/documento sem foco — "✓ copiado" com clipboard vazio é mentira)
      navigator.clipboard.writeText(cod).then(function () {
        if (el.getAttribute('data-copiando')) return; // 2º clique no feedback não vira texto preso
        el.setAttribute('data-copiando', '1');
        var antes = el.innerHTML;
        el.innerHTML = '✓ copiado';
        setTimeout(function () { el.innerHTML = antes; el.removeAttribute('data-copiando'); }, 1200);
      }).catch(function () {});
    }
    document.addEventListener('click', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('.pt-coupon[data-cod]') : null;
      if (el) copiar(el);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var el = e.target && e.target.closest ? e.target.closest('.pt-coupon[data-cod]') : null;
      // el.click() em vez de copiar(el): unifica com o fluxo de clique, onde o
      // prices-overlay.js também emite o gtag copy_coupon (span role=button não
      // sintetiza click no Enter sozinho)
      if (el) { e.preventDefault(); el.click(); }
    });
  })();

  function onWinClick(w) {
    if (w === state.win) {
      state.dir = (state.dir === 'queda') ? 'alta' : 'queda'; // 2º clique inverte
    } else {
      state.win = w;
      state.dir = 'queda'; // nova janela começa por maior queda
    }
    applyView(true);
  }

  // Põe a lista de acordo com o que está escrito na busca e escolhido na faixa. Roda também
  // quando a página volta: o navegador repõe a faixa sozinho, sem avisar, e a lista mostrava
  // todos com "Até R$ 800" escolhido.
  function leControles() {
    var search = document.getElementById('ptSearch'), faixa = document.getElementById('ptFaixa');
    // "proj..." é a palavra "projetor" sendo digitada, não pedaço de nome
    var q = search ? search.value.replace(/(^|\s)proj\S*/gi, ' ').trim() : '';
    if (!chaveBusca(q)) q = ''; // só ponto ou sinal não é busca
    var max = faixa ? Number(faixa.value) || 0 : 0;
    if (q === state.q && max === state.max) return;
    state.q = q;
    state.max = max;
    applyView(false);
  }

  // Quem abre um projetor e volta acha a lista como deixou (31/12/2026): a ordem, a faixa e a
  // busca ficam na memória da aba. Só na volta; quem chega pelo menu vê a tabela padrão. O botão
  // Atualizar tem a memória dele (ui-interacoes.js), que só vale pra recarga.
  var GUARDADA = 'precos-lista';
  function guardaLista() {
    var r = { win: state.win, dir: state.dir, vazios: vazios };
    ['ptSearch', 'ptFaixa'].forEach(function (id) { var c = document.getElementById(id); r[id] = c ? c.value : ''; });
    try { sessionStorage.setItem(GUARDADA, JSON.stringify(r)); } catch (e) { /* aba sem memória: volta no padrão */ }
  }
  function devolveLista() {
    var nav = window.performance && performance.getEntriesByType && performance.getEntriesByType('navigation')[0], r = null;
    try { if (nav && nav.type === 'back_forward') r = JSON.parse(sessionStorage.getItem(GUARDADA)); } catch (e) { /* idem */ }
    if (!r || WINDOWS.concat('preco').indexOf(r.win) === -1) return;
    ['ptSearch', 'ptFaixa'].forEach(function (id) { var c = document.getElementById(id); if (c) c.value = r[id]; });
    state = { win: r.win, dir: r.dir, q: null, max: 0 };   // q null: o leControles logo depois desenha
    vazios = r.vazios;   // busca sem resultado já anotada não conta de novo
  }

  function bindControls() {
    document.querySelectorAll('[data-win]').forEach(function (el) {
      var w = winDe(el);
      el.addEventListener('click', function () { onWinClick(w); });
      // <button> nativo já dispara click no Enter/Espaço; só os <th> (role=button)
      // precisam do handler de teclado — senão o botão do segmented dispara 2x.
      if (el.tagName !== 'BUTTON') {
        el.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onWinClick(w); }
        });
      }
    });
    var search = document.getElementById('ptSearch');
    if (search) search.addEventListener('input', leControles);
    var faixa = document.getElementById('ptFaixa');
    if (faixa) faixa.addEventListener('change', leControles);
    window.addEventListener('pageshow', leControles);
    window.addEventListener('pagehide', guardaLista);
    document.addEventListener('click', function (e) {
      if (!faixa || !e.target || !e.target.closest || !e.target.closest('.pt-sem-limite')) return;
      faixa.value = '';
      leControles();
    });
  }

  // ---------- boot ----------
  function setMeta() {
    var el = document.getElementById('ptUpdated');
    if (!el) return;
    var m = window.PRICES_METADATA || {};
    if (m.atualizado_em) {
      var dt = String(m.atualizado_em);
      el.textContent = 'Atualizado em ' + dt.slice(8, 10) + '/' + dt.slice(5, 7) + ' às ' + dt.slice(11, 16);
    }
  }

  // Preço do dia não chegou: fica a tabela gravada, com a hora dela, e sem o "ao vivo"
  function avisaGravada() {
    var el = document.getElementById('ptUpdated');
    var m = el && el.textContent.match(/(\d\d\/\d\d) às (\d\d):(\d\d)/);
    if (m) el.textContent = 'Preços de ' + m[1] + ' às ' + m[2] + 'h' + m[3];
    var ponto = document.querySelector('.pt-live-dot');
    if (ponto) ponto.style.display = 'none';
  }

  function boot() {
    ALL = linhasGravadas();
    buildHeader();
    bindControls();
    devolveLista();
    syncControls();
    leControles();
    var overlay = window.PRICES_OVERLAY_READY || Promise.resolve();
    var bp = (window.SITE_BASE_PATH || '');
    var histFetch = fetch(bp + 'data/prices-history.json', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { window.PRICES_HISTORY = j; })
      .catch(function () { window.PRICES_HISTORY = null; });

    Promise.all([overlay, histFetch]).then(function (res) {
      var loading = document.getElementById('ptLoading');
      if (loading) loading.style.display = 'none';
      // o overlay devolve null quando o prices.json não veio
      var novas = res[0] && window.PRICES_HISTORY ? buildRows() : [];
      if (!novas.length) { avisaGravada(); return; }
      ALL = novas;
      carregado = true;
      setMeta();
      applyView(true);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
