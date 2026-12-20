// Etapa 2: testa a migração de hábitos num Postgres real (PGlite), com "auth" falso.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const db = new PGlite();
const base = process.argv[2] ?? fileURLToPath(new URL("../supabase/migrations", import.meta.url));

await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('teste.uid', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  insert into auth.users (id, email, raw_user_meta_data) values
    ('00000000-0000-0000-0000-00000000000a', 'gabriel@x', '{"nome":"Gabriel"}'),
    ('00000000-0000-0000-0000-00000000000b', 'ana@x', '{"nome":"Ana"}');
`);
for (const f of ["20261218000000_inscricoes_push.sql", "20261218120000_etapa1_perfis_grupos.sql", "20261219000000_etapa2_habitos.sql", "20261220000000_etapa2_1_frequencia_semanal.sql"]) {
  await db.exec(readFileSync(`${base}/${f}`, "utf8"));
}
await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000c', 'carla@x', '{"nome":"Carla"}');`);

const G = "00000000-0000-0000-0000-00000000000a", A = "00000000-0000-0000-0000-00000000000b",
      C = "00000000-0000-0000-0000-00000000000c";

async function como(uid, sql, params) {
  await db.exec(`reset role; select set_config('teste.uid', '${uid ?? ""}', false); set role ${uid ? "authenticated" : "anon"};`);
  try { return (await db.query(sql, params)).rows; }
  catch (e) { return "ERRO: " + e.message; }
  finally { await db.exec("reset role;"); }
}
let falhas = 0;
function confere(nome, cond, extra = "") { console.log((cond ? "ok   " : "FALHA") + " " + nome + (cond ? "" : "  -> " + JSON.stringify(extra))); if (!cond) falhas++; }
const erro = (r, txt) => typeof r === "string" && r.includes(txt);
const salvar = (uid, id, nome, tipo, parts) =>
  como(uid, "select public.salvar_habito($1, $2, $3, $4::jsonb) as id", [id, nome, tipo, JSON.stringify(parts)]);
const p = (u, dias = [0, 1, 2, 3, 4, 5, 6], extra = {}) => ({ usuario_id: u, dias_semana: dias, horario: null, lembrete: false, detalhe: null, ...extra });

const grupo = (await como(G, "select * from public.criar_grupo('Gabriel e Ana')"))[0];
await como(A, "select * from public.entrar_no_grupo($1)", [grupo.codigo_convite]);
await como(C, "select * from public.criar_grupo('Outro')");

let r;
// ---- criar ----
r = await salvar(G, null, "  Academia  ", "individual", [p(G, [1, 3, 5, 3], { horario: "07:00", lembrete: true, detalhe: "Peito e costas" })]);
const academia = r[0]?.id;
confere("Gabriel cria hábito 'Só meu'", !!academia, r);
r = (await db.query("select h.nome, h.tipo, p.dias_semana, p.horario, p.lembrete, p.detalhe from habitos h join habito_participantes p on p.habito_id = h.id where h.id = $1", [academia])).rows[0];
confere("nome aparado, dias sem repetição e em ordem, horário e lembrete salvos",
  r.nome === "Academia" && JSON.stringify(r.dias_semana) === "[1,3,5]" && r.horario === "07:00:00" && r.lembrete === true && r.detalhe === "Peito e costas", r);

r = await salvar(A, null, "Estudar", "compartilhado", [
  p(A, [1, 2, 3, 4, 5], { detalhe: "Concurso — direito administrativo", horario: "19:30", lembrete: true }),
  p(G, [1, 2, 3, 4, 5], { detalhe: "Python — avançado" }),
]);
const estudar = r[0]?.id;
confere("Ana cria hábito 'Nosso' com configuração separada para cada um", !!estudar, r);
r = (await db.query("select usuario_id, detalhe, lembrete from habito_participantes where habito_id = $1 order by usuario_id", [estudar])).rows;
confere("cada participante tem o próprio detalhe", r.length === 2 && r[0].detalhe === "Python — avançado" && r[1].detalhe.startsWith("Concurso"), r);

r = await salvar(G, null, "Ler", "individual", [p(G, [1], { lembrete: true })]);
r = (await db.query("select lembrete from habito_participantes where habito_id = $1", [r[0].id])).rows[0];
confere("lembrete sem horário fica desligado", r.lembrete === false, r);

confere("nome vazio é recusado", erro(await salvar(G, null, "   ", "individual", [p(G)]), "nome_vazio"));
confere("sem dias é recusado", erro(await salvar(G, null, "X", "individual", [p(G, [])]), "dias_vazios"));
confere("dia 7 é recusado", erro(await salvar(G, null, "X", "individual", [p(G, [7])]), "dias_semana"));
confere("'Só meu' para outra pessoa é recusado", erro(await salvar(G, null, "X", "individual", [p(A)]), "participantes_invalidos"));
confere("'Nosso' com uma pessoa só é recusado", erro(await salvar(G, null, "X", "compartilhado", [p(G)]), "participantes_invalidos"));
confere("participante de fora do grupo é recusado", erro(await salvar(G, null, "X", "compartilhado", [p(G), p(C)]), "participantes_invalidos"));
confere("participante repetido é recusado", erro(await salvar(G, null, "X", "compartilhado", [p(G), p(G)]), "participantes_invalidos"));
confere("tipo inventado é recusado", erro(await salvar(G, null, "X", "outro", [p(G)]), "tipo_invalido"));
confere("visitante anônimo não cria", erro(await salvar(null, null, "X", "individual", [p(G)]), "ERRO"));

// ---- ver ----
r = await como(A, "select nome from public.habitos order by nome");
confere("Ana vê os hábitos do Gabriel e os nossos", r.map((x) => x.nome).join() === "Academia,Estudar,Ler", r);
r = await como(A, "select count(*)::int n from public.habito_participantes");
confere("Ana vê os participantes de todos os hábitos do grupo", r[0].n === 4, r);
r = await como(C, "select * from public.habitos");
confere("Carla (outro grupo) não vê nenhum hábito", Array.isArray(r) && r.length === 0, r);
r = await como(C, "select * from public.habito_participantes");
confere("Carla não vê participantes", Array.isArray(r) && r.length === 0, r);

// ---- editar ----
confere("Ana não edita o 'Só meu' do Gabriel", erro(await salvar(A, academia, "Hack", "individual", [p(G)]), "so_o_dono_edita"));
confere("Carla não edita hábito de outro grupo", erro(await salvar(C, academia, "Hack", "individual", [p(G)]), "habito_nao_encontrado"));
r = await salvar(G, estudar, "Estudar 📚", "compartilhado", [
  p(A, [1, 2, 3, 4, 5, 6], { detalhe: "Concurso — direito administrativo", horario: "20:00", lembrete: true }),
  p(G, [0, 6], { detalhe: "Python — avançado" }),
]);
r = (await db.query("select h.nome, p.usuario_id, p.dias_semana, p.horario, p.lembrete, p.detalhe from habitos h join habito_participantes p on p.habito_id = h.id where h.id = $1 order by p.usuario_id", [estudar])).rows;
confere("Gabriel muda o nome do 'Nosso' criado pela Ana", r[0].nome === "Estudar 📚", r);
confere("Gabriel muda os próprios dias no 'Nosso'", JSON.stringify(r[0].dias_semana) === "[0,6]", r[0]);
confere("Gabriel NÃO muda dias, horário, lembrete e detalhe da Ana",
  JSON.stringify(r[1].dias_semana) === "[1,2,3,4,5]" && r[1].horario === "19:30:00" && r[1].lembrete === true && r[1].detalhe.startsWith("Concurso"), r[1]);
r = await salvar(G, estudar, "Estudar 📚", "compartilhado", [p(A, [], {}), p(G, [0, 6], { detalhe: "Python — avançado" })]);
confere("dias vazios mandados para a Ana são ignorados (não é ele quem decide)", typeof r !== "string", r);
await salvar(A, estudar, "Estudar 📚", "compartilhado", [
  p(A, [1, 2, 3, 4, 5, 6], { detalhe: "Concurso — direito administrativo", horario: "20:00", lembrete: true }),
  p(G, [1, 2, 3, 4, 5, 6, 0], { detalhe: "hackeado" }),
]);
r = (await db.query("select usuario_id, dias_semana, horario, detalhe from habito_participantes where habito_id = $1 order by usuario_id", [estudar])).rows;
confere("Ana muda os próprios dias e horário", JSON.stringify(r[1].dias_semana) === "[1,2,3,4,5,6]" && r[1].horario === "20:00:00", r[1]);
confere("…e a configuração do Gabriel fica como ele deixou", JSON.stringify(r[0].dias_semana) === "[0,6]" && r[0].detalhe === "Python — avançado", r[0]);
confere("Gabriel não muda o tipo do hábito que a Ana criou", erro(await salvar(G, estudar, "Estudar", "individual", [p(A)]), "so_o_dono_muda_tipo"));
const inicioAntes = (await db.query("select criado_em from habito_participantes where habito_id = $1 and usuario_id = $2", [estudar, A])).rows[0].criado_em;
r = await salvar(A, estudar, "Estudar", "compartilhado", [p(A, [1]), p(G, [1])]);
const inicioDepois = (await db.query("select criado_em from habito_participantes where habito_id = $1 and usuario_id = $2", [estudar, A])).rows[0].criado_em;
confere("editar não muda a data de início da pessoa no hábito", +inicioAntes === +inicioDepois);
confere("app não altera hábitos direto na tabela", erro(await como(G, "update public.habitos set nome = 'x'"), "ERRO"));
confere("app não insere participante direto", erro(await como(G, "insert into public.habito_participantes (habito_id, usuario_id, dias_semana) values ($1, $2, '{1}')", [academia, A]), "ERRO"));

// ---- marcar ----
const hoje = (await db.query("select (now() at time zone 'America/Bahia')::date::text d")).rows[0].d;
const dia = async (n) => (await db.query("select ($1::date + $2::int)::text d", [hoje, n])).rows[0].d;
const marcar = (uid, hab, data) => como(uid, "insert into public.habito_registros (habito_id, data) values ($1, $2) returning usuario_id", [hab, data]);
r = await marcar(G, academia, hoje);
confere("Gabriel marca hoje (usuario_id vem do login)", r[0]?.usuario_id === G, r);
r = await marcar(G, academia, await dia(-1));
confere("Gabriel marca ontem", Array.isArray(r) && r.length === 1, r);
{
  const hojeDow = (await db.query("select extract(dow from $1::date)::int d", [hoje])).rows[0].d;
  const fora = [0, 1, 2, 3, 4, 5, 6].filter((d) => ![1, 3, 5].includes(d));
  // muda Academia para um único dia que não é hoje nem ontem, para hoje virar "dia extra"
  const diaQueNaoEHoje = fora.find((d) => d !== hojeDow && d !== (hojeDow + 6) % 7);
  await salvar(G, academia, "Academia", "individual", [p(G, [diaQueNaoEHoje])]);
  await db.query("delete from habito_registros where habito_id = $1 and usuario_id = $2 and data = $3", [academia, G, hoje]);
  r = await marcar(G, academia, hoje);
  confere("marcar em dia fora dos dias escolhidos (dia extra) é aceito", Array.isArray(r) && r.length === 1, r);
  await salvar(G, academia, "Academia", "individual", [p(G, [1, 3, 5], { horario: "07:00", lembrete: true, detalhe: "Peito e costas" })]);
}
confere("anteontem é recusado", erro(await marcar(G, academia, await dia(-2)), "row-level security"));
confere("amanhã é recusado", erro(await marcar(G, academia, await dia(1)), "row-level security"));
confere("marcar o mesmo dia duas vezes é recusado pelo banco", erro(await marcar(G, academia, hoje), "duplicate"));
r = await como(G, "insert into public.habito_registros (habito_id, data) values ($1, $2) on conflict (habito_id, usuario_id, data) do nothing returning id", [academia, hoje]);
confere("com 'on conflict do nothing' (o que o app usa) não dá erro", Array.isArray(r) && r.length === 0, r);
confere("Ana não marca o 'Só meu' do Gabriel", erro(await marcar(A, academia, hoje), "row-level security"));
confere("Ana não marca em nome do Gabriel", erro(await como(A, "insert into public.habito_registros (habito_id, usuario_id, data) values ($1, $2, $3)", [estudar, G, hoje]), "ERRO"));
r = await marcar(A, estudar, hoje);
confere("Ana marca o 'Nosso'", Array.isArray(r) && r.length === 1, r);
confere("Carla não marca hábito de outro grupo", erro(await marcar(C, estudar, hoje), "row-level security"));
r = await como(A, "select count(*)::int n from public.habito_registros");
confere("Ana vê os registros dos dois", r[0].n === 3, r);
r = await como(C, "select count(*)::int n from public.habito_registros");
confere("Carla não vê registros", r[0].n === 0, r);

// fuso: com fuso +14h, "hoje" da pessoa pode ser o dia seguinte ao da Bahia
await db.query("update perfis set fuso_horario = 'Pacific/Kiritimati' where id = $1", [G]);
const hojeG = (await db.query("select (now() at time zone 'Pacific/Kiritimati')::date::text d")).rows[0].d;
r = await como(G, "select public.hoje_para_mim()::text d");
confere("hoje_para_mim usa o fuso do perfil", r[0].d === hojeG, r);
await db.query("update perfis set fuso_horario = 'America/Bahia' where id = $1", [G]);

// ---- desmarcar ----
r = await como(G, "delete from public.habito_registros where habito_id = $1 and data = $2 returning id", [academia, hoje]);
confere("Gabriel desmarca hoje", Array.isArray(r) && r.length === 1, r);
r = await como(A, "delete from public.habito_registros where habito_id = $1 returning id", [academia]);
confere("Ana não desmarca o do Gabriel", Array.isArray(r) && r.length === 0, r);
await db.query("insert into habito_registros (habito_id, usuario_id, data) values ($1, $2, $3)", [academia, G, await dia(-5)]);
r = await como(G, "delete from public.habito_registros where data = $1 returning id", [await dia(-5)]);
confere("registro antigo (5 dias atrás) não pode ser desmarcado", Array.isArray(r) && r.length === 0, r);
confere("registro não pode ser alterado (update)", erro(await como(G, "update public.habito_registros set data = $1", [hoje]), "ERRO"));

// ---- arquivar ----
confere("Ana não arquiva o 'Só meu' do Gabriel", erro(await como(A, "select public.definir_habito_ativo($1, false)", [academia]), "so_o_dono_edita"));
await como(G, "select public.definir_habito_ativo($1, false)", [academia]);
r = (await db.query("select ativo from habitos where id = $1", [academia])).rows[0];
confere("Gabriel arquiva o próprio hábito", r.ativo === false, r);
confere("hábito arquivado não pode ser marcado", erro(await marcar(G, academia, hoje), "row-level security"));
r = (await db.query("select count(*)::int n from habito_registros where habito_id = $1", [academia])).rows[0];
confere("histórico do arquivado fica guardado", r.n === 2, r);
await como(A, "select public.definir_habito_ativo($1, false)", [estudar]);
confere("Ana arquiva o 'Nosso'", (await db.query("select ativo from habitos where id = $1", [estudar])).rows[0].ativo === false);
await como(G, "select public.definir_habito_ativo($1, true)", [estudar]);
confere("Gabriel reativa o 'Nosso'", (await db.query("select ativo from habitos where id = $1", [estudar])).rows[0].ativo === true);

// ---- 'Nosso' vira 'Só meu' ----
await salvar(A, estudar, "Estudar", "individual", [p(A, [1])]);
r = (await db.query("select usuario_id from habito_participantes where habito_id = $1", [estudar])).rows;
confere("'Nosso' que vira 'Só meu' tira o outro participante", r.length === 1 && r[0].usuario_id === A, r);
confere("quem saiu do hábito não marca mais", erro(await marcar(G, estudar, hoje), "row-level security"));

confere("app não chama as funções auxiliares de edição", erro(await como(G, "select public.pode_editar_habito(h) from public.habitos h"), "ERRO"));

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
