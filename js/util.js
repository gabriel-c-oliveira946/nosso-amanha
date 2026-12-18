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
