// Tela "Dinheiro" (seção 4.4). Rotas:
//   #/dinheiro            aba "Este mês": Posso gastar, gastos e entradas extras do mês, total por categoria
//   #/dinheiro/plano      aba "Meu plano": renda, gastos fixos e promessa para a caixinha
//   #/dinheiro/caixinha   aba "Caixinha" (Etapa 5a, em caixinha.js)
// Cada um anota os próprios gastos e tem o próprio plano, mas os dois veem
// tudo um do outro, só para leitura: o seletor "Eu / <par>" troca de quem são
// os dados mostrados. O banco também impede editar os dados do outro.
import { salvarPlano, salvarFixo, apagarFixo, salvarPreferencias, carregarCaixinha, carregarPlanoAte } from "../supabase.js";
import {
  formatarReais, formatarNumero, lerReais, lerPorcentagem, reais, centavos,
  promessaCentavos, totaisPorCategoria, nomeDoMes,
} from "../dinheiro-calculo.js";
import { escapar, mensagem, comBotaoOcupado, aviso, confirmar } from "../util.js";
import { carregarFinancas, cartaoPossoGastar, abrirDialogoGasto, abrirDialogoEntrada } from "./dinheiro-comum.js";
import { mostrarCaixinha } from "./caixinha.js";
import { metaDoMes } from "../caixinha-calculo.js";

const ABAS = [["mes", "Este mês"], ["plano", "Meu plano"], ["caixinha", "Caixinha"]];

// De quem são os dados mostrados. Fica guardado enquanto o app está aberto.
let quem = null;

export async function mostrar(raiz, ctx, parametros = []) {
  const par = ctx.parceiro;
  if (!quem || (quem !== ctx.usuario.id && quem !== par?.id)) quem = ctx.usuario.id;
  let aba = ABAS.some(([id]) => id === parametros[0]) ? parametros[0] : "mes";

  raiz.innerHTML = `
    <header class="topo"><h1>Dinheiro</h1></header>
    <div class="abas" role="tablist">
      ${ABAS.map(([id, nome]) => `<button role="tab" data-aba="${id}" aria-selected="${id === aba}">${nome}</button>`).join("")}
    </div>
    ${par ? `
      <div class="seletor-quem" role="radiogroup" aria-label="De quem">
        <button type="button" data-quem="${ctx.usuario.id}">Eu</button>
        <button type="button" data-quem="${par.id}">${escapar(par.nome || "Meu par")}</button>
      </div>` : ""}
    <div id="conteudo-aba"></div>`;

  const conteudo = raiz.querySelector("#conteudo-aba");
  const seletor = raiz.querySelector(".seletor-quem");

  async function abrir() {
    for (const b of raiz.querySelectorAll("[data-aba]")) b.setAttribute("aria-selected", String(b.dataset.aba === aba));
    if (seletor) {
      seletor.hidden = aba === "caixinha";
      for (const b of seletor.children) b.setAttribute("aria-checked", String(b.dataset.quem === quem));
    }
    // Sem disparar o roteador: só troca o endereço, para o Voltar e o recarregar.
    history.replaceState(null, "", aba === "mes" ? "#/dinheiro" : "#/dinheiro/" + aba);
    if (aba === "caixinha") return mostrarCaixinha(conteudo, ctx);
    conteudo.innerHTML = `<p class="suave">Carregando…</p>`;
    try {
      const dados = await carregarFinancas(ctx, quem);
      if (aba === "mes") mostrarMes(conteudo, ctx, dados, abrir);
      else mostrarPlano(conteudo, ctx, dados, abrir);
    } catch (e) {
      conteudo.innerHTML = `<p class="msg erro">${escapar(e.message)}</p>`;
    }
  }

  for (const b of raiz.querySelectorAll("[data-aba]")) b.onclick = () => { aba = b.dataset.aba; abrir(); };
  if (seletor) {
    seletor.onclick = (ev) => {
      const b = ev.target.closest("[data-quem]");
      if (!b || b.dataset.quem === quem) return;
      quem = b.dataset.quem;
      abrir();
    };
  }
  await abrir();
}

// ---- Aba "Este mês" ----

const ddmm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function mostrarMes(raiz, ctx, d, recarregar) {
  const mes = nomeDoMes(d.mes);
  const total = d.gastos.reduce((s, g) => s + centavos(g.valor), 0);
  const categorias = totaisPorCategoria(d.gastos);
  const maior = categorias[0]?.total || 1;

  raiz.innerHTML = `
    ${cartaoPossoGastar(d)}
    ${d.souEu ? `
      <div class="botoes-mes">
        <button class="botao botao-gasto" id="mais-gasto">+ Gasto</button>
        <button class="botao secundario botao-entrada" id="mais-entrada">+ Entrada</button>
      </div>` : ""}

    <section class="cartao">
      <h2>${d.souEu ? "Gastos" : `Gastos de ${escapar(d.nome)}`} em ${mes}</h2>
      ${d.gastos.length ? `
        <p class="suave">${d.gastos.length} ${d.gastos.length === 1 ? "gasto" : "gastos"} · ${formatarReais(total)}</p>
        <ul class="lista-gastos">
          ${d.gastos.map((g) => `
            <li>
              ${d.souEu ? `<button type="button" class="gasto" data-gasto="${g.id}">` : `<div class="gasto">`}
                <span class="gasto-data">${ddmm(g.data)}</span>
                <span class="gasto-texto">
                  <span>${escapar(g.descricao || g.categoria || "Gasto")}</span>
                  ${g.descricao && g.categoria ? `<span class="suave">${escapar(g.categoria)}</span>` : ""}
                </span>
                <span class="gasto-valor">${formatarReais(centavos(g.valor))}</span>
              ${d.souEu ? `</button>` : `</div>`}
            </li>`).join("")}
        </ul>
        ${d.souEu ? `<p class="suave dica">Toque num gasto para editar ou apagar.</p>`
                  : `<p class="suave dica">Só ${escapar(d.nome)} edita os próprios gastos.</p>`}` : `
        <p class="suave">${d.souEu ? "Nenhum gasto anotado este mês. Use o “+ Gasto” quando gastar algo." : `${escapar(d.nome)} ainda não anotou gastos este mês.`}</p>`}
    </section>

    ${blocoEntradas(d, mes)}

    ${categorias.length ? `
      <section class="cartao">
        <h2>Por categoria</h2>
        <ul class="lista-categorias">
          ${categorias.map((c) => `
            <li>
              <span class="cat-nome">${escapar(c.categoria)}</span>
              <span class="cat-valor">${formatarReais(c.total)}</span>
              <span class="cat-barra" aria-hidden="true"><i style="width:${Math.max(3, Math.round((100 * c.total) / maior))}%"></i></span>
            </li>`).join("")}
        </ul>
      </section>` : ""}`;

  if (!d.souEu) return;
  raiz.querySelector("#mais-gasto").onclick = () => abrirDialogoGasto(ctx, { aoSalvar: recarregar });
  raiz.querySelector("#mais-entrada").onclick = () => abrirDialogoEntrada(ctx, { aoSalvar: recarregar });
  raiz.querySelector(".lista-entradas")?.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-entrada]");
    if (!b) return;
    abrirDialogoEntrada(ctx, { entrada: d.entradas.find((e) => e.id === b.dataset.entrada), aoSalvar: recarregar });
  });
  raiz.querySelector(".lista-gastos")?.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-gasto]");
    if (!b) return;
    abrirDialogoGasto(ctx, { gasto: d.gastos.find((g) => g.id === b.dataset.gasto), aoSalvar: recarregar });
  });
}

/**
 * Entradas extras do mês (Etapa 4.2), em verde, separadas dos gastos. Só
 * aparece quando há alguma: o "+ Entrada" já explica o que é.
 */
function blocoEntradas(d, mes) {
  if (!d.entradas.length) return "";
  const total = d.entradas.reduce((s, e) => s + centavos(e.valor), 0);
  return `
    <section class="cartao cartao-entradas">
      <h2>${d.souEu ? "Entradas extras" : `Entradas extras de ${escapar(d.nome)}`} em ${mes}</h2>
      <p class="suave">${d.entradas.length} ${d.entradas.length === 1 ? "entrada" : "entradas"} · <span class="positivo">+ ${formatarReais(total)}</span></p>
      <ul class="lista-gastos lista-entradas">
        ${d.entradas.map((e) => `
          <li>
            ${d.souEu ? `<button type="button" class="gasto entrada" data-entrada="${e.id}">` : `<div class="gasto entrada">`}
              <span class="gasto-data">${ddmm(e.data)}</span>
              <span class="gasto-texto"><span>${escapar(e.descricao || "Entrada extra")}</span></span>
              <span class="gasto-valor positivo">+ ${formatarReais(centavos(e.valor))}</span>
            ${d.souEu ? `</button>` : `</div>`}
          </li>`).join("")}
      </ul>
      ${d.souEu ? `<p class="suave dica">Toque numa entrada para editar ou apagar.</p>`
                : `<p class="suave dica">Só ${escapar(d.nome)} edita as próprias entradas.</p>`}
    </section>`;
}

// ---- Aba "Meu plano" ----

function mostrarPlano(raiz, ctx, d, recarregar) {
  const mes = nomeDoMes(d.mes);
  const plano = d.plano;
  const totalFixos = d.fixos.filter((f) => f.ativo).reduce((s, f) => s + centavos(f.valor), 0);

  if (!d.souEu) {
    raiz.innerHTML = `
      <section class="cartao">
        <h2>Plano de ${escapar(d.nome)}${plano ? ` (${nomeDoMes(plano.mes)})` : ""}</h2>
        ${plano ? `
          <dl class="resumo-plano">
            <dt>Renda</dt><dd>${formatarReais(centavos(plano.renda))}</dd>
            <dt>Gastos fixos</dt><dd>${formatarReais(totalFixos)}</dd>
            <dt>Para a caixinha</dt><dd>${formatarReais(promessaCentavos(plano))}</dd>
          </dl>` : `<p class="suave">${escapar(d.nome)} ainda não preencheu o plano.</p>`}
      </section>
      ${blocoFixos(d, false)}
      <p class="suave dica centro">Só ${escapar(d.nome)} muda o próprio plano.</p>`;
    return;
  }

  const tipo = plano?.promessa_tipo ?? "valor";
  raiz.innerHTML = `
    ${d.planoCopiado ? `<section class="cartao destaque"><p>Copiamos seu plano do mês anterior. Confira se a renda e a promessa de ${mes} continuam as mesmas e toque em <b>Salvar</b>.</p></section>` : ""}

    <form class="cartao" id="form-plano" novalidate>
      <h2>Plano de ${mes}</h2>
      <label>Renda do mês
        <input id="renda" inputmode="decimal" autocomplete="off" placeholder="0,00"
               value="${plano ? formatarNumero(centavos(plano.renda)) : ""}">
      </label>
      <p class="suave dica">Se sua renda varia, pode mudar durante o mês.</p>

      <fieldset class="promessa">
        <legend>Quanto prometo para a caixinha</legend>
        <div class="abas">
          <button type="button" class="opcao-frequencia" data-promessa="valor" aria-pressed="${tipo === "valor"}">Valor em R$</button>
          <button type="button" class="opcao-frequencia" data-promessa="percentual" aria-pressed="${tipo === "percentual"}">% da renda</button>
        </div>
        <label><span id="rotulo-promessa">${tipo === "valor" ? "Valor por mês" : "Porcentagem da renda"}</span>
          <input id="promessa" inputmode="decimal" autocomplete="off"
                 value="${plano ? (tipo === "valor" ? formatarNumero(centavos(plano.promessa_valor)) : String(Number(plano.promessa_valor)).replace(".", ",")) : ""}">
        </label>
        <p class="suave dica" id="promessa-em-reais"></p>
        <p class="aviso-meta" id="aviso-meta" hidden></p>
        <p class="suave dica">A promessa é escolha sua. Dá para mudar quando quiser.</p>
      </fieldset>

      <div class="resultado-plano" id="resultado-plano"></div>
      <button class="botao" id="salvar-plano" type="submit">Salvar</button>
      <p class="msg" id="msg-plano" role="status"></p>
    </form>

    ${blocoFixos(d, true)}

    <section class="cartao" id="dia-de-guardar">
      <h2>Dia de guardar</h2>
      <label>Dia do mês em que costumo guardar
        <select id="dia-deposito">
          <option value="">Não quero lembrete</option>
          ${Array.from({ length: 31 }, (_, i) => i + 1).map((n) =>
            `<option value="${n}" ${ctx.perfil.dia_deposito === n ? "selected" : ""}>Dia ${n}</option>`).join("")}
        </select>
      </label>
      <p class="suave dica">Nesse dia, às 10h, chega a notificação “Hoje é dia de guardar para o nosso amanhã”.
      Se o mês não tiver esse dia (29, 30 ou 31), ela chega no último dia do mês.</p>
      <p class="msg" id="msg-deposito" role="status"></p>
    </section>`;

  const $ = (id) => raiz.querySelector("#" + id);
  let tipoPromessa = tipo;
  avisoDaMeta($("aviso-meta"), ctx, d.mes);

  // Dia de guardar (seção 4.5): salva sozinho ao escolher.
  $("dia-deposito").onchange = async (ev) => {
    const dia = ev.target.value ? Number(ev.target.value) : null;
    mensagem($("msg-deposito"), "Salvando…");
    try {
      ctx.perfil = await salvarPreferencias(ctx.usuario.id, { dia_deposito: dia });
      mensagem($("msg-deposito"), dia ? `Combinado: lembrete todo dia ${dia}. ✓` : "Lembrete desligado.", "ok");
    } catch (e) {
      ev.target.value = ctx.perfil.dia_deposito ?? "";
      mensagem($("msg-deposito"), e.message, "erro");
    }
  };

  function lerFormulario() {
    const renda = lerReais($("renda").value);
    const promessa = tipoPromessa === "valor" ? lerReais($("promessa").value) : lerPorcentagem($("promessa").value);
    return { renda, promessa };
  }

  function atualizarResultado() {
    const { renda, promessa } = lerFormulario();
    const promessaCent = promessa === null || renda === null ? null
      : tipoPromessa === "valor" ? promessa : Math.round((renda * promessa) / 100);
    $("promessa-em-reais").textContent = tipoPromessa === "percentual" && promessaCent !== null
      ? `= ${formatarReais(promessaCent)} por mês` : "";
    $("resultado-plano").innerHTML = renda === null || promessaCent === null ? "" : `
      <dl>
        <dt>Renda</dt><dd>${formatarReais(renda)}</dd>
        <dt>Gastos fixos</dt><dd>− ${formatarReais(totalFixos)}</dd>
        <dt>Para a caixinha</dt><dd>− ${formatarReais(promessaCent)}</dd>
        <dt><b>Para gastar no mês</b></dt><dd><b>${formatarReais(renda - totalFixos - promessaCent)}</b></dd>
      </dl>`;
  }

  raiz.querySelector(".promessa .abas").onclick = (ev) => {
    const b = ev.target.closest("[data-promessa]");
    if (!b || b.dataset.promessa === tipoPromessa) return;
    tipoPromessa = b.dataset.promessa;
    for (const x of raiz.querySelectorAll("[data-promessa]")) x.setAttribute("aria-pressed", String(x === b));
    $("rotulo-promessa").textContent = tipoPromessa === "valor" ? "Valor por mês" : "Porcentagem da renda";
    $("promessa").value = "";
    $("promessa").placeholder = tipoPromessa === "valor" ? "0,00" : "Ex.: 20";
    $("promessa").focus();
    atualizarResultado();
  };
  $("renda").oninput = $("promessa").oninput = () => { mensagem($("msg-plano"), ""); atualizarResultado(); };
  // Ao sair do campo, mostra o valor no formato brasileiro.
  $("renda").onblur = () => { const v = lerReais($("renda").value); if (v !== null) $("renda").value = formatarNumero(v); };
  $("promessa").onblur = () => {
    if (tipoPromessa !== "valor") return;
    const v = lerReais($("promessa").value);
    if (v !== null) $("promessa").value = formatarNumero(v);
  };
  atualizarResultado();

  $("form-plano").onsubmit = (ev) => {
    ev.preventDefault();
    const { renda, promessa } = lerFormulario();
    if (renda === null) return mensagem($("msg-plano"), "Digite a renda do mês (ex.: 3.500,00).", "erro");
    if (promessa === null) {
      return mensagem($("msg-plano"), tipoPromessa === "valor"
        ? "Digite quanto vai guardar por mês (pode ser 0)."
        : "Digite uma porcentagem de 0 a 100.", "erro");
    }
    comBotaoOcupado($("salvar-plano"), "Salvando…", async () => {
      try {
        await salvarPlano(d.mes, {
          renda: reais(renda),
          promessa_tipo: tipoPromessa,
          promessa_valor: tipoPromessa === "valor" ? reais(promessa) : promessa,
        });
        aviso("Plano salvo ✓");
        recarregar();
      } catch (e) {
        mensagem($("msg-plano"), e.message, "erro");
      }
    });
  };

  ligarFixos(raiz, d.fixos, recarregar);
}

/**
 * Seção 5.4: quem preenche a promessa primeiro deixa para o outro o aviso
 * "Faltam R$ X para a meta do mês" (só o valor em reais, nunca porcentagem).
 * Aparece quando há meta mensal e o par já tem plano. Se falhar, fica escondido.
 */
async function avisoDaMeta(caixa, ctx, mes) {
  if (!ctx.parceiro) return;
  try {
    const [caixinha, planoPar] = await Promise.all([carregarCaixinha(), carregarPlanoAte(ctx.parceiro.id, mes)]);
    const meta = caixinha ? metaDoMes(caixinha.metas, mes) : null;
    if (meta === null || !planoPar) return;
    const falta = meta - promessaCentavos(planoPar);
    if (falta <= 0) return;
    caixa.textContent = `Faltam ${formatarReais(falta)} para a meta do mês.`;
    caixa.hidden = false;
  } catch {
    // Só um aviso: sem ele, o plano continua funcionando.
  }
}

// ---- Gastos fixos ----

function blocoFixos(d, editavel) {
  const ativos = d.fixos.filter((f) => f.ativo);
  const total = ativos.reduce((s, f) => s + centavos(f.valor), 0);
  return `
    <section class="cartao" id="fixos">
      <h2>Gastos fixos</h2>
      <p class="suave">${d.fixos.length ? `Todo mês: ${formatarReais(total)}` : editavel
        ? "Contas que se repetem todo mês: aluguel, celular, internet…" : "Nenhum gasto fixo."}</p>
      ${d.fixos.length ? `
        <ul class="lista-fixos">
          ${d.fixos.map((f) => `
            <li class="${f.ativo ? "" : "pausado"}" data-fixo="${f.id}">
              <span class="fixo-nome">${escapar(f.nome)}${f.ativo ? "" : ` <span class="etiqueta">pausado</span>`}</span>
              <span class="fixo-valor">${formatarReais(centavos(f.valor))}</span>
              ${editavel ? `
                <span class="fixo-acoes">
                  <button type="button" class="link-botao" data-acao="editar">Editar</button>
                  <button type="button" class="link-botao" data-acao="pausar">${f.ativo ? "Pausar" : "Ativar"}</button>
                  <button type="button" class="link-botao" data-acao="apagar">Apagar</button>
                </span>` : ""}
            </li>`).join("")}
        </ul>` : ""}
      ${editavel ? `
        <form id="form-fixo" class="form-fixo" novalidate>
          <input type="hidden" id="fixo-id">
          <label>Nome <input id="fixo-nome" maxlength="60" placeholder="Ex.: Aluguel"></label>
          <label>Valor <input id="fixo-valor" inputmode="decimal" autocomplete="off" placeholder="0,00"></label>
          <div class="linha-botoes">
            <button type="button" class="botao secundario" id="cancelar-fixo" hidden>Cancelar</button>
            <button type="submit" class="botao" id="salvar-fixo">Adicionar</button>
          </div>
          <p class="msg" id="msg-fixo" role="status"></p>
        </form>` : ""}
    </section>`;
}

function ligarFixos(raiz, lista, recarregar) {
  const $ = (id) => raiz.querySelector("#" + id);
  const fixos = new Map(lista.map((f) => [f.id, f]));

  const limpar = () => {
    $("fixo-id").value = "";
    $("fixo-nome").value = "";
    $("fixo-valor").value = "";
    $("salvar-fixo").textContent = "Adicionar";
    $("cancelar-fixo").hidden = true;
  };
  $("cancelar-fixo").onclick = limpar;

  raiz.querySelector(".lista-fixos")?.addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-acao]");
    if (!b) return;
    const fixo = fixos.get(b.closest("[data-fixo]").dataset.fixo);
    const { id, nome, ativo } = fixo;
    const valor = centavos(fixo.valor);
    try {
      if (b.dataset.acao === "editar") {
        $("fixo-id").value = id;
        $("fixo-nome").value = nome;
        $("fixo-valor").value = formatarNumero(valor);
        $("salvar-fixo").textContent = "Salvar alteração";
        $("cancelar-fixo").hidden = false;
        $("fixo-nome").focus();
        return;
      }
      if (b.dataset.acao === "pausar") {
        await salvarFixo({ id, nome, valor: reais(valor), ativo: !ativo });
        aviso(ativo ? `“${nome}” pausado: não entra na conta deste mês` : `“${nome}” ativo de novo`);
      }
      if (b.dataset.acao === "apagar") {
        if (!(await confirmar({ titulo: `Apagar o gasto fixo “${nome}”?`, botao: "Apagar", perigo: true }))) return;
        await apagarFixo(id);
        aviso("Gasto fixo apagado");
      }
      recarregar();
    } catch (e) {
      aviso(e.message, "erro");
    }
  });

  $("form-fixo").onsubmit = (ev) => {
    ev.preventDefault();
    const nome = $("fixo-nome").value.trim();
    const valor = lerReais($("fixo-valor").value);
    if (!nome) return mensagem($("msg-fixo"), "Dê um nome ao gasto fixo.", "erro");
    if (valor === null) return mensagem($("msg-fixo"), "Digite o valor (ex.: 1.200,00).", "erro");
    const id = $("fixo-id").value || null;
    const ativo = id ? fixos.get(id)?.ativo ?? true : true;
    comBotaoOcupado($("salvar-fixo"), "Salvando…", async () => {
      try {
        await salvarFixo({ id, nome, valor: reais(valor), ativo });
        aviso(id ? "Gasto fixo atualizado ✓" : "Gasto fixo adicionado ✓");
        recarregar();
      } catch (e) {
        mensagem($("msg-fixo"), e.message, "erro");
      }
    });
  };
}
