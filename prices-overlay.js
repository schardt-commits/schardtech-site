/* ============================================================
   prices-overlay.js — Fase 4b (10/05/2026) + slugs (13/05/2026)
   Aplica camada de preços/links/cupons do data/prices.json
   sobre window.PROJETORES_DATA carregado de projetores-data.js.
   Também carrega data/slugs.json e injeta proj.slug → usado pelo
   componente de busca e cards clicáveis (qual-projetor / comparar).

   Backward-compat: se o fetch falhar (404, JSON quebrado, offline),
   o site continua renderizando com os dados estáticos antigos.

   Como usar nos HTMLs:
     <script src="projetores-data.js"></script>
     <script src="prices-overlay.js"></script>
     ...
     // antes do primeiro render:
     window.PRICES_OVERLAY_READY.then(() => { renderTudo(); });
   ============================================================ */
(function () {
  /* Motivos de metadata.indisponiveis que sao esgotamento DE VERDADE.
     Qualquer outro motivo (ex.: 'coletando' de projetor que ainda nao tem video,
     ou diagnostico do checker como 'sem preco final ou sem vencedor') significa
     "nao tenho preco publicado", NAO "acabou o estoque". Tratar os dois como a
     mesma coisa fazia a busca global anunciar "sem estoque no momento" pra
     produto que estava vendendo normalmente (19/08/2026: Progaga PG370 MAX,
     Byintek X30 e 3 Wanbo). Esta lista e a fonte unica da distincao. */
  var MOTIVOS_ESGOTADO = ['sem_estoque_br', 'sem_estoque_importado', 'indisponivel'];

  function esgotadoDeVerdade(motivo) {
    return MOTIVOS_ESGOTADO.indexOf(norm(motivo)) !== -1;
  }

  /* ── Aviso de volta ao estoque (09/09/2026) ────────────────────────────────
     Lista PROPOSITALMENTE menor que MOTIVOS_ESGOTADO: 'indisponivel' fica de
     fora porque a loja retirou o anuncio e ninguem vigia a volta dele: oferecer
     aviso ali seria vender uma promessa que nao chega nunca.
     Os motivos de diagnostico ('sem preco final ou sem vencedor') ja nao chegam
     aqui, porque esgotadoDeVerdade() barra antes.
     TEM que bater com MOTIVOS_ELEGIVEIS em supabase/functions/alertas/logica.ts:
     se divergir, o botao aparece e o servidor recusa. */
  var MOTIVOS_ALERTA = ['sem_estoque_br', 'sem_estoque_importado'];

  /* POST de formulario cru, sem fetch e sem chave nenhuma no JS.
     Nao e preguica: a CSP das paginas tem connect-src 'self', que BLOQUEARIA um
     fetch pro Supabase, e nao define form-action, que nao herda de default-src.
     Entao o form navega e o fetch nao. Ver a CORRECAO 2 do plano. */
  var ALERTA_ENDPOINT = 'https://wdjypplowggtbduslpuc.supabase.co/functions/v1/alertas/inscrever';

  /* Tokens: --brand/--brand-dim/--brand-borda/--line/--txt/--txt-2/--card-2/
     --radius/--alerta/--mono, todos do v2.css. NUNCA --cta, que o v2.css
     reserva pro botao de compra (o test_botao_alerta.ts barra). */
  var ALERTA_CSS = '' +
    /* os dois wrappers compartilham so a moldura; classes separadas de proposito,
       pra o guard `querySelector('.alerta-estoque')` nao casar com o de preco */
    '.alerta-estoque,.alerta-preco{margin-top:14px;padding-top:14px;border-top:1px solid var(--line,#1F2A3C)}' +
    /* min-height 44px: alvo de toque minimo */
    '.ae-abrir{width:100%;min-height:44px;padding:11px 14px;font:inherit;font-weight:600;cursor:pointer;' +
      'color:var(--brand,#5BC8EE);background:var(--brand-dim,rgba(91,200,238,.10));' +
      'border:1px solid var(--brand-borda,rgba(91,200,238,.30));border-radius:var(--radius,8px)}' +
    '.ae-abrir:hover{background:rgba(91,200,238,.18)}' +
    '.ae-form{margin-top:12px}' +
    '.ae-label{display:block;font-size:13px;color:var(--txt-2,#8D9CB2);margin-bottom:6px}' +
    '.ae-ajuda+.ae-label,.ae-erro+.ae-label{margin-top:12px}' +
    '.ae-linha{display:flex;gap:8px;flex-wrap:wrap}' +
    /* era .ae-linha input: o campo de alvo mora fora da .ae-linha e ficaria com
       a aparencia crua do navegador dentro de um card escuro */
    '.ae-form input{flex:1 1 190px;min-width:0;padding:10px 12px;font:inherit;' +
      'color:var(--txt,#EEF3FA);background:var(--card-2,#161E2C);' +
      'border:1px solid var(--line,#1F2A3C);border-radius:var(--radius,8px)}' +
    /* --brand no lugar de --brand-borda: o antigo dava 2,13:1 sobre o --card e
       reprovava no WCAG 1.4.11 */
    '.ae-form input:focus{outline:2px solid var(--brand,#5BC8EE);outline-offset:1px}' +
    '.ae-linha button{min-height:44px;padding:10px 16px;font:inherit;font-weight:600;cursor:pointer;' +
      'color:#08131A;background:var(--brand,#5BC8EE);border:0;border-radius:var(--radius,8px)}' +
    /* caixa de moeda: o R$ fica DENTRO da borda e o input some dentro dela, entao
       o anel de foco tem que aparecer na CAIXA (:focus-within) e sumir do input */
    '.ae-moeda{display:flex;align-items:center;gap:8px;padding-left:12px;background:var(--card-2,#161E2C);' +
      'border:1px solid var(--line,#1F2A3C);border-radius:var(--radius,8px)}' +
    '.ae-moeda:focus-within{outline:2px solid var(--brand,#5BC8EE);outline-offset:1px}' +
    '.ae-prefixo{font-family:var(--mono,monospace);font-size:13px;color:var(--txt-2,#8D9CB2)}' +
    /* .ae-form .ae-alvo = 0,2,0, vence .ae-form input = 0,1,1 sem !important.
       17px porque abaixo de 16px o Safari do iPhone da zoom sozinho ao focar;
       tabular-nums porque os digitos dancam de largura enquanto se digita, e o
       campo e justamente onde a pessoa olha os digitos. */
    '.ae-form .ae-alvo{background:transparent;border:0;padding-left:0;min-height:44px;' +
      'font-family:var(--mono,monospace);font-size:17px;font-weight:600;font-variant-numeric:tabular-nums}' +
    '.ae-form .ae-alvo:focus{outline:none}' +
    /* defesa contra alguem "melhorar" o campo pra type=number: os spinners do
       WebKit furariam a caixa transparente */
    '.ae-form .ae-alvo::-webkit-inner-spin-button,.ae-form .ae-alvo::-webkit-outer-spin-button' +
      '{-webkit-appearance:none;margin:0}' +
    '.ae-ajuda{margin-top:6px;font-size:12px;color:var(--txt-2,#8D9CB2)}' +
    /* --alerta e o token que o projeto ja usa pra estado de aviso, nao um
       vermelho inventado. overflow-wrap porque o link da loja pode ser longo e
       um nowrap solto empurraria scroll horizontal num viewport de 320px. */
    '.ae-erro{margin-top:6px;font-size:12.5px;line-height:1.45;color:var(--alerta,#FF9B7A);' +
      'overflow-wrap:anywhere}' +
    '.ae-erro a{color:var(--brand,#5BC8EE)}' +
    '.ae-consent{margin-top:10px;font-size:12px;line-height:1.5;color:var(--txt-2,#8D9CB2)}' +
    '.ae-consent a{color:var(--brand,#5BC8EE)}';

  /* Primeiro toque vale, os outros não (30/12/2026). O formulário sai da página e a
     resposta demora: quem tocava duas vezes pedia dois e-mails de confirmação. A trava é o
     próprio botão desligado. Destrava sozinho se a página continuar aberta (envio parado no
     meio) e na volta de uma tela de erro (pageshow, no fim do arquivo). */
  var ROTULO_ENVIAR = 'Quero ser avisado';
  function travarEnvio(botao) {
    if (botao.disabled) return false;
    botao.disabled = true;
    botao.textContent = 'Enviando...';
    setTimeout(function () { destravarEnvio(botao); }, 20000);
    return true;
  }
  function destravarEnvio(botao) {
    botao.disabled = false;
    botao.textContent = ROTULO_ENVIAR;
  }

  /* A tela seguinte (alerta.html) diz pra qual e-mail foi e de qual projetor. O recado passa
     pela memória DESTA aba, e o alerta.html lê e apaga: não vai no endereço da página nem
     pro Analytics. */
  function lembrarAviso(email, nome, tipo) {
    try {
      sessionStorage.setItem('schard_aviso', JSON.stringify({ email: email, nome: nome, slug: slugDaPagina(), tipo: tipo }));
    } catch (e) { /* aba sem memória: a tela seguinte fica no texto de sempre */ }
  }

  function injetarAlertaEstoque(card, motivo) {
    if (MOTIVOS_ALERTA.indexOf(norm(motivo)) === -1) return;
    if (!card) return;
    if (card.querySelector('.alerta-estoque')) return;   // idempotente
    // Exclusão mútua com o aviso de PREÇO, no outro sentido. Duas chamadas
    // separadas, nunca um seletor com vírgula: o DOM mínimo do teste entende um
    // seletor simples só, e a versão com vírgula passaria verde no teste
    // enquanto se comporta diferente no navegador.
    if (card.querySelector('.alerta-preco')) return;

    var marca = String(card.dataset.marca || '').trim();
    var modelo = String(card.dataset.modelo || '').trim();
    if (!marca || !modelo) return;
    // Chave no formato do prices.json e da coluna `produto` no banco.
    // Case ORIGINAL de proposito: o servidor compara sem normalizar caixa.
    var chave = marca + '|' + modelo;
    var nome = marca + ' ' + modelo;

    if (!document.getElementById('ae-css')) {
      var st = document.createElement('style');
      st.id = 'ae-css';
      st.textContent = ALERTA_CSS;
      document.head.appendChild(st);
    }

    var convite = norm(motivo) === 'sem_estoque_importado'
      ? 'Me avise quando voltar ao estoque nacional'
      : 'Me avise quando voltar ao estoque';

    var wrap = document.createElement('div');
    wrap.className = 'alerta-estoque';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ae-abrir';
    btn.setAttribute('aria-expanded', 'false');
    btn.textContent = convite;

    var form = document.createElement('form');
    form.className = 'ae-form';
    form.method = 'POST';
    form.action = ALERTA_ENDPOINT;
    form.hidden = true;

    var oculto = document.createElement('input');
    oculto.type = 'hidden';
    oculto.name = 'produto';
    oculto.value = chave;

    var idCampo = 'ae-email';
    var rotulo = document.createElement('label');
    rotulo.className = 'ae-label';
    rotulo.htmlFor = idCampo;
    rotulo.textContent = 'Seu e-mail';

    var linha = document.createElement('div');
    linha.className = 'ae-linha';

    var campo = document.createElement('input');
    campo.type = 'email';
    campo.id = idCampo;
    campo.name = 'email';
    campo.required = true;
    campo.maxLength = 254;
    campo.autocomplete = 'email';
    campo.placeholder = 'voce@email.com';

    var enviar = document.createElement('button');
    enviar.type = 'submit';
    enviar.textContent = ROTULO_ENVIAR;

    var consent = document.createElement('p');
    consent.className = 'ae-consent';
    // textContent, nunca innerHTML: marca e modelo vem do DOM da pagina, mas a
    // regra do projeto e nao montar HTML com dado variavel.
    consent.textContent = avisoDaTela();
    var linkPol = document.createElement('a');
    linkPol.href = basePath() + 'politica-privacidade.html';
    linkPol.textContent = 'Ler a política';
    consent.appendChild(linkPol);

    linha.appendChild(campo);
    linha.appendChild(enviar);
    form.appendChild(oculto);
    form.appendChild(rotulo);
    form.appendChild(linha);
    form.appendChild(consent);
    wrap.appendChild(btn);
    wrap.appendChild(form);

    form.addEventListener('submit', function (ev) {
      if (!travarEnvio(enviar)) { ev.preventDefault(); return; }   // segundo toque
      lembrarAviso(campo.value, nome, 'estoque');
      if (typeof gtag === 'function') gtag('event', 'alerta_estoque_enviar', { product_slug: slugDaPagina() });
    });

    function abrir() {
      form.hidden = false;
      btn.hidden = true;
      btn.setAttribute('aria-expanded', 'true');
    }
    btn.addEventListener('click', function () {
      abrir();
      campo.focus();
      if (typeof gtag === 'function') gtag('event', 'alerta_estoque_abrir', { product_slug: slugDaPagina() });
    });

    var body = card.querySelector('.pj-price-body') || card;
    body.appendChild(wrap);

    /* "Errou o e-mail? Tentar de novo" (alerta.html) traz a pessoa de volta por #aviso: ela
       chega com o formulário aberto. Sem pôr o cursor no campo, que no celular subiria o
       teclado antes de ela ler. O de preço chega por #alerta e quem abre é o ui-interacoes.js. */
    if (location.hash === '#aviso') { abrir(); wrap.scrollIntoView({ block: 'center' }); }
  }


  /* ── Aviso de PREÇO (10/09/2026) ───────────────────────────────────────────
     Irmão do de cima e OPOSTO a ele: aquele só existe em produto esgotado,
     este só em produto COM preço publicado. As duas listas do prices.json são
     disjuntas (o exportador dá `continue` antes do produtos.append quando não
     há preço), mas o guard mútuo está nos dois mesmo assim, porque a
     exclusividade é propriedade do exportador e o navegador não a controla.

     Decisão de produto (09/09/2026): "me avisa quando ficar abaixo de
     R$ ___", com a pessoa DIGITANDO o valor. Recusado "qualquer queda de 5%":
     preço sobe e desce o tempo todo e isso viraria aviso por ruído. */

  var DESCONTO_PADRAO = 0.10;       // pré-preenche 10% abaixo do preço de hoje
  var ALVO_MAX_CENTAVOS = 99999999; // R$ 999.999,99; igual ao do servidor

  /* R$ a partir de CENTAVOS, sem o prefixo. Gêmea de precoBrCentavos() em
     supabase/functions/alertas/logica.ts, e o test_botao_alerta.ts compara as
     duas numa tabela de valores.

     NÃO trocar por toLocaleString('pt-BR'): parece a escolha óbvia e é a
     errada. Este número entra no texto do consentimento, que é prova legal e
     tem que bater byte a byte com o que o servidor grava. WebView Android
     compilado com -small-icu devolve "1,100.00", e aí a prova deixa de ser a
     frase que a pessoa leu na tela. Duas implementações burras e idênticas
     valem mais que uma esperta. */
  function precoBrCentavosAlerta(centavos) {
    var n = Math.round(Number(centavos) || 0);
    if (n < 0) n = 0;
    var inteiro = String(Math.floor(n / 100));
    var cent = n % 100;
    var saida = '';
    for (var i = 0; i < inteiro.length; i++) {
      if (i > 0 && (inteiro.length - i) % 3 === 0) saida += '.';
      saida += inteiro.charAt(i);
    }
    return saida + ',' + (cent < 10 ? '0' + cent : String(cent));
  }

  /* A LINHA da tela. Curta de propósito (10/09/2026).
     O texto COMPLETO do consentimento saiu daqui e foi pro e-mail de
     confirmação, e o motivo não é estética: o consentimento efetivo não é este
     clique, é a CONFIRMAÇÃO, que é onde o alerta nasce. A pessoa lê a frase
     inteira no e-mail e confirma depois de ler, que é o que o double opt-in
     existe pra fazer.
     De quebra, o texto deixou de existir em dois arquivos: agora ele mora só no
     servidor, e a divergência que o test_botao_alerta.ts vigiava ficou
     impossível por construção em vez de vigiada por teste.
     O que NÃO pode sair da tela é o link da política: é onde a pessoa decide. */
  function avisoDaTela() {
    return 'A gente manda um e-mail pra você confirmar. ';
  }

  /* Texto humano -> centavos inteiros, ou null.
     A regra que decide tudo: separador ÚNICO seguido de 3 dígitos é MILHAR, não
     decimal. Sem ela "1.299", que é como se escreve mil duzentos e noventa e
     nove em português, viraria R$ 1,29 e o alerta nunca dispararia — e ninguém
     descobriria, porque não há erro nenhum, só silêncio. */
  function parseAlvoCentavos(txt) {
    var s = String(txt == null ? '' : txt).replace(/[^0-9.,]/g, '');
    if (!s) return null;
    var ultimoP = s.lastIndexOf('.');
    var ultimaV = s.lastIndexOf(',');
    var dec = -1;                                    // índice do separador decimal
    if (ultimoP !== -1 && ultimaV !== -1) {
      dec = Math.max(ultimoP, ultimaV);              // "1.299,90" / "1,299.90": o último manda
    } else if (ultimoP !== -1 || ultimaV !== -1) {
      var u = Math.max(ultimoP, ultimaV);
      var depois = s.length - u - 1;
      var unico = s.indexOf(s.charAt(u)) === u;      // aparece uma vez só?
      if (unico && (depois === 1 || depois === 2)) dec = u;
      // 3 dígitos depois, ou separador repetido: é milhar, dec continua -1
    }
    var inteiro = (dec === -1 ? s : s.slice(0, dec)).replace(/[.,]/g, '');
    var frac = dec === -1 ? '' : s.slice(dec + 1).replace(/[.,]/g, '');
    if (!/^[0-9]+$/.test(inteiro)) return null;
    if (frac && !/^[0-9]{1,2}$/.test(frac)) return null;
    var centavos = Number(inteiro) * 100 + Number((frac + '00').slice(0, 2));
    if (!isFinite(centavos) || centavos <= 0 || centavos > ALVO_MAX_CENTAVOS) return null;
    return centavos;
  }

  /* Passo por faixa: nunca mais que ~5% do preço, senão o palpite deixa de ser
     "10% abaixo" e vira outro produto. */
  function passoDoPreco(precoCent) {
    return precoCent >= 500000 ? 10000   // >= R$ 5.000 -> passo R$ 100
         : precoCent >= 100000 ?  5000   // >= R$ 1.000 -> passo R$  50
         : precoCent >=  20000 ?  1000   // >= R$   200 -> passo R$  10
         :                         500;  //  abaixo     -> passo R$   5
  }

  /* R$ 1.234,56 -> 10% abaixo é R$ 1.111,10 -> vira R$ 1.100,00. 1.110 é um
     número que uma máquina calculou; 1.100 é o número que alguém fala em voz
     alta, e o campo inteiro existe pra ser o "eu compro por isso".
     O laço garante ESTRITAMENTE abaixo do preço publicado: um padrão >= preço
     jogaria a pessoa no `jaabaixo` sem ela ter tocado em nada.
     Medido nos 51 produtos do catálogo: sugestões entre 8,8% e 12,2% abaixo,
     todas terminando em zero. */
  function alvoPadraoCentavos(precoReais) {
    var preco = Number(precoReais);
    if (!isFinite(preco) || preco <= 0) return null;
    var precoCent = Math.round(preco * 100);
    var passo = passoDoPreco(precoCent);
    var bruto = Math.round(precoCent * (1 - DESCONTO_PADRAO));
    var alvo = Math.round(bruto / passo) * passo;
    while (alvo >= precoCent) alvo -= passo;
    if (alvo < 100) alvo = Math.floor(bruto / 100) * 100;   // barato demais pro passo
    if (alvo < 100 || alvo >= precoCent) return null;       // sem palpite decente: nem oferece
    return alvo;
  }

  /* A MESMA decisão que o servidor toma de novo em cima do POST; aqui só pra
     responder na hora. `>= preco` e não `> preco`: o disparo é `preco <= alvo`,
     então alvo igual ao preço de hoje já está atingido AGORA, e o certo é mandar
     comprar em vez de prometer e-mail. */
  function validarAlvo(txt, precoCent) {
    var centavos = parseAlvoCentavos(txt);
    if (centavos === null) return { ok: false, causa: 'invalido', centavos: null };
    // Sobrou um zero: 1000x o preço não é "já está abaixo", é erro de digitação,
    // e a mensagem de jaabaixo ("dá pra comprar agora") leria péssimo ali.
    if (precoCent && centavos > 10 * precoCent) {
      return { ok: false, causa: 'acimadopreco', centavos: centavos };
    }
    if (precoCent && centavos >= precoCent) return { ok: false, causa: 'jaabaixo', centavos: centavos };
    return { ok: true, causa: '', centavos: centavos };
  }

  function injetarAlertaPreco(card, precoReais, linkLoja, velho, cupom) {   // velho: ver precoVelho(); cupom: frase do cupomDoML
    if (!card) return;
    // Exclusão mútua com o irmão, nos DOIS sentidos, e idempotência.
    // Duas chamadas separadas de propósito, não um seletor com vírgula: o DOM
    // mínimo do test_botao_alerta.ts entende um seletor simples só, e a versão
    // com vírgula passaria verde no teste enquanto se comporta diferente no
    // navegador.
    if (card.querySelector('.alerta-preco')) return;
    if (card.querySelector('.alerta-estoque')) return;

    var precoCent = Math.round(Number(precoReais) * 100);
    if (!isFinite(precoCent) || precoCent <= 0) return;

    var marca = String(card.dataset.marca || '').trim();
    var modelo = String(card.dataset.modelo || '').trim();
    if (!marca || !modelo) return;
    // Case ORIGINAL, igual ao do aviso de estoque: é a chave do prices.json e da
    // coluna `produto` no banco, e o servidor compara sem normalizar caixa.
    var chave = marca + '|' + modelo;
    var nome = marca + ' ' + modelo;
    // Slug da URL pro GA4. O product_slug do tracking que já existe neste
    // arquivo é o slug; mandar "Bettdow|AC1041" no mesmo parâmetro misturaria
    // dois formatos no mesmo relatório.
    var slug = slugDaPagina();

    var alvoInicial = alvoPadraoCentavos(precoReais);
    if (alvoInicial === null) return;

    if (!document.getElementById('ae-css')) {
      var st = document.createElement('style');
      st.id = 'ae-css';
      st.textContent = ALERTA_CSS;
      document.head.appendChild(st);
    }

    var wrap = document.createElement('div');
    wrap.className = 'alerta-preco';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ae-abrir';
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', 'ap-form');
    btn.textContent = 'Me avisa se chegar a R$ ' + precoBrCentavosAlerta(alvoInicial).replace(/,00$/, '');

    var form = document.createElement('form');
    form.className = 'ae-form';
    form.id = 'ap-form';
    form.method = 'POST';
    form.action = ALERTA_ENDPOINT;
    form.hidden = true;

    function oculto(nomeCampo, valor) {
      var i = document.createElement('input');
      i.type = 'hidden';
      i.name = nomeCampo;
      i.value = valor;
      return i;
    }
    var campoTipo = oculto('tipo', 'preco');
    var campoProduto = oculto('produto', chave);
    // O que vai pro fio são CENTAVOS INTEIROS, e o campo visível não tem `name`
    // nenhum. O servidor TEM que revalidar (o form POSTa direto na Function e
    // qualquer um forja o campo), então o formato do fio é o que se valida numa
    // linha: /^[0-9]{1,8}$/. Mandar a string crua obrigaria os dois lados a
    // concordarem byte a byte sobre o que é "1.299" em pt-BR, e dois parsers
    // que discordam calados é exatamente o modo de falha caro aqui.
    var campoAlvo = oculto('alvo', String(alvoInicial));

    var rotAlvo = document.createElement('label');
    rotAlvo.className = 'ae-label';
    rotAlvo.htmlFor = 'ap-alvo';
    rotAlvo.textContent = 'Me avise quando chegar a este preço (ou menos)';

    var moeda = document.createElement('div');
    moeda.className = 'ae-moeda';
    var prefixo = document.createElement('span');
    prefixo.className = 'ae-prefixo';
    prefixo.setAttribute('aria-hidden', 'true');   // rótulo e ajuda já dizem R$
    prefixo.textContent = 'R$';

    var alvo = document.createElement('input');
    alvo.type = 'text';                 // NUNCA number: no Safari/iOS e em
    alvo.inputMode = 'decimal';         // qualquer navegador cujo locale de UI
    alvo.id = 'ap-alvo';                // não seja pt-BR, o value vem "" pra
    alvo.className = 'ae-alvo';         // "1.299,90" e a pessoa perde o que
    alvo.autocomplete = 'off';          // digitou sem aviso nenhum. text +
    alvo.maxLength = 14;                // inputmode dá o teclado numérico sem
    alvo.value = precoBrCentavosAlerta(alvoInicial);   // tocar no valor.
    alvo.setAttribute('enterkeyhint', 'next');
    alvo.setAttribute('aria-describedby', 'ap-ajuda ap-erro');

    var ajuda = document.createElement('p');
    ajuda.className = 'ae-ajuda';
    ajuda.id = 'ap-ajuda';
    ajuda.textContent = (velho ? 'O último preço lido foi R$ ' : 'Hoje está R$ ') + precoBrCentavosAlerta(precoCent) + '. Pode mudar o valor.';

    // Escondido até o histórico chegar: quem preenche é o menorDoHistorico()
    var menor = document.createElement('p');
    menor.className = 'ae-ajuda';
    menor.id = 'ap-menor';
    menor.hidden = true;

    // Renderizado SEMPRE, vazio e escondido: role="alert" só é anunciado de
    // forma confiável quando o container já existe no DOM antes do texto, e o
    // aria-describedby acima ficaria inválido apontando pra id inexistente.
    var erro = document.createElement('p');
    erro.className = 'ae-erro';
    erro.id = 'ap-erro';
    erro.setAttribute('role', 'alert');
    erro.hidden = true;

    var rotEmail = document.createElement('label');
    rotEmail.className = 'ae-label';
    rotEmail.htmlFor = 'ap-email';
    rotEmail.textContent = 'Seu e-mail';

    var linha = document.createElement('div');
    linha.className = 'ae-linha';

    var campoEmail = document.createElement('input');
    campoEmail.type = 'email';
    campoEmail.id = 'ap-email';
    campoEmail.name = 'email';
    campoEmail.required = true;
    campoEmail.maxLength = 254;
    campoEmail.autocomplete = 'email';
    campoEmail.placeholder = 'voce@email.com';

    var enviar = document.createElement('button');
    enviar.type = 'submit';
    enviar.textContent = ROTULO_ENVIAR;

    var consent = document.createElement('p');
    consent.className = 'ae-consent';
    // textContent, nunca innerHTML: marca, modelo e alvo são dado variável.
    var consentTxt = document.createElement('span');
    consentTxt.className = 'ae-consent-txt';
    var linkPol = document.createElement('a');
    linkPol.href = basePath() + 'politica-privacidade.html';
    linkPol.textContent = 'Ler a política';
    consent.appendChild(consentTxt);
    consent.appendChild(linkPol);

    /* Fixa: não depende mais do alvo, porque a frase que descreve o alvo agora
       vai no e-mail de confirmação. Nada aqui precisa ser reescrito a cada
       tecla, e some junto o risco de o texto na tela discordar do `alvo` que
       foi no POST. */
    consentTxt.textContent = avisoDaTela();

    var MSG = {
      invalido: 'Digite um valor, tipo 1.100 ou 1.100,00.',
      acimadopreco: 'Esse valor é bem maior que o ' + (velho ? 'último preço lido' : 'preço de hoje') + ', que é R$ ' +
                    precoBrCentavosAlerta(precoCent) + '. Confere se não sobrou um zero.',
      jaabaixo: (velho ? 'O último preço lido' : 'O preço de hoje') + ' já é R$ ' + precoBrCentavosAlerta(precoCent) +
                (velho === 'cupom' ? ', mas foi com um cupom que venceu. Confira na loja ou espere a próxima leitura.'
                  : ', esse valor ou menos. Não tem o que esperar, dá pra comprar agora.' + (cupom || ''))
    };

    function revisar() {
      var v = validarAlvo(alvo.value, precoCent);
      if (v.ok) {
        campoAlvo.value = String(v.centavos);
        erro.textContent = '';
        erro.hidden = true;
        alvo.setAttribute('aria-invalid', 'false');
      } else {
        campoAlvo.value = '';
        erro.textContent = MSG[v.causa];
        erro.hidden = false;
        alvo.setAttribute('aria-invalid', 'true');
        if (v.causa === 'jaabaixo' && linkLoja) {
          var a = document.createElement('a');
          a.href = linkLoja;
          a.target = '_blank';
          a.rel = 'noopener nofollow sponsored';
          a.className = 'ae-loja';
          a.textContent = ' Ver na loja';
          erro.appendChild(a);
        }
      }
      return v;
    }

    alvo.addEventListener('input', revisar);
    alvo.addEventListener('blur', function () {
      var v = revisar();
      if (v.ok) alvo.value = precoBrCentavosAlerta(v.centavos);   // normaliza a exibição
    });

    form.addEventListener('submit', function (ev) {
      var v = revisar();
      if (!v.ok) {
        if (ev && ev.preventDefault) ev.preventDefault();
        alvo.focus();
        return;
      }
      if (!travarEnvio(enviar)) { ev.preventDefault(); return; }   // segundo toque
      lembrarAviso(campoEmail.value, nome, 'preco');
      if (typeof gtag === 'function') {
        // Sem o alvo: o valor que a pessoa digitou é dado dela e não sai daqui
        // pro Google. A métrica D da Fase 4 (alvo ÷ preço na inscrição) lê
        // alertas.preco_alvo_centavos no banco, então o campo aqui não servia
        // pra nada e só criava dever de declaração no item 2.1 da política.
        // origem: 'direto' ou o que o ui-interacoes carimbou ao trazer a pessoa
        // do anúncio (hash/rodapé). Sem isso o click() sintético da chegada
        // inflaria o histórico de alerta_preco_abrir da régua da Fase 4.
        gtag('event', 'alerta_preco_enviar', { product_slug: slug, origem: window.ALERTA_ORIGEM || 'direto' });
      }
    });

    btn.addEventListener('click', function () {
      form.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      btn.hidden = true;
      alvo.focus();
      if (typeof gtag === 'function') {
        gtag('event', 'alerta_preco_abrir', { product_slug: slug, origem: window.ALERTA_ORIGEM || 'direto' });
      }
    });

    moeda.appendChild(prefixo);
    moeda.appendChild(alvo);
    linha.appendChild(campoEmail);
    linha.appendChild(enviar);
    form.appendChild(campoTipo);
    form.appendChild(campoProduto);
    form.appendChild(campoAlvo);
    form.appendChild(rotAlvo);
    form.appendChild(moeda);
    form.appendChild(ajuda);
    form.appendChild(menor);
    form.appendChild(erro);
    form.appendChild(rotEmail);
    form.appendChild(linha);
    form.appendChild(consent);
    wrap.appendChild(btn);
    wrap.appendChild(form);

    var body = card.querySelector('.pj-price-body') || card;
    body.appendChild(wrap);
  }

  function norm(s) {
    return String(s || '').trim().toLowerCase();
  }

  // Detecta o caminho-base para acessar /data/ — funciona em qualquer profundidade
  // (raiz, /projetor/{slug}.html, etc.)
  function basePath() {
    var p = location.pathname;
    // Se está em /projetor/{slug}.html, /marca/{slug}.html ou /acessorios/{slug}.html, sobe
    // uma pasta (sem isso a página busca data/prices.json em caminho errado = 404, e a busca
    // do topo fica em "verificando preço" pra sempre). Mesma lista do bp do ui-interacoes.js.
    if (/\/(projetor|marca|acessorios)\//i.test(p)) return '../';
    return '';
  }

  // flixtone-d10s em /projetor/flixtone-d10s.html (o site também abre sem o .html); '' fora de lá
  function slugDaPagina() {
    return (String(location.pathname).match(/\/projetor\/([^\/]+?)(?:\.html)?$/i) || [])[1] || '';
  }

  function mergeOverlay(produtos, indisponiveis, slugMap) {
    const data = window.PROJETORES_DATA;
    if (!Array.isArray(data)) return { merged: 0, zerados: 0, slugged: 0 };

    const indexOverlay = new Map();
    for (const p of produtos) {
      indexOverlay.set(norm(p.marca) + '|' + norm(p.modelo), p);
    }
    // Map (nao Set): o MOTIVO precisa sobreviver ao merge pra busca/cards
    // distinguirem esgotado de "sem preco publicado ainda".
    const indexIndisp = new Map();
    for (const x of indisponiveis || []) {
      indexIndisp.set(norm(x.marca) + '|' + norm(x.modelo), norm(x.motivo));
    }
    // Index dos slugs também por chave normalizada (case-insensitive)
    const indexSlug = new Map();
    if (slugMap && typeof slugMap === 'object') {
      for (const k of Object.keys(slugMap)) {
        if (k.startsWith('_')) continue;
        const parts = k.split('|');
        if (parts.length === 2) {
          indexSlug.set(norm(parts[0]) + '|' + norm(parts[1]), slugMap[k]);
        }
      }
    }

    let merged = 0;
    let zerados = 0;
    let slugged = 0;
    for (const proj of data) {
      const k = norm(proj.marca) + '|' + norm(proj.modelo);
      const overlay = indexOverlay.get(k);

      if (overlay) {
        // Sobrescreve preco_min/max para filtro+scoring existentes continuarem funcionando
        proj.preco_min = overlay.preco_atual;
        proj.preco_max = overlay.preco_max_historico || overlay.preco_atual;

        // Campos novos consumidos pelo render expandido
        proj.preco_atual          = overlay.preco_atual;
        proj.preco_min_historico  = overlay.preco_min_historico;
        proj.preco_max_historico  = overlay.preco_max_historico;
        proj.historico_desde      = overlay.historico_desde;   // o UI2.emMenorHistorico só vale com 14 dias de preço
        proj.marketplace_vencedor = overlay.marketplace_vencedor;
        proj.data_verificacao     = overlay.data_verificacao;
        proj.marketplaces         = overlay.marketplaces;  // pra o render acessar cupom/preço/link por marketplace

        const mk = overlay.marketplaces || {};
        // Normaliza 'mercado_livre' (chave do prices.json) -> 'ml' (o que o resto do site espera).
        // Sem isso a pagina ML le mkts.ml / marketplace_vencedor==='ml' e quebra (botao sem preco, label cru).
        if (mk.mercado_livre && !mk.ml) mk.ml = mk.mercado_livre;
        if (proj.marketplace_vencedor === 'mercado_livre') proj.marketplace_vencedor = 'ml';
        if (mk.aliexpress && mk.aliexpress.link) proj.ali_url    = mk.aliexpress.link;
        if (mk.shopee     && mk.shopee.link)     proj.shopee_url = mk.shopee.link;
        if (mk.ml         && mk.ml.link)         proj.ml_url     = mk.ml.link;

        // Cupom Ali só quando o vencedor É AliExpress — senão levaria o usuário ao
        // caminho MAIS CARO (a Shopee/ML está mais barata). Mesma regra do /precos
        // (precos.js:165-166). Atribuição SEMPRE incondicional: cupom exibido vem
        // exclusivamente do prices.json; valor herdado de projetores-data.js ou de
        // HTML antigo NUNCA sobrevive (auditoria cupons 11/06 — cupom fantasma).
        if (proj.marketplace_vencedor === 'aliexpress') {
          proj.ali_cupom_loja  = (mk.aliexpress && mk.aliexpress.cupom)            || '';
          proj.ali_cupom_promo = (mk.aliexpress && mk.aliexpress.cupom_plataforma) || '';
        } else {
          proj.ali_cupom_loja  = '';
          proj.ali_cupom_promo = '';
        }

        merged++;
      } else if (indexIndisp.has(k)) {
        // Indisponível conhecido: zera preço para a regra existente filtrar
        proj.preco_min   = null;
        proj.preco_max   = null;
        proj.preco_atual = null;
        // Motivo + veredito, pra quem renderiza rótulo não ter que repetir o enum.
        proj.indisponivel_motivo = indexIndisp.get(k);
        proj.sem_estoque_real    = esgotadoDeVerdade(proj.indisponivel_motivo);
        zerados++;
      }

      // Slug é independente do overlay de preço — uma página individual existe
      // mesmo que o produto esteja indisponível.
      const slug = indexSlug.get(k);
      if (slug) {
        proj.slug = slug;
        slugged++;
      }
    }

    return { merged, zerados, slugged };
  }

  /* ── Cartão de preço da página do projetor (30/12/2026) ────────────────────
     De cima pra baixo, no .pj-price-body: valor, data, condição do preço, régua, botões,
     substitutos, cupom, comissão e, por último, o aviso por e-mail. O HTML gravado traz os
     mesmos pedaços com os MESMOS textos: mudou um texto aqui, muda no gerador também.
     Aqui ficam os estados de quem não dá pra comprar; quem tem preço hoje é escrito pelo
     projetor-page.js. A página pode estar gravada em qualquer um dos estados, então cada um
     escreve tudo o que é dele e desfaz o que é dos outros. */
  var AVISA = 'A gente avisa quando aparecer.';
  var AVISO_IMPORTADO = '<strong>Produto importado</strong>, sujeito a taxa de importação cobrada pela Receita Federal. Prazo de entrega 15-30 dias e o preço pode variar com promoções e impostos.';
  var AVISO_COMISSAO = 'Quando você compra pelos links, o canal recebe uma comissão sem custo extra pra você.';

  // Página gravada antes de 30/12/2026 não tem estes três: cria, escondido, no lugar certo
  function completarCartao(card) {
    function criar(id, classe, depoisDe) {
      if (card.querySelector('#' + id)) return null;
      const el = document.createElement('div');
      el.id = id;
      el.className = classe;
      el.hidden = true;
      if (depoisDe) depoisDe.insertAdjacentElement('afterend', el);
      else (card.querySelector('.pj-price-body') || card).appendChild(el);
      return el;
    }
    criar('projPrecoCond', 'proj-cond', card.querySelector('#projPriceMeta'));
    criar('projParecidos', 'proj-parecidos', card.querySelector('#projStoreBtns'));
    const comissao = criar('projComissao', 'proj-comissao', null);
    if (comissao) {
      comissao.textContent = AVISO_COMISSAO;
      comissao.hidden = !card.querySelector('.proj-store-btn');
    }
  }

  // "ao vivo" só ao lado de preço lido hoje
  function rotuloDoCartao(card, texto, aoVivo) {
    const rotulo = card.querySelector('.proj-price-label');
    if (!rotulo) return;
    rotulo.textContent = texto;
    let vivo = card.querySelector('.p-live');
    if (!aoVivo) { if (vivo) vivo.remove(); return; }
    if (vivo) return;
    vivo = document.createElement('span');
    vivo.className = 'p-live';
    vivo.textContent = 'ao vivo';
    rotulo.insertAdjacentElement('afterend', vivo);
  }

  /* O último preço que a página conhece, em frase. Gravada fora de venda, ela já traz a frase
     pronta; gravada à venda, traz valor e data, e a frase diz só o que se sabe: o preço
     daquele dia (o site pode ter publicado outro depois). */
  function precoGravado(card) {
    const meta = card.querySelector('#projPriceMeta');
    const linha = meta ? meta.textContent : '';
    const pronta = linha.match(/(?:Último preço visto|Preço visto em|Antes de (?:acabar|sair) custava)\b.*?\d\.(?=\s|$)/);
    if (pronta) return pronta[0];
    const valor = card.querySelector('#projPriceValue');
    const preco = valor && valor.textContent.match(/R\$\s*[\d.]+,\d{2}/);
    const dia = linha.match(/\d{2}\/\d{2}\/\d{4}/);
    return preco && dia ? 'Preço visto em ' + dia[0] + ': ' + preco[0] + '.' : '';
  }

  /* Sem leitura de hoje (o robô não leu esse, ou o prices.json não chegou): o que está na tela
     é o preço gravado na página. Fica, mas com a data dele e sem "ao vivo". */
  function precoSemLeitura(card) {
    const rotulo = card.querySelector('.proj-price-label');
    const valor = card.querySelector('#projPriceValue');
    const meta = card.querySelector('#projPriceMeta');
    if (!rotulo || !valor) return;
    let texto = rotulo.textContent;
    if (/R\$/.test(valor.textContent) && !/importado/i.test(texto)) {
      const dia = (texto + ' ' + (meta ? meta.textContent : '')).match(/\d{2}\/\d{2}\/\d{4}/);
      texto = dia ? 'Preço visto em ' + dia[0] : 'Último preço visto';
    }
    rotuloDoCartao(card, texto, false);
    // Sem leitura não tem o botão do aviso por e-mail: a frase gravada não fica prometendo sozinha
    if (meta) meta.textContent = meta.textContent.replace(AVISA, '').trim();
  }

  /* Quem não dá pra comprar hoje: sem estoque, anúncio retirado ou só importado.
     O botão da loja continua (menos no retirado, que o link morreu junto). Roda só em
     /projetor/{slug}.html: em outra página não existe .proj-price-card. */
  function patchIndisponiveisDOM(indisponiveis, produtos) {
    try {
      const card = document.querySelector('.proj-price-card[data-marca][data-modelo]');
      if (!card) return;
      const cardKey = norm(card.dataset.marca) + '|' + norm(card.dataset.modelo);

      // ─── 1. Selo no topo (.proj-badges) ───────────────────────────────────────
      // Sai sempre, antes de olhar a situação: quem voltou a ter preço não pode ficar com o
      // "Sem estoque" de uma visita que o navegador guardou.
      const badgesContainer = document.querySelector('.proj-badges');
      if (badgesContainer) {
        const STATUS_RE = /^(Estoque nacional|Importado|Sem estoque|Esgotado|Anúncio retirado|Indispon[ií]vel|Verificando preço)\b/i;
        badgesContainer.querySelectorAll('.proj-badge').forEach(function(b) {
          if (STATUS_RE.test(b.textContent.trim())) b.remove();
        });
      }

      // À venda: o resto do cartão é do projetor-page.js
      const live = liveDoCard(produtos);
      if (live && live.preco_atual) return;

      let item = null;
      for (const x of indisponiveis || []) {
        if (norm(x.marca) + '|' + norm(x.modelo) === cardKey) { item = x; break; }
      }
      const motivo = item ? item.motivo : '';
      // UI2 é quem diz o que cada motivo significa. Motivo de diagnóstico do robô ("sem preço
      // final ou sem vencedor") não é esgotado: já escondeu a compra de produto que vendia.
      const sit = window.UI2 && UI2.situacao ? UI2.situacao({ indisponivel_motivo: motivo }) : { tipo: 'sem_leitura' };

      if (badgesContainer && motivo) {
        const newBadge = document.createElement('span');
        newBadge.className = 'proj-badge proj-status-badge';
        newBadge.textContent = {
          sem_estoque: 'Sem estoque', importado: 'Importado', retirado: 'Anúncio retirado'
        }[sit.tipo] || 'Verificando preço';
        badgesContainer.appendChild(newBadge);
      }
      if (sit.tipo === 'sem_leitura') {
        precoSemLeitura(card);
        // Gravada fora de venda, a página traz os substitutos daquele dia, só com o nome: confere
        // com o preço de hoje, senão o "dá pra comprar hoje" é só palpite
        if (card.querySelector('#projParecidos a')) patchParecidosDOM(card);
        return;
      }

      const altura = card.offsetHeight;   // a de antes de mexer, ver o patchParecidosDOM
      card.classList.add('fora');   // botão cinza e "me avise" na frente (projetor-v2.css)

      // ─── 2. Rótulo, valor e linha de baixo ────────────────────────────────────
      const labelEl = card.querySelector('.proj-price-label');
      const valueEl = card.querySelector('#projPriceValue, .proj-price-value');
      const metaEl = card.querySelector('#projPriceMeta, .proj-price-meta');
      const linha = metaEl ? metaEl.textContent : '';
      // Só chama de "preço do importado" o que a página gravou como tal. Quem vendia aqui e
      // virou só importado tem na página o preço nacional, que não é o que a pessoa vai pagar.
      const precoImportado = sit.tipo === 'importado' &&
        (/importado/i.test(labelEl ? labelEl.textContent : '') || /\(importado\)/i.test(linha));
      if (precoImportado) {
        rotuloDoCartao(card, 'Preço do importado', false);
        if (metaEl) metaEl.textContent = linha.replace(/^Verificado em/, 'Visto em').replace(/\s*\(importado\)/i, '');
      } else {
        const frases = sit.tipo === 'sem_estoque' ? [] : [sit.frase + '.'];
        frases.push(precoGravado(card));
        const faixa = item.faixa || {};
        if (sit.tipo === 'sem_estoque' && faixa.min > 0 && faixa.max > 0) {
          frases.push('Faixa de preço dele: R$ ' + Math.round(faixa.min).toLocaleString('pt-BR') +
            ' a R$ ' + Math.round(faixa.max).toLocaleString('pt-BR') + '.');
        }
        if (sit.tipo !== 'retirado') frases.push(AVISA);
        rotuloDoCartao(card, 'Situação', false);
        if (valueEl) valueEl.textContent = sit.tipo === 'retirado' ? 'Anúncio retirado' : 'Sem estoque';
        if (metaEl) metaEl.textContent = frases.filter(Boolean).join(' ');
      }

      // ─── 3. O que era de quem tinha preço sai ─────────────────────────────────
      const cond = card.querySelector('#projPrecoCond');
      if (cond) { cond.textContent = ''; cond.hidden = true; }
      const regua = card.querySelector('.regua-blk');
      if (regua) regua.remove();
      const cupomSlot = card.querySelector('#projCupomSlot');
      if (cupomSlot) cupomSlot.innerHTML = '';

      // ─── 4. Aviso de imposto: elemento próprio (.proj-importado) ──────────────
      // Antes o texto entrava no "último <p>" do cartão, e isso já apagou a frase do
      // consentimento uma vez; quando o <p> saiu das páginas, o aviso sumiu calado.
      const avisoImp = card.querySelector('.proj-importado');
      if (sit.tipo !== 'importado') { if (avisoImp) avisoImp.remove(); }
      else if (!avisoImp && cond) {
        const p = document.createElement('p');
        p.className = 'proj-importado';
        p.innerHTML = AVISO_IMPORTADO;
        cond.insertAdjacentElement('afterend', p);
      }

      // ─── 5. Botões: mesmo link, sem preço ─────────────────────────────────────
      const btnsEl = card.querySelector('#projStoreBtns, .proj-store-btns');
      const semBotao = sit.tipo === 'retirado' || !btnsEl || !btnsEl.querySelector('.proj-store-btn');
      if (btnsEl) {
        btnsEl.style.display = semBotao ? 'none' : '';
        btnsEl.querySelectorAll('.store-price').forEach(function(el) { el.textContent = 'Ver na loja'; });
        btnsEl.querySelectorAll('.winner-badge, .store-cond').forEach(function(el) { el.remove(); });
        btnsEl.querySelectorAll('.store-winner').forEach(function(el) { el.classList.remove('store-winner'); });
      }
      const comissao = card.querySelector('#projComissao');
      if (comissao) comissao.hidden = semBotao;

      patchParecidosDOM(card, altura);
      injetarAlertaEstoque(card, motivo);
    } catch (e) { /* nunca derrubar os outros patches */ }
  }

  /* "Dá pra comprar hoje no lugar dele": os substitutos do data/parecidos.json que têm preço
     no dia, na ordem da lista, no máximo 3. Sem lista, sem ninguém à venda ou com o arquivo
     fora do ar, o bloco não aparece. */
  function patchParecidosDOM(card, altura) {
    const caixa = card.querySelector('#projParecidos');
    const slug = slugDaPagina();
    if (!caixa || !slug || !window.UI2) return;
    // A lista vem de outro arquivo. Quem foi gravado à venda e esgotou perde régua e cupom agora
    // e ganha a lista depois: até ela chegar o cartão segura a altura, senão o vídeo sobe e desce
    if (altura) card.style.minHeight = altura + 'px';
    buscarJson(basePath() + 'data/parecidos.json')
      .then(function (j) {
        card.style.minHeight = '';
        const aVenda = {};
        (window.PROJETORES_DATA || []).forEach(function (p) {
          if (p.preco_atual != null) aVenda[UI2.slugDe(p)] = p;
        });
        const lista = ((j && j.substitutos) || {})[slug] || [];
        const itens = lista.filter(function (s) { return s !== slug && aVenda[s]; }).slice(0, 3);
        caixa.textContent = '';
        caixa.hidden = !itens.length;
        if (!itens.length) return;
        // textContent em tudo: nome e preço são dado, nunca HTML
        function parte(tag, classe, texto, dentro) {
          const el = document.createElement(tag);
          if (classe) el.className = classe;
          el.textContent = texto;
          dentro.appendChild(el);
          return el;
        }
        const RES = { '1280x720': '720p', '1920x1080': '1080p', '3840x2160': '4K' };
        parte('div', 'proj-parecidos-tit', 'Dá pra comprar hoje no lugar dele', caixa);
        itens.forEach(function (s) {
          const p = aVenda[s];
          const a = parte('a', 'proj-parecido', '', caixa);
          a.href = s + '.html';
          const nome = parte('span', 'pp-nome', p.marca + ' ' + p.modelo, a);
          const dados = [p.brilho_ansi > 0 ? Number(p.brilho_ansi).toLocaleString('pt-BR') + ' ANSI' : '', RES[p.resolucao_nativa] || ''].filter(Boolean);
          if (dados.length) parte('small', '', dados.join(' · '), nome);
          const preco = parte('span', 'pp-preco', 'R$ ' + Math.round(p.preco_atual).toLocaleString('pt-BR'), a);
          const curto = condicaoCurta(p);
          if (curto) parte('small', '', curto, preco);
        });
      })
      .catch(function () { card.style.minHeight = ''; caixa.hidden = true; });
  }

  /* Atualiza o JSON-LD (Product > offers) da página do projetor com o preço AO VIVO do
     prices.json: o gravado é do último cartão da semana, e o Googlebot roda o JS e lê este.
     Quem não dá pra comprar fica SEM `offers`: pro Google, oferta sem preço é erro, e o
     `review` do produto basta. Página sem `review` (a "em breve") mantém a oferta, sem preço.
     Robô que não leu o preço: não mexe no gravado. O programa que grava o cartão segue o
     mesmo contrato. Roda só em /projetor/ (precisa do .proj-price-card com marca/modelo). */
  function patchJsonLdDOM(produtos, indisponiveis) {
    const card = document.querySelector('.proj-price-card[data-marca][data-modelo]');
    if (!card) return;
    const key = norm(card.dataset.marca) + '|' + norm(card.dataset.modelo);

    let live = null;
    for (const p of produtos || []) {
      if (norm(p.marca) + '|' + norm(p.modelo) === key) { live = p; break; }
    }
    let isOut = false, retirado = false;
    for (const x of indisponiveis || []) {
      if (norm(x.marca) + '|' + norm(x.modelo) === key) {
        // Motivo fora do enum = diagnóstico do checker (M7): não vira OutOfStock
        isOut = esgotadoDeVerdade(x.motivo);
        retirado = norm(x.motivo) === 'indisponivel';
        break;
      }
    }
    const vende = !!(live && live.preco_atual);   // mesma régua do UI2.situacao: com preço, vende
    if (!vende && !isOut) return;

    const sellerMap = { aliexpress: 'AliExpress', shopee: 'Shopee', mercado_livre: 'Mercado Livre', ml: 'Mercado Livre' };
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const sc of scripts) {
      let obj;
      try { obj = JSON.parse(sc.textContent); } catch (e) { continue; }
      if (!obj || obj['@type'] !== 'Product') continue;
      if (vende) {
        // A página gravada como esgotada não tem oferta: na volta ela nasce aqui, completa.
        const off = obj.offers = obj.offers || { '@type': 'Offer', url: obj.url };
        const mks = live.marketplaces || {}, v = live.marketplace_vencedor;
        // url = link do vencedor. Sem isto a Offer ficava com o link de geração da página,
        // que pode ser de canal que já saiu (Wanbo X5 Pro, 15/09: seller Shopee e url do
        // Ali morto). mercado_livre/ml são o mesmo canal (mergeOverlay cria o alias).
        const wl = mks[v] || (v === 'ml' ? mks.mercado_livre : (v === 'mercado_livre' ? mks.ml : null)) || {};
        const d = new Date(); d.setDate(d.getDate() + 7);
        if (wl.link) off.url = wl.link;
        off.priceCurrency = 'BRL';
        off.price = (Math.round(live.preco_atual * 100) / 100).toFixed(2);
        off.priceValidUntil = d.toISOString().slice(0, 10);
        off.availability = 'https://schema.org/InStock';
        if (sellerMap[v]) off.seller = { '@type': 'Organization', name: sellerMap[v] };
      } else if (obj.review) {
        delete obj.offers;
      } else if (obj.offers) {
        delete obj.offers.price;             // o gravado é de quando ainda vendia
        delete obj.offers.priceValidUntil;
        obj.offers.availability = 'https://schema.org/' + (retirado ? 'Discontinued' : 'OutOfStock');
      }
      sc.textContent = JSON.stringify(obj, null, 2);
      break;
    }

    // Cupom: em pagina de vencedor != Ali e SEM cupom do Mercado Livre, limpa o slot pra nao exibir
    // o cupom Ali estatico/legado (levaria ao caminho mais caro). mergeOverlay ja zerou os
    // cupons Ali injetados via JS; isto mata so o fallback SSR baked na pagina.
    if (live && live.marketplace_vencedor && live.marketplace_vencedor !== 'aliexpress') {
      const ml = (live.marketplaces || {}).mercado_livre || {};
      if (!ml.cupom) {
        const cslot = document.getElementById('projCupomSlot');
        if (cslot) cslot.innerHTML = '';
      }
    }
  }

  /* Selo "menor preco do historico" (etapa 2.1). Verdadeiro quando o preco de HOJE
     e o menor da serie inteira do precos.db (prices.json: preco_min_historico inclui
     a rodada de hoje; tolerancia de 50 centavos = mesma regua do tooltip do grafico).
     Copy honesta: o selo cita a data real de inicio da serie DESTE produto
     (historico_desde) e so entra com 14+ dias de historico — "menor preco" de uma
     serie de 3 dias nao diz nada. */
  function isMenorHistorico(live) {
    if (!live || !live.preco_atual || !live.preco_min_historico || !live.historico_desde) return false;
    // cupom que já venceu: na loja o preço é outro
    if (window.UI2 && window.UI2.condicaoPreco && window.UI2.condicaoPreco(live).tipo === 'cupom_venceu') return false;
    // empate exato com o mínimo (o exportador clampa min <= atual; 0.005 = só ruído
    // de float). Tolerância maior afirmaria "menor do histórico" com preço ACIMA
    // do mínimo que o gráfico da própria página exibe — mentira por centavos.
    if (live.preco_atual > live.preco_min_historico + 0.005) return false;
    // série flat (min==max) tornaria o selo permanente e vazio — exige variação real
    if (!(live.preco_max_historico > live.preco_min_historico + 0.5)) return false;
    var ini = new Date(live.historico_desde + 'T00:00:00');
    return !isNaN(ini) && (Date.now() - ini.getTime()) >= 14 * 864e5;
  }

  function liveDoCard(produtos) {
    var card = document.querySelector('.proj-price-card[data-marca][data-modelo]');
    if (!card) return null;
    var key = norm(card.dataset.marca) + '|' + norm(card.dataset.modelo);
    for (var i = 0; i < (produtos || []).length; i++) {
      var p = produtos[i];
      if (norm(p.marca) + '|' + norm(p.modelo) === key) return p;
    }
    return null;
  }

  /* Selo no card de preco do topo, logo abaixo do "Verificado em ...".
     Elemento proprio (.proj-lowest-flag, estilo no projetor.css) — nao disputa
     com o projetor-page.js, que reescreve só #projPriceValue/#projPriceMeta.
     O HTML gravado pode já trazer o selo (assim ele não empurra a página quando o preço
     chega): aqui atualiza a data, põe se faltar e tira se o preço de hoje não é o menor. */
  function patchMenorPrecoDOM(produtos) {
    try {
      var card = document.querySelector('.proj-price-card[data-marca][data-modelo]');
      if (!card) return;
      var live = liveDoCard(produtos);
      var flag = card.querySelector('.proj-lowest-flag');
      if (!isMenorHistorico(live)) { if (flag) flag.remove(); return; }
      if (!flag) {
        flag = document.createElement('div');
        flag.className = 'proj-lowest-flag';
        var metaEl = card.querySelector('#projPriceMeta, .proj-price-meta');
        if (metaEl) metaEl.insertAdjacentElement('afterend', flag);
        else card.insertBefore(flag, card.firstChild);
      }
      flag.innerHTML = 'Menor preço do nosso histórico <span>(monitorado desde ' +
        live.historico_desde.split('-').reverse().join('/') + ')</span>';
    } catch (e) { /* nunca derrubar os outros patches */ }
  }

  // AliExpress e Mercado Livre são "no", Shopee e Amazon são "na"
  function naLoja(mk) {
    return ({ aliexpress: 'no AliExpress', shopee: 'na Shopee', mercado_livre: 'no Mercado Livre',
      ml: 'no Mercado Livre', amazon: 'na Amazon' })[mk] || 'na loja';
  }

  // "com cupom" / "no Pix" pra pôr do lado do preço do dia; '' quando não tem condição
  function condicaoCurta(p) {
    return window.UI2 && UI2.condicaoPreco ? UI2.condicaoPreco(p).curto : '';
  }
  // o anúncio do Mercado Livre não mostra o código: atalho que leva direto pra lá escreve ele
  function cupomDoML(p, antes, depois) {
    const c = p.marketplace_vencedor === 'mercado_livre' && window.UI2 && UI2.cupomML ? UI2.cupomML(p) : null;
    return c ? antes + UI2.esc(c.codigo) + depois : '';
  }

  /* O preço publicado pode não ser o que a loja cobra agora: 'cupom' = foi lido com um cupom que já
     venceu; '30/12' = foi lido outro dia; '' = é de hoje. Fora do '', nenhum texto diz "hoje". */
  function precoVelho(p) {
    if (!window.UI2 || !UI2.lidoEm) return '';
    return UI2.condicaoPreco(p).tipo === 'cupom_venceu' ? 'cupom' : UI2.lidoEm(p);
  }

  /* Pagina de projetor e longa (~7000px) e o unico botao de compra fica no topo.
     Injeta um card "Comprar agora — R$ X" como 1o item de "Proximos passos" (fim da pagina),
     SO pra produto disponivel, linkando pro marketplace vencedor. Esgotado nao ganha nada. */
  function patchBuyCtaDOM(produtos) {
    const ctaFinal = document.querySelector('.proj-cta-final');
    if (!ctaFinal || ctaFinal.querySelector('.proj-cta-buy')) return;
    const card = document.querySelector('.proj-price-card[data-marca][data-modelo]');
    if (!card) return;
    const key = norm(card.dataset.marca) + '|' + norm(card.dataset.modelo);
    let live = null;
    for (const p of produtos || []) {
      if (norm(p.marca) + '|' + norm(p.modelo) === key) { live = p; break; }
    }
    if (!live || !live.preco_atual) return; // so disponivel
    const venc = live.marketplace_vencedor;
    const mk = (live.marketplaces || {})[venc] || (live.marketplaces || {}).mercado_livre || {};
    if (!mk.link) return;
    const loja = naLoja(venc);
    const preco = 'R$ ' + Math.round(live.preco_atual).toLocaleString('pt-BR');
    const curto = condicaoCurta(live);
    const a = document.createElement('a');
    a.href = mk.link; a.target = '_blank'; a.rel = 'noopener nofollow sponsored';
    a.className = 'proj-cta-card proj-cta-buy';
    a.style.cssText = 'border-color:var(--border-hover);background:linear-gradient(135deg,rgba(79,163,199,0.12),rgba(123,140,255,0.05));';
    var pitch = isMenorHistorico(live)
      ? 'Menor preço do nosso histórico, ' + loja + '. Testado no canal.'
      : 'Melhor preço ' + (precoVelho(live) ? 'na última leitura, ' : 'de hoje ') + loja + ', testado no canal.';
    a.innerHTML = '<h4 style="color:var(--accent)">Comprar agora · ' + preco +
      (curto ? ' <small>' + curto + '</small>' : '') + '</h4>' +
      '<p>' + pitch + cupomDoML(live, ' Cupom ', ', cole na hora de pagar.') + '</p>';
    ctaFinal.insertBefore(a, ctaFinal.firstChild);
  }

  /* CTA fixo no rodapé do MOBILE nas páginas de projetor: a página tem ~7000px
     e, entre o card do topo e o "Comprar agora" do fim, não havia nenhum caminho
     de compra. Mesmo padrão da barra .pa-mobile-cta já validada nos acessórios —
     CSS injetado aqui porque /projetor/ não carrega acessorio.css. Só produto
     disponível; esgotado não ganha barra. O <a> usa a classe .proj-mobile-cta,
     que o tracking de clique já mapeia como botao 'mobile_sticky'. */
  function patchMobileCtaDOM(produtos) {
    try {
      if (document.querySelector('.proj-mobile-bar')) return;
      const card = document.querySelector('.proj-price-card[data-marca][data-modelo]');
      if (!card) return;
      const key = norm(card.dataset.marca) + '|' + norm(card.dataset.modelo);
      let live = null;
      for (const p of produtos || []) {
        if (norm(p.marca) + '|' + norm(p.modelo) === key) { live = p; break; }
      }
      if (!live || !live.preco_atual) return;
      const venc = live.marketplace_vencedor;
      const mk = (live.marketplaces || {})[venc] || (live.marketplaces || {}).mercado_livre || {};
      if (!mk.link) return;

      // Tokens do v2 COM fallback: /projetor/ carrega v2.css + projetor-v2.css e não
      // o compat-v2.css, então --primary/--accent/--border/--text-dim não existiam lá,
      // o var() inválido virava unset e o botão saía como link sublinhado sem fundo
      // (auditoria 24/09/2026, js-compartilhado-01). Botão de compra = --cta, mesma
      // regra do .proj-store-btn.store-winner do projetor-v2.css.
      const style = document.createElement('style');
      style.textContent =
        '.proj-mobile-bar{display:none;position:fixed;bottom:0;left:0;right:0;z-index:900;background:rgba(9,12,17,0.96);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px);border-top:1px solid var(--line,#1F2A3C);padding:12px 16px;align-items:center;justify-content:space-between;gap:12px}' +
        '.proj-mobile-bar .preco-min{font-family:var(--mono,monospace);font-size:12px;font-weight:600;color:var(--txt-2,#8D9CB2);text-transform:uppercase;letter-spacing:-0.02em;line-height:1.3;white-space:nowrap}' +
        '.proj-mobile-bar .preco-val{font-family:var(--mono,monospace);font-size:19px;font-weight:700;color:var(--brand,#5BC8EE);line-height:1.1;margin-top:3px;white-space:nowrap}' +
        '.proj-mobile-bar .preco-cod{font-size:12px;line-height:1.3;color:var(--txt-2,#8D9CB2);white-space:nowrap}' +
        '.proj-mobile-bar .preco-val small{margin-left:-4px;font-family:Inter,sans-serif;font-size:12px;font-weight:500;color:var(--txt-2,#8D9CB2)}' +
        '.proj-mobile-bar a.proj-mobile-cta{flex:1;max-width:220px;display:flex;align-items:center;justify-content:center;min-height:46px;padding:10px 8px;text-align:center;text-decoration:none;line-height:1.2;background:var(--cta,#FFB92E);color:#14100A;font-family:var(--display,sans-serif);font-weight:700;font-size:14px;border-radius:var(--radius,8px);transition:transform 100ms,filter 100ms}' +
        '.proj-mobile-bar a.proj-mobile-cta:hover{filter:brightness(1.08)}' +
        '.proj-mobile-bar a.proj-mobile-cta:active{transform:translateY(2px)}' +
        // A folga do body só existe junto com a barra (este style só entra quando ela entra) e
        // cobre também o botão em duas linhas (preço de 5 dígitos com "com cupom" em 360)
        '@media (max-width:880px){.proj-mobile-bar.visivel{display:flex}body{padding-bottom:82px}}';
      document.head.appendChild(style);

      const bar = document.createElement('div');
      bar.className = 'proj-mobile-bar';
      const info = document.createElement('div');
      const velho = precoVelho(live);
      const rotulo = isMenorHistorico(live) ? 'Menor preço do histórico' : velho === 'cupom' ? 'Último preço lido' :
        velho ? 'Preço em ' + velho : 'Melhor preço hoje';
      const curto = condicaoCurta(live);
      info.innerHTML = '<div class="preco-min">' + rotulo + '</div><div class="preco-val">R$ ' +
        Math.round(live.preco_atual).toLocaleString('pt-BR') + (curto ? ' <small>' + curto + '</small>' : '') + '</div>' +
        cupomDoML(live, '<div class="preco-cod">cupom ', '</div>');
      const a = document.createElement('a');
      a.className = 'proj-mobile-cta';
      a.href = mk.link;
      a.target = '_blank';
      a.rel = 'noopener nofollow sponsored';
      a.textContent = 'Ver ' + naLoja(venc) + '\u00a0↗';   // a seta nunca fica sozinha na linha de baixo
      bar.appendChild(info);
      bar.appendChild(a);
      document.body.appendChild(bar);

      // Só aparece depois que os botões do cartão saem por cima, e some quando eles voltam:
      // com os dois na tela ela repetia o botão e cobria o que a pessoa estava lendo.
      // A margem de baixo gigante faz "ainda não cheguei nos botões" contar como visível.
      const botoes = card.querySelector('#projStoreBtns') || card;
      if (typeof IntersectionObserver !== 'function') { bar.classList.add('visivel'); return; }
      const topo = document.querySelector('header.topo');
      new IntersectionObserver(function (ents) {
        bar.classList.toggle('visivel', !ents[ents.length - 1].isIntersecting);
      }, { rootMargin: '-' + (topo ? topo.offsetHeight : 0) + 'px 0px 99999px 0px' }).observe(botoes);
    } catch (e) { /* nunca derrubar os outros patches */ }
  }

  /* Aviso de preço: ramo do produto COM preço publicado, irmão do
     patchIndisponiveisDOM. Ancorado no MESMO liveDoCard(), que procura o
     .proj-price-card[data-marca][data-modelo] — elemento que existe nas 76
     páginas de /projetor/ e em ZERO das 45 outras que carregam este arquivo
     (medido: grep de 'proj-price-card' nas não-projetor dá 0). Então nenhuma
     listagem pode repetir o formulário, e a defesa é estrutural em vez de um
     teste de pathname, que quebraria calado se a estrutura de pastas mudasse.

     Partição medida no prices.json de 09/09: das 76 páginas, 51 ganham o botão
     de PREÇO, 20 o de ESTOQUE e 5 nenhum (4 'indisponivel', que o Re-Check
     exclui de propósito, e o X30, que é falha de medição). Sem sobreposição. */
  function patchAlertaPrecoDOM(produtos) {
    try {
      var card = document.querySelector('.proj-price-card[data-marca][data-modelo]');
      if (!card) return;
      var live = liveDoCard(produtos);
      if (!live || !live.preco_atual) return;
      var venc = live.marketplace_vencedor;
      var mk = (live.marketplaces || {})[venc] || (live.marketplaces || {}).mercado_livre || {};
      // Sem bail em !mk.link, ao contrário dos irmãos de compra: aqui o link é
      // só o "ver na loja" do estado jaabaixo, não a razão do bloco existir.
      injetarAlertaPreco(card, live.preco_atual, mk.link || '', precoVelho(live), cupomDoML(live, ' Cupom ', ', cole na hora de pagar.'));
      historicoDesde = live.historico_desde || '';
      menorDoHistorico();
    } catch (e) { /* nunca derrubar os outros patches */ }
  }

  /* "Menor preço dos últimos 4 meses" embaixo do valor do aviso (30/12/2026): a pessoa pede um
     preço que já aconteceu. Quem calcula é o gráfico (window.HISTORICO_PRECO), que só baixa o
     histórico quando precisa: sem o dado, a linha não aparece. Projetor acompanhado há menos
     tempo que isso diz desde quando; com menos de 30 dias não diz nada, porque o menor é quase
     sempre o de hoje e pareceria uma promoção. */
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto',
    'setembro', 'outubro', 'novembro', 'dezembro'];
  var historicoDesde = '';
  function menorDoHistorico() {
    const el = document.getElementById('ap-menor');
    const h = window.HISTORICO_PRECO;
    if (!el || !h || !(h.menor120 > 0)) return;
    const ini = /^\d{4}-\d{2}-\d{2}/.test(historicoDesde) ? new Date(historicoDesde.slice(0, 10) + 'T00:00:00') : null;
    const dias = ini ? (Date.now() - ini.getTime()) / 864e5 : 120;
    if (dias < 30) return;
    el.textContent = 'Menor preço ' + (dias < 120 ? 'desde ' + MESES[ini.getMonth()] : 'dos últimos 4 meses') +
      ': R$ ' + precoBrCentavosAlerta(Math.round(h.menor120 * 100)) + '.';
    el.hidden = false;
  }
  document.addEventListener('historico-pronto', menorDoHistorico);

  /* Busca JSON com prazo (01/10/2026). Sem prazo, uma resposta que nunca chega
     deixava o PRICES_OVERLAY_READY pendurado pra sempre: na /projetor/ o preço
     assado no HTML ficava na tela sem aviso, e comparar/qual-projetor (que
     esperam o overlay antes do 1º render) nem renderizavam. Estourado o prazo,
     cai no caminho de falha que já existia (site com o dado estático).
     O timer cobre também a leitura do corpo (r.json()). Sem AbortController
     (Safari < 11.1) fica como antes, sem prazo. */
  var PRAZO_FETCH_MS = 15000;
  function buscarJson(url) {
    var opts = { cache: 'no-store' };
    var timer = null;
    if (typeof AbortController === 'function') {
      var ctrl = new AbortController();
      opts.signal = ctrl.signal;
      timer = setTimeout(function () { ctrl.abort(); }, PRAZO_FETCH_MS);
    }
    function limpa() { if (timer) { clearTimeout(timer); timer = null; } }
    return fetch(url, opts)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (j) { limpa(); return j; }, function (e) { limpa(); throw e; });
  }

  /* Os remendos do cartão usam o UI2 (ui-interacoes.js) e dividem o cartão com o
     projetor-page.js, e os três arquivos são defer. Em rede rápida a resposta podia chegar
     antes de os outros dois rodarem. Esperando a página montar existe UMA ordem só, e na mesma
     tarefa do navegador (nada pisca no meio): os remendos daqui e, em seguida, o
     projetor-page.js. */
  function paginaMontada() {
    return new Promise(function (pronta) {
      if (document.readyState === 'complete') { pronta(); return; }
      document.addEventListener('DOMContentLoaded', pronta);
      window.addEventListener('load', pronta);
    });
  }

  function applyOverlay() {
    const bp = basePath();
    // Cada arquivo falha sozinho (30/12/2026). Sem o prices.json o site fica no dado gravado,
    // mas os endereços das páginas continuam: antes a falha do preço derrubava os dois.
    const fetchPrices = buscarJson(bp + 'data/prices.json').catch(function (err) {
      console.warn('[prices-overlay] prices.json falhou, site usa dados estaticos:', err && err.message);
      return null;
    });
    // slugs.json é opcional — se falhar, site funciona sem links clicáveis nas ferramentas
    const fetchSlugs = buscarJson(bp + 'data/slugs.json')
      .catch(function () { return null; });

    return Promise.all([fetchPrices, fetchSlugs, paginaMontada()])
      .then(function (results) {
        const j = results[0];
        const slugMap = results[1] || {};
        const card = document.querySelector('.proj-price-card[data-marca][data-modelo]');
        window.SLUGS_MAP = slugMap;
        if (card) completarCartao(card);

        if (!j) {
          mergeOverlay([], [], slugMap);
          if (card) {
            precoSemLeitura(card);
            // Sem o preço de hoje não dá pra dizer o que dá pra comprar hoje
            card.querySelector('#projParecidos').hidden = true;
            card.classList.add('pronto');
          }
          return null;
        }

        const meta = j.metadata || {};
        const result = mergeOverlay(j.produtos || [], meta.indisponiveis || [], slugMap);
        window.PRICES_METADATA = meta;

        const indispList = meta.indisponiveis || [];
        const prodList = j.produtos || [];
        patchIndisponiveisDOM(indispList, prodList);
        patchJsonLdDOM(prodList, indispList);
        patchMenorPrecoDOM(prodList);
        patchBuyCtaDOM(prodList);
        patchMobileCtaDOM(prodList);
        // Por último de propósito: patchBuyCtaDOM e patchMobileCtaDOM são os
        // caminhos de compra, e nada do alerta pode atrasá-los ou quebrá-los.
        patchAlertaPrecoDOM(prodList);
        // O CSS guarda a altura do que ainda ia entrar no cartão; daqui pra frente não precisa
        if (card) card.classList.add('pronto');

        if (location.search.indexOf('debug=1') !== -1) {
          console.log('[prices-overlay] ok — merged=' + result.merged + ' zerados=' + result.zerados + ' slugged=' + result.slugged + ' de ' + (window.PROJETORES_DATA || []).length + ' (atualizado_em=' + meta.atualizado_em + ')');
        }
        return result;
      })
      .catch(function (err) {
        console.warn('[prices-overlay] falhou, site usa dados estaticos:', err && err.message);
        return null;
      });
  }

  /* Tracking GA4 — listener delegado único.
     click_affiliate: as páginas de acessório já medem com onclick próprio (nenhum
     botão de lá usa as classes daqui); isto cobre o resto: /projetor/, comparar, qual-projetor
     e precos. Mesmos params do padrão dos acessórios (product_slug/loja/botao).
     O campo se chama "botao" de proposito: "source" e nome reservado do GA4 e o Google
     lia como origem da visita ("card_topo" no lugar de "youtube"). Nunca voltar
     a usar source/medium/campaign em evento.
     copy_coupon (etapa 2.1): cobre TODOS os botões de copiar cupom do site,
     inclusive os assados estáticos nas páginas (que não têm gtag no onclick).
     Sem gtag na página, não faz nada. */
  function initClickTracking() {
    var SOURCES = [
      ['.proj-cta-buy',    'cta_fim'],
      ['.proj-mobile-cta', 'mobile_sticky'],
      ['.proj-store-btn',  'card_topo'],
      ['.pt-offer-btn',    'tabela_precos'],
      ['.cp-store-btn',    'comparador'],
      ['.qp-store-btn',    'recomendador'],
      ['.btn-loja',        'v2_card'],
      ['.ae-loja',         'alerta_ja_abaixo']
    ];
    var COPY_SOURCES = [
      ['.copy-btn',            'card_topo'],
      ['.cp-cupom-copy',       'comparador'],
      ['.qp-coupon-copy',      'recomendador'],
      ['.pt-coupon[data-cod]', 'tabela_precos']
    ];
    // Produto: SEMPRE o endereço da página dele (flixtone-d10s). Nas ferramentas sai do nome
    // no card mais próximo, convertido pelo UI2.slugDe: antes ia o nome ("FlixTone D10S") e o
    // mesmo projetor contava duas vezes no relatório.
    function resolveProduto(el) {
      var produto = slugDaPagina();
      if (produto) return produto;
      var card = el.closest('.qp-card');
      var nEl = card && card.querySelector('.qp-card-name');
      if (nEl) produto = nEl.textContent.trim();
      if (!produto) {
        // comparador: botões de loja/cupom vivem nos cards do #purchaseGrid (.cp-pcard)
        var pcard = el.closest('.cp-pcard');
        if (pcard) {
          var b = pcard.querySelector('.cp-pcard-brand');
          var mo = pcard.querySelector('.cp-pcard-model');
          produto = ((b ? b.textContent : '') + ' ' + (mo ? mo.textContent : '')).trim();
        }
      }
      if (!produto) {
        var row = el.closest('tr, .pt-card');
        var nm = row && row.querySelector('.pt-name-txt');
        if (nm) produto = nm.textContent.trim();
      }
      if (!produto) {
        // cards do redesign v2 (home/páginas de código): marca+modelo no .m-nome ou .vs-card
        var v2 = el.closest('.prod, .vs-card');
        if (v2) {
          var ma = v2.querySelector('.m-marca, .v-marca');
          var mo = v2.querySelector('.m-modelo, .v-modelo');
          produto = ((ma ? ma.textContent : '') + ' ' + (mo ? mo.textContent : '')).trim();
        }
      }
      return window.UI2 && UI2.slugDe ? UI2.slugDe(produto) : produto;
    }
    document.addEventListener('click', function (e) {
      try {
        if (typeof gtag !== 'function' || !e.target || !e.target.closest) return;
        var a = null, source = '';
        for (var i = 0; i < SOURCES.length; i++) {
          a = e.target.closest(SOURCES[i][0]);
          if (a) { source = SOURCES[i][1]; break; }
        }
        if (a && a.href) {
          var h = a.href;
          var loja = /aliexpress|awin1\./i.test(h) ? 'aliexpress'
                   : /shopee/i.test(h)             ? 'shopee'
                   : /mercadoli[bv]re|meli\.la/i.test(h) ? 'mercadolivre'
                   : /amazon/i.test(h)             ? 'amazon' : 'outra';
          gtag('event', 'click_affiliate', {
            product_slug: resolveProduto(a) || location.pathname,
            loja: loja,
            botao: source
          });
          return;
        }
        // Substituto no cartão de quem não dá pra comprar (patchParecidosDOM)
        var par = e.target.closest('.proj-parecido');
        if (par) {
          gtag('event', 'click_parecido', {
            product_slug: (String(par.getAttribute('href')).match(/([^\/]+?)(?:\.html)?$/) || [])[1] || '',
            origem: slugDaPagina(),
            botao: 'parecido_esgotado'
          });
          return;
        }
        // Copiar cupom — o código copiado identifica o cupom (mede qual converte)
        var c = null, csrc = '';
        for (var j = 0; j < COPY_SOURCES.length; j++) {
          c = e.target.closest(COPY_SOURCES[j][0]);
          if (c) { csrc = COPY_SOURCES[j][1]; break; }
        }
        if (!c) return;
        // sem Clipboard API a cópia não acontece na maioria das fontes — não
        // contar cópia falsa (o comparador tem fallback execCommand e fica
        // subcontado nesse cenário raro; melhor que inflar o funil inteiro)
        if (!navigator.clipboard) return;
        var cod = c.getAttribute('data-cod') || c.getAttribute('data-code') || '';
        if (!cod) {
          // botão assado estático: código fica no <code> do mesmo .proj-coupon
          var wrap = c.closest('.proj-coupon');
          var codeEl = wrap && wrap.querySelector('code');
          if (codeEl) cod = codeEl.textContent.trim();
        }
        if (!cod) return;
        gtag('event', 'copy_coupon', {
          cupom: cod,
          product_slug: resolveProduto(c) || location.pathname,
          botao: csrc
        });
      } catch (err) { /* tracking nunca pode quebrar a navegação */ }
    }, true);
  }
  initClickTracking();

  /* Até onde a pessoa rola a página do projetor (30/12/2026). Uma vez por seção por página, e
     só quando metade dela (ou meia tela, se ela for maior que a tela) ficou à vista por 1
     segundo: quem passa voando pro fim não conta. */
  function initRolagem() {
    var slug = slugDaPagina();
    if (!slug || typeof IntersectionObserver !== 'function') return;
    var secoes = [];
    var limiares = [];
    for (var i = 0; i <= 50; i++) limiares.push(i / 50);
    function para(s) { clearTimeout(s.timer); s.timer = null; }
    function conta(s) {
      if (s.timer || document.hidden) return;
      s.timer = setTimeout(function () {
        obs.unobserve(s.el);
        s.vendo = false;
        if (typeof gtag === 'function') gtag('event', 'rolagem_projetor', { parte: s.el.id, product_slug: slug });
      }, 1000);
    }
    var obs = new IntersectionObserver(function (ents) {
      ents.forEach(function (e) {
        var s = secoes.filter(function (x) { return x.el === e.target; })[0];
        var tela = e.rootBounds ? e.rootBounds.height : window.innerHeight;
        s.vendo = e.isIntersecting && e.intersectionRect.height >= Math.min(e.boundingClientRect.height, tela) / 2;
        if (s.vendo) conta(s); else para(s);
      });
    }, { threshold: limiares });
    ['historico-preco', 'pontos', 'bancada', 'comparou', 'acessorios', 'perguntas', 'videos', 'proximos']
      .forEach(function (id) {
        var el = document.getElementById(id);
        if (!el) return;
        secoes.push({ el: el, vendo: false, timer: null });
        obs.observe(el);
      });
    // Aba escondida não é leitura: para a conta e recomeça quando a pessoa volta
    document.addEventListener('visibilitychange', function () {
      secoes.forEach(function (s) { if (document.hidden) para(s); else if (s.vendo) conta(s); });
    });
  }
  initRolagem();

  // Exporto basePath pra outros scripts (busca global usa pra montar URLs)
  window.SITE_BASE_PATH = basePath();
  // O painel da home mostra "Me avisa se chegar a R$ X" com o MESMO palpite que
  // o form da página preenche; a regra mora aqui e só aqui (nunca portar).
  window.PRICES_ALERTA = { alvoPadraoCentavos: alvoPadraoCentavos, precoBrCentavosAlerta: precoBrCentavosAlerta };
  // O projetor-page.js escreve o cartão de quem tem preço e usa o mesmo jeito de pôr o rótulo
  window.PRICES_CARTAO = { rotulo: rotuloDoCartao };
  window.PRICES_OVERLAY_READY = applyOverlay();

  /* ── Preço novo ao VOLTAR pra página (01/10/2026) ──────────────────────────
     Sintoma: "entro na página do projetor e o preço está velho, só
     atualiza no F5". Na maioria das vezes a página não foi aberta de novo, foi
     RESTAURADA: aba que ficou aberta, botão voltar (bfcache), Chrome do celular
     ao voltar pro app. Nada roda de novo e o preço é o da hora em que ela abriu.
     Aqui, ao voltar, confere o metadata.atualizado_em do prices.json e, se
     mudou, recarrega a página.
     - Recarrega em vez de re-rodar os patches no lugar: eles reconstroem os
       botões de compra, e dois passes sobre o mesmo DOM é onde os patches
       brigam (ver test_botao_navegador.mjs). O reload é o caminho já testado.
     - Só em /projetor/: home, tabela, ranking, comparar, qual-projetor e a
       calculadora guardam filtro/escolha na memória, e recarregar apagaria.
     - Nunca com form de alerta aberto nem depois que a pessoa digitou algo
       (e-mail, valor-alvo, busca). O valor-alvo vem preenchido por JS, então
       "campo diferente do padrão" não serve: vale o evento de input real.
     - Uma recarga por versão por aba (sessionStorage): se a borda do GitHub
       Pages servir versões diferentes em POPs diferentes, não entra em laço. */
  var INTERVALO_CHECAGEM_MS = 5 * 60 * 1000;
  var CHAVE_RECARGA = 'schard_preco_recarregado_para';

  function iniciarPrecoAoVoltar() {
    if (!/\/projetor\/[^\/]+$/i.test(location.pathname)) return;
    var ultimaChecagem = Date.now();
    var checando = false;
    var digitou = false;
    document.addEventListener('input', function () { digitou = true; }, true);

    function lerSessao(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
    function gravarSessao(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* aba privada antiga */ } }
    function emUso() {
      if (digitou) return true;
      try { return !!document.querySelector('form.ae-form:not([hidden])'); } catch (e) { return true; }
    }
    function logVolta(msg) {
      if (location.search.indexOf('debug=1') !== -1) console.log('[prices-overlay] ao voltar: ' + msg);
    }

    function checar(motivo) {
      if (checando) return;
      checando = true;
      ultimaChecagem = Date.now();
      buscarJson(basePath() + 'data/prices.json')
        .then(function (j) {
          var novo = j && j.metadata && j.metadata.atualizado_em;
          var atual = window.PRICES_METADATA && window.PRICES_METADATA.atualizado_em;
          if (!novo || novo === atual) { logVolta(motivo + ', sem preço novo'); return; }
          if (lerSessao(CHAVE_RECARGA) === novo) { logVolta('já recarreguei pra ' + novo); return; }
          if (emUso()) { logVolta('preço novo, mas formulário em uso: não recarrego'); return; }
          gravarSessao(CHAVE_RECARGA, novo);
          logVolta(motivo + ', ' + atual + ' -> ' + novo + ': recarregando');
          location.reload();
        })
        .catch(function () { /* rede ruim: fica como está, tenta na próxima volta */ })
        .then(function () { checando = false; });
    }

    window.addEventListener('pageshow', function (ev) {
      if (ev.persisted) checar('bfcache');
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - ultimaChecagem < INTERVALO_CHECAGEM_MS) return;
      checar('aba');
    });
  }
  iniciarPrecoAoVoltar();

  // Voltou de uma tela de erro do aviso: o navegador devolve a página do jeito que ela saiu,
  // com o botão ainda em "Enviando..."
  window.addEventListener('pageshow', function (ev) {
    if (!ev.persisted) return;
    document.querySelectorAll('.ae-form button[type="submit"]').forEach(function (b) { destravarEnvio(b); });
  });
})();
