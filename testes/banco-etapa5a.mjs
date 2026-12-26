// Etapa 5a: caixinha do casal. Tabelas caixinhas, metas_mensais e depositos,
// a função salvar_caixinha (com histórico da meta mensal) e o lembrete do dia
// de guardar, que só chega se a pessoa ainda não depositou no mês.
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
const mesAtual = (await como(G, "select date_trunc('month', public.hoje_para_mim())::date::text as m"))[0].m;

const salvarCaixinha = (uid, nome, total, prazo, mensal) =>
  como(uid, "select public.salvar_caixinha($1, $2, $3, $4) as id", [nome, total, prazo, mensal]);
const metas = (id) => sql("select mes::text, valor from public.metas_mensais where caixinha_id = $1 order by mes", [id]);

// ---- Criar e editar a caixinha ----
confere("anônimo não cria caixinha", erro(await como(null, "select public.salvar_caixinha('x', 1, null, null)")));
confere("meta total zero é recusada", erro(await salvarCaixinha(G, "Nossa", 0, null, null), "meta_total_invalida"));
confere("meta mensal zero é recusada (vazio = sem meta)", erro(await salvarCaixinha(G, "Nossa", 30000, null, 0), "meta_mensal_invalida"));
let r = await salvarCaixinha(G, "", 30000, "2027-12-25", 1250);
const cx = r[0]?.id;
confere("Gabriel cria a caixinha do grupo", !!cx, r);
r = (await como(A, "select * from public.caixinhas"))[0];
confere("…nome padrão 'Nossa caixinha', meta 30.000, prazo 25/12/2027, começa no mês atual",
  r?.nome === "Nossa caixinha" && r.meta_total === "30000.00" && r.prazo?.toISOString().startsWith("2027-12-25") && r.inicio?.toISOString().startsWith(mesAtual), r);
confere("…meta mensal de 1.250 a partir do mês atual", JSON.stringify(await metas(cx)) === JSON.stringify([{ mes: mesAtual, valor: "1250.00" }]));
r = await salvarCaixinha(A, "Nosso Amanhã", 32000, null, 1250);
confere("Ana edita a mesma caixinha (não cria outra)", r[0]?.id === cx && (await sql("select count(*)::int as n from public.caixinhas"))[0].n === 1, r);
confere("…sem mudar a meta mensal, não cria linha nova", (await metas(cx)).length === 1);
// Simula que a meta de 1.250 foi definida no mês passado.
await sql("update public.metas_mensais set mes = (date_trunc('month', $1::date) - interval '1 month')::date", [mesAtual]);
await salvarCaixinha(G, "Nosso Amanhã", 32000, null, 1400);
r = await metas(cx);
confere("mudar a meta mensal vale a partir deste mês; o mês passado continua com 1.250",
  r.length === 2 && r[0].valor === "1250.00" && r[1].mes === mesAtual && r[1].valor === "1400.00", r);
await salvarCaixinha(G, "Nosso Amanhã", 32000, null, 1300);
r = await metas(cx);
confere("mudar de novo no mesmo mês troca a linha do mês", r.length === 2 && r[1].valor === "1300.00", r);
await salvarCaixinha(G, "Nosso Amanhã", 30000, "2027-12-25", null);
confere("tirar a meta mensal grava 'sem meta' a partir deste mês", (await metas(cx))[1]?.valor === null);
await salvarCaixinha(G, "Nosso Amanhã", 30000, "2027-12-25", 1250);
r = await salvarCaixinha(C, "Da Carla", 500, null, null);
confere("Carla cria a caixinha do grupo dela, separada", !!r[0]?.id && r[0].id !== cx);
const cxCarla = r[0].id;
confere("Carla não vê a caixinha nem as metas de Gabriel e Ana",
  (await como(C, "select * from public.caixinhas")).length === 1 && (await como(C, "select * from public.metas_mensais where caixinha_id = $1", [cx])).length === 0);
confere("ninguém muda a caixinha direto na tabela (só pela função)",
  erro(await como(G, "update public.caixinhas set meta_total = 1"), "permission denied") &&
  erro(await como(G, "insert into public.metas_mensais (caixinha_id, mes, valor) values ($1, '2030-01-01', 1)", [cx]), "permission denied"));

// ---- Movimentos ----
const mov = (uid, valor, tipo, data, obs = null, caixinha = cx) =>
  como(uid, "insert into public.depositos (caixinha_id, valor, tipo, data, obs) values ($1, $2, $3, $4, $5) returning id, usuario_id, inicial", [caixinha, valor, tipo, data, obs]);
r = await mov(G, 1100, "deposito", "2026-12-20");
confere("Gabriel guarda (o dono vem do login; não é saldo inicial)", r[0]?.usuario_id === G && r[0].inicial === false, r);
const depG = r[0]?.id;
confere("rendimento e retirada também", Array.isArray(await mov(G, 12.3, "rendimento", "2026-12-21")) && Array.isArray(await mov(A, 50, "retirada", "2026-12-21", "imprevisto")));
confere("tipo inválido é recusado", erro(await mov(G, 10, "presente", "2026-12-21")));
confere("valor zero é recusado", erro(await mov(G, 0, "deposito", "2026-12-21")));
confere("obs vazia é recusada", erro(await mov(G, 10, "deposito", "2026-12-21", "")));
confere("não dá para registrar em nome da Ana",
  erro(await como(G, "insert into public.depositos (caixinha_id, usuario_id, valor, tipo, data) values ($1, $2, 10, 'deposito', '2026-12-21')", [cx, A]), "permission denied"));
confere("não dá para marcar como saldo inicial pelo app",
  erro(await como(G, "insert into public.depositos (caixinha_id, valor, tipo, data, inicial) values ($1, 10, 'deposito', '2026-12-21', true)", [cx]), "permission denied"));
confere("Carla não registra na caixinha de Gabriel e Ana", erro(await mov(C, 10, "deposito", "2026-12-21", null, cx)));
confere("Gabriel não registra na caixinha da Carla", erro(await mov(G, 10, "deposito", "2026-12-21", null, cxCarla)));
confere("Ana vê todos os movimentos da caixinha", (await como(A, "select * from public.depositos")).length === 3);
confere("Carla não vê nenhum", (await como(C, "select * from public.depositos")).length === 0);
confere("Ana não edita nem apaga o depósito do Gabriel",
  (await como(A, "update public.depositos set valor = 1 where id = $1 returning id", [depG])).length === 0 &&
  (await como(A, "delete from public.depositos where id = $1 returning id", [depG])).length === 0);
r = await como(G, "update public.depositos set valor = 1200, data = '2026-12-22', obs = 'décimo terceiro' where id = $1 returning valor", [depG]);
confere("Gabriel edita o próprio depósito (valor, data, obs)", r[0]?.valor === "1200.00", r);
confere("o tipo não muda depois de registrado", erro(await como(G, "update public.depositos set tipo = 'retirada' where id = $1", [depG]), "permission denied"));
confere("não dá para levar o movimento para outra caixinha", erro(await como(G, "update public.depositos set caixinha_id = $1 where id = $2", [cxCarla, depG]), "permission denied"));
confere("ninguém troca o dono", erro(await como(G, "update public.depositos set usuario_id = $1", [A]), "permission denied"));
confere("Gabriel apaga o próprio movimento", (await como(G, "delete from public.depositos where tipo = 'rendimento' returning id")).length === 1);
confere("anônimo não lê", erro(await como(null, "select * from public.depositos"), "permission denied"));

// ---- Dia de guardar: só se não houve depósito no mês ----
// 10/01/2027, 10h05 na Bahia. Gabriel guarda todo dia 10.
await sql("update public.perfis set dia_deposito = 10 where id = $1", [G]);
const agora = "2027-01-10T13:05:00Z";
const lembrete = async () => {
  await sql("delete from public.notificacoes where tipo = 'deposito'");
  const r = await como("servico", "select * from public.preparar_notificacoes($1)", [agora]);
  if (!Array.isArray(r)) { confere("preparar_notificacoes rodou sem erro", false, r); return []; }
  return r.filter((n) => n.n_tipo === "deposito" && n.n_usuario === G);
};
await sql("insert into public.depositos (caixinha_id, usuario_id, valor, tipo, data, obs, inicial) values ($1, $2, 8000.00, 'deposito', '2027-01-02', 'saldo da planilha', true)", [cx, G]);
confere("só o saldo inicial no mês: o lembrete chega", (await lembrete()).length === 1);
await sql("insert into public.depositos (caixinha_id, usuario_id, valor, tipo, data) values ($1, $2, 15, 'rendimento', '2027-01-05'), ($1, $2, 40, 'retirada', '2027-01-06')", [cx, G]);
confere("rendimento e retirada no mês não contam: o lembrete chega", (await lembrete()).length === 1);
await sql("insert into public.depositos (caixinha_id, usuario_id, valor, tipo, data) values ($1, $2, 300, 'deposito', '2027-01-15')", [cx, G]);
confere("depósito com data depois de hoje não conta", (await lembrete()).length === 1);
await sql("insert into public.depositos (caixinha_id, usuario_id, valor, tipo, data) values ($1, $2, 200, 'deposito', '2027-01-03')", [cx, A]);
confere("depósito da Ana não conta para o Gabriel", (await lembrete()).length === 1);
await sql("insert into public.depositos (caixinha_id, usuario_id, valor, tipo, data) values ($1, $2, 500, 'deposito', '2027-01-04')", [cx, G]);
confere("Gabriel já guardou em janeiro: o lembrete não chega", (await lembrete()).length === 0);

fim();
