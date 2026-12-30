// Base dos testes de banco: um Postgres local (PGlite) parecido com o do
// Supabase, com o esquema auth falso, os papéis anon, authenticated e
// service_role e as permissões padrão que o Supabase dá em tabelas novas.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const PASTA_MIGRACOES = fileURLToPath(new URL("../supabase/migrations", import.meta.url));

export const G = "00000000-0000-0000-0000-00000000000a"; // Gabriel
export const A = "00000000-0000-0000-0000-00000000000b"; // Ana
export const C = "00000000-0000-0000-0000-00000000000c"; // Carla, de outro grupo

/**
 * Cria o banco e roda as migrações da pasta, em ordem (menos as de `pular`).
 * antesDe: para só antes dessa migração (o teste roda ela e as seguintes
 * depois, com rodarMigracoes), para conferir a conversão de dados antigos.
 */
export async function criarBanco({ pasta = PASTA_MIGRACOES, pular = [], antesDe = null } = {}) {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('teste.uid', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
    grant usage on schema public to anon, authenticated, service_role;
    -- O que o Supabase faz por padrão em todo projeto:
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${G}', 'gabriel@x', '{"nome":"Gabriel"}'),
      ('${A}', 'ana@x', '{"nome":"Ana"}'),
      ('${C}', 'carla@x', '{"nome":"Carla"}');
  `);
  const migracoes = readdirSync(pasta).filter((f) => f.endsWith(".sql") && !pular.includes(f) && (!antesDe || f < antesDe)).sort();
  for (const f of migracoes) await db.exec(readFileSync(`${pasta}/${f}`, "utf8"));
  return { db, migracoes };
}

/** Roda as migrações a partir de `desde` (inclusive), em ordem. */
export async function rodarMigracoes(db, desde, pasta = PASTA_MIGRACOES) {
  const migracoes = readdirSync(pasta).filter((f) => f.endsWith(".sql") && f >= desde).sort();
  for (const f of migracoes) await db.exec(readFileSync(`${pasta}/${f}`, "utf8"));
  return migracoes;
}

/**
 * Roda SQL como uma pessoa logada (uid), como "anon" (uid null) ou como a
 * Edge Function ("servico"). Devolve as linhas ou o texto "ERRO: ...".
 */
export function papeis(db) {
  return async function como(uid, sql, params) {
    const papel = uid === "servico" ? "service_role" : uid ? "authenticated" : "anon";
    const id = uid && uid !== "servico" ? uid : "";
    await db.exec(`reset role; select set_config('teste.uid', '${id}', false); set role ${papel};`);
    try { return (await db.query(sql, params)).rows; }
    catch (e) { return "ERRO: " + e.message; }
    finally { await db.exec("reset role; select set_config('teste.uid', '', false);"); }
  };
}

/** Contador de ok/FALHA; `fim()` imprime o resumo e encerra com o código certo. */
export function placar() {
  let falhas = 0;
  return {
    confere(nome, cond, extra) {
      if (!cond) falhas++;
      console.log((cond ? "ok   " : "FALHA") + " " + nome + (cond || extra === undefined ? "" : "  -> " + JSON.stringify(extra)));
    },
    fim() {
      console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
      process.exit(falhas ? 1 : 0);
    },
  };
}

export const erro = (r, texto = "ERRO") => typeof r === "string" && r.includes(texto);
