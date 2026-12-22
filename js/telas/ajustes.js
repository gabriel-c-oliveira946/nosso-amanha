// Tela "Ajustes" (seção 4.6): nome e fuso, notificações, ajuda, convite e sair.
// Etapa 3: cartão "Lembretes" ("Anotou seus gastos de hoje?" e o aviso de
// hábito "Nosso" concluído). Os lembretes de cada hábito ficam no hábito.
import { salvarPerfil, salvarPreferencias, minhasInscricoes, enviarTeste } from "../supabase.js";
import * as push from "../notificacoes.js";
import { escapar, mensagem, comBotaoOcupado, FUSOS } from "../util.js";
import { blocoConvite, ligarBlocoConvite } from "./convite.js";

const TEXTO_SITUACAO = {
  "ativa": ["Ativadas neste aparelho", "ok"],
  "desativada": ["Desativadas neste aparelho", ""],
  "bloqueada": ["Bloqueadas nos ajustes do celular", "erro"],
  "precisa-icone": ["Abra pelo ícone da Tela de Início", "erro"],
  "sem-suporte": ["Este navegador não aceita notificações", "erro"],
};

// Passo a passo "Não está recebendo notificações?" por tipo de celular.
const AJUDA = {
  iphone: {
    titulo: "iPhone",
    passos: [
      "Abra o app sempre pelo <b>ícone da Tela de Início</b>, não pelo Safari. Para criar o ícone: no Safari, toque em <b>Compartilhar</b> &gt; <b>Adicionar à Tela de Início</b>.",
      "O iPhone precisa estar com <b>iOS 16.4 ou mais novo</b> (Ajustes &gt; Geral &gt; Sobre).",
      "Confira em <b>Ajustes &gt; Notificações</b> se o app está com as notificações permitidas.",
      "O modo <b>Foco</b> (Não Perturbe, Sono) pode esconder as notificações.",
    ],
  },
  samsung: {
    titulo: "Samsung",
    passos: [
      "Abra <b>Configurações &gt; Bateria &gt; Limites de uso em segundo plano</b>.",
      "Tire o <b>Chrome</b> e este app das listas <b>“Apps em suspensão”</b> e <b>“Apps em suspensão profunda”</b>.",
      "Abra <b>Configurações &gt; Apps &gt; Chrome &gt; Bateria</b> e escolha <b>Sem restrições</b>. Se este app aparecer na lista de apps, faça o mesmo com ele.",
      "Esses ajustes podem levar <b>alguns minutos</b> para valer. Depois, toque em “Enviar teste”.",
    ],
  },
  android: {
    titulo: "Xiaomi, Motorola e outros Android",
    passos: [
      "Tire o <b>Chrome</b> e este app da <b>economia de bateria</b> (Configurações &gt; Bateria, ou Apps &gt; Chrome &gt; Bateria / Economia de bateria &gt; <b>Sem restrições</b>).",
      "Na Xiaomi, ligue também a <b>Inicialização automática</b> do Chrome (Configurações &gt; Apps &gt; Gerenciar apps &gt; Chrome).",
      "Confira se as notificações do Chrome estão permitidas em Configurações &gt; Apps &gt; Chrome &gt; Notificações.",
      "Esses ajustes podem levar <b>alguns minutos</b> para valer. Depois, toque em “Enviar teste”.",
    ],
  },
};

/** "21:00:00" -> "21:00" (o banco guarda com segundos). */
function horaCurtaAjustes(hora) {
  return (hora || "21:00").slice(0, 5);
}

function passoAPasso(tipo) {
  const { passos } = AJUDA[tipo];
  return `<ol class="passos">${passos.map((p) => `<li>${p}</li>`).join("")}</ol>`;
}

export async function mostrar(raiz, ctx) {
  const fusoAtual = ctx.perfil.fuso_horario;
  const fusos = FUSOS.some(([id]) => id === fusoAtual) ? FUSOS : [[fusoAtual, fusoAtual], ...FUSOS];
  const tipoAjudaAberta = push.tipoDeCelular === "pc" ? null : push.tipoDeCelular;
  const souAndroid = push.ehAndroid;
  const tipoBateria = push.ehSamsung ? "samsung" : "android";

  raiz.innerHTML = `
    <header class="topo"><h1>Ajustes</h1></header>

    <form id="form-perfil" class="cartao">
      <h2>Você</h2>
      <label>Nome
        <input id="nome" maxlength="60" autocomplete="given-name" value="${escapar(ctx.perfil.nome)}" required>
      </label>
      <label>Fuso horário
        <select id="fuso">
          ${fusos.map(([id, rotulo]) => `<option value="${escapar(id)}" ${id === fusoAtual ? "selected" : ""}>${escapar(rotulo)}</option>`).join("")}
        </select>
      </label>
      <button class="botao" id="salvar-perfil" type="submit">Salvar</button>
      <p id="msg-perfil" class="msg" role="status"></p>
    </form>

    <section class="cartao">
      <h2>Notificações</h2>
      <dl class="situacao">
        <dt>Situação</dt><dd id="situacao">…</dd>
        <dt>Aparelhos</dt><dd id="aparelhos">…</dd>
      </dl>
      <div class="linha-botoes">
        <button class="botao" id="ativar" type="button">Ativar</button>
        <button class="botao secundario" id="testar" type="button">Enviar teste</button>
      </div>
      <p id="msg-push" class="msg" role="status"></p>

      <details id="ajuda" class="ajuda">
        <summary>Não está recebendo notificações?</summary>
        ${Object.keys(AJUDA).map((tipo) => `
          <details class="ajuda-celular" ${tipo === tipoAjudaAberta ? "open" : ""}>
            <summary>${AJUDA[tipo].titulo}</summary>
            ${passoAPasso(tipo)}
          </details>`).join("")}
      </details>
    </section>

    <section class="cartao" id="lembretes">
      <h2>Lembretes</h2>
      <p id="lembretes-sem-push" class="msg erro" hidden>Ative as notificações acima para receber os lembretes neste aparelho.</p>
      <label class="interruptor">
        <input type="checkbox" id="lembrete-gastos" ${ctx.perfil.lembrete_gastos ? "checked" : ""}>
        <span>“Anotou seus gastos de hoje?”</span>
      </label>
      <div id="bloco-horario-gastos" ${ctx.perfil.lembrete_gastos ? "" : "hidden"}>
        <label>Horário
          <input type="time" id="horario-gastos" value="${escapar(horaCurtaAjustes(ctx.perfil.lembrete_gastos_horario))}" required>
        </label>
      </div>
      <p class="suave dica">Só chega nos dias em que você ainda não anotou nenhum gasto.</p>
      ${ctx.parceiro ? `
        <label class="interruptor">
          <input type="checkbox" id="avisar-nosso" ${ctx.perfil.avisar_habito_nosso !== false ? "checked" : ""}>
          <span>Avisar quando ${escapar(ctx.parceiro.nome || "seu par")} concluir um hábito “Nosso”</span>
        </label>` : ""}
      <p class="suave dica">O lembrete de cada hábito fica no próprio hábito (Hábitos › Editar).
      O do dia de guardar fica no Meu plano.</p>
      <p id="msg-lembretes" class="msg" role="status"></p>
    </section>

    <section class="cartao">
      <h2>${escapar(ctx.grupo.nome)}</h2>
      <ul class="membros">
        ${ctx.grupo.membros.map((m) => `<li>${escapar(m.nome || "Sem nome ainda")}${m.id === ctx.usuario.id ? " <span class=\"suave\">(você)</span>" : ""}</li>`).join("")}
      </ul>
      ${ctx.parceiro ? "" : `<p class="suave">Seu par ainda não entrou. Mande o código abaixo para ele(a).</p>`}
    </section>
    ${blocoConvite(ctx.grupo.codigo_convite)}

    <button class="botao secundario" id="sair" type="button">Sair da conta</button>

    <dialog id="dialogo-bateria" class="dialogo">
      <h2>Falta um passo no Android 🔋</h2>
      <p>Para os lembretes chegarem na hora, mesmo com o app fechado, ajuste a bateria:</p>
      ${passoAPasso(tipoBateria)}
      <form method="dialog"><button class="botao">Entendi</button></form>
    </dialog>`;

  const $ = (id) => raiz.querySelector("#" + id);
  ligarBlocoConvite(raiz, ctx.grupo.codigo_convite);

  // ---- Perfil ----
  $("form-perfil").onsubmit = (ev) => {
    ev.preventDefault();
    const nome = $("nome").value.trim();
    if (!nome) return mensagem($("msg-perfil"), "Escreva um nome, pode ser apelido.", "erro");
    comBotaoOcupado($("salvar-perfil"), "Salvando…", async () => {
      try {
        ctx.perfil = await salvarPerfil(ctx.usuario.id, { nome, fuso_horario: $("fuso").value });
        mensagem($("msg-perfil"), "Salvo!", "ok");
      } catch (e) {
        mensagem($("msg-perfil"), e.message, "erro");
      }
    });
  };

  // ---- Lembretes (salvam sozinhos) ----
  async function salvarLembrete(campos, texto) {
    mensagem($("msg-lembretes"), "Salvando…");
    try {
      ctx.perfil = await salvarPreferencias(ctx.usuario.id, campos);
      mensagem($("msg-lembretes"), texto, "ok");
      return true;
    } catch (e) {
      mensagem($("msg-lembretes"), e.message, "erro");
      return false;
    }
  }
  $("lembrete-gastos").onchange = async (ev) => {
    const ligado = ev.target.checked;
    $("bloco-horario-gastos").hidden = !ligado;
    const horario = $("horario-gastos").value || "21:00";
    const ok = await salvarLembrete({ lembrete_gastos: ligado, lembrete_gastos_horario: horario },
      ligado ? `Ligado: todo dia às ${horario}, se ainda não anotou nada. ✓` : "Lembrete de gastos desligado.");
    if (!ok) { ev.target.checked = !ligado; $("bloco-horario-gastos").hidden = ligado; }
  };
  $("horario-gastos").onchange = (ev) => {
    if (!ev.target.value) return mensagem($("msg-lembretes"), "Escolha um horário.", "erro");
    salvarLembrete({ lembrete_gastos_horario: ev.target.value }, `Horário salvo: ${ev.target.value} ✓`);
  };
  if ($("avisar-nosso")) {
    $("avisar-nosso").onchange = async (ev) => {
      const ligado = ev.target.checked;
      const ok = await salvarLembrete({ avisar_habito_nosso: ligado }, ligado ? "Aviso ligado ✓" : "Aviso desligado.");
      if (!ok) ev.target.checked = !ligado;
    };
  }

  // ---- Notificações ----
  async function atualizarSituacao() {
    const sit = await push.situacao();
    $("lembretes-sem-push").hidden = sit === "ativa";
    const [texto, tipo] = TEXTO_SITUACAO[sit];
    $("situacao").textContent = texto;
    $("situacao").className = tipo;
    $("ativar").textContent = sit === "ativa" ? "Ativar de novo" : "Ativar";
    $("ativar").disabled = sit === "sem-suporte";

    try {
      const lista = await minhasInscricoes();
      $("aparelhos").innerHTML = lista.length
        ? lista.map((i) => `${escapar(i.aparelho ?? "Aparelho")}${i.ultimo_erro ? ` <span class="erro">(último envio falhou)</span>` : ""}`).join("<br>")
        : "nenhum ainda";
      $("testar").disabled = lista.length === 0;
    } catch (e) {
      $("aparelhos").textContent = "não deu para carregar";
    }
  }

  $("ativar").onclick = async () => {
    $("ativar").disabled = true;
    mensagem($("msg-push"), "Ativando…");
    try {
      await push.ativar();
      if (souAndroid) {
        mensagem($("msg-push"), "Ativadas! Faça os ajustes de bateria e, depois de alguns minutos, toque em “Enviar teste”.", "ok");
        $("dialogo-bateria").showModal(); // seção 4.6: mostrar logo depois de ativar no Android
      } else {
        mensagem($("msg-push"), "Ativadas! Toque em “Enviar teste” para conferir.", "ok");
      }
    } catch (e) {
      mensagem($("msg-push"), e.message, "erro");
    } finally {
      await atualizarSituacao();
    }
  };

  $("testar").onclick = () =>
    comBotaoOcupado($("testar"), "Enviando…", async () => {
      try {
        const r = await enviarTeste();
        if (r.enviados > 0) {
          mensagem($("msg-push"), `Enviado para ${r.enviados} aparelho(s). Deve chegar em alguns segundos.`, "ok");
        } else if (r.resultados.length === 0) {
          mensagem($("msg-push"), "Nenhum aparelho com notificação ativada. Toque em “Ativar” primeiro.", "erro");
        } else {
          mensagem($("msg-push"), "O envio falhou. Toque em “Ativar de novo” e tente outra vez.", "erro");
        }
      } catch (e) {
        mensagem($("msg-push"), e.message, "erro");
      } finally {
        await atualizarSituacao();
      }
    });

  // ---- Sair ----
  $("sair").onclick = () =>
    comBotaoOcupado($("sair"), "Saindo…", () => ctx.sair());

  await atualizarSituacao();
}
