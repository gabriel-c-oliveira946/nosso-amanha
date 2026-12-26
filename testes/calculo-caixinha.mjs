// Contas da caixinha (js/caixinha-calculo.js): saldo, histórico mês a mês
// sem contar o déficit duas vezes (seção 5.2), promessas x meta e "Sugerir
// divisão" (seção 5.4). Também o desconto no "Posso gastar" (seção 5.1).
import * as c from "../js/caixinha-calculo.js";
import { possoGastar } from "../js/dinheiro-calculo.js";

let f = 0;
function ok(nome, obtido, esperado) {
  const passou = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!passou) f++;
  console.log((passou ? "ok   " : "FALHA") + " " + nome + (passou ? "" : `  -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`));
}
const G = "g", A = "a";
const m = (usuario_id, valor, tipo, data, extra = {}) => ({ usuario_id, valor, tipo, data, obs: null, inicial: false, ...extra });

// ---- Saldo ----
const movs = [
  m(G, 8000, "deposito", "2026-12-25", { inicial: true, obs: "saldo da planilha" }),
  m(A, 1500, "deposito", "2026-12-25", { inicial: true, obs: "saldo da planilha" }),
  m(G, 1100, "deposito", "2026-12-26"), m(A, 20, "deposito", "2026-12-27"),
  m(G, 1100, "deposito", "2027-01-05"), m(A, 300, "deposito", "2027-01-20"),
  m(G, 1100, "deposito", "2027-02-05"), m(A, 150, "deposito", "2027-02-20"),
  m(G, 1400, "deposito", "2027-03-05"), m(G, 50, "rendimento", "2027-03-31"), m(A, 200, "retirada", "2027-03-15", { obs: "imprevisto" }),
];
ok("saldo = depósitos + rendimentos − retiradas (com o saldo inicial)", c.saldo(movs), 800000 + 150000 + 112000 + 140000 + 125000 + 140000 + 5000 - 20000);
const porPessoa = c.saldoPorPessoa(movs, [G, A, "outro"]);
ok("saldo de cada um (quem não guardou fica com zero)", [porPessoa.get(G), porPessoa.get(A), porPessoa.get("outro")],
  [800000 + 110000 * 3 + 140000 + 5000, 150000 + 2000 + 30000 + 15000 - 20000, 0]);
ok("só depósito que não é saldo inicial conta como guardado", movs.filter(c.ehGuardado).length, 7);
ok("barra de progresso: 25% e nunca passa de 100 nem fica negativa", [c.progresso(750000, 3000000), c.progresso(4000000, 3000000), c.progresso(-5, 3000000), c.progresso(10, 0)], [25, 100, 0, 0]);

// ---- Meta mensal com histórico ----
const metas = [{ mes: "2026-12-01", valor: 1250 }, { mes: "2027-03-01", valor: 1400 }];
ok("meta do mês: a mais recente até o mês", [c.metaDoMes(metas, "2026-11-01"), c.metaDoMes(metas, "2026-12-01"), c.metaDoMes(metas, "2027-02-01"), c.metaDoMes(metas, "2027-05-01")],
  [null, 125000, 125000, 140000]);
ok("linha 'sem meta' a partir de um mês", c.metaDoMes([...metas, { mes: "2027-04-01", valor: null }], "2027-06-01"), null);

// ---- Histórico (seção 5.2): começa no mês seguinte ao da criação ----
const caixinha = { inicio: "2026-12-01" };
ok("o histórico começa no mês seguinte ao da criação", c.inicioDoHistorico(caixinha), "2027-01-01");
const h = c.historico({ caixinha, metas, movimentos: movs, hoje: "2027-04-10" });
ok("um mês por linha, de janeiro (dezembro, o mês da criação, fica fora) até o mês atual", h.map((x) => x.mes), ["2027-01-01", "2027-02-01", "2027-03-01", "2027-04-01"]);
ok("janeiro: guardou 1.400 de 1.250; os depósitos de dezembro não entram na conta: +150, acima", [h[0].guardado, h[0].meta, h[0].diferenca, h[0].situacao], [140000, 125000, 15000, "acima"]);
ok("fevereiro: guardou 1.250 = meta; acumulado continua +150", [h[1].guardado, h[1].diferenca, h[1].situacao], [125000, 15000, "acima"]);
ok("março: meta nova de 1.400; rendimento e retirada à parte, fora do guardado", [h[2].meta, h[2].guardado, h[2].rendimentos, h[2].retiradas, h[2].diferenca], [140000, 140000, 5000, 20000, 15000]);
ok("abril (mês atual) sem nada ainda: 'andamento', não 'abaixo'", [h[3].guardado, h[3].diferenca, h[3].situacao], [0, 15000 - 140000, "andamento"]);
const deficit = c.historico({ caixinha, metas, hoje: "2027-03-05",
  movimentos: [m(G, 1000, "deposito", "2027-01-10"), m(G, 1500, "deposito", "2027-02-10")] });
ok("janeiro abaixo (−250)", [deficit[0].diferenca, deficit[0].situacao], [-25000, "abaixo"]);
ok("fevereiro: a meta continua 1.250 (o déficit NÃO é somado na meta)", deficit[1].meta, 125000);
ok("fevereiro: guardou 1.500; acumulado 2.500 − 2.500 = 0: 'esperado'", [deficit[1].diferenca, deficit[1].situacao], [0, "esperado"]);
ok("março (atual): em andamento", deficit[2].situacao, "andamento");
ok("ainda no mês da criação: histórico vazio", c.historico({ caixinha, metas, movimentos: [m(G, 1000, "deposito", "2026-12-10")], hoje: "2026-12-20" }), []);
const comDezembro = c.historico({ caixinha, metas, hoje: "2027-01-10", movimentos: [m(G, 1000, "deposito", "2026-12-10"), m(G, 500, "deposito", "2027-01-05")] });
ok("o que foi guardado no mês da criação não entra na conta", [comDezembro.length, comDezembro[0].guardado, comDezembro[0].diferenca], [1, 50000, 50000 - 125000]);
const semMeta = c.historico({ caixinha, metas: [], movimentos: [m(G, 100, "deposito", "2027-01-10")], hoje: "2027-01-20" });
ok("sem meta mensal: mostra o guardado, sem situação", [semMeta[0].guardado, semMeta[0].diferenca, semMeta[0].situacao], [10000, null, "sem_meta"]);
ok("depósito com data futura fica fora do histórico", c.historico({ caixinha, metas, movimentos: [m(G, 500, "deposito", "2027-01-25")], hoje: "2027-01-20" })[0].guardado, 0);
ok("sem caixinha, sem histórico", c.historico({ caixinha: null, metas, movimentos: movs, hoje: "2027-01-01" }), []);
ok("guardado no mês: só depósitos até hoje, sem rendimento nem saldo inicial",
  [c.guardadoNoMes(movs, "2027-03-31"), c.guardadoNoMes(movs, "2026-12-26")], [140000, 110000]);

// ---- Promessas x meta e "Sugerir divisão" (seção 5.4) ----
ok("promessas 1.100 + 20 < 1.250: faltam 130", c.compararPromessas(125000, [110000, 2000]), { soma: 112000, falta: 13000, noCaminho: false });
ok("soma igual à meta: no caminho", c.compararPromessas(125000, [110000, 15000]), { soma: 125000, falta: 0, noCaminho: true });
ok("sem meta mensal: nada a comparar", c.compararPromessas(null, [1, 2]), null);
ok("exemplo da especificação: meta 1.400, livres 1.400 e 700 -> 933 e 467", c.sugerirDivisao(140000, 140000, 70000), [93300, 46700]);
ok("arredonda para o real mais próximo e a soma fecha na meta", c.sugerirDivisao(125000, 250000, 150000), [78100, 46900]);
ok("renda livre negativa conta como zero", c.sugerirDivisao(125000, 300000, -5000), [125000, 0]);
ok("ninguém com renda livre: sem sugestão", c.sugerirDivisao(125000, 0, -1), null);
ok("depósitos acima da promessa", [c.alemDaPromessa([{ valor: 1000 }, { valor: 300 }], 110000), c.alemDaPromessa([{ valor: 500 }], 110000)], [20000, 0]);

// ---- "Posso gastar" com depósitos acima da promessa (seção 5.1) ----
const plano = { renda: 5000, promessa_tipo: "valor", promessa_valor: 1100 };
const base = possoGastar({ plano, fixos: [], gastos: [], hoje: "2026-12-20" });
const igual = possoGastar({ plano, fixos: [], gastos: [], depositos: [{ valor: 1100, data: "2026-12-05" }], hoje: "2026-12-20" });
const acima = possoGastar({ plano, fixos: [], gastos: [], hoje: "2026-12-20",
  depositos: [{ valor: 1100, data: "2026-12-05" }, { valor: 400, data: "2026-12-15" }, { valor: 999, data: "2026-11-30" }] });
ok("guardar a promessa não muda o 'Posso gastar' (ela já estava descontada)", [base.posso, igual.posso, igual.alemDaPromessa], [390000, 390000, 0]);
ok("guardar 400 além da promessa desconta 400 (depósito de novembro não conta)", [acima.guardado, acima.alemDaPromessa, acima.posso], [150000, 40000, 350000]);

// ---- Confirmação de valor alto (mais que o dobro da meta mensal) ----
ok("meta 1.250: 2.500 não pede, 2.500,01 pede", [c.valorAlto(250000, 125000), c.valorAlto(250001, 125000)], [false, true]);
ok("sem meta mensal (ou meta zero): nunca pede", [c.valorAlto(99999999, null), c.valorAlto(99999999, 0)], [false, false]);

console.log(f ? f + " FALHA(S)" : "Tudo certo.");
process.exit(f ? 1 : 0);
