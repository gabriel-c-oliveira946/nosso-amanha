// Jornada da meta e marcos com mensagem secreta (seção 4.5, Etapa 5b).
// O caminho vai do R$ 0 até a meta, como um mapa de fases. Cada marco é uma
// fase: atingida fica colorida, com a mensagem liberada; as próximas ficam em
// cinza, com o valor e um cadeado. O ícone do casal fica no valor atual: volta
// depois de uma retirada, mas fase atingida continua atingida (o banco guarda
// atingido_em e nunca apaga).
// A mensagem do parceiro só chega aqui depois do marco atingido: quem esconde
// é o banco (função ver_marcos), não esta tela.
// Marcos com o mesmo valor (um de cada pessoa) são uma fase só, com as duas
// mensagens, que abrem juntas.
import { salvarMarco, apagarMarco } from "../supabase.js";
import { formatarReais, formatarNumero, lerReais, reais, centavos } from "../dinheiro-calculo.js";
import {
  LARGURA, ALTURA, CAMINHO_SVG, pontoNaJornada, escalaDaJornada, fracaoDe, fracoesDosMarcos,
  marcosNovos, reaisCurto, agruparFases, proximaFase,
} from "../jornada-calculo.js";
import { escapar, mensagem, comBotaoOcupado, aviso, confirmar } from "../util.js";
import { nomeDe } from "./habitos-comum.js";

const dataNoFuso = (instante, fuso) => new Date(instante).toLocaleDateString("pt-BR", { timeZone: fuso });
const posicao = (p) => `left:${((100 * p.x) / LARGURA).toFixed(2)}%;top:${((100 * p.y) / ALTURA).toFixed(2)}%`;
const nomeDoPar = (ctx) => (ctx.parceiro ? escapar(nomeDe(ctx, ctx.parceiro.id)) : "seu par");

/** Marcos como vêm do banco, com o valor em centavos. */
export const prepararMarcos = (lista) => lista.map((m) => ({ ...m, valor: centavos(m.valor) }));

// ---- Comemorações já vistas (neste aparelho, por pessoa) ----

const chaveVistos = (eu) => `marcos-vistos:${eu}`;
export function marcosVistos(eu) {
  try { return new Set(JSON.parse(localStorage.getItem(chaveVistos(eu)) ?? "[]")); } catch { return new Set(); }
}
function marcarVistos(eu, ids) {
  const vistos = marcosVistos(eu);
  for (const id of ids) vistos.add(id);
  try { localStorage.setItem(chaveVistos(eu), JSON.stringify([...vistos])); } catch { /* sem espaço: mostra de novo, tudo bem */ }
}

/** Texto curto do próximo passo (Hoje e topo da jornada). HTML. */
export function textoProximoMarco(ctx, { marcos, total, meta }) {
  const fase = proximaFase(marcos);
  if (fase) {
    const doPar = fase.marcos.find((m) => m.escrito_por !== ctx.usuario.id);
    return `${doPar ? "🔒 " : ""}Próximo marco: <b>${formatarReais(fase.valor)}</b> · faltam ${formatarReais(Math.max(0, fase.valor - total))}` +
      (doPar ? `<br><span class="suave">${escapar(nomeDe(ctx, doPar.escrito_por))} deixou uma mensagem secreta lá</span>` : "");
  }
  if (total >= meta) return "Vocês chegaram na meta! 🎉";
  return `Faltam <b>${formatarReais(meta - total)}</b> para a meta.`;
}

/** Mensagens do par primeiro, depois as minhas. */
const naOrdem = (ctx, lista) => [
  ...lista.filter((m) => m.escrito_por !== ctx.usuario.id),
  ...lista.filter((m) => m.escrito_por === ctx.usuario.id),
];

/** "de Ana", "sua", "de Ana e sua": de quem são as mensagens da fase. */
function deQuem(ctx, fase) {
  const eu = ctx.usuario.id;
  const outros = [...new Set(fase.marcos.filter((m) => m.escrito_por !== eu).map((m) => escapar(nomeDe(ctx, m.escrito_por))))];
  const minha = fase.marcos.some((m) => m.escrito_por === eu);
  if (!outros.length) return "sua";
  return `de ${outros.join(" e ")}${minha ? " e sua" : ""}`;
}

// ---- O desenho ----

/** Cartão "Jornada da meta". Ligue os botões com ligarJornada. */
export function blocoJornada(ctx, { caixinha, marcos, total }) {
  const meta = centavos(caixinha.meta_total);
  const escala = escalaDaJornada(meta, marcos);
  const grupos = agruparFases(marcos);
  const fracoes = fracoesDosMarcos(grupos.map((f) => f.valor), escala);
  const fases = grupos.map((f, i) => {
    const varias = f.marcos.length > 1;
    const rotulo = f.atingida
      ? `Marco de ${formatarReais(f.valor)}, atingido. Ler ${varias ? "as mensagens" : "a mensagem"} ${deQuem(ctx, f)}`
      : `Marco de ${formatarReais(f.valor)}, ainda não atingido. ${varias ? "Mensagens" : "Mensagem"} ${deQuem(ctx, f)}`;
    return `
      <button type="button" class="fase ${f.atingida ? "atingida" : "proxima"}${varias ? " dupla" : ""}" data-fase="${f.valor}"${varias ? ` data-quantas="${f.marcos.length}"` : ""}
              style="${posicao(pontoNaJornada(fracoes[i]))}" aria-label="${rotulo}">
        <span class="fase-icone" aria-hidden="true">${f.atingida ? "💌" : "🔒"}</span>
        <span class="fase-valor" aria-hidden="true">${reaisCurto(f.valor)}</span>
      </button>`;
  }).join("");
  const agora = fracaoDe(total, escala);

  return `
    <section class="cartao jornada" id="jornada">
      <h2>Jornada da meta</h2>
      <p class="proximo-marco" id="proximo-marco">${textoProximoMarco(ctx, { marcos, total, meta })}</p>
      <div class="mapa" style="aspect-ratio:${LARGURA} / ${ALTURA}">
        <svg viewBox="0 0 ${LARGURA} ${ALTURA}" aria-hidden="true" focusable="false">
          <defs>
            <linearGradient id="cor-trilha" gradientUnits="userSpaceOnUse" x1="0" y1="${ALTURA}" x2="0" y2="0">
              <stop offset="0" stop-color="#f0a35e"/>
              <stop offset=".5" stop-color="#e0705a"/>
              <stop offset="1" stop-color="#2e7d4f"/>
            </linearGradient>
          </defs>
          <path class="trilha-fundo" d="${CAMINHO_SVG}"/>
          <path class="trilha-feita" d="${CAMINHO_SVG}" pathLength="1000" stroke-dasharray="${(agora * 1000).toFixed(1)} 1000"/>
        </svg>
        <span class="ponto-inicio" style="${posicao(pontoNaJornada(0))}">R$ 0</span>
        ${fases}
        <span class="fase meta ${total >= meta ? "atingida" : ""}" style="${posicao(pontoNaJornada(fracaoDe(meta, escala)))}"
              aria-label="Meta: ${formatarReais(meta)}">
          <span class="fase-icone" aria-hidden="true">🏁</span>
          <span class="fase-valor" aria-hidden="true">${reaisCurto(meta)}</span>
        </span>
        <span class="casal" id="casal" style="${posicao(pontoNaJornada(agora))}"
              role="img" aria-label="Vocês estão aqui: ${formatarReais(total)}">💑</span>
      </div>
      <div id="fase-aberta" aria-live="polite"></div>
      ${marcos.length ? "" : `<p class="suave dica-jornada">Criem marcos no caminho, cada um com uma mensagem secreta
        para o outro. Ela só abre quando a caixinha chegar ao valor 💌</p>`}
      <div id="form-marco-caixa">
        <button type="button" class="botao secundario" id="criar-marco">+ Criar marco com mensagem</button>
      </div>
    </section>`;
}

/**
 * Liga os botões da jornada: abrir uma fase, criar, editar e apagar marco.
 * aoMudar: recarrega a caixinha depois de salvar.
 */
export function ligarJornada(cartao, ctx, { caixinha, marcos, total, aoMudar }) {
  const $ = (id) => cartao.querySelector("#" + id);
  const meta = centavos(caixinha.meta_total);
  const grupos = agruparFases(marcos);
  animarJornada(cartao, caixinha.id, fracaoDe(total, escalaDaJornada(meta, marcos)));

  const abrirForm = (marco = null) => {
    $("fase-aberta").innerHTML = "";
    mostrarFormMarco($("form-marco-caixa"), ctx, {
      caixinha, marco, marcos, total, meta,
      aoSalvar: aoMudar,
      aoCancelar: () => { $("form-marco-caixa").innerHTML = botaoCriar; ligarCriar(); },
    });
  };
  const botaoCriar = $("form-marco-caixa").innerHTML;
  const ligarCriar = () => { $("criar-marco").onclick = () => abrirForm(); };
  ligarCriar();

  cartao.querySelector(".mapa").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-fase]");
    if (!b) return;
    const fase = grupos.find((f) => String(f.valor) === b.dataset.fase);
    for (const f of cartao.querySelectorAll(".fase[data-fase]")) f.classList.toggle("aberta", f === b);
    $("fase-aberta").innerHTML = detalheDaFase(ctx, fase, total);
  });

  // Editar e apagar: botões de cada mensagem minha na fase aberta.
  $("fase-aberta").addEventListener("click", async (ev) => {
    const editar = ev.target.closest("[data-editar]");
    if (editar) return abrirForm(marcos.find((m) => m.id === editar.dataset.editar));
    const apagar = ev.target.closest("[data-apagar]");
    if (!apagar) return;
    const m = marcos.find((x) => x.id === apagar.dataset.apagar);
    const par = ctx.parceiro ? nomeDe(ctx, ctx.parceiro.id) : "seu par";
    if (!(await confirmar({
      titulo: `Apagar o marco de ${formatarReais(m.valor)}?`,
      texto: m.atingido_em ? `A sua mensagem some para ${par} também.` : "A sua mensagem secreta vai junto.",
      botao: "Apagar",
      perigo: true,
    }))) return;
    comBotaoOcupado(apagar, "Apagando…", async () => {
      try {
        await apagarMarco(m.id);
        aviso("Marco apagado");
        aoMudar();
      } catch (e) {
        mensagem($("msg-fase"), e.message, "erro");
      }
    });
  });
}

/** O que aparece ao tocar numa fase: as mensagens (ou o cadeado) e, nas minhas, Editar e Apagar. */
function detalheDaFase(ctx, fase, total) {
  const eu = ctx.usuario.id;
  const valor = formatarReais(fase.valor);
  const doPar = fase.marcos.filter((m) => m.escrito_por !== eu);
  const meus = fase.marcos.filter((m) => m.escrito_por === eu);
  const botoes = (m) => `
    ${m.atingido_em ? "" : `<div class="linha-botoes">
      <button type="button" class="botao secundario editar-marco" data-editar="${m.id}">Editar</button>
    </div>`}
    <button type="button" class="link-botao apagar apagar-marco" data-apagar="${m.id}">Apagar ${meus.length > 1 ? "esta mensagem" : "marco"}</button>`;
  const rodape = meus.length ? `<p class="msg" id="msg-fase" role="status"></p>` : "";

  if (fase.atingida) {
    const quando = fase.marcos.find((m) => m.atingido_em).atingido_em;
    return `
      <div class="fase-detalhe atingida">
        <p class="fase-titulo">💌 ${valor} <span class="suave">· atingido em ${dataNoFuso(quando, ctx.perfil.fuso_horario)}</span></p>
        ${naOrdem(ctx, fase.marcos).map((m) => `
          <p class="suave">${m.escrito_por === eu ? `Sua mensagem para ${nomeDoPar(ctx)}:` : `Mensagem de ${escapar(nomeDe(ctx, m.escrito_por))}:`}</p>
          <blockquote class="mensagem-secreta revelar">${escapar(m.mensagem ?? "")}</blockquote>
          ${m.escrito_por === eu ? botoes(m) : ""}`).join("")}
        ${rodape}
      </div>`;
  }

  const falta = formatarReais(Math.max(0, fase.valor - total));
  const autores = [...new Set(doPar.map((m) => escapar(nomeDe(ctx, m.escrito_por))))].join(" e ");
  return `
    <div class="fase-detalhe">
      <p class="fase-titulo">🔒 ${valor}${doPar.length ? "" : ` <span class="suave">· faltam ${falta}</span>`}</p>
      ${doPar.length ? `<p>${autores} deixou uma mensagem secreta aqui. Ela abre quando a caixinha chegar a ${valor}${meus.length ? ", junto com a sua" : ""} (faltam ${falta}).</p>` : ""}
      ${meus.map((m) => `
        <p class="suave">Sua mensagem para ${nomeDoPar(ctx)}:</p>
        <blockquote class="mensagem-secreta">${escapar(m.mensagem ?? "")}</blockquote>
        ${botoes(m)}`).join("")}
      ${meus.length && !doPar.length ? `<p class="suave dica">${nomeDoPar(ctx)} vê que existe um marco aqui, mas só lê a mensagem quando vocês chegarem.</p>` : ""}
      ${rodape}
    </div>`;
}

// ---- Criar ou editar um marco ----

function mostrarFormMarco(caixa, ctx, { caixinha, marco, marcos, total, meta, aoSalvar, aoCancelar }) {
  const par = nomeDoPar(ctx);
  caixa.innerHTML = `
    <form class="form-marco" id="form-marco" novalidate>
      <h3>${marco ? "Editar marco" : "Novo marco"}</h3>
      <label>Quando a caixinha chegar a
        <input id="marco-valor" inputmode="decimal" autocomplete="off" placeholder="Ex.: 15.000,00"
               value="${marco ? formatarNumero(marco.valor) : ""}">
      </label>
      <label>Mensagem secreta para ${par}
        <textarea id="marco-mensagem" rows="4" maxlength="2000"
                  placeholder="Escreva algo para ler quando vocês chegarem lá 💛">${escapar(marco?.mensagem ?? "")}</textarea>
      </label>
      <p class="suave dica">${par[0].toUpperCase() + par.slice(1)} vê que existe um marco nesse valor, mas só lê a mensagem quando a caixinha chegar lá.</p>
      <div class="linha-botoes">
        <button type="button" class="botao secundario" id="marco-cancelar">Cancelar</button>
        <button type="submit" class="botao" id="marco-salvar">Salvar marco</button>
      </div>
      <p class="msg" id="msg-marco" role="status"></p>
    </form>`;
  const $ = (id) => caixa.querySelector("#" + id);
  $("marco-cancelar").onclick = aoCancelar;
  $("marco-valor").onblur = () => { const v = lerReais($("marco-valor").value); if (v !== null) $("marco-valor").value = formatarNumero(v); };
  for (const id of ["marco-valor", "marco-mensagem"]) $(id).oninput = () => mensagem($("msg-marco"), "");
  $("marco-valor").focus();

  $("form-marco").onsubmit = (ev) => {
    ev.preventDefault();
    const msg = $("msg-marco");
    const valor = lerReais($("marco-valor").value);
    const texto = $("marco-mensagem").value.trim();
    if (!valor) return mensagem(msg, "Digite o valor do marco (ex.: 15.000,00).", "erro");
    if (valor <= total) return mensagem(msg, `A caixinha já tem ${formatarReais(total)}. Escolha um valor maior.`, "erro");
    if (valor > meta) return mensagem(msg, `O marco precisa ser no máximo a meta total (${formatarReais(meta)}).`, "erro");
    // As mensagens de uma fase abrem juntas: um valor que já foi atingido
    // (antes de uma retirada) não pode ganhar mensagem nova trancada.
    if (marcos.some((m) => m.valor === valor && m.atingido_em && m.id !== marco?.id)) {
      return mensagem(msg, `Vocês já chegaram a ${formatarReais(valor)} antes. Escolha outro valor para o marco.`, "erro");
    }
    if (!texto) return mensagem(msg, "Escreva a mensagem secreta.", "erro");
    comBotaoOcupado($("marco-salvar"), "Salvando…", async () => {
      try {
        await salvarMarco({ id: marco?.id, caixinha_id: caixinha.id, valor: reais(valor), mensagem: texto });
        aviso(marco ? "Marco atualizado ✓" : "Marco criado. A mensagem fica guardada até vocês chegarem lá 💌");
        aoSalvar();
      } catch (e) {
        mensagem(msg, e.message, "erro");
      }
    });
  };
}

// ---- Animação: o casal anda do último valor visto até o atual ----

function animarJornada(cartao, caixinhaId, fracao) {
  const casal = cartao.querySelector("#casal");
  const trilha = cartao.querySelector(".trilha-feita");
  const por = (f) => {
    const p = pontoNaJornada(f);
    casal.style.left = `${((100 * p.x) / LARGURA).toFixed(2)}%`;
    casal.style.top = `${((100 * p.y) / ALTURA).toFixed(2)}%`;
    trilha.setAttribute("stroke-dasharray", `${(f * 1000).toFixed(1)} 1000`);
  };
  const chave = `jornada:${caixinhaId}`;
  let antes = NaN;
  try { antes = parseFloat(localStorage.getItem(chave)); localStorage.setItem(chave, String(fracao)); } catch { /* sem localStorage */ }
  const de = Number.isFinite(antes) ? antes : 0;
  const calmo = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (Math.abs(de - fracao) < 0.001 || calmo) { por(fracao); return; }
  por(de);
  casal.classList.add("andando");
  const inicio = performance.now();
  const DURACAO = 1400;
  const passo = (agora) => {
    if (!casal.isConnected) return;
    const t = Math.min(1, (agora - inicio) / DURACAO);
    const suave = 1 - (1 - t) ** 3;
    por(de + (fracao - de) * suave);
    if (t < 1) requestAnimationFrame(passo);
    else casal.classList.remove("andando");
  };
  requestAnimationFrame(passo);
}

// ---- Comemoração do marco atingido (com a mensagem revelada) ----

/** Mostra os marcos atingidos que esta pessoa ainda não viu. Devolve o diálogo ou null. */
export function comemorarMarcosNovos(ctx, marcos) {
  const eu = ctx.usuario.id;
  const novos = marcosNovos(marcos, marcosVistos(eu));
  if (!novos.length) return null;
  marcarVistos(eu, novos.map((m) => m.id));

  document.getElementById("dialogo-marco")?.remove();
  const dialogo = document.createElement("dialog");
  dialogo.id = "dialogo-marco";
  dialogo.className = "dialogo dialogo-marco";
  dialogo.innerHTML = `
    <div class="festa" aria-hidden="true"><span>🎉</span><span>💛</span><span>✨</span><span>💛</span><span>🎉</span></div>
    ${agruparFases(novos).map((f) => `
      <section class="marco-novo">
        <h2>Vocês chegaram a ${formatarReais(f.valor)}! 🎉</h2>
        ${naOrdem(ctx, f.marcos).map((m) => `
          ${m.escrito_por === eu
            ? `<p>Sua mensagem secreta para ${nomeDoPar(ctx)} foi liberada 💌</p>`
            : `<p>${escapar(nomeDe(ctx, m.escrito_por))} deixou uma mensagem para você 💌</p>`}
          <blockquote class="mensagem-secreta revelar">${escapar(m.mensagem ?? "")}</blockquote>`).join("")}
      </section>`).join("")}
    <button type="button" class="botao" id="fechar-marco">Que lindo 💛</button>`;
  document.body.append(dialogo);
  const fechar = () => { dialogo.close(); dialogo.remove(); };
  dialogo.querySelector("#fechar-marco").onclick = fechar;
  dialogo.addEventListener("cancel", () => setTimeout(() => dialogo.remove(), 0));
  dialogo.showModal();
  return dialogo;
}

/** Algum marco do par atingido e ainda não visto (para o aviso na tela Hoje). */
export function mensagemNovaDoPar(ctx, marcos) {
  return marcosNovos(marcos, marcosVistos(ctx.usuario.id)).find((m) => m.escrito_por !== ctx.usuario.id) ?? null;
}
