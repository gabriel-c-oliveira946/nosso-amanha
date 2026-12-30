// Partes usadas pelas telas Hoje e Hábitos: preparar os dados, marcar como
// feito, mensagens de incentivo e o botão "Dar um incentivo".
import {
  marcarFeito, desmarcarFeito, enviarAvisosAgora, carregarMeusIncentivos, darIncentivo, ajustarQuantidade,
} from "../supabase.js";
import {
  dataNoFuso, hojeNoFuso, vale, descreverFrequencia, descreverHorarios, ehSemanal, situacaoDaSemana,
  inicioDoHabito, textoComecaEm, metaDoDia, descreverMeta,
} from "../habitos-calculo.js";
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
 * Acrescenta a cada participante: nome, souEu, fuso, entrada (a data em que
 * entrou no hábito, no fuso dela), inicio (o primeiro dia que conta: a
 * entrada ou o "Começa em", o que vier depois) e hoje (no fuso dela). Eu
 * venho primeiro.
 */
export function prepararHabito(habito, ctx) {
  const eu = ctx.usuario.id;
  const participantes = habito.participantes
    .map((p) => {
      const fuso = fusoDe(ctx, p.usuario_id);
      const entrada = dataNoFuso(p.criado_em, fuso);
      return {
        ...p,
        nome: nomeDe(ctx, p.usuario_id),
        souEu: p.usuario_id === eu,
        fuso,
        entrada,
        inicio: inicioDoHabito(entrada, p.comeca_em ?? null),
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

/**
 * Set de "id|usuario|data" dos dias feitos, para consultar rápido. Num
 * hábito de quantidade (Etapa 5.1), só entra o dia que chegou na meta.
 * Cada dia guarda a meta que valia nele (r.meta): trocar de "Sim ou não"
 * para quantidade, ou mudar a meta, não desfaz os dias antigos. Sem r.meta,
 * vale a meta atual da pessoa (habitos).
 */
export function indiceDeRegistros(registros, habitos = []) {
  const metas = new Map();
  for (const h of habitos) for (const p of h.participantes) metas.set(`${h.id}|${p.usuario_id}`, metaDoDia(p));
  return new Set(registros
    .filter((r) => (r.quantidade ?? 1) >= (r.meta ?? metas.get(`${r.habito_id}|${r.usuario_id}`) ?? 1))
    .map((r) => `${r.habito_id}|${r.usuario_id}|${r.data}`));
}

/** Map "id|usuario|data" -> quantidade do dia (hábitos de quantidade). */
export function indiceDeQuantidades(registros) {
  return new Map(registros.map((r) => [`${r.habito_id}|${r.usuario_id}|${r.data}`, r.quantidade ?? 1]));
}
export const chave = (habitoId, usuarioId, data) => `${habitoId}|${usuarioId}|${data}`;

/** Datas ("AAAA-MM-DD") feitas por uma pessoa num hábito, a partir do índice. */
export function datasFeitas(feitos, habitoId, usuarioId) {
  const prefixo = `${habitoId}|${usuarioId}|`;
  const datas = new Set();
  for (const k of feitos) if (k.startsWith(prefixo)) datas.add(k.slice(prefixo.length));
  return datas;
}

/**
 * A pessoa ainda tem o hábito para fazer hoje? (é quando cabe um incentivo)
 *   modo "dias": hoje é dia do hábito e ela não marcou;
 *   modo "semana": ela não marcou hoje e a meta da semana não foi batida.
 * datas: Set das datas feitas por ela (precisa cobrir a semana atual).
 */
export function pendenteHoje(p, datas) {
  if (p.inicio > p.hoje || datas.has(p.hoje)) return false;
  if (ehSemanal(p)) return !situacaoDaSemana(p, datas, p.hoje).batida;
  return vale(p, p.hoje);
}

/**
 * "Seg, Qua, Sex · 07:00" ou "3 vezes por semana · de preferência Seg, Qua · 07:00".
 * Antes do "Começa em": "começa em 05/01 · Seg, Qua, Sex · 07:00".
 * Quantidade: "8 copos por dia · Todos os dias · 10:00 e 13:00".
 */
export function resumoDaAgenda(p) {
  return [textoComecaEm(p), descreverMeta(p), descreverFrequencia(p), descreverHorarios(p)].filter(Boolean).join(" · ");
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

// ---- Somar e tirar (hábito de quantidade, Etapa 5.1) ----

// Contagens com pedidos ainda a caminho, por "habito|usuario|data".
const contagens = new Map();

/**
 * Soma (delta 1) ou tira (delta −1) no meu dia, que está em `atual`. A tela
 * muda na hora: aoMudar(quantidade) atualiza os dados dela e redesenha. Os
 * pedidos vão um de cada vez, na ordem dos toques, e no fim a tela fica com
 * o que o servidor guardou (se algum falhar, volta).
 * Ao chegar na meta: a mensagem de incentivo e, no hábito "Nosso", o aviso
 * ao par (o banco o põe na fila; aqui só adiantamos o envio).
 */
export function ajustarContagem({ ctx, habito, data, delta, atual, aoMudar, osDoisFizeram = false, extra = false, mensagem = null }) {
  const k = chave(habito.id, ctx.usuario.id, data);
  const meta = metaDoDia(habito.meu);
  const antes = atual;
  const depois = Math.max(0, antes + delta);
  if (depois === antes) return;

  let c = contagens.get(k);
  if (!c) {
    c = { confirmado: antes, pendentes: 0, fila: Promise.resolve() };
    contagens.set(k, c);
  }
  let mostrado = depois;
  const aplicar = (q) => { mostrado = q; aoMudar(q); };
  aplicar(depois);
  const bateu = antes < meta && depois >= meta;
  if (bateu) aviso(mensagem ?? mensagemDeIncentivo(ctx, { osDoisFizeram, extra }));

  c.pendentes += 1;
  c.fila = c.fila
    .then(async () => {
      c.confirmado = await ajustarQuantidade(habito.id, data, depois - antes);
      if (bateu && habito.tipo === "compartilhado") enviarAvisosAgora();
    })
    .catch((e) => aviso(e.message, "erro"))
    .finally(() => {
      c.pendentes -= 1;
      if (c.pendentes) return;
      contagens.delete(k);
      if (mostrado !== c.confirmado) aplicar(c.confirmado);
    });
}

/**
 * Copinhos que vão enchendo (unidade "copos"): um por copo da meta (até 12),
 * cheios até a quantidade. novo: o último cheio enche com animação.
 */
export function copinhos(p, quantidade, { novo = false } = {}) {
  const meta = p.meta_dia;
  if (meta > 12) return "";
  const cheios = Math.min(quantidade, meta);
  const copos = Array.from({ length: meta }, (_, i) => {
    const classes = ["copinho", i < cheios && "cheio", novo && i === cheios - 1 && "novo"].filter(Boolean).join(" ");
    return `<svg class="${classes}" viewBox="0 0 20 24" aria-hidden="true"><path class="agua" d="M4.6 10h10.8l-1.1 10.5H5.7z"/><path class="borda" d="M3 3.5h14l-1.9 17.7a1 1 0 0 1-1 .8H5.9a1 1 0 0 1-1-.8z"/></svg>`;
  }).join("");
  const alem = quantidade > meta ? `<span class="copinhos-alem">+${quantidade - meta}</span>` : "";
  return `<span class="copinhos" role="img" aria-label="${quantidade} de ${meta} copos">${copos}${alem}</span>`;
}

// ---- "Dar um incentivo" (seção 4.2): no máximo 1 por hábito por dia ----

const chaveIncentivo = (habitoId, paraId) => `${habitoId}|${paraId}`;

/** Set "habito|para" dos incentivos que eu já dei hoje. Se falhar, vazio. */
export async function carregarIncentivadosHoje(ctx) {
  const hoje = hojeNoFuso(ctx.perfil.fuso_horario);
  try {
    const lista = await carregarMeusIncentivos(ctx.usuario.id, hoje);
    return new Set(lista.filter((i) => i.data === hoje).map((i) => chaveIncentivo(i.habito_id, i.para_usuario)));
  } catch {
    return new Set();
  }
}

const ICONE_CORACAO = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>`;

/**
 * O botão (ou "Incentivo enviado") para um hábito da pessoa `para`.
 * compacto: só o ícone de coração (lista de Hábitos).
 */
export function botaoIncentivo(habito, para, incentivados, { compacto = false } = {}) {
  const nome = escapar(para.nome || "seu par");
  if (incentivados.has(chaveIncentivo(habito.id, para.id))) {
    return compacto
      ? `<span class="coracao enviado" role="img" aria-label="Incentivo enviado para ${nome} hoje" title="Incentivo enviado">${ICONE_CORACAO}</span>`
      : `<span class="incentivo-enviado">Incentivo enviado 💛</span>`;
  }
  const rotulo = `Dar um incentivo para ${nome} em ${escapar(habito.nome)}`;
  return compacto
    ? `<button class="coracao" data-incentivo="${habito.id}" data-para="${para.id}" aria-label="${rotulo}" title="Dar um incentivo">${ICONE_CORACAO}</button>`
    : `<button class="botao secundario pequeno botao-incentivo" data-incentivo="${habito.id}" data-para="${para.id}" aria-label="${rotulo}">Dar um incentivo</button>`;
}

/**
 * Liga os botões de incentivo dentro de `caixa` (um ouvinte só, que funciona
 * mesmo depois de redesenhar). acharHabito(id) devolve o hábito; acharPessoa(id), a pessoa.
 */
export function ligarIncentivos(caixa, { incentivados, acharHabito, acharPessoa, compacto = false }) {
  caixa.addEventListener("click", (ev) => {
    const botao = ev.target.closest("[data-incentivo]");
    if (!botao || botao.disabled) return;
    ev.preventDefault();
    const habito = acharHabito(botao.dataset.incentivo);
    const para = acharPessoa(botao.dataset.para);
    const k = chaveIncentivo(habito.id, para.id);
    botao.disabled = true;
    if (!compacto) botao.textContent = "Enviando…";
    darIncentivo(habito.id, para.id)
      .then(() => {
        incentivados.add(k);
        aviso(`Incentivo enviado para ${para.nome || "seu par"} 💛`);
      })
      .catch((e) => {
        if (/já mandou/.test(e.message)) incentivados.add(k);
        aviso(e.message, incentivados.has(k) ? "" : "erro");
      })
      .finally(() => { botao.outerHTML = botaoIncentivo(habito, para, incentivados, { compacto }); });
  });
}

/** Ícone do botão de marcar. */
export const ICONE_CHECK = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 12.5 4 4 8-9"/></svg>`;

export function linkVoltar(href, texto = "Voltar") {
  return `<a class="voltar" href="${escapar(href)}">‹ ${escapar(texto)}</a>`;
}
