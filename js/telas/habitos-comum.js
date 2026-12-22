// Partes usadas pelas telas Hoje e Hábitos: preparar os dados, marcar como
// feito e mensagens de incentivo.
import { marcarFeito, desmarcarFeito, enviarAvisosAgora } from "../supabase.js";
import { dataNoFuso, hojeNoFuso, vale, descreverFrequencia, horaCurta } from "../habitos-calculo.js";
import { escapar, aviso, sortear } from "../util.js";

/** Nome de uma pessoa do grupo como aparece nas telas. */
export function nomeDe(ctx, usuarioId) {
  if (usuarioId === ctx.usuario.id) return "Você";
  return ctx.grupo.membros.find((m) => m.id === usuarioId)?.nome || "Seu par";
}

export function fusoDe(ctx, usuarioId) {
  if (usuarioId === ctx.usuario.id) return ctx.perfil.fuso_horario;
  return ctx.grupo.membros.find((m) => m.id === usuarioId)?.fuso_horario || "America/Bahia";
}

/**
 * Acrescenta a cada participante: nome, souEu, fuso, inicio (a data em que
 * entrou no hábito, no fuso dela) e hoje (no fuso dela). Eu venho primeiro.
 */
export function prepararHabito(habito, ctx) {
  const eu = ctx.usuario.id;
  const participantes = habito.participantes
    .map((p) => {
      const fuso = fusoDe(ctx, p.usuario_id);
      return {
        ...p,
        nome: nomeDe(ctx, p.usuario_id),
        souEu: p.usuario_id === eu,
        fuso,
        inicio: dataNoFuso(p.criado_em, fuso),
        hoje: hojeNoFuso(fuso),
      };
    })
    .sort((a, b) => Number(b.souEu) - Number(a.souEu));
  return {
    ...habito,
    participantes,
    meu: participantes.find((p) => p.souEu) ?? null,
    podeEditar: habito.criado_por === eu || (habito.tipo === "compartilhado" && participantes.some((p) => p.souEu)),
  };
}

/** Set de "id|usuario|data" para consultar rápido se foi feito. */
export function indiceDeRegistros(registros) {
  return new Set(registros.map((r) => `${r.habito_id}|${r.usuario_id}|${r.data}`));
}
export const chave = (habitoId, usuarioId, data) => `${habitoId}|${usuarioId}|${data}`;

/** "Seg, Qua, Sex · 07:00" ou "3 vezes por semana · de preferência Seg, Qua · 07:00" */
export function resumoDaAgenda(p) {
  return [descreverFrequencia(p), horaCurta(p.horario)].filter(Boolean).join(" · ");
}

export function etiquetaTipo(habito) {
  return habito.tipo === "compartilhado"
    ? `<span class="etiqueta nosso">Nosso</span>`
    : "";
}

/** Hábito vale hoje para essa pessoa? */
export const valeHoje = (p) => vale(p, p.hoje);

export const ETIQUETA_EXTRA = `<span class="etiqueta extra">dia extra</span>`;

// ---- Marcar e desmarcar ----

const INCENTIVOS = [
  "Isso aí! 💪",
  "Feito! Que orgulho 🌱",
  "Mais um passo, {nome}! ✨",
  "Um dia de cada vez, e hoje foi 💛",
  "Arrasou! 🎉",
  "Cuidando de você, {nome} 💛",
];

export function mensagemDeIncentivo(ctx, { osDoisFizeram = false, extra = false } = {}) {
  if (extra) return sortear(["Dia extra! Que capricho ✨", "Fez até fora do combinado! 🌟", "Bônus de hoje! ✨"]);
  if (osDoisFizeram) return "Hoje vocês dois fizeram! 💛";
  return sortear(INCENTIVOS).replace("{nome}", ctx.perfil.nome);
}

/**
 * Marca ou desmarca e cuida do aviso. Devolve true se deu certo.
 * aoMudar(feito) é chamado antes (resposta imediata na tela) e de novo,
 * com o valor antigo, se o servidor recusar.
 */
const emAndamento = new Set();

// compartilhado: hábito "Nosso". Marcar avisa o par (Etapa 3); aqui só
// adiantamos o envio, que o banco já colocou na fila.
export async function alternarFeito({ ctx, habitoId, data, feitoAgora, aoMudar, osDoisFizeram = false, extra = false, mensagem = null, compartilhado = false }) {
  // Toque repetido enquanto o anterior não terminou é ignorado, para os
  // pedidos de marcar e desmarcar nunca chegarem fora de ordem.
  const trava = habitoId + "|" + data;
  if (emAndamento.has(trava)) return false;
  emAndamento.add(trava);
  const marcar = !feitoAgora;
  aoMudar(marcar);
  try {
    if (marcar) await marcarFeito(habitoId, data);
    else await desmarcarFeito(habitoId, ctx.usuario.id, data);
    if (marcar) aviso(mensagem ?? mensagemDeIncentivo(ctx, { osDoisFizeram, extra }));
    if (marcar && compartilhado) enviarAvisosAgora();
    return true;
  } catch (e) {
    aoMudar(feitoAgora);
    aviso(e.message, "erro");
    return false;
  } finally {
    emAndamento.delete(trava);
  }
}

/** Ícone do botão de marcar. */
export const ICONE_CHECK = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 12.5 4 4 8-9"/></svg>`;

export function linkVoltar(href, texto = "Voltar") {
  return `<a class="voltar" href="${escapar(href)}">‹ ${escapar(texto)}</a>`;
}
