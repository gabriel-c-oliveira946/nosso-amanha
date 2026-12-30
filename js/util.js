// Pequenas ajudas usadas por várias telas.

/** Escapa texto do usuário antes de colocar em HTML. */
export function escapar(texto) {
  return String(texto ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

/** Mostra uma mensagem num elemento (tipo: "", "erro" ou "ok"). */
export function mensagem(elemento, texto, tipo = "") {
  if (!elemento) return;
  elemento.textContent = texto;
  elemento.className = "msg" + (tipo ? " " + tipo : "");
}

/** Desliga o botão e mostra um texto enquanto a ação roda. */
export async function comBotaoOcupado(botao, textoOcupado, acao) {
  const original = botao.textContent;
  botao.disabled = true;
  botao.textContent = textoOcupado;
  try {
    return await acao();
  } finally {
    botao.disabled = false;
    botao.textContent = original;
  }
}

/** Partes da data/hora de agora no fuso da pessoa. */
function agoraNoFuso(fuso) {
  const partes = new Intl.DateTimeFormat("pt-BR", {
    timeZone: fuso,
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  return Object.fromEntries(partes.map((p) => [p.type, p.value]));
}

/** "Sexta-feira, 18/12" no fuso da pessoa. */
export function hojePorExtenso(fuso) {
  const p = agoraNoFuso(fuso);
  const dia = p.weekday.charAt(0).toUpperCase() + p.weekday.slice(1); // "Sexta-feira"
  return `${dia}, ${p.day}/${p.month}`;
}

export function saudacao(fuso) {
  const hora = Number(agoraNoFuso(fuso).hour);
  if (hora < 5) return "Boa noite";
  if (hora < 12) return "Bom dia";
  if (hora < 18) return "Boa tarde";
  return "Boa noite";
}

/** Fusos do Brasil, do leste para o oeste. */
export const FUSOS = [
  ["America/Noronha", "Fernando de Noronha (UTC−2)"],
  ["America/Sao_Paulo", "Brasília, SP, RJ, MG, Sul, GO, DF (UTC−3)"],
  ["America/Bahia", "Bahia (UTC−3)"],
  ["America/Recife", "Pernambuco (UTC−3)"],
  ["America/Fortaleza", "CE, RN, PB, PI, MA (UTC−3)"],
  ["America/Maceio", "Alagoas e Sergipe (UTC−3)"],
  ["America/Belem", "Pará e Amapá (UTC−3)"],
  ["America/Araguaina", "Tocantins (UTC−3)"],
  ["America/Cuiaba", "Mato Grosso (UTC−4)"],
  ["America/Campo_Grande", "Mato Grosso do Sul (UTC−4)"],
  ["America/Manaus", "Amazonas (UTC−4)"],
  ["America/Porto_Velho", "Rondônia (UTC−4)"],
  ["America/Boa_Vista", "Roraima (UTC−4)"],
  ["America/Rio_Branco", "Acre (UTC−5)"],
];

/** Aviso curto que aparece acima da navegação e some sozinho (tipo: "", "erro"). */
let temporizadorAviso;
export function aviso(texto, tipo = "") {
  let caixa = document.getElementById("aviso");
  if (!caixa) {
    caixa = document.createElement("div");
    caixa.id = "aviso";
    caixa.className = "aviso";
    caixa.setAttribute("role", "status");
    caixa.setAttribute("aria-live", "polite");
    document.body.append(caixa);
  }
  caixa.textContent = texto;
  caixa.classList.toggle("erro", tipo === "erro");
  caixa.classList.add("visivel");
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => caixa.classList.remove("visivel"), tipo === "erro" ? 4500 : 2600);
}

/** Um item qualquer da lista. */
export function sortear(lista) {
  return lista[Math.floor(Math.random() * lista.length)];
}

/**
 * Janela de confirmação do próprio app (no lugar do confirm() do navegador),
 * no estilo da janela do marco: título, texto opcional, "Cancelar" e o botão
 * da ação. perigo: o botão fica vermelho (apagar algo) e o foco começa em
 * "Cancelar". Devolve uma Promise: true se confirmou, false se cancelou
 * (também com Esc ou o botão Voltar do Android).
 */
export function confirmar({ titulo, texto = "", botao = "Confirmar", perigo = false }) {
  document.getElementById("dialogo-confirmar")?.remove();
  const dialogo = document.createElement("dialog");
  dialogo.id = "dialogo-confirmar";
  dialogo.className = "dialogo dialogo-confirmar";
  dialogo.setAttribute("aria-labelledby", "confirmar-titulo");
  dialogo.innerHTML = `
    <h2 id="confirmar-titulo">${escapar(titulo)}</h2>
    ${texto ? `<p class="confirmar-texto">${escapar(texto)}</p>` : ""}
    <div class="linha-botoes">
      <button type="button" class="botao secundario" id="confirmar-cancelar">Cancelar</button>
      <button type="button" class="botao${perigo ? " perigo" : ""}" id="confirmar-ok">${escapar(botao)}</button>
    </div>`;
  document.body.append(dialogo);
  return new Promise((resolver) => {
    const fechar = (resposta) => {
      if (dialogo.open) dialogo.close();
      dialogo.remove();
      resolver(resposta);
    };
    dialogo.querySelector("#confirmar-ok").onclick = () => fechar(true);
    dialogo.querySelector("#confirmar-cancelar").onclick = () => fechar(false);
    dialogo.addEventListener("cancel", (ev) => { ev.preventDefault(); fechar(false); });
    dialogo.showModal();
    dialogo.querySelector(perigo ? "#confirmar-cancelar" : "#confirmar-ok").focus();
  });
}
