// Detalhe do hábito (seção 4.3): para cada participante, calendário do mês
// com os dias feitos, sequência atual e porcentagem do mês (regras 5.3).
// No meu calendário, hoje e ontem podem ser marcados com um toque, inclusive
// fora dos dias escolhidos ("dia extra", com outra cor e fora das contas).
// O calendário começa na segunda: cada linha é uma semana (segunda a domingo),
// que é a semana do modo "Algumas vezes por semana". Nesse modo, uma coluna a
// mais mostra como ficou a meta de cada semana.
// No topo, o botão grande "Marcar como feito hoje" (Etapa 4.2): o lembrete
// abre esta tela, e um toque basta para marcar.
// Hábito de quantidade (Etapa 5.1): no topo, "−", "3 de 8 copos" e "+1" para
// hoje (e uma linha menor para ontem). No calendário, o dia só fica feito na
// meta; começado e sem a meta, fica "pela metade".
import { carregarHabito, carregarRegistros, definirHabitoAtivo } from "../supabase.js";
import {
  somarDias, primeiroDoMes, ultimoDoMes, somarMeses, diaDaSemana, vale,
  sequencia, resumoDoMes, podeMarcar, descreverFrequencia, descreverHorarios,
  ehSemanal, segundaDaSemana, situacaoDaSemana, ehDiaExtra, diaEMes,
  ehQuantidade, metaDoDia, textoQuantidade, descreverMeta, ehDeCopos, textoFalta,
} from "../habitos-calculo.js";
import { escapar, comBotaoOcupado, aviso } from "../util.js";
import {
  prepararHabito, alternarFeito, linkVoltar, pendenteHoje, carregarIncentivadosHoje, botaoIncentivo, ligarIncentivos,
  ajustarContagem, copinhos,
} from "./habitos-comum.js";

// Quantos dias de histórico buscar (cobre sequências e meses anteriores).
const DIAS_DE_HISTORICO = 400;
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho",
  "agosto", "setembro", "outubro", "novembro", "dezembro"];
const nomeDoMes = (iso) => `${MESES[+iso.slice(5, 7) - 1]} de ${iso.slice(0, 4)}`;

export async function mostrar(raiz, ctx, habitoId) {
  raiz.innerHTML = `${linkVoltar("#/habitos", "Hábitos")}<p class="suave">Carregando…</p>`;

  let habito;
  let feitosPorPessoa;
  let quantidadesPorPessoa; // usuario -> Map(data -> quantidade)
  let metasPorPessoa; // usuario -> Map(data -> meta que valia no dia)
  let incentivados = new Set();
  try {
    const bruto = await carregarHabito(habitoId);
    if (!bruto) {
      raiz.innerHTML = `${linkVoltar("#/habitos", "Hábitos")}
        <section class="cartao"><p>Não achamos esse hábito.</p></section>`;
      return;
    }
    habito = prepararHabito(bruto, ctx);
    const hojeMaisCedo = habito.participantes.map((p) => p.hoje).sort()[0];
    // Desde a entrada no hábito (não do "Começa em"), para o histórico aparecer.
    const inicioMaisCedo = habito.participantes.map((p) => p.entrada).sort()[0];
    const limite = somarDias(hojeMaisCedo, -DIAS_DE_HISTORICO);
    const [registros, jaIncentivados] = await Promise.all([
      carregarRegistros([habito.id], inicioMaisCedo > limite ? inicioMaisCedo : limite),
      ctx.parceiro ? carregarIncentivadosHoje(ctx) : new Set(),
    ]);
    incentivados = jaIncentivados;
    feitosPorPessoa = new Map(habito.participantes.map((p) => [p.usuario_id, new Set()]));
    quantidadesPorPessoa = new Map(habito.participantes.map((p) => [p.usuario_id, new Map()]));
    metasPorPessoa = new Map(habito.participantes.map((p) => [p.usuario_id, new Map()]));
    const metas = new Map(habito.participantes.map((p) => [p.usuario_id, metaDoDia(p)]));
    for (const r of registros) {
      const q = r.quantidade ?? 1;
      // A meta que valia no dia (trocar de "Sim ou não" para quantidade, ou
      // mudar a meta, não desfaz os dias antigos).
      const meta = r.meta ?? metas.get(r.usuario_id) ?? 1;
      quantidadesPorPessoa.get(r.usuario_id)?.set(r.data, q);
      metasPorPessoa.get(r.usuario_id)?.set(r.data, meta);
      // Na quantidade, o dia só conta como feito ao chegar na meta.
      if (q >= meta) feitosPorPessoa.get(r.usuario_id)?.add(r.data);
    }
  } catch (e) {
    raiz.innerHTML = `${linkVoltar("#/habitos", "Hábitos")}<p class="msg erro">${escapar(e.message)}</p>`;
    return;
  }

  // Mês mostrado: começa no atual (pelo meu fuso, ou do primeiro participante).
  const referencia = (habito.meu ?? habito.participantes[0]).hoje;
  const mesAtual = primeiroDoMes(referencia);
  const primeiroMes = primeiroDoMes(habito.participantes.map((p) => p.entrada).sort()[0]);
  let mes = mesAtual;
  // O último dia em que tocou "+1" (quantidade): o copinho enche com animação.
  let ultimoToque = null;

  // Hábito do par (dele ou "Nosso") ainda por fazer hoje: incentivo no topo.
  const doPar = habito.ativo && ctx.parceiro
    ? habito.participantes.find((p) => p.usuario_id === ctx.parceiro.id) : null;
  const pendente = doPar && pendenteHoje(doPar, feitosPorPessoa.get(doPar.usuario_id));
  const para = doPar ? { id: doPar.usuario_id, nome: ctx.parceiro.nome } : null;

  raiz.innerHTML = `
    ${linkVoltar("#/habitos", "Hábitos")}
    <header class="topo topo-com-acao">
      <div>
        <h1>${escapar(habito.nome)}</h1>
        <p class="suave">${habito.tipo === "compartilhado" ? "Hábito de vocês dois" : habito.meu ? "Só seu" : `Só de ${escapar(habito.participantes[0]?.nome ?? "")}`}${habito.ativo ? "" : " · arquivado"}</p>
      </div>
      ${habito.podeEditar && habito.ativo ? `<a class="botao secundario pequeno" href="#/habitos/${habito.id}/editar">Editar</a>` : ""}
    </header>

    ${habito.meu && habito.ativo && habito.meu.inicio <= habito.meu.hoje
      ? `<section class="cartao marcar-hoje" id="marcar-hoje"></section>` : ""}

    ${pendente ? `
      <section class="cartao incentivo-topo" id="incentivo">
        <p>${escapar(para.nome || "Seu par")} ainda não fez hoje.</p>
        ${botaoIncentivo(habito, para, incentivados)}
      </section>` : ""}

    ${!habito.ativo ? `
      <section class="cartao destaque">
        <p>Este hábito está arquivado: não aparece nas listas e não pode ser marcado.</p>
        ${habito.podeEditar ? `<button class="botao" id="reativar">Reativar hábito</button>` : ""}
      </section>` : ""}

    <nav class="mes" aria-label="Mês">
      <button class="mes-seta" id="mes-anterior" aria-label="Mês anterior">‹</button>
      <span id="mes-nome"></span>
      <button class="mes-seta" id="mes-seguinte" aria-label="Mês seguinte">›</button>
    </nav>

    <div id="pessoas"></div>`;

  const $ = (id) => raiz.querySelector("#" + id);
  if (pendente) {
    ligarIncentivos($("incentivo"), { incentivados, acharHabito: () => habito, acharPessoa: () => para });
  }

  // Hábito de quantidade: contador de hoje e, menor, o de ontem.
  function contadorDoDia(eu, dia, rotulo) {
    const q = quantidadesPorPessoa.get(eu.usuario_id).get(dia) ?? 0;
    const feito = feitosPorPessoa.get(eu.usuario_id).has(dia);
    return `
      <div class="contar-dia${feito ? " feito" : ""}${dia === eu.hoje ? "" : " ontem"}">
        <span class="contar-rotulo">${rotulo}</span>
        <button type="button" class="tirar" data-tirar-dia="${dia}" aria-label="Tirar 1 de ${rotulo.toLowerCase()}" ${q ? "" : "disabled"}>−</button>
        <output class="contar-valor" aria-live="polite">${escapar(textoQuantidade(eu, q))}${feito ? "&nbsp;✓" : ""}</output>
        <button type="button" class="botao somar-dia" data-somar-dia="${dia}" aria-label="Somar 1 em ${rotulo.toLowerCase()}">+1</button>
      </div>`;
  }

  function desenharContagem(caixa, eu) {
    const feitos = feitosPorPessoa.get(eu.usuario_id);
    const q = quantidadesPorPessoa.get(eu.usuario_id).get(eu.hoje) ?? 0;
    const feito = feitos.has(eu.hoje);
    const semana = ehSemanal(eu) ? situacaoDaSemana(eu, feitos, eu.hoje) : null;
    const ontem = somarDias(eu.hoje, -1);
    const dica = [
      feito ? "Meta de hoje batida! Se fizer mais, pode continuar somando. ✨" : textoFalta(eu, q) + ".",
      semana ? (semana.batida ? "A meta da semana já foi feita." : `Esta semana: ${semana.feitas} de ${semana.meta}.`)
        : !vale(eu, eu.hoje) ? "Hoje não é dia deste hábito: conta como dia extra." : "",
    ].filter(Boolean).join(" ");
    caixa.classList.toggle("feito", feito);
    caixa.classList.add("contagem");
    caixa.innerHTML = `
      ${contadorDoDia(eu, eu.hoje, "Hoje")}
      ${ehDeCopos(eu) ? copinhos(eu, q, { novo: ultimoToque === eu.hoje }) : ""}
      <p class="suave dica">${escapar(dica)}</p>
      ${ontem >= eu.inicio ? contadorDoDia(eu, ontem, "Ontem") : ""}`;
  }

  // Cartão "Marcar como feito hoje": o mesmo que tocar em hoje no calendário.
  function desenharMarcarHoje() {
    const caixa = $("marcar-hoje");
    if (!caixa) return;
    const eu = habito.meu;
    if (ehQuantidade(eu)) return desenharContagem(caixa, eu);
    const feitos = feitosPorPessoa.get(eu.usuario_id);
    const feito = feitos.has(eu.hoje);
    const semana = ehSemanal(eu) ? situacaoDaSemana(eu, feitos, eu.hoje) : null;
    const dica = feito
      ? "Marcou por engano? Toque de novo para desmarcar."
      : semana
        ? (semana.batida ? "A meta da semana já foi feita: hoje conta como extra. ✨" : `Esta semana: ${semana.feitas} de ${semana.meta}.`)
        : !vale(eu, eu.hoje) ? "Hoje não é dia deste hábito: conta como dia extra. ✨" : "";
    caixa.classList.toggle("feito", feito);
    caixa.innerHTML = `
      <button type="button" class="botao botao-marcar-hoje${feito ? " feito" : ""}" id="botao-marcar-hoje" aria-pressed="${feito}">
        ${feito ? "Feito hoje ✓" : "Marcar como feito hoje"}
      </button>
      ${dica ? `<p class="suave dica">${dica}</p>` : ""}`;
  }

  function desenhar() {
    desenharMarcarHoje();
    $("mes-nome").textContent = nomeDoMes(mes);
    $("mes-anterior").disabled = mes <= primeiroMes;
    $("mes-seguinte").disabled = mes >= mesAtual;
    $("pessoas").innerHTML = habito.participantes.map((p) => cartaoPessoa(p)).join("");
  }

  function cartaoPessoa(p) {
    const feitos = feitosPorPessoa.get(p.usuario_id);
    const semanal = ehSemanal(p);
    const seq = sequencia(p, feitos, p.hoje);
    const resumo = resumoDoMes(p, feitos, mes, p.hoje);
    const ehMesAtual = mes === primeiroDoMes(p.hoje);
    const agenda = [descreverMeta(p), descreverFrequencia(p), descreverHorarios(p), p.lembrete ? "lembrete ligado" : ""]
      .filter(Boolean).join(" · ");
    const unidadeSeq = semanal ? (seq === 1 ? "semana seguida" : "semanas seguidas") : (seq === 1 ? "dia seguido" : "dias seguidos");
    const conta = resumo.valiam ? ` (${resumo.feitos} de ${resumo.valiam}${semanal ? (resumo.valiam === 1 ? " semana" : " semanas") : ""})` : "";
    const nomeExtra = semanal ? (resumo.extras === 1 ? "vez extra" : "vezes extras") : (resumo.extras === 1 ? "dia extra" : "dias extras");
    const semanaAtual = semanal ? situacaoDaSemana(p, feitos, p.hoje) : null;
    return `
      <section class="cartao pessoa" data-usuario="${p.usuario_id}">
        <h2>${escapar(p.nome)}</h2>
        ${p.detalhe ? `<p>${escapar(p.detalhe)}</p>` : ""}
        <p class="suave">${escapar(agenda)}</p>
        ${p.inicio > p.hoje ? `<p class="comeca-em">📅 Começa em ${diaEMes(p.inicio)}. Até lá, não manda lembrete e não conta na porcentagem nem na sequência.</p>` : ""}
        ${semanal ? `<p class="semana-atual${semanaAtual.batida ? " ok" : ""}">Esta semana: ${semanaAtual.batida
          ? `meta feita ✓${semanaAtual.extras ? ` (+${semanaAtual.extras} extra${semanaAtual.extras > 1 ? "s" : ""})` : ""}`
          : `${semanaAtual.feitas} de ${semanaAtual.meta}`}</p>` : ""}
        <div class="numeros">
          <div><b>${seq}</b><span>${unidadeSeq}</span></div>
          <div><b>${resumo.porcentagem === null ? "—" : resumo.porcentagem + "%"}</b>
               <span>${ehMesAtual ? "este mês" : "em " + MESES[+mes.slice(5, 7) - 1]}${conta}</span></div>
        </div>
        ${resumo.extras ? `<p class="extras-mes">+ ${resumo.extras} ${nomeExtra} ${ehMesAtual ? "este mês" : "no mês"} ✨</p>` : ""}
        ${calendario(p, feitos)}
        <p class="legenda" aria-hidden="true">
          <span><i class="ponto feito"></i> feito</span>
          <span><i class="ponto extra"></i> ${semanal ? "além da meta" : "dia extra"}</span>
          ${ehQuantidade(p) ? `<span><i class="ponto parcial"></i> sem a meta do dia</span>` : ""}
          ${semanal
            ? `${p.dias_semana.length ? `<span><i class="ponto preferido"></i> dia preferido</span>` : ""}<span>✓ meta da semana</span>`
            : `<span><i class="ponto valia"></i> dia do hábito</span>`}
        </p>
        ${p.souEu && habito.ativo && ehQuantidade(p) ? `<p class="suave dica">Some e tire lá em cima, em hoje e ontem.
          O dia só conta como feito ao chegar em ${escapar(`${p.meta_dia} ${p.unidade}`)}.</p>` : ""}
        ${p.souEu && habito.ativo && !ehQuantidade(p) ? `<p class="suave dica">${semanal
          ? "Toque em hoje ou ontem para marcar ou desmarcar. Qualquer dia da semana conta."
          : "Toque em hoje ou ontem para marcar ou desmarcar, mesmo fora dos dias do hábito."}</p>` : ""}
      </section>`;
  }

  function celulaDia(p, feitos, dia) {
    const semanal = ehSemanal(p);
    const num = +dia.slice(8, 10);
    const feito = feitos.has(dia);
    const futuro = dia > p.hoje;
    const antesDoInicio = dia < p.inicio;
    const extra = feito && ehDiaExtra(p, dia, feitos);
    const classes = ["dia-cal"];
    const q = ehQuantidade(p) ? quantidadesPorPessoa.get(p.usuario_id).get(dia) ?? 0 : 0;
    if (q && !feito) classes.push("parcial");
    let estado;
    if (semanal) {
      // Qualquer dia conta: não há "faltou" por dia, só a meta da semana.
      if (feito) classes.push(extra ? "extra" : "feito");
      if (!feito && p.dias_semana.includes(diaDaSemana(dia)) && !antesDoInicio) classes.push("preferido");
      if (antesDoInicio) classes.push("folga");
      estado = feito ? (extra ? "além da meta da semana" : "feito") : "";
    } else {
      const valia = vale(p, dia);
      if (feito) classes.push(extra ? "extra" : "feito");
      else if (valia && !futuro) classes.push(dia === p.hoje ? "pendente-hoje" : "faltou");
      if (!valia) classes.push("folga");
      estado = feito ? (extra ? "dia extra" : "feito") : !valia ? "sem hábito" : futuro ? "" : "não marcado";
    }
    if (futuro) classes.push("futuro");
    if (dia === p.hoje) classes.push("hoje");
    // A quantidade do dia, pela meta daquele dia. Um dia feito com outra meta
    // (ex.: um "sim" de antes de virar quantidade) fica só como "feito".
    const metaDoDiaMarcado = metasPorPessoa.get(p.usuario_id).get(dia) ?? p.meta_dia;
    const conta = q && (!feito || metaDoDiaMarcado === p.meta_dia) ? textoQuantidade({ ...p, meta_dia: metaDoDiaMarcado }, q) : "";
    if (conta) estado = [estado === "não marcado" ? "" : estado, conta].filter(Boolean).join(", ");
    const rotulo = `${num} de ${MESES[+dia.slice(5, 7) - 1]}${estado ? ", " + estado : ""}`;
    // Marcar: só eu, só hoje e ontem, com o hábito ativo e a partir do dia em
    // que entrei nele. Fora dos dias escolhidos (ou além da meta) vira extra.
    // Na quantidade, soma-se no topo (o toque no dia não teria como somar).
    if (p.souEu && habito.ativo && !antesDoInicio && podeMarcar(dia, p.hoje) && !ehQuantidade(p)) {
      return `<button class="${classes.join(" ")} tocavel" data-dia="${dia}" aria-pressed="${feito}" aria-label="${rotulo}">${num}</button>`;
    }
    return `<span class="${classes.join(" ")}" aria-label="${rotulo}"${conta ? ` title="${escapar(conta)}"` : ""}>${num}</span>`;
  }

  /** Coluna da semana (modo semanal): ✓ se bateu a meta, senão "feitas/meta". */
  function celulaSemana(p, feitos, segunda) {
    const domingo = somarDias(segunda, 6);
    if (segunda > p.hoje || domingo < p.inicio) return `<span class="semana-cal vazio"></span>`;
    const s = situacaoDaSemana(p, feitos, segunda);
    const rotulo = s.batida ? "meta da semana feita" : `${s.feitas} de ${s.meta} na semana`;
    return `<span class="semana-cal${s.batida ? " batida" : ""}" aria-label="${rotulo}" title="${rotulo}">${s.batida ? "✓" : `${s.feitas}/${s.meta}`}</span>`;
  }

  function calendario(p, feitos) {
    const semanal = ehSemanal(p);
    const fim = ultimoDoMes(mes);
    let celulas = "";
    for (let segunda = segundaDaSemana(mes); segunda <= fim; segunda = somarDias(segunda, 7)) {
      for (let i = 0; i < 7; i++) {
        const dia = somarDias(segunda, i);
        celulas += dia < mes || dia > fim ? `<span class="dia-cal vazio"></span>` : celulaDia(p, feitos, dia);
      }
      if (semanal) celulas += celulaSemana(p, feitos, segunda);
    }
    const cabecalho = ["S", "T", "Q", "Q", "S", "S", "D", ...(semanal ? ["Meta"] : [])];
    return `
      <div class="calendario${semanal ? " com-semana" : ""}" role="group" aria-label="Calendário de ${escapar(nomeDoMes(mes))}">
        ${cabecalho.map((l) => `<span class="dia-semana" aria-hidden="true">${l}</span>`).join("")}
        ${celulas}
      </div>`;
  }

  $("mes-anterior").onclick = () => { mes = somarMeses(mes, -1); desenhar(); };
  $("mes-seguinte").onclick = () => { mes = somarMeses(mes, 1); desenhar(); };

  $("pessoas").addEventListener("click", (ev) => {
    const celula = ev.target.closest("button[data-dia]");
    if (celula && habito.meu) alternarDia(celula.dataset.dia);
  });
  $("marcar-hoje")?.addEventListener("click", (ev) => {
    if (ev.target.closest("#botao-marcar-hoje")) alternarDia(habito.meu.hoje);
    const somar = ev.target.closest("[data-somar-dia]");
    const tirar = ev.target.closest("[data-tirar-dia]");
    if (somar) contarDia(somar.dataset.somarDia, 1);
    if (tirar) contarDia(tirar.dataset.tirarDia, -1);
  });

  function contarDia(data, delta) {
    const eu = habito.meu;
    const feitos = feitosPorPessoa.get(eu.usuario_id);
    const qs = quantidadesPorPessoa.get(eu.usuario_id);
    const outros = habito.participantes.filter((p) => !p.souEu && vale(p, data));
    const semana = ehSemanal(eu) ? situacaoDaSemana(eu, feitos, data) : null;
    const jaFeito = feitos.has(data);
    ultimoToque = delta > 0 ? data : null;
    ajustarContagem({
      ctx,
      habito,
      data,
      delta,
      atual: qs.get(data) ?? 0,
      osDoisFizeram: data === eu.hoje && outros.length > 0
        && outros.every((p) => feitosPorPessoa.get(p.usuario_id).has(data)),
      extra: semana ? semana.batida : !vale(eu, data),
      mensagem: !jaFeito && semana && !semana.batida && semana.feitas + 1 >= semana.meta ? "Meta da semana batida! 🎉" : null,
      aoMudar: (q) => {
        if (q > 0) qs.set(data, q); else qs.delete(data);
        metasPorPessoa.get(eu.usuario_id).set(data, eu.meta_dia);
        if (q >= eu.meta_dia) feitos.add(data); else feitos.delete(data);
        desenhar();
        const igual = $("marcar-hoje").querySelector(`[data-${delta > 0 ? "somar" : "tirar"}-dia="${data}"]`);
        if (igual && !igual.disabled) igual.focus({ preventScroll: true });
        else $("marcar-hoje").querySelector(`[data-somar-dia="${data}"]`)?.focus({ preventScroll: true });
      },
    });
  }

  function alternarDia(data) {
    const feitos = feitosPorPessoa.get(ctx.usuario.id);
    const outros = habito.participantes.filter((p) => !p.souEu && vale(p, data));
    const eu = habito.meu;
    const semana = ehSemanal(eu) ? situacaoDaSemana(eu, feitos, data) : null;
    const marcando = !feitos.has(data);
    alternarFeito({
      ctx,
      habitoId: habito.id,
      data,
      compartilhado: habito.tipo === "compartilhado",
      feitoAgora: feitos.has(data),
      osDoisFizeram: data === habito.meu.hoje && outros.length > 0
        && outros.every((p) => feitosPorPessoa.get(p.usuario_id).has(data)),
      extra: semana ? semana.batida : !vale(eu, data),
      mensagem: marcando && semana && !semana.batida && semana.feitas + 1 >= semana.meta ? "Meta da semana batida! 🎉" : null,
      aoMudar: (feito) => {
        if (feito) feitos.add(data); else feitos.delete(data);
        desenhar();
      },
    });
  }

  if ($("reativar")) {
    $("reativar").onclick = () => comBotaoOcupado($("reativar"), "Reativando…", async () => {
      try {
        await definirHabitoAtivo(habito.id, true);
        aviso("Hábito de volta! 🌱");
        mostrar(raiz, ctx, habitoId);
      } catch (e) {
        aviso(e.message, "erro");
      }
    });
  }

  desenhar();
}
