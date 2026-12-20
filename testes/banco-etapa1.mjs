// Testa as migrações num Postgres real (PGlite) com um "auth" falso parecido com o do Supabase.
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
  -- igual ao Supabase: tudo novo em public já nasce liberado para anon e authenticated
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  -- usuários da Etapa 0 (antes do gatilho existir)
  insert into auth.users (id, email) values
    ('00000000-0000-0000-0000-00000000000a', 'gabriel@x'),
    ('00000000-0000-0000-0000-00000000000b', 'ana@x');
`);
for (const f of ["20261218000000_inscricoes_push.sql", "20261218120000_etapa1_perfis_grupos.sql"]) {
  await db.exec(readFileSync(`${base}/${f}`, "utf8"));
}
await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000c', 'intrusa@x', '{"nome":"Carla"}'),
  ('00000000-0000-0000-0000-00000000000d', 'quarto@x', '{"nome":"Davi"}');`);

const G = "00000000-0000-0000-0000-00000000000a", A = "00000000-0000-0000-0000-00000000000b",
      C = "00000000-0000-0000-0000-00000000000c", D = "00000000-0000-0000-0000-00000000000d";

async function como(uid, sql, params) {
  await db.exec(`reset role; select set_config('teste.uid', '${uid ?? ""}', false); set role ${uid ? "authenticated" : "anon"};`);
  try { return (await db.query(sql, params)).rows; }
  catch (e) { return "ERRO: " + e.message; }
  finally { await db.exec("reset role;"); }
}
let falhas = 0;
function confere(nome, cond, extra = "") { console.log((cond ? "ok   " : "FALHA") + " " + nome + (cond ? "" : "  -> " + JSON.stringify(extra))); if (!cond) falhas++; }

let r;
r = (await db.query("select id, nome, fuso_horario from public.perfis order by id")).rows;
confere("perfis criados para usuários antigos e novos (4), fuso padrão Bahia", r.length === 4 && r.every(p => p.fuso_horario === "America/Bahia"), r);
confere("gatilho pegou o nome do cadastro", r.find(p => p.id === C).nome === "Carla", r);

r = await como(G, "select * from public.criar_grupo('Gabriel e Ana')");
const grupo = r[0];
confere("Gabriel cria grupo com código de 6 caracteres sem 0/O/1/I/L", /^[A-HJKMNP-Z2-9]{6}$/.test(grupo?.codigo_convite), r);
confere("criar 2º grupo é recusado", String(await como(G, "select * from public.criar_grupo('x')")).includes("ja_tem_grupo"));
confere("código errado é recusado", String(await como(A, "select * from public.entrar_no_grupo('ZZZZZZ')")).includes("codigo_invalido"));
r = await como(A, "select * from public.entrar_no_grupo($1)", [" " + grupo.codigo_convite.toLowerCase() + " "]);
confere("Ana entra com código (minúsculo e com espaços)", r[0]?.id === grupo.id, r);
r = await como(A, "select * from public.entrar_no_grupo($1)", [grupo.codigo_convite]);
confere("Ana entrar de novo não dá erro", r[0]?.id === grupo.id, r);
confere("3ª pessoa: grupo cheio", String(await como(C, "select * from public.entrar_no_grupo($1)", [grupo.codigo_convite])).includes("grupo_cheio"));

r = await como(A, "select id from public.perfis order by id");
confere("Ana vê o próprio perfil e o do Gabriel, não o da Carla", r.length === 2 && !r.some(p => p.id === C), r);
r = await como(C, "select id from public.perfis");
confere("Carla (fora do grupo) só vê o próprio perfil", r.length === 1 && r[0].id === C, r);
r = await como(C, "select * from public.grupos");
confere("Carla não vê o grupo nem o código", Array.isArray(r) && r.length === 0, r);
r = await como(C, "select * from public.membros_grupo");
confere("Carla não vê membros", Array.isArray(r) && r.length === 0, r);
r = await como(A, "select * from public.membros_grupo");
confere("Ana vê os 2 membros", r.length === 2, r);

await como(A, "update public.perfis set nome = 'Ana', fuso_horario = 'America/Sao_Paulo' where id = $1", [A]);
await como(A, "update public.perfis set nome = 'hackeado' where id = $1", [G]);
r = (await db.query("select id, nome, fuso_horario from public.perfis where id in ($1,$2) order by id", [G, A])).rows;
confere("Ana edita o próprio perfil", r[1].nome === "Ana" && r[1].fuso_horario === "America/Sao_Paulo", r);
confere("Ana não edita o perfil do Gabriel", r[0].nome === "", r);
confere("ninguém muda o id do perfil", String(await como(A, "update public.perfis set id = $2 where id = $1", [A, D])).startsWith("ERRO"));
confere("código de convite não pode ser trocado pelo app", String(await como(G, "update public.grupos set codigo_convite = 'AAAAAA'")).startsWith("ERRO"));
confere("inserir em membros direto é recusado", String(await como(C, "insert into public.membros_grupo values ($1, $2)", [grupo.id, C])).startsWith("ERRO"));
confere("visitante anônimo não lê perfis", String(await como(null, "select * from public.perfis")).startsWith("ERRO"));
confere("visitante anônimo não cria grupo", String(await como(null, "select * from public.criar_grupo('x')")).startsWith("ERRO"));
confere("app não chama gerar_codigo_convite direto", String(await como(G, "select public.gerar_codigo_convite()")).startsWith("ERRO"));

// Davi cria outro grupo; códigos diferentes
r = await como(D, "select * from public.criar_grupo(null)");
confere("grupo sem nome vira 'Nosso espaço' e código é diferente", r[0]?.nome === "Nosso espaço" && r[0].codigo_convite !== grupo.codigo_convite, r);
r = await como(G, "select * from public.grupos");
confere("Gabriel só vê o próprio grupo", r.length === 1 && r[0].id === grupo.id, r);

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
