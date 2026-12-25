// Etapa 4.2: entradas extras do mês e até 5 horários de lembrete por hábito.
// Começa com o banco como estava na Etapa 3 (com um hábito de horário único),
// roda a migração 4.2 e confere a conversão, as regras e os lembretes.
import { readFileSync } from "node:fs";
import { criarBanco, papeis, placar, erro, PASTA_MIGRACOES, G, A, C } from "./_banco.mjs";

const MIGRACAO = "20261225000000_etapa4_2_entradas_horarios.sql";
const { db } = await criarBanco({ pular: [MIGRACAO] });
const como = papeis(db);
const { confere, fim } = placar();
const sql = async (q, p) => (await db.query(q, p)).rows;

await sql(`update public.perfis set nome = 'Gabriel' where id = $1`, [G]);
await sql(`update public.perfis set nome = 'Ana' where id = $1`, [A]);
const grupo = (await como(G, "select * from public.criar_grupo('Gabriel e Ana')"))[0];
await como(A, "select * from public.entrar_no_grupo($1)", [grupo.codigo_convite]);
await como(C, "select * from public.criar_grupo('Outro')");

const part = (u, extra = {}) => ({ usuario_id: u, frequencia: "dias", dias_semana: [0, 1, 2, 3, 4, 5, 6], lembrete: false, detalhe: null, ...extra });
const salvar = async (uid, id, nome, tipo, parts) => {
  const r = await como(uid, "select public.salvar_habito($1, $2, $3, $4::jsonb) as id", [id, nome, tipo, JSON.stringify(parts)]);
  return Array.isArray(r) ? r[0].id : r;
};
const config = (habito, usuario) => sql("select horario::text, horarios::text[], lembrete from public.habito_participantes where habito_id = $1 and usuario_id = $2", [habito, usuario]).then((r) => r[0]);

// ---- Antes da migração: hábito da Etapa 3, com um horário só ----
const academia = await salvar(G, null, "Academia", "individual", [part(G, { horario: "07:00", lembrete: true })]);
const semHorario = await salvar(G, null, "Ler", "individual", [part(G)]);
await db.exec(readFileSync(`${PASTA_MIGRACOES}/${MIGRACAO}`, "utf8"));
let r = await config(academia, G);
confere("migração: o horário que existia vira a lista ['07:00']", JSON.stringify(r?.horarios) === '["07:00:00"]' && r.horario === "07:00:00" && r.lembrete, r);
r = await config(semHorario, G);
confere("migração: hábito sem horário fica com a lista vazia", JSON.stringify(r?.horarios) === "[]" && r.horario === null, r);

// ---- Salvar com vários horários ----
const creatina = await salvar(G, null, "Creatina", "individual", [part(G, { horarios: ["20:00", "09:00", "14:00", "09:00"], lembrete: true })]);
r = await config(creatina, G);
confere("3 horários: em ordem, sem repetição; 'horario' acompanha o primeiro", JSON.stringify(r?.horarios) === '["09:00:00","14:00:00","20:00:00"]' && r.horario === "09:00:00", r);
const agua = await salvar(G, null, "Água", "individual", [part(G, { horarios: ["08:00", "10:00", "12:00", "14:00", "16:00"] })]);
confere("5 horários é aceito", !erro(agua) && (await config(agua, G))?.horarios.length === 5, agua);
confere("6 horários é recusado", erro(await salvar(G, null, "Demais", "individual", [part(G, { horarios: ["08:00", "09:00", "10:00", "11:00", "12:00", "13:00"] })]), "horarios_demais"));
const vazio = await salvar(G, null, "Vazio", "individual", [part(G, { horarios: ["", null], lembrete: true })]);
r = await config(vazio, G);
confere("horários vazios são ignorados, e lembrete sem horário fica desligado", JSON.stringify(r?.horarios) === "[]" && r.lembrete === false, r);
await salvar(G, creatina, "Creatina", "individual", [part(G, { horario: "10:00", lembrete: true })]);
r = await config(creatina, G);
confere("app da versão anterior (só 'horario') continua funcionando", JSON.stringify(r?.horarios) === '["10:00:00"]', r);
await salvar(G, creatina, "Creatina", "individual", [part(G, { horarios: ["09:00", "14:00", "20:00"], lembrete: true })]);
confere("banco recusa lembrete ligado sem horário", erro(await sql("update public.habito_participantes set horarios = '{}', lembrete = true where habito_id = $1", [creatina]).catch((e) => "ERRO: " + e.message)));
confere("banco recusa mais de 5 horários", erro(await sql("update public.habito_participantes set horarios = '{01:00,02:00,03:00,04:00,05:00,06:00}' where habito_id = $1", [creatina]).catch((e) => "ERRO: " + e.message)));
const nosso = await salvar(G, null, "Correr", "compartilhado", [part(G, { horarios: ["06:00"] }), part(A, { horarios: ["18:00"] })]);
await salvar(A, nosso, "Correr", "compartilhado", [part(G, { horarios: ["23:00"] }), part(A, { horarios: ["17:00", "19:00"], lembrete: true })]);
confere("hábito Nosso: cada um muda só os próprios horários",
  JSON.stringify((await config(nosso, G)).horarios) === '["06:00:00"]' && JSON.stringify((await config(nosso, A)).horarios) === '["17:00:00","19:00:00"]');

// ---- Lembretes: um por horário ----
await sql("update public.habito_participantes set criado_em = '2026-12-01T12:00:00Z'");
await sql("update public.notificacoes set enviada_em = now()");
const preparar = async (agora) => {
  const r = await como("servico", "select * from public.preparar_notificacoes($1)", [agora]);
  if (!Array.isArray(r)) confere(`preparar_notificacoes(${agora}) rodou sem erro`, false, r);
  return Array.isArray(r) ? r.filter((n) => n.n_tipo === "lembrete") : [];
};
const chave = async (n) => (await sql("select chave from public.notificacoes where id = $1", [n?.n_id]))[0]?.chave;
let l = await preparar("2026-12-28T12:00:00Z"); // seg 09:00 na Bahia
const doCreatina = l.filter((n) => n.n_titulo === "⏰ Creatina");
confere("09:00: lembrete da Creatina", doCreatina.length === 1, l);
confere("…abre o hábito (#/habitos/<id>)", doCreatina[0]?.n_url === `./#/habitos/${creatina}`, doCreatina[0]);
confere("…chave com o horário", await chave(doCreatina[0]) === `lembrete:${creatina}:${G}:2026-12-28:09:00`);
confere("09:05: não repete o das 09:00", (await preparar("2026-12-28T12:05:00Z")).length === 0);
l = await preparar("2026-12-28T17:00:00Z"); // 14:00
confere("14:00 sem ter feito: lembra de novo", l.filter((n) => n.n_titulo === "⏰ Creatina").length === 1, l);
await sql("insert into public.habito_registros (habito_id, usuario_id, data) values ($1, $2, '2026-12-28')", [creatina, G]);
confere("marcou: o das 20:00 não chega", (await preparar("2026-12-28T23:00:00Z")).filter((n) => n.n_titulo === "⏰ Creatina").length === 0);
l = await preparar("2026-12-29T12:00:00Z");
confere("dia seguinte 09:00: volta a lembrar", l.filter((n) => n.n_titulo === "⏰ Creatina").length === 1, l);
l = await preparar("2026-12-28T10:00:00Z"); // 07:00: Academia (migrada)
confere("hábito migrado (Academia 07:00) continua lembrando", l.length === 1 && l[0].n_titulo === "⏰ Academia" && l[0].n_url === `./#/habitos/${academia}`, l);
l = await preparar("2026-12-28T20:00:00Z"); // 17:00: Ana
confere("Ana 17:00 e 19:00 no hábito Nosso: 17:00 chega para ela", l.length === 1 && l[0].n_usuario === A, l);
confere("Gabriel no Correr (lembrete desligado) não recebe às 06:00", (await preparar("2026-12-29T09:00:00Z")).every((n) => n.n_usuario !== G || n.n_titulo !== "⏰ Correr"));

// ---- Entradas extras ----
r = await como(G, "insert into public.entradas (valor, descricao, data) values (500, 'Freela', '2026-12-20') returning usuario_id");
confere("Gabriel anota uma entrada (dono vem do login)", r[0]?.usuario_id === G, r);
confere("entrada sem descrição é aceita", Array.isArray(await como(G, "insert into public.entradas (valor, data) values (50, '2026-12-21')")));
confere("entrada de zero é recusada", erro(await como(G, "insert into public.entradas (valor, data) values (0, '2026-12-21')")));
confere("descrição vazia é recusada", erro(await como(G, "insert into public.entradas (valor, descricao, data) values (10, '', '2026-12-21')")));
confere("entrada sem data é recusada", erro(await como(G, "insert into public.entradas (valor) values (10)")));
confere("não dá para anotar em nome da Ana", erro(await como(G, "insert into public.entradas (usuario_id, valor, data) values ($1, 10, '2026-12-21')", [A]), "permission denied"));
confere("Ana vê as entradas do Gabriel", (await como(A, "select * from public.entradas")).length === 2);
confere("Ana não edita nem apaga as entradas do Gabriel",
  (await como(A, "update public.entradas set valor = 1 returning id")).length === 0 && (await como(A, "delete from public.entradas returning id")).length === 0);
confere("Carla (outro grupo) não vê", (await como(C, "select * from public.entradas")).length === 0);
r = await como(G, "update public.entradas set valor = 600, descricao = 'Freela de site' where descricao = 'Freela' returning valor");
confere("Gabriel edita a própria entrada", r[0]?.valor === "600.00", r);
confere("ninguém troca o dono da entrada", erro(await como(G, "update public.entradas set usuario_id = $1", [A]), "permission denied"));
confere("Gabriel apaga a própria entrada", (await como(G, "delete from public.entradas where valor = 50 returning id")).length === 1);
confere("anônimo não lê", erro(await como(null, "select * from public.entradas"), "permission denied"));

fim();
