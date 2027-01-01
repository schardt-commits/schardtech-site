/* ============================================================
   ui-interacoes.js — runtime compartilhado do redesign v2 (B1, 13/07/2026)

   Carregar com defer DEPOIS de projetores-data.js + prices-overlay.js:
     <script src="script.js" defer></script>
     <script src="projetores-data.js" defer></script>
     <script src="prices-overlay.js" defer></script>
     <script src="ui-interacoes.js" defer></script>

   O que faz sozinho (se o markup v2 existir na página):
     - barra de quedas (#barra-quedas, dados de data/quedas-dia.json)
     - menu mobile (#menu-btn / #menu-mobile / #menu-fechar) com aria-expanded
     - busca do header (#busca-input / #busca-drop) sobre PROJETORES_DATA
       já fundido com preços (espera PRICES_OVERLAY_READY); atalhos "/" e Ctrl+K
     - observer de .reveal (cascata + preenche .seg-fill/.r-fill/.r-dot/.badge-hist)
     - copiar cupom (delegado, .cupom-chip[data-cod]) + evento GA4 copy_coupon
     - novidades do site (data/novidades.json): linha "Novidades" no
       footer .foot-bottom, etiqueta "novo" no botão de alerta de preço e a
       chegada por #alerta em /projetor/ (11/09/2026)
     - faixa "saiu preço novo" na home e na Preços ao Vivo, pra quem deixou a aba aberta

   O que expõe pras páginas (window.UI2), a fonte única destas funções:
     norm, esc, fmtBRL, fmtData, chaveNome, nomeLoja, ytId,
     emMenorHistorico, posRegua, cupomVivo, hojeIso, lidoEm (dia do preço que não é de hoje),
     combina (busca), situacao (estoque), condicaoPreco (cupom/Pix), luz,
     slugDe (nome do projetor nos eventos do Analytics), paginaDe (endereço ou ''),
     janelaAberta/janelaFechada (voltar do celular),
     getNovidades, novidadeAtiva, aterrissarAlerta,
     atualiza() (recarrega a página sem perder as escolhas da home e da Preços ao Vivo),
     lembra(chave, pega) (catálogo e ranking voltam com o filtro que a pessoa deixou),
     ligaAgora(el), observaReveals(raiz), animaContadores(raiz),
     MOTION_OK, basePath.

   Contrato de timing: script deferido roda antes do DOMContentLoaded.
   Página que renderiza conteúdo dinâmico com .reveal/.seg-fill chama
   UI2.observaReveals(container) (1ª carga) ou UI2.ligaAgora(el)
   (re-render pós-interação) depois de mexer no DOM.

   Páginas ANTIGAS (style.css) não carregam este arquivo — o script.js
   antigo segue responsável por elas até a Etapa B2/D.
   ============================================================ */
(function () {
  'use strict';

  var MOTION_OK = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  /* Pastas com página de dentro: dali a busca, a barra de quedas e as novidades leem os
     dados uma pasta acima. Mesma lista do basePath() do prices-overlay.js. */
  var bp = /\/(projetor|marca|acessorios)\//i.test(location.pathname) ? '../' : '';

  /* ---------- helpers (fonte única) ---------- */
  function norm(s) {
    return String(s == null ? '' : s).trim().toLowerCase();
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtBRL(n) {
    if (n == null || isNaN(n)) return '';
    return Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }
  /* 'YYYY-MM-DD HH:MM[:SS]' -> 'DD/MM HH:MM' (fatia string, sem Date/UTC) */
  function fmtData(s) {
    var d = String(s || '').split(' ');
    var p = d[0].split('-');
    if (p.length !== 3) return String(s || '');
    return p[2] + '/' + p[1] + (d[1] ? ' ' + d[1].slice(0, 5) : '');
  }
  function chaveNome(p) {
    return norm(p.marca + ' ' + p.modelo);
  }
  function nomeLoja(m) {
    return {
      aliexpress: 'AliExpress', shopee: 'Shopee',
      mercado_livre: 'Mercado Livre', ml: 'Mercado Livre', amazon: 'Amazon'
    }[m] || (m || '');
  }
  function ytId(url) {
    if (!url) return null;
    var m = String(url).match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([\w-]{6,})/);
    return m ? m[1] : null;
  }
  /* régua do site: série flat (produto novo) não ganha selo, nem quem tem menos de 14 dias de
     preço guardado: "o menor" de três dias não diz nada (mesma conta do selo da página do
     projetor, no prices-overlay.js) */
  function emMenorHistorico(p) {
    if (condicaoPreco(p).tipo === 'cupom_venceu') return false;   // na loja já está mais caro
    if (p && p.historico_desde && Date.now() - new Date(p.historico_desde + 'T00:00:00').getTime() < 14 * 864e5) return false;
    return p && p.preco_atual != null && p.preco_min_historico != null &&
      p.preco_atual <= p.preco_min_historico &&
      p.preco_max_historico > p.preco_min_historico + 0.5;
  }
  function posRegua(p) {
    var faixa = p.preco_max_historico - p.preco_min_historico;
    if (!(faixa > 0)) return 0.5;
    return Math.max(0, Math.min(1, (p.preco_atual - p.preco_min_historico) / faixa));
  }
  function hojeIso() {
    var hj = new Date();
    return hj.getFullYear() + '-' + ('0' + (hj.getMonth() + 1)).slice(-2) + '-' + ('0' + hj.getDate()).slice(-2);
  }
  /* Dia em que o preço foi lido ("30/12") quando NÃO foi hoje; '' = é de hoje (31/12/2026). Da meia-noite
     até a primeira leitura, e quando uma rodada falha, o preço é de ontem: aí ninguém diz "hoje". */
  function lidoEm(p) {
    var dia = String((p && p.data_verificacao) || '').slice(0, 10);
    return dia && dia < hojeIso() ? fmtData(dia) : '';
  }
  /* cupom com validade vencida não renderiza. O dia do AliExpress vira às 5 da manhã daqui
     (meia-noite de lá, UTC-8): até essa hora o cupom de ontem ainda funciona, e o preço lido
     de madrugada ainda vem com ele. O do Mercado Livre (loja 'ml') vira à meia-noite de Brasília
     (UTC-3), em qualquer fuso do aparelho. */
  function ehML(loja) { return loja === 'ml' || loja === 'mercado_livre'; }
  function cupomVivo(cod, validade, loja) {
    return !!cod && !(validade && validade < new Date(Date.now() - (ehML(loja) ? 3 : 8) * 36e5).toISOString().slice(0, 10));
  }
  /* Cupom do Mercado Livre (01/01/2027) ou null. O código é digitado na hora de pagar e não
     aparece no anúncio: quem mostra o preço do botão do Mercado Livre mostra o código junto,
     mesmo com outra loja ganhando. Sem ele aquele preço não existe. */
  function cupomML(p) {
    var mks = (p && p.preco_atual != null && p.marketplaces) || {}, mk = mks.ml || mks.mercado_livre || {};
    return mk.preco != null && cupomVivo(mk.cupom, mk.cupom_validade, 'ml')
      ? { codigo: mk.cupom, validade: mk.cupom_validade || null, desconto: mk.valor_cupom > 0 ? mk.valor_cupom : null } : null;
  }

  /* ============================================================
     REGRAS COMUNS DO SITE (30/12/2026). Fonte única: toda tela que
     procura projetor, fala de estoque, de cupom/Pix ou de luz usa
     ESTAS funções. Nunca reescrever a regra dentro de uma página:
     foi assim que cada tela passou a dizer uma coisa.
     Teste: node test_regras_comuns.mjs
     ============================================================ */

  /* ---------- busca ----------
     "ac 1099", "bettdow 1099", "td98 pro", "projetor ac1099", "jmgo 01 pro" (zero no
     lugar do O), "a8 plus" (escrito em vez do sinal) e "u90max" acham. Ignora espaço,
     ordem, acento, sinal e a palavra "projetor". */
  function chaveBusca(s) {
    s = String(s == null ? '' : s).toLowerCase();
    if (s.normalize) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return s.replace(/0/g, 'o').replace(/\+/g, 'plus').replace(/[^a-z0-9]/g, '');
  }
  function termosBusca(consulta) {
    return String(consulta == null ? '' : consulta).split(/\s+/).map(chaveBusca)
      .filter(function (t) { return t && !/^(projetor|projetores|projector)$/.test(t); });
  }
  /* nome = texto (ou item do PROJETORES_DATA); consulta = o que a pessoa digitou */
  function combina(nome, consulta) {
    var alvo = chaveBusca(nome && typeof nome === 'object' ? nome.marca + ' ' + nome.modelo : nome);
    return termosBusca(consulta).every(function (t) { return alvo.indexOf(t) !== -1; });
  }

  /* ---------- situação de compra ----------
     p = item do PROJETORES_DATA já fundido com o preço do dia. Lê o MOTIVO, nunca a
     falta de preço: preço que não foi lido hoje não quer dizer esgotado.
     tipo: a_venda | sem_estoque | retirado | importado | sem_leitura
     sem_leitura (robô não leu, ou projetor em coleta) não ganha rótulo nenhum. */
  var SITUACOES = {
    a_venda:     { curto: '',            frase: '' },
    sem_estoque: { curto: 'sem estoque', frase: 'Sem estoque agora' },
    retirado:    { curto: 'retirado',    frase: 'A loja retirou o anúncio' },
    importado:   { curto: 'importado',   frase: 'Só importado agora' },
    sem_leitura: { curto: '',            frase: '' }
  };
  function situacao(p) {
    var tipo = 'sem_leitura';
    if (p && p.preco_atual != null) tipo = 'a_venda';
    else if (p) {
      tipo = {
        sem_estoque_br: 'sem_estoque', indisponivel: 'retirado', sem_estoque_importado: 'importado'
      }[norm(p.indisponivel_motivo)] || 'sem_leitura';
    }
    return { tipo: tipo, curto: SITUACOES[tipo].curto, frase: SITUACOES[tipo].frase };
  }

  /* ---------- condição do preço publicado ----------
     O preço do AliExpress já vem com o cupom descontado, o do Mercado Livre também (quando a
     loja passou um código) e o da Shopee é o do Pix: quem mostra o preço diz isso do lado.
     loja vazia = a loja que está ganhando.
     tipo: cupom (cupom da loja) | cupom_ali (só o cupom do próprio AliExpress) | pix |
     cupom_venceu (das 5 da manhã até a leitura seguinte o preço ainda é o de quando o
     cupom valia, e na loja já está mais caro; com dois cupons, basta um ter vencido, e o que
     ainda vale continua em codigo ou plataforma) | ''
     - desconto = quanto o cupom DA LOJA tira, medido no carrinho. Não existe "sem cupom
       custa R$ X": a loja soma promoção automática e a conta não fecha.
     - cupom do AliExpress vai sem código na frase: o código da campanha pode não ser o
       que entrou no carrinho. O botão de copiar segue como está. */
  function condicaoPreco(p, loja) {
    var r = { tipo: '', curto: '', frase: '', codigo: '', desconto: null, plataforma: '' };
    if (!p || p.preco_atual == null) return r;
    loja = loja || p.marketplace_vencedor;
    var mk = (p.marketplaces || {})[loja === 'ml' ? 'mercado_livre' : loja] || (p.marketplaces || {})[loja] || {};
    if (mk.preco == null) return r;
    if (loja === 'shopee') {
      r.tipo = 'pix'; r.curto = 'no Pix'; r.frase = 'no Pix';
    } else if (loja === 'aliexpress' || ehML(loja)) {
      if (cupomVivo(mk.cupom, mk.cupom_validade, loja)) {
        r.tipo = 'cupom'; r.codigo = mk.cupom;
        r.desconto = mk.valor_cupom > 0 ? mk.valor_cupom : null;
      }
      if (cupomVivo(mk.cupom_plataforma, mk.cupom_plataforma_validade)) {
        r.plataforma = mk.cupom_plataforma;
        if (!r.tipo) r.tipo = 'cupom_ali';
      }
      if ((mk.cupom && !r.codigo) || (mk.cupom_plataforma && !r.plataforma)) {
        r.curto = r.tipo ? 'um cupom venceu' : 'cupom venceu';
        r.frase = 'Esse preço foi lido com ' + (r.tipo ? 'dois cupons e um deles já venceu' : 'um cupom que já venceu') +
          '. Na loja pode estar mais caro até a próxima leitura.';
        r.tipo = 'cupom_venceu';
      } else if (r.tipo) {
        r.curto = 'com cupom';
        r.frase = r.tipo === 'cupom_ali' ? 'já com o cupom do AliExpress'
          : 'já com o cupom ' + r.codigo +
            (r.desconto ? ', que tira R$ ' + Math.round(r.desconto).toLocaleString('pt-BR') : '') +
            (r.plataforma ? ', e com o cupom do AliExpress' : '');
      }
    }
    return r;
  }

  /* ---------- luz ambiente ----------
     Fica AO LADO da medida, nunca nos pontos fracos: brilho baixo não é defeito em
     projetor barato. Dois ficam abaixo de 800, mas no teste aguentaram luz artificial. */
  var LUZ_ARTIFICIAL = ['voxflix vf71', 'thundeal td98 mini'];
  function luz(p) {
    var a = p && Number(p.brilho_ansi);
    if (!(a > 0)) return '';
    if (a >= 800 || LUZ_ARTIFICIAL.indexOf(chaveNome(p)) !== -1) return 'lida bem com luz artificial';
    return a < 500 ? 'melhor no escuro' : 'vai bem com pouca luz';
  }

  /* ---------- nome do projetor nos eventos do Analytics ----------
     product_slug tem UM formato em todo lugar: o endereço da página (flixtone-d10s).
     Antes a página mandava o endereço e as ferramentas mandavam "FlixTone D10S", e o
     mesmo projetor contava duas vezes no relatório. Aceita o item do cadastro ou o texto. */
  var SLUG_FORA_DO_PADRAO = {
    'byintek love u12': 'byintek-u12', 'byintek love u14': 'byintek-u14', 'caiwei a8+': 'caiwei-a8-plus'
  };
  function slugDe(p) {
    if (!p) return '';
    if (typeof p === 'object' && p.slug) return p.slug;
    var nome = typeof p === 'object' ? chaveNome(p) : norm(p).replace(/\s+/g, ' ');
    var dados = window.PROJETORES_DATA || [];
    for (var i = 0; i < dados.length; i++) {
      if (dados[i].slug && chaveNome(dados[i]) === nome) return dados[i].slug;
    }
    if (SLUG_FORA_DO_PADRAO[nome]) return SLUG_FORA_DO_PADRAO[nome];
    if (nome.normalize) nome = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return nome.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  /* ---------- endereço da página do projetor ('' = não tem página) ----------
     O slug vem do slugs.json junto com o preço. Se ele ainda não chegou, ou caiu, sai do
     nome (slugDe acerta todos os que têm página). Os antigos que nunca tiveram página são
     os descontinuados sem link de loja nenhum no cadastro. */
  function paginaDe(p) {
    if (!p) return '';
    if (p.slug) return p.slug;
    if ((window.PROJETORES_DATA || []).some(function (x) { return x.slug; })) return '';
    return p.status === 'descontinuado' && !(p.ali_url || p.shopee_url || p.ml_url) ? '' : slugDe(p);
  }

  /* ---------- "voltar" do celular fecha a janela, não a página ----------
     Quem abre menu/lista por cima da página chama janelaAberta(fecha) e, ao fechar pelo
     X, Esc ou escolha, chama janelaFechada(). O voltar do aparelho chama fecha().
     - janelaFechada() volta 1 passo no histórico e isso é ASSÍNCRONO: quem precisa
       trocar o endereço depois (comparador, ?c=) espera pelo callback.
     - Clique em link que sai da página: NÃO chamar janelaFechada() (o voltar brigaria
       com a navegação); só esconder a janela. */
  var _janela = null;
  function janelaAberta(fecha) {
    if (_janela) { _janela.fecha = fecha; return; }
    try { history.pushState({ ui2janela: 1 }, ''); } catch (e) { return; }
    _janela = { fecha: fecha, depois: null };
  }
  function janelaFechada(depois) {
    if (!_janela || !(history.state && history.state.ui2janela)) {
      _janela = null;
      if (depois) depois();
      return;
    }
    _janela.fecha = null;
    _janela.depois = depois || null;
    history.back();
  }
  window.addEventListener('popstate', function () {
    if (!_janela) return;
    var j = _janela;
    _janela = null;
    if (j.fecha) j.fecha();
    if (j.depois) j.depois();
  });
  /* Quem saiu por um link do menu e volta cai no passo que o menu pôs no histórico. Ele sai
     sozinho: senão o próximo voltar não faria nada, e a pessoa apertaria duas vezes. */
  window.addEventListener('pageshow', function () {
    if (!_janela && history.state && history.state.ui2janela) history.back();
  });

  /* ---------- reveal em cascata + barras/réguas/badges ---------- */
  function ligaAgora(el) {
    if (!el || !el.querySelectorAll) return;
    el.classList.add('on');
    var i, fills = el.querySelectorAll('.seg-fill[data-w]');
    for (i = 0; i < fills.length; i++) fills[i].style.width = fills[i].getAttribute('data-w') + '%';
    var rf = el.querySelectorAll('.r-fill[data-w]');
    for (i = 0; i < rf.length; i++) rf[i].style.width = rf[i].getAttribute('data-w') + '%';
    var rd = el.querySelectorAll('.r-dot[data-x]');
    for (i = 0; i < rd.length; i++) rd[i].style.left = rd[i].getAttribute('data-x') + '%';
    var pops = el.querySelectorAll('.badge-hist[data-pop]');
    for (i = 0; i < pops.length; i++) pops[i].classList.add('pop');
  }

  var observer = null;
  if (MOTION_OK && 'IntersectionObserver' in window) {
    observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { ligaAgora(en.target); observer.unobserve(en.target); }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -30px 0px' });
  }
  function observaReveals(raiz) {
    var alvos = (raiz || document).querySelectorAll('.reveal:not(.on)');
    var i;
    if (!observer) {
      for (i = 0; i < alvos.length; i++) ligaAgora(alvos[i]);
      return;
    }
    for (i = 0; i < alvos.length; i++) observer.observe(alvos[i]);
  }

  /* ---------- contadores animados ([data-alvo], sufixo em [data-sufixo]) ---------- */
  function animaContadores(raiz) {
    var nums = (raiz || document).querySelectorAll('[data-alvo]');
    function anima(el) {
      var alvo = parseInt(el.getAttribute('data-alvo'), 10) || 0;
      var suf = el.getAttribute('data-sufixo') || '';
      if (!MOTION_OK) { el.textContent = alvo + suf; return; }
      var ini = null, dur = 900;
      function passo(ts) {
        if (!ini) ini = ts;
        var t = Math.min(1, (ts - ini) / dur);
        var eased = 1 - Math.pow(1 - t, 3);
        el.textContent = Math.round(alvo * eased) + suf;
        if (t < 1) requestAnimationFrame(passo);
      }
      requestAnimationFrame(passo);
    }
    for (var i = 0; i < nums.length; i++) anima(nums[i]);
  }

  /* ---------- quedas do dia (fetch único, compartilhado com o painel) ---------- */
  var _quedas = null;
  function getQuedas() {
    if (!_quedas) {
      _quedas = fetch(bp + 'data/quedas-dia.json', { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        /* queda de centavos não é queda: sairia "0%" na barra e contaria no painel da home (31/12/2026) */
        .then(function (j) {
          if (!j || !Array.isArray(j.quedas)) return j;
          var antes = j.quedas.length;
          j.quedas = j.quedas.filter(function (q) { return q.delta_pct <= -0.05; });
          if (typeof j.total_quedas === 'number') j.total_quedas -= antes - j.quedas.length;
          return j;
        })
        .catch(function () { return null; });
      /* resposta que nunca chega não pode segurar o painel da home (mesmo prazo do preço) */
      _quedas = Promise.race([_quedas, new Promise(function (ok) { setTimeout(ok, 15000, null); })]);
    }
    return _quedas;
  }

  /* ---------- barra de quedas (markup estático #barra-quedas) ----------
     Itens levam pra /precos.html, não pra página do projetor. Sem quedas = barra some, e a
     página sobe a altura dela. Isso só na primeira página da visita: nas outras ela já nasce
     escondida, até aparecer queda de novo. */
  function initBarraQuedas() {
    var el = document.getElementById('barra-quedas');
    if (!el || !el.classList.contains('quedas')) return;
    var SEM = 'ui2_sem_queda';
    function mostra(sim) { el.style.display = sim ? '' : 'none'; }
    try { if (sessionStorage.getItem(SEM)) mostra(false); } catch (e) { /* navegador sem memória da aba */ }
    getQuedas()
      .then(function (j) {
        var tem = !!(j && Array.isArray(j.quedas) && j.quedas.length);
        mostra(tem);
        try { if (tem) sessionStorage.removeItem(SEM); else sessionStorage.setItem(SEM, '1'); } catch (e) { /* idem */ }
        if (!tem) return;
        var itens = j.quedas.map(function (q) {
          var pct = ((q.preco_ontem - q.preco_atual) / q.preco_ontem * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
          return '<a href="' + bp + 'precos.html"><b>' + esc(q.marca + ' ' + q.modelo) +
            '</b> <span class="q-seta">&darr;</span><span class="q-pct">' + pct + '%</span></a>';
        }).join('');
        var hora = j.hora_coleta ? ' <span class="q-hora">&middot; rodada de ' + esc(j.hora_coleta) + '</span>' : '';
        /* No celular as duas datas e a hora ocupavam a tela inteira e o nome do projetor
           começava fora dela. Ali o rótulo é "Caiu hoje" (30/12/2026), e só quando o
           arquivo é mesmo de hoje; da meia-noite até a primeira rodada é "Caiu ontem".
           O v2.css escolhe qual dos dois aparece. */
        var hj = new Date();
        var diaMes = function (atras) {
          var d = new Date(hj.getFullYear(), hj.getMonth(), hj.getDate() - atras);
          return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2);
        };
        var curto = j.data_hoje === diaMes(0) ? 'Caiu hoje'
          : j.data_hoje === diaMes(1) ? 'Caiu ontem'
          : (j.data_hoje ? 'Caiu em ' + j.data_hoje : 'Quedas');
        el.innerHTML = '<div class="wrap"><span class="q-titulo"><span class="q-largo">Quedas ' + esc(j.data_ontem || '') +
          ' &rarr; ' + esc(j.data_hoje || '') + hora + '</span><span class="q-curto">' + esc(curto) + '</span></span>' + itens + '</div>';
      });
  }

  /* ---------- menu mobile ----------
     Ocupa a tela toda: o foco entra nele e o Tab não passa pra página que está atrás. Fecha
     no X, no Esc, no toque fora dos links e no voltar do celular, que antes saía da página
     (30/12/2026); aí o foco volta pro botão. */
  function initMenuMobile() {
    var btn = document.getElementById('menu-btn');
    var painel = document.getElementById('menu-mobile');
    if (!btn || !painel) return;
    var fechar = document.getElementById('menu-fechar');
    painel.setAttribute('role', 'dialog');
    painel.setAttribute('aria-modal', 'true');
    painel.setAttribute('aria-label', 'Menu');
    function seta(aberto) {
      painel.classList.toggle('aberto', aberto);
      btn.setAttribute('aria-expanded', aberto ? 'true' : 'false');
    }
    function esconde() { seta(false); btn.focus({ preventScroll: true }); }
    function fecha() { esconde(); janelaFechada(); }
    /* O menu cobre a tela: num toque duplo, o segundo caía no que apareceu embaixo do dedo
       (o X, um link do menu, a barra de quedas) e fechava o menu ou abria outra página. Ele
       não conta. */
    var mexeu = -1000;
    document.addEventListener('click', function (e) {
      if (e.timeStamp - mexeu < 300) { e.preventDefault(); e.stopPropagation(); }
    }, true);
    btn.setAttribute('aria-expanded', 'false');
    btn.addEventListener('click', function (e) {
      mexeu = e.timeStamp;
      seta(true);
      janelaAberta(esconde);
      if (fechar) fechar.focus({ preventScroll: true });
    });
    if (fechar) fechar.addEventListener('click', fecha);
    painel.addEventListener('click', function (e) {
      mexeu = e.timeStamp;
      if (e.target === painel) { fecha(); return; }
      var a = e.target.closest('a');
      if (!a) return;
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) { fecha(); return; }   // abre em outra aba
      seta(false);
      _janela = null;   // o link segue normal; o passo do menu sai do histórico na volta (pageshow)
    });
    document.addEventListener('keydown', function (e) {
      if (!painel.classList.contains('aberto')) return;
      if (e.key === 'Escape') { fecha(); return; }
      if (e.key !== 'Tab') return;
      var f = painel.querySelectorAll('a, button');
      var ponta = e.shiftKey ? f[0] : f[f.length - 1];
      if (document.activeElement === ponta || !painel.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? f[f.length - 1] : f[0]).focus();
      }
    });
  }

  /* ---------- busca do header ----------
     Lista PROJETORES_DATA (listar!==false, ou pre_lancamento COM preço publicado).
     Acha pela regra comum (combina) e ordena assim (30/12/2026): nome inteiro igual ao
     digitado, pré-lançamento, quem está à venda, o resto. Antes "bettdow" abria com três
     esgotados e escondia o AC1099, e "a 10" deixaria o A10 fora dos 6.
     Vai pra página do projetor; quem não tem página só entra se tiver preço, e aí leva
     pra tabela de preços, onde ele tem linha. */
  var BUSCA_MAX = 6;
  function initBusca() {
    var input = document.getElementById('busca-input');
    var drop = document.getElementById('busca-drop');
    if (!input || !drop) return;
    /* leitor de tela: o campo se apresenta como busca com lista e diz quantos achou */
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', drop.id);
    input.setAttribute('aria-expanded', 'false');
    drop.setAttribute('aria-label', 'Projetores encontrados');
    var aviso = document.createElement('span');
    aviso.setAttribute('role', 'status');
    aviso.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
    drop.parentNode.appendChild(aviso);

    /* "proj..." é a palavra "projetor" sendo digitada, não pedaço de nome */
    function digitado() { return norm(input.value).replace(/(^|\s)proj\S*/g, ' ').replace(/\s+/g, ' ').trim(); }
    function acha(q) {
      var data = window.PROJETORES_DATA || [];
      var junto = termosBusca(q).join('');
      var res = [];
      data.forEach(function (p, i) {
        var slug = paginaDe(p), venda = p.preco_atual != null;
        // pre_lancamento (sem vídeo/página ainda) só com preço: coletando ou esgotado
        // cairia no /precos.html sem a linha dele.
        if (!(p.listar !== false || (p.pre_lancamento === true && venda)) || !(slug || venda) || !combina(p, q)) return;
        var mod = chaveBusca(p.modelo), mar = chaveBusca(p.marca);
        var inteiro = junto === mod || junto === mar + mod || junto === mod + mar;
        res.push({
          p: p, slug: slug, i: i,
          grupo: inteiro ? 0 : p.pre_lancamento === true ? 1 : venda ? 2 : 3,
          comeco: mod.indexOf(junto) === 0 || (mar + mod).indexOf(junto) === 0 ? 0 : 1
        });
      });
      return res.sort(function (a, b) { return a.grupo - b.grupo || a.comeco - b.comeco || a.i - b.i; });
    }
    /* linha que fecha a lista. A página da marca existe pra quem tem 2 ou mais
       testados; o número é o mesmo da página dela. */
    function linhaFinal(res, q) {
      if (!res.length) return { href: 'projetores.html', txt: 'Não achei esse. <b>Veja todos os testados</b>' };
      var marca = res[0].p.marca;
      if (res.every(function (x) { return x.p.marca === marca; })) {
        var n = (window.PROJETORES_DATA || []).filter(function (p) {
          return p.marca === marca && p.listar !== false && paginaDe(p);
        }).length;
        if (n >= 2 && (res.length >= n || res.length > BUSCA_MAX)) {
          return {
            href: 'marca/' + slugDe(marca) + '.html', txt: '<b>Ver os ' + n + ' da ' + esc(marca) + '</b>',
            enter: chaveBusca(q) === chaveBusca(marca)
          };
        }
      }
      return res.length > BUSCA_MAX ? { href: 'projetores.html', txt: '<b>Ver todos os testados</b>', enter: !q } : null;
    }

    /* O que a pessoa procurou e não achou (30/12/2026). Só depois de ela parar de digitar,
       uma vez por palavra, e nunca o que parece e-mail, telefone ou documento. */
    var vazios = {}, espera = null;
    function anotaVazio() {
      clearTimeout(espera); espera = null;
      var t = norm(input.value).replace(/\s+/g, ' ');
      if (digitado().length < 2 || t.length > 40 || vazios[t] || acha(digitado()).length) return;
      if (t.indexOf('@') !== -1 || /\d{6}/.test(t.replace(/[\s.,\-()\/+]/g, ''))) return;
      vazios[t] = true;
      ga('busca_sem_resultado', { termo: t, onde: 'topo', transport_type: 'beacon' });
    }

    var ativo = -1;
    function itens() { return drop.querySelectorAll('a'); }
    function marca(idx) {
      var lis = itens();
      for (var i = 0; i < lis.length; i++) {
        lis[i].classList.toggle('ativa', i === idx);
        lis[i].setAttribute('aria-selected', i === idx ? 'true' : 'false');
      }
      if (lis[idx]) {
        lis[idx].scrollIntoView({ block: 'nearest' });
        input.setAttribute('aria-activedescendant', lis[idx].id);
      }
      ativo = idx;
    }
    function fecha() {
      drop.classList.remove('aberta'); drop.innerHTML = ''; ativo = -1;
      input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); aviso.textContent = '';
    }

    /* Com o teclado do celular aberto sobra meia tela: a lista rola por dentro em vez de
       ficar com o fim escondido atrás dele (o header é fixo, rolar a página não ajuda). */
    function ajustaAltura() {
      var vv = window.visualViewport;
      var base = vv ? vv.offsetTop + vv.height : window.innerHeight;
      drop.style.maxHeight = Math.max(170, Math.round(base - drop.getBoundingClientRect().top - 8)) + 'px';
    }
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', function () {
        if (drop.classList.contains('aberta')) ajustaAltura();
      });
    }

    function render() {
      clearTimeout(espera); espera = null;
      // sem o arquivo de projetores não dá pra dizer "não achei": a lista fica fechada
      if (norm(input.value).length < 2 || !(window.PROJETORES_DATA || []).length) { fecha(); return; }
      var q = digitado();
      var res = acha(q);
      var html = res.slice(0, BUSCA_MAX).map(function (x) {
        var p = x.p, sub = '', lado = '';
        if (p.preco_atual != null) {
          sub = [nomeLoja(p.marketplace_vencedor), condicaoPreco(p).curto, emMenorHistorico(p) ? 'menor histórico' : '']
            .filter(Boolean).map(esc).join(' &middot; ');
          lado = '<span class="bd-preco">' + fmtBRL(p.preco_atual) + '</span>';
        } else if (situacao(p).curto) {   // sem_leitura não ganha rótulo nenhum
          lado = '<span class="bd-sit">' + esc(situacao(p).curto) + '</span>';
        }
        return '<a href="' + esc(bp + (x.slug ? 'projetor/' + x.slug : 'precos') + '.html') + '">' +
          '<span class="bd-nome"><b>' + esc(p.marca + ' ' + p.modelo) + '</b>' + (sub ? '<span>' + sub + '</span>' : '') + '</span>' +
          lado + '</a>';
      }).join('');
      var fim = linhaFinal(res, q);
      if (fim) html += '<a class="bd-fim"' + (fim.enter ? ' data-enter' : '') + ' href="' + esc(bp + fim.href) + '"><span>' + fim.txt + '</span></a>';
      drop.innerHTML = html;
      drop.classList.add('aberta');
      [].forEach.call(itens(), function (a, i) { a.id = 'busca-op-' + i; a.setAttribute('role', 'option'); a.setAttribute('aria-selected', 'false'); });
      input.setAttribute('aria-expanded', 'true'); input.removeAttribute('aria-activedescendant');
      aviso.textContent = !res.length ? 'Nenhum projetor encontrado' : res.length === 1 ? '1 projetor encontrado' : res.length + ' projetores encontrados';
      drop.scrollTop = 0;
      ajustaAltura();
      ativo = -1;
      if (!res.length) espera = setTimeout(anotaVazio, 1200);
    }

    input.addEventListener('input', render);
    input.addEventListener('keydown', function (e) {
      if (!drop.classList.contains('aberta')) return;
      var n = itens().length;
      if (e.key === 'ArrowDown') { e.preventDefault(); marca(Math.min(ativo + 1, n - 1)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); marca(Math.max(ativo - 1, 0)); }
      else if (e.key === 'Enter') {
        // sem escolher com a seta: só a marca abre a página dela, só "projetor" abre o catálogo, o resto abre o 1º da lista
        var alvo = itens()[ativo] || drop.querySelector('a[data-enter]') || drop.querySelector('a:not(.bd-fim)');
        if (alvo) { e.preventDefault(); location.href = alvo.getAttribute('href'); }
      }
      else if (e.key === 'Escape') { fecha(); input.blur(); }
    });
    drop.addEventListener('click', function () { if (espera) anotaVazio(); });
    // Quem digita antes de o preço chegar já vê os nomes; quando chega, a lista se completa.
    overlayPronto().then(function () { if (drop.classList.contains('aberta') && ativo < 0) render(); });
    // internet lenta: quem digitou antes de este arquivo chegar também vê a lista
    if (input.value && document.activeElement === input) render();
    document.addEventListener('click', function (e) {
      if (!e.target.closest('.busca')) fecha();
    });
    // pelo teclado: quem sai da busca com Tab não deixa a lista aberta por cima da página
    drop.parentNode.addEventListener('focusout', function (e) {
      if (e.relatedTarget && !e.relatedTarget.closest('.busca')) fecha();
    });
    /* atalhos: "/" ou Ctrl/Cmd+K focam a busca (paridade com o search antigo) */
    document.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName) || '';
      var digitando = tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable);
      if (digitando) return;
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || e.key === '/') {
        e.preventDefault();
        input.focus();
      }
    });
  }

  /* ---------- copiar cupom (delegado — cards re-renderizam) ----------
     GA4: mesmo evento copy_coupon do resto do site (prices-overlay não
     conhece .cupom-chip, então não tem contagem dupla). */
  function initCupons() {
    document.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('.cupom-chip[data-cod]') : null;
      if (!b || b.hasAttribute('data-copiado') || !navigator.clipboard) return;
      var cod = b.getAttribute('data-cod');
      var orig = b.innerHTML;
      b.setAttribute('data-copiado', '');   // o 2º toque guardava "copiado!" como se fosse o código
      navigator.clipboard.writeText(cod).then(function () {
        b.textContent = 'copiado!';
        setTimeout(function () { b.innerHTML = orig; b.removeAttribute('data-copiado'); }, 1500);
        try {
          if (typeof gtag === 'function') {
            gtag('event', 'copy_coupon', {
              cupom: cod,
              product_slug: b.getAttribute('data-slug') || slugDaPagina(),
              botao: b.getAttribute('data-source') || 'v2_card'
            });
          }
        } catch (e) { /* tracking nunca quebra a cópia */ }
      }).catch(function () { b.removeAttribute('data-copiado'); });
    });
  }

  /* ---------- novidades do site (data/novidades.json, editado no PC) ----------
     Uma fonte, três saídas: a linha "Novidades" no .foot-bottom de toda página,
     a etiqueta "novo" no botão de alerta de preço (/projetor/ com preço) e a tag
     "Novo" do painel da home (o inline do index.html lê UI2.getNovidades).
     Arquivo ausente, 404 ou quebrado = site idêntico ao de antes. A copy passa
     pelo test_novidades_json.py antes do push. Cache padrão do GH Pages
     (max-age 600): novidade nova leva até 10 min pra aparecer, aceitável. */
  var _novidades = null;
  function getNovidades() {
    if (!_novidades) {
      _novidades = fetch(bp + 'data/novidades.json')
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          var itens = j && Array.isArray(j.itens) ? j.itens : [];
          return itens
            .filter(function (n) { return n && n.id && n.titulo && n.data; })
            .sort(function (a, b) { return a.data < b.data ? 1 : (a.data > b.data ? -1 : 0); });
        })
        .catch(function () { return []; });
    }
    return _novidades;
  }
  /* destaque vivo = data <= hoje <= ate (strings ISO, sem Date/UTC) */
  function novidadeAtiva(n) {
    if (!n || !n.destaque || !n.ate) return false;
    var hj = hojeIso();
    return n.data <= hj && hj <= n.ate;
  }
  function naHome() { return !!document.getElementById('painel-vivo'); }
  function slugDaPagina() {
    return (String(location.pathname).match(/\/projetor\/([^\/]+?)(?:\.html)?$/i) || [])[1] || '';
  }
  function ga(nome, params) {
    try {
      if (typeof gtag === 'function') gtag('event', nome, params);
    } catch (e) { /* tracking nunca quebra a navegação */ }
  }
  function overlayPronto() {
    return window.PRICES_OVERLAY_READY && typeof window.PRICES_OVERLAY_READY.then === 'function'
      ? window.PRICES_OVERLAY_READY : Promise.resolve();
  }
  /* querySelector que não lança: o seletor vem do JSON (dado, não código), e um
     seletor inválido derrubaria o .then inteiro, inclusive o que vem depois. */
  function q(sel) {
    if (!sel || typeof sel !== 'string') return null;
    try { return document.querySelector(sel); } catch (e) { return null; }
  }
  /* chama cb quando o seletor existir (agora, ou quando aparecer no DOM). Usado
     pro texto "criar aqui" do rodapé na home, onde o painel é pintado depois
     de prices.json + quedas-dia.json e a ordem com novidades.json é corrida. */
  function quandoExistir(sel, cb) {
    if (q(sel)) { cb(); return; }
    if (!('MutationObserver' in window)) return;
    var mo = new MutationObserver(function () {
      if (q(sel)) { mo.disconnect(); cb(); }
    });
    mo.observe(document.body, { childList: true, subtree: true });
    setTimeout(function () { mo.disconnect(); }, 20000);
  }

  /* Chegada no botão de alerta de preço (vindo da home por #alerta ou do link
     do rodapé na própria página). Tudo é decidido NA HORA, nunca no init: o
     botão só existe depois do prices.json. O escopo .alerta-preco é obrigatório
     porque o botão de ESTOQUE das páginas esgotadas também é .ae-abrir.
     - O halo vai no WRAPPER, não no botão: o handler do overlay esconde o botão
       no clique (btn.hidden = true) e o halo sumiria junto.
     - Abre em todo aparelho (30/12/2026: no celular ficava fechado e a pessoa
       tocava duas vezes no mesmo botão). O handler do overlay foca o campo do
       valor; no toque isso subiria o teclado antes de a pessoa ler, então ali o
       campo fica desligado só durante o clique e o foco vai pro título.
     - Guard de reentrância: form já aberto = só rola e destaca, sem segundo
       alerta_preco_abrir. */
  function aterrissarAlerta(source) {
    var wrap = document.querySelector('.proj-price-card .alerta-preco');
    var btn = wrap && wrap.querySelector('.ae-abrir');
    if (!wrap || !btn) return false;
    window.ALERTA_ORIGEM = source;   // o overlay carimba origem nos eventos dele
    var jaAberto = btn.hidden || btn.getAttribute('aria-expanded') === 'true';
    var form = wrap.querySelector('.ae-form');
    var abriu = false;
    if (!jaAberto) {
      var campo = window.matchMedia('(pointer: coarse)').matches ? wrap.querySelector('.ae-alvo') : null;
      if (campo) campo.disabled = true;
      btn.click();
      if (campo) campo.disabled = false;
      abriu = true;
      if (form && !form.querySelector('.ae-titulo')) {
        var tit = document.createElement('div');   // div: a página do projetor tem estilo próprio pra todo p do cartão
        tit.className = 'ae-titulo';
        tit.tabIndex = -1;
        tit.textContent = 'Falta só o seu e-mail';
        form.insertBefore(tit, form.firstChild);
        if (campo) tit.focus({ preventScroll: true });
      }
    }
    (form || wrap).scrollIntoView({ block: 'center' });
    wrap.classList.add('ap-destaque');
    setTimeout(function () { wrap.classList.remove('ap-destaque'); }, 1600);
    ga('anuncio_alerta_aterrissar', { botao: source, product_slug: slugDaPagina(), abriu: abriu });
    return true;
  }
  /* elemento local de uma novidade: dentro do bloco de alerta usa a chegada
     completa; fora dele (ex.: o select do painel da home) só rola e foca */
  function irAte(el, source) {
    if (el.closest && el.closest('.alerta-preco')) return aterrissarAlerta(source);
    el.scrollIntoView({ block: 'center' });
    try { el.focus({ preventScroll: true }); } catch (e) { /* elemento sem foco */ }
    return true;
  }

  function initNovidadesRodape(itens) {
    var alvo = document.querySelector('footer .foot-bottom');
    if (!alvo || !itens.length || document.querySelector('.foot-novidades')) return;
    var p = document.createElement('p');
    p.className = 'foot-novidades';   // sem .reveal: o observer já rodou no init
    var rot = document.createElement('span');
    rot.className = 'fn-label';
    rot.textContent = 'Novidades';
    p.appendChild(rot);
    itens.slice(0, 3).forEach(function (n, i) {
      if (i) {
        var sep = document.createElement('span');
        sep.className = 'fn-sep';
        sep.setAttribute('aria-hidden', 'true');
        sep.textContent = '·';
        p.appendChild(sep);
      }
      var a = document.createElement('a');
      a.href = bp + String(n.link || '');
      a.setAttribute('data-novidade', n.id);
      var data = document.createElement('span');
      data.className = 'fn-data';
      data.textContent = fmtData(n.data);
      var txt = document.createTextNode(n.titulo);
      a.appendChild(data);
      a.appendChild(txt);
      if (novidadeAtiva(n)) {
        var tag = document.createElement('span');
        tag.className = 'fn-novo';
        tag.textContent = n.tag || 'Novo';
        a.appendChild(tag);
      }
      a.appendChild(document.createTextNode(' →'));
      // O texto "criar nesta página" só depois do overlay: é ele que injeta o botão.
      if (n.local_seletor && n.link_local_txt) {
        overlayPronto().then(function () {
          if (q(n.local_seletor)) txt.textContent = n.link_local_txt;
        });
      }
      // só na home: fora dela o seletor nunca aparece e o observer vigiaria à toa
      if (n.home_seletor && n.home_txt && naHome()) {
        quandoExistir(n.home_seletor, function () { txt.textContent = n.home_txt; });
      }
      a.addEventListener('click', function (ev) {
        var destino = 'link';
        var local = q(n.local_seletor);
        var home = !local ? q(n.home_seletor) : null;
        if (local) { ev.preventDefault(); destino = 'form'; irAte(local, 'rodape_local'); }
        else if (home) { ev.preventDefault(); destino = 'painel'; irAte(home, 'rodape_home'); }
        ga('anuncio_alerta_click', {
          botao: 'rodape', novidade_id: n.id, product_slug: slugDaPagina(),
          destino: destino, transport_type: 'beacon'
        });
      });
      p.appendChild(a);
    });
    alvo.insertBefore(p, alvo.firstChild);
  }

  /* etiqueta "novo" no botão de PREÇO enquanto o item estiver ativo */
  function initNovidadesAlerta(itens) {
    var n = itens.filter(function (x) { return x.id === 'alerta-preco'; })[0];
    if (!novidadeAtiva(n)) return;
    overlayPronto().then(function () {
      var btn = document.querySelector('.proj-price-card .alerta-preco .ae-abrir');
      if (btn) btn.classList.add('ae-novo');
    });
  }
  /* chegada por #alerta: NÃO depende do novidades.json (sem JSON o link da
     home continua funcionando; só a etiqueta some). Na home (link do rodapé das
     páginas sem botão de alerta) leva pro bloco onde se escolhe o projetor. */
  function initChegadaAlerta() {
    if (location.hash !== '#alerta') return;
    if (naHome()) {
      /* sem preço o painel não tem lista: a chegada vai pro aviso de que não carregou */
      quandoExistir('#pa-sel, #pa-denovo', function () { irAte(q('#pa-sel, #pa-denovo'), 'hash'); });
      return;
    }
    overlayPronto().then(function () { aterrissarAlerta('hash'); });
  }

  /* ---------- "saiu preço novo" (30/12/2026) ----------
     A home e a Preços ao Vivo ficam abertas o dia inteiro mostrando o preço da hora em que
     abriram. Ao voltar pra aba (no máximo 1 vez a cada 5 minutos) confere se o arquivo de
     preço é mais novo que o da tela e mostra uma faixa no pé. Nunca recarrega sozinha: aqui
     a pessoa tem filtro e escolha feitos. Nas páginas de projetor quem cuida disso é o
     iniciarPrecoAoVoltar do prices-overlay.js.
     Atualizar recarrega a página, e a ordem, a faixa, a busca e os projetores escolhidos
     voltam iguais: ficam na memória da aba só até a página abrir de novo. A home guarda também
     quando a pessoa abre um projetor, e devolve se ela voltar (a Preços ao Vivo tem a memória dela,
     no precos.js). Quem chega pelo menu vê a página padrão. */
  var CHAVE_ESCOLHAS = 'ui2-escolhas';
  var CAMPOS_ESCOLHA = ['ptSearch', 'ptFaixa', 'vs-a', 'vs-b', 'pa-sel'];
  var BOTOES_ESCOLHA = ['data-win', 'data-faixa', 'data-metrica'];
  function botaoLigado(atr) { return q('button[' + atr + '].ativa, button[' + atr + '].pt-active'); }
  function voltouPraca() {
    var nav = window.performance && performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    return !!nav && nav.type === 'back_forward';
  }
  function guardaEscolhas(saiu) {
    var r = { onde: location.pathname, saiu: saiu, campos: {}, botoes: {} };
    CAMPOS_ESCOLHA.forEach(function (id) {
      var c = document.getElementById(id);
      if (c && c.value) r.campos[id] = c.value;
    });
    BOTOES_ESCOLHA.forEach(function (atr) {
      var b = botaoLigado(atr);
      if (b) r.botoes[atr] = { valor: b.getAttribute(atr), texto: b.textContent };
    });
    try { sessionStorage.setItem(CHAVE_ESCOLHAS, JSON.stringify(r)); } catch (e) { /* aba sem memória: volta no padrão */ }
  }
  var atualizando = false;
  function atualiza() {
    atualizando = true;
    guardaEscolhas(false);
    location.reload();
  }
  /* O mesmo pro catálogo e pro ranking, que põem a própria escolha no lugar: `pega` diz o que guardar
     na saída, e volta o que estava guardado (ou null, pra quem não veio do "voltar"). */
  function lembra(chave, pega) {
    var r = null;
    try { if (voltouPraca()) r = JSON.parse(sessionStorage.getItem(chave)); } catch (e) { /* idem */ }
    window.addEventListener('pagehide', function () {
      try { sessionStorage.setItem(chave, JSON.stringify(pega())); } catch (e) { /* idem */ }
    });
    return r;
  }
  function devolveEscolhas() {
    var r = null;
    try {
      r = JSON.parse(sessionStorage.getItem(CHAVE_ESCOLHAS));
      sessionStorage.removeItem(CHAVE_ESCOLHAS);
    } catch (e) { return; }
    if (!r || r.onde !== location.pathname || (r.saiu && !voltouPraca())) return;
    // internet lenta: se a pessoa já escolheu outra coisa enquanto o preço não chega, vale a escolha nova
    var mexeu = false, TIPOS = ['click', 'input', 'change'];
    var ALVO = BOTOES_ESCOLHA.map(function (atr) { return 'button[' + atr + ']'; }).join(',');
    function viu(e) {
      if (CAMPOS_ESCOLHA.indexOf(e.target.id) > -1 || (e.target.closest && e.target.closest(ALVO))) mexeu = true;
    }
    TIPOS.forEach(function (t) { document.addEventListener(t, viu, true); });
    // as duas páginas acabam de se montar quando o preço e as quedas chegam
    Promise.all([overlayPronto(), getQuedas()]).then(function () {
      setTimeout(function () {
        TIPOS.forEach(function (t) { document.removeEventListener(t, viu, true); });
        if (mexeu) return;
        BOTOES_ESCOLHA.forEach(function (atr) {
          var g = r.botoes[atr];
          var b = g && q('button[' + atr + '="' + g.valor + '"]');
          // na tabela, tocar de novo no mesmo botão inverte a ordem, e o nome dele diz qual é
          for (var i = 0; b && i < 3 && (b !== botaoLigado(atr) || b.textContent !== g.texto); i++) b.click();
        });
        CAMPOS_ESCOLHA.forEach(function (id) {
          var c = document.getElementById(id), v = r.campos[id];
          if (!c || !v || c.value === v) return;
          var antes = c.value;
          c.value = v;
          if (c.value !== v) { c.value = antes; return; }   // o projetor saiu da lista de hoje
          c.dispatchEvent(new CustomEvent(c.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true, detail: 'volta' }));
        });
      }, 0);
    });
  }
  var PRECO_NOVO_MS = 5 * 60 * 1000;
  function initPrecoNovo() {
    if (!naHome() && !/\/precos(\.html)?$/.test(location.pathname)) return;
    devolveEscolhas();
    if (naHome()) window.addEventListener('pagehide', function () { if (!atualizando) guardaEscolhas(true); });
    var ultima = Date.now(), dispensado = '', faixa = null;
    function some() {
      if (faixa) faixa.parentNode.removeChild(faixa);
      faixa = null;
      document.body.style.paddingBottom = '';
    }
    function botao(txt, rotulo, clique) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = txt;
      if (rotulo) b.setAttribute('aria-label', rotulo);
      b.addEventListener('click', clique);
      return b;
    }
    function mostra(novo) {
      some();
      var hora = fmtData(novo).split(' ');
      var txt = document.createElement('span');
      txt.textContent = 'Saiu preço novo' + (novo.slice(0, 10) === hojeIso() ? '' : ' em ' + hora[0]) +
        (hora[1] ? ' às ' + hora[1] : '');
      faixa = document.createElement('div');
      faixa.className = 'preco-novo';
      faixa.setAttribute('role', 'status');
      faixa.appendChild(txt);
      faixa.appendChild(botao('Atualizar', '', atualiza));
      faixa.appendChild(botao('×', 'Fechar o aviso de preço novo', function () { dispensado = novo; some(); }));
      document.body.appendChild(faixa);
      document.body.style.paddingBottom = faixa.offsetHeight + 'px';   // não cobre o fim do rodapé
    }
    function confere() {
      if (Date.now() - ultima < PRECO_NOVO_MS) return;
      ultima = Date.now();
      fetch(bp + 'data/prices.json', { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          var novo = String((j && j.metadata && j.metadata.atualizado_em) || '');
          var daTela = (window.PRICES_METADATA || {}).atualizado_em || '';
          if (novo > daTela && novo > dispensado) mostra(novo);
        })
        .catch(function () { /* rede ruim: tenta na próxima volta */ });
    }
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') confere();
    });
    window.addEventListener('pageshow', function (e) { if (e.persisted) confere(); });
  }

  function initNovidades() {
    initChegadaAlerta();
    getNovidades().then(function (itens) {
      initNovidadesRodape(itens);
      initNovidadesAlerta(itens);
    });
  }

  /* ---------- ano do rodapé ----------
     O "© 2026" está escrito nas páginas; aqui ele acompanha o ano. Nunca anda pra trás:
     celular com a data errada não muda nada. */
  function initAno() {
    var ps = document.querySelectorAll('footer .foot-bottom p');
    for (var i = 0; i < ps.length; i++) {
      var no = ps[i].firstChild;
      var m = no && no.nodeType === 3 && no.nodeValue.match(/©\s*(\d{4})/);
      if (m && new Date().getFullYear() > Number(m[1])) {
        no.nodeValue = no.nodeValue.replace(m[1], new Date().getFullYear());
      }
    }
  }

  /* ---------- init ---------- */
  function init() {
    initAno();
    initBarraQuedas();
    initMenuMobile();
    initBusca();
    initCupons();
    initNovidades();
    initPrecoNovo();
    observaReveals(document);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.UI2 = {
    norm: norm, esc: esc, fmtBRL: fmtBRL, fmtData: fmtData,
    chaveNome: chaveNome, nomeLoja: nomeLoja, ytId: ytId,
    emMenorHistorico: emMenorHistorico, posRegua: posRegua,
    cupomVivo: cupomVivo, cupomML: cupomML, hojeIso: hojeIso, lidoEm: lidoEm, getQuedas: getQuedas,
    chaveBusca: chaveBusca, termosBusca: termosBusca, combina: combina,
    situacao: situacao, condicaoPreco: condicaoPreco, luz: luz, slugDe: slugDe, paginaDe: paginaDe,
    janelaAberta: janelaAberta, janelaFechada: janelaFechada,
    getNovidades: getNovidades, novidadeAtiva: novidadeAtiva, aterrissarAlerta: aterrissarAlerta,
    atualiza: atualiza, lembra: lembra,
    ligaAgora: ligaAgora, observaReveals: observaReveals, animaContadores: animaContadores,
    MOTION_OK: MOTION_OK, basePath: bp
  };
})();
