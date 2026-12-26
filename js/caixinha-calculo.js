// Regras de cálculo da caixinha (seções 4.5, 5.2 e 5.4). Funções puras, sem
// tela e sem Supabase. Valores em CENTAVOS; datas como "AAAA-MM-DD".
//
// Movimento: { usuario_id, valor, tipo: "deposito" | "rendimento" | "retirada",
//              data, obs, inicial }
// inicial = saldo que veio da planilha: conta no total ("Juntos guardamos"),
// mas não no histórico mês a mês nem como "guardado no mês".
import { centavos } from "./dinheiro-calculo.js";
import { primeiroDoMes, somarMeses } from "./habitos-calculo.js";

/** +valor para depósito e rendimento, −valor para retirada. */
export function comSinal(m) {
  return (m.tipo === "retirada" ? -1 : 1) * centavos(m.valor);
}

/** Quanto há na caixinha (ou o saldo de uma pessoa, com a lista filtrada). */
export function saldo(movimentos) {
  return movimentos.reduce((s, m) => s + comSinal(m), 0);
}

/** Saldo de cada pessoa: Map usuario_id -> centavos (quem não tem nada fica com 0). */
export function saldoPorPessoa(movimentos, ids = []) {
  const mapa = new Map(ids.map((id) => [id, 0]));
  for (const m of movimentos) mapa.set(m.usuario_id, (mapa.get(m.usuario_id) ?? 0) + comSinal(m));
  return mapa;
}

/** Depósito que conta como "guardado no mês" (não é rendimento, retirada nem saldo inicial). */
export const ehGuardado = (m) => m.tipo === "deposito" && !m.inicial;

/**
 * Meta mensal do casal no mês "AAAA-MM-01": a da linha mais recente com
 * mes <= esse mês. null = sem meta (nenhuma linha, ou a linha diz "sem meta").
 */
export function metaDoMes(metas, mes) {
  const linha = [...(metas ?? [])].filter((x) => x.mes <= mes).sort((a, b) => b.mes.localeCompare(a.mes))[0];
  return linha && linha.valor !== null ? centavos(linha.valor) : null;
}

/**
 * Guardar mais que o dobro da meta mensal pode ser erro de digitação (e um
 * erro desses pode até liberar a mensagem de um marco antes da hora): a tela
 * pede confirmação. Sem meta mensal, não pede.
 */
export function valorAlto(valor, metaMes) {
  return metaMes > 0 && valor > 2 * metaMes;
}

/** Porcentagem da meta total já guardada, de 0 a 100 (para a barra). */
export function progresso(total, meta) {
  if (!meta || meta <= 0) return 0;
  return Math.max(0, Math.min(100, (100 * total) / meta));
}

/** Primeiro mês do histórico: o seguinte ao da criação da caixinha. */
export function inicioDoHistorico(caixinha) {
  return somarMeses(caixinha.inicio, 1);
}

/** O que contou como guardado no mês de `hoje` (depósitos, sem o saldo inicial). */
export function guardadoNoMes(movimentos, hoje) {
  const mes = primeiroDoMes(hoje);
  return movimentos.filter((m) => ehGuardado(m) && primeiroDoMes(m.data) === mes && m.data <= hoje)
    .reduce((s, m) => s + centavos(m.valor), 0);
}

/**
 * Histórico mês a mês (seção 5.2), do mês seguinte ao da criação da caixinha
 * até o mês de `hoje`. O mês da criação fica fora da lista e da conta (foi o
 * mês de começar). Sem nenhum mês ainda, lista vazia:
 *   [{ mes, meta, guardado, rendimentos, retiradas,
 *      diferenca, situacao: "acima" | "esperado" | "abaixo" | "andamento" | "sem_meta" }]
 * diferenca = total guardado até o mês − soma das metas até o mês. O déficit
 * de um mês NÃO é somado na meta do mês seguinte (o erro da planilha):
 * ele já aparece uma vez só, na diferença acumulada.
 * O mês atual, enquanto está abaixo, fica "andamento" (o mês não acabou).
 * Em ordem do mais antigo para o mais novo.
 */
export function historico({ caixinha, metas, movimentos, hoje }) {
  if (!caixinha) return [];
  const atual = primeiroDoMes(hoje);
  let mes = inicioDoHistorico(caixinha);
  const doHistorico = movimentos.filter((m) => !m.inicial && m.data <= hoje && m.data >= mes);
  const lista = [];
  let guardadoAte = 0;
  let metaAte = 0;
  let algumaMeta = false;
  for (; mes <= atual; mes = somarMeses(mes, 1)) {
    const doMes = doHistorico.filter((m) => primeiroDoMes(m.data) === mes);
    const soma = (f) => doMes.filter(f).reduce((s, m) => s + centavos(m.valor), 0);
    const meta = metaDoMes(metas, mes);
    const guardado = soma(ehGuardado);
    guardadoAte += guardado;
    if (meta !== null) { metaAte += meta; algumaMeta = true; }
    const diferenca = algumaMeta ? guardadoAte - metaAte : null;
    const situacao = meta === null ? "sem_meta"
      : diferenca > 0 ? "acima"
        : diferenca === 0 ? "esperado"
          : mes === atual ? "andamento" : "abaixo";
    lista.push({
      mes, meta, guardado, diferenca, situacao,
      rendimentos: soma((m) => m.tipo === "rendimento"),
      retiradas: soma((m) => m.tipo === "retirada"),
    });
  }
  return lista;
}

/**
 * Promessas x meta mensal (seção 5.4). promessas: centavos de cada pessoa.
 * { soma, falta, noCaminho } ou null sem meta mensal.
 */
export function compararPromessas(meta, promessas) {
  if (meta === null || meta === undefined) return null;
  const soma = promessas.reduce((s, p) => s + p, 0);
  return { soma, falta: Math.max(0, meta - soma), noCaminho: soma >= meta };
}

/**
 * "Sugerir divisão" (seção 5.4): a meta dividida na proporção da renda livre
 * (renda − gastos fixos) de cada um, arredondada para o real mais próximo.
 *   sugestao_A = meta * livre_A / (livre_A + livre_B);  sugestao_B = meta − sugestao_A
 * Renda livre negativa conta como zero. null se ninguém tem renda livre.
 */
export function sugerirDivisao(meta, livreA, livreB) {
  const a = Math.max(0, livreA);
  const b = Math.max(0, livreB);
  if (a + b <= 0) return null;
  const sugestaoA = Math.round((meta * a) / (a + b) / 100) * 100;
  return [sugestaoA, meta - sugestaoA];
}

/**
 * Depósitos do mês acima da promessa (seção 5.1): saem do "Posso gastar".
 * depositos: os meus do mês que contam como guardado.
 */
export function alemDaPromessa(depositos, promessa) {
  const guardado = depositos.reduce((s, d) => s + centavos(d.valor), 0);
  return Math.max(0, guardado - promessa);
}
