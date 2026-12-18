// Detalhe do hábito (seção 4.3): para cada participante, calendário do mês
// com os dias feitos, sequência atual e porcentagem do mês (regras 5.3).
// No meu calendário, hoje e ontem podem ser marcados com um toque, inclusive
// fora dos dias escolhidos ("dia extra", com outra cor e fora das contas).
import { carregarHabito, carregarRegistros, definirHabitoAtivo } from "../supabase.js";
import {
  somarDias, primeiroDoMes, ultimoDoMes, somarMeses, diaDaSemana, vale,
  sequencia, resumoDoMes, podeMarcar, descreverDias, horaCurta,
} from "../habitos-calculo.js";
import { escapar, comBotaoOcupado, aviso } from "../util.js";
import { prepararHabito, alternarFeito, linkVoltar } from "./habitos-comum.js";

// Quantos dias de histórico buscar (cobre sequências e meses anteriores).
const DIAS_DE_HISTORICO = 400;
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho",
  "agosto", "setembro", "outubro", "novembro", "dezembro"];
const nomeDoMes = (iso) => `${MESES[+iso.slice(5, 7) - 1]} de ${iso.slice(0, 4)}`;

export async function mostrar(raiz, ctx, habitoId) {
  raiz.innerHTML = `${linkVoltar("#/habitos", "Hábitos")}<p class="suave">Carregando…</p>`;

  let habito;
  let feitosPorPessoa;
  try {
    const bruto = await carregarHabito(habitoId);
    if (!bruto) {
      raiz.innerHTML = `${linkVoltar("#/habitos", "Hábitos")}
        <section class="cartao"><p>Não achamos esse hábito.</p></section>`;
      return;
    }
    habito = prepararHabito(bruto, ctx);
    const hojeMaisCedo = habito.participantes.map((p) => p.hoje).sort()[0];
    const inicioMaisCedo = habito.participantes.map((p) => p.inicio).sort()[0];
    const limite = somarDias(hojeMaisCedo, -DIAS_DE_HISTORICO);
    const registros = await carregarRegistros([habito.id], inicioMaisCedo > limite ? inicioMaisCedo : limite);
    feitosPorPessoa = new Map(habito.participantes.map((p) => [p.usuario_id, new Set()]));
    for (const r of registros) feitosPorPessoa.get(r.usuario_id)?.add(r.data);
  } catch (e) {
    raiz.innerHTML = `${linkVoltar("#/habitos", "Hábitos")}<p class="msg erro">${escapar(e.message)}</p>`;
    return;
  }

  // Mês mostrado: começa no atual (pelo meu fuso, ou do primeiro participante).
  const referencia = (habito.meu ?? habito.participantes[0]).hoje;
  const mesAtual = primeiroDoMes(referencia);
  const primeiroMes = primeiroDoMes(habito.participantes.map((p) => p.inicio).sort()[0]);
  let mes = mesAtual;

  raiz.innerHTML = `
    ${linkVoltar("#/habitos", "Hábitos")}
    <header class="topo topo-com-acao">
      <div>
        <h1>${escapar(habito.nome)}</h1>
        <p class="suave">${habito.tipo === "compartilhado" ? "Hábito de vocês dois" : habito.meu ? "Só seu" : `Só de ${escapar(habito.participantes[0]?.nome ?? "")}`}${habito.ativo ? "" : " · arquivado"}</p>
      </div>
      ${habito.podeEditar && habito.ativo ? `<a class="botao secundario pequeno" href="#/habitos/${habito.id}/editar">Editar</a>` : ""}
    </header>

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

  function desenhar() {
    $("mes-nome").textContent = nomeDoMes(mes);
    $("mes-anterior").disabled = mes <= primeiroMes;
    $("mes-seguinte").disabled = mes >= mesAtual;
    $("pessoas").innerHTML = habito.participantes.map((p) => cartaoPessoa(p)).join("");
  }

  function cartaoPessoa(p) {
    const feitos = feitosPorPessoa.get(p.usuario_id);
    const seq = sequencia(p, feitos, p.hoje);
    const resumo = resumoDoMes(p, feitos, mes, p.hoje);
    const ehMesAtual = mes === primeiroDoMes(p.hoje);
    const agenda = [descreverDias(p.dias_semana), horaCurta(p.horario), p.lembrete ? "lembrete ligado" : ""]
      .filter(Boolean).join(" · ");
    return `
      <section class="cartao pessoa" data-usuario="${p.usuario_id}">
        <h2>${escapar(p.nome)}</h2>
        ${p.detalhe ? `<p>${escapar(p.detalhe)}</p>` : ""}
        <p class="suave">${escapar(agenda)}</p>
        <div class="numeros">
          <div><b>${seq}</b><span>${seq === 1 ? "dia seguido" : "dias seguidos"}</span></div>
          <div><b>${resumo.porcentagem === null ? "—" : resumo.porcentagem + "%"}</b>
               <span>${ehMesAtual ? "este mês" : "em " + MESES[+mes.slice(5, 7) - 1]}${resumo.valiam ? ` (${resumo.feitos} de ${resumo.valiam})` : ""}</span></div>
        </div>
        ${resumo.extras ? `<p class="extras-mes">+ ${resumo.extras} ${resumo.extras === 1 ? "dia extra" : "dias extras"} ${ehMesAtual ? "este mês" : "no mês"} ✨</p>` : ""}
        ${calendario(p, feitos)}
        <p class="legenda" aria-hidden="true">
          <span><i class="ponto feito"></i> feito</span>
          <span><i class="ponto extra"></i> dia extra</span>
          <span><i class="ponto valia"></i> dia do hábito</span>
        </p>
        ${p.souEu && habito.ativo ? `<p class="suave dica">Toque em hoje ou ontem para marcar ou desmarcar, mesmo fora dos dias do hábito.</p>` : ""}
      </section>`;
  }

  function calendario(p, feitos) {
    const fim = ultimoDoMes(mes);
    const vazios = diaDaSemana(mes);
    let celulas = "";
    for (let i = 0; i < vazios; i++) celulas += `<span class="dia-cal vazio"></span>`;
    for (let dia = mes; dia <= fim; dia = somarDias(dia, 1)) {
      const num = +dia.slice(8, 10);
      const feito = feitos.has(dia);
      const valia = vale(p, dia);
      const futuro = dia > p.hoje;
      const classes = ["dia-cal"];
      if (feito) classes.push(valia ? "feito" : "extra");
      else if (valia && !futuro) classes.push(dia === p.hoje ? "pendente-hoje" : "faltou");
      if (!valia) classes.push("folga");
      if (futuro) classes.push("futuro");
      if (dia === p.hoje) classes.push("hoje");
      const estado = feito ? (valia ? "feito" : "dia extra") : !valia ? "sem hábito" : futuro ? "" : "não marcado";
      const rotulo = `${num} de ${MESES[+dia.slice(5, 7) - 1]}${estado ? ", " + estado : ""}`;
      // Marcar: só eu, só hoje e ontem, com o hábito ativo e a partir do dia em
      // que entrei nele. Fora dos dias escolhidos vira "dia extra".
      if (p.souEu && habito.ativo && dia >= p.inicio && podeMarcar(dia, p.hoje)) {
        celulas += `<button class="${classes.join(" ")} tocavel" data-dia="${dia}" aria-pressed="${feito}" aria-label="${rotulo}">${num}</button>`;
      } else {
        celulas += `<span class="${classes.join(" ")}" aria-label="${rotulo}">${num}</span>`;
      }
    }
    return `
      <div class="calendario" role="group" aria-label="Calendário de ${escapar(nomeDoMes(mes))}">
        ${["D", "S", "T", "Q", "Q", "S", "S"].map((l) => `<span class="dia-semana" aria-hidden="true">${l}</span>`).join("")}
        ${celulas}
      </div>`;
  }

  $("mes-anterior").onclick = () => { mes = somarMeses(mes, -1); desenhar(); };
  $("mes-seguinte").onclick = () => { mes = somarMeses(mes, 1); desenhar(); };

  $("pessoas").addEventListener("click", (ev) => {
    const celula = ev.target.closest("button[data-dia]");
    if (!celula || !habito.meu) return;
    const data = celula.dataset.dia;
    const feitos = feitosPorPessoa.get(ctx.usuario.id);
    const outros = habito.participantes.filter((p) => !p.souEu && vale(p, data));
    alternarFeito({
      ctx,
      habitoId: habito.id,
      data,
      feitoAgora: feitos.has(data),
      osDoisFizeram: data === habito.meu.hoje && outros.length > 0
        && outros.every((p) => feitosPorPessoa.get(p.usuario_id).has(data)),
      extra: !vale(habito.meu, data),
      aoMudar: (feito) => {
        if (feito) feitos.add(data); else feitos.delete(data);
        desenhar();
      },
    });
  });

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
