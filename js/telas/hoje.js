// Tela "Hoje" (seção 4.2). Etapa 2: meus hábitos de hoje (marcar com um
// toque), o que ficou de ontem e os hábitos de hoje do par.
// Etapa 2.1: hábitos "Algumas vezes por semana" aparecem todo dia, com o
// contador da semana, e ficam como "meta da semana feita" depois de batida.
// Etapa 4: cartão "Posso gastar" e botão "+ Gasto" no topo.
// Etapa 3: "Dar um incentivo" nos hábitos que o par ainda não fez, e
// #/hoje/gasto (toque no lembrete "Anotou seus gastos de hoje?") abre o + Gasto.
// Etapa 5b: resumo da caixinha (barra de progresso e o próximo marco).
import { carregarHabitos, carregarRegistros } from "../supabase.js";
import {
  somarDias, vale, descreverHorarios, ehSemanal, situacaoDaSemana, ehDiaExtra, segundaDaSemana, diaDaSemana,
  textoComecaEm,
} from "../habitos-calculo.js";
import { escapar, hojePorExtenso, saudacao } from "../util.js";
import { carregarFinancas, cartaoPossoGastar, abrirDialogoGasto } from "./dinheiro-comum.js";
import { desenharResumoCaixinha } from "./caixinha.js";
import {
  prepararHabito, indiceDeRegistros, chave, etiquetaTipo, alternarFeito, ICONE_CHECK,
  datasFeitas, pendenteHoje, carregarIncentivadosHoje, botaoIncentivo, ligarIncentivos,
} from "./habitos-comum.js";

export async function mostrar(raiz, ctx, parametros = []) {
  const fuso = ctx.perfil.fuso_horario;
  const par = ctx.parceiro;

  raiz.innerHTML = `
    <header class="topo">
      <p class="suave">${escapar(hojePorExtenso(fuso))}</p>
      <h1>${escapar(saudacao(fuso))}, ${escapar(ctx.perfil.nome)}!</h1>
    </header>

    ${par ? "" : `
      <section class="cartao destaque">
        <p>Seu par ainda não entrou. Mande o código <b class="codigo-inline">${escapar(ctx.grupo.codigo_convite)}</b>
        para ele(a) entrar no espaço.</p>
        <a class="botao secundario" href="#/ajustes">Ver código e compartilhar</a>
      </section>`}

    <div id="financas">
      <section class="cartao posso-gastar"><h2>Posso gastar</h2><p class="suave">Carregando…</p></section>
    </div>
    <button class="botao botao-gasto" id="mais-gasto">+ Gasto</button>

    <section class="cartao" id="meus-habitos">
      <h2>Meus hábitos de hoje</h2>
      <p class="suave">Carregando…</p>
    </section>

    <section class="cartao" id="ontem" hidden></section>

    ${par ? `
      <section class="cartao" id="habitos-par">
        <h2>Hábitos de hoje de ${escapar(par.nome || "seu par")}</h2>
        <p class="suave">Carregando…</p>
      </section>` : ""}

    <div id="caixinha-hoje">
      <section class="cartao resumo-caixinha"><h2>Caixinha</h2><p class="suave">Carregando…</p></section>
    </div>`;

  const $ = (id) => raiz.querySelector("#" + id);

  // Dinheiro carrega em paralelo com os hábitos.
  const desenharFinancas = async () => {
    try {
      $("financas").innerHTML = cartaoPossoGastar(await carregarFinancas(ctx, ctx.usuario.id));
    } catch (e) {
      $("financas").innerHTML = `<section class="cartao"><h2>Posso gastar</h2><p class="msg erro">${escapar(e.message)}</p></section>`;
    }
  };
  const financas = desenharFinancas();
  const caixinha = desenharResumoCaixinha($("caixinha-hoje"), ctx);
  $("mais-gasto").onclick = () => abrirDialogoGasto(ctx, { aoSalvar: desenharFinancas });
  if (parametros[0] === "gasto") {
    // Veio do lembrete de gastos: abre o teclado e deixa o endereço normal.
    history.replaceState(null, "", "#/hoje");
    abrirDialogoGasto(ctx, { aoSalvar: desenharFinancas });
  }

  let habitos;
  let feitos;
  let incentivados = new Set(); // "habito|para" com incentivo meu hoje
  try {
    habitos = (await carregarHabitos(ctx.grupo.id)).filter((h) => h.ativo).map((h) => prepararHabito(h, ctx));
    // Desde a segunda-feira da semana de ontem, no fuso de quem estiver mais
    // "atrás": cobre ontem e as duas semanas que o modo semanal pode precisar.
    const segundas = habitos.flatMap((h) => h.participantes.map((p) => segundaDaSemana(somarDias(p.hoje, -1))));
    const desde = segundas.length ? segundas.sort()[0] : "2000-01-01";
    // Se os incentivos não carregarem, os hábitos aparecem mesmo assim (vazio).
    const [registros, jaIncentivados] = await Promise.all([
      carregarRegistros(habitos.map((h) => h.id), desde),
      par ? carregarIncentivadosHoje(ctx) : new Set(),
    ]);
    feitos = indiceDeRegistros(registros);
    incentivados = jaIncentivados;
  } catch (e) {
    $("meus-habitos").innerHTML = `<h2>Meus hábitos de hoje</h2><p class="msg erro">${escapar(e.message)}</p>`;
    if ($("habitos-par")) $("habitos-par").remove();
    return;
  }

  desenharMeus($("meus-habitos"), ctx, habitos, feitos);
  desenharOntem($("ontem"), ctx, habitos, feitos);
  if (par) desenharDoPar($("habitos-par"), ctx, par, habitos, feitos, incentivados);
  await Promise.all([financas, caixinha]);
}

// ---- Como está o hábito hoje para uma pessoa ----


/**
 * { feito, semanal, extra, feitas, meta, batida, extras }
 * extra: no modo "dias", hoje não é dia do hábito; no modo "semana", marcar
 * hoje é (ou seria) uma vez além da meta.
 */
function estadoHoje(h, p, feitos) {
  const datas = datasFeitas(feitos, h.id, p.usuario_id);
  const feito = datas.has(p.hoje);
  if (!ehSemanal(p)) return { feito, semanal: false, extra: !vale(p, p.hoje) };
  const semana = situacaoDaSemana(p, datas, p.hoje);
  const extra = feito ? ehDiaExtra(p, p.hoje, datas) : semana.batida;
  return { feito, semanal: true, extra, ...semana };
}

const maiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);

const etiquetaExtra = (semanal) => `<span class="etiqueta extra">${semanal ? "extra" : "dia extra"}</span>`;

function contadorDaSemana(e) {
  if (!e.batida) return `${e.feitas} de ${e.meta} esta semana`;
  return `Meta da semana feita ✓${e.extras ? ` (+${e.extras} extra${e.extras > 1 ? "s" : ""})` : ""}`;
}

// ---- Meus hábitos de hoje ----

function desenharMeus(caixa, ctx, habitos, feitos) {
  const meus = habitos.filter((h) => h.meu);
  const feitoHoje = (h) => feitos.has(chave(h.id, ctx.usuario.id, h.meu.hoje));
  // No modo semanal, vale todo dia: o hábito aparece sempre na lista.
  const valeHoje = (h) => vale(h.meu, h.meu.hoje);
  // Na lista: os que valem hoje e os "dias extras" já feitos hoje (feito nunca some).
  const naLista = [...meus.filter(valeHoje), ...meus.filter((h) => !valeHoje(h) && feitoHoje(h))];
  // Os outros podem ser feitos como dia extra.
  const foraDeHoje = meus.filter((h) => !valeHoje(h) && !feitoHoje(h) && h.meu.inicio <= h.meu.hoje);
  // Ainda não começaram ("Começa em" no futuro): só aparecem, sem marcar.
  const emBreve = meus.filter((h) => h.meu.inicio > h.meu.hoje && !feitoHoje(h));

  if (!meus.length) {
    caixa.innerHTML = `
      <h2>Meus hábitos de hoje</h2>
      <p class="suave">Você ainda não tem hábitos. Que tal começar por um pequeno?</p>
      <a class="botao" href="#/habitos/novo">Criar meu primeiro hábito</a>`;
    return;
  }

  const extrasAbertos = caixa.querySelector(".extras")?.open ?? false;
  caixa.innerHTML = `
    <h2>Meus hábitos de hoje</h2>
    ${naLista.length
      ? `<ul class="lista-hoje">${naLista.map((h) => linhaMinha(ctx, h, feitos)).join("")}</ul>`
      : emBreve.length === meus.length
        ? `<p class="suave">Seus hábitos ainda vão começar. Até lá, é só esperar o dia 📅</p>`
        : `<p class="suave">Hoje é dia de descanso dos seus hábitos. Aproveite! 😌</p>`}
    ${foraDeHoje.length ? `
      <details class="extras" ${extrasAbertos ? "open" : ""}>
        <summary>Fez algo a mais hoje?</summary>
        <p class="suave dica">Hoje não é dia destes hábitos. Se fez mesmo assim, marque como dia extra:
        não entra na porcentagem nem na sequência.</p>
        <ul class="lista-hoje">${foraDeHoje.map((h) => linhaMinha(ctx, h, feitos)).join("")}</ul>
      </details>` : ""}
    ${emBreve.length ? `
      <ul class="lista-hoje em-breve" aria-label="Hábitos que ainda vão começar">
        ${emBreve.map((h) => `
          <li class="habito-hoje em-breve" data-habito="${h.id}">
            <span class="marcar-vazio" aria-hidden="true">📅</span>
            <a class="habito-texto" href="#/habitos/${h.id}">
              <span class="habito-nome">${escapar(h.nome)} ${etiquetaTipo(h)}</span>
              <span class="habito-detalhe">${maiuscula(textoComecaEm(h.meu))}</span>
            </a>
          </li>`).join("")}
      </ul>` : ""}`;

  // Um ouvinte só para a caixa: ela é redesenhada a cada toque (um dia extra
  // feito sobe para a lista; desmarcado, volta para "Fez algo a mais hoje?").
  caixa.onclick = (ev) => {
    const botao = ev.target.closest("[data-marcar]");
    if (!botao) return;
    const h = meus.find((x) => x.id === botao.dataset.marcar);
    const data = h.meu.hoje;
    const k = chave(h.id, ctx.usuario.id, data);
    const antes = estadoHoje(h, h.meu, feitos);
    const outros = h.participantes.filter((p) => !p.souEu && vale(p, p.hoje));
    const bateMeta = !antes.feito && antes.semanal && !antes.batida && antes.feitas + 1 >= antes.meta;
    alternarFeito({
      ctx,
      habitoId: h.id,
      data,
      compartilhado: h.tipo === "compartilhado",
      feitoAgora: antes.feito,
      extra: antes.extra,
      mensagem: bateMeta ? "Meta da semana batida! 🎉" : null,
      osDoisFizeram: outros.length > 0 && outros.every((p) => feitos.has(chave(h.id, p.usuario_id, p.hoje))),
      aoMudar: (feito) => {
        if (feito) feitos.add(k); else feitos.delete(k);
        desenharMeus(caixa, ctx, habitos, feitos);
      },
    });
  };
}

function linhaMinha(ctx, h, feitos) {
  const e = estadoHoje(h, h.meu, feitos);
  const detalhes = [h.meu.detalhe, e.extra && !e.semanal ? "" : descreverHorarios(h.meu)].filter(Boolean).join(" · ");
  // Num hábito "Nosso", mostra como o outro está hoje.
  const outros = h.participantes
    .filter((p) => !p.souEu)
    .map((p) => {
      if (p.inicio > p.hoje) return `<span class="suave">${escapar(p.nome)}: ${textoComecaEm(p)}</span>`;
      const ep = estadoHoje(h, p, feitos);
      if (ep.feito) return `<span class="ok">${escapar(p.nome)} já fez ✓</span>`;
      if (ep.semanal) {
        return ep.batida
          ? `<span class="ok">${escapar(p.nome)} já bateu a meta da semana ✓</span>`
          : `<span class="suave">${escapar(p.nome)}: ${ep.feitas} de ${ep.meta} na semana</span>`;
      }
      return vale(p, p.hoje) ? `<span class="suave">${escapar(p.nome)} ainda não</span>` : "";
    })
    .filter(Boolean);
  const classes = ["habito-hoje", e.feito && "feito", e.extra && "extra", e.semanal && e.batida && "meta-feita"].filter(Boolean);
  const rotulo = `${e.feito ? "Desmarcar" : "Marcar"} ${h.nome} como feito${e.extra ? (e.semanal ? " (extra)" : " (dia extra)") : ""}`;
  return `
    <li class="${classes.join(" ")}" data-habito="${h.id}">
      <button class="marcar" data-marcar="${h.id}" aria-pressed="${e.feito}" aria-label="${escapar(rotulo)}">${ICONE_CHECK}</button>
      <a class="habito-texto" href="#/habitos/${h.id}">
        <span class="habito-nome">${escapar(h.nome)} ${etiquetaTipo(h)}${e.extra && e.feito ? " " + etiquetaExtra(e.semanal) : ""}</span>
        ${e.semanal ? `<span class="habito-detalhe contador">${escapar(contadorDaSemana(e))}</span>` : ""}
        ${detalhes ? `<span class="habito-detalhe">${escapar(detalhes)}</span>` : ""}
        ${outros.length ? `<span class="habito-detalhe">${outros.join(" · ")}</span>` : ""}
      </a>
    </li>`;
}

// ---- Ficou algo de ontem? ----

/**
 * Modo "dias": ontem era dia do hábito e não foi marcado.
 * Modo "semana": ontem era dia preferido, não foi marcado e a meta daquela
 * semana ainda não estava batida (senão, seria só um lembrete chato).
 */
function ficouDeOntem(ctx, h, feitos) {
  const p = h.meu;
  const ontem = somarDias(p.hoje, -1);
  if (ontem < p.inicio || feitos.has(chave(h.id, ctx.usuario.id, ontem))) return false;
  if (!ehSemanal(p)) return vale(p, ontem);
  return p.dias_semana.includes(diaDaSemana(ontem))
    && !situacaoDaSemana(p, datasFeitas(feitos, h.id, ctx.usuario.id), ontem).batida;
}

function desenharOntem(caixa, ctx, habitos, feitos) {
  const pendentes = habitos.filter((h) => h.meu && ficouDeOntem(ctx, h, feitos));
  if (!pendentes.length) return;

  caixa.hidden = false;
  caixa.innerHTML = `
    <h2>Ficou algo de ontem?</h2>
    <p class="suave">Se você fez e esqueceu de marcar, ainda dá tempo.</p>
    <ul class="lista-ontem">
      ${pendentes.map((h) => `
        <li>
          <span>${escapar(h.nome)}</span>
          <button class="botao secundario pequeno" data-ontem="${h.id}">Fiz ontem</button>
        </li>`).join("")}
    </ul>`;

  for (const botao of caixa.querySelectorAll("[data-ontem]")) {
    botao.onclick = () => {
      const h = pendentes.find((x) => x.id === botao.dataset.ontem);
      const data = somarDias(h.meu.hoje, -1);
      const k = chave(h.id, ctx.usuario.id, data);
      alternarFeito({
        ctx,
        habitoId: h.id,
        data,
        feitoAgora: false,
        aoMudar: (feito) => {
          if (feito) feitos.add(k); else feitos.delete(k);
          botao.disabled = feito;
          botao.textContent = feito ? "Marcado ✓" : "Fiz ontem";
          // A meta semanal de hoje pode ter mudado com o dia de ontem.
          const meus = document.getElementById("meus-habitos");
          if (meus) desenharMeus(meus, ctx, habitos, feitos);
        },
      });
    };
  }
}

// ---- Hábitos de hoje do par ----

function desenharDoPar(caixa, ctx, par, habitos, feitos, incentivados) {
  const nome = escapar(par.nome || "seu par");
  const titulo = `<h2>Hábitos de hoje de ${nome}</h2>`;
  const doPar = habitos
    .map((h) => ({ h, p: h.participantes.find((p) => p.usuario_id === par.id) }))
    .filter(({ p }) => p);
  const deHoje = doPar.filter(({ h, p }) => vale(p, p.hoje) || feitos.has(chave(h.id, p.usuario_id, p.hoje)));

  if (!doPar.length) {
    caixa.innerHTML = `${titulo}<p class="suave">${nome} ainda não tem hábitos.</p>`;
    return;
  }
  if (!deHoje.length) {
    caixa.innerHTML = `${titulo}<p class="suave">Hoje é dia de descanso para ${nome}. 😌</p>`;
    return;
  }

  // "Em dia": feito hoje ou, no modo semanal, com a meta da semana batida.
  const itens = deHoje
    .map(({ h, p }) => {
      const e = estadoHoje(h, p, feitos);
      return { h, p, e, emDia: e.feito || (e.semanal && e.batida) };
    })
    .sort((a, b) => Number(a.emDia) - Number(b.emDia));
  // A conta "X de Y" considera só os hábitos do dia; dias extras aparecem na lista.
  const doDia = itens.filter(({ p }) => vale(p, p.hoje));
  const quantos = doDia.filter((x) => x.emDia).length;
  const resumo = !doDia.length ? `Hoje é dia de descanso, mas ${nome} fez um extra! ✨`
    : quantos === doDia.length ? `Tudo feito hoje! 🎉`
    : `${quantos} de ${doDia.length} em dia até agora.`;

  const situacao = (e) => {
    if (!e.semanal) return e.feito ? "Feito" : "Ainda não";
    if (e.feito) return `Feito hoje · ${e.feitas} de ${e.meta} na semana`;
    return contadorDaSemana(e);
  };

  caixa.innerHTML = `
    ${titulo}
    <p class="suave">${resumo}</p>
    <ul class="lista-par">
      ${itens.map(({ h, p, e, emDia }) => `
        <li class="${emDia ? "feito" : ""}">
          <span class="estado" aria-hidden="true">${emDia ? ICONE_CHECK : ""}</span>
          <a class="habito-texto" href="#/habitos/${h.id}">
            <span class="habito-nome">${escapar(h.nome)} ${etiquetaTipo(h)}${e.feito && e.extra ? " " + etiquetaExtra(e.semanal) : ""}</span>
            <span class="habito-detalhe">${escapar(situacao(e))}${p.detalhe ? " · " + escapar(p.detalhe) : ""}</span>
          </a>
          ${pendenteHoje(p, datasFeitas(feitos, h.id, p.usuario_id)) ? botaoIncentivo(h, { id: par.id, nome: par.nome }, incentivados) : ""}
        </li>`).join("")}
    </ul>`;

  // "Dar um incentivo" (seção 4.2): no máximo 1 por hábito por dia.
  if (!caixa.dataset.incentivos) {
    caixa.dataset.incentivos = "1";
    ligarIncentivos(caixa, {
      incentivados,
      acharHabito: (id) => habitos.find((x) => x.id === id),
      acharPessoa: () => ({ id: par.id, nome: par.nome }),
    });
  }
}
