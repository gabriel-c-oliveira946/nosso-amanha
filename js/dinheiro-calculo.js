// Regras de cálculo do dinheiro (seção 5.1). Funções puras, sem tela e sem
// Supabase. Valores sempre em CENTAVOS (inteiros), para não errar contas com
// vírgula; datas como "AAAA-MM-DD".
import { ultimoDoMes, primeiroDoMes, somarDias } from "./habitos-calculo.js";

/** Valor do banco (número ou texto em reais) -> centavos. */
export function centavos(valor) {
  return Math.round(Number(valor ?? 0) * 100);
}

/** centavos -> número em reais, para gravar no banco. */
export function reais(cent) {
  return Math.round(cent) / 100;
}

const FORMATO = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** 123456 -> "R$ 1.234,56"; negativos com sinal na frente: "−R$ 50,00". */
export function formatarReais(cent) {
  const texto = FORMATO.format(Math.abs(cent) / 100).replace(/\s/g, " ");
  return cent < 0 ? "−" + texto : texto;
}

const FORMATO_NUMERO = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Sem o "R$": "1.234,56" (para campos de texto). */
export function formatarNumero(cent) {
  return FORMATO_NUMERO.format(cent / 100);
}

/**
 * Texto digitado -> centavos, ou null se não der para entender.
 * Aceita "3500", "3.500", "3.500,50", "3500,5", "3500.50", "R$ 1.200".
 * Vírgula é sempre decimal. Sem vírgula, ponto seguido de exatamente 3
 * dígitos é separador de milhar ("3.500"); senão, é decimal ("12.5").
 */
export function lerReais(texto) {
  let t = String(texto ?? "").replace(/R\$|\s/g, "");
  if (!t) return null;
  if (t.includes(",")) {
    t = t.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
    t = t.replace(/\./g, "");
  }
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

/** Porcentagem digitada ("20", "12,5") -> número, ou null. */
export function lerPorcentagem(texto) {
  const t = String(texto ?? "").replace(/%|\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return n <= 100 ? n : null;
}

/**
 * Teclado do "+ Gasto": cada dígito entra pela direita, nos centavos
 * (como nos apps de banco): 1, 2, 3, 4 -> R$ 12,34.
 * tecla: "0".."9", "00" ou "apagar".
 */
export const MAXIMO_CENTAVOS = 999999999; // R$ 9.999.999,99
export function aplicarTecla(cent, tecla) {
  if (tecla === "apagar") return Math.floor(cent / 10);
  if (!/^\d{1,2}$/.test(tecla)) return cent;
  const novo = cent * 10 ** tecla.length + Number(tecla);
  return novo > MAXIMO_CENTAVOS ? cent : novo;
}

/** promessa = valor, ou renda * porcentagem / 100 (seção 5.1). Em centavos. */
export function promessaCentavos(plano) {
  if (!plano) return 0;
  if (plano.promessa_tipo === "percentual") {
    return Math.round((centavos(plano.renda) * Number(plano.promessa_valor)) / 100);
  }
  return centavos(plano.promessa_valor);
}

/** Dias que faltam no mês, contando hoje. */
export function diasQueFaltam(hoje) {
  const fim = ultimoDoMes(hoje);
  let n = 0;
  for (let d = hoje; d <= fim; d = somarDias(d, 1)) n++;
  return n;
}

/**
 * Quanto ainda posso gastar no mês de `hoje` (seção 5.1):
 *   posso_gastar = renda + entradas extras do mês - fixos ativos - promessa
 *                  - gastos anotados no mês - depósitos na caixinha acima da promessa
 *   por_dia      = posso_gastar / dias que faltam no mês (contando hoje)
 * Cor (seção 4.2): verde; amarelo quando resta menos de 20% da renda livre
 * (renda + entradas extras - fixos); vermelho quando negativo.
 * Tudo em centavos. plano null -> null (sem plano, não há o que calcular).
 */
export function possoGastar({ plano, fixos, gastos, entradas = [], depositos = [], hoje }) {
  if (!plano) return null;
  const mes = primeiroDoMes(hoje);
  const fim = ultimoDoMes(hoje);
  const doMes = (lista) => lista.filter((x) => x.data >= mes && x.data <= fim).reduce((s, x) => s + centavos(x.valor), 0);
  const renda = centavos(plano.renda);
  const totalFixos = fixos.filter((f) => f.ativo).reduce((s, f) => s + centavos(f.valor), 0);
  // A promessa em % é sobre a renda; as entradas extras não mudam a promessa.
  const promessa = promessaCentavos(plano);
  const gasto = doMes(gastos);
  // Entradas extras do mês (seção 5.1): somam no que dá para gastar.
  const extras = doMes(entradas);
  // Depósitos na caixinha acima da promessa (Etapa 5): o que passou da
  // promessa saiu do dinheiro do mês. depositos = os meus do mês que contam
  // como guardado (sem rendimento, retirada nem saldo inicial).
  const guardado = doMes(depositos);
  const alemDaPromessa = Math.max(0, guardado - promessa);
  const posso = renda + extras - totalFixos - promessa - gasto - alemDaPromessa;
  const dias = diasQueFaltam(hoje);
  // Renda livre = renda + entradas extras − gastos fixos (base do amarelo).
  const livre = renda + extras - totalFixos;
  const cor = posso < 0 ? "vermelho" : posso < 0.2 * livre ? "amarelo" : "verde";
  return {
    renda, extras, fixos: totalFixos, promessa, gasto, guardado, alemDaPromessa, posso, livre, cor,
    diasQueFaltam: dias,
    // Por dia: só faz sentido com saldo positivo.
    porDia: posso > 0 ? Math.floor(posso / dias) : 0,
  };
}

/** Total por categoria, do maior para o menor. Sem categoria -> "Sem categoria". */
export function totaisPorCategoria(gastos) {
  const mapa = new Map();
  for (const g of gastos) {
    const c = g.categoria || "Sem categoria";
    mapa.set(c, (mapa.get(c) ?? 0) + centavos(g.valor));
  }
  return [...mapa].map(([categoria, total]) => ({ categoria, total })).sort((a, b) => b.total - a.total);
}

/** "dezembro" a partir de "2026-12-01". */
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho",
  "agosto", "setembro", "outubro", "novembro", "dezembro"];
export function nomeDoMes(iso) {
  return MESES[+iso.slice(5, 7) - 1];
}
