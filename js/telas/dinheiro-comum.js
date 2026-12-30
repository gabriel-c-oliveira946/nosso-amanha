// Partes usadas pelas telas Hoje e Dinheiro: carregar plano, fixos, gastos e
// entradas extras do mês, o cartão "Posso gastar" (seção 4.2) e a janela do
// "+ Gasto" (que também serve para a "+ Entrada", Etapa 4.2).
import {
  garantirMeuPlano, carregarPlanoAte, carregarFixos, carregarGastos, salvarGasto, apagarGasto,
  carregarEntradas, salvarEntrada, apagarEntrada, carregarGuardado,
} from "../supabase.js";
import { hojeNoFuso, primeiroDoMes, ultimoDoMes, somarDias } from "../habitos-calculo.js";
import {
  possoGastar, formatarReais, aplicarTecla, reais, centavos, nomeDoMes,
} from "../dinheiro-calculo.js";
import { escapar, mensagem, comBotaoOcupado, aviso, confirmar } from "../util.js";
import { nomeDe, fusoDe } from "./habitos-comum.js";

export const CATEGORIAS = ["Mercado", "Comida fora", "Transporte", "Casa", "Saúde", "Lazer", "Compras", "Outros"];

/**
 * Dados do mês atual (no fuso da pessoa): { usuarioId, souEu, nome, hoje,
 * mes, plano, planoCopiado, fixos, gastos, entradas, depositos, resumo }.
 * depositos: o que a pessoa guardou na caixinha no mês (Etapa 5).
 * Para mim, se o plano do mês não existe, ele é copiado do mês anterior.
 * Para o par (só leitura), usa o plano mais recente sem copiar.
 */
export async function carregarFinancas(ctx, usuarioId) {
  const souEu = usuarioId === ctx.usuario.id;
  const hoje = hojeNoFuso(fusoDe(ctx, usuarioId));
  const mes = primeiroDoMes(hoje);
  const [plano, fixos, gastos, entradas, depositos] = await Promise.all([
    souEu ? garantirMeuPlano(usuarioId, mes) : carregarPlanoAte(usuarioId, mes),
    carregarFixos(usuarioId),
    carregarGastos(usuarioId, mes, ultimoDoMes(mes)),
    carregarEntradas(usuarioId, mes, ultimoDoMes(mes)),
    carregarGuardado(usuarioId, mes, ultimoDoMes(mes)),
  ]);
  return {
    usuarioId, souEu, nome: nomeDe(ctx, usuarioId), hoje, mes, plano, fixos, gastos, entradas, depositos,
    // Copiado e ainda não conferido (meu), ou do mês anterior (do par).
    planoCopiado: Boolean(plano) && (plano.conferido === false || plano.mes !== mes),
    resumo: possoGastar({ plano, fixos, gastos, entradas, depositos, hoje }),
  };
}

const ddmm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Cartão "Posso gastar": verde, amarelo ou vermelho (seção 4.2). */
export function cartaoPossoGastar(d) {
  const titulo = d.souEu ? "Posso gastar" : `${escapar(d.nome)} pode gastar`;
  if (!d.resumo) {
    return `
      <section class="cartao posso-gastar sem-plano">
        <h2>${titulo}</h2>
        ${d.souEu
          ? `<p class="suave">Para saber quanto ainda dá para gastar no mês, preencha seu plano: renda, gastos fixos e quanto vai guardar.</p>
             <a class="botao secundario" href="#/dinheiro/plano">Preencher meu plano</a>`
          : `<p class="suave">${escapar(d.nome)} ainda não preencheu o plano.</p>`}
      </section>`;
  }
  const r = d.resumo;
  const mes = nomeDoMes(d.mes);
  const fim = ddmm(ultimoDoMes(d.mes));
  const linhaPorDia = r.posso > 0
    ? `${formatarReais(r.porDia)} por dia até ${fim} · ${r.diasQueFaltam === 1 ? "último dia" : `${r.diasQueFaltam} dias`}`
    : r.posso === 0
      ? `O que estava planejado para ${mes} já foi usado.`
      : d.souEu
        ? `Passou ${formatarReais(-r.posso)} do planejado em ${mes}. Tudo bem: dá para ajustar o plano ou segurar um pouco até o fim do mês.`
        : `Passou ${formatarReais(-r.posso)} do planejado em ${mes}.`;
  return `
    <section class="cartao posso-gastar cor-${r.cor}">
      <h2>${titulo}</h2>
      <p class="valor-grande">${formatarReais(r.posso)}</p>
      <p class="por-dia">${linhaPorDia}</p>
      ${d.planoCopiado ? (d.souEu
        ? `<p class="aviso-plano">Copiamos seu plano do mês anterior. <a href="#/dinheiro/plano">Confira seu plano de ${mes}</a></p>`
        : `<p class="aviso-plano">Usando o plano do mês anterior de ${escapar(d.nome)}.</p>`) : ""}
      <details class="conta">
        <summary>Como chegamos nesse valor</summary>
        <dl>
          <dt>Renda de ${mes}</dt><dd>${formatarReais(r.renda)}</dd>
          ${r.extras ? `<dt>Entradas extras</dt><dd class="positivo">+ ${formatarReais(r.extras)}</dd>` : ""}
          <dt>Gastos fixos</dt><dd>− ${formatarReais(r.fixos)}</dd>
          <dt>Para a caixinha</dt><dd>− ${formatarReais(r.promessa)}</dd>
          <dt>Gastos anotados no mês</dt><dd>− ${formatarReais(r.gasto)}</dd>
          ${r.alemDaPromessa ? `<dt>Guardado além da promessa</dt><dd>− ${formatarReais(r.alemDaPromessa)}</dd>` : ""}
          <dt><b>Ainda dá para gastar</b></dt><dd><b>${formatarReais(r.posso)}</b></dd>
        </dl>
      </details>
    </section>`;
}

// ---- Janela do "+ Gasto" ----

const TECLAS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "apagar"];

/** Janela da "+ Entrada": a mesma do gasto, sem categoria (Etapa 4.2). */
export function abrirDialogoEntrada(ctx, { entrada = null, aoSalvar = () => {} } = {}) {
  return abrirDialogoGasto(ctx, { gasto: entrada, aoSalvar, ehEntrada: true });
}

/**
 * Abre a janela para anotar (gasto nulo) ou editar um gasto meu.
 * aoSalvar() é chamado depois de salvar ou apagar.
 * ehEntrada: é uma entrada extra (sem categoria nem "Salvar e anotar outro").
 */
export function abrirDialogoGasto(ctx, { gasto = null, aoSalvar = () => {}, ehEntrada = false } = {}) {
  const salvarItem = ehEntrada ? salvarEntrada : salvarGasto;
  const apagarItem = ehEntrada ? apagarEntrada : apagarGasto;
  const hoje = hojeNoFuso(ctx.perfil.fuso_horario);
  const ontem = somarDias(hoje, -1);
  let valor = gasto ? centavos(gasto.valor) : 0;
  let categoria = gasto?.categoria ?? null;
  let data = gasto?.data ?? hoje;
  const tipoData = data === hoje ? "hoje" : data === ontem ? "ontem" : "outro";

  document.getElementById("dialogo-gasto")?.remove();
  const dialogo = document.createElement("dialog");
  dialogo.id = "dialogo-gasto";
  dialogo.className = "dialogo dialogo-gasto" + (ehEntrada ? " dialogo-entrada" : "");
  dialogo.innerHTML = `
    <form method="dialog" novalidate>
      <h2>${ehEntrada ? (gasto ? "Editar entrada" : "Nova entrada") : (gasto ? "Editar gasto" : "Novo gasto")}</h2>
      ${ehEntrada && !gasto ? `<p class="suave dica">Dinheiro que entrou além da renda: freela, presente, venda ou a sobra do mês passado que você quer usar.</p>` : ""}
      <output class="visor" id="visor" aria-live="polite">${formatarReais(valor)}</output>
      <div class="teclado" role="group" aria-label="Teclado numérico">
        ${TECLAS.map((t) => `<button type="button" class="tecla" data-tecla="${t}" ${t === "apagar" ? 'aria-label="Apagar"' : ""}>${t === "apagar" ? "⌫" : t}</button>`).join("")}
      </div>

      ${ehEntrada ? "" : `
        <p class="rotulo">Categoria <span class="suave">(opcional)</span></p>
        <div class="chips" id="categorias">
          ${CATEGORIAS.map((c) => `<button type="button" class="chip" data-categoria="${escapar(c)}" aria-pressed="${c === categoria}">${escapar(c)}</button>`).join("")}
        </div>`}
      <label>Descrição <span class="suave">(opcional)</span>
        <input id="descricao-gasto" maxlength="100" placeholder="${ehEntrada ? "Ex.: freela, presente, sobra de novembro" : "Ex.: pão e leite"}" value="${escapar(gasto?.descricao ?? "")}">
      </label>

      <p class="rotulo">Quando</p>
      <div class="chips" id="datas">
        <button type="button" class="chip" data-quando="hoje" aria-pressed="${tipoData === "hoje"}">Hoje</button>
        <button type="button" class="chip" data-quando="ontem" aria-pressed="${tipoData === "ontem"}">Ontem</button>
        <button type="button" class="chip" data-quando="outro" aria-pressed="${tipoData === "outro"}">Outro dia</button>
      </div>
      <input type="date" id="data-gasto" value="${data}" max="${hoje}" ${tipoData === "outro" ? "" : "hidden"}>

      <p class="msg" id="msg-gasto" role="status"></p>
      ${gasto || ehEntrada ? `
        <div class="linha-botoes">
          <button type="button" class="botao secundario" id="cancelar-gasto">Cancelar</button>
          <button type="submit" class="botao" id="salvar-gasto">Salvar</button>
        </div>
        ${gasto ? `<button type="button" class="link-botao apagar" id="apagar-gasto">Apagar ${ehEntrada ? "esta entrada" : "este gasto"}</button>` : ""}` : `
        <div class="linha-botoes">
          <button type="button" class="botao secundario" id="salvar-outro">Salvar e anotar outro</button>
          <button type="submit" class="botao" id="salvar-gasto">Salvar</button>
        </div>
        <button type="button" class="link-botao cancelar" id="cancelar-gasto">Cancelar</button>`}
    </form>`;
  document.body.append(dialogo);
  const $ = (id) => dialogo.querySelector("#" + id);

  const atualizarVisor = () => {
    $("visor").textContent = formatarReais(valor);
    $("visor").classList.toggle("zerado", valor === 0);
  };
  atualizarVisor();
  const tecla = (t) => { valor = aplicarTecla(valor, t); atualizarVisor(); mensagem($("msg-gasto"), ""); };

  dialogo.querySelector(".teclado").onclick = (ev) => {
    const b = ev.target.closest("[data-tecla]");
    if (b) tecla(b.dataset.tecla);
  };
  // Teclado do computador também funciona (fora do campo de descrição).
  dialogo.addEventListener("keydown", (ev) => {
    if (ev.target.matches("input")) return;
    if (/^\d$/.test(ev.key)) { ev.preventDefault(); tecla(ev.key); }
    else if (ev.key === "Backspace") { ev.preventDefault(); tecla("apagar"); }
  });

  if ($("categorias")) $("categorias").onclick = (ev) => {
    const b = ev.target.closest("[data-categoria]");
    if (!b) return;
    categoria = categoria === b.dataset.categoria ? null : b.dataset.categoria;
    for (const c of $("categorias").children) c.setAttribute("aria-pressed", String(c.dataset.categoria === categoria));
  };

  $("datas").onclick = (ev) => {
    const b = ev.target.closest("[data-quando]");
    if (!b) return;
    for (const c of $("datas").children) c.setAttribute("aria-pressed", String(c === b));
    $("data-gasto").hidden = b.dataset.quando !== "outro";
    data = b.dataset.quando === "hoje" ? hoje : b.dataset.quando === "ontem" ? ontem : $("data-gasto").value || hoje;
  };
  $("data-gasto").onchange = () => { data = $("data-gasto").value || hoje; };

  const fechar = () => { dialogo.close(); dialogo.remove(); };
  $("cancelar-gasto").onclick = fechar;
  dialogo.addEventListener("cancel", () => setTimeout(() => dialogo.remove(), 0));

  // "Salvar e anotar outro" (seção 4.2): limpa valor, categoria e descrição,
  // mantém a data escolhida e deixa a janela aberta para o próximo.
  let anotados = 0;
  const salvar = (outro) => {
    if (valor <= 0) return mensagem($("msg-gasto"), `Digite o valor ${ehEntrada ? "da entrada" : "do gasto"}.`, "erro");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return mensagem($("msg-gasto"), `Escolha a data ${ehEntrada ? "da entrada" : "do gasto"}.`, "erro");
    const botao = outro ? $("salvar-outro") : $("salvar-gasto");
    comBotaoOcupado(botao, "Salvando…", async () => {
      try {
        const descricao = $("descricao-gasto").value.trim();
        await salvarItem(ehEntrada
          ? { id: gasto?.id, valor: reais(valor), descricao, data }
          : { id: gasto?.id, valor: reais(valor), categoria, descricao, data });
        aoSalvar();
        if (outro) {
          anotados++;
          mensagem($("msg-gasto"), `Anotado: ${formatarReais(valor)} ✓ ${anotados > 1 ? `(${anotados} até agora) ` : ""}Pode digitar o próximo.`, "ok");
          valor = 0;
          atualizarVisor();
          categoria = null;
          for (const c of $("categorias").children) c.setAttribute("aria-pressed", "false");
          $("descricao-gasto").value = "";
          return;
        }
        fechar();
        aviso(ehEntrada
          ? (gasto ? "Entrada atualizada ✓" : `Entrada anotada: ${formatarReais(valor)} ✓`)
          : (gasto ? "Gasto atualizado ✓" : `Anotado: ${formatarReais(valor)} ✓`));
      } catch (e) {
        mensagem($("msg-gasto"), e.message, "erro");
      }
    });
  };
  dialogo.querySelector("form").onsubmit = (ev) => { ev.preventDefault(); salvar(false); };
  if ($("salvar-outro")) $("salvar-outro").onclick = () => salvar(true);

  if (gasto) {
    $("apagar-gasto").onclick = async () => {
      if (!(await confirmar({
        titulo: `Apagar ${ehEntrada ? "a entrada" : "o gasto"} de ${formatarReais(centavos(gasto.valor))}?`, botao: "Apagar", perigo: true,
      }))) return;
      comBotaoOcupado($("apagar-gasto"), "Apagando…", async () => {
        try {
          await apagarItem(gasto.id);
          fechar();
          aviso(ehEntrada ? "Entrada apagada" : "Gasto apagado");
          aoSalvar();
        } catch (e) {
          mensagem($("msg-gasto"), e.message, "erro");
        }
      });
    };
  }

  dialogo.showModal();
  return dialogo;
}
