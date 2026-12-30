// Criar ou editar hábito (seção 4.3): nome, tipo ("Só meu" ou "Nosso") e,
// para cada participante, frequência, horário, lembrete e detalhe.
// Frequência (Etapa 2.1), escolhida por pessoa, inclusive em hábito "Nosso":
//   "Em dias certos": os dias da semana do hábito;
//   "Algumas vezes por semana": quantas vezes (1 a 7) e, se quiser, dias
//   preferidos, que servem só para os lembretes (qualquer dia conta).
// Num hábito "Nosso", os dois mudam o nome, mas a configuração de cada pessoa
// só ela mesma muda. Quem cria (ou transforma em "Nosso") preenche a
// configuração inicial do outro.
// "Começa em" (opcional, por pessoa): antes dessa data o hábito não manda
// lembrete e não entra na porcentagem nem na sequência.
// Os lembretes são enviados pelo servidor (Etapa 3: enviar-lembretes).
// "Como marcar" (Etapa 5.1, por pessoa): "Sim ou não" (um toque = feito) ou
// "Quantidade" (meta do dia e unidade; cada toque soma 1).
// Hábito novo pode vir de um modelo pronto (habito-modelos.js): o modelo só
// preenche o formulário, e dá para mudar tudo antes de salvar.
import { carregarHabito, salvarHabito, definirHabitoAtivo, enviarAvisosAgora } from "../supabase.js";
import { horariosDe, descreverHorarios, descreverFrequencia, textoComecaEm, descreverMeta } from "../habitos-calculo.js";
import { escapar, mensagem, comBotaoOcupado, aviso, confirmar } from "../util.js";
import { prepararHabito, nomeDe, linkVoltar } from "./habitos-comum.js";

// Segunda primeiro, como a semana do app (segunda a domingo).
const DIAS = [
  [1, "S", "Segunda"], [2, "T", "Terça"], [3, "Q", "Quarta"], [4, "Q", "Quinta"],
  [5, "S", "Sexta"], [6, "S", "Sábado"], [0, "D", "Domingo"],
];
const TODOS_OS_DIAS = [0, 1, 2, 3, 4, 5, 6];
const VEZES_PADRAO = 3;
const MAX_HORARIOS = 5; // Etapa 4.2
const MAX_META = 1000;
// Sugestões da unidade (dá para escrever qualquer uma).
const UNIDADES = ["copos", "páginas", "minutos", "vezes", "km", "capítulos", "séries"];

/** modelo: um dos MODELOS de habito-modelos.js (só para hábito novo). */
export async function mostrar(raiz, ctx, habitoId, modelo = null) {
  const eu = ctx.usuario.id;
  const par = ctx.parceiro;
  let habito = null;

  if (habitoId) {
    raiz.innerHTML = `<p class="suave">Carregando…</p>`;
    try {
      const bruto = await carregarHabito(habitoId);
      habito = bruto && prepararHabito(bruto, ctx);
    } catch (e) {
      raiz.innerHTML = `${linkVoltar("#/habitos")}<p class="msg erro">${escapar(e.message)}</p>`;
      return;
    }
    if (!habito || !habito.podeEditar) {
      raiz.innerHTML = `
        ${linkVoltar(habito ? "#/habitos/" + habitoId : "#/habitos")}
        <section class="cartao"><p>${habito
          ? "Esse hábito é só do seu par: só ele(a) pode mudar."
          : "Não achamos esse hábito."}</p></section>`;
      return;
    }
  }

  const dono = habito ? habito.criado_por : eu;
  const possoMudarTipo = dono === eu;

  // Configuração de cada pessoa. Guardada aqui para não se perder ao trocar o
  // tipo ou a frequência: "dias" (modo Em dias certos) e "preferidos" (modo
  // Algumas vezes por semana) ficam separados.
  const config = {};
  for (const m of ctx.grupo.membros) {
    const atual = habito?.participantes.find((p) => p.usuario_id === m.id);
    const semanal = atual?.frequencia === "semana";
    config[m.id] = {
      frequencia: semanal ? "semana" : "dias",
      dias: atual && !semanal ? [...atual.dias_semana] : [...TODOS_OS_DIAS],
      preferidos: semanal ? [...atual.dias_semana] : [],
      vezes: atual?.vezes_semana ?? VEZES_PADRAO,
      // Até 5 horários de lembrete (Etapa 4.2). "" = campo novo ainda vazio.
      horarios: horariosDe(atual),
      lembrete: atual?.lembrete ?? false,
      detalhe: atual?.detalhe ?? "",
      comeca_em: atual?.comeca_em ?? "", // "" = começa já
      medida: atual?.medida === "quantidade" ? "quantidade" : "sim_nao",
      meta: atual?.meta_dia ? String(atual.meta_dia) : "",
      unidade: atual?.unidade ?? "",
    };
    // Hábito novo a partir de um modelo: o modelo preenche (para os dois).
    if (!habito && modelo) Object.assign(config[m.id], structuredClone(modelo.config));
  }
  const diasDaConfig = (c) => (c.frequencia === "semana" ? c.preferidos : c.dias);
  // Horários preenchidos, sem repetição e em ordem.
  const horariosValidos = (c) => horariosDe({ horarios: c.horarios });
  // Lembrete precisa de horário e, no modo semanal, de dias preferidos.
  const podeTerLembrete = (c) => horariosValidos(c).length > 0 && diasDaConfig(c).length > 0;
  let tipo = habito?.tipo ?? "individual";

  // Hábito novo volta para a lista de modelos.
  const voltarPara = habito ? "#/habitos/" + habito.id : "#/habitos/novo";
  raiz.innerHTML = `
    ${linkVoltar(voltarPara)}
    <header class="topo"><h1>${habito ? "Editar hábito" : "Novo hábito"}</h1></header>

    <form id="form-habito" novalidate>
      <section class="cartao">
        <label>Nome
          <input id="nome-habito" maxlength="60" required placeholder="Ex.: Academia, Estudar"
                 value="${escapar(habito?.nome ?? modelo?.nome ?? "")}">
        </label>

        <fieldset class="tipo" ${possoMudarTipo ? "" : "disabled"}>
          <legend>De quem é</legend>
          <div class="abas" role="radiogroup">
            <label class="opcao-tipo"><input type="radio" name="tipo" value="individual"> Só meu</label>
            <label class="opcao-tipo"><input type="radio" name="tipo" value="compartilhado" ${par ? "" : "disabled"}> Nosso</label>
          </div>
          <p class="suave dica" id="dica-tipo"></p>
        </fieldset>
      </section>

      <div id="participantes"></div>
      <datalist id="unidades-sugeridas">${UNIDADES.map((u) => `<option value="${u}">`).join("")}</datalist>

      <button class="botao" id="salvar-habito" type="submit">${habito ? "Salvar" : "Criar hábito"}</button>
      <p id="msg-habito" class="msg" role="status"></p>
    </form>

    ${habito ? `
      <section class="zona-arquivar">
        <button class="botao secundario" id="arquivar">Arquivar hábito</button>
        <p class="suave dica">Ele sai das listas, mas o histórico fica guardado. Dá para reativar depois.</p>
      </section>` : ""}`;

  const $ = (id) => raiz.querySelector("#" + id);

  function participantesDoTipo() {
    if (tipo === "individual") return [dono];
    // "Nosso": todos do grupo, eu primeiro.
    return ctx.grupo.membros.map((m) => m.id).sort((a, b) => Number(b === eu) - Number(a === eu));
  }

  function atualizarTipo() {
    for (const r of raiz.querySelectorAll('input[name="tipo"]')) r.checked = r.value === tipo;
    const nomePar = escapar(par?.nome || "seu par");
    $("dica-tipo").innerHTML = !possoMudarTipo
      ? `Só quem criou o hábito pode mudar isso.`
      : tipo === "individual"
        ? (par ? `${nomePar} vê como você está indo, mas não participa.` : `Quando seu par entrar, vocês também vão poder ter hábitos juntos.`)
        : `Vocês dois participam, cada um com a própria frequência e horário.`;
    desenharParticipantes();
  }

  function desenharParticipantes() {
    const ids = participantesDoTipo();
    $("participantes").innerHTML = ids.map((id) => blocoParticipante(id, config[id], ids.length > 1 ? nomeDe(ctx, id) : null)).join("");
  }

  // A configuração de outra pessoa que já participa do hábito não é editável aqui.
  function soLeitura(id) {
    return id !== eu && Boolean(habito?.participantes.some((p) => p.usuario_id === id));
  }

  function botoesDeDias(lista, selecionados) {
    return `
      <div class="dias-botoes">
        ${DIAS.map(([n, letra, nome]) => `
          <button type="button" class="dia" data-lista="${lista}" data-dia="${n}" aria-pressed="${selecionados.includes(n)}"
                  aria-label="${nome}" title="${nome}">${letra}</button>`).join("")}
      </div>`;
  }

  function blocoParticipante(id, c, titulo) {
    if (soLeitura(id)) {
      const nome = escapar(nomeDe(ctx, id));
      const frequencia = descreverFrequencia({ frequencia: c.frequencia, vezes_semana: c.vezes, dias_semana: diasDaConfig(c) });
      const atual = habito.participantes.find((p) => p.usuario_id === id);
      const meta = c.medida === "quantidade" ? descreverMeta({ medida: c.medida, meta_dia: c.meta, unidade: c.unidade }) : "";
      const agenda = [textoComecaEm(atual), meta, frequencia, descreverHorarios({ horarios: c.horarios }), c.lembrete ? "lembrete ligado" : ""].filter(Boolean).join(" · ");
      return `
        <section class="cartao participante so-leitura" data-usuario="${id}">
          ${titulo ? `<h2>${escapar(titulo)}</h2>` : ""}
          ${c.detalhe ? `<p>${escapar(c.detalhe)}</p>` : ""}
          <p class="suave">${escapar(agenda)}</p>
          <p class="suave dica">Só ${nome} muda a própria frequência, meta, horário, lembrete, detalhe e data de início.</p>
        </section>`;
    }
    const semanal = c.frequencia === "semana";
    const quantidade = c.medida === "quantidade";
    return `
      <section class="cartao participante" data-usuario="${id}">
        ${titulo ? `<h2>${escapar(titulo)}</h2>` : ""}
        <fieldset class="medida">
          <legend>Como marcar</legend>
          <div class="abas">
            <button type="button" class="opcao-frequencia" data-medida="sim_nao" aria-pressed="${!quantidade}">Sim ou não</button>
            <button type="button" class="opcao-frequencia" data-medida="quantidade" aria-pressed="${quantidade}">Quantidade</button>
          </div>
          ${quantidade ? `
            <div class="linha-meta">
              <label>Meta do dia
                <input type="number" data-campo="meta" inputmode="numeric" min="1" max="${MAX_META}" step="1"
                       placeholder="8" value="${escapar(c.meta)}">
              </label>
              <label>Unidade
                <input data-campo="unidade" maxlength="20" list="unidades-sugeridas" autocomplete="off"
                       placeholder="copos" value="${escapar(c.unidade)}">
              </label>
            </div>
            <p class="suave dica">Na tela Hoje, cada toque soma 1. Conta como feito ao chegar na meta, e pode passar dela.</p>`
          : `<p class="suave dica">Um toque marca como feito.</p>`}
        </fieldset>
        <fieldset class="frequencia">
          <legend>Frequência</legend>
          <div class="abas">
            <button type="button" class="opcao-frequencia" data-frequencia="dias" aria-pressed="${!semanal}">Em dias certos</button>
            <button type="button" class="opcao-frequencia" data-frequencia="semana" aria-pressed="${semanal}">Algumas vezes por semana</button>
          </div>
        </fieldset>
        ${semanal ? `
          <fieldset class="vezes">
            <legend>Quantas vezes por semana</legend>
            <div class="contador-vezes">
              <button type="button" class="vezes-botao" data-vezes="-1" aria-label="Uma vez a menos" ${c.vezes <= 1 ? "disabled" : ""}>−</button>
              <output class="vezes-valor" aria-live="polite">${c.vezes} ${c.vezes === 1 ? "vez" : "vezes"}</output>
              <button type="button" class="vezes-botao" data-vezes="1" aria-label="Uma vez a mais" ${c.vezes >= 7 ? "disabled" : ""}>+</button>
            </div>
            <p class="suave dica">Na semana de segunda a domingo. Qualquer dia conta.</p>
          </fieldset>
          <fieldset class="dias">
            <legend>Dias preferidos <span class="suave">(opcional)</span></legend>
            ${botoesDeDias("preferidos", c.preferidos)}
            <p class="suave dica">Servem só para os lembretes. Se fizer em outro dia, conta normalmente.</p>
          </fieldset>` : `
          <fieldset class="dias">
            <legend>Dias da semana</legend>
            ${botoesDeDias("dias", c.dias)}
          </fieldset>`}
        ${blocoHorarios(c)}
        <label class="interruptor">
          <input type="checkbox" data-campo="lembrete" ${c.lembrete && podeTerLembrete(c) ? "checked" : ""} ${podeTerLembrete(c) ? "" : "disabled"}>
          <span>${horariosValidos(c).length > 1 ? "Lembrete nos horários" : "Lembrete no horário"}</span>
        </label>
        <p class="suave dica">${!horariosValidos(c).length
          ? "Escolha um horário para poder ligar o lembrete."
          : !podeTerLembrete(c)
            ? "Escolha dias preferidos para o lembrete saber quando tocar."
            : quantidade
              ? "O lembrete toca em cada horário enquanto a meta do dia não for batida, dizendo quanto falta."
            : semanal
              ? "O lembrete toca nos dias preferidos, só se a meta da semana ainda não foi batida."
              : horariosValidos(c).length > 1
                ? "O lembrete toca em cada horário, só se ainda não tiver feito. Marcou, os próximos do dia não chegam."
                : "O lembrete toca no horário, só se ainda não tiver feito."}</p>
        <label>Detalhe <span class="suave">(opcional)</span>
          <input data-campo="detalhe" maxlength="100" placeholder="Ex.: Python — avançado" value="${escapar(c.detalhe)}">
        </label>
        <label>Começa em <span class="suave">(opcional)</span>
          <input type="date" data-campo="comeca_em" value="${escapar(c.comeca_em)}">
        </label>
        <p class="suave dica">Antes dessa data, o hábito não manda lembrete e não conta na porcentagem nem na sequência. Em branco, começa já.</p>
      </section>`;
  }

  // Até 5 horários (ex.: creatina às 9h, 14h e 20h). Sem nenhum, mostra um
  // campo vazio; "+ Outro horário" aparece quando todos estão preenchidos.
  function blocoHorarios(c) {
    const lista = c.horarios.length ? c.horarios : [""];
    const podeMais = lista.length < MAX_HORARIOS && lista.every(Boolean);
    return `
      <fieldset class="horarios">
        <legend>${lista.length > 1 ? "Horários" : "Horário"} <span class="suave">(opcional)</span></legend>
        ${lista.map((h, i) => `
          <div class="linha-horario">
            <input type="time" data-campo="horario" data-indice="${i}" value="${escapar(h)}"
                   aria-label="${lista.length > 1 ? `${i + 1}º horário` : "Horário"}">
            <button type="button" class="link-botao" data-tirar-horario="${i}" ${h || lista.length > 1 ? "" : "hidden"}
                    aria-label="Tirar o horário ${escapar(h)}">Tirar</button>
          </div>`).join("")}
        ${podeMais ? `<button type="button" class="link-botao mais-horario" data-mais-horario>+ Outro horário</button>` : ""}
        ${lista.length >= MAX_HORARIOS ? `<p class="suave dica">Até ${MAX_HORARIOS} horários por hábito.</p>` : ""}
      </fieldset>`;
  }

  // ---- Eventos ----

  for (const r of raiz.querySelectorAll('input[name="tipo"]')) {
    r.onchange = () => { tipo = r.value; atualizarTipo(); };
  }

  $("participantes").addEventListener("click", (ev) => {
    const bloco = ev.target.closest("[data-usuario]");
    if (!bloco || soLeitura(bloco.dataset.usuario)) return;
    const c = config[bloco.dataset.usuario];
    const dia = ev.target.closest("[data-dia]");
    if (dia) {
      const n = Number(dia.dataset.dia);
      const lista = dia.dataset.lista; // "dias" ou "preferidos"
      c[lista] = c[lista].includes(n) ? c[lista].filter((d) => d !== n) : [...c[lista], n];
      // Dias preferidos mudam se o lembrete pode ser ligado: redesenha.
      if (lista === "preferidos") redesenharBloco(bloco);
      else dia.setAttribute("aria-pressed", String(c[lista].includes(n)));
    }
    const medida = ev.target.closest("[data-medida]");
    if (medida && medida.dataset.medida !== c.medida) {
      c.medida = medida.dataset.medida;
      const novo = redesenharBloco(bloco);
      if (c.medida === "quantidade") novo.querySelector('[data-campo="meta"]')?.focus();
    }
    const frequencia = ev.target.closest("[data-frequencia]");
    if (frequencia && frequencia.dataset.frequencia !== c.frequencia) {
      c.frequencia = frequencia.dataset.frequencia;
      redesenharBloco(bloco);
    }
    const vezes = ev.target.closest("[data-vezes]");
    if (vezes) {
      c.vezes = Math.min(7, Math.max(1, c.vezes + Number(vezes.dataset.vezes)));
      redesenharBloco(bloco);
    }
    const tirar = ev.target.closest("[data-tirar-horario]");
    if (tirar) {
      c.horarios = c.horarios.filter((_, i) => i !== Number(tirar.dataset.tirarHorario));
      if (!horariosValidos(c).length) c.lembrete = false;
      redesenharBloco(bloco);
    }
    if (ev.target.closest("[data-mais-horario]")) {
      c.horarios = [...(c.horarios.length ? c.horarios : [""]), ""];
      const novo = redesenharBloco(bloco);
      novo.querySelector(`[data-indice="${c.horarios.length - 1}"]`)?.focus();
    }
  });

  $("participantes").addEventListener("input", (ev) => {
    const bloco = ev.target.closest("[data-usuario]");
    const campo = ev.target.dataset.campo;
    if (!bloco || !campo) return;
    const c = config[bloco.dataset.usuario];
    if (campo === "lembrete") c.lembrete = ev.target.checked;
    else if (campo === "horario") guardarHorario(c, ev.target);
    else c[campo] = ev.target.value;
  });

  function guardarHorario(c, campo) {
    const lista = c.horarios.length ? [...c.horarios] : [""];
    lista[Number(campo.dataset.indice)] = campo.value;
    c.horarios = lista;
  }

  // Horário: redesenha o bloco ao sair do campo, para ligar/desligar o lembrete
  // e mostrar o "+ Outro horário".
  $("participantes").addEventListener("change", (ev) => {
    if (ev.target.dataset.campo !== "horario") return;
    const bloco = ev.target.closest("[data-usuario]");
    const c = config[bloco.dataset.usuario];
    guardarHorario(c, ev.target);
    if (!horariosValidos(c).length) c.lembrete = false;
    redesenharBloco(bloco);
  });

  // Põe o foco no campo com problema.
  function bloquear(id, campo) {
    raiz.querySelector(`[data-usuario="${id}"] [data-campo="${campo}"]`)?.focus();
  }

  function redesenharBloco(bloco) {
    const id = bloco.dataset.usuario;
    const titulo = bloco.querySelector("h2")?.textContent ?? null;
    const molde = document.createElement("template");
    molde.innerHTML = blocoParticipante(id, config[id], titulo).trim();
    const novo = molde.content.firstElementChild;
    bloco.replaceWith(novo);
    return novo;
  }

  $("form-habito").onsubmit = (ev) => {
    ev.preventDefault();
    const nome = $("nome-habito").value.trim();
    if (!nome) {
      $("nome-habito").focus();
      return mensagem($("msg-habito"), "Dê um nome ao hábito.", "erro");
    }
    const ids = participantesDoTipo();
    const semDias = ids.find((id) => !soLeitura(id) && config[id].frequencia === "dias" && !config[id].dias.length);
    if (semDias) {
      return mensagem($("msg-habito"),
        ids.length > 1 ? `Escolha pelo menos um dia para ${nomeDe(ctx, semDias) === "Você" ? "você" : nomeDe(ctx, semDias)}.` : "Escolha pelo menos um dia da semana.",
        "erro");
    }
    const minhas = ids.filter((id) => !soLeitura(id) && config[id].medida === "quantidade");
    const quem = (id) => (ids.length > 1 ? (nomeDe(ctx, id) === "Você" ? " (a sua)" : ` (de ${nomeDe(ctx, id)})`) : "");
    const metaRuim = minhas.find((id) => !/^\d+$/.test(config[id].meta.trim()) || +config[id].meta < 1 || +config[id].meta > MAX_META);
    if (metaRuim) {
      bloquear(metaRuim, "meta");
      return mensagem($("msg-habito"), `A meta do dia${quem(metaRuim)} precisa ser um número inteiro de 1 a ${MAX_META}.`, "erro");
    }
    const semUnidade = minhas.find((id) => !config[id].unidade.trim());
    if (semUnidade) {
      bloquear(semUnidade, "unidade");
      return mensagem($("msg-habito"), `Diga a unidade da meta${quem(semUnidade)}: copos, páginas, minutos…`, "erro");
    }
    const dataRuim = ids.find((id) => !soLeitura(id) && config[id].comeca_em && !/^\d{4}-\d{2}-\d{2}$/.test(config[id].comeca_em));
    if (dataRuim) return mensagem($("msg-habito"), "A data de início não é válida. Escolha outra (ou deixe em branco).", "erro");
    const participantes = ids.map((id) => {
      const c = config[id];
      return {
        usuario_id: id,
        frequencia: c.frequencia,
        vezes_semana: c.frequencia === "semana" ? c.vezes : null,
        dias_semana: [...diasDaConfig(c)].sort((a, b) => a - b),
        horarios: horariosValidos(c),
        lembrete: podeTerLembrete(c) && c.lembrete,
        detalhe: c.detalhe.trim() || null,
        comeca_em: c.comeca_em || null,
        medida: c.medida,
        meta_dia: c.medida === "quantidade" ? Number(c.meta) : null,
        unidade: c.medida === "quantidade" ? c.unidade.trim() : null,
      };
    });

    comBotaoOcupado($("salvar-habito"), "Salvando…", async () => {
      try {
        const id = await salvarHabito({ id: habito?.id, nome, tipo, participantes });
        aviso(habito ? "Hábito atualizado ✓" : "Hábito criado! 🌱");
        // Hábito "Nosso" novo (ou que virou "Nosso") avisa o par: adianta o envio.
        if (tipo === "compartilhado") enviarAvisosAgora();
        // replace: o botão Voltar do celular não volta para o formulário.
        location.replace(habito ? "#/habitos/" + id : "#/habitos");
      } catch (e) {
        mensagem($("msg-habito"), e.message, "erro");
      }
    });
  };

  if (habito) {
    $("arquivar").onclick = async () => {
      if (!(await confirmar({
        titulo: `Arquivar “${habito.nome}”?`,
        texto: "Ele sai das listas, mas o histórico fica guardado. Dá para reativar depois.",
        botao: "Arquivar",
      }))) return;
      comBotaoOcupado($("arquivar"), "Arquivando…", async () => {
        try {
          await definirHabitoAtivo(habito.id, false);
          aviso("Hábito arquivado");
          location.replace("#/habitos");
        } catch (e) {
          aviso(e.message, "erro");
        }
      });
    };
  }

  atualizarTipo();
}
