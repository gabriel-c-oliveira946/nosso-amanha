// Regras de cálculo dos hábitos (seção 5.3). Funções puras, sem tela e sem
// Supabase. Datas sempre como texto "AAAA-MM-DD", já no fuso da pessoa.

const MS_DIA = 86400000;
const paraUTC = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const deUTC = (ms) => new Date(ms).toISOString().slice(0, 10);

/** "AAAA-MM-DD" de hoje no fuso dado. */
export function hojeNoFuso(fuso, agora = new Date()) {
  return dataNoFuso(agora, fuso);
}

/** Data ("AAAA-MM-DD") de um instante no fuso dado. */
export function dataNoFuso(instante, fuso) {
  // en-CA formata como AAAA-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(instante));
}

export function somarDias(iso, n) {
  return deUTC(paraUTC(iso) + n * MS_DIA);
}

/** 0 = domingo ... 6 = sábado. */
export function diaDaSemana(iso) {
  return new Date(paraUTC(iso)).getUTCDay();
}

export function primeiroDoMes(iso) {
  return iso.slice(0, 8) + "01";
}

export function ultimoDoMes(iso) {
  const [a, m] = [+iso.slice(0, 4), +iso.slice(5, 7)];
  return deUTC(Date.UTC(a, m, 0)); // dia 0 do mês seguinte
}

/** Soma meses a um "AAAA-MM-01". */
export function somarMeses(iso, n) {
  const [a, m] = [+iso.slice(0, 4), +iso.slice(5, 7)];
  return deUTC(Date.UTC(a, m - 1 + n, 1));
}

// Dois modos de frequência (seção 4.3), escolhidos por pessoa:
//   "dias"   (Em dias certos): dias_semana = os dias do hábito;
//   "semana" (Algumas vezes por semana): vezes_semana = meta na semana de
//            segunda a domingo; dias_semana = dias preferidos (só lembretes).
// participante: { frequencia, vezes_semana, dias_semana, inicio: "AAAA-MM-DD" }
// inicio = o primeiro dia que conta (ver inicioDoHabito).

export const ehSemanal = (participante) => participante.frequencia === "semana";

/**
 * Primeiro dia em que o hábito vale para a pessoa: o dia em que ela entrou
 * nele ou o "Começa em" que ela escolheu, o que vier depois. Antes disso, o
 * hábito não entra na porcentagem nem na sequência.
 */
export function inicioDoHabito(entrada, comecaEm) {
  return comecaEm && comecaEm > entrada ? comecaEm : entrada;
}

/** "2027-01-05" -> "05/01" */
export function diaEMes(iso) {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

/** "começa em 05/01" se o hábito ainda não começou para a pessoa; senão "". */
export function textoComecaEm(participante) {
  return participante.inicio > participante.hoje ? `começa em ${diaEMes(participante.inicio)}` : "";
}

// ---- Quantidade (Etapa 5.1) ----
// Cada pessoa escolhe como marcar: "sim_nao" (um toque = feito) ou
// "quantidade" (meta do dia e unidade; cada toque soma 1). Na quantidade, o
// dia só conta como feito ao chegar na meta (porcentagem, sequência, semana).

export const ehQuantidade = (participante) => participante?.medida === "quantidade";

/** Quanto precisa no dia para contar como feito (1 no "Sim ou não"). */
export const metaDoDia = (participante) => (ehQuantidade(participante) ? participante.meta_dia : 1);

/** "3 de 8 copos" */
export function textoQuantidade(participante, quantidade) {
  return `${quantidade} de ${participante.meta_dia} ${participante.unidade}`;
}

/** "8 copos por dia" (vazio no "Sim ou não"). */
export function descreverMeta(participante) {
  return ehQuantidade(participante) ? `${participante.meta_dia} ${participante.unidade} por dia` : "";
}

/** "Faltam 3 copos hoje" / "Falta 1 para a meta de 8 copos hoje" (como o lembrete). */
export function textoFalta(participante, quantidade) {
  const falta = participante.meta_dia - quantidade;
  if (falta <= 0) return "";
  return falta === 1
    ? `Falta 1 para a meta de ${participante.meta_dia} ${participante.unidade} hoje`
    : `Faltam ${falta} ${participante.unidade} hoje`;
}

/** Unidade "copo(s)" ou "copinho(s)": a tela Hoje mostra copinhos enchendo. */
export function ehDeCopos(participante) {
  return ehQuantidade(participante) && /^cop(o|os|inho|inhos)(\s|$)/i.test(participante.unidade.trim());
}

/** Segunda-feira da semana (segunda a domingo) que contém o dia. */
export function segundaDaSemana(iso) {
  return somarDias(iso, -((diaDaSemana(iso) + 6) % 7));
}

/**
 * O hábito "vale" no dia para essa pessoa se o dia não é anterior à entrada
 * dela no hábito e: no modo "dias", o dia da semana está marcado; no modo
 * "semana", qualquer dia conta.
 */
export function vale(participante, iso) {
  if (iso < participante.inicio) return false;
  return ehSemanal(participante) || participante.dias_semana.includes(diaDaSemana(iso));
}

/** Dias feitos na semana que começa na segunda dada, em ordem. */
function feitosDaSemana(feitosSet, segunda) {
  const dias = [];
  for (let i = 0; i < 7; i++) {
    const dia = somarDias(segunda, i);
    if (feitosSet.has(dia)) dias.push(dia);
  }
  return dias;
}

/**
 * Modo "semana": como está a semana do dia dado.
 * Devolve { feitas, meta, batida, extras } (extras = vezes além da meta).
 */
export function situacaoDaSemana(participante, feitosSet, iso) {
  const feitas = feitosDaSemana(feitosSet, segundaDaSemana(iso)).length;
  const meta = participante.vezes_semana;
  return { feitas, meta, batida: feitas >= meta, extras: Math.max(0, feitas - meta) };
}

/**
 * Sequência atual.
 * Modo "dias": dias seguidos que valiam e foram feitos. Dias que não valem
 * não quebram nem contam (nem quando são "dia extra"). Hoje, se ainda não foi
 * feito, não quebra (o dia não acabou).
 * Modo "semana": semanas seguidas batendo a meta. A semana atual conta se já
 * bateu; se ainda não, não quebra (a semana não acabou).
 * feitos: Set de "AAAA-MM-DD".
 */
export function sequencia(participante, feitos, hoje) {
  if (ehSemanal(participante)) return sequenciaDeSemanas(participante, feitos, hoje);
  let total = 0;
  let dia = feitos.has(hoje) ? hoje : somarDias(hoje, -1);
  while (dia >= participante.inicio) {
    if (participante.dias_semana.includes(diaDaSemana(dia))) {
      if (!feitos.has(dia)) break;
      total++;
    }
    dia = somarDias(dia, -1);
  }
  return total;
}

function sequenciaDeSemanas(participante, feitos, hoje) {
  const meta = participante.vezes_semana;
  let segunda = segundaDaSemana(hoje);
  let total = 0;
  if (feitosDaSemana(feitos, segunda).length >= meta) total++;
  segunda = somarDias(segunda, -7);
  // Semanas que terminaram antes da entrada no hábito não contam.
  while (somarDias(segunda, 6) >= participante.inicio) {
    if (feitosDaSemana(feitos, segunda).length < meta) break;
    total++;
    segunda = somarDias(segunda, -7);
  }
  return total;
}

/**
 * Semanas (segundas-feiras) que pertencem ao mês: as que têm a quinta-feira
 * no mês (regra ISO). Assim cada semana conta em um mês só, mesmo quando
 * atravessa a virada.
 */
export function semanasDoMes(mes) {
  const fim = ultimoDoMes(mes);
  const semanas = [];
  for (let seg = segundaDaSemana(mes); seg <= fim; seg = somarDias(seg, 7)) {
    const quinta = somarDias(seg, 3);
    if (quinta >= mes && quinta <= fim) semanas.push(seg);
  }
  return semanas;
}

/**
 * Porcentagem do mês.
 * Modo "dias": feitos / dias que valiam até hoje. Hoje só entra na conta
 * depois de feito: assim a porcentagem não cai toda manhã só porque o dia
 * ainda está começando. Dias extras (feitos em dia que não vale) só são
 * contados à parte.
 * Modo "semana": semanas em que a meta foi batida / semanas do mês até agora.
 * A semana atual só entra quando bater a meta ou terminar; a semana em que a
 * pessoa entrou no hábito (incompleta) só entra se bateu a meta. Vezes além
 * da meta são extras.
 * mes: "AAAA-MM-01". Para meses passados, conta o mês inteiro.
 * Devolve { feitos, valiam, porcentagem, extras, unidade } (porcentagem null
 * se nada contava ainda; unidade "dias" ou "semanas").
 */
export function resumoDoMes(participante, feitosSet, mes, hoje) {
  if (ehSemanal(participante)) return resumoDoMesEmSemanas(participante, feitosSet, mes, hoje);
  const fim = ultimoDoMes(mes) < hoje ? ultimoDoMes(mes) : hoje;
  let feitos = 0;
  let valiam = 0;
  let extras = 0;
  for (let dia = mes; dia <= fim; dia = somarDias(dia, 1)) {
    if (!vale(participante, dia)) {
      if (feitosSet.has(dia)) extras++;
      continue;
    }
    if (feitosSet.has(dia)) {
      feitos++;
      valiam++;
    } else if (dia !== hoje) {
      valiam++;
    }
  }
  return { feitos, valiam, porcentagem: valiam ? Math.round((100 * feitos) / valiam) : null, extras, unidade: "dias" };
}

function resumoDoMesEmSemanas(participante, feitosSet, mes, hoje) {
  const meta = participante.vezes_semana;
  let feitos = 0;
  let valiam = 0;
  for (const seg of semanasDoMes(mes)) {
    const dom = somarDias(seg, 6);
    if (seg > hoje || dom < participante.inicio) continue;
    const batida = feitosDaSemana(feitosSet, seg).length >= meta;
    const terminou = dom < hoje;
    const completa = seg >= participante.inicio;
    if (batida) {
      feitos++;
      valiam++;
    } else if (terminou && completa) {
      valiam++;
    }
  }
  // Extras: feitos no mês além da meta da própria semana.
  let extras = 0;
  const fim = ultimoDoMes(mes) < hoje ? ultimoDoMes(mes) : hoje;
  for (let dia = mes; dia <= fim; dia = somarDias(dia, 1)) {
    if (ehDiaExtra(participante, dia, feitosSet)) extras++;
  }
  return { feitos, valiam, porcentagem: valiam ? Math.round((100 * feitos) / valiam) : null, extras, unidade: "semanas" };
}

/**
 * Dia feito que conta como extra.
 * Modo "dias": feito num dia que não estava nos dias escolhidos.
 * Modo "semana": feito depois de a meta da semana já ter sido batida.
 */
export function ehDiaExtra(participante, iso, feitosSet) {
  if (!feitosSet.has(iso)) return false;
  if (!ehSemanal(participante)) return !participante.dias_semana.includes(diaDaSemana(iso));
  return feitosDaSemana(feitosSet, segundaDaSemana(iso)).indexOf(iso) >= participante.vezes_semana;
}

/** Só hoje e ontem podem ser marcados ou desmarcados (regra 5.3). */
export function podeMarcar(iso, hoje) {
  return iso === hoje || iso === somarDias(hoje, -1);
}

const NOMES_CURTOS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

/** "Todos os dias", "Dias de semana", "Fins de semana" ou "Seg, Qua, Sex". */
export function descreverDias(dias) {
  const d = [...dias].sort((a, b) => a - b).join();
  if (d === "0,1,2,3,4,5,6") return "Todos os dias";
  if (d === "1,2,3,4,5") return "Dias de semana";
  if (d === "0,6") return "Fins de semana";
  // Começa na segunda, como as pessoas costumam falar; domingo vai para o fim.
  return [...dias].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((n) => NOMES_CURTOS[n]).join(", ");
}

/**
 * "Seg, Qua, Sex" ou "3 vezes por semana · de preferência Seg, Qua, Sex".
 */
export function descreverFrequencia(participante) {
  if (!ehSemanal(participante)) return descreverDias(participante.dias_semana);
  const n = participante.vezes_semana;
  const vezes = n === 7 ? "Todos os dias da semana" : `${n} ${n === 1 ? "vez" : "vezes"} por semana`;
  if (!participante.dias_semana.length) return vezes;
  // "de preferência fins de semana", mas "de preferência Ter, Qui".
  const dias = descreverDias(participante.dias_semana);
  const frase = ["Todos os dias", "Dias de semana", "Fins de semana"].includes(dias) ? dias.toLowerCase() : dias;
  return `${vezes} · de preferência ${frase}`;
}

/** "07:00:00" -> "07:00" */
export function horaCurta(horario) {
  return horario ? horario.slice(0, 5) : "";
}

/**
 * Horários de lembrete de uma participação (Etapa 4.2: até 5), em ordem e
 * curtos: ["09:00", "14:00"]. Aceita também o campo antigo "horario".
 */
export function horariosDe(p) {
  const lista = Array.isArray(p?.horarios) ? p.horarios : p?.horario ? [p.horario] : [];
  return [...new Set(lista.filter(Boolean).map(horaCurta))].sort();
}

/** "09:00", "09:00 e 20:00", "09:00, 14:00 e 20:00". Vazio sem horários. */
export function descreverHorarios(p) {
  const h = horariosDe(p);
  return h.length <= 1 ? (h[0] ?? "") : `${h.slice(0, -1).join(", ")} e ${h.at(-1)}`;
}
