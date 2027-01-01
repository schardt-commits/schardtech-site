/* projetor-page.js — logica compartilhada das paginas /projetor/ (extraida 10/06/2026,
   auditoria T2). Substitui os blocos inline applyHeroOverlay + applyHistoryChart que
   estavam duplicados nas 69 paginas com drift entre 8 variantes.
   Cartao de preco (applyHeroOverlay): escreve quem TEM preco hoje; sem estoque, retirado,
   importado e sem leitura sao do prices-overlay.js, que roda antes.
   Historico (applyHistoryChart): refeito em 30/12/2026, explicado no comentario dele.
   Carregado com <script src="../projetor-page.js" defer> — depois de projetores-data.js
   e prices-overlay.js. Fica inline por pagina: gtag, a regua viva e PRICE_HISTORY +
   initPriceChart (window.__initStaticChart, o desenho gravado: ninguem chama mais).
   Redesign 10/06/2026: facade do YouTube (player so carrega no clique) +
   Chart.js/prices-history.json lazy via IntersectionObserver. */

(function ytFacade() {
      // Player do YouTube (~1MB+ de JS) so carrega quando o visitante clica na thumb.
      document.addEventListener('click', function(e) {
        var btn = e.target && e.target.closest ? e.target.closest('.yt-facade') : null;
        if (!btn) return;
        var id = btn.getAttribute('data-ytid');
        if (!id) return;
        var iframe = document.createElement('iframe');
        var extra = btn.getAttribute('data-ytparams');  // ex: "start=49"
        iframe.src = 'https://www.youtube.com/embed/' + encodeURIComponent(id) + '?autoplay=1' + (extra ? '&' + extra : '');
        iframe.title = btn.getAttribute('data-yttitle') || 'Vídeo do canal SchardTech';
        iframe.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture');
        iframe.setAttribute('allowfullscreen', '');
        // sem estilo inline: o iframe herda o CSS do contexto (.proj-video-wrap iframe / .video-card iframe)
        btn.parentNode.replaceChild(iframe, btn);
      }, false);

      // Aquece DNS+TLS do player no primeiro hover/toque na thumb
      var warmed = false;
      document.addEventListener('pointerover', function(e) {
        if (warmed || !e.target || !e.target.closest || !e.target.closest('.yt-facade')) return;
        warmed = true;
        ['https://www.youtube.com', 'https://www.google.com'].forEach(function(h) {
          var l = document.createElement('link');
          l.rel = 'preconnect';
          l.href = h;
          document.head.appendChild(l);
        });
      }, true);
    })();

(function applyHeroOverlay() {
      function fmtBRL(v) {
        if (v == null) return null;
        return Number(v).toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2});
      }
      function mkLabel(mk) {
        return ({aliexpress: 'AliExpress', shopee: 'Shopee', ml: 'Mercado Livre', amazon: 'Amazon'})[mk] || mk;
      }
      function fmtData(s) {
        if (!s) return null;
        var m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
        return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
      }
      function norm(s) { return String(s||'').trim().toLowerCase(); }

      // "Não chegou nesse preço?" (30/12/2026): pronto e DESLIGADO. Só ligar depois de
      // conferir no aplicativo que o AliExpress ainda funciona assim.
      var AJUDA_CUPOM_LIGADA = false;
      var AJUDA_CUPOM = [
        'Abra pelo aplicativo do AliExpress.',
        'Resgate o cupom na barra embaixo do preço.',
        'Se mesmo assim não entrar, a loja não liberou esse cupom pra sua conta.'
      ];

      function run() {
        var card = document.querySelector('.proj-price-card');
        if (!card) return;
        // Cupom NUNCA vem do HTML estático: zera o slot SSR antes de qualquer
        // bail-out (produto sem dado vivo, M7, importado, sem estoque). Só o
        // bloco mais abaixo re-renderiza, e só com cupom vindo do prices.json.
        var cupomSlotSSR = document.getElementById('projCupomSlot');
        if (cupomSlotSSR) cupomSlotSSR.innerHTML = '';
        var marca = card.dataset.marca, modelo = card.dataset.modelo;
        if (!marca || !modelo) return;
        var data = window.PROJETORES_DATA;
        if (!Array.isArray(data)) return;
        var key = norm(marca) + '|' + norm(modelo);
        var p = data.find(function(x) { return norm(x.marca)+'|'+norm(x.modelo) === key; });
        if (!p || !p.preco_atual) return;

        // A página pode estar gravada como sem estoque, retirada ou só importada (30/12/2026):
        // com preço hoje, sai tudo o que era de lá. O selo do topo quem tira é o overlay.
        // (o "if": o navegador pode ter guardado o overlay de antes, que não tinha isto)
        // Preço que o robô não leu hoje leva a data dele e não diz "ao vivo"
        var agora = new Date(), lidoEm = String(p.data_verificacao || '').slice(0, 10);
        var deHoje = !lidoEm || lidoEm >= agora.getFullYear() + '-' + ('0' + (agora.getMonth() + 1)).slice(-2) + '-' + ('0' + agora.getDate()).slice(-2);
        var venceu = condicao().tipo === 'cupom_venceu';   // na loja já está mais caro
        if (window.PRICES_CARTAO) window.PRICES_CARTAO.rotulo(card, venceu ? 'Último preço lido' :
          deHoje ? 'Melhor preço hoje' : 'Preço em ' + fmtData(lidoEm), deHoje && !venceu);
        card.classList.remove('fora');
        var importado = card.querySelector('.proj-importado');
        if (importado) importado.remove();
        var parecidos = document.getElementById('projParecidos');
        if (parecidos) { parecidos.textContent = ''; parecidos.hidden = true; }

        // Atualiza preço principal
        var brl = fmtBRL(p.preco_atual);
        if (brl) {
          var parts = brl.split(',');
          var valEl = document.getElementById('projPriceValue');
          if (valEl) valEl.innerHTML = 'R$ ' + parts[0] + '<span class="proj-price-cents">,' + parts[1] + '</span>';
        }

        // Meta: data + marketplace vencedor
        var metaEl = document.getElementById('projPriceMeta');
        if (metaEl) {
          var partsMeta = [];
          var d = fmtData(p.data_verificacao);
          if (d) partsMeta.push('Verificado em ' + d);
          if (p.marketplace_vencedor) partsMeta.push(mkLabel(p.marketplace_vencedor));
          if (partsMeta.length) metaEl.textContent = partsMeta.join(' · ');
        }

        // Condição do preço (30/12/2026): o do AliExpress já vem com o cupom descontado e
        // o da Shopee é o do Pix. A regra mora em UI2.condicaoPreco; aqui é só o jeito de
        // escrever no cartão. O HTML gravado traz o MESMO texto: mudou aqui, muda lá.
        function condicao(loja) {
          return window.UI2 && UI2.condicaoPreco ? UI2.condicaoPreco(p, loja) : {tipo: '', curto: '', frase: ''};
        }
        var cond = condicao();
        var condEl = document.getElementById('projPrecoCond');
        if (condEl) {
          var frase = cond.frase, nota = '';
          if (cond.tipo === 'pix') {
            frase = 'Preço da Shopee no Pix. ';
            nota = 'No cartão sai mais caro.';
          } else if (cond.tipo === 'cupom') {
            frase += '. ';
            nota = 'Se ele não entrar na sua conta, o preço fica mais alto.';
          } else if (cond.tipo === 'cupom_venceu') {
            nota = frase.slice(frase.indexOf('.') + 2);
            frase = frase.slice(0, frase.indexOf('.') + 2);
          }
          condEl.textContent = frase;
          if (nota) condEl.appendChild(document.createElement('small')).textContent = nota;
          condEl.hidden = !frase;
        }

        // Página gravada fora de venda não tem a régua do menor ao maior preço: refaz
        if (!card.querySelector('.regua-blk') && p.preco_min_historico && p.preco_max_historico && window.UI2) {
          var pos = Math.round(UI2.posRegua(p) * 1000) / 10 + '%';
          var antes = document.getElementById('projStoreBtns');
          if (antes) antes.insertAdjacentHTML('beforebegin',
            '<div class="regua-blk"><div class="regua"><div class="r-fill" style="width:' + pos + '"></div><div class="r-dot" style="left:' + pos + '"></div></div>' +
            '<div class="regua-labels"><span class="min" id="pjReguaMin">mín R$ ' + Math.round(p.preco_min_historico).toLocaleString('pt-BR') +
            '</span><span id="pjReguaMax">máx R$ ' + Math.round(p.preco_max_historico).toLocaleString('pt-BR') + '</span></div></div>');
        }

        // Botões de loja: ordena por preço
        // Com dado vivo (p.marketplaces, que o mergeOverlay só preenche pra produto
        // presente em produtos do prices.json) sai botão SÓ de canal com link lá,
        // igual ao montar_botoes() do _sync_card_estatico_2026_06_10.py. Antes saía
        // de qualquer ali_url/shopee_url/ml_url do projetores-data.js e canal que o
        // pipeline cortou voltava como "Ver preço" (auditoria de 24/09/2026).
        // mercado_livre e ml são o mesmo canal (alias do mergeOverlay): 1 botão só.
        // Sem dado vivo, segue o caminho antigo pelas URLs do data.js.
        var mkts = p.marketplaces || {};
        var vivo = !!p.marketplaces && typeof p.marketplaces === 'object';
        var btns = [];
        function btn(href, klass, inner, preco, loja) {
          var precoStr = preco ? 'R$ ' + Math.round(preco).toLocaleString('pt-BR') : 'Ver preço';
          // "com cupom" / "no Pix" do lado do preço de CADA loja: na que perde também, mas o
          // código do AliExpress só sai quando ele ganha (o do Mercado Livre sai sempre)
          var curto = preco ? condicao(loja).curto : '';
          return '<a href="' + href + '" target="_blank" rel="noopener nofollow sponsored" class="proj-store-btn ' + klass + '">' +
                 '<span class="store-name">' + inner + '</span>' +
                 (curto ? '<span class="store-cond">' + curto + '</span>' : '') +
                 '<span class="store-price">' + precoStr + '</span></a>';
        }
        function canal(url, mk) {
          if (!vivo) return url ? {url: url, preco: mk && mk.preco} : null;
          return (mk && mk.link) ? {url: mk.link, preco: mk.preco} : null;
        }
        var cAli = canal(p.ali_url,    mkts.aliexpress);
        var cShp = canal(p.shopee_url, mkts.shopee);
        var cMl  = canal(p.ml_url,     mkts.ml || mkts.mercado_livre);
        if (cAli) btns.push({preco: cAli.preco || Infinity, html: btn(cAli.url, 'store-ali',    '<img src="../logo ali.svg" alt="AliExpress" class="store-logo">', cAli.preco, 'aliexpress')});
        if (cShp) btns.push({preco: cShp.preco || Infinity, html: btn(cShp.url, 'store-shopee', '<img src="../logo shopee.png" alt="Shopee" class="store-logo">', cShp.preco, 'shopee')});
        if (cMl)  btns.push({preco: cMl.preco  || Infinity, html: btn(cMl.url,  'store-ml',     '<img src="../logo ml2.png" alt="" class="store-logo">Mercado Livre', cMl.preco, 'ml')});
        if (btns.length) {
          btns.sort(function(a,b) { return a.preco - b.preco; });
          if (btns.length > 1 && btns[0] && isFinite(btns[0].preco)) {
            // com o cupom vencido o botão segue na frente, mas sem o selo: a outra loja pode estar mais barata
            btns[0].html = btns[0].html
              .replace('class="proj-store-btn ', 'class="proj-store-btn store-winner ')
              .replace('<span class="store-name">', (venceu ? '' : '<span class="winner-badge">Melhor preço</span>') + '<span class="store-name">');
          }
          var slot = document.getElementById('projStoreBtns');
          if (slot) { slot.innerHTML = btns.map(function(b){return b.html;}).join(''); slot.style.display = ''; }
        }
        // O aviso de comissão acompanha os botões: sem botão de loja, sem aviso
        var comissao = document.getElementById('projComissao');
        if (comissao) comissao.hidden = !document.querySelector('#projStoreBtns .proj-store-btn');

        // Validade do cupom (campo do prices.json, etapa 2.1): "expira hoje" / "vale até
        // dd/mm". Campo ausente = null = silêncio. O pedido mínimo saiu (30/12/2026): o
        // preço publicado já passou por ele, e o cupom agora cabe numa linha só.
        var agora = new Date();
        var hojeIso = agora.getFullYear() + '-' + ('0' + (agora.getMonth() + 1)).slice(-2) + '-' + ('0' + agora.getDate()).slice(-2);
        function cupomMeta(validade) {
          if (!(validade && /^\d{4}-\d{2}-\d{2}$/.test(String(validade)))) return null;
          // só chega aqui cupom que ainda vale: data de ontem é a última madrugada dele
          if (validade <= hojeIso) return {txt: 'expira hoje', hoje: true};
          return {txt: 'vale até ' + validade.slice(8, 10) + '/' + validade.slice(5, 7), hoje: false};
        }

        // Cupom vencido não renderiza (antes só perdia o texto e deixava o código morto no
        // ar — aud. raio-X). A régua é a do UI2, a mesma da linha da condição: as duas nunca
        // discordam. Sem validade = fica.
        function cupomVale(cod, validade) {
          if (window.UI2 && UI2.cupomVivo) return UI2.cupomVivo(cod, validade);
          return !!cod && !(validade && validade < hojeIso);
        }

        // Cupons: loja + plataforma (os dois que aparecem no anúncio do AliExpress)
        var venc = p.marketplace_vencedor === 'aliexpress' && mkts.aliexpress || {};
        var cupons = [];
        // Sem fallback estático (p.ali_cupom_loja): cupom exibido vem SÓ do dado
        // vivo do checker. Fallback antigo ressuscitava código morto (aud. 11/06).
        if (cupomVale(venc.cupom, venc.cupom_validade)) cupons.push({rotulo: 'Cupom da loja', cod: venc.cupom,
          meta: cupomMeta(venc.cupom_validade)});
        if (cupomVale(venc.cupom_plataforma, venc.cupom_plataforma_validade)) cupons.push({rotulo: 'Cupom ' + mkLabel(p.marketplace_vencedor), cod: venc.cupom_plataforma,
          meta: cupomMeta(venc.cupom_plataforma_validade)});
        // O do Mercado Livre (01/01/2027) entra mesmo com outra loja ganhando: o anúncio não mostra
        // o código, e sem ele o preço do botão do Mercado Livre não existe
        var cml = window.UI2 && UI2.cupomML ? UI2.cupomML(p) : null;
        if (cml) cupons.push({rotulo: 'Cupom do Mercado Livre', cod: cml.codigo, meta: cupomMeta(cml.validade), ml: true,
          // o cupom pode acabar antes do prazo e o robô não tem como saber: diz quanto sai sem ele
          como: 'Cole na hora de pagar.' + (cml.desconto && cMl && cMl.preco ? ' Sem ele, R$ ' + Math.round(cMl.preco + cml.desconto).toLocaleString('pt-BR') + '.' : '')});
        if (cupons.length) {
          var slot = document.getElementById('projCupomSlot');
          if (slot) {
            // Uma linha só: código, validade e copiar
            slot.innerHTML = cupons.map(function(cp) {
              var metaHtml = cp.meta
                ? '<span class="proj-coupon-val' + (cp.meta.hoje ? ' hoje' : '') + '">' + cp.meta.txt + '</span>'
                : '';
              var txt = window.UI2 && UI2.esc ? UI2.esc(cp.cod) : String(cp.cod).replace(/[^\w-]/g, '');
              var cod = '<code>' + txt + '</code>';
              return '<div class="proj-coupon' + (cp.ml ? ' de-ml' : '') + '">' +
                '<span class="cup-rot">' + cp.rotulo + '</span>' +
                (cp.ml ? metaHtml + cod : cod + metaHtml) +
                '<button class="copy-btn" type="button" data-cod="' + txt + '">Copiar</button>' +
                (cp.como ? '<small>' + cp.como + '</small>' : '') +
                '</div>';
            }).join('') + (AJUDA_CUPOM_LIGADA && cond.tipo === 'cupom'
              ? '<details class="proj-ajuda-cupom"><summary>Não chegou nesse preço?</summary><ul><li>' +
                AJUDA_CUPOM.join('</li><li>') + '</li></ul></details>'
              : '');
            slot.querySelectorAll('.copy-btn').forEach(function(b) {
              b.addEventListener('click', function() {
                if (!navigator.clipboard) return; // webview antigo: sem API, sem feedback falso
                navigator.clipboard.writeText(b.getAttribute('data-cod')).then(function() {
                  b.textContent = 'Copiado!';
                  setTimeout(function() { b.textContent = 'Copiar'; }, 1800);
                }).catch(function() {});
              });
            });
          }
        }
      }

      var _waitTries = 0;
      function waitAndRun() {
        if (window.PRICES_OVERLAY_READY && typeof window.PRICES_OVERLAY_READY.then === 'function') {
          window.PRICES_OVERLAY_READY.then(run).catch(function(){ run(); });
        } else if (++_waitTries < 60) {
          setTimeout(waitAndRun, 50);
        } else {
          run();  // teto ~3s: se o overlay nunca ficou pronto, degrada pro SSR/estático
        }
      }
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', waitAndRun);
      else waitAndRun();
    })();

/* ============================================================
   Histórico de preço da página do projetor (quadro, filtros, gráfico e números).
   Refeito em 30/12/2026.

   Dados: data/prices-history.json (os últimos 120 dias, 1 ponto por dia por loja) e
   data/prices-history-completo.json (desde maio de 2026; só baixa quando alguém toca em
   "tudo", ou sozinho quando o projetor não tem preço nos 120 dias). O completo pode não
   existir: sem ele, "tudo" são os 120 dias.

   O que está gravado no HTML (frase, números, botões e o desenho do __initStaticChart) é da
   data em que a página foi feita e envelhece. Aqui ele nunca aparece: o bloco começa em
   "Carregando" e só mostra o que veio dos arquivos de hoje. O __initStaticChart não é mais
   chamado: os dois desenhos disputavam o mesmo canvas e os mesmos botões.

   window.HISTORICO_PRECO = {menor120, menor120_em} e o evento 'historico-pronto' (no
   document) avisam quem precisa do menor preço dos últimos 4 meses.
   ============================================================ */
(function applyHistoryChart() {
      var LOJAS = {
        aliexpress: { nome: 'AliExpress',    no: 'no AliExpress',    cor: '#5BC8EE' },
        shopee:     { nome: 'Shopee',        no: 'na Shopee',        cor: '#FF7A45' },
        ml:         { nome: 'Mercado Livre', no: 'no Mercado Livre', cor: '#FFD93D' }
      };
      var PRAZO_MS = 20000;      // internet que não responde: melhor dizer que não deu do que esperar pra sempre
      var POUCOS_DIAS = 7;       // com menos dias que isso, média e mínimo não dizem nada
      var DIAS_NORMAL = 14;      // dias com preço que dizem quanto o projetor custava antes de sair

      function norm(s) { return String(s || '').trim().toLowerCase(); }
      // \u00a0: espaço que não quebra. Em celular estreito o "R$" ficava numa linha e o número na outra
      function fmtBRL(v) { return 'R$\u00a0' + Number(v).toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2}); }
      function porData(a, b) { return String(a.data || '').localeCompare(String(b.data || '')); }
      function temPontos(m) { return !!(m && m.pontos && m.pontos.length); }

      /* Dia é sempre texto ISO ("2026-12-30"). Conta de dias ao MEIO-DIA: em fuso com horário
         de verão à meia-noite, o laço pulava o dia de hoje. */
      function diaDo(p) { return String(p.data || '').slice(0, 10); }
      function dois(n) { return ('0' + n).slice(-2); }
      function iso(d) { return d.getFullYear() + '-' + dois(d.getMonth() + 1) + '-' + dois(d.getDate()); }
      function hojeIso() { return iso(new Date()); }
      function meioDia(dia) { return new Date(dia + 'T12:00:00'); }
      function somaDias(dia, n) { var d = meioDia(dia); d.setDate(d.getDate() + n); return iso(d); }
      function diasEntre(de, ate) { return Math.round((meioDia(ate) - meioDia(de)) / 86400000); }
      // "2026-05-14" -> "14/05"; com o ano quando pedem, ou quando não é o ano de hoje
      function dataBR(dia, comAno) {
        return dia.slice(8, 10) + '/' + dia.slice(5, 7) +
          (comAno || dia.slice(0, 4) !== hojeIso().slice(0, 4) ? '/' + dia.slice(0, 4) : '');
      }
      function mediana(valores) {
        var v = valores.slice().sort(function(a, b) { return a - b; }), m = v.length >> 1;
        return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
      }

      function chaveDoCard() {
        var card = document.querySelector('.proj-price-card');
        return card ? norm(card.dataset.marca) + '|' + norm(card.dataset.modelo) : '';
      }
      // Produto da página em window.PROJETORES_DATA, já mesclado com o preço do dia
      function produtoDoCard() {
        var data = window.PROJETORES_DATA, key = chaveDoCard();
        if (!Array.isArray(data)) return null;
        for (var i = 0; i < data.length; i++) {
          if (norm(data[i].marca) + '|' + norm(data[i].modelo) === key) return data[i];
        }
        return null;
      }
      // As chaves dos arquivos são "Marca|Modelo", sem combinar maiúscula com a página. Ponto sem
      // data ou sem preço de verdade fica de fora: um só já escreveria uma data sem sentido na tela.
      function acharModelo(modelos) {
        var key = chaveDoCard();
        for (var k in modelos) {
          if (norm(k) !== key || !modelos[k] || !modelos[k].pontos) continue;
          modelos[k].pontos = modelos[k].pontos.filter(function(p) {
            return p && p.preco > 0 && /^\d{4}-\d{2}-\d{2}/.test(p.data || '');
          });
          return modelos[k];
        }
        return null;
      }

      /* ---------- o que aparece no bloco ----------
         data-hist no .price-chart-wrap (o CSS faz o resto):
           espera       só o quadro; o lugar do resto fica guardado
           numeros      quadro e números; o gráfico ainda está baixando
           pronto       tudo
           sem-grafico  o Chart.js não veio: quadro e números
           so-quadro    não há o que desenhar */
      function bloco() { return document.querySelector('.price-chart-wrap'); }
      function mostra(estado) {
        var b = bloco();
        if (b) b.setAttribute('data-hist', estado);
      }
      /* O bloco muda de altura quando os dados chegam (com a frase da promoção cresce quase 200 px, só
         com o quadro encolhe uns 600). Com internet lenta a pessoa já passou por ele, e o texto que ela
         está lendo pulava: a tela anda junto. Não mexe se ela ainda não passou, nem no meio da rolagem
         (cortaria o embalo do dedo). Chrome e Firefox (overflow-anchor) já seguram a tela quando a seção
         inteira ficou pra cima, e mexer aí tiraria do lugar quem chega do Google num trecho da página. */
      var temAncora = !!(window.CSS && CSS.supports && CSS.supports('overflow-anchor', 'auto'));
      var rolouEm = 0, fuiEu = false;
      function semPular(escreve) {
        var b = bloco(), secao = b && b.closest ? b.closest('section') : null;
        var fim = b ? b.getBoundingClientRect().bottom : 0;
        var seguraSozinho = temAncora && !!secao && secao.getBoundingClientRect().bottom <= 0;
        var volta = escreve();
        var mudou = b ? b.getBoundingClientRect().bottom - fim : 0;
        if (fim < 0 && mudou && !seguraSozinho && !devolvida && Date.now() - rolouEm > 150) {
          fuiEu = true;
          window.scrollBy({ top: mudou, behavior: 'instant' });
        }
        return volta;
      }
      /* Quem põe a página no lugar na chegada é o navegador, e até a pessoa mexer vale o lugar dele:
         - recarregou, ou voltou e o celular tinha descartado a aba: ele devolve a posição de quando a
           página já estava montada, e segurar o texto da tela enquanto o bloco se monta tiraria ela dali;
         - veio do Google num trecho da página: vai direto, sem a rolagem suave do site. O destino dela é
           calculado na saída, e com o bloco encolhendo no caminho a página parava depois do trecho. */
      var devolvida = false;
      function respeitaChegada() {
        var nav = window.performance && performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
        var raiz = document.documentElement;
        devolvida = !!nav && (nav.type === 'reload' || nav.type === 'back_forward');
        if (devolvida) raiz.style.overflowAnchor = 'none';
        raiz.style.scrollBehavior = 'auto';
        ['touchstart', 'wheel', 'keydown', 'mousedown'].forEach(function(gesto) {
          window.addEventListener(gesto, function() {
            devolvida = false;
            raiz.style.overflowAnchor = raiz.style.scrollBehavior = '';
          }, { passive: true, once: true });
        });
      }
      function quadro(classe, titulo, sub) {
        var el = document.getElementById('priceStatus');
        if (!el) return null;
        el.className = 'price-status ' + classe;
        el.innerHTML = '<span class="ps-icon" aria-hidden="true"></span><div><strong>' + titulo + '</strong>' +
          (sub ? '<span class="ps-sub">' + sub + '</span>' : '') + '</div>';
        return el.lastChild;
      }
      function indisponivel() {
        quadro('neutral', 'Histórico indisponível agora');
        mostra('so-quadro');
      }
      // "Coleta automática 4 vezes por dia" não cabe em quem está sem preço há meses
      function escondeFraseDaColeta() {
        var b = bloco(), sec = b && b.closest ? b.closest('section') : null;
        var frase = sec && sec.querySelector('.sec-sub');
        if (frase) frase.style.display = 'none';
      }

      /* ---------- arquivos ---------- */
      function buscaJson(arquivo) {
        var opts = {}, timer = null;
        if (typeof AbortController === 'function') {
          var ctrl = new AbortController();
          opts.signal = ctrl.signal;
          timer = setTimeout(function() { ctrl.abort(); }, PRAZO_MS);
        }
        // cache padrão de propósito: os 10 minutos do servidor cobrem as 4 rodadas do dia
        return fetch((window.SITE_BASE_PATH || '../') + 'data/' + arquivo, opts)
          .then(function(r) { return r.ok ? r.json() : null; })
          .catch(function() { return null; })
          .then(function(j) {
            clearTimeout(timer);
            // sem projetor nenhum dentro é rodada que falhou no meio: vale como arquivo fora do ar
            return j && j.modelos && Object.keys(j.modelos).length ? j : null;
          });
      }
      var _completo = null;
      function completo() {
        if (!_completo) {
          _completo = buscaJson('prices-history-completo.json').then(function(j) {
            if (!j) _completo = null;   // falhou: o próximo toque em "tudo" tenta de novo
            return j;
          });
        }
        return _completo;
      }
      var _chart = null;
      function carregaChart() {
        if (!_chart) {
          _chart = new Promise(function(pronto) {
            function veio() { pronto(typeof Chart !== 'undefined'); }
            if (typeof Chart !== 'undefined') { veio(); return; }
            var s = document.querySelector('script[src*="chart.umd.min.js"]');
            if (!s) {
              s = document.createElement('script');
              s.src = (window.SITE_BASE_PATH || '../') + 'chart.umd.min.js';
              document.head.appendChild(s);
            }
            s.addEventListener('load', veio);
            s.addEventListener('error', veio);
            setTimeout(veio, PRAZO_MS);
          });
        }
        return _chart;
      }
      // O Chart.js mede o texto do eixo uma vez só: desenhando antes de a fonte chegar, o "R$" sai cortado
      function fontePronta() {
        if (!document.fonts || !document.fonts.load) return Promise.resolve();
        return Promise.race([
          document.fonts.load('400 12px "IBM Plex Mono"'),
          new Promise(function(segue) { setTimeout(segue, 1500); })
        ]).catch(function() {});
      }
      // O quadro precisa saber se o projetor está à venda, e quem sabe é o prices-overlay.js.
      // Sem o script dele, espera uns 3 s e segue sem o preço do dia.
      function precoDoDia() {
        return new Promise(function(pronto) {
          var voltas = 0;
          (function tenta() {
            var r = window.PRICES_OVERLAY_READY;
            if (r && typeof r.then === 'function') { r.then(pronto, pronto); setTimeout(pronto, PRAZO_MS); }
            else if (++voltas < 60) setTimeout(tenta, 50);
            else pronto();
          })();
        });
      }

      // Menor preço de qualquer loja nos últimos 120 dias, pra quem mais precisar na página
      function publicaMenor(m) {
        var melhor = null, prod = produtoDoCard();
        function concorre(preco, dia) {
          if (!(preco > 0)) return;
          if (!melhor || preco < melhor.preco || (preco === melhor.preco && dia > melhor.dia)) melhor = { preco: preco, dia: dia };
        }
        m.pontos.forEach(function(p) { concorre(p.preco, diaDo(p)); });
        // queda de manhã que voltou à tarde não vira ponto (o dia guarda só o último preço)
        if (m.min_real && String(m.min_real.data || '').slice(0, 10) >= somaDias(hojeIso(), -120)) {
          concorre(m.min_real.preco, String(m.min_real.data).slice(0, 10));
        }
        if (prod && prod.preco_atual) concorre(prod.preco_atual, String(prod.data_verificacao || hojeIso()).slice(0, 10));
        if (!melhor) return;
        window.HISTORICO_PRECO = { menor120: melhor.preco, menor120_em: melhor.dia };
        try { document.dispatchEvent(new CustomEvent('historico-pronto')); } catch (e) { /* navegador sem CustomEvent */ }
      }

      var _dados = null;
      function dados() {
        if (!_dados) {
          _dados = Promise.all([buscaJson('prices-history.json'), precoDoDia()]).then(function(r) {
            var j = r[0], m = j ? acharModelo(j.modelos) : null;
            if (temPontos(m)) publicaMenor(m);
            return { arquivo: j, modelo: m };
          });
        }
        return _dados;
      }

      /* ---------- contas ---------- */
      // parado = série de quem não tem preço há mais de 4 meses; inteiro = veio do arquivo completo
      function resume(h, parado, inteiro) {
        var pontos = h.pontos.slice().sort(porData), menorDoDia = {};
        pontos.forEach(function(p) {
          var d = diaDo(p);
          if (menorDoDia[d] == null || p.preco < menorDoDia[d]) menorDoDia[d] = p.preco;
        });
        var dias = Object.keys(menorDoDia).sort();
        var doDia = dias.map(function(d) { return menorDoDia[d]; });
        // dias desde a última volta: buraco de mais de 15 dias é outra época, com outro preço
        var volta = dias.length - 1;
        while (volta > 0 && diasEntre(dias[volta - 1], dias[volta]) <= 15) volta--;
        // média dos menores preços de cada dia: a régua do quadro (31/05/2026)
        var media = doDia.reduce(function(s, p) { return s + p; }, 0) / doDia.length;
        var primeiro = dias[0], ultimo = dias[dias.length - 1], hoje = hojeIso();
        var prod = produtoDoCard();
        var aVenda = !!(prod && prod.preco_atual) && !parado;
        // o preço do cartão, e não o do histórico: os dois arquivos têm cache diferente
        var atual = aVenda ? prod.preco_atual : null;
        var poucos = !parado && dias.length < POUCOS_DIAS && diasEntre(ultimo, hoje) <= 2;
        var temPassado = !parado && !!h.desde && h.desde < primeiro;   // há preço antes, no arquivo completo

        /* "Mínimo histórico" = o menor preço que o site publicou, desde sempre. "Máximo histórico" = o
           maior que durou pelo menos 3 dias. São os números da régua do cartão, e quem está fora de
           venda usa os do histórico (min_real e max_real). Só valem quando a conta deu certo na rodada
           (minimo_publicado.ok e origem diferente de "serie"): sem isso, os da janela de 120 dias,
           porque o máximo antigo do prices.json tem leitura que nunca foi preço do site. */
        var conta = (window.PRICES_METADATA || {}).minimo_publicado;
        var daRegua = aVenda && !!(conta && conta.ok);
        var real = h.min_real && h.min_real.preco > 0 && h.min_real.origem !== 'serie' ? h.min_real : null;
        var menor = daRegua && prod.preco_min_historico > 0 ? prod.preco_min_historico : (real ? real.preco : h.min);
        var durou = daRegua && prod.preco_max_historico > 0 ? prod.preco_max_historico
          : (real && h.max_real && h.max_real.preco > 0 ? h.max_real.preco : 0);
        var maior = durou || h.max;
        var jaTeve = temPassado || !!(real && String(real.data || primeiro).slice(0, 10) < primeiro);
        if (aVenda) { menor = Math.min(menor, atual); maior = Math.max(maior, atual); }
        // Poucos dias com o preço pulando: o que durou ficava menor que a média do lado dele. Aí vale o
        // maior preço do dia. (À venda o máximo é o da régua do cartão, e a linha de baixo explica.)
        else if (durou && durou < media) { durou = 0; maior = Math.max.apply(null, doDia); }

        return {
          pontos: pontos, primeiro: primeiro, ultimo: ultimo, nDias: dias.length, parado: !!parado,
          prod: prod, aVenda: aVenda, atual: atual, diasDesde: diasEntre(ultimo, hoje),
          ultimoPreco: menorDoDia[ultimo], media: media, doDia: doDia, desdeAVolta: doDia.slice(volta),
          menor: menor, maior: maior, real: real && Math.abs(menor - real.preco) < 0.005 ? real : null,
          maiorDeTresDias: durou > 0,
          // arquivo de preços sem a conta do menor publicado: menor e maior são só os da janela
          daJanela: !daRegua && !real && !inteiro && !parado,
          menorDaSerie: h.min, maiorDaSerie: h.max, plano: (h.max - h.min) < 0.5,
          temPassado: temPassado,
          /* Fora de venda há quase 4 meses: a janela já não tem os 14 dias que dizem o preço normal, e
             o que sobrou nela pode ser só o pico do fim. Aí o bloco é feito com o histórico inteiro. */
          resto: !inteiro && !aVenda && temPassado && dias.length < DIAS_NORMAL,
          // menos de 7 dias de coleta, ainda em andamento: média e mínimo não dizem nada. Volta ao
          // normal sozinho no 7º dia. novo = nunca teve preço antes; voltou = ficou meses sem preço
          novo: poucos && !jaTeve, voltou: poucos && jaTeve
        };
      }

      /* AliExpress fora de promoção. O mesmo projetor tem dois preços lá: um nos dias de promoção e
         outro, bem mais caro, no resto do mês. A frase só entra com certeza (na dúvida, nada) e
         nunca dá data:
           - o AliExpress é quem está ganhando, e o preço foi lido hoje;
           - menos de 1 em cada 10 projetores está com cupom do próprio AliExpress (com promoção no
             ar, quase todos estão);
           - nos últimos 60 dias o preço dele ficou em dois degraus separados: 7 dias ou mais em cada
             um, nada no meio, o de cima pelo menos 15% mais caro; e hoje está no de cima;
           - ele desceu no último mês, e em todo começo de mês desse período. */
      function aliSemPromocao(r) {
        var hoje = hojeIso(), p = r.prod;
        if (!window.UI2 || !r.aVenda || p.marketplace_vencedor !== 'aliexpress') return false;
        if (String(p.data_verificacao || '').slice(0, 10) !== hoje || hoje.slice(8) <= '05') return false;

        var noAli = 0, comCupom = 0;
        (window.PROJETORES_DATA || []).forEach(function(x) {
          var a = x.preco_atual && x.marketplaces && x.marketplaces.aliexpress;
          if (!a || !a.preco) return;
          noAli++;
          if (UI2.cupomVivo(a.cupom_plataforma, a.cupom_plataforma_validade)) comCupom++;
        });
        if (noAli < 8 || comCupom / noAli >= 0.1) return false;

        var desde = somaDias(hoje, -59), porDia = {};
        r.pontos.forEach(function(x) { if (x.loja === 'aliexpress' && diaDo(x) >= desde) porDia[diaDo(x)] = x.preco; });
        var dias = Object.keys(porDia);
        if (dias.length < 40 || !porDia[hoje]) return false;
        var v = dias.map(function(d) { return porDia[d]; }).sort(function(a, b) { return a - b; });
        var corte = 0, folga = 0;
        for (var i = 7; i <= v.length - 7; i++) {
          if (v[i] / v[i - 1] - 1 > folga) { folga = v[i] / v[i - 1] - 1; corte = i; }
        }
        if (folga < 0.05 || mediana(v.slice(corte)) / mediana(v.slice(0, corte)) < 1.15) return false;
        if (porDia[hoje] < v[corte]) return false;

        var embaixo = function(d) { return porDia[d] < v[corte]; };
        var ha30 = somaDias(hoje, -29);
        if (dias.filter(function(d) { return d >= ha30 && embaixo(d); }).length < 5) return false;
        var comecos = {};
        dias.forEach(function(d) {
          if (d.slice(8) <= '05') comecos[d.slice(0, 7)] = comecos[d.slice(0, 7)] || embaixo(d);
        });
        var meses = Object.keys(comecos);
        return meses.length > 0 && meses.every(function(m) { return comecos[m]; });
      }
      function poeAvisoDePromocao(corpo) {
        var linha = document.createElement('div');
        linha.className = 'ph-promo';
        var frase = document.createElement('span');
        frase.textContent = 'A promoção grande do AliExpress não está valendo hoje. Costuma voltar no começo do mês.';
        linha.appendChild(frase);
        // o botão leva pro aviso de preço do cartão; se ele não existir, fica só a frase
        if (document.querySelector('.proj-price-card .alerta-preco') && window.UI2 && UI2.aterrissarAlerta) {
          var b = document.createElement('button');
          b.type = 'button';
          b.className = 'ph-avisa';
          b.textContent = 'Me avisa quando baixar';
          b.addEventListener('click', function() { UI2.aterrissarAlerta('historico_promocao'); });
          linha.appendChild(b);
        }
        corpo.appendChild(linha);
      }

      /* ---------- quadro e números ---------- */
      /* Último preço de quem saiu. O do último dia pode não ser quanto ele custava: se fugir mais de
         40% do normal dos últimos 14 dias com preço, vale o normal. Mesma regra do que está gravado no
         cartão. */
      function fraseDoUltimo(r, comData, saida) {
        if (r.resto) return '';
        var normal = mediana(r.desdeAVolta.slice(-DIAS_NORMAL));
        if (r.desdeAVolta.length > 3 && Math.abs(r.ultimoPreco / normal - 1) > 0.4) {
          return 'Antes de ' + (saida || 'acabar') + ' custava perto de R$\u00a0' +
            (Math.round(normal / 10) * 10).toLocaleString('pt-BR') + '.';
        }
        return 'Último preço visto: ' + fmtBRL(r.ultimoPreco) + (comData ? ', em ' + dataBR(r.ultimo, r.parado) : '') + '.';
      }
      function escreveQuadro(r) {
        var motivo = !r.aVenda && r.prod ? norm(r.prod.indisponivel_motivo) : '';
        var desde = dataBR(r.ultimo);
        if (r.parado) { quadro('neutral', 'Sem preço há mais de 4 meses', fraseDoUltimo(r, true)); return; }
        // Quem não está à venda (ou o preço é de 3 dias atrás ou mais) não ganha "Atualmente" nem
        // comparação com a média: o último ponto é leitura velha, não preço de hoje.
        if (!r.aVenda || r.diasDesde > 2) {
          if (motivo === 'indisponivel') quadro('neutral', 'Anúncio retirado', fraseDoUltimo(r, true, 'sair'));
          else if (motivo === 'sem_estoque_br') quadro('neutral', 'Sem estoque desde ' + desde, fraseDoUltimo(r));
          else if (motivo === 'sem_estoque_importado') quadro('neutral', 'Sem estoque nacional desde ' + desde, fraseDoUltimo(r));
          else quadro('neutral', 'Último preço visto: ' + fmtBRL(r.ultimoPreco) + ' em ' + desde);
          return;
        }
        if (window.UI2 && UI2.condicaoPreco && UI2.condicaoPreco(r.prod).tipo === 'cupom_venceu') {
          quadro('neutral', 'Último preço visto: ' + fmtBRL(r.atual) + ' em ' + desde, 'Foi lido com um cupom que já venceu.');
          return;
        }
        var agora = (r.diasDesde > 0 ? 'Em ' + desde + ' estava em ' : 'Atualmente em ') + fmtBRL(r.atual) + '. ';
        if (r.novo) {
          quadro('neutral', 'Preço monitorado desde ' + dataBR(r.primeiro, true), agora + (r.nDias < 2
            ? 'Primeiro dia de coleta, ainda pouco pra falar em média.' : r.plano
            ? 'Sem variação nos ' + r.nDias + ' dias de coleta até agora.'
            : r.nDias + ' dias de coleta, ainda pouco pra falar em média.'));
          return;
        }
        if (r.voltou) {
          quadro('neutral', 'Voltou a ter preço há poucos dias', agora + 'Ainda é pouco pra falar em média.');
          return;
        }
        var dist = (r.atual / r.media - 1) * 100;
        var sub = agora + 'Média histórica: ' + fmtBRL(r.media) + '.';
        var corpo;
        if (dist <= -3) corpo = quadro('good', Math.abs(Math.round(dist)) + '% abaixo da média histórica', sub);
        else if (dist < 5) corpo = quadro('neutral', 'Preço no patamar médio', sub);
        else corpo = quadro('bad', '+' + Math.round(dist) + '% acima da média histórica', sub);
        if (corpo && dist > -3 && aliSemPromocao(r)) poeAvisoDePromocao(corpo);
      }
      function escreveNumeros(r) {
        var grade = document.querySelector('.price-stats-grid');
        if (!grade) return;
        function caixa(classe, rotulo, valor, dica) {
          return '<div class="price-stat' + classe + '"' + (dica ? ' title="' + dica + '"' : '') + '>' +
            '<div class="label">' + rotulo + '</div><div class="val">' + valor + '</div></div>';
        }
        if (r.novo) {
          grade.innerHTML = caixa('', 'Monitorado desde', dataBR(r.primeiro, true)) +
            caixa('', 'Dias com coleta', r.nDias) +
            caixa('', r.plano ? 'Preço até agora' : 'Faixa até agora',
              fmtBRL(r.menorDaSerie) + (r.plano ? '' : ' a ' + fmtBRL(r.maiorDaSerie)));
          return;
        }
        // passar o mouse no mínimo diz o dia e a loja
        var quando = r.real ? String(r.real.data || '').slice(0, 10) : '';
        var dicaMin = /^\d{4}-\d{2}-\d{2}$/.test(quando)
          ? 'em ' + dataBR(quando, true) + (LOJAS[r.real.loja] ? ' ' + LOJAS[r.real.loja].no : '') : '';
        grade.innerHTML = caixa(' min', r.daJanela ? 'Menor em 4 meses' : 'Mínimo histórico', fmtBRL(r.menor), dicaMin) +
          (r.voltou ? caixa('', 'Dias com coleta', r.nDias) : caixa('', 'Preço médio', fmtBRL(r.media))) +
          caixa(' max', r.daJanela ? 'Maior em 4 meses' : 'Máximo histórico', fmtBRL(r.maior), r.maiorDeTresDias ? 'sem contar pico de poucos dias' : '');
        explicaMaximo(r, r.pontos);
      }
      // Mais de 3 vezes o "Máximo histórico" é leitura errada de uma loja, que nunca foi preço do site:
      // em "tudo" ela espremia o resto do gráfico embaixo
      function semLeituraErrada(r, pontos) {
        return r.maiorDeTresDias ? pontos.filter(function(p) { return p.preco <= r.maior * 3; }) : pontos;
      }
      // O gráfico passa bem do máximo (pico que durou pouco, ou a loja mais cara), ou a média passa
      // dele: sem explicar, um desmente o outro. Roda de novo quando o "tudo" traz os meses de antes
      function explicaMaximo(r, pontos) {
        var grade = document.querySelector('.price-stats-grid'), lojas = {};
        if (!grade || !r.maiorDeTresDias) return;
        var passa = semLeituraErrada(r, pontos).filter(function(p) { lojas[p.loja] = 1; return p.preco > r.maior * 1.1; });
        if (!passa.length && r.media <= r.maior) return;
        var nota = grade.querySelector('.ph-nota') || document.createElement('p');
        nota.className = 'ph-nota';
        nota.textContent = (Object.keys(lojas).length > 1 ? 'Os três números olham o menor preço de cada dia entre as lojas. ' : '') +
          'Pico de poucos dias não conta como máximo.';
        grade.appendChild(nota);
      }

      /* ---------- gráfico e filtros ----------
         opts.passado  pontos do arquivo completo (chegaram depois de um toque em "tudo")
         opts.periodo  período que a pessoa já tinha escolhido (0 = tudo)
         opts.loja     loja que a pessoa já tinha escolhido */
      function desenha(r, opts) {
        var canvas = document.getElementById('priceChart');
        if (!canvas) return;
        /* Do completo só entra o PASSADO, antes do 1º dia da janela; dali pra frente vale a janela.
           Os dois arquivos têm cache de 10 minutos e podem vir de rodadas diferentes: sem isso o
           último ponto do gráfico desmentia o quadro. O quadro e os números não mudam. */
        var pontos = !opts.passado ? r.pontos : opts.passado.filter(function(p) { return diaDo(p) < r.primeiro; })
          .sort(porData).concat(r.pontos);
        pontos = semLeituraErrada(r, pontos);
        if (opts.passado) explicaMaximo(r, pontos);

        // Um rótulo por DIA, com ou sem preço: dia sem preço fica vazio em vez de emendar a linha.
        // Vai até hoje; a série de quem parou há meses termina no último dia com preço.
        var hoje = hojeIso(), dias = [];
        var fim = r.parado || hoje < r.ultimo ? r.ultimo : hoje;
        for (var d = meioDia(diaDo(pontos[0])), ate = meioDia(fim); d <= ate; d.setDate(d.getDate() + 1)) dias.push(iso(d));
        // com mais de 1 ano de série o dd/mm se repete: aí entra o ano
        var comAno = dias.length > 365;
        var rotulos = dias.map(function(dia) {
          return dia.slice(8, 10) + '/' + dia.slice(5, 7) + (comAno ? '/' + dia.slice(2, 4) : '');
        });

        // Série de cada loja: o ÚLTIMO preço dela em cada dia
        var lojas = Object.keys(LOJAS).filter(function(l) { return pontos.some(function(p) { return p.loja === l; }); });
        var series = {};
        lojas.forEach(function(l) {
          var doDia = {};
          pontos.forEach(function(p) { if (p.loja === l) doDia[diaDo(p)] = p.preco; });
          series[l] = dias.map(function(dia) { return doDia[dia] == null ? null : doDia[dia]; });
        });

        function fatia(lista, n) { return n > 0 ? lista.slice(-n) : lista; }
        function lojaTemPonto(l, n) { return fatia(series[l], n).some(function(v) { return v != null; }); }
        function janelaTemPonto(n) { return lojas.some(function(l) { return lojaTemPonto(l, n); }); }

        // Período: com mais de 35 dias abre em 30 (a série inteira espremida não se lê). Sem preço
        // nos últimos 30 dias, abre em "tudo", senão saía um gráfico vazio de R$ 0 a R$ 1.
        var temPeriodos = dias.length > 35 && !r.parado;
        var periodo = typeof opts.periodo === 'number' ? opts.periodo : (temPeriodos ? 30 : 0);
        if (periodo > 0 && !janelaTemPonto(periodo)) periodo = 0;
        var escolhido = opts.periodo;                    // indefinido enquanto ninguém tocou num período
        var loja = opts.loja || '';                      // '' = todas
        if (loja && (lojas.indexOf(loja) < 0 || !lojaTemPonto(loja, periodo))) loja = '';

        // As linhas do menor preço e da média acompanham os números de baixo
        var temMenor = !r.novo, temMedia = !r.novo && !r.voltou;

        function limitesY() {
          var v = [];
          lojas.forEach(function(l) {
            if (loja && loja !== l) return;
            fatia(series[l], periodo).forEach(function(x) { if (x != null) v.push(x); });
          });
          if (!v.length) return {};
          var baixo = Math.min.apply(null, v) * 0.96;
          // no "tudo" a linha do menor preço sempre aparece: ele pode ser uma queda de manhã, que o
          // ponto do dia (o último preço) não guarda
          if (periodo === 0 && !loja && temMenor && r.menor > 0) baixo = Math.min(baixo, r.menor * 0.98);
          return { min: baixo, max: Math.max.apply(null, v) * 1.04 };
        }

        function montaDatasets() {
          var ds = lojas.map(function(l) {
            return {
              label: LOJAS[l].nome,
              data: fatia(series[l], periodo),
              hidden: !!loja && loja !== l,
              borderColor: LOJAS[l].cor,
              pointBackgroundColor: LOJAS[l].cor,
              pointBorderColor: 'rgba(9,12,17,0.6)',
              pointBorderWidth: 2,
              pointRadius: 0,          // sem bolinha na linha: o toque acha o ponto pelo hitRadius
              pointHoverRadius: 7,
              pointHitRadius: 16,
              borderWidth: 2.5,
              tension: 0.25,
              spanGaps: true,          // buraco de coleta sai TRACEJADO
              segment: {
                borderDash: function(s) { return (s.p0.skip || s.p1.skip) ? [5, 5] : undefined; }
              }
            };
          });
          // Degradê sob as linhas. Loja única = mais presente; com 2 ou mais o topo cai pra
          // sobreposição não virar lama.
          var alphaTopo = ds.length === 1 ? '30' : '12';
          ds.forEach(function(d0) {
            var cor = d0.borderColor;
            d0.fill = 'origin';
            d0.backgroundColor = function(c) {
              var area = c.chart.chartArea;
              if (!area) return cor + '14';
              var g = c.chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
              g.addColorStop(0, cor + alphaTopo);
              g.addColorStop(1, cor + '00');
              return g;
            };
          });
          return ds;
        }

        var FONTE = '"IBM Plex Mono", monospace';
        // Linha horizontal tracejada com nome (o menor já visto e a média)
        function linhaDe(valor, id, estilo) {
          return {
            id: id,
            afterDatasetsDraw: function(chart) {
              var ctx = chart.ctx, area = chart.chartArea, y = chart.scales.y.getPixelForValue(valor);
              if (y < area.top || y > area.bottom) return;
              ctx.save();
              ctx.setLineDash(estilo.traco);
              ctx.strokeStyle = estilo.corLinha;
              ctx.lineWidth = estilo.grossura;
              ctx.beginPath();
              ctx.moveTo(area.left, y);
              ctx.lineTo(area.right, y);
              ctx.stroke();
              // contorno da cor do fundo: o nome cai em cima da linha do preço e tem que dar pra ler
              ctx.font = '600 12px ' + FONTE;
              ctx.textAlign = estilo.lado;
              ctx.setLineDash([]);
              ctx.lineJoin = 'round';
              ctx.lineWidth = 4;
              ctx.strokeStyle = '#0F1520';
              ctx.fillStyle = estilo.corTexto;
              var x = estilo.lado === 'right' ? area.right - 6 : area.left + 6;
              ctx.strokeText(estilo.nome, x, y - 6);
              ctx.fillText(estilo.nome, x, y - 6);
              ctx.restore();
            }
          };
        }
        var linhaDoMenor = linhaDe(r.menor, 'minLine', { nome: r.daJanela ? '▼ menor em 4 meses' : '▼ menor já visto', lado: 'right', traco: [4, 4], grossura: 1.2,
          corLinha: 'rgba(91,217,160,0.55)', corTexto: 'rgba(91,217,160,0.95)' });
        var linhaDaMedia = linhaDe(r.media, 'mediaLine', { nome: 'média', lado: 'left', traco: [2, 5], grossura: 1,
          corLinha: 'rgba(234,234,234,0.30)', corTexto: 'rgba(234,234,234,0.55)' });

        // Linha vertical tracejada acompanhando o dedo ou o mouse
        var linhaDoDia = {
          id: 'crosshair',
          afterDatasetsDraw: function(chart) {
            var atv = chart.tooltip && chart.tooltip.getActiveElements ? chart.tooltip.getActiveElements() : [];
            if (!atv.length) return;
            var ctx = chart.ctx, area = chart.chartArea, x = atv[0].element.x;
            if (x < area.left || x > area.right) return;
            ctx.save();
            ctx.setLineDash([3, 4]);
            ctx.strokeStyle = 'rgba(238, 243, 250, 0.22)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x, area.top);
            ctx.lineTo(x, area.bottom);
            ctx.stroke();
            ctx.restore();
          }
        };
        // Ponto final com halo: marca o último preço de cada loja na tela
        var ultimoPonto = {
          id: 'ultimoPonto',
          afterDatasetsDraw: function(chart) {
            chart.data.datasets.forEach(function(ds, i) {
              if (!chart.isDatasetVisible(i)) return;
              var idx = ds.data.length - 1;
              while (idx >= 0 && ds.data[idx] == null) idx--;
              var el = idx >= 0 ? chart.getDatasetMeta(i).data[idx] : null;
              if (!el) return;
              var ctx = chart.ctx;
              ctx.save();
              ctx.fillStyle = ds.borderColor + '2E';
              ctx.beginPath(); ctx.arc(el.x, el.y, 9, 0, Math.PI * 2); ctx.fill();
              ctx.fillStyle = ds.borderColor;
              ctx.strokeStyle = 'rgba(9,12,17,0.8)';
              ctx.lineWidth = 2;
              ctx.beginPath(); ctx.arc(el.x, el.y, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
              ctx.restore();
            });
          }
        };

        var antigo = Chart.getChart(canvas);
        if (antigo) antigo.destroy();
        var lim = limitesY();
        var chart = new Chart(canvas.getContext('2d'), {
          type: 'line',
          data: { labels: fatia(rotulos, periodo), datasets: montaDatasets() },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            // 'index': tocar num dia mostra TODAS as lojas daquele dia juntas
            interaction: { mode: 'index', intersect: false },
            animation: { duration: 700, easing: 'easeOutCubic' },
            layout: { padding: { top: 20, right: 10, left: 0, bottom: 0 } },
            plugins: {
              legend: { display: false },
              tooltip: {
                backgroundColor: 'rgba(15,21,32,0.97)',
                titleColor: '#EEF3FA',
                titleFont: { family: FONTE, weight: '600', size: 12 },
                bodyColor: '#EEF3FA',
                bodyFont: { family: FONTE, size: 12 },
                cornerRadius: 8,
                caretSize: 6,
                padding: 12,
                borderColor: 'rgba(91,200,238,0.30)',
                borderWidth: 1,
                displayColors: true,
                boxPadding: 4,
                callbacks: {
                  title: function(items) { return items.length ? 'Dia ' + dataBR(fatia(dias, periodo)[items[0].dataIndex]) : ''; },
                  label: function(item) {
                    if (item.parsed.y == null) return null;
                    var dif = item.parsed.y - r.menor;
                    return item.dataset.label + ': ' + fmtBRL(item.parsed.y) +
                      (dif <= 0.5 ? '  · menor preço' : '  · ' + fmtBRL(dif) + ' acima do menor');
                  }
                }
              }
            },
            scales: {
              x: {
                grid: { color: 'rgba(234,234,234,0.04)' },
                ticks: { color: 'rgba(234,234,234,0.6)', maxTicksLimit: 8, maxRotation: 0, autoSkipPadding: 10, font: { family: FONTE, size: 12 } }
              },
              y: {
                grid: { color: 'rgba(234,234,234,0.05)' },
                ticks: { color: 'rgba(234,234,234,0.6)', maxTicksLimit: 6, font: { family: FONTE, size: 12 }, callback: function(v) { return 'R$ ' + v.toLocaleString('pt-BR'); } },
                suggestedMin: lim.min,
                suggestedMax: lim.max
              }
            }
          },
          plugins: (temMenor ? [linhaDoMenor] : []).concat(temMedia ? [linhaDaMedia] : [], [linhaDoDia, ultimoPonto])
        });

        /* Filtros. Período primeiro (está em quase toda página e não sai do lugar), loja depois e só
           quando há 2 ou mais no período: com uma só, sobra o nome dela como legenda. "Todos" mostra
           todas; tocar numa loja mostra só ela; tocar nela de novo volta pra todas. */
        var caixa = document.querySelector('.price-filters');
        var chips = [];     // {el, ligado(), visivel()}
        var legenda = null, grupoLojas = null;
        function aplica() {
          if (loja && !lojaTemPonto(loja, periodo)) loja = '';   // a loja escolhida não tem preço nesse período
          chart.data.labels = fatia(rotulos, periodo);
          chart.data.datasets.forEach(function(d0, i) {
            d0.data = fatia(series[lojas[i]], periodo);
            chart.setDatasetVisibility(i, !loja || loja === lojas[i]);
          });
          var l = limitesY();
          chart.options.scales.y.suggestedMin = l.min;
          chart.options.scales.y.suggestedMax = l.max;
          chart.update();
          pinta();
        }
        function pinta() {
          var naTela = lojas.filter(function(l) { return lojaTemPonto(l, periodo); });
          chips.forEach(function(c) {
            var on = c.ligado();
            c.el.classList.toggle('active', on);
            c.el.setAttribute('aria-pressed', String(on));
            c.el.style.display = c.visivel() ? '' : 'none';
          });
          grupoLojas.style.display = naTela.length > 1 ? '' : 'none';
          legenda.style.display = naTela.length === 1 ? '' : 'none';
          if (naTela.length === 1) {
            legenda.textContent = LOJAS[naTela[0]].nome;
            legenda.style.setProperty('--ph-cor', LOJAS[naTela[0]].cor);
          }
        }
        function chip(pai, texto, atributo, valor, ligado, visivel, aoTocar) {
          var b = document.createElement('button');
          b.type = 'button';
          b.className = 'filter-chip';
          b.setAttribute(atributo, valor);
          b.textContent = texto;
          b.addEventListener('click', aoTocar);
          pai.appendChild(b);
          chips.push({ el: b, ligado: ligado, visivel: visivel });
          return b;
        }
        function grupo(classe, nome) {
          var g = document.createElement('div');
          g.className = classe;
          g.setAttribute('role', 'group');
          g.setAttribute('aria-label', nome);
          caixa.appendChild(g);
          return g;
        }
        function sempre() { return true; }

        // Falta baixar o que vem antes dos 120 dias
        var falta = r.temPassado && !opts.passado;
        function buscaPassado() {
          if (!falta) return;
          falta = false;
          completo().then(function(jc) {
            var m = jc ? acharModelo(jc.modelos) : null;
            if (!temPontos(m)) { falta = true; return; }   // não veio: o próximo toque em "tudo" tenta de novo
            // redesenha no período e na loja que estiverem escolhidos AGORA: dá pra tocar em
            // outro botão enquanto o arquivo baixa
            semPular(function() { desenha(r, { passado: m.pontos, periodo: escolhido, loja: loja }); });
          }).catch(function(e) { console.error('[grafico]', e); });
        }

        if (caixa) {
          /* Os botões são recriados quando o passado chega. Quem navega pelo TECLADO não perde o
             foco (:focus-visible); clique de mouse ou toque também foca o botão, e devolver esse
             foco puxaria a página de volta pro gráfico. */
          var ativo = document.activeElement, foco = '';
          try {
            if (ativo && caixa.contains(ativo) && ativo.matches(':focus-visible')) {
              ['data-periodo', 'data-filter'].forEach(function(a) {
                if (ativo.getAttribute(a) !== null) foco = '[' + a + '="' + ativo.getAttribute(a) + '"]';
              });
            }
          } catch (e) { foco = ''; }

          caixa.innerHTML = '';
          caixa.setAttribute('role', 'group');
          caixa.setAttribute('aria-label', 'Filtros do gráfico');

          // período sem nenhum preço (esgotado há mais de 30 ou 90 dias) não vira botão, e "tudo"
          // sozinho não serve pra nada
          var periodos = [[30, '30 dias'], [90, '90 dias'], [0, 'tudo']].filter(function(par) {
            return par[0] === 0 || (dias.length > par[0] && janelaTemPonto(par[0]));
          });
          if (temPeriodos && periodos.length > 1) {
            var grupoPeriodos = grupo('ph-periodos', 'Período');
            periodos.forEach(function(par) {
              chip(grupoPeriodos, par[1], 'data-periodo', String(par[0]),
                function() { return periodo === par[0]; }, sempre,
                function() {
                  escolhido = par[0];
                  if (periodo !== par[0]) { periodo = par[0]; aplica(); }
                  if (par[0] === 0) buscaPassado();
                });
            });
          }
          grupoLojas = grupo('ph-lojas', 'Loja');
          chip(grupoLojas, 'Todos', 'data-filter', 'todos', function() { return !loja; }, sempre, function() { loja = ''; aplica(); });
          lojas.forEach(function(l) {
            chip(grupoLojas, LOJAS[l].nome, 'data-filter', LOJAS[l].nome.toLowerCase().replace(/\s+/g, '-'),
              function() { return loja === l; }, function() { return lojaTemPonto(l, periodo); },
              function() { loja = loja === l ? '' : l; aplica(); }).style.setProperty('--ph-cor', LOJAS[l].cor);
          });
          legenda = document.createElement('span');
          legenda.className = 'ph-legenda';
          caixa.appendChild(legenda);
          pinta();

          if (foco) {
            var alvo = caixa.querySelector(foco);
            if (!alvo || alvo.offsetParent === null) alvo = caixa.querySelector('.filter-chip.active');
            if (alvo) alvo.focus({ preventScroll: true });
          }
        }

        // Página que já abre no "tudo" (esgotado sem preço nos últimos 30 dias, ou poucos dias na
        // janela) busca o passado sozinha
        if (periodo === 0) buscaPassado();
      }

      /* ---------- começo ---------- */
      function monta(h, parado, inteiro) {
        var r = resume(h, parado, inteiro);
        escreveQuadro(r);
        if (r.resto) return montaInteiro(false);
        // 2 ou 3 dias de maio não são histórico: fica só o quadro
        if (parado && r.nDias < POUCOS_DIAS) { mostra('so-quadro'); return; }
        escreveNumeros(r);
        mostra('numeros');
        return Promise.all([carregaChart(), fontePronta()]).then(function(v) {
          var veio = v[0];
          semPular(function() {
            // sem o Chart.js, ou com erro no desenho, o quadro e os números continuam valendo
            try { if (veio) desenha(r, {}); } catch (e) { veio = false; console.error('[grafico]', e); }
            mostra(veio ? 'pronto' : 'sem-grafico');
          });
        });
      }
      // Quem parou há muito tempo desenha com o histórico inteiro. Sem ele fica só o quadro
      function montaInteiro(parado) {
        return completo().then(function(jc) {
          var m = jc ? acharModelo(jc.modelos) : null;
          return semPular(function() {
            if (!temPontos(m)) { mostra('so-quadro'); return; }
            return monta(m, parado, true);
          });
        });
      }
      // Projetor sem nenhum preço nos últimos 120 dias
      function semPontos(arquivo) {
        var prod = produtoDoCard(), motivo = prod ? norm(prod.indisponivel_motivo) : '';
        // Página nova, que a coleta ainda não leu: com o preço do dia no ar, quem está fora de venda
        // sempre tem um motivo escrito
        if (prod && (prod.preco_atual || motivo === 'coletando' || (window.PRICES_METADATA && !motivo))) {
          quadro('neutral', 'Ainda sem histórico de preço');
          mostra('so-quadro');
          return;
        }
        escondeFraseDaColeta();
        quadro('neutral', 'Sem preço há mais de 4 meses');
        // Quem gera o arquivo completo também põe "desde" em cada modelo do outro: sem ele, o
        // completo ainda não existe e não adianta pedir
        var temCompleto = Object.keys(arquivo.modelos).some(function(k) { return !!arquivo.modelos[k].desde; });
        if (!temCompleto) { mostra('so-quadro'); return; }
        return montaInteiro(true);
      }
      function comeca() {
        if (comeca.foi) return;
        comeca.foi = true;
        carregaChart();
        dados().then(function(d) {
          return semPular(function() {
            if (!d.arquivo) return indisponivel();
            return temPontos(d.modelo) ? monta(d.modelo) : semPontos(d.arquivo);
          });
        }).catch(function(e) {
          // erro de código também cai aqui: melhor o quadro neutro que meio bloco na tela
          console.error('[grafico]', e);
          semPular(indisponivel);
        });
      }

      function liga() {
        // O formulário de aviso mostra o menor preço dos últimos 4 meses: se mexerem nele antes de o
        // gráfico chegar perto da tela, busca o histórico na hora
        document.addEventListener('click', function(e) {
          if (e.target && e.target.closest && e.target.closest('.alerta-preco')) dados();
        });
        var b = bloco();
        if (!b) return;
        respeitaChegada();
        window.addEventListener('scroll', function() {
          if (fuiEu) fuiEu = false; else rolouEm = Date.now();
        }, { passive: true });
        quadro('neutral', 'Carregando o histórico de preço');
        mostra('espera');
        // Chart.js (~70 KB) e histórico (~70 KB) só baixam quando o gráfico chega perto da tela. Quem
        // recarregou ou voltou pode estar bem abaixo dele, e a posição só fica certa com ele montado
        if (devolvida || !('IntersectionObserver' in window)) { comeca(); return; }
        var io = new IntersectionObserver(function(entradas) {
          if (entradas.some(function(x) { return x.isIntersecting; })) { io.disconnect(); comeca(); }
        }, { rootMargin: '600px 0px' });
        io.observe(b);
      }
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', liga);
      else liga();
    })();

/* ============================================================
   "Quem viu este também comparou com" (30/12/2026). A lista vem gravada na página, na
   ordem combinada; aqui só fica quem tem preço no dia, no máximo 3. Não sobrou ninguém,
   ou o preço do dia não veio: a seção inteira some.
   ============================================================ */
(function comparouCom() {
      var MAXIMO = 3;
      function slugDaPagina() { return (location.pathname.match(/\/projetor\/([^\/]+?)(\.html)?$/i) || [])[1] || ''; }
      function filtra(secao) {
        var comPreco = {}, quantos = 0;
        (window.PROJETORES_DATA || []).forEach(function(p) {
          if (!p.preco_atual) return;
          var slug = window.UI2 && UI2.slugDe ? UI2.slugDe(p) : p.slug;
          if (slug) comPreco[slug] = true;
        });
        secao.querySelectorAll('.pj-par').forEach(function(par) {
          var fica = quantos < MAXIMO && !!comPreco[par.getAttribute('data-slug')];
          if (fica) quantos++;
          par.style.display = fica ? '' : 'none';   // e não [hidden]: o CSS da lista tem display próprio
        });
        secao.style.display = quantos ? '' : 'none';
      }
      function liga() {
        var secao = document.getElementById('comparou');
        if (!secao) return;
        secao.addEventListener('click', function(e) {
          var link = e.target && e.target.closest ? e.target.closest('a') : null;
          var par = link && link.closest('.pj-par');
          if (!par || typeof gtag !== 'function') return;
          gtag('event', 'click_parecido', {
            product_slug: par.getAttribute('data-slug') || '', origem: slugDaPagina(), botao: 'comparou_com'
          });
        });
        function roda() { filtra(secao); }
        Promise.resolve(window.PRICES_OVERLAY_READY).then(roda, roda);
      }
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', liga);
      else liga();
    })();
