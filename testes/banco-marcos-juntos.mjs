// Marcos com o mesmo valor são uma fase só (migração 20261229000000).
// * Um marco de cada pessoa em R$ 15.000: os dois são atingidos juntos e cada
//   pessoa recebe UM aviso, que fala da mensagem do outro e da própria.
// * Depois de atingido (mesmo com retirada), não dá para criar ou mudar um
//   marco para esse valor: as mensagens de uma fase abrem juntas.
import { criarBanco, papeis, placar, erro, G, A } from "./_banco.mjs";

const { db } = await criarBanco();
const como = papeis(db);
const { confere, fim } = placar();
const sql = async (q, p) => (await db.query(q, p)).rows;

await sql(`update public.perfis set nome = 'Gabriel' where id = $1`, [G]);
await sql(`update public.perfis set nome = 'Ana' where id = $1`, [A]);
const grupo = (await como(G, "select * from public.criar_grupo('Gabriel e Ana')"))[0];
await como(A, "select * from public.entrar_no_grupo($1)", [grupo.codigo_convite]);
const cx = (await como(G, "select public.salvar_caixinha('Nossa', 30000, '2027-12-25', 1250) as id"))[0].id;
await sql("insert into public.depositos (caixinha_id, usuario_id, valor, tipo, data, inicial) values ($1, $2, 10000, 'deposito', '2026-12-26', true)", [cx, G]);

const mov = (uid, valor, tipo = "deposito") =>
  como(uid, "insert into public.depositos (caixinha_id, valor, tipo, data) values ($1, $2, $3, '2027-01-05') returning id", [cx, valor, tipo]);
const criarMarco = (uid, valor, mensagem) =>
  como(uid, "insert into public.marcos (caixinha_id, valor, mensagem) values ($1, $2, $3) returning id", [cx, valor, mensagem]);
const fila = () => sql("select usuario_id, chave, titulo, corpo, tag from public.notificacoes where tipo = 'marco' order by criado_em, usuario_id");

// ---- Um de cada pessoa no mesmo valor ----
const [mA] = await criarMarco(A, 15000, "Da Ana para os 15!");
await sql("update public.marcos set criado_em = now() - interval '1 minute' where id = $1", [mA.id]); // a da Ana é a primeira
const [mG] = await criarMarco(G, 15000, "Do Gabriel para os 15!");
await mov(A, 5000); // 15.000
let r = await sql("select id, atingido_em from public.marcos where valor = 15000");
confere("os dois marcos de R$ 15.000 são atingidos juntos (mesmo instante)",
  r.length === 2 && r.every((m) => m.atingido_em) && r[0].atingido_em.getTime() === r[1].atingido_em.getTime(), r);
r = await fila();
confere("um aviso só para cada pessoa (não um por marco)", r.length === 2 && new Set(r.map((n) => n.usuario_id)).size === 2, r);
const paraG = r.find((n) => n.usuario_id === G);
const paraA = r.find((n) => n.usuario_id === A);
confere("Gabriel: 'Ana deixou uma mensagem para você, e a sua também foi liberada'",
  paraG?.titulo === "Vocês chegaram a R$ 15.000! 🎉" &&
  paraG.corpo === "Ana deixou uma mensagem para você, e a sua também foi liberada. Toque para ler 💌", paraG);
confere("Ana: 'Gabriel deixou uma mensagem para você, e a sua também foi liberada'",
  paraA?.corpo === "Gabriel deixou uma mensagem para você, e a sua também foi liberada. Toque para ler 💌", paraA);
confere("a chave e a tag usam o primeiro marco da fase (o da Ana)",
  r.every((n) => n.chave === `marco:${mA.id}:${n.usuario_id}` && n.tag === `marco-${mA.id}`), r);
r = await como(G, "select id, mensagem from public.ver_marcos($1)", [cx]);
confere("Gabriel lê as duas mensagens", r.find((m) => m.id === mA.id)?.mensagem === "Da Ana para os 15!" && r.find((m) => m.id === mG.id)?.mensagem === "Do Gabriel para os 15!", r);
r = await como(A, "select id, mensagem from public.ver_marcos($1)", [cx]);
confere("Ana lê as duas mensagens", r.find((m) => m.id === mG.id)?.mensagem === "Do Gabriel para os 15!", r);

// ---- Valor já atingido: não ganha mensagem nova trancada ----
await mov(G, 3000, "retirada"); // 12.000: os 15 mil continuam atingidos
confere("depois de uma retirada, não dá para criar outro marco de R$ 15.000", erro(await criarMarco(G, 15000, "de novo"), "marco_valor_ja_atingido"));
const [m14] = await criarMarco(G, 14000, "14!");
confere("mas um valor ainda não atingido (R$ 14.000) pode", !!m14?.id, m14);
confere("e não dá para mudar um marco para R$ 15.000",
  erro(await como(G, "update public.marcos set valor = 15000 where id = $1", [m14.id]), "marco_valor_ja_atingido"));
confere("mudar só a mensagem de um marco não atingido continua podendo",
  (await como(G, "update public.marcos set mensagem = 'catorze!' where id = $1 returning id", [m14.id])).length === 1);

// ---- Duas mensagens da mesma pessoa no mesmo valor ----
await criarMarco(G, 20000, "Primeira dos 20");
await criarMarco(G, 20000, "Segunda dos 20");
const antes = (await fila()).length;
await mov(G, 8000); // 20.000 (passa também pelo de 14 mil)
r = (await fila()).slice(antes);
const de20 = r.filter((n) => n.titulo === "Vocês chegaram a R$ 20.000! 🎉");
confere("dois marcos do Gabriel em R$ 20.000: um aviso para cada pessoa", de20.length === 2, r);
confere("…Gabriel: 'Sua mensagem secreta foi liberada'", de20.find((n) => n.usuario_id === G)?.corpo === "Sua mensagem secreta foi liberada 💌");
confere("…Ana: 'Gabriel deixou uma mensagem para você'", de20.find((n) => n.usuario_id === A)?.corpo === "Gabriel deixou uma mensagem para você. Toque para ler 💌");
confere("o marco de R$ 14.000 (no mesmo depósito) tem o próprio aviso", r.filter((n) => n.titulo === "Vocês chegaram a R$ 14.000! 🎉").length === 2, r);

fim();
