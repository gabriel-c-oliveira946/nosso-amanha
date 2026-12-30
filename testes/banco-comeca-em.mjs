// "Começa em" no hábito, para cada pessoa (migração 20261229000000).
// * salvar_habito guarda a data (ou null), recusa data inválida e não apaga a
//   data quando o app da versão anterior salva sem o campo.
// * Cada pessoa muda só a própria data (quem cria um "Nosso" preenche a do outro).
// * Antes da data: sem lembrete, e o aviso do hábito "Nosso" não diz "é a sua vez".
import { criarBanco, papeis, placar, erro, G, A, C } from "./_banco.mjs";

const { db } = await criarBanco();
const como = papeis(db);
const { confere, fim } = placar();
const sql = async (q, p) => (await db.query(q, p)).rows; // como dono do banco (sem RLS)

await sql(`update public.perfis set nome = 'Gabriel' where id = $1`, [G]);
await sql(`update public.perfis set nome = 'Ana' where id = $1`, [A]);
const grupo = (await como(G, "select * from public.criar_grupo('Gabriel e Ana')"))[0];
await como(A, "select * from public.entrar_no_grupo($1)", [grupo.codigo_convite]);
await como(C, "select * from public.criar_grupo('Outro')");

const part = (u, extra = {}) => ({ usuario_id: u, frequencia: "dias", dias_semana: [0, 1, 2, 3, 4, 5, 6], horarios: [], lembrete: false, detalhe: null, ...extra });
const salvar = async (uid, id, nome, tipo, parts) => {
  const r = await como(uid, "select public.salvar_habito($1, $2, $3, $4::jsonb) as id", [id, nome, tipo, JSON.stringify(parts)]);
  return Array.isArray(r) ? r[0].id : r;
};
const comecaEm = async (habito, usuario) =>
  (await sql("select comeca_em::text as d from public.habito_participantes where habito_id = $1 and usuario_id = $2", [habito, usuario]))[0]?.d ?? null;

// ---- Salvar ----
const academia = await salvar(G, null, "Academia", "individual", [part(G, { horarios: ["09:00"], lembrete: true, comeca_em: "2027-01-04" })]);
confere("cria o hábito com 'Começa em' 04/01/2027", await comecaEm(academia, G) === "2027-01-04", academia);
const ler = await salvar(G, null, "Ler", "individual", [part(G, { comeca_em: null })]);
confere("sem data: começa já (null)", await comecaEm(ler, G) === null);
await salvar(G, ler, "Ler", "individual", [part(G, { comeca_em: "" })]);
confere("data vazia vira null", await comecaEm(ler, G) === null);
confere("data que não existe (30/02) é recusada", erro(await salvar(G, ler, "Ler", "individual", [part(G, { comeca_em: "2027-02-30" })]), "comeca_em_invalida"));
confere("texto que não é data é recusado", erro(await salvar(G, ler, "Ler", "individual", [part(G, { comeca_em: "amanhã" })]), "comeca_em_invalida"));
confere("ano absurdo é recusado", erro(await salvar(G, ler, "Ler", "individual", [part(G, { comeca_em: "9999-01-01" })]), "comeca_em_invalida"));
const semCampo = part(G, { horarios: ["09:00"], lembrete: true });
delete semCampo.comeca_em;
await salvar(G, academia, "Academia", "individual", [semCampo]);
confere("app da versão anterior (sem o campo) não apaga a data", await comecaEm(academia, G) === "2027-01-04");

// Hábito "Nosso": quem cria preenche a data do outro; depois, cada um muda só a sua.
const correr = await salvar(G, null, "Correr", "compartilhado", [part(G), part(A, { comeca_em: "2027-01-10" })]);
confere("hábito Nosso: Gabriel cria já com a data da Ana", await comecaEm(correr, A) === "2027-01-10" && await comecaEm(correr, G) === null);
await salvar(A, correr, "Correr", "compartilhado", [part(G, { comeca_em: "2030-01-01" }), part(A, { comeca_em: "2027-01-12" })]);
confere("Ana muda a própria data, mas não a do Gabriel", await comecaEm(correr, A) === "2027-01-12" && await comecaEm(correr, G) === null);
await salvar(G, correr, "Correr", "compartilhado", [part(G), part(A, { comeca_em: null })]);
confere("…e Gabriel não muda a da Ana", await comecaEm(correr, A) === "2027-01-12");
confere("Ana lê a data do Gabriel (mesmo grupo)", (await como(A, "select comeca_em from public.habito_participantes where habito_id = $1", [correr])).length === 2);
confere("Carla (outro grupo) não vê", (await como(C, "select comeca_em from public.habito_participantes where habito_id = $1", [correr])).length === 0);
confere("ninguém muda a data direto na tabela (só pelo salvar_habito)",
  erro(await como(G, "update public.habito_participantes set comeca_em = null where habito_id = $1", [academia]), "permission denied"));

// ---- Lembretes ----
await sql("update public.habito_participantes set criado_em = '2026-12-01T12:00:00Z'");
await sql("update public.notificacoes set enviada_em = now()");
const preparar = async (agora) => {
  const r = await como("servico", "select * from public.preparar_notificacoes($1)", [agora]);
  if (!Array.isArray(r)) confere(`preparar_notificacoes(${agora}) rodou sem erro`, false, r);
  return Array.isArray(r) ? r.filter((n) => n.n_tipo === "lembrete" && n.n_titulo === "⏰ Academia") : [];
};
confere("antes do 'Começa em' (28/12, 09:00): sem lembrete", (await preparar("2026-12-28T12:00:00Z")).length === 0);
confere("na véspera (03/01, 09:00): ainda sem lembrete", (await preparar("2027-01-03T12:00:00Z")).length === 0);
confere("no dia (04/01, 09:00): o lembrete chega", (await preparar("2027-01-04T12:00:00Z")).length === 1);
confere("e nos dias seguintes também", (await preparar("2027-01-05T12:00:00Z")).length === 1);

// Modo semanal (dias preferidos), também respeita a data.
const yoga = await salvar(G, null, "Yoga", "individual", [part(G, { frequencia: "semana", vezes_semana: 2, dias_semana: [1], horarios: ["07:00"], lembrete: true, comeca_em: "2027-01-11" })]);
await sql("update public.habito_participantes set criado_em = '2026-12-01T12:00:00Z' where habito_id = $1", [yoga]);
const daYoga = async (agora) => {
  const r = await como("servico", "select * from public.preparar_notificacoes($1)", [agora]);
  return r.filter((n) => n.n_titulo === "⏰ Yoga").length;
};
confere("semanal: segunda antes do início, sem lembrete", await daYoga("2027-01-04T10:00:00Z") === 0);
confere("semanal: segunda do início, lembra", await daYoga("2027-01-11T10:00:00Z") === 1);

// ---- Aviso do hábito "Nosso" ("Quando der, é a sua vez") ----
// Ana só começa daqui a 10 dias: quando Gabriel marca hoje, ela recebe só
// "Mandou bem!" (ainda não é a vez dela). Sem data, seria "é a sua vez".
const hojeG = (await como(G, "select public.hoje_para_mim()::text as d"))[0].d;
const daquiA10 = (await sql("select ($1::date + 10)::text as d", [hojeG]))[0].d;
const nadar = await salvar(G, null, "Nadar", "compartilhado", [part(G), part(A, { comeca_em: daquiA10 })]);
const pedalar = await salvar(G, null, "Pedalar", "compartilhado", [part(G), part(A)]);
await como(G, "insert into public.habito_registros (habito_id, data) values ($1, $2)", [nadar, hojeG]);
await como(G, "insert into public.habito_registros (habito_id, data) values ($1, $2)", [pedalar, hojeG]);
const aviso = async (habito) => (await sql("select corpo from public.notificacoes where tipo = 'concluiu' and chave like $1", [`concluiu:${habito}:%`]))[0]?.corpo;
confere("Ana antes do início: 'Mandou bem! ✨' (não 'é a sua vez')", await aviso(nadar) === "Mandou bem! ✨", await aviso(nadar));
confere("Ana sem data: 'Quando der, é a sua vez. 💪'", await aviso(pedalar) === "Quando der, é a sua vez. 💪", await aviso(pedalar));

fim();
