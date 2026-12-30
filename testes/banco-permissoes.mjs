// Confere as permissões (GRANT) de cada gravação que o app faz, com o SQL que o
// PostgREST gera de verdade (não um SQL escrito à mão). Simula o Supabase:
// papéis anon/authenticated e "default privileges" dando ALL nas tabelas novas.
// Uso: node banco-permissoes.mjs [pasta das migrações] [arquivo a pular]
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const base = process.argv[2] ?? fileURLToPath(new URL("../supabase/migrations", import.meta.url));
const pular = process.argv[3];
const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('teste.uid', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  -- O que o Supabase faz por padrão em todo projeto:
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
  insert into auth.users (id, email, raw_user_meta_data) values
    ('00000000-0000-0000-0000-00000000000a', 'gabriel@x', '{"nome":"Gabriel"}'),
    ('00000000-0000-0000-0000-00000000000b', 'ana@x', '{"nome":"Ana"}');
`);
const migracoes = readdirSync(base).filter((f) => f.endsWith(".sql") && f !== pular).sort();
for (const f of migracoes) await db.exec(readFileSync(`${base}/${f}`, "utf8"));
console.log("migrações: " + migracoes.join(", ") + "\n");

const G = "00000000-0000-0000-0000-00000000000a", A = "00000000-0000-0000-0000-00000000000b";
async function como(uid, sql, params) {
  await db.exec(`reset role; select set_config('teste.uid', '${uid}', false); set role authenticated;`);
  try { return (await db.query(sql, params)).rows; }
  catch (e) { return "ERRO: " + e.message; }
  finally { await db.exec("reset role;"); }
}

// ---- O SQL do PostgREST para cada chamada do supabase-js ----
// insert/upsert: insert (colunas do corpo) select ... from json_populate_recordset
//   upsert:           on conflict (alvo) do update set <cada coluna do corpo> = excluded.<coluna>
//   ignoreDuplicates: on conflict (alvo) do nothing
// update: update ... set <cada coluna do corpo> where <filtro>
// .select() depois da gravação vira "returning".
const lista = (cols) => cols.map((c) => `"${c}"`).join(", ");
function postgrest(uid, { tabela, metodo, corpo, alvo, ignorar, id, retorno }) {
  const cols = corpo ? Object.keys(corpo) : [];
  const ret = retorno ? ` returning ${retorno}` : "";
  const t = `public.${tabela}`;
  if (metodo === "insert" || metodo === "upsert") {
    let sql = `insert into ${t} (${lista(cols)}) select ${lista(cols)} from json_populate_recordset(null::${t}, $1::json)`;
    if (metodo === "upsert") sql += ignorar ? ` on conflict (${alvo}) do nothing` : ` on conflict (${alvo}) do update set ${cols.map((c) => `"${c}" = excluded."${c}"`).join(", ")}`;
    return como(uid, sql + ret, [JSON.stringify([corpo])]);
  }
  if (metodo === "update") {
    const sets = cols.map((c) => `"${c}" = (select "${c}" from json_populate_record(null::${t}, $1::json))`).join(", ");
    return como(uid, `update ${t} set ${sets} where id = $2${ret}`, [JSON.stringify(corpo), id]);
  }
  return como(uid, `delete from ${t} where id = $1${ret}`, [id]);
}

let falhas = 0;
const ok = (r) => Array.isArray(r);
function confere(nome, r, teste = () => true) {
  const passou = ok(r) && teste(r);
  if (!passou) falhas++;
  console.log((passou ? "ok   " : "FALHA") + " " + nome + (passou ? "" : "  -> " + JSON.stringify(r)));
}

await como(G, "select * from public.criar_grupo('Gabriel e Ana')").then(async (r) => como(A, "select * from public.entrar_no_grupo($1)", [r[0].codigo_convite]));

// ---- planos_mes (Etapa 4) ----
const PLANO = "id, mes, renda, promessa_tipo, promessa_valor, conferido";
const plano = (mes, extra) => ({ mes, renda: 3500, promessa_tipo: "valor", promessa_valor: 900, conferido: true, ...extra });
// salvarPlano: upsert onConflict usuario_id,mes + .select().single()
confere("salvarPlano (upsert) cria o plano do mês", await postgrest(G, { tabela: "planos_mes", metodo: "upsert", corpo: plano("2026-12-01"), alvo: "usuario_id, mes", retorno: PLANO }), (r) => r[0]?.renda === "3500.00");
confere("salvarPlano (upsert) de novo no mesmo mês atualiza", await postgrest(G, { tabela: "planos_mes", metodo: "upsert", corpo: plano("2026-12-01", { renda: 3800, promessa_tipo: "percentual", promessa_valor: 20 }), alvo: "usuario_id, mes", retorno: PLANO }),
  (r) => r[0]?.renda === "3800.00" && r[0].promessa_tipo === "percentual");
// garantirMeuPlano: upsert ignoreDuplicates, sem .select()
confere("garantirMeuPlano copia para o mês novo (do nothing)", await postgrest(G, { tabela: "planos_mes", metodo: "upsert", ignorar: true, corpo: plano("2027-01-01", { conferido: false }), alvo: "usuario_id, mes" }));
confere("garantirMeuPlano repetido não muda nada", await postgrest(G, { tabela: "planos_mes", metodo: "upsert", ignorar: true, corpo: plano("2027-01-01", { renda: 1 }), alvo: "usuario_id, mes" }));
confere("…e a cópia continua 'não conferida' com a renda original", await como(G, "select renda, conferido from public.planos_mes where mes = '2027-01-01'"), (r) => r[0]?.renda === "3500.00" && r[0].conferido === false);
confere("salvarPlano em cima da cópia marca como conferido", await postgrest(G, { tabela: "planos_mes", metodo: "upsert", corpo: plano("2027-01-01"), alvo: "usuario_id, mes", retorno: PLANO }), (r) => r[0]?.conferido === true);
const anaTenta = await postgrest(A, { tabela: "planos_mes", metodo: "upsert", corpo: plano("2026-12-01", { renda: 1 }), alvo: "usuario_id, mes", retorno: PLANO });
confere("upsert da Ana cria o plano DELA, sem tocar no do Gabriel", anaTenta, () => true);
confere("…o plano do Gabriel continua igual", await como(G, "select renda from public.planos_mes where mes = '2026-12-01' and usuario_id = $1", [G]), (r) => r[0]?.renda === "3800.00");

// ---- gastos_fixos ----
let r = await postgrest(G, { tabela: "gastos_fixos", metodo: "insert", corpo: { nome: "Aluguel", valor: 1200, ativo: true } });
confere("salvarFixo (insert)", r);
const fixo = (await como(G, "select id from public.gastos_fixos"))[0]?.id;
confere("salvarFixo (update nome, valor, ativo)", await postgrest(G, { tabela: "gastos_fixos", metodo: "update", corpo: { nome: "Aluguel", valor: 1300, ativo: false }, id: fixo, retorno: "id" }), (r) => r.length === 1);
confere("apagarFixo (delete)", await postgrest(G, { tabela: "gastos_fixos", metodo: "delete", id: fixo, retorno: "id" }), (r) => r.length === 1);

// ---- gastos ----
const gasto = { valor: 45.9, categoria: "Mercado", descricao: "Pão", data: "2026-12-20" };
confere("salvarGasto (insert)", await postgrest(G, { tabela: "gastos", metodo: "insert", corpo: gasto }));
const idGasto = (await como(G, "select id from public.gastos"))[0]?.id;
confere("salvarGasto (update valor, categoria, descrição, data)", await postgrest(G, { tabela: "gastos", metodo: "update", corpo: { ...gasto, valor: 60, categoria: null, descricao: null }, id: idGasto, retorno: "id" }), (r) => r.length === 1);
confere("Ana não edita o gasto do Gabriel (0 linhas)", await postgrest(A, { tabela: "gastos", metodo: "update", corpo: gasto, id: idGasto, retorno: "id" }), (r) => r.length === 0);
confere("apagarGasto (delete)", await postgrest(G, { tabela: "gastos", metodo: "delete", id: idGasto, retorno: "id" }), (r) => r.length === 1);

// ---- Etapa 4.2: entradas extras e horários ----
const entrada = { valor: 500, descricao: "Freela", data: "2026-12-10" };
confere("salvarEntrada (insert valor, descrição, data)", await postgrest(G, { tabela: "entradas", metodo: "insert", corpo: entrada }));
const idEntrada = (await como(G, "select id from public.entradas"))[0]?.id;
confere("carregarEntradas (select) — Ana vê a do Gabriel", await como(A, "select id, valor, descricao, data, criado_em from public.entradas where usuario_id = $1", [G]), (r) => r.length === 1);
confere("salvarEntrada (update valor, descrição, data)", await postgrest(G, { tabela: "entradas", metodo: "update", corpo: { ...entrada, valor: 600, descricao: null }, id: idEntrada, retorno: "id" }), (r) => r.length === 1);
confere("Ana não edita a entrada do Gabriel (0 linhas)", await postgrest(A, { tabela: "entradas", metodo: "update", corpo: entrada, id: idEntrada, retorno: "id" }), (r) => r.length === 0);
confere("apagarEntrada (delete)", await postgrest(G, { tabela: "entradas", metodo: "delete", id: idEntrada, retorno: "id" }), (r) => r.length === 1);
confere("salvarHabito com 3 horários (rpc)", await como(G, "select public.salvar_habito(null, 'Creatina', 'individual', $1::jsonb) as id",
  [JSON.stringify([{ usuario_id: G, frequencia: "dias", dias_semana: [0, 1, 2, 3, 4, 5, 6], horarios: ["09:00", "14:00", "20:00"], lembrete: true, detalhe: null }])]), (r) => !!r[0]?.id);
confere("carregarHabitos lê 'horarios'", await como(G, "select h.nome, p.horarios::text[] from public.habitos h join public.habito_participantes p on p.habito_id = h.id where h.nome = 'Creatina'"),
  (r) => r[0]?.horarios.length === 3);

// ---- Etapa 5a: caixinha ----
confere("salvarCaixinha (rpc) cria", await como(G, "select public.salvar_caixinha($1, $2, $3, $4) as id", ["", 30000, "2027-12-25", 1250]), (r) => !!r[0]?.id);
confere("salvarCaixinha (rpc) da Ana edita a mesma", await como(A, "select public.salvar_caixinha($1, $2, $3, $4) as id", ["Nossa", 30000, null, 1400]), (r) => !!r[0]?.id);
const caixinha = (await como(G, "select c.id, c.nome, c.meta_total, c.prazo, c.inicio, coalesce(json_agg(m) filter (where m.mes is not null), '[]') as metas from public.caixinhas c left join public.metas_mensais m on m.caixinha_id = c.id group by c.id"));
confere("carregarCaixinha (select com as metas)", caixinha, (r) => r.length === 1 && r[0].metas.length === 1);
const cx = caixinha[0]?.id;
const dep = { caixinha_id: cx, valor: 1100, tipo: "deposito", data: "2026-12-26", obs: null };
confere("salvarMovimento (insert caixinha_id, valor, tipo, data, obs)", await postgrest(G, { tabela: "depositos", metodo: "insert", corpo: dep }));
confere("Atualizar saldo: rendimento", await postgrest(G, { tabela: "depositos", metodo: "insert", corpo: { ...dep, valor: 12.5, tipo: "rendimento", obs: "atualização de saldo" } }));
confere("Retirar: retirada da Ana", await postgrest(A, { tabela: "depositos", metodo: "insert", corpo: { ...dep, valor: 50, tipo: "retirada", obs: "imprevisto" } }));
const idDep = (await como(G, "select id from public.depositos where tipo = 'deposito'"))[0]?.id;
confere("carregarMovimentos (select) — Ana vê os do Gabriel", await como(A, "select id, usuario_id, valor, tipo, data, obs, inicial, criado_em from public.depositos where caixinha_id = $1", [cx]), (r) => r.length === 3);
confere("carregarGuardado (select com tipo e inicial)", await como(A, "select valor, data from public.depositos where usuario_id = $1 and tipo = 'deposito' and inicial = false", [G]), (r) => r.length === 1);
confere("salvarMovimento (update valor, data, obs)", await postgrest(G, { tabela: "depositos", metodo: "update", corpo: { valor: 1200, data: "2026-12-26", obs: "salário" }, id: idDep, retorno: "id" }), (r) => r.length === 1);
confere("Ana não edita o depósito do Gabriel (0 linhas)", await postgrest(A, { tabela: "depositos", metodo: "update", corpo: { valor: 1, data: "2026-12-26", obs: null }, id: idDep, retorno: "id" }), (r) => r.length === 0);
confere("apagarMovimento (delete)", await postgrest(G, { tabela: "depositos", metodo: "delete", id: idDep, retorno: "id" }), (r) => r.length === 1);

// ---- Etapa 5b: marcos com mensagem secreta ----
// Sem .select() o PostgREST gera "returning 1": não precisa ler a mensagem.
const marco = { caixinha_id: cx, valor: 15000, mensagem: "Chegamos nos 15 mil!" };
confere("salvarMarco (insert caixinha_id, valor, mensagem; returning 1)", await postgrest(A, { tabela: "marcos", metodo: "insert", corpo: marco, retorno: "1" }));
confere("verMarcos (rpc ver_marcos) — Gabriel vê o marco sem a mensagem", await como(G, "select * from public.ver_marcos($1)", [cx]), (r) => r.length === 1 && r[0].mensagem === null);
const idMarco = (await como(A, "select id from public.ver_marcos($1)", [cx]))[0]?.id;
confere("salvarMarco (update valor, mensagem; .select('id'))", await postgrest(A, { tabela: "marcos", metodo: "update", corpo: { valor: 16000, mensagem: "16 mil!" }, id: idMarco, retorno: "id" }), (r) => r.length === 1);
confere("Gabriel não edita o marco da Ana (0 linhas)", await postgrest(G, { tabela: "marcos", metodo: "update", corpo: { valor: 17000, mensagem: "x" }, id: idMarco, retorno: "id" }), (r) => r.length === 0);
confere("o depósito que bate o marco (o gatilho avisa sem erro de permissão)", await postgrest(G, { tabela: "depositos", metodo: "insert", corpo: { ...dep, valor: 17000 } }));
confere("…e o marco atingido não muda mais (0 linhas)", await postgrest(A, { tabela: "marcos", metodo: "update", corpo: { valor: 16000, mensagem: "outra" }, id: idMarco, retorno: "id" }), (r) => r.length === 0);
const recusado = (nome, r, trecho) => {
  const passou = typeof r === "string" && r.includes(trecho);
  if (!passou) falhas++;
  console.log((passou ? "ok   " : "FALHA") + " " + nome + (passou ? "" : "  -> " + JSON.stringify(r)));
};
recusado("DELETE direto na tabela marcos é negado (só pela função)", await postgrest(A, { tabela: "marcos", metodo: "delete", id: idMarco, retorno: "id" }), "permission denied");
recusado("Gabriel não apaga o marco atingido da Ana (rpc apagar_marco)", await como(G, "select public.apagar_marco($1)", [idMarco]), "marco_de_outra_pessoa");
confere("apagarMarco (rpc apagar_marco) de um marco atingido, por quem escreveu", await como(A, "select public.apagar_marco($1)", [idMarco]));
confere("apagarMarco (rpc apagar_marco) de um marco ainda não atingido", await (async () => {
  await postgrest(G, { tabela: "marcos", metodo: "insert", corpo: { ...marco, valor: 25000 }, retorno: "1" });
  const id = (await como(G, "select id from public.ver_marcos($1) where valor = 25000", [cx]))[0]?.id;
  await como(G, "select public.apagar_marco($1)", [id]);
  return como(G, "select id from public.ver_marcos($1) where valor = 25000", [cx]);
})(), (r) => r.length === 0);

// ---- etapas anteriores, mesmas regras ----
const insc = { endpoint: "https://push.exemplo/1", p256dh: "p", auth: "a", aparelho: "Android", ultimo_erro: null };
confere("salvarInscricao (upsert) cria", await postgrest(G, { tabela: "inscricoes_push", metodo: "upsert", corpo: insc, alvo: "endpoint" }));
confere("salvarInscricao (upsert) de novo atualiza", await postgrest(G, { tabela: "inscricoes_push", metodo: "upsert", corpo: { ...insc, aparelho: "Android 2" }, alvo: "endpoint" }));
const hab = (await como(G, "select public.salvar_habito(null, 'Ler', 'individual', $1::jsonb) as id",
  [JSON.stringify([{ usuario_id: G, dias_semana: [0, 1, 2, 3, 4, 5, 6], horario: null, lembrete: false, detalhe: null }])]))[0]?.id;
const hoje = (await como(G, "select public.hoje_para_mim()::text as d"))[0].d; // só hoje ou ontem são aceitos
const reg = { habito_id: hab, data: hoje };
confere("marcar hábito (upsert ignoreDuplicates)", await postgrest(G, { tabela: "habito_registros", metodo: "upsert", ignorar: true, corpo: reg, alvo: "habito_id, usuario_id, data" }));
confere("marcar o mesmo dia de novo não dá erro", await postgrest(G, { tabela: "habito_registros", metodo: "upsert", ignorar: true, corpo: reg, alvo: "habito_id, usuario_id, data" }));

// ---- Etapa 3: preferências, incentivo e hábito "Nosso" (que dispara avisos) ----
const PERFIL = "id, nome, fuso_horario, lembrete_gastos, lembrete_gastos_horario, avisar_habito_nosso, dia_deposito";
confere("salvarPreferencias (update lembrete de gastos)", await postgrest(G, { tabela: "perfis", metodo: "update", corpo: { lembrete_gastos: true, lembrete_gastos_horario: "21:30" }, id: G, retorno: PERFIL }), (r) => r[0]?.lembrete_gastos === true);
confere("salvarPreferencias (update aviso de hábito Nosso)", await postgrest(G, { tabela: "perfis", metodo: "update", corpo: { avisar_habito_nosso: false }, id: G, retorno: PERFIL }), (r) => r[0]?.avisar_habito_nosso === false);
confere("salvarPreferencias (update dia de guardar)", await postgrest(G, { tabela: "perfis", metodo: "update", corpo: { dia_deposito: 25 }, id: G, retorno: PERFIL }), (r) => r[0]?.dia_deposito === 25);
confere("salvarPerfil continua (nome e fuso)", await postgrest(G, { tabela: "perfis", metodo: "update", corpo: { nome: "Gabriel", fuso_horario: "America/Bahia" }, id: G, retorno: PERFIL }), (r) => r[0]?.nome === "Gabriel");
const nosso = (await como(G, "select public.salvar_habito(null, 'Correr', 'compartilhado', $1::jsonb) as id", [JSON.stringify([G, A].map((u) =>
  ({ usuario_id: u, dias_semana: [0, 1, 2, 3, 4, 5, 6], horario: null, lembrete: false, detalhe: null })))]));
confere("criar hábito Nosso (o gatilho avisa a Ana sem erro de permissão)", nosso, (r) => !!r[0]?.id);
const correr = nosso[0]?.id;
confere("darIncentivo (insert habito_id, para_usuario)", await postgrest(G, { tabela: "incentivos", metodo: "insert", corpo: { habito_id: correr, para_usuario: A } }));
const hojeAna = (await como(A, "select public.hoje_para_mim()::text as d"))[0].d;
confere("marcar hábito Nosso (o gatilho avisa o par sem erro de permissão)", await postgrest(A, { tabela: "habito_registros", metodo: "upsert", ignorar: true, corpo: { habito_id: correr, data: hojeAna }, alvo: "habito_id, usuario_id, data" }));
confere("carregarMeusIncentivos (select)", await como(G, "select habito_id, para_usuario, data from public.incentivos where de_usuario = $1", [G]), (r) => r.length === 1);

// ---- o que deve continuar proibido ----
const negado = async (nome, sql, params) => {
  const r = await como(G, sql, params);
  const passou = typeof r === "string" && r.includes("permission denied");
  if (!passou) falhas++;
  console.log((passou ? "ok   " : "FALHA") + " " + nome + (passou ? "" : "  -> " + JSON.stringify(r)));
};
await negado("trocar o dono de um plano continua proibido", "update public.planos_mes set usuario_id = $1", [A]);
await negado("apagar plano continua proibido", "delete from public.planos_mes");
await negado("trocar o dono de um gasto continua proibido", "update public.gastos set usuario_id = $1", [A]);
await negado("trocar o dono de um fixo continua proibido", "update public.gastos_fixos set usuario_id = $1", [A]);
await negado("mudar criado_em do plano continua proibido", "update public.planos_mes set criado_em = now()");
await negado("trocar o dono de uma entrada é proibido", "update public.entradas set usuario_id = $1", [A]);
await negado("mudar criado_em de uma entrada é proibido", "update public.entradas set criado_em = now()");
await negado("mudar a caixinha direto na tabela é proibido (só pelo salvar_caixinha)", "update public.caixinhas set meta_total = 1");
await negado("marcar um movimento como saldo inicial é proibido", "update public.depositos set inicial = true");
await negado("mudar o tipo de um movimento é proibido", "update public.depositos set tipo = 'deposito'");
await negado("mexer nos horários direto na tabela é proibido (só pelo salvar_habito)", "update public.habito_participantes set horarios = '{}'");

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
