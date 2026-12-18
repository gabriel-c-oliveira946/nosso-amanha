// Criar ou editar hábito (seção 4.3): nome, tipo ("Só meu" ou "Nosso") e,
// para cada participante, dias da semana, horário, lembrete e detalhe.
// Num hábito "Nosso", os dois mudam o nome, mas a configuração de cada pessoa
// só ela mesma muda. Quem cria (ou transforma em "Nosso") preenche a
// configuração inicial do outro.
// Os lembretes só começam a ser enviados na Etapa 3; aqui a opção fica salva.
import { carregarHabito, salvarHabito, definirHabitoAtivo } from "../supabase.js";
import { horaCurta, descreverDias } from "../habitos-calculo.js";
import { escapar, mensagem, comBotaoOcupado, aviso } from "../util.js";
import { prepararHabito, nomeDe, linkVoltar } from "./habitos-comum.js";

const DIAS = [
  [0, "D", "Domingo"], [1, "S", "Segunda"], [2, "T", "Terça"], [3, "Q", "Quarta"],
  [4, "Q", "Quinta"], [5, "S", "Sexta"], [6, "S", "Sábado"],
];
const TODOS_OS_DIAS = [0, 1, 2, 3, 4, 5, 6];

export async function mostrar(raiz, ctx, habitoId) {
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

  // Configuração de cada pessoa. Guardada aqui para não se perder ao trocar o tipo.
  const config = {};
  for (const m of ctx.grupo.membros) {
    const atual = habito?.participantes.find((p) => p.usuario_id === m.id);
    config[m.id] = atual
      ? { dias_semana: [...atual.dias_semana], horario: horaCurta(atual.horario), lembrete: atual.lembrete, detalhe: atual.detalhe ?? "" }
      : { dias_semana: [...TODOS_OS_DIAS], horario: "", lembrete: false, detalhe: "" };
  }
  let tipo = habito?.tipo ?? "individual";

  const voltarPara = habito ? "#/habitos/" + habito.id : "#/habitos";
  raiz.innerHTML = `
    ${linkVoltar(voltarPara)}
    <header class="topo"><h1>${habito ? "Editar hábito" : "Novo hábito"}</h1></header>

    <form id="form-habito" novalidate>
      <section class="cartao">
        <label>Nome
          <input id="nome-habito" maxlength="60" required placeholder="Ex.: Academia, Estudar"
                 value="${escapar(habito?.nome ?? "")}">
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
        : `Vocês dois participam, cada um com os próprios dias e horários.`;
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

  function blocoParticipante(id, c, titulo) {
    if (soLeitura(id)) {
      const nome = escapar(nomeDe(ctx, id));
      const agenda = [descreverDias(c.dias_semana), c.horario, c.lembrete ? "lembrete ligado" : ""].filter(Boolean).join(" · ");
      return `
        <section class="cartao participante so-leitura" data-usuario="${id}">
          ${titulo ? `<h2>${escapar(titulo)}</h2>` : ""}
          ${c.detalhe ? `<p>${escapar(c.detalhe)}</p>` : ""}
          <p class="suave">${escapar(agenda)}</p>
          <p class="suave dica">Só ${nome} muda os próprios dias, horário, lembrete e detalhe.</p>
        </section>`;
    }
    return `
      <section class="cartao participante" data-usuario="${id}">
        ${titulo ? `<h2>${escapar(titulo)}</h2>` : ""}
        <fieldset class="dias">
          <legend>Dias da semana</legend>
          <div class="dias-botoes">
            ${DIAS.map(([n, letra, nome]) => `
              <button type="button" class="dia" data-dia="${n}" aria-pressed="${c.dias_semana.includes(n)}"
                      aria-label="${nome}" title="${nome}">${letra}</button>`).join("")}
          </div>
        </fieldset>
        <div class="linha-horario">
          <label>Horário <span class="suave">(opcional)</span>
            <input type="time" data-campo="horario" value="${escapar(c.horario)}">
          </label>
          <button type="button" class="link-botao" data-tirar-horario ${c.horario ? "" : "hidden"}>Tirar horário</button>
        </div>
        <label class="interruptor">
          <input type="checkbox" data-campo="lembrete" ${c.lembrete && c.horario ? "checked" : ""} ${c.horario ? "" : "disabled"}>
          <span>Lembrete no horário</span>
        </label>
        <p class="suave dica">${c.horario
          ? "Os lembretes começam a chegar numa próxima atualização do app."
          : "Escolha um horário para poder ligar o lembrete."}</p>
        <label>Detalhe <span class="suave">(opcional)</span>
          <input data-campo="detalhe" maxlength="100" placeholder="Ex.: Python — avançado" value="${escapar(c.detalhe)}">
        </label>
      </section>`;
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
      c.dias_semana = c.dias_semana.includes(n) ? c.dias_semana.filter((d) => d !== n) : [...c.dias_semana, n];
      dia.setAttribute("aria-pressed", String(c.dias_semana.includes(n)));
    }
    if (ev.target.closest("[data-tirar-horario]")) {
      c.horario = "";
      c.lembrete = false;
      redesenharBloco(bloco);
    }
  });

  $("participantes").addEventListener("input", (ev) => {
    const bloco = ev.target.closest("[data-usuario]");
    const campo = ev.target.dataset.campo;
    if (!bloco || !campo) return;
    const c = config[bloco.dataset.usuario];
    if (campo === "lembrete") c.lembrete = ev.target.checked;
    else c[campo] = ev.target.value;
  });

  // Horário: redesenha o bloco ao sair do campo, para ligar/desligar o lembrete.
  $("participantes").addEventListener("change", (ev) => {
    if (ev.target.dataset.campo !== "horario") return;
    const bloco = ev.target.closest("[data-usuario]");
    const c = config[bloco.dataset.usuario];
    c.horario = ev.target.value;
    if (!c.horario) c.lembrete = false;
    redesenharBloco(bloco);
  });

  function redesenharBloco(bloco) {
    const id = bloco.dataset.usuario;
    const titulo = bloco.querySelector("h2")?.textContent ?? null;
    const molde = document.createElement("template");
    molde.innerHTML = blocoParticipante(id, config[id], titulo).trim();
    bloco.replaceWith(molde.content.firstElementChild);
  }

  $("form-habito").onsubmit = (ev) => {
    ev.preventDefault();
    const nome = $("nome-habito").value.trim();
    if (!nome) {
      $("nome-habito").focus();
      return mensagem($("msg-habito"), "Dê um nome ao hábito.", "erro");
    }
    const ids = participantesDoTipo();
    const semDias = ids.find((id) => !soLeitura(id) && !config[id].dias_semana.length);
    if (semDias) {
      return mensagem($("msg-habito"),
        ids.length > 1 ? `Escolha pelo menos um dia para ${nomeDe(ctx, semDias) === "Você" ? "você" : nomeDe(ctx, semDias)}.` : "Escolha pelo menos um dia da semana.",
        "erro");
    }
    const participantes = ids.map((id) => ({
      usuario_id: id,
      dias_semana: [...config[id].dias_semana].sort((a, b) => a - b),
      horario: config[id].horario || null,
      lembrete: Boolean(config[id].horario) && config[id].lembrete,
      detalhe: config[id].detalhe.trim() || null,
    }));

    comBotaoOcupado($("salvar-habito"), "Salvando…", async () => {
      try {
        const id = await salvarHabito({ id: habito?.id, nome, tipo, participantes });
        aviso(habito ? "Hábito atualizado ✓" : "Hábito criado! 🌱");
        // replace: o botão Voltar do celular não volta para o formulário.
        location.replace(habito ? "#/habitos/" + id : "#/habitos");
      } catch (e) {
        mensagem($("msg-habito"), e.message, "erro");
      }
    });
  };

  if (habito) {
    $("arquivar").onclick = () => {
      if (!confirm(`Arquivar “${habito.nome}”? Ele sai das listas, mas o histórico fica guardado.`)) return;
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
