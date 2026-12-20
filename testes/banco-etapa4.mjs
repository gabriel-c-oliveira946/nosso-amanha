// Etapa 4: testa a migração de gastos (PGlite) com "auth" falso.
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
    ('00000000-0000-0000-0000-00000000000b', 'ana@x', '{"nome":"Ana"}'),
    ('00000000-0000-0000-0000-00000000000c', 'carla@x', '{"nome":"Carla"}');
`);
for (const f of ["20261218000000_inscricoes_push.sql", "20261218120000_etapa1_perfis_grupos.sql", "20261219000000_etapa2_habitos.sql",
  "20261220000000_etapa2_1_frequencia_semanal.sql", "20261220120000_etapa4_gastos.sql"]) {
  await db.exec(readFileSync(`${base}/${f}`, "utf8"));
}

const G = "00000000-0000-0000-0000-00000000000a", A = "00000000-0000-0000-0000-00000000000b", C = "00000000-0000-0000-0000-00000000000c";
async function como(uid, sql, params) {
  await db.exec(`reset role; select set_config('teste.uid', '${uid ?? ""}', false); set role ${uid ? "authenticated" : "anon"};`);
  try { return (await db.query(sql, params)).rows; }
  catch (e) { return "ERRO: " + e.message; }
  finally { await db.exec("reset role;"); }
}
let falhas = 0;
function confere(nome, cond, extra = "") { console.log((cond ? "ok   " : "FALHA") + " " + nome + (cond ? "" : "  -> " + JSON.stringify(extra))); if (!cond) falhas++; }
const erro = (r) => typeof r === "string" && r.startsWith("ERRO");
const linhas = (r) => (Array.isArray(r) ? r.length : -1);

const grupo = (await como(G, "select * from public.criar_grupo('Gabriel e Ana')"))[0];
await como(A, "select * from public.entrar_no_grupo($1)", [grupo.codigo_convite]);
await como(C, "select * from public.criar_grupo('Outro')");

let r;
// ---- plano ----
r = await como(G, "insert into public.planos_mes (mes, renda, promessa_tipo, promessa_valor) values ('2026-12-01', 3500, 'valor', 900) returning usuario_id, conferido");
confere("Gabriel cria o plano de dezembro (dono vem do login, conferido)", r[0]?.usuario_id === G && r[0].conferido === true, r);
confere("plano repetido no mesmo mês é recusado", erro(await como(G, "insert into public.planos_mes (mes, renda) values ('2026-12-01', 1)")));
r = await como(G, `insert into public.planos_mes (mes, renda, promessa_tipo, promessa_valor) values ('2026-12-01', 4000, 'percentual', 20)
  on conflict (usuario_id, mes) do update set renda = excluded.renda, promessa_tipo = excluded.promessa_tipo, promessa_valor = excluded.promessa_valor returning renda, promessa_tipo`);
confere("upsert (o que o app usa) atualiza renda e promessa durante o mês", r[0]?.renda === "4000.00" && r[0].promessa_tipo === "percentual", r);
confere("mês que não é dia 1 é recusado", erro(await como(G, "insert into public.planos_mes (mes, renda) values ('2026-11-15', 1)")));
confere("renda negativa é recusada", erro(await como(G, "insert into public.planos_mes (mes, renda) values ('2026-10-01', -1)")));
confere("porcentagem acima de 100 é recusada", erro(await como(G, "insert into public.planos_mes (mes, promessa_tipo, promessa_valor) values ('2026-10-01', 'percentual', 101)")));
confere("promessa em valor acima de 100 é aceita", linhas(await como(G, "insert into public.planos_mes (mes, promessa_tipo, promessa_valor) values ('2026-10-01', 'valor', 1500) returning id")) === 1);
confere("tipo de promessa inventado é recusado", erro(await como(G, "insert into public.planos_mes (mes, promessa_tipo) values ('2026-09-01', 'outro')")));
confere("Gabriel não cria plano em nome da Ana", erro(await como(G, "insert into public.planos_mes (usuario_id, mes) values ($1, '2026-08-01')", [A])));
confere("cópia do mês anterior pode ser marcada como 'não conferida'", (await como(A, "insert into public.planos_mes (mes, renda, conferido) values ('2026-12-01', 2000, false) returning conferido"))[0]?.conferido === false);

// ---- leitura entre o casal ----
r = await como(A, "select usuario_id from public.planos_mes where usuario_id = $1", [G]);
confere("Ana lê os planos do Gabriel", linhas(r) === 2, r);
r = await como(A, "update public.planos_mes set renda = 1 where usuario_id = $1 returning id", [G]);
confere("Ana não edita o plano do Gabriel", linhas(r) === 0, r);
r = await como(C, "select * from public.planos_mes");
confere("Carla (outro grupo) não vê planos", linhas(r) === 0, r);
confere("ninguém troca o dono do plano", erro(await como(G, "update public.planos_mes set usuario_id = $1", [A])));
confere("plano não pode ser apagado pelo app", erro(await como(G, "delete from public.planos_mes")));

// ---- gastos fixos ----
r = await como(G, "insert into public.gastos_fixos (nome, valor) values ('Aluguel', 1200), ('Celular', 60.5), ('Academia', 99.9) returning id, usuario_id, ativo");
confere("Gabriel cria gastos fixos, ativos por padrão", linhas(r) === 3 && r.every((x) => x.usuario_id === G && x.ativo), r);
const aluguel = r[0].id, celular = r[1].id;
confere("fixo sem nome é recusado", erro(await como(G, "insert into public.gastos_fixos (nome, valor) values ('  ', 10)")));
confere("fixo negativo é recusado", erro(await como(G, "insert into public.gastos_fixos (nome, valor) values ('x', -10)")));
r = await como(G, "update public.gastos_fixos set ativo = false where id = $1 returning ativo", [celular]);
confere("Gabriel pausa um fixo", r[0]?.ativo === false, r);
r = await como(A, "select nome from public.gastos_fixos order by nome");
confere("Ana vê os fixos do Gabriel", linhas(r) === 3, r);
r = await como(A, "update public.gastos_fixos set valor = 1 where id = $1 returning id", [aluguel]);
confere("Ana não edita o fixo do Gabriel", linhas(r) === 0, r);
r = await como(A, "delete from public.gastos_fixos where id = $1 returning id", [aluguel]);
confere("Ana não apaga o fixo do Gabriel", linhas(r) === 0, r);
r = await como(C, "select * from public.gastos_fixos");
confere("Carla não vê fixos", linhas(r) === 0, r);
r = await como(G, "delete from public.gastos_fixos where id = $1 returning id", [celular]);
confere("Gabriel apaga o próprio fixo", linhas(r) === 1, r);

// ---- gastos ----
r = await como(G, "insert into public.gastos (valor, categoria, descricao, data) values (45.9, 'Mercado', 'Pão e leite', '2026-12-17') returning id, usuario_id");
const gasto = r[0]?.id;
confere("Gabriel anota gasto com categoria e descrição", r[0]?.usuario_id === G, r);
confere("gasto só com valor e data é aceito", linhas(await como(G, "insert into public.gastos (valor, data) values (12, '2026-12-18') returning id")) === 1);
confere("gasto zero é recusado", erro(await como(G, "insert into public.gastos (valor, data) values (0, '2026-12-18')")));
confere("gasto negativo é recusado", erro(await como(G, "insert into public.gastos (valor, data) values (-5, '2026-12-18')")));
confere("gasto sem data é recusado", erro(await como(G, "insert into public.gastos (valor) values (5)")));
confere("categoria vazia é recusada (use nulo)", erro(await como(G, "insert into public.gastos (valor, data, categoria) values (5, '2026-12-18', '')")));
confere("Gabriel não anota gasto em nome da Ana", erro(await como(G, "insert into public.gastos (usuario_id, valor, data) values ($1, 5, '2026-12-18')", [A])));
r = await como(G, "update public.gastos set valor = 50, categoria = null where id = $1 returning valor, categoria", [gasto]);
confere("Gabriel edita o próprio gasto", r[0]?.valor === "50.00" && r[0].categoria === null, r);
r = await como(A, "select valor from public.gastos where usuario_id = $1", [G]);
confere("Ana vê os gastos do Gabriel", linhas(r) === 2, r);
r = await como(A, "update public.gastos set valor = 1 where id = $1 returning id", [gasto]);
confere("Ana não edita o gasto do Gabriel", linhas(r) === 0, r);
r = await como(A, "delete from public.gastos where id = $1 returning id", [gasto]);
confere("Ana não apaga o gasto do Gabriel", linhas(r) === 0, r);
r = await como(C, "select * from public.gastos");
confere("Carla não vê gastos", linhas(r) === 0, r);
confere("visitante anônimo não lê gastos", erro(await como(null, "select * from public.gastos")));
confere("ninguém troca o dono do gasto", erro(await como(G, "update public.gastos set usuario_id = $1 where id = $2", [A, gasto])));
r = await como(G, "delete from public.gastos where id = $1 returning id", [gasto]);
confere("Gabriel apaga o próprio gasto", linhas(r) === 1, r);

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
