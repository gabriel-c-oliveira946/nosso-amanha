// Hábitos com quantidade (Etapa 5.1, migração 20261231000000).
// * salvar_habito guarda "como marcar" (sim ou não / quantidade, meta e
//   unidade) de cada pessoa, recusa meta e unidade inválidas e não apaga nada
//   quando o app da versão anterior salva sem esses campos.
// * ajustar_quantidade (+1 / −1) e completar_quantidade ("Fiz ontem"): só a
//   própria pessoa, só hoje ou ontem, só em hábito de quantidade.
// * O dia só conta como feito ao chegar na meta: lembretes ("Faltam 3 copos
//   hoje") continuam até lá, a semana só conta dias completos e o aviso do
//   hábito "Nosso" sai uma vez, quando chega na meta.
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

const part = (u, extra = {}) => ({ usuario_id: u, frequencia: "dias", dias_semana: [0, 1, 2, 3, 4, 5, 6], horarios: [], lembrete: false, detalhe: null, comeca_em: null, ...extra });
const copos = (u, extra = {}) => part(u, { medida: "quantidade", meta_dia: 8, unidade: "copos", ...extra });
const salvar = async (uid, id, nome, tipo, parts) => {
  const r = await como(uid, "select public.salvar_habito($1, $2, $3, $4::jsonb) as id", [id, nome, tipo, JSON.stringify(parts)]);
  return Array.isArray(r) ? r[0].id : r;
};
const medida = async (habito, usuario) =>
  (await sql("select medida, meta_dia, unidade from public.habito_participantes where habito_id = $1 and usuario_id = $2", [habito, usuario]))[0];
const ajustar = async (uid, habito, data, delta) => {
  const r = await como(uid, "select public.ajustar_quantidade($1, $2, $3) as q", [habito, data, delta]);
  return Array.isArray(r) ? r[0].q : r;
};
const completar = async (uid, habito, data) => {
  const r = await como(uid, "select public.completar_quantidade($1, $2) as q", [habito, data]);
  return Array.isArray(r) ? r[0].q : r;
};
const noDia = async (habito, usuario, data) =>
  (await sql("select quantidade from public.habito_registros where habito_id = $1 and usuario_id = $2 and data = $3", [habito, usuario, data]))[0]?.quantidade ?? 0;

const hojeG = (await como(G, "select public.hoje_para_mim()::text as d"))[0].d;
const diaMais = async (dia, n) => (await sql("select ($1::date + $2::int)::text as d", [dia, n]))[0].d;
const ontemG = await diaMais(hojeG, -1);

// ---- Salvar ----
const agua = await salvar(G, null, "Beber água", "individual", [copos(G)]);
let m = await medida(agua, G);
confere("cria hábito de quantidade: 8 copos", m.medida === "quantidade" && m.meta_dia === 8 && m.unidade === "copos", m);
const ler = await salvar(G, null, "Ler", "individual", [part(G, { medida: "quantidade", meta_dia: "10", unidade: "  páginas  " })]);
m = await medida(ler, G);
confere("meta em texto vira número e a unidade perde os espaços", m.meta_dia === 10 && m.unidade === "páginas", m);
const correr = await salvar(G, null, "Correr", "individual", [part(G)]);
m = await medida(correr, G);
confere("sem 'medida': sim ou não (como antes)", m.medida === "sim_nao" && m.meta_dia === null && m.unidade === null, m);
await salvar(G, correr, "Correr", "individual", [part(G, { medida: "sim_nao", meta_dia: 5, unidade: "km" })]);
m = await medida(correr, G);
confere("sim ou não ignora meta e unidade", m.meta_dia === null && m.unidade === null, m);

for (const [titulo, extra, codigo] of [
  ["meta 0 é recusada", { meta_dia: 0 }, "meta_invalida"],
  ["meta negativa é recusada", { meta_dia: -3 }, "meta_invalida"],
  ["meta acima de 1000 é recusada", { meta_dia: 1001 }, "meta_invalida"],
  ["meta que não é número é recusada", { meta_dia: "oito" }, "meta_invalida"],
  ["meta quebrada (2.5) é recusada", { meta_dia: 2.5 }, "meta_invalida"],
  ["sem meta é recusada", { meta_dia: null }, "meta_invalida"],
  ["unidade vazia é recusada", { unidade: "   " }, "unidade_vazia"],
  ["sem unidade é recusada", { unidade: null }, "unidade_vazia"],
  ["medida desconhecida é recusada", { medida: "litros" }, "medida_invalida"],
]) {
  confere(titulo, erro(await salvar(G, agua, "Beber água", "individual", [copos(G, extra)]), codigo));
}
await salvar(G, agua, "Beber água", "individual", [copos(G, { unidade: "copinhos de 200 ml cada um, bem cheios" })]);
confere("unidade longa é cortada em 20 letras", (await medida(agua, G)).unidade.length === 20);
await salvar(G, agua, "Beber água", "individual", [copos(G)]);

const antigo = part(G);
delete antigo.medida;
await salvar(G, agua, "Beber água", "individual", [antigo]);
m = await medida(agua, G);
confere("app da versão anterior (sem os campos) não apaga meta nem unidade", m.medida === "quantidade" && m.meta_dia === 8 && m.unidade === "copos", m);
confere("ninguém muda a meta direto na tabela (só pelo salvar_habito)",
  erro(await como(G, "update public.habito_participantes set meta_dia = 1 where habito_id = $1", [agua]), "permission denied"));

// Hábito "Nosso": cada um com a própria meta; cada um muda só a sua.
const aguaNossa = await salvar(G, null, "Água juntos", "compartilhado", [copos(G), copos(A, { meta_dia: 6 })]);
confere("Nosso: Gabriel cria com 8 para ele e 6 para a Ana",
  (await medida(aguaNossa, G)).meta_dia === 8 && (await medida(aguaNossa, A)).meta_dia === 6);
await salvar(A, aguaNossa, "Água juntos", "compartilhado", [copos(G, { meta_dia: 1 }), copos(A, { meta_dia: 5 })]);
confere("Ana muda a própria meta, mas não a do Gabriel",
  (await medida(aguaNossa, A)).meta_dia === 5 && (await medida(aguaNossa, G)).meta_dia === 8);
const misto = await salvar(G, null, "Ler juntos", "compartilhado", [part(G, { medida: "quantidade", meta_dia: 10, unidade: "páginas" }), part(A)]);
confere("Nosso: cada pessoa pode marcar de um jeito (Gabriel páginas, Ana sim ou não)",
  (await medida(misto, G)).medida === "quantidade" && (await medida(misto, A)).medida === "sim_nao");

// ---- Somar e tirar ----
confere("+1: 1 copo", await ajustar(G, agua, hojeG, 1) === 1);
confere("+1: 2 copos", await ajustar(G, agua, hojeG, 1) === 2);
confere("−1: volta para 1", await ajustar(G, agua, hojeG, -1) === 1);
confere("−1: chega a 0 e apaga o registro do dia", await ajustar(G, agua, hojeG, -1) === 0 && await noDia(agua, G, hojeG) === 0);
confere("−1 com 0 continua 0 (não fica negativo)", await ajustar(G, agua, hojeG, -1) === 0 && await noDia(agua, G, hojeG) === 0);
confere("ontem também pode", await ajustar(G, agua, ontemG, 1) === 1);
confere("anteontem não", erro(await ajustar(G, agua, await diaMais(hojeG, -2), 1), "so_hoje_ou_ontem"));
confere("amanhã não", erro(await ajustar(G, agua, await diaMais(hojeG, 1), 1), "so_hoje_ou_ontem"));
confere("hábito de sim ou não não usa quantidade", erro(await ajustar(G, correr, hojeG, 1), "habito_sem_quantidade"));
confere("Ana não soma no hábito individual do Gabriel", erro(await ajustar(A, agua, hojeG, 1), "habito_nao_encontrado"));
confere("Carla (outro grupo) não soma", erro(await ajustar(C, agua, hojeG, 1), "habito_nao_encontrado"));
confere("sem login não soma", erro(await como(null, "select public.ajustar_quantidade($1, $2, 1)", [agua, hojeG]), "permission denied"));
confere("pulo de 0 é recusado", erro(await ajustar(G, agua, hojeG, 0), "quantidade_invalida"));
confere("pulo enorme é recusado", erro(await ajustar(G, agua, hojeG, 500), "quantidade_invalida"));
confere("ninguém muda a quantidade direto na tabela",
  erro(await como(G, "update public.habito_registros set quantidade = 99 where habito_id = $1", [agua]), "permission denied"));
confere("nem cria registro já com quantidade",
  erro(await como(G, "insert into public.habito_registros (habito_id, data, quantidade) values ($1, $2, 50)", [agua, hojeG]), "permission denied"));
for (let i = 0; i < 9; i++) await ajustar(G, agua, hojeG, 1);
confere("passar da meta é permitido (9 de 8)", await noDia(agua, G, hojeG) === 9);
confere("Ana lê a quantidade do Gabriel (mesmo grupo)",
  (await como(A, "select quantidade from public.habito_registros where habito_id = $1 and data = $2", [agua, hojeG]))[0]?.quantidade === 9);

// ---- "Fiz ontem": completa a meta ----
confere("Fiz ontem: de 1 vai para 8", await completar(G, agua, ontemG) === 8);
await ajustar(G, agua, ontemG, 2);
confere("Fiz ontem de novo com 10: continua 10", await completar(G, agua, ontemG) === 10);
confere("Fiz ontem só ontem ou hoje", erro(await completar(G, agua, await diaMais(hojeG, -2)), "so_hoje_ou_ontem"));
confere("Fiz ontem em sim ou não usa o caminho de sempre", erro(await completar(G, correr, ontemG), "habito_sem_quantidade"));

// ---- O que é feito ----
const feito = async (habito, usuario, dia) =>
  (await sql("select public.feito_no_dia(p, $3) as f from public.habito_participantes p where habito_id = $1 and usuario_id = $2", [habito, usuario, dia]))[0].f;
// Direto na tabela (dias fora de hoje e ontem), com a meta de cada dia.
await sql("insert into public.habito_registros (habito_id, usuario_id, data, quantidade, meta) values ($1, $2, '2027-01-04', 7, 8), ($1, $2, '2027-01-05', 8, 8)", [agua, G]);
confere("7 de 8 não é feito", await feito(agua, G, "2027-01-04") === false);
confere("8 de 8 é feito", await feito(agua, G, "2027-01-05") === true);
confere("dia sem nada não é feito", await feito(agua, G, "2027-01-06") === false);
await sql("insert into public.habito_registros (habito_id, usuario_id, data) values ($1, $2, '2027-01-04')", [correr, G]);
confere("sim ou não: marcou, é feito", await feito(correr, G, "2027-01-04") === true);

// Modo semanal: só dias completos contam para a meta da semana.
const academia = await salvar(G, null, "Flexões", "individual", [part(G, { frequencia: "semana", vezes_semana: 2, dias_semana: [], medida: "quantidade", meta_dia: 20, unidade: "flexões" })]);
await sql(`insert into public.habito_registros (habito_id, usuario_id, data, quantidade, meta) values
  ($1, $2, '2027-01-04', 20, 20), ($1, $2, '2027-01-05', 10, 20), ($1, $2, '2027-01-06', 25, 20)`, [academia, G]);
const semana = async (dia) =>
  (await sql("select public.feitas_na_semana(p, $2) as n from public.habito_participantes p where habito_id = $1", [academia, dia]))[0].n;
confere("semana: 20, 10 e 25 de 20 contam 2 dias", await semana("2027-01-07") === 2);
const falta = async (habito, dia) =>
  (await sql("select public.falta_no_dia(p, $2) as f from public.habito_participantes p where habito_id = $1 and usuario_id = $3", [habito, dia, G]))[0].f;
confere("semana batida: não falta mais na quinta", await falta(academia, "2027-01-07") === false);
confere("dia 7 de 8 copos ainda falta", await falta(agua, "2027-01-04") === true);
confere("dia 8 de 8 copos não falta", await falta(agua, "2027-01-05") === false);

// ---- Lembretes ----
const lembrar = await salvar(G, null, "Água", "individual", [copos(G, { horarios: ["10:00", "13:00", "16:00", "19:00"], lembrete: true })]);
const unico = await salvar(G, null, "Ler", "individual", [part(G, { medida: "quantidade", meta_dia: 1, unidade: "capítulo", horarios: ["21:00"], lembrete: true })]);
await sql("update public.habito_participantes set criado_em = '2026-12-01T12:00:00Z'");
await sql("update public.notificacoes set enviada_em = now()");
const lembretes = async (agora, titulo = "⏰ Água") => {
  const r = await como("servico", "select * from public.preparar_notificacoes($1)", [agora]);
  if (!Array.isArray(r)) { confere(`preparar_notificacoes(${agora}) rodou sem erro`, false, r); return []; }
  return r.filter((n) => n.n_tipo === "lembrete" && n.n_titulo === titulo);
};
// Fuso do Gabriel: America/Sao_Paulo (UTC−3). 10h = 13:00Z.
let l = await lembretes("2027-01-11T13:00:00Z");
confere("10h sem nada: 'Faltam 8 copos hoje'", l.length === 1 && l[0].n_corpo === "Faltam 8 copos hoje 💪", l[0]?.n_corpo);
await sql("insert into public.habito_registros (habito_id, usuario_id, data, quantidade, meta) values ($1, $2, '2027-01-11', 3, 8)", [lembrar, G]);
l = await lembretes("2027-01-11T16:00:00Z");
confere("13h com 3: 'Faltam 5 copos hoje'", l.length === 1 && l[0].n_corpo === "Faltam 5 copos hoje 💪", l[0]?.n_corpo);
await sql("update public.habito_registros set quantidade = 7 where habito_id = $1 and data = '2027-01-11'", [lembrar]);
l = await lembretes("2027-01-11T19:00:00Z");
confere("16h com 7: 'Falta 1 para a meta de 8 copos hoje'", l.length === 1 && l[0].n_corpo === "Falta 1 para a meta de 8 copos hoje 💪", l[0]?.n_corpo);
await sql("update public.habito_registros set quantidade = 8 where habito_id = $1 and data = '2027-01-11'", [lembrar]);
confere("19h com a meta batida: sem lembrete", (await lembretes("2027-01-11T22:00:00Z")).length === 0);
await salvar(G, lembrar, "Água", "individual", [copos(G, { horarios: ["10:00"], lembrete: true, detalhe: "garrafa azul" })]);
l = await lembretes("2027-01-12T13:00:00Z");
confere("com detalhe: 'garrafa azul · Faltam 8 copos hoje'", l[0]?.n_corpo === "garrafa azul · Faltam 8 copos hoje 💪", l[0]?.n_corpo);
l = await lembretes("2027-01-13T00:00:00Z", "⏰ Ler");
confere("meta 1: 'Falta 1 para a meta de 1 capítulo hoje'", l[0]?.n_corpo === "Falta 1 para a meta de 1 capítulo hoje 💪", l[0]?.n_corpo);
const doCorrer = await salvar(G, correr, "Correr", "individual", [part(G, { horarios: ["07:00"], lembrete: true })]);
await sql("update public.habito_participantes set criado_em = '2026-12-01T12:00:00Z' where habito_id = $1", [doCorrer]);
l = await lembretes("2027-01-12T10:00:00Z", "⏰ Correr");
confere("sim ou não continua com o texto de antes", l[0]?.n_corpo === "Está na hora. Você consegue! 💪", l[0]?.n_corpo);

// ---- Aviso do hábito "Nosso" ----
const avisos = async (habito) =>
  sql("select titulo, corpo from public.notificacoes where tipo = 'concluiu' and chave like $1", [`concluiu:${habito}:%`]);
for (let i = 0; i < 7; i++) await ajustar(G, aguaNossa, hojeG, 1);
confere("Gabriel com 7 de 8: Ana ainda não recebe aviso", (await avisos(aguaNossa)).length === 0);
await ajustar(G, aguaNossa, hojeG, 1);
let av = await avisos(aguaNossa);
confere("8 de 8: Ana recebe 'Gabriel bateu a meta de “Água juntos” (8 copos) ✓'",
  av.length === 1 && av[0].titulo === "Gabriel bateu a meta de “Água juntos” (8 copos) ✓", av);
confere("…com 'Quando der, é a sua vez' (Ana ainda não bateu a dela)", av[0]?.corpo === "Quando der, é a sua vez. 💪", av[0]?.corpo);
await ajustar(G, aguaNossa, hojeG, 1);
await ajustar(G, aguaNossa, hojeG, -2);
await ajustar(G, aguaNossa, hojeG, 1);
confere("passar da meta, tirar e voltar não repete o aviso", (await avisos(aguaNossa)).length === 1);
const hojeA = (await como(A, "select public.hoje_para_mim()::text as d"))[0].d;
for (let i = 0; i < 4; i++) await ajustar(A, aguaNossa, hojeA, 1);
confere("Ana com 4 de 5: Gabriel ainda não recebe", (await avisos(aguaNossa)).length === 1);
await ajustar(A, aguaNossa, hojeA, 1);
av = (await avisos(aguaNossa)).filter((a) => a.titulo.startsWith("Ana"));
confere("Ana 5 de 5: Gabriel recebe 'Vocês dois fizeram hoje!'",
  av.length === 1 && av[0].titulo === "Ana bateu a meta de “Água juntos” (5 copos) ✓" && av[0].corpo === "Vocês dois fizeram hoje! 🎉", av);

// Nosso misto: Ana marca "sim ou não"; o Gabriel ainda está em 3 de 10 páginas.
await ajustar(G, misto, hojeG, 3);
await como(A, "insert into public.habito_registros (habito_id, data) values ($1, $2)", [misto, hojeA]);
av = await avisos(misto);
confere("Ana fez (sim ou não): Gabriel recebe 'Ana fez “Ler juntos” ✓' e 'é a sua vez'",
  av.length === 1 && av[0].titulo === "Ana fez “Ler juntos” ✓" && av[0].corpo === "Quando der, é a sua vez. 💪", av);
await completar(G, misto, hojeG);
av = (await avisos(misto)).filter((a) => a.titulo.startsWith("Gabriel"));
confere("Gabriel completa as 10 páginas: Ana recebe 'Vocês dois fizeram hoje!'", av[0]?.corpo === "Vocês dois fizeram hoje! 🎉", av);

// ---- Trocar de "Sim ou não" para "Quantidade" (e mudar a meta) ----
// Cada dia guarda a meta que valia nele (migração 20261231000001).
const meditar = await salvar(G, null, "Meditar", "individual", [part(G)]);
const dias = { d10: await diaMais(hojeG, -10), d5: await diaMais(hojeG, -5), d3: await diaMais(hojeG, -3) };
await sql("insert into public.habito_registros (habito_id, usuario_id, data) values ($1, $2, $3), ($1, $2, $4)", [meditar, G, dias.d10, dias.d5]);
await como(G, "insert into public.habito_registros (habito_id, data) values ($1, $2), ($1, $3)", [meditar, ontemG, hojeG]);
const linhaDe = async (dia) =>
  (await sql("select quantidade, meta from public.habito_registros where habito_id = $1 and data = $2", [meditar, dia]))[0];
const semanaDe = async (dia) =>
  (await sql("select public.feitas_na_semana(p, $2) as n from public.habito_participantes p where habito_id = $1", [meditar, dia]))[0].n;
const semanaAntes = await semanaDe(dias.d5);
await salvar(G, meditar, "Meditar", "individual", [part(G, { medida: "quantidade", meta_dia: 10, unidade: "minutos" })]);
confere("Sim ou não → 10 minutos: os 'sim' antigos continuam feitos",
  await feito(meditar, G, dias.d10) && await feito(meditar, G, dias.d5));
confere("…e contam na semana como antes", await semanaDe(dias.d5) === semanaAntes && semanaAntes >= 1, [semanaAntes, await semanaDe(dias.d5)]);
let lh = await linhaDe(hojeG), lo = await linhaDe(ontemG);
confere("…o 'sim' de hoje e de ontem vira a meta cheia (10 de 10)",
  lh.quantidade === 10 && lh.meta === 10 && lo.quantidade === 10 && lo.meta === 10, [lh, lo]);
confere("…e o dia antigo fica com a meta dele (1)", (await linhaDe(dias.d10)).meta === 1);

await sql("insert into public.habito_registros (habito_id, usuario_id, data, quantidade, meta) values ($1, $2, $3, 10, 10)", [meditar, G, dias.d3]);
await ajustar(G, meditar, hojeG, -2);
await salvar(G, meditar, "Meditar", "individual", [part(G, { medida: "quantidade", meta_dia: 15, unidade: "minutos" })]);
confere("meta 10 → 15: o dia antigo com 10 de 10 continua feito", await feito(meditar, G, dias.d3));
lh = await linhaDe(hojeG);
confere("…hoje (8) passa a seguir a meta nova: 8 de 15, ainda não feito", lh.quantidade === 8 && lh.meta === 15 && !(await feito(meditar, G, hojeG)), lh);
confere("…somar grava a meta de agora", await ajustar(G, meditar, hojeG, 1) === 9 && (await linhaDe(hojeG)).meta === 15);
await salvar(G, meditar, "Meditar", "individual", [part(G, { medida: "sim_nao" })]);
lh = await linhaDe(hojeG);
confere("Quantidade → Sim ou não: o dia de hoje começado vira feito", lh.meta === 1 && await feito(meditar, G, hojeG), lh);
confere("…e os dias antigos continuam feitos", await feito(meditar, G, dias.d3) && await feito(meditar, G, dias.d10));
const semMedida = part(G);
delete semMedida.medida;
await sql("update public.habito_registros set meta = 1 where habito_id = $1", [meditar]);
await salvar(G, meditar, "Meditar", "individual", [semMedida]);
confere("app da versão anterior (sem 'medida') não mexe nos dias", (await linhaDe(hojeG)).meta === 1);

// Hábito "Nosso": trocar para quantidade com o "sim" de hoje não avisa de novo.
const alongar = await salvar(G, null, "Alongar", "compartilhado", [part(G), part(A)]);
await como(G, "insert into public.habito_registros (habito_id, data) values ($1, $2)", [alongar, hojeG]);
const avisosAntes = (await avisos(alongar)).length;
await salvar(G, alongar, "Alongar", "compartilhado", [part(G, { medida: "quantidade", meta_dia: 5, unidade: "minutos" }), part(A)]);
confere("Nosso: trocar para quantidade com hoje feito não manda outro aviso", avisosAntes === 1 && (await avisos(alongar)).length === 1, [avisosAntes, (await avisos(alongar)).length]);

fim();
