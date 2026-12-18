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

/**
 * O hábito "vale" no dia para essa pessoa se o dia da semana está marcado
 * para ela e o dia não é anterior à entrada dela no hábito.
 * participante: { dias_semana: number[], inicio: "AAAA-MM-DD" }
 */
export function vale(participante, iso) {
  return iso >= participante.inicio && participante.dias_semana.includes(diaDaSemana(iso));
}

/**
 * Sequência atual: dias seguidos que valiam e foram feitos. Dias que não
 * valem não quebram nem contam (nem quando são "dia extra"). Hoje, se ainda
 * não foi feito, não quebra (o dia não acabou).
 * feitos: Set de "AAAA-MM-DD".
 */
export function sequencia(participante, feitos, hoje) {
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

/**
 * Porcentagem do mês = feitos / dias que valiam até hoje.
 * Hoje só entra na conta depois de feito: assim a porcentagem não cai toda
 * manhã só porque o dia ainda está começando.
 * mes: "AAAA-MM-01". Para meses passados, conta o mês inteiro.
 * Dias extras (feitos em dia que não vale) só são contados à parte: não
 * entram na porcentagem.
 * Devolve { feitos, valiam, porcentagem, extras } (porcentagem null se nenhum dia valia).
 */
export function resumoDoMes(participante, feitosSet, mes, hoje) {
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
  return { feitos, valiam, porcentagem: valiam ? Math.round((100 * feitos) / valiam) : null, extras };
}

/** Feito num dia que não estava nos dias escolhidos. */
export function ehDiaExtra(participante, iso, feitosSet) {
  return feitosSet.has(iso) && !participante.dias_semana.includes(diaDaSemana(iso));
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

/** "07:00:00" -> "07:00" */
export function horaCurta(horario) {
  return horario ? horario.slice(0, 5) : "";
}
