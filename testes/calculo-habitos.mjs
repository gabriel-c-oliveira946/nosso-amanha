import * as c from "../js/habitos-calculo.js";
let f = 0; const ok = (n, v, e) => { const b = JSON.stringify(v) === JSON.stringify(e); if (!b) f++; console.log((b ? "ok   " : "FALHA") + " " + n + (b ? "" : ` -> ${JSON.stringify(v)} esperado ${JSON.stringify(e)}`)); };
// 2026-12-18 é sexta (5)
ok("dia da semana", c.diaDaSemana("2026-12-18"), 5);
ok("somar dias atravessa o ano", c.somarDias("2026-12-31", 1), "2027-01-01");
ok("último do mês fevereiro bissexto", c.ultimoDoMes("2028-02-10"), "2028-02-29");
ok("somar meses", [c.somarMeses("2026-12-01", 1), c.somarMeses("2026-01-01", -1)], ["2027-01-01", "2025-12-01"]);
ok("data no fuso (23h UTC-3 ainda é o mesmo dia)", c.dataNoFuso("2026-12-19T01:30:00Z", "America/Bahia"), "2026-12-18");
const seg_qua_sex = { dias_semana: [1, 3, 5], inicio: "2026-11-01" };
const feitos = new Set(["2026-12-18", "2026-12-16", "2026-12-14", "2026-12-11"]); // sex, qua, seg, sex (falta qua 09? não: 12-09 qua não feito)
ok("sequência: dias de folga não quebram", c.sequencia(seg_qua_sex, feitos, "2026-12-18"), 4);
ok("sequência: hoje ainda não feito não quebra", c.sequencia(seg_qua_sex, new Set(["2026-12-16", "2026-12-14"]), "2026-12-18"), 2);
ok("sequência: dia que valia e faltou quebra", c.sequencia(seg_qua_sex, new Set(["2026-12-18", "2026-12-14"]), "2026-12-18"), 1);
ok("sequência: para no início do hábito", c.sequencia({ dias_semana: [0,1,2,3,4,5,6], inicio: "2026-12-17" }, new Set(["2026-12-17", "2026-12-18"]), "2026-12-18"), 2);
ok("sequência zero sem registros", c.sequencia(seg_qua_sex, new Set(), "2026-12-18"), 0);
// dezembro até 18: seg/qua/sex = 1,2? dez/2026: 1 ter. seg: 7,14; qua: 2,9,16; sex: 4,11,18 -> 8 dias
ok("mês: feitos/valiam com hoje feito", c.resumoDoMes(seg_qua_sex, feitos, "2026-12-01", "2026-12-18"), { feitos: 4, valiam: 8, porcentagem: 50, extras: 0, unidade: "dias" });
ok("mês: hoje não feito ainda não conta", c.resumoDoMes(seg_qua_sex, new Set(["2026-12-16"]), "2026-12-01", "2026-12-18"), { feitos: 1, valiam: 7, porcentagem: 14, extras: 0, unidade: "dias" });
ok("mês: começa no início do hábito", c.resumoDoMes({ dias_semana: [1,3,5], inicio: "2026-12-15" }, new Set(["2026-12-16"]), "2026-12-01", "2026-12-18"), { feitos: 1, valiam: 1, porcentagem: 100, extras: 0, unidade: "dias" });
ok("mês: registro em dia de folga não conta", c.resumoDoMes(seg_qua_sex, new Set(["2026-12-17"]), "2026-12-01", "2026-12-18").feitos, 0);
{
  // dias extras: qui 17 e sáb 12 feitos fora de seg/qua/sex
  const comExtras = new Set([...feitos, "2026-12-17", "2026-12-12"]);
  ok("dia extra não entra na porcentagem, é contado à parte", c.resumoDoMes(seg_qua_sex, comExtras, "2026-12-01", "2026-12-18"), { feitos: 4, valiam: 8, porcentagem: 50, extras: 2, unidade: "dias" });
  ok("dia extra não muda a sequência", c.sequencia(seg_qua_sex, comExtras, "2026-12-18"), 4);
  ok("dia extra não salva sequência quebrada", c.sequencia(seg_qua_sex, new Set(["2026-12-18", "2026-12-17", "2026-12-14"]), "2026-12-18"), 1);
  ok("dia extra hoje (sábado) não muda a sequência", c.sequencia(seg_qua_sex, new Set(["2026-12-19", "2026-12-18", "2026-12-16"]), "2026-12-19"), 2);
  ok("ehDiaExtra", [c.ehDiaExtra(seg_qua_sex, "2026-12-17", comExtras), c.ehDiaExtra(seg_qua_sex, "2026-12-18", comExtras), c.ehDiaExtra(seg_qua_sex, "2026-12-10", comExtras)], [true, false, false]);
}
ok("mês passado conta inteiro", c.resumoDoMes(seg_qua_sex, new Set(), "2026-11-01", "2026-12-18").valiam, 13);
ok("mês sem dias que valiam", c.resumoDoMes({ dias_semana: [1], inicio: "2026-12-18" }, new Set(), "2026-12-01", "2026-12-18").porcentagem, null);
ok("pode marcar hoje e ontem, não anteontem", [c.podeMarcar("2026-12-18","2026-12-18"), c.podeMarcar("2026-12-17","2026-12-18"), c.podeMarcar("2026-12-16","2026-12-18")], [true,true,false]);
ok("descrever dias", [c.descreverDias([0,1,2,3,4,5,6]), c.descreverDias([5,1,3]), c.descreverDias([6,0]), c.descreverDias([0,1])], ["Todos os dias","Seg, Qua, Sex","Fins de semana","Seg, Dom"]);

// ---- modo "Algumas vezes por semana" (semana de segunda a domingo) ----
const tres = { frequencia: "semana", vezes_semana: 3, dias_semana: [1, 3, 5], inicio: "2026-11-01" };
ok("segunda da semana (domingo 20/12 -> 14/12; segunda 14/12 -> 14/12)", [c.segundaDaSemana("2026-12-20"), c.segundaDaSemana("2026-12-14"), c.segundaDaSemana("2026-12-18")], ["2026-12-14", "2026-12-14", "2026-12-14"]);
ok("modo semana: qualquer dia vale (depois do início)", [c.vale(tres, "2026-12-19"), c.vale(tres, "2026-10-31")], [true, false]);
const sem = new Set(["2026-12-14", "2026-12-16", "2026-12-19", "2026-12-08", "2026-12-10"]);
ok("situação da semana: 3 de 3, batida", c.situacaoDaSemana(tres, sem, "2026-12-20"), { feitas: 3, meta: 3, batida: true, extras: 0 });
ok("situação da semana anterior: 2 de 3", c.situacaoDaSemana(tres, sem, "2026-12-09"), { feitas: 2, meta: 3, batida: false, extras: 0 });
ok("sábado no lugar de sexta conta normalmente (19/12 é sábado)", c.situacaoDaSemana(tres, sem, "2026-12-19").batida, true);
ok("sequência em semanas: atual batida, anterior não -> 1", c.sequencia(tres, sem, "2026-12-20"), 1);
const tresSemanas = new Set(["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-07", "2026-12-09", "2026-12-13", "2026-12-15"]);
ok("semana atual ainda não batida não quebra a sequência", c.sequencia(tres, tresSemanas, "2026-12-17"), 2);
ok("semana atual batida soma", c.sequencia(tres, new Set([...tresSemanas, "2026-12-16", "2026-12-17"]), "2026-12-17"), 3);
ok("sequência para na entrada no hábito", c.sequencia({ ...tres, inicio: "2026-12-07" }, tresSemanas, "2026-12-17"), 1);
ok("semanas do mês pela quinta-feira (dez/2026: 30/11 a 28/12)", c.semanasDoMes("2026-12-01"), ["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"]);
ok("semanas do mês (jan/2027 começa em 04/01)", c.semanasDoMes("2027-01-01"), ["2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25"]);
ok("porcentagem em semanas: 1 batida de 3 (30/11, 07/12 perdidas; 14/12 batida)", c.resumoDoMes(tres, sem, "2026-12-01", "2026-12-20"), { feitos: 1, valiam: 3, porcentagem: 33, extras: 0, unidade: "semanas" });
ok("semana atual não batida e não terminada fica fora da conta", c.resumoDoMes(tres, new Set(["2026-12-14"]), "2026-12-01", "2026-12-17"), { feitos: 0, valiam: 2, porcentagem: 0, extras: 0, unidade: "semanas" });
ok("domingo (último dia) ainda não terminou: semana fora da conta até bater", c.resumoDoMes(tres, new Set(["2026-12-14"]), "2026-12-01", "2026-12-20").valiam, 2);
ok("semana em que entrou no hábito (incompleta) só conta se bateu", [
  c.resumoDoMes({ ...tres, inicio: "2026-12-10" }, new Set(), "2026-12-01", "2026-12-17").valiam,
  c.resumoDoMes({ ...tres, inicio: "2026-12-10" }, new Set(["2026-12-10", "2026-12-11", "2026-12-12"]), "2026-12-01", "2026-12-17"),
], [0, { feitos: 1, valiam: 1, porcentagem: 100, extras: 0, unidade: "semanas" }]);
const comExtra = new Set(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-18"]);
ok("vezes além da meta contam como extra (a 4ª da semana)", [c.ehDiaExtra(tres, "2026-12-16", comExtra), c.ehDiaExtra(tres, "2026-12-18", comExtra)], [false, true]);
ok("extra no resumo do mês, sem mudar a porcentagem", c.resumoDoMes(tres, comExtra, "2026-12-01", "2026-12-20"), { feitos: 1, valiam: 3, porcentagem: 33, extras: 1, unidade: "semanas" });
ok("mês passado inteiro em semanas (nov/2026: 02, 09, 16, 23/11)", c.resumoDoMes(tres, new Set(), "2026-11-01", "2026-12-20").valiam, 4);
ok("descrever frequência", [
  c.descreverFrequencia(tres),
  c.descreverFrequencia({ frequencia: "semana", vezes_semana: 1, dias_semana: [] }),
  c.descreverFrequencia({ frequencia: "semana", vezes_semana: 2, dias_semana: [0, 6] }),
  c.descreverFrequencia({ frequencia: "dias", vezes_semana: null, dias_semana: [1, 3] }),
  c.descreverFrequencia({ frequencia: "semana", vezes_semana: 2, dias_semana: [2, 4] }),
  c.descreverFrequencia({ frequencia: "semana", vezes_semana: 4, dias_semana: [1, 2, 3, 4, 5] }),
  c.descreverFrequencia({ frequencia: "semana", vezes_semana: 1, dias_semana: [0] }),
  c.descreverFrequencia({ frequencia: "semana", vezes_semana: 7, dias_semana: [] }),
], ["3 vezes por semana · de preferência Seg, Qua, Sex", "1 vez por semana", "2 vezes por semana · de preferência fins de semana", "Seg, Qua",
    "2 vezes por semana · de preferência Ter, Qui", "4 vezes por semana · de preferência dias de semana", "1 vez por semana · de preferência Dom", "Todos os dias da semana"]);
// Etapa 4.2: até 5 horários
ok("horários: em ordem, curtos, sem repetição", c.horariosDe({ horarios: ["20:00:00", "09:00:00", "14:00:00", "09:00:00"] }), ["09:00", "14:00", "20:00"]);
ok("horários: aceita o campo antigo 'horario'", c.horariosDe({ horario: "07:00:00" }), ["07:00"]);
ok("horários: sem nenhum", [c.horariosDe({ horarios: [] }), c.horariosDe({}), c.horariosDe(null)], [[], [], []]);
ok("descrever horários (1, 2 e 3)", [
  c.descreverHorarios({ horarios: [] }), c.descreverHorarios({ horarios: ["09:00:00"] }),
  c.descreverHorarios({ horarios: ["20:00:00", "09:00:00"] }), c.descreverHorarios({ horarios: ["09:00", "14:00", "20:00"] }),
], ["", "09:00", "09:00 e 20:00", "09:00, 14:00 e 20:00"]);
// ---- "Começa em" ----
ok("inicioDoHabito: o que vier depois (entrada ou 'Começa em')", [
  c.inicioDoHabito("2026-12-01", "2027-01-04"), c.inicioDoHabito("2026-12-10", "2026-12-01"), c.inicioDoHabito("2026-12-01", null),
], ["2027-01-04", "2026-12-10", "2026-12-01"]);
ok("diaEMes", c.diaEMes("2027-01-04"), "04/01");
ok("textoComecaEm: só antes de começar", [
  c.textoComecaEm({ inicio: "2027-01-04", hoje: "2026-12-22" }), c.textoComecaEm({ inicio: "2026-12-22", hoje: "2026-12-22" }),
], ["começa em 04/01", ""]);
const comecaDia20 = { dias_semana: [0, 1, 2, 3, 4, 5, 6], inicio: c.inicioDoHabito("2026-12-01", "2026-12-20") };
const antesEDepois = new Set(["2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21"]);
ok("sequência não conta os dias antes do 'Começa em'", c.sequencia(comecaDia20, antesEDepois, "2026-12-22"), 2);
const r20 = c.resumoDoMes(comecaDia20, antesEDepois, "2026-12-01", "2026-12-22");
ok("porcentagem também não (2 de 2 = 100%; os de antes viram extras)", [r20.feitos, r20.valiam, r20.porcentagem, r20.extras], [2, 2, 100, 2]);
const semComeca = c.resumoDoMes({ frequencia: "semana", vezes_semana: 1, dias_semana: [], inicio: "2026-12-14" }, new Set(["2026-12-08"]), "2026-12-01", "2026-12-22");
ok("semanal: a semana feita antes do início (07 a 13/12) não conta; a de 14/12 conta e faltou", [semComeca.feitos, semComeca.valiam], [0, 1]);
// ---- Quantidade (Etapa 5.1) ----
const agua = { medida: "quantidade", meta_dia: 8, unidade: "copos" };
const simNao = { medida: "sim_nao", meta_dia: null, unidade: null };
ok("ehQuantidade", [c.ehQuantidade(agua), c.ehQuantidade(simNao), c.ehQuantidade({})], [true, false, false]);
ok("metaDoDia: a meta na quantidade, 1 no sim ou não", [c.metaDoDia(agua), c.metaDoDia(simNao), c.metaDoDia({})], [8, 1, 1]);
ok("textoQuantidade", c.textoQuantidade(agua, 3), "3 de 8 copos");
ok("descreverMeta", [c.descreverMeta(agua), c.descreverMeta(simNao)], ["8 copos por dia", ""]);
ok("textoFalta (igual ao lembrete)", [c.textoFalta(agua, 0), c.textoFalta(agua, 5), c.textoFalta(agua, 7), c.textoFalta(agua, 8), c.textoFalta(agua, 10)],
  ["Faltam 8 copos hoje", "Faltam 3 copos hoje", "Falta 1 para a meta de 8 copos hoje", "", ""]);
ok("ehDeCopos: copo, copos, copinhos, \"copos de 300 ml\"", ["copo", "Copos", "copinhos", " copos de 300 ml "].map((u) => c.ehDeCopos({ ...agua, unidade: u })), [true, true, true, true]);
ok("ehDeCopos: não para páginas, copeiro nem sim ou não", [c.ehDeCopos({ ...agua, unidade: "páginas" }), c.ehDeCopos({ ...agua, unidade: "copeiro" }), c.ehDeCopos(simNao)], [false, false, false]);
console.log(f ? f + " FALHA(S)" : "Tudo certo.");
process.exit(f ? 1 : 0);
