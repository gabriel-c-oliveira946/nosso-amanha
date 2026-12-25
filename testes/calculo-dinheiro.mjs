import * as c from "../js/dinheiro-calculo.js";
let f = 0; const ok = (n, v, e) => { const b = JSON.stringify(v) === JSON.stringify(e); if (!b) f++; console.log((b ? "ok   " : "FALHA") + " " + n + (b ? "" : ` -> ${JSON.stringify(v)} esperado ${JSON.stringify(e)}`)); };
ok("centavos de número e de texto do banco", [c.centavos(45.9), c.centavos("1200.00"), c.centavos(0.1 + 0.2), c.centavos(null)], [4590, 120000, 30, 0]);
ok("formatar reais", [c.formatarReais(123456), c.formatarReais(0), c.formatarReais(-5000), c.formatarReais(5)], ["R$ 1.234,56", "R$ 0,00", "−R$ 50,00", "R$ 0,05"]);
ok("formatar número", [c.formatarNumero(350000), c.formatarNumero(6050)], ["3.500,00", "60,50"]);
ok("ler reais", ["3500", "3.500", "3.500,50", "3500,5", "3500.50", "R$ 1.200", "12.5", "1.234.567", "0,99", ""].map(c.lerReais),
  [350000, 350000, 350050, 350050, 350050, 120000, 1250, 123456700, 99, null]);
ok("ler reais recusa lixo", ["abc", "1,2,3", "-5", "12,345", "1.23.4"].map(c.lerReais), [null, null, null, null, null]);
ok("ler porcentagem", ["20", "12,5", "100", "101", "x", "15%"].map(c.lerPorcentagem), [20, 12.5, 100, null, null, 15]);
let v = 0; for (const t of ["1", "2", "3", "4"]) v = c.aplicarTecla(v, t);
ok("teclado: 1 2 3 4 -> R$ 12,34", v, 1234);
ok("teclado: 00 e apagar", [c.aplicarTecla(5, "00"), c.aplicarTecla(1234, "apagar"), c.aplicarTecla(0, "apagar")], [500, 123, 0]);
ok("teclado: não passa do máximo", c.aplicarTecla(999999999, "1"), 999999999);
ok("promessa em valor e em %", [c.promessaCentavos({ renda: 3500, promessa_tipo: "valor", promessa_valor: 900 }), c.promessaCentavos({ renda: 3500, promessa_tipo: "percentual", promessa_valor: 20 }), c.promessaCentavos({ renda: 3333.33, promessa_tipo: "percentual", promessa_valor: 12.5 }), c.promessaCentavos(null)], [90000, 70000, 41667, 0]);
ok("dias que faltam (contando hoje)", [c.diasQueFaltam("2026-12-20"), c.diasQueFaltam("2026-12-31"), c.diasQueFaltam("2027-02-01"), c.diasQueFaltam("2028-02-01")], [12, 1, 28, 29]);
const plano = { renda: 3500, promessa_tipo: "valor", promessa_valor: 900 };
const fixos = [{ valor: 1200, ativo: true }, { valor: 60.5, ativo: false }, { valor: 99.9, ativo: true }];
const gastos = [{ valor: 45.9, data: "2026-12-17" }, { valor: 200, data: "2026-12-01" }, { valor: 999, data: "2026-11-30" }, { valor: 10, data: "2027-01-01" }];
const r = c.possoGastar({ plano, fixos, gastos, hoje: "2026-12-20" });
// 350000 - (120000 + 9990) - 90000 - (4590 + 20000) = 105420; 12 dias -> 8785
ok("posso gastar = renda - fixos ativos - promessa - gastos do mês", [r.renda, r.fixos, r.promessa, r.gasto, r.posso], [350000, 129990, 90000, 24590, 105420]);
ok("por dia = posso / dias que faltam (12)", [r.diasQueFaltam, r.porDia], [12, 8785]);
ok("verde com bastante folga (renda livre 220.010; 20% = 44.002)", r.cor, "verde");
const am = c.possoGastar({ plano, fixos, gastos: [{ valor: 1000, data: "2026-12-10" }], hoje: "2026-12-20" });
ok("amarelo quando resta menos de 20% da renda livre", [am.posso, am.cor], [30010, "amarelo"]);
const vm = c.possoGastar({ plano, fixos, gastos: [{ valor: 1500, data: "2026-12-10" }], hoje: "2026-12-20" });
ok("vermelho quando negativo, e por dia zero", [vm.posso, vm.cor, vm.porDia], [-19990, "vermelho", 0]);
ok("exatamente 20% ainda é verde", c.possoGastar({ plano: { renda: 1000, promessa_tipo: "valor", promessa_valor: 0 }, fixos: [], gastos: [{ valor: 800, data: "2026-12-01" }], hoje: "2026-12-20" }).cor, "verde");
ok("sem plano não calcula", c.possoGastar({ plano: null, fixos, gastos, hoje: "2026-12-20" }), null);
ok("promessa em % no cálculo", c.possoGastar({ plano: { renda: 3000, promessa_tipo: "percentual", promessa_valor: 10 }, fixos: [], gastos: [], hoje: "2026-12-20" }).posso, 270000);
ok("totais por categoria, do maior para o menor", c.totaisPorCategoria([{ valor: 10, categoria: "Mercado" }, { valor: 5.5, categoria: null }, { valor: 20, categoria: "Mercado" }, { valor: 7, categoria: "Lazer" }]),
  [{ categoria: "Mercado", total: 3000 }, { categoria: "Lazer", total: 700 }, { categoria: "Sem categoria", total: 550 }]);
ok("nome do mês", c.nomeDoMes("2026-12-01"), "dezembro");
// Etapa 4.2: entradas extras do mês
const comExtra = c.possoGastar({ plano, fixos, gastos, hoje: "2026-12-20",
  entradas: [{ valor: 500, data: "2026-12-05" }, { valor: 80.5, data: "2026-12-20" }, { valor: 999, data: "2026-11-30" }, { valor: 7, data: "2027-01-01" }] });
ok("entradas extras do mês somam (só as de dezembro: 580,50)", [comExtra.extras, comExtra.posso], [58050, 105420 + 58050]);
ok("renda livre inclui as entradas extras", comExtra.livre, 350000 + 58050 - 129990);
ok("promessa em % não muda com entrada extra", c.possoGastar({ plano: { renda: 3000, promessa_tipo: "percentual", promessa_valor: 10 }, fixos: [], gastos: [], entradas: [{ valor: 1000, data: "2026-12-01" }], hoje: "2026-12-20" }).promessa, 30000);
// renda 1000, gastos 900: vermelho? não: 1000-900 = 100 (10% da livre 1000) -> amarelo; com entrada de 500: 600 de 1500 (40%) -> verde
const semEntrada = c.possoGastar({ plano: { renda: 1000, promessa_tipo: "valor", promessa_valor: 0 }, fixos: [], gastos: [{ valor: 900, data: "2026-12-02" }], hoje: "2026-12-20" });
const comEntrada = c.possoGastar({ plano: { renda: 1000, promessa_tipo: "valor", promessa_valor: 0 }, fixos: [], gastos: [{ valor: 900, data: "2026-12-02" }], entradas: [{ valor: 500, data: "2026-12-03" }], hoje: "2026-12-20" });
ok("uma entrada extra pode tirar do amarelo", [semEntrada.cor, comEntrada.cor, comEntrada.posso], ["amarelo", "verde", 60000]);
ok("sem entradas, 'extras' é zero", r.extras, 0);
console.log(f ? f + " FALHA(S)" : "Tudo certo.");
process.exit(f ? 1 : 0);
