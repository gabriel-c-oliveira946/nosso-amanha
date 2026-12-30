// Contas da jornada da meta (js/jornada-calculo.js): ponto do caminho para
// cada valor, marcos afastados para não ficarem um em cima do outro,
// próximo marco, comemorações ainda não vistas e os rótulos curtos.
import * as j from "../js/jornada-calculo.js";

let f = 0;
function ok(nome, obtido, esperado) {
  const passou = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!passou) f++;
  console.log((passou ? "ok   " : "FALHA") + " " + nome + (passou ? "" : `  -> obtido ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`));
}
const arred = (p) => ({ x: Math.round(p.x), y: Math.round(p.y) });

// ---- Caminho ----
ok("comprimento: 3 retas de 220 + 1 de 160 + 3 meias-voltas de raio 38", Math.round(j.COMPRIMENTO), Math.round(820 + 3 * Math.PI * 38));
ok("R$ 0 fica no começo, embaixo à esquerda", arred(j.pontoNaJornada(0)), { x: 50, y: 262 });
ok("a meta fica no fim, em cima", arred(j.pontoNaJornada(1)), { x: 110, y: 34 });
ok("fora de 0..1 fica nas pontas", [arred(j.pontoNaJornada(-0.5)), arred(j.pontoNaJornada(2))], [{ x: 50, y: 262 }, { x: 110, y: 34 }]);
const fimDaReta1 = 220 / j.COMPRIMENTO;
ok("fim da primeira reta: embaixo à direita", arred(j.pontoNaJornada(fimDaReta1)), { x: 270, y: 262 });
const meioDaVolta = (220 + (Math.PI * 38) / 2) / j.COMPRIMENTO;
ok("meio da primeira meia-volta: o ponto mais à direita", arred(j.pontoNaJornada(meioDaVolta)), { x: 308, y: 224 });
const meioDaVoltaEsq = (440 + Math.PI * 38 * 1.5) / j.COMPRIMENTO;
ok("meio da segunda meia-volta: o ponto mais à esquerda", arred(j.pontoNaJornada(meioDaVoltaEsq)), { x: 12, y: 148 });
let sobe = true;
for (let i = 1, ant = j.pontoNaJornada(0); i <= 100; i++) {
  const p = j.pontoNaJornada(i / 100);
  if (p.y > ant.y + 1e-9) sobe = false; // nunca desce
  ant = p;
}
ok("o caminho só sobe (de R$ 0 até a meta)", sobe, true);
ok("o desenho do SVG usa os mesmos pontos", j.CAMINHO_SVG.startsWith("M 50 262 H 270") && j.CAMINHO_SVG.endsWith("H 110"), true);

// ---- Escala e frações ----
ok("escala = a meta", j.escalaDaJornada(3000000, [{ valor: 1500000 }]), 3000000);
ok("…ou um marco acima da meta (se a meta baixou depois)", j.escalaDaJornada(2000000, [{ valor: 2500000 }]), 2500000);
ok("fração do valor", [j.fracaoDe(1500000, 3000000), j.fracaoDe(-1, 3000000), j.fracaoDe(4000000, 3000000), j.fracaoDe(1, 0)], [0.5, 0, 1, 0]);
ok("marcos bem separados ficam no lugar certo", j.fracoesDosMarcos([1000000, 1500000, 2000000], 3000000).map((x) => +x.toFixed(3)), [0.333, 0.5, 0.667]);
ok("dois marcos no mesmo valor são afastados", j.fracoesDosMarcos([1500000, 1500000], 3000000).map((x) => +x.toFixed(3)), [0.5, 0.55]);
ok("marco colado no R$ 0 se afasta do começo", j.fracoesDosMarcos([10000], 3000000).map((x) => +x.toFixed(3)), [0.05]);
ok("marco igual à meta fica um pouco antes da bandeira", j.fracoesDosMarcos([2900000, 3000000], 3000000).map((x) => +x.toFixed(3)), [0.9, 0.95]);

// ---- Próximo marco e comemoração ----
const marcos = [
  { id: "a", valor: 1000000, atingido_em: "2027-01-05T12:00:00Z" },
  { id: "b", valor: 2000000, atingido_em: null },
  { id: "c", valor: 1500000, atingido_em: null },
];
ok("próximo marco = o menor ainda não atingido", j.proximoMarco(marcos)?.id, "c");
ok("sem marcos pela frente: null", j.proximoMarco([marcos[0]]), null);
ok("marco atingido aparece fora de ordem? não importa: depois de atingido, nunca é o próximo",
  j.proximoMarco([{ id: "x", valor: 500000, atingido_em: "2027-01-01" }, { id: "y", valor: 900000, atingido_em: null }])?.id, "y");
ok("comemoração: só os atingidos ainda não vistos", j.marcosNovos(marcos, new Set()).map((m) => m.id), ["a"]);
ok("…e nada depois de visto", j.marcosNovos(marcos, new Set(["a"])).length, 0);

// ---- Rótulos curtos ----
ok("R$ 15 mil, R$ 12,5 mil, R$ 30 mil, R$ 800, R$ 1 mil",
  [1500000, 1250000, 3000000, 80000, 100000].map(j.reaisCurto), ["R$ 15 mil", "R$ 12,5 mil", "R$ 30 mil", "R$ 800", "R$ 1 mil"]);

// ---- Marcos do mesmo valor: uma fase só ----
const mj = [
  { id: "g20", valor: 2000000, escrito_por: "G", criado_em: "3" },
  { id: "g15", valor: 1500000, escrito_por: "G", criado_em: "2" },
  { id: "a15", valor: 1500000, escrito_por: "A", criado_em: "1" },
  { id: "a10", valor: 1000000, escrito_por: "A", criado_em: "1", atingido_em: "x" },
];
ok("agruparFases: uma fase por valor, em ordem; dentro, na ordem de criação",
  j.agruparFases(mj).map((fs) => [fs.valor, fs.marcos.map((m) => m.id), fs.atingida]),
  [[1000000, ["a10"], true], [1500000, ["a15", "g15"], false], [2000000, ["g20"], false]]);
ok("proximaFase: a de R$ 15 mil, com as duas mensagens", j.proximaFase(mj)?.marcos.map((m) => m.id), ["a15", "g15"]);
ok("proximaFase: nenhuma quando tudo foi atingido", j.proximaFase([{ id: "x", valor: 1, atingido_em: "x" }]), null);
ok("agruparFases não muda a lista recebida", mj.map((m) => m.id), ["g20", "g15", "a15", "a10"]);

console.log(f ? `\n${f} FALHA(S)` : "\nTudo certo.");
process.exit(f ? 1 : 0);
