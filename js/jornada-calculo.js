// Jornada da meta e marcos (seção 4.5, Etapa 5b). Funções puras, sem tela e
// sem Supabase. Valores em CENTAVOS.
//
// O caminho é uma "cobrinha" de mapa de fases: sobe de baixo (R$ 0) até o
// alto (a meta), em linhas retas e meias-voltas. Como ele é feito só de retas
// e semicírculos, dá para achar o ponto exato de qualquer fração do caminho
// sem medir nada na tela.
//
// Marco: { id, valor, escrito_por, atingido_em, mensagem }

/** Tamanho do desenho (viewBox do SVG). */
export const LARGURA = 320;
export const ALTURA = 300;

const R = 38; // raio das meias-voltas
const ESQ = 50;
const DIR = 270;
const FIM = 110; // x onde termina a última linha (a bandeira da meta)
const LINHAS = [262, 186, 110, 34]; // y de cada linha, de baixo para cima

// Trechos: { tipo: "reta", de: [x, y], ate: [x, y] } ou
//          { tipo: "volta", centro: [x, y], lado: 1 (direita) | -1 (esquerda) }
const TRECHOS = [
  { tipo: "reta", de: [ESQ, LINHAS[0]], ate: [DIR, LINHAS[0]] },
  { tipo: "volta", centro: [DIR, LINHAS[0] - R], lado: 1 },
  { tipo: "reta", de: [DIR, LINHAS[1]], ate: [ESQ, LINHAS[1]] },
  { tipo: "volta", centro: [ESQ, LINHAS[1] - R], lado: -1 },
  { tipo: "reta", de: [ESQ, LINHAS[2]], ate: [DIR, LINHAS[2]] },
  { tipo: "volta", centro: [DIR, LINHAS[2] - R], lado: 1 },
  { tipo: "reta", de: [DIR, LINHAS[3]], ate: [FIM, LINHAS[3]] },
];
const tamanho = (t) => (t.tipo === "reta" ? Math.abs(t.ate[0] - t.de[0]) : Math.PI * R);

/** Comprimento total do caminho, nas unidades do desenho. */
export const COMPRIMENTO = TRECHOS.reduce((s, t) => s + tamanho(t), 0);

/** O "d" do <path> do SVG, igual aos TRECHOS. */
export const CAMINHO_SVG =
  `M ${ESQ} ${LINHAS[0]} H ${DIR} A ${R} ${R} 0 0 0 ${DIR} ${LINHAS[1]} ` +
  `H ${ESQ} A ${R} ${R} 0 0 1 ${ESQ} ${LINHAS[2]} ` +
  `H ${DIR} A ${R} ${R} 0 0 0 ${DIR} ${LINHAS[3]} H ${FIM}`;

/** Ponto { x, y } do caminho numa fração de 0 (R$ 0) a 1 (a meta). */
export function pontoNaJornada(fracao) {
  let resta = Math.max(0, Math.min(1, fracao)) * COMPRIMENTO;
  for (const t of TRECHOS) {
    const l = tamanho(t);
    if (resta <= l || t === TRECHOS.at(-1)) {
      const p = Math.min(1, resta / l);
      if (t.tipo === "reta") {
        return { x: t.de[0] + (t.ate[0] - t.de[0]) * p, y: t.de[1] };
      }
      // Meia-volta de baixo para cima: começa embaixo do centro (ângulo 90°)
      // e termina em cima (−90°), passando pelo lado de fora.
      const angulo = Math.PI / 2 - Math.PI * p;
      return { x: t.centro[0] + t.lado * R * Math.cos(angulo), y: t.centro[1] + R * Math.sin(angulo) };
    }
    resta -= l;
  }
  return { x: FIM, y: LINHAS[3] };
}

/** Até onde vai o desenho: a meta, ou um marco maior que ela (se a meta baixou depois). */
export function escalaDaJornada(meta, marcos = []) {
  return Math.max(meta, ...marcos.map((m) => m.valor));
}

/** Fração do caminho de um valor (0 a 1). */
export function fracaoDe(valor, escala) {
  if (!escala || escala <= 0) return 0;
  return Math.max(0, Math.min(1, valor / escala));
}

/**
 * Frações dos marcos no caminho, na ordem recebida (já em ordem de valor).
 * Marcos muito perto um do outro (ou do início e da meta) ficam afastados
 * pelo menos `minimo`, para os círculos não ficarem um em cima do outro.
 */
export function fracoesDosMarcos(valores, escala, minimo = 0.05) {
  const f = valores.map((v) => fracaoDe(v, escala));
  for (let i = 0; i < f.length; i++) f[i] = Math.max(f[i], (i ? f[i - 1] : 0) + minimo);
  for (let i = f.length - 1; i >= 0; i--) f[i] = Math.min(f[i], (i < f.length - 1 ? f[i + 1] : 1) - minimo);
  return f.map((x) => Math.max(0, Math.min(1, x)));
}

/** O próximo marco a atingir (o de menor valor ainda não atingido), ou null. */
export function proximoMarco(marcos) {
  return marcos.filter((m) => !m.atingido_em).sort((a, b) => a.valor - b.valor)[0] ?? null;
}

/**
 * Marcos do mesmo valor (um de cada pessoa, por exemplo) viram uma fase só no
 * caminho, com as mensagens juntas. Devolve [{ valor, marcos, atingida }] em
 * ordem de valor; dentro da fase, na ordem de criação. O banco atinge os
 * marcos do mesmo valor juntos, então a fase toda abre de uma vez.
 */
export function agruparFases(marcos) {
  const porValor = new Map();
  const ordenados = [...marcos].sort((a, b) => a.valor - b.valor || String(a.criado_em ?? "").localeCompare(String(b.criado_em ?? "")));
  for (const m of ordenados) {
    if (!porValor.has(m.valor)) porValor.set(m.valor, []);
    porValor.get(m.valor).push(m);
  }
  return [...porValor].map(([valor, lista]) => ({ valor, marcos: lista, atingida: lista.some((m) => m.atingido_em) }));
}

/** A próxima fase a atingir, ou null. */
export function proximaFase(marcos) {
  return agruparFases(marcos).find((f) => !f.atingida) ?? null;
}

/** Marcos atingidos que esta pessoa ainda não viu comemorados. */
export function marcosNovos(marcos, vistos) {
  return marcos.filter((m) => m.atingido_em && !vistos.has(m.id));
}

/** "R$ 15 mil", "R$ 12,5 mil", "R$ 800": para os rótulos curtos do caminho. */
export function reaisCurto(cent) {
  const r = Math.round(cent / 100);
  if (Math.abs(r) < 1000) return `R$ ${r}`;
  const mil = Math.round(r / 100) / 10;
  return `R$ ${String(mil).replace(".", ",")} mil`;
}
