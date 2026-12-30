// Aba "Caixinha" da tela Dinheiro (seção 4.5, Etapa 5a): "Juntos guardamos",
// barra de progresso, "Ver detalhes" (quanto cada um guardou, sem ranking),
// bloco "Este mês" com as promessas x meta mensal e "Sugerir divisão"
// (seção 5.4), histórico mês a mês (seção 5.2), movimentos e os botões
// "Guardar", "Retirar" e "Atualizar saldo".
// Etapa 5b: a jornada da meta e os marcos com mensagem secreta (jornada.js),
// a comemoração do marco atingido e o resumo da caixinha na tela Hoje.
import {
  carregarCaixinha, salvarCaixinha, carregarMovimentos, salvarMovimento, apagarMovimento,
  carregarPlanoAte, carregarFixos, verMarcos, enviarAvisosAgora,
} from "../supabase.js";
import { hojeNoFuso, primeiroDoMes, somarDias } from "../habitos-calculo.js";
import {
  formatarReais, formatarNumero, lerReais, reais, centavos, aplicarTecla, promessaCentavos, nomeDoMes,
} from "../dinheiro-calculo.js";
import {
  saldo, saldoPorPessoa, metaDoMes, progresso, historico, compararPromessas, sugerirDivisao,
  guardadoNoMes, inicioDoHistorico, valorAlto,
} from "../caixinha-calculo.js";
import { escapar, mensagem, comBotaoOcupado, aviso, confirmar } from "../util.js";
import { nomeDe } from "./habitos-comum.js";
import {
  blocoJornada, ligarJornada, prepararMarcos, comemorarMarcosNovos, textoProximoMarco, mensagemNovaDoPar,
} from "./jornada.js";
import { proximoMarco } from "../jornada-calculo.js";

const ddmm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const dataLonga = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const mesEAno = (iso) => { const n = nomeDoMes(iso); return `${n[0].toUpperCase()}${n.slice(1)} de ${iso.slice(0, 4)}`; };
const MOVIMENTOS_VISIVEIS = 5;

export async function mostrarCaixinha(raiz, ctx) {
  const recarregar = () => mostrarCaixinha(raiz, ctx);
  raiz.innerHTML = `<p class="suave">Carregando…</p>`;
  const eu = ctx.usuario.id;
  const par = ctx.parceiro;
  const hoje = hojeNoFuso(ctx.perfil.fuso_horario);
  const mes = primeiroDoMes(hoje);

  let caixinha, movimentos, planos, fixos, marcos;
  try {
    caixinha = await carregarCaixinha();
    if (!caixinha) return mostrarFormulario(raiz, ctx, { caixinha: null, aoSalvar: recarregar });
    const pessoas = [eu, ...(par ? [par.id] : [])];
    [movimentos, marcos, planos, fixos] = await Promise.all([
      carregarMovimentos(caixinha.id),
      verMarcos(caixinha.id).then(prepararMarcos),
      Promise.all(pessoas.map((id) => carregarPlanoAte(id, mes))),
      Promise.all(pessoas.map((id) => carregarFixos(id))),
    ]);
  } catch (e) {
    raiz.innerHTML = `<p class="msg erro">${escapar(e.message)}</p>`;
    return;
  }

  const total = saldo(movimentos);
  const meta = centavos(caixinha.meta_total);
  const porPessoa = saldoPorPessoa(movimentos, [eu, ...(par ? [par.id] : [])]);
  const metaMes = metaDoMes(caixinha.metas, mes);
  const hist = historico({ caixinha, metas: caixinha.metas, movimentos, hoje });
  const guardadoEsteMes = guardadoNoMes(movimentos, hoje);
  const pct = progresso(total, meta);

  raiz.innerHTML = `
    <section class="cartao caixinha-total">
      <p class="rotulo-total">${par ? "Juntos guardamos" : "Na caixinha"}</p>
      <p class="valor-grande" id="total-caixinha">${formatarReais(total)}</p>
      <div class="barra-meta" role="progressbar" aria-label="Progresso da meta" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.floor(pct)}">
        <i style="width:${pct}%"></i>
      </div>
      <p class="suave">${Math.floor(pct)}% de ${formatarReais(meta)}${caixinha.prazo ? ` · até ${dataLonga(caixinha.prazo)}` : ""}</p>
      <p class="falta-meta">${total >= meta ? "Vocês chegaram na meta! 🎉" : `Faltam ${formatarReais(meta - total)}`}</p>
      ${par ? `
        <details class="conta" id="ver-detalhes">
          <summary>Ver detalhes</summary>
          <dl>
            ${[eu, par.id].map((id) => `<dt>${escapar(nomeDe(ctx, id))}</dt><dd>${formatarReais(porPessoa.get(id))}</dd>`).join("")}
          </dl>
          <p class="suave dica">Cada valor conta. Tudo isso é de vocês dois. 💛</p>
        </details>` : ""}
    </section>

    <div class="botoes-caixinha">
      <button class="botao" id="guardar">Guardar</button>
      <button class="botao secundario" id="retirar">Retirar</button>
    </div>
    <button class="botao secundario botao-saldo" id="atualizar-saldo">Atualizar saldo</button>

    ${blocoJornada(ctx, { caixinha, marcos, total })}

    ${blocoEsteMes(ctx, { mes, metaMes, planos, guardadoNoMes: guardadoEsteMes })}
    ${blocoHistorico(hist, inicioDoHistorico(caixinha))}
    ${blocoMovimentos(ctx, movimentos)}

    <div id="metas-caixinha">
      <button class="botao secundario" id="editar-metas">Editar meta</button>
    </div>`;

  const $ = (id) => raiz.querySelector("#" + id);
  // Se um movimento fizer a caixinha chegar a um marco, o banco já põe o aviso
  // na fila: pede para enviar agora, sem esperar o minuto do cron.
  const depoisDoMovimento = () => { if (proximoMarco(marcos)) enviarAvisosAgora(); recarregar(); };
  const abrirDialogo = (modo, movimento = null) => abrirDialogoMovimento(ctx, {
    modo, caixinha, movimento, total, meuSaldo: porPessoa.get(eu) ?? 0, metaMes, aoSalvar: depoisDoMovimento,
  });
  $("guardar").onclick = () => abrirDialogo("deposito");
  $("retirar").onclick = () => abrirDialogo("retirada");
  $("atualizar-saldo").onclick = () => abrirDialogo("saldo");
  ligarJornada($("jornada"), ctx, { caixinha, marcos, total, aoMudar: recarregar });
  comemorarMarcosNovos(ctx, marcos);
  $("editar-metas").onclick = () => mostrarFormulario($("metas-caixinha"), ctx, { caixinha, metaMes, aoSalvar: recarregar, aoCancelar: recarregar });

  raiz.querySelector(".lista-movimentos")?.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-movimento]");
    if (b) abrirDialogo("editar", movimentos.find((m) => m.id === b.dataset.movimento));
  });
  $("ver-todos")?.addEventListener("click", () => {
    for (const li of raiz.querySelectorAll(".lista-movimentos li[hidden]")) li.hidden = false;
    $("ver-todos").remove();
  });

  // "Sugerir divisão" (seção 5.4): só mostra os valores; cada um decide.
  $("sugerir")?.addEventListener("click", () => {
    const livres = planos.map((p, i) => p && centavos(p.renda) - fixos[i].filter((f) => f.ativo).reduce((s, f) => s + centavos(f.valor), 0));
    const caixa = $("sugestao");
    if (planos.some((p) => !p)) {
      caixa.innerHTML = `<p class="suave">Para sugerir, os dois precisam preencher o Meu plano.</p>`;
      return;
    }
    const sugestao = sugerirDivisao(metaMes, livres[0], livres[1]);
    caixa.innerHTML = sugestao ? `
      <p>Na proporção da renda livre de cada um (renda − gastos fixos):</p>
      <dl class="resumo-plano">
        <dt>${escapar(nomeDe(ctx, eu))}</dt><dd>${formatarReais(sugestao[0])}</dd>
        <dt>${escapar(nomeDe(ctx, par.id))}</dt><dd>${formatarReais(sugestao[1])}</dd>
      </dl>
      <p class="suave dica">É só uma sugestão: cada um decide a própria promessa no <a href="#/dinheiro/plano">Meu plano</a>.</p>`
      : `<p class="suave">Para sugerir, os dois precisam ter renda maior que os gastos fixos no Meu plano.</p>`;
  });
}

// ---- Bloco "Este mês" (seções 4.5 e 5.4) ----

function blocoEsteMes(ctx, { mes, metaMes, planos, guardadoNoMes }) {
  const eu = ctx.usuario.id;
  const par = ctx.parceiro;
  const ids = [eu, ...(par ? [par.id] : [])];
  const titulo = `<h2>Este mês <span class="suave">(${nomeDoMes(mes)})</span></h2>`;
  if (metaMes === null) {
    return `
      <section class="cartao" id="este-mes">
        ${titulo}
        <p class="suave">Vocês ainda não têm uma meta mensal. Dá para definir em “Editar meta”, lá embaixo.</p>
        <p>Guardado este mês: <b>${formatarReais(guardadoNoMes)}</b></p>
      </section>`;
  }
  const promessas = planos.map((p) => (p ? promessaCentavos(p) : 0));
  const comparacao = compararPromessas(metaMes, promessas);
  return `
    <section class="cartao" id="este-mes">
      ${titulo}
      <dl class="resumo-plano">
        <dt>Meta do casal</dt><dd>${formatarReais(metaMes)}</dd>
        ${ids.map((id, i) => `<dt>${id === eu ? "Sua promessa" : `Promessa de ${escapar(nomeDe(ctx, id))}`}</dt>
          <dd>${planos[i] ? formatarReais(promessas[i]) : `<span class="suave">sem plano</span>`}</dd>`).join("")}
        ${ids.length > 1 ? `<dt>Soma das promessas</dt><dd>${formatarReais(comparacao.soma)}</dd>` : ""}
      </dl>
      ${comparacao.noCaminho
        ? `<p class="no-caminho">Vocês estão no caminho 💛</p>`
        : `<p class="falta-promessas">Faltam ${formatarReais(comparacao.falta)} por mês para a meta.</p>
           ${par ? `<button type="button" class="botao secundario pequeno" id="sugerir">Sugerir divisão</button>
                    <div id="sugestao" class="sugestao" aria-live="polite"></div>` : ""}`}
      <p class="guardado-mes">Guardado este mês: <b>${formatarReais(guardadoNoMes)}</b> de ${formatarReais(metaMes)}</p>
    </section>`;
}

// ---- Histórico mês a mês (seção 5.2) ----

const SITUACAO = {
  acima: "acima do esperado",
  esperado: "no esperado",
  abaixo: "abaixo do esperado",
  andamento: "em andamento",
  sem_meta: "",
};

function blocoHistorico(hist, primeiroMes) {
  if (!hist.length) {
    return `
      <section class="cartao" id="historico">
        <h2>Mês a mês</h2>
        <p class="suave">Começa em ${mesEAno(primeiroMes).toLowerCase()}: a partir dele, vocês veem aqui a meta de cada mês e quanto guardaram.
        O mês em que a caixinha foi criada fica de fora.</p>
      </section>`;
  }
  const ultimo = hist.at(-1);
  const comDiferenca = [...hist].reverse().find((h) => h.diferenca !== null);
  return `
    <section class="cartao" id="historico">
      <h2>Mês a mês</h2>
      <ul class="lista-historico">
        ${[...hist].reverse().map((h) => `
          <li data-mes="${h.mes}">
            <span class="hist-mes">${mesEAno(h.mes)}</span>
            ${SITUACAO[h.situacao] ? `<span class="situacao ${h.situacao}">${SITUACAO[h.situacao]}</span>` : ""}
            <span class="hist-valores">Guardado ${formatarReais(h.guardado)}${h.meta !== null ? ` de ${formatarReais(h.meta)}` : ""}</span>
            ${h.rendimentos || h.retiradas ? `<span class="hist-extra suave">${[
              h.rendimentos ? `rendeu ${formatarReais(h.rendimentos)}` : "",
              h.retiradas ? `retirada de ${formatarReais(h.retiradas)}` : "",
            ].filter(Boolean).join(" · ")}</span>` : ""}
          </li>`).join("")}
      </ul>
      ${comDiferenca ? `<p class="suave dica">Somando todos os meses, vocês estão ${comDiferenca.diferenca >= 0
        ? `${formatarReais(comDiferenca.diferenca)} acima`
        : `${formatarReais(-comDiferenca.diferenca)} abaixo`} do esperado${ultimo.situacao === "andamento" ? " (contando a meta deste mês, que ainda não acabou)" : ""}.
        O saldo inicial e os rendimentos não entram nessa conta.</p>` : ""}
    </section>`;
}

// ---- Movimentos ----

const AJUSTE = "atualização de saldo";

/**
 * Texto do movimento: { titulo, detalhe }. Retirada sem tom de culpa
 * (seção 4.5); a diferença do "Atualizar saldo" aparece só como ajuste.
 */
export function descreverMovimento(m) {
  if (m.tipo === "retirada") {
    if (m.obs === AJUSTE) return { titulo: "Ajuste de saldo", detalhe: "o saldo no banco estava menor" };
    return { titulo: `Retirada${m.obs ? ` para ${m.obs}` : ""}`, detalhe: "Tudo bem, vocês estavam preparados para isso" };
  }
  if (m.tipo === "rendimento") return { titulo: "Rendimento", detalhe: m.obs ?? "" };
  if (m.inicial) return { titulo: "Saldo inicial", detalhe: m.obs ?? "" };
  return { titulo: m.obs || "Depósito", detalhe: "" };
}

function blocoMovimentos(ctx, movimentos) {
  const eu = ctx.usuario.id;
  return `
    <section class="cartao" id="movimentos">
      <h2>Movimentos</h2>
      ${movimentos.length ? `
        <ul class="lista-gastos lista-movimentos">
          ${movimentos.map((m, i) => {
            const meu = m.usuario_id === eu;
            const tag = meu ? `button type="button" data-movimento="${m.id}"` : "div";
            const { titulo, detalhe } = descreverMovimento(m);
            return `
            <li ${i >= MOVIMENTOS_VISIVEIS ? "hidden" : ""}>
              <${tag} class="gasto movimento ${m.tipo}">
                <span class="gasto-data">${ddmm(m.data)}</span>
                <span class="gasto-texto">
                  <span>${escapar(titulo)}</span>
                  <span class="suave">${escapar([detalhe, nomeDe(ctx, m.usuario_id)].filter(Boolean).join(" · "))}</span>
                </span>
                <span class="gasto-valor">${m.tipo === "retirada" ? "− " : "+ "}${formatarReais(centavos(m.valor))}</span>
              </${meu ? "button" : "div"}>
            </li>`;
          }).join("")}
        </ul>
        ${movimentos.length > MOVIMENTOS_VISIVEIS ? `<button type="button" class="link-botao" id="ver-todos">Ver todos (${movimentos.length})</button>` : ""}
        <p class="suave dica">Toque num movimento seu para editar ou apagar.</p>`
      : `<p class="suave">Nenhum movimento ainda. Use “Guardar” quando colocar dinheiro na caixinha.</p>`}
    </section>`;
}

// ---- Criar ou editar a caixinha (metas) ----

function mostrarFormulario(caixa, ctx, { caixinha, metaMes = null, aoSalvar, aoCancelar = null }) {
  const criando = !caixinha;
  caixa.innerHTML = `
    <form class="cartao form-caixinha" id="form-caixinha" novalidate>
      <h2>${criando ? "Criar a caixinha de vocês" : "Editar meta"}</h2>
      ${criando ? `<p class="suave">Escolham a meta total, um prazo (se quiserem) e quanto querem guardar por mês, juntos.</p>` : ""}
      <label>Nome
        <input id="cx-nome" maxlength="60" placeholder="Nossa caixinha" value="${escapar(caixinha?.nome ?? "")}">
      </label>
      <label>Meta total
        <input id="cx-meta" inputmode="decimal" autocomplete="off" placeholder="Ex.: 30.000,00"
               value="${caixinha ? formatarNumero(centavos(caixinha.meta_total)) : ""}">
      </label>
      <label>Prazo <span class="suave">(opcional)</span>
        <input id="cx-prazo" type="date" value="${caixinha?.prazo ?? ""}">
      </label>
      <label>Meta mensal do casal <span class="suave">(opcional)</span>
        <input id="cx-mensal" inputmode="decimal" autocomplete="off" placeholder="Ex.: 1.250,00"
               value="${metaMes !== null ? formatarNumero(metaMes) : ""}">
      </label>
      <p class="suave dica">É a soma do que vocês dois querem guardar por mês. Cada um escolhe a própria promessa no Meu plano.
      ${criando ? "" : "Mudar a meta mensal vale a partir deste mês; os meses passados continuam como estavam."}</p>
      <div class="linha-botoes">
        ${aoCancelar ? `<button type="button" class="botao secundario" id="cx-cancelar">Cancelar</button>` : ""}
        <button type="submit" class="botao" id="cx-salvar">${criando ? "Criar caixinha" : "Salvar"}</button>
      </div>
      <p class="msg" id="msg-caixinha" role="status"></p>
    </form>`;
  const $ = (id) => caixa.querySelector("#" + id);
  if (aoCancelar) $("cx-cancelar").onclick = aoCancelar;
  for (const id of ["cx-meta", "cx-mensal"]) {
    $(id).onblur = () => { const v = lerReais($(id).value); if (v !== null) $(id).value = formatarNumero(v); };
    $(id).oninput = () => mensagem($("msg-caixinha"), "");
  }
  $("form-caixinha").onsubmit = (ev) => {
    ev.preventDefault();
    const metaTotal = lerReais($("cx-meta").value);
    const textoMensal = $("cx-mensal").value.trim();
    const mensal = textoMensal ? lerReais(textoMensal) : null;
    if (!metaTotal) return mensagem($("msg-caixinha"), "Digite a meta total (ex.: 30.000,00).", "erro");
    if (textoMensal && !mensal) return mensagem($("msg-caixinha"), "Digite a meta mensal (ex.: 1.250,00) ou deixe em branco.", "erro");
    comBotaoOcupado($("cx-salvar"), "Salvando…", async () => {
      try {
        await salvarCaixinha({
          nome: $("cx-nome").value.trim(),
          meta_total: reais(metaTotal),
          prazo: $("cx-prazo").value || null,
          meta_mensal: mensal === null ? null : reais(mensal),
        });
        aviso(criando ? "Caixinha criada! 💛" : "Metas salvas ✓");
        aoSalvar();
      } catch (e) {
        mensagem($("msg-caixinha"), e.message, "erro");
      }
    });
  };
}

// ---- Janela de Guardar, Retirar, Atualizar saldo e editar movimento ----

const TECLAS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "apagar"];
const MOTIVOS = ["imprevisto", "conserto"];
const NOMES_TIPO = { deposito: "depósito", rendimento: "rendimento", retirada: "retirada" };

/**
 * modo: "deposito" (Guardar), "retirada" (Retirar), "saldo" (Atualizar saldo)
 * ou "editar" (um movimento meu). total = o que há na caixinha; meuSaldo = o
 * que o app conta como guardado por mim. metaMes = meta mensal do casal
 * (centavos ou null): acima do dobro dela, pede confirmação antes de guardar.
 */
export function abrirDialogoMovimento(ctx, { modo, caixinha, movimento = null, total, meuSaldo, metaMes = null, aoSalvar }) {
  const hoje = hojeNoFuso(ctx.perfil.fuso_horario);
  const ontem = somarDias(hoje, -1);
  const tipo = modo === "editar" ? movimento.tipo : modo;
  let valor = modo === "editar" ? centavos(movimento.valor) : 0;
  let data = movimento?.data ?? hoje;
  const tipoData = data === hoje ? "hoje" : data === ontem ? "ontem" : "outro";
  let motivo = tipo === "retirada" && MOTIVOS.includes(movimento?.obs) ? movimento.obs : null;
  const obsLivre = movimento && !(tipo === "retirada" && motivo) ? movimento.obs ?? "" : "";

  const titulo = {
    deposito: "Guardar na caixinha",
    retirada: "Retirar da caixinha",
    saldo: "Atualizar saldo",
    editar: movimento?.inicial ? "Editar saldo inicial" : `Editar ${NOMES_TIPO[tipo]}`,
  }[modo];

  document.getElementById("dialogo-caixinha")?.remove();
  const dialogo = document.createElement("dialog");
  dialogo.id = "dialogo-caixinha";
  dialogo.className = "dialogo dialogo-gasto dialogo-caixinha";
  dialogo.innerHTML = `
    <form method="dialog" novalidate>
      <h2>${titulo}</h2>
      ${modo === "retirada" ? `<p class="suave dica">Para imprevistos. Tudo bem usar: é para isso que vocês guardaram.</p>` : ""}
      ${modo === "saldo" ? `<p class="suave dica">Rendeu? Digite quanto você tem guardado hoje no banco (valor líquido)
        e o app anota a diferença. O app conta <b>${formatarReais(meuSaldo)}</b> guardados por você.</p>` : ""}
      <output class="visor" id="visor" aria-live="polite"></output>
      ${modo === "saldo" ? `<p class="diferenca-saldo" id="diferenca" aria-live="polite"></p>` : ""}
      <div class="teclado" role="group" aria-label="Teclado numérico">
        ${TECLAS.map((t) => `<button type="button" class="tecla" data-tecla="${t}" ${t === "apagar" ? 'aria-label="Apagar"' : ""}>${t === "apagar" ? "⌫" : t}</button>`).join("")}
      </div>

      ${tipo === "retirada" ? `
        <p class="rotulo">Motivo <span class="suave">(opcional)</span></p>
        <div class="chips" id="motivos">
          ${MOTIVOS.map((m) => `<button type="button" class="chip" data-motivo="${m}" aria-pressed="${m === motivo}">${m[0].toUpperCase() + m.slice(1)}</button>`).join("")}
        </div>
        <label>Outro motivo <input id="obs-movimento" maxlength="100" placeholder="Ex.: dentista" value="${escapar(obsLivre)}"></label>`
      : modo !== "saldo" ? `
        <label>Observação <span class="suave">(opcional)</span>
          <input id="obs-movimento" maxlength="100" placeholder="${tipo === "deposito" ? "Ex.: salário de dezembro" : ""}" value="${escapar(obsLivre)}">
        </label>` : ""}

      ${modo !== "saldo" ? `
        <p class="rotulo">Quando</p>
        <div class="chips" id="datas">
          <button type="button" class="chip" data-quando="hoje" aria-pressed="${tipoData === "hoje"}">Hoje</button>
          <button type="button" class="chip" data-quando="ontem" aria-pressed="${tipoData === "ontem"}">Ontem</button>
          <button type="button" class="chip" data-quando="outro" aria-pressed="${tipoData === "outro"}">Outro dia</button>
        </div>
        <input type="date" id="data-movimento" value="${data}" max="${hoje}" ${tipoData === "outro" ? "" : "hidden"}>` : ""}

      <p class="msg" id="msg-movimento" role="status"></p>
      <div class="linha-botoes">
        <button type="button" class="botao secundario" id="cancelar-movimento">Cancelar</button>
        <button type="submit" class="botao" id="salvar-movimento">${{ deposito: "Guardar", retirada: "Retirar", saldo: "Atualizar", editar: "Salvar" }[modo]}</button>
      </div>
      ${modo === "editar" ? `<button type="button" class="link-botao apagar" id="apagar-movimento">Apagar</button>` : ""}
    </form>`;
  document.body.append(dialogo);
  const $ = (id) => dialogo.querySelector("#" + id);

  const atualizarVisor = () => {
    $("visor").textContent = formatarReais(valor);
    $("visor").classList.toggle("zerado", valor === 0);
    if (modo === "saldo") {
      const dif = valor - meuSaldo;
      $("diferenca").textContent = dif > 0 ? `+ ${formatarReais(dif)} · vai entrar como rendimento`
        : dif < 0 ? `− ${formatarReais(-dif)} · vai entrar como retirada`
          : "Igual ao que o app conta.";
      $("diferenca").className = "diferenca-saldo " + (dif > 0 ? "positivo" : dif < 0 ? "negativo" : "");
    }
  };
  atualizarVisor();
  const tecla = (t) => { valor = aplicarTecla(valor, t); atualizarVisor(); mensagem($("msg-movimento"), ""); };
  dialogo.querySelector(".teclado").onclick = (ev) => {
    const b = ev.target.closest("[data-tecla]");
    if (b) tecla(b.dataset.tecla);
  };
  dialogo.addEventListener("keydown", (ev) => {
    if (ev.target.matches("input")) return;
    if (/^\d$/.test(ev.key)) { ev.preventDefault(); tecla(ev.key); }
    else if (ev.key === "Backspace") { ev.preventDefault(); tecla("apagar"); }
  });

  if ($("motivos")) {
    $("motivos").onclick = (ev) => {
      const b = ev.target.closest("[data-motivo]");
      if (!b) return;
      motivo = motivo === b.dataset.motivo ? null : b.dataset.motivo;
      for (const c of $("motivos").children) c.setAttribute("aria-pressed", String(c.dataset.motivo === motivo));
      if (motivo) $("obs-movimento").value = "";
    };
    $("obs-movimento").oninput = () => {
      if (!$("obs-movimento").value.trim()) return;
      motivo = null;
      for (const c of $("motivos").children) c.setAttribute("aria-pressed", "false");
    };
  }
  if ($("datas")) {
    $("datas").onclick = (ev) => {
      const b = ev.target.closest("[data-quando]");
      if (!b) return;
      for (const c of $("datas").children) c.setAttribute("aria-pressed", String(c === b));
      $("data-movimento").hidden = b.dataset.quando !== "outro";
      data = b.dataset.quando === "hoje" ? hoje : b.dataset.quando === "ontem" ? ontem : $("data-movimento").value || hoje;
    };
    $("data-movimento").onchange = () => { data = $("data-movimento").value || hoje; };
  }

  const fechar = () => { dialogo.close(); dialogo.remove(); };
  $("cancelar-movimento").onclick = fechar;
  dialogo.addEventListener("cancel", () => setTimeout(() => dialogo.remove(), 0));

  const gravar = (dados, textoAviso) => comBotaoOcupado($("salvar-movimento"), "Salvando…", async () => {
    try {
      await salvarMovimento(dados);
      fechar();
      aviso(textoAviso);
      aoSalvar();
    } catch (e) {
      mensagem($("msg-movimento"), e.message, "erro");
    }
  });

  // Valor acima do dobro da meta mensal: confirma (pode ser um zero a mais).
  const confirmaValorAlto = async (v, botao = "Guardar") => !valorAlto(v, metaMes) || confirmar({
    titulo: `Confirma guardar ${formatarReais(v)}?`,
    texto: `É mais que o dobro da meta mensal (${formatarReais(metaMes)}). Só para conferir se não sobrou um zero.`,
    botao,
  });

  dialogo.querySelector("form").onsubmit = async (ev) => {
    ev.preventDefault();
    const msg = $("msg-movimento");
    if (modo === "saldo") {
      const dif = valor - meuSaldo;
      if (dif === 0) { fechar(); aviso("Está tudo certo: o saldo é o mesmo ✓"); return; }
      if (dif > 0) {
        if (!(await confirmaValorAlto(dif))) return;
        return gravar({ caixinha_id: caixinha.id, valor: reais(dif), tipo: "rendimento", data: hoje, obs: "atualização de saldo" },
          `Rendeu ${formatarReais(dif)} ✓`);
      }
      if (!(await confirmar({
        titulo: `Registrar ${formatarReais(-dif)} como retirada?`,
        texto: `O saldo que você digitou é ${formatarReais(-dif)} menor do que o app conta.`,
        botao: "Registrar retirada",
      }))) return;
      return gravar({ caixinha_id: caixinha.id, valor: reais(-dif), tipo: "retirada", data: hoje, obs: "atualização de saldo" },
        "Saldo atualizado ✓");
    }
    if (valor <= 0) return mensagem(msg, "Digite o valor.", "erro");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return mensagem(msg, "Escolha a data.", "erro");
    const obs = tipo === "retirada" ? (motivo ?? $("obs-movimento").value.trim()) : $("obs-movimento").value.trim();
    if (modo === "retirada") {
      if (valor > total) return mensagem(msg, `A caixinha tem ${formatarReais(total)}.`, "erro");
      if (!(await confirmar({ titulo: `Retirar ${formatarReais(valor)} da caixinha?`, botao: "Retirar" }))) return;
      return gravar({ caixinha_id: caixinha.id, valor: reais(valor), tipo: "retirada", data, obs },
        "Retirada registrada. Tudo bem: é para isso que vocês guardaram 💛");
    }
    if (modo === "deposito") {
      if (!(await confirmaValorAlto(valor))) return;
      return gravar({ caixinha_id: caixinha.id, valor: reais(valor), tipo: "deposito", data, obs }, `Guardado: ${formatarReais(valor)} 💛`);
    }
    // Editar: só pergunta se o valor mudou (mudar a data ou a observação não pede).
    if (tipo !== "retirada" && valor !== centavos(movimento.valor) && !(await confirmaValorAlto(valor, "Salvar"))) return;
    return gravar({ id: movimento.id, valor: reais(valor), data, obs }, "Movimento atualizado ✓");
  };

  if (modo === "editar") {
    $("apagar-movimento").onclick = async () => {
      const oQue = movimento.inicial ? "o saldo inicial" : `${tipo === "retirada" ? "a" : "o"} ${NOMES_TIPO[tipo]}`;
      if (!(await confirmar({ titulo: `Apagar ${oQue} de ${formatarReais(centavos(movimento.valor))}?`, botao: "Apagar", perigo: true }))) return;
      comBotaoOcupado($("apagar-movimento"), "Apagando…", async () => {
        try {
          await apagarMovimento(movimento.id);
          fechar();
          aviso("Movimento apagado");
          aoSalvar();
        } catch (e) {
          mensagem($("msg-movimento"), e.message, "erro");
        }
      });
    };
  }

  dialogo.showModal();
  return dialogo;
}

// ---- Resumo na tela Hoje (seção 4.2): barra de progresso e o próximo marco ----

export async function desenharResumoCaixinha(caixa, ctx) {
  try {
    const caixinha = await carregarCaixinha();
    if (!caixinha) {
      caixa.innerHTML = `
        <section class="cartao resumo-caixinha" id="resumo-caixinha">
          <h2>Caixinha</h2>
          <p class="suave">Criem a caixinha de vocês: a meta, quanto querem guardar por mês e os marcos com mensagem secreta.</p>
          <a class="botao secundario" href="#/dinheiro/caixinha">Criar a caixinha</a>
        </section>`;
      return;
    }
    const [movimentos, marcos] = await Promise.all([
      carregarMovimentos(caixinha.id), verMarcos(caixinha.id).then(prepararMarcos),
    ]);
    const total = saldo(movimentos);
    const meta = centavos(caixinha.meta_total);
    const pct = progresso(total, meta);
    const nova = mensagemNovaDoPar(ctx, marcos);
    caixa.innerHTML = `
      <section class="cartao resumo-caixinha" id="resumo-caixinha">
        <h2>Caixinha</h2>
        <p class="resumo-total">${ctx.parceiro ? "Juntos guardamos" : "Na caixinha"} <b>${formatarReais(total)}</b></p>
        <div class="barra-meta" role="progressbar" aria-label="Progresso da meta" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.floor(pct)}">
          <i style="width:${pct}%"></i>
        </div>
        <p class="suave resumo-pct">${Math.floor(pct)}% de ${formatarReais(meta)}</p>
        <p class="proximo-marco" id="resumo-proximo">${textoProximoMarco(ctx, { marcos, total, meta })}</p>
        ${nova ? `<p class="novo-marco" id="mensagem-nova">💌 Vocês chegaram a ${formatarReais(nova.valor)}!
          ${escapar(nomeDe(ctx, nova.escrito_por))} deixou uma mensagem para você.</p>` : ""}
        <a class="botao ${nova ? "" : "secundario"}" href="#/dinheiro/caixinha">${nova ? "Ler a mensagem" : "Ver a caixinha"}</a>
      </section>`;
  } catch (e) {
    caixa.innerHTML = `<section class="cartao resumo-caixinha"><h2>Caixinha</h2><p class="msg erro">${escapar(e.message)}</p></section>`;
  }
}
