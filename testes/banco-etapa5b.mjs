// Etapa 5b: marcos com mensagem secreta (seções 4.5, 6 e 7).
// * A mensagem do parceiro fica escondida até o marco ser atingido (nem
//   select, nem filtro, nem "returning" conseguem ler a coluna).
// * O movimento que faz a caixinha chegar ao valor marca o marco como
//   atingido e põe a notificação "marco" na fila para os dois (validade 24 h).
// * Retirada depois não "desatinge": a fase e a mensagem continuam liberadas.
import { criarBanco, papeis, placar, erro, G, A, C } from "./_banco.mjs";

const { db } = await criarBanco();
const como = papeis(db);
const { confere, fim } = placar();
const sql = async (q, p) => (await db.query(q, p)).rows; // como dono do banco (sem RLS)

await sql(`update public.perfis set nome = 'Gabriel' where id = $1`, [G]);
await sql(`update public.perfis set nome = 'Ana' where id = $1`, [A]);
await sql(`update public.perfis set nome = 'Carla' where id = $1`, [C]);
const grupo = (await como(G, "select * from public.criar_grupo('Gabriel e Ana')"))[0];
await como(A, "select * from public.entrar_no_grupo($1)", [grupo.codigo_convite]);
await como(C, "select * from public.criar_grupo('Outro')");
const cx = (await como(G, "select public.salvar_caixinha('Nossa', 30000, '2027-12-25', 1250) as id"))[0].id;
const cxCarla = (await como(C, "select public.salvar_caixinha('Da Carla', 5000, null, null) as id"))[0].id;

const mov = (uid, valor, tipo = "deposito", caixinha = cx) =>
  como(uid, "insert into public.depositos (caixinha_id, valor, tipo, data) values ($1, $2, $3, '2027-01-05') returning id", [caixinha, valor, tipo]);
const criarMarco = (uid, valor, mensagem, caixinha = cx) =>
  como(uid, "insert into public.marcos (caixinha_id, valor, mensagem) values ($1, $2, $3)", [caixinha, valor, mensagem]);
const marcos = (uid, caixinha = cx) => como(uid, "select * from public.ver_marcos($1)", [caixinha]);
const fila = () => sql("select usuario_id, chave, tipo, titulo, corpo, url, validade_segundos from public.notificacoes where tipo = 'marco' order by usuario_id, chave");

// Saldo inicial de exemplo: 10.000 (como o SQL dos dados iniciais faz).
await sql("insert into public.depositos (caixinha_id, usuario_id, valor, tipo, data, obs, inicial) values ($1, $2, 8000, 'deposito', '2026-12-26', 'saldo da planilha', true), ($1, $3, 2000, 'deposito', '2026-12-26', 'saldo da planilha', true)", [cx, G, A]);

// ---- Criar marcos ----
confere("anônimo não cria marco", erro(await criarMarco(null, 15000, "oi")));
confere("marco abaixo do saldo (a surpresa já chegou) é recusado", erro(await criarMarco(A, 9000, "oi"), "marco_ja_atingido"));
confere("marco igual ao saldo também", erro(await criarMarco(A, 10000, "oi"), "marco_ja_atingido"));
confere("marco acima da meta total é recusado", erro(await criarMarco(A, 30001, "oi"), "marco_acima_da_meta"));
confere("mensagem vazia é recusada", erro(await criarMarco(A, 15000, "   ")));
confere("não dá para escrever em nome de outra pessoa",
  erro(await como(A, "insert into public.marcos (caixinha_id, valor, mensagem, escrito_por) values ($1, 15000, 'x', $2)", [cx, G]), "permission denied"));
confere("não dá para criar marco já atingido",
  erro(await como(A, "insert into public.marcos (caixinha_id, valor, mensagem, atingido_em) values ($1, 15000, 'x', now())", [cx]), "permission denied"));
confere("Carla não cria marco na caixinha de Gabriel e Ana", erro(await criarMarco(C, 15000, "oi")));
let r = await criarMarco(A, 15000, "  Lembra da planilha? Chegamos nos 15 mil! Te amo 💛  ");
confere("Ana cria um marco de R$ 15.000 com mensagem secreta", Array.isArray(r), r);
r = await criarMarco(G, 20000, "Metade do caminho!");
confere("Gabriel cria um de R$ 20.000", Array.isArray(r), r);
r = await criarMarco(C, 1000, "só meu", cxCarla);
confere("Carla cria marco na caixinha dela", Array.isArray(r), r);
confere("pode criar marco na mesma caixinha com o mesmo valor do outro", Array.isArray(await criarMarco(G, 15000, "Também escrevi para os 15!")));

const [mA15] = (await sql("select id from public.marcos where escrito_por = $1", [A]));
const [mG20] = (await sql("select id from public.marcos where escrito_por = $1 and valor = 20000", [G]));
const [mG15] = (await sql("select id from public.marcos where escrito_por = $1 and valor = 15000", [G]));
r = (await sql("select mensagem, escrito_por from public.marcos where id = $1", [mA15.id]))[0];
confere("o dono vem do login e a mensagem é guardada sem espaços nas pontas",
  r.escrito_por === A && r.mensagem === "Lembra da planilha? Chegamos nos 15 mil! Te amo 💛", r);

// ---- A mensagem fica escondida (seção 7) ----
confere("ninguém lê a coluna mensagem direto na tabela (nem quem escreveu)",
  erro(await como(G, "select mensagem from public.marcos"), "permission denied") &&
  erro(await como(A, "select mensagem from public.marcos"), "permission denied") &&
  erro(await como(G, "select * from public.marcos"), "permission denied"));
confere("nem por filtro (adivinhar a mensagem)",
  erro(await como(G, "select id from public.marcos where mensagem like 'Lembra%'"), "permission denied"));
confere("nem pelo 'returning' de um update",
  erro(await como(A, "update public.marcos set valor = 16000 where id = $1 returning mensagem", [mA15.id]), "permission denied"));
r = await como(G, "select id, valor, escrito_por, atingido_em from public.marcos order by valor");
confere("Gabriel vê que os marcos existem (valor, quem escreveu, se foi atingido)", r.length === 3 && r.every((x) => x.atingido_em === null), r);
r = await marcos(G);
const doG = (lista, id) => lista.find((x) => x.id === id);
confere("ver_marcos: Gabriel NÃO lê a mensagem da Ana antes do marco", r.length === 3 && doG(r, mA15.id).mensagem === null, r);
confere("…mas lê as próprias mensagens", doG(r, mG20.id).mensagem === "Metade do caminho!" && doG(r, mG15.id).mensagem === "Também escrevi para os 15!");
confere("…em ordem de valor", r.map((x) => Number(x.valor)).join() === "15000,15000,20000", r.map((x) => x.valor));
r = await marcos(A);
confere("Ana lê a própria e não lê as do Gabriel", doG(r, mA15.id).mensagem?.startsWith("Lembra") && doG(r, mG20.id).mensagem === null && doG(r, mG15.id).mensagem === null, r);
confere("Carla não vê os marcos de Gabriel e Ana (nem pela função)",
  (await marcos(C)).length === 0 && (await como(C, "select id from public.marcos")).length === 1);
confere("anônimo não chama ver_marcos", erro(await marcos(null)));

// ---- Editar e apagar antes de atingir ----
confere("Gabriel não edita nem apaga o marco da Ana",
  (await como(G, "update public.marcos set mensagem = 'troquei' where id = $1 returning id", [mA15.id])).length === 0 &&
  (await como(G, "delete from public.marcos where id = $1 returning id", [mA15.id])).length === 0);
r = await como(A, "update public.marcos set valor = 14000, mensagem = 'Chegamos nos 14 mil! 💛' where id = $1 returning id", [mA15.id]);
confere("Ana edita o próprio marco (valor e mensagem)", r.length === 1, r);
confere("…mas não para um valor que a caixinha já tem", erro(await como(A, "update public.marcos set valor = 5000 where id = $1", [mA15.id]), "marco_ja_atingido"));
confere("ninguém marca como atingido na mão",
  erro(await como(A, "update public.marcos set atingido_em = now() where id = $1", [mA15.id]), "permission denied"));
confere("Gabriel apaga o segundo marco de 15 mil", (await como(G, "delete from public.marcos where id = $1 returning id", [mG15.id])).length === 1);

// ---- Atingir o marco ----
await mov(G, 1100);
confere("depósito que não chega ao marco: nada muda", (await fila()).length === 0 && (await marcos(G)).every((x) => x.atingido_em === null));
await mov(A, 1000, "retirada");
await mov(A, 2900); // 10.000 + 1.100 − 1.000 + 2.900 = 13.000
confere("ainda não (R$ 13.000)", (await fila()).length === 0);
const depA = (await mov(A, 1000))[0].id; // R$ 14.000: chega ao marco da Ana
r = await marcos(G);
confere("o depósito que chega aos R$ 14.000 marca o marco como atingido", !!doG(r, mA15.id).atingido_em && doG(r, mG20.id).atingido_em === null, r);
confere("…e agora Gabriel lê a mensagem da Ana", doG(r, mA15.id).mensagem === "Chegamos nos 14 mil! 💛", doG(r, mA15.id));
confere("…e continua lendo a própria (R$ 20.000)", doG(r, mG20.id).mensagem === "Metade do caminho!");
confere("Ana continua sem ler a do Gabriel (R$ 20.000, não atingido)", doG(await marcos(A), mG20.id).mensagem === null);
r = await fila();
const paraG = r.find((n) => n.usuario_id === G);
const paraA = r.find((n) => n.usuario_id === A);
confere("notificação 'marco' para os dois", r.length === 2 && !!paraG && !!paraA, r);
confere("…Gabriel: 'Vocês chegaram a R$ 14.000! 🎉' / 'Ana deixou uma mensagem para você'",
  paraG?.titulo === "Vocês chegaram a R$ 14.000! 🎉" && paraG.corpo === "Ana deixou uma mensagem para você. Toque para ler 💌", paraG);
confere("…Ana (quem escreveu): 'Sua mensagem secreta foi liberada'", paraA?.corpo === "Sua mensagem secreta foi liberada 💌", paraA);
confere("…abre a caixinha, validade de 24 h, chave marco:<marco>:<pessoa>",
  r.every((n) => n.url === "./#/dinheiro/caixinha" && n.validade_segundos === 86400 && n.chave === `marco:${mA15.id}:${n.usuario_id}`), r);
r = (await sql("select atingido_em from public.marcos where id = $1", [mA15.id]))[0].atingido_em;
await mov(G, 100);
confere("depósito seguinte não repete o aviso nem muda a data", (await fila()).length === 2 &&
  (await sql("select atingido_em from public.marcos where id = $1", [mA15.id]))[0].atingido_em.getTime() === r.getTime());

// ---- Retirada não "desatinge" (seção 4.5) ----
await mov(A, 3000, "retirada"); // volta para R$ 11.100
r = await marcos(G);
confere("depois de uma retirada abaixo do marco, ele continua atingido e a mensagem continua liberada",
  !!doG(r, mA15.id).atingido_em && doG(r, mA15.id).mensagem === "Chegamos nos 14 mil! 💛", doG(r, mA15.id));
confere("marco atingido não pode mais ser editado (nem por quem escreveu)",
  (await como(A, "update public.marcos set mensagem = 'outra' where id = $1 returning id", [mA15.id])).length === 0 &&
  (await como(A, "update public.marcos set valor = 30000 where id = $1 returning id", [mA15.id])).length === 0);
confere("Gabriel não apaga o marco atingido da Ana", (await como(G, "delete from public.marcos where id = $1 returning id", [mA15.id])).length === 0);
confere("apagar o depósito que bateu o marco também não desfaz", Array.isArray(await como(A, "delete from public.depositos where id = $1", [depA])) &&
  !!(await sql("select atingido_em from public.marcos where id = $1", [mA15.id]))[0].atingido_em);
confere("Ana (quem escreveu) apaga o próprio marco mesmo depois de atingido",
  (await como(A, "delete from public.marcos where id = $1 returning id", [mA15.id])).length === 1 &&
  !doG(await marcos(G), mA15.id));

// ---- Outros jeitos de chegar ao marco ----
// Agora: 11.100 − 1.000 (depósito apagado) = 10.100. Marco do Gabriel: 20.000.
const [ret] = await sql("select id from public.depositos where tipo = 'retirada' and valor = 3000");
await sql("update public.depositos set valor = 1000 where id = $1", [ret.id]); // 12.100
const [grande] = await mov(G, 7000, "rendimento"); // 19.100
confere("rendimento que não chega: nada", (await fila()).length === 2);
r = await como(G, "update public.depositos set valor = 7900 where id = $1 returning id", [grande.id]); // 20.000
confere("editar um movimento para mais também atinge (R$ 20.000)", r.length === 1 && !!doG(await marcos(A), mG20.id).atingido_em);
r = await fila();
confere("…e avisa os dois (Ana recebe 'Gabriel deixou uma mensagem para você')",
  r.length === 4 && r.some((n) => n.usuario_id === A && n.chave === `marco:${mG20.id}:${A}` && n.corpo.startsWith("Gabriel deixou")), r);
confere("Ana lê a mensagem do Gabriel", doG(await marcos(A), mG20.id).mensagem === "Metade do caminho!");
confere("valores com centavos no texto: R$ 12.500,50", (await sql("select public.formatar_reais(12500.5) as t"))[0].t === "R$ 12.500,50");

// Apagar uma retirada faz a caixinha subir: também pode atingir.
await criarMarco(G, 22000, "22!");
const [ret2] = await mov(A, 500, "retirada");
await mov(G, 2400); // 20.000 − 500 + 2.400 = 21.900
confere("ainda não (R$ 21.900)", (await marcos(G)).find((x) => Number(x.valor) === 22000).atingido_em === null);
await como(A, "delete from public.depositos where id = $1", [ret2.id]); // 22.400
confere("apagar uma retirada que leva a caixinha ao marco também atinge", !!(await marcos(G)).find((x) => Number(x.valor) === 22000).atingido_em);

// Caixinha da Carla: o marco dela é só dela, e só a avisa.
await mov(C, 1000, "deposito", cxCarla);
r = await sql("select n.usuario_id from public.notificacoes n join public.marcos m on n.chave like 'marco:' || m.id || ':%' where m.caixinha_id = $1", [cxCarla]);
confere("marco da Carla atingido avisa só a Carla (grupo dela)", r.length === 1 && r[0].usuario_id === C, r);

// ---- A fila sai pela Edge Function ----
r = await como("servico", "select * from public.preparar_notificacoes()");
confere("preparar_notificacoes entrega os avisos de marco", r.filter((n) => n.n_tipo === "marco").length >= 5, r.map((n) => n.n_tipo));

// ---- Permissões das funções internas ----
confere("ninguém chama as funções internas pelo app",
  erro(await como(G, "select public.saldo_da_caixinha($1)", [cx]), "permission denied") &&
  erro(await como(G, "select public.formatar_reais(1)"), "permission denied") &&
  erro(await como(null, "select * from public.marcos"), "permission denied"));
confere("apagar a caixinha apaga os marcos", Array.isArray(await sql("delete from public.caixinhas where id = $1", [cxCarla])) &&
  (await sql("select count(*)::int as n from public.marcos where caixinha_id = $1", [cxCarla]))[0].n === 0);

fim();
