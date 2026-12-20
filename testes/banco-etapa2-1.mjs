// Etapa 2.1: testa a migração da frequência "Algumas vezes por semana" (PGlite).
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
const aplicar = async (f) => db.exec(readFileSync(`${base}/${f}`, "utf8"));
for (const f of ["20261218000000_inscricoes_push.sql", "20261218120000_etapa1_perfis_grupos.sql", "20261219000000_etapa2_habitos.sql"]) await aplicar(f);

const G = "00000000-0000-0000-0000-00000000000a", A = "00000000-0000-0000-0000-00000000000b";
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
const p = (u, extra = {}) => ({ usuario_id: u, dias_semana: [1, 3, 5], horario: null, lembrete: false, detalhe: null, ...extra });
const part = async (hab, u) => (await db.query("select frequencia, vezes_semana, dias_semana, horario, lembrete, detalhe from habito_participantes where habito_id = $1 and usuario_id = $2", [hab, u])).rows[0];

const grupo = (await como(G, "select * from public.criar_grupo('Gabriel e Ana')"))[0];
await como(A, "select * from public.entrar_no_grupo($1)", [grupo.codigo_convite]);

// Hábito criado ANTES da Etapa 2.1 (como os que já existem no Supabase)
const antigo = (await salvar(G, null, "Academia", "individual", [p(G, { horario: "07:00", lembrete: true })]))[0].id;
await como(G, "insert into public.habito_registros (habito_id, data) values ($1, (now() at time zone 'America/Bahia')::date)", [antigo]);

await aplicar("20261220000000_etapa2_1_frequencia_semanal.sql");
let r = await part(antigo, G);
confere("hábito antigo continua no modo 'dias', com dias, horário e lembrete", r.frequencia === "dias" && r.vezes_semana === null && JSON.stringify(r.dias_semana) === "[1,3,5]" && r.lembrete === true, r);
confere("registros antigos continuam lá", (await db.query("select count(*)::int n from habito_registros")).rows[0].n === 1);

// ---- modo "semana" ----
r = await salvar(G, null, "Correr", "individual", [p(G, { frequencia: "semana", vezes_semana: 3, dias_semana: [] })]);
const correr = r[0]?.id;
confere("'3 vezes por semana' sem dias preferidos é aceito", !!correr, r);
r = await part(correr, G);
confere("…salvo como semana, 3 vezes, sem dias", r.frequencia === "semana" && r.vezes_semana === 3 && r.dias_semana.length === 0, r);

r = await salvar(G, correr, "Correr", "individual", [p(G, { frequencia: "semana", vezes_semana: 3, dias_semana: [], horario: "06:00", lembrete: true })]);
r = await part(correr, G);
confere("lembrete sem dias preferidos fica desligado (não tem quando tocar)", r.lembrete === false && r.horario === "06:00:00", r);
await salvar(G, correr, "Correr", "individual", [p(G, { frequencia: "semana", vezes_semana: 3, dias_semana: [5, 1, 3, 1], horario: "06:00", lembrete: true })]);
r = await part(correr, G);
confere("com dias preferidos, o lembrete liga e os dias vêm em ordem sem repetição", r.lembrete === true && JSON.stringify(r.dias_semana) === "[1,3,5]", r);

for (const v of [0, 8, null, "abc"]) {
  const res = await salvar(G, null, "X", "individual", [p(G, { frequencia: "semana", vezes_semana: v })]);
  confere(`vezes = ${JSON.stringify(v)} é recusado`, typeof res === "string", res);
}
confere("vezes fora de 1..7 explica com 'vezes_invalidas'", erro(await salvar(G, null, "X", "individual", [p(G, { frequencia: "semana", vezes_semana: 9 })]), "vezes_invalidas"));
confere("modo inventado é recusado", erro(await salvar(G, null, "X", "individual", [p(G, { frequencia: "mes" })]), "frequencia_invalida"));
confere("modo 'dias' continua exigindo pelo menos um dia", erro(await salvar(G, null, "X", "individual", [p(G, { frequencia: "dias", dias_semana: [] })]), "dias_vazios"));
r = await salvar(G, null, "Y", "individual", [p(G, { frequencia: "dias", vezes_semana: 4 })]);
confere("modo 'dias' ignora vezes_semana", (await part(r[0].id, G)).vezes_semana === null, r);
r = await salvar(G, null, "Z", "individual", [{ usuario_id: G, dias_semana: [2] }]);
confere("sem 'frequencia' (versão antiga do app) vira modo 'dias'", (await part(r[0].id, G)).frequencia === "dias", r);

// ---- regras no banco, mesmo sem passar pela função ----
const bruto = (sql) => db.query(sql).then(() => "aceito").catch((e) => "ERRO: " + e.message);
confere("tabela recusa 'semana' sem vezes", erro(await bruto(`insert into habito_participantes (habito_id, usuario_id, frequencia, dias_semana) values ('${correr}', '${A}', 'semana', '{}')`), "modo_check"));
confere("tabela recusa 'dias' com vezes", erro(await bruto(`insert into habito_participantes (habito_id, usuario_id, frequencia, vezes_semana, dias_semana) values ('${correr}', '${A}', 'dias', 3, '{1}')`), "modo_check"));
confere("tabela recusa 'dias' sem dias", erro(await bruto(`insert into habito_participantes (habito_id, usuario_id, dias_semana) values ('${correr}', '${A}', '{}')`), "modo_check"));
confere("tabela recusa lembrete sem dias", erro(await bruto(`insert into habito_participantes (habito_id, usuario_id, frequencia, vezes_semana, dias_semana, horario, lembrete) values ('${correr}', '${A}', 'semana', 2, '{}', '07:00', true)`), "lembrete_dias_check"));
confere("tabela recusa dia 7", erro(await bruto(`insert into habito_participantes (habito_id, usuario_id, frequencia, vezes_semana, dias_semana) values ('${correr}', '${A}', 'semana', 2, '{7}')`), "dias_semana_check"));

// ---- "Nosso": cada um escolhe o próprio modo ----
r = await salvar(A, null, "Estudar", "compartilhado", [
  p(A, { frequencia: "dias", dias_semana: [1, 2, 3, 4, 5], detalhe: "Concurso" }),
  p(G, { frequencia: "semana", vezes_semana: 4, dias_semana: [], detalhe: "Python" }),
]);
const estudar = r[0]?.id;
confere("'Nosso' com modos diferentes para cada um", (await part(estudar, A)).frequencia === "dias" && (await part(estudar, G)).frequencia === "semana" && (await part(estudar, G)).vezes_semana === 4, r);

await salvar(G, estudar, "Estudar", "compartilhado", [
  p(A, { frequencia: "semana", vezes_semana: 1, dias_semana: [] }),
  p(G, { frequencia: "dias", dias_semana: [0, 6], detalhe: "Python" }),
]);
r = [await part(estudar, A), await part(estudar, G)];
confere("Gabriel troca o próprio modo para 'dias'", r[1].frequencia === "dias" && JSON.stringify(r[1].dias_semana) === "[0,6]" && r[1].vezes_semana === null, r[1]);
confere("…mas não muda o modo da Ana", r[0].frequencia === "dias" && JSON.stringify(r[0].dias_semana) === "[1,2,3,4,5]", r[0]);

await salvar(A, estudar, "Estudar", "compartilhado", [
  p(A, { frequencia: "semana", vezes_semana: 5, dias_semana: [1, 2] }),
  p(G, { frequencia: "semana", vezes_semana: 7, dias_semana: [] }),
]);
r = [await part(estudar, A), await part(estudar, G)];
confere("Ana troca o próprio modo para 5 vezes por semana", r[0].frequencia === "semana" && r[0].vezes_semana === 5 && JSON.stringify(r[0].dias_semana) === "[1,2]", r[0]);
confere("…e o do Gabriel fica como ele deixou", r[1].frequencia === "dias" && JSON.stringify(r[1].dias_semana) === "[0,6]", r[1]);

r = await como(A, "select usuario_id, frequencia, vezes_semana from public.habito_participantes where habito_id = $1", [estudar]);
confere("Ana lê o modo e as vezes dos dois", Array.isArray(r) && r.length === 2 && r.every((x) => x.frequencia), r);
confere("app não altera o modo direto na tabela", erro(await como(G, "update public.habito_participantes set frequencia = 'semana', vezes_semana = 2 where usuario_id = $1", [G]), "ERRO"));

// marcar em qualquer dia (hoje) no modo semana
r = await como(G, "insert into public.habito_registros (habito_id, data) values ($1, (now() at time zone 'America/Bahia')::date) returning id", [correr]);
confere("modo semana: marca hoje normalmente", Array.isArray(r) && r.length === 1, r);

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
