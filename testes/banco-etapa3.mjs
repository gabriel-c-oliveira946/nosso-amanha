// Etapa 3: lembretes, incentivos e avisos (fila "notificacoes").
// O relógio dos lembretes é o parâmetro p_agora de preparar_notificacoes;
// os avisos por gatilho usam o relógio de verdade.
import { criarBanco, papeis, placar, erro, G, A, C } from "./_banco.mjs";

const { db } = await criarBanco();
const como = papeis(db);
const { confere, fim } = placar();
const sql = async (q, p) => (await db.query(q, p)).rows; // como dono do banco (sem RLS)

await sql(`update public.perfis set nome = 'Gabriel' where id = $1`, [G]);
await sql(`update public.perfis set nome = 'Ana', fuso_horario = 'America/Manaus' where id = $1`, [A]); // UTC-4
await sql(`update public.perfis set nome = 'Carla' where id = $1`, [C]);
const grupo = (await como(G, "select * from public.criar_grupo('Gabriel e Ana')"))[0];
await como(A, "select * from public.entrar_no_grupo($1)", [grupo.codigo_convite]);
await como(C, "select * from public.criar_grupo('Outro')");

const part = (u, extra = {}) => ({ usuario_id: u, frequencia: "dias", dias_semana: [0, 1, 2, 3, 4, 5, 6], horario: null, lembrete: false, detalhe: null, ...extra });
const salvar = async (uid, id, nome, tipo, parts) =>
  (await como(uid, "select public.salvar_habito($1, $2, $3, $4::jsonb) as id", [id, nome, tipo, JSON.stringify(parts)]))[0]?.id;
const fila = (usuario, tipo) => sql("select * from public.notificacoes where usuario_id = $1 and tipo = $2 order by criado_em", [usuario, tipo]);
const preparar = async (agora) => {
  const r = await como("servico", "select * from public.preparar_notificacoes($1)", [agora]);
  if (!Array.isArray(r)) confere(`preparar_notificacoes(${agora}) rodou sem erro`, false, r);
  return r;
};
const doTipo = (r, tipo, usuario) => (Array.isArray(r) ? r : []).filter((n) => n.n_tipo === tipo && (!usuario || n.n_usuario === usuario));

// ---- Hábitos de teste (21/12/2026 é segunda-feira) ----
const academia = await salvar(G, null, "Academia", "individual", [part(G, { dias_semana: [1, 3, 5], horario: "07:00", lembrete: true, detalhe: "Treino A" })]);
const correr = await salvar(G, null, "Correr", "individual", [part(G, { frequencia: "semana", vezes_semana: 2, dias_semana: [2, 4], horario: "06:30", lembrete: true })]);

// ---- Aviso "criou um hábito Nosso com você" ----
const ler = await salvar(G, null, "Ler", "compartilhado", [part(G, { horario: "21:00", lembrete: true }), part(A, { horario: "22:00" })]);
let r = await fila(A, "novo_nosso");
confere("criar 'Ler' com a Ana avisa a Ana: 'Gabriel criou “Ler” com você. Confira seus dias.'",
  r.length === 1 && r[0].corpo === "Gabriel criou “Ler” com você. Confira seus dias." && r[0].url === `./#/habitos/${ler}/editar` && r[0].validade_segundos === 86400, r);
confere("quem criou não recebe aviso do próprio hábito", (await fila(G, "novo_nosso")).length === 0);
await salvar(G, ler, "Ler 20 páginas", "compartilhado", [part(G, { horario: "21:00", lembrete: true }), part(A)]);
confere("renomear o hábito não repete o aviso", (await fila(A, "novo_nosso")).length === 1);
await salvar(A, ler, "Ler 20 páginas", "compartilhado", [part(G), part(A, { horario: "22:00", lembrete: true })]);
confere("a Ana ligar o próprio lembrete não avisa ninguém", (await fila(G, "novo_nosso")).length === 0);
const meditar = await salvar(G, null, "Meditar", "individual", [part(G)]);
await salvar(G, meditar, "Meditar", "compartilhado", [part(G), part(A)]);
r = await fila(A, "novo_nosso");
confere("transformar 'Meditar' em Nosso: 'Gabriel incluiu você em “Meditar”'", r.length === 2 && r[1].corpo === "Gabriel incluiu você em “Meditar”. Confira seus dias.", r);
confere("hábito 'Só meu' não gera aviso", (await sql("select count(*)::int n from public.notificacoes where corpo like '%Academia%'"))[0].n === 0);

// Os hábitos "começam" em 01/12, para os lembretes de dezembro valerem.
await sql("update public.habito_participantes set criado_em = '2026-12-01T12:00:00Z'");
// Esvazia a fila (os avisos acima já foram conferidos).
await sql("update public.notificacoes set enviada_em = now()");

// ---- Lembrete de hábito, modo "Em dias certos" ----
r = await preparar("2026-12-21T10:00:00Z"); // seg 07:00 na Bahia
let l = doTipo(r, "lembrete", G);
confere("seg 07:00 (Bahia): lembrete da Academia, com o detalhe", l.length === 1 && l[0].n_titulo === "⏰ Academia" && l[0].n_corpo === "Treino A · Está na hora. Você consegue! 💪" && l[0].n_ttl === 1800 && l[0].n_url === `./#/habitos/${academia}`, r); // desde a 4.2: abre o hábito
confere("…e só ele (nada para a Ana, nada de outros hábitos)", Array.isArray(r) && r.length === 1, r);
confere("um minuto depois não repete", (await preparar("2026-12-21T10:01:00Z")).length === 0);
confere("ter 07:00: Academia não é dia (seg, qua, sex)", doTipo(await preparar("2026-12-22T10:00:00Z"), "lembrete").every((n) => !n.n_titulo.includes("Academia")));
await sql("insert into public.habito_registros (habito_id, usuario_id, data) values ($1, $2, '2026-12-23')", [academia, G]);
confere("qua 07:00 já feito: não lembra", doTipo(await preparar("2026-12-23T10:00:00Z"), "lembrete").length === 0);
confere("sex 06:59: ainda não", doTipo(await preparar("2026-12-25T09:59:00Z"), "lembrete").length === 0);
confere("sex 07:09 (cron atrasou): ainda lembra", doTipo(await preparar("2026-12-25T10:09:00Z"), "lembrete", G).length === 1);
confere("seg 28 07:11 (passou da folga de 10 min): não lembra mais", doTipo(await preparar("2026-12-28T10:11:00Z"), "lembrete").length === 0);
await como(G, "select public.definir_habito_ativo($1, false)", [academia]);
confere("hábito arquivado não lembra", doTipo(await preparar("2026-12-30T10:00:00Z"), "lembrete").length === 0);
await como(G, "select public.definir_habito_ativo($1, true)", [academia]);

// ---- Modo "Algumas vezes por semana" (2x, preferidos ter e qui, 06:30) ----
confere("seg 06:30: não é dia preferido, não lembra", doTipo(await preparar("2026-12-21T09:30:00Z"), "lembrete").length === 0);
await sql("insert into public.habito_registros (habito_id, usuario_id, data) values ($1, $2, '2026-12-21')", [correr, G]);
l = doTipo(await preparar("2026-12-22T09:30:00Z"), "lembrete", G);
confere("ter 06:30: lembra com 'Já foram 1 de 2 esta semana'", l.length === 1 && l[0].n_corpo === "Já foram 1 de 2 esta semana. Bora? 💪", l);
await sql("insert into public.habito_registros (habito_id, usuario_id, data) values ($1, $2, '2026-12-23')", [correr, G]);
confere("qui 06:30 com a meta batida (seg + qua): não lembra", doTipo(await preparar("2026-12-24T09:30:00Z"), "lembrete").length === 0);
l = doTipo(await preparar("2026-12-29T09:30:00Z"), "lembrete", G);
confere("semana nova (ter 29): lembra de novo com 0 de 2", l.length === 1 && l[0].n_corpo.startsWith("Já foram 0 de 2"), l);

// ---- Fuso de cada pessoa ----
r = await preparar("2026-12-22T02:00:00Z"); // 22:00 de seg 21 em Manaus; 23:00 na Bahia
l = doTipo(r, "lembrete");
confere("22:00 em Manaus: lembrete de 'Ler' da Ana, com a data de lá (21/12)", l.length === 1 && l[0].n_usuario === A && l[0].n_titulo === "⏰ Ler 20 páginas", r);
confere("…a chave usa o dia de Manaus", (await sql("select chave from public.notificacoes where id = $1", [l[0]?.n_id]))[0]?.chave === `lembrete:${ler}:${A}:2026-12-21:22:00`); // desde a 4.2: com o horário
confere("Gabriel (21:00 na Bahia = 00:00Z) já tinha passado: nada para ele", l.every((n) => n.n_usuario !== G));
l = doTipo(await preparar("2026-12-23T00:05:00Z"), "lembrete", G);
confere("ter 21:05 na Bahia: 'Ler' do Gabriel", l.length === 1 && l[0].n_titulo === "⏰ Ler 20 páginas", l);

// ---- "Anotou seus gastos de hoje?" ----
confere("desligado por padrão", doTipo(await preparar("2026-12-22T00:00:00Z"), "gastos").length === 0);
r = await como(G, "update public.perfis set lembrete_gastos = true, lembrete_gastos_horario = '21:30' where id = $1 returning lembrete_gastos", [G]);
confere("Gabriel liga o lembrete de gastos às 21:30", r[0]?.lembrete_gastos === true, r);
confere("Gabriel não muda as preferências da Ana", (await como(G, "update public.perfis set lembrete_gastos = true where id = $1 returning id", [A])).length === 0);
await como(G, "insert into public.gastos (valor, data) values (10, '2026-12-23')");
confere("qua 23 com gasto anotado: não lembra", doTipo(await preparar("2026-12-24T00:30:00Z"), "gastos").length === 0);
l = doTipo(await preparar("2026-12-25T00:30:00Z"), "gastos", G);
confere("qui 24 sem gastos: 'Anotou seus gastos de hoje? 📝', abre o + Gasto, validade 2 h",
  l.length === 1 && l[0].n_titulo === "Anotou seus gastos de hoje? 📝" && l[0].n_url === "./#/hoje/gasto" && l[0].n_ttl === 7200, l);
await como(G, "update public.perfis set lembrete_gastos_horario = '23:55' where id = $1", [G]);
l = doTipo(await preparar("2026-12-26T03:02:00Z"), "gastos", G); // 00:02 de sáb 26 na Bahia
confere("23:55 e o cron chega 00:02: ainda lembra, do dia certo (25)", l.length === 1, l);
confere("…chave do dia 25", (await sql("select chave from public.notificacoes where id = $1", [l[0]?.n_id]))[0]?.chave === `gastos:${G}:2026-12-25`);

// ---- Dia do depósito ----
confere("dia do depósito 32 é recusado", erro(await como(G, "update public.perfis set dia_deposito = 32 where id = $1", [G])));
await como(G, "update public.perfis set dia_deposito = 31 where id = $1", [G]);
confere("27/02 às 10h: ainda não", doTipo(await preparar("2027-02-27T13:00:00Z"), "deposito").length === 0);
confere("28/02 às 09:59: ainda não", doTipo(await preparar("2027-02-28T12:59:00Z"), "deposito").length === 0);
l = doTipo(await preparar("2027-02-28T13:00:00Z"), "deposito", G);
confere("dia 31 em fevereiro = dia 28, às 10h: 'Hoje é dia de guardar para o nosso amanhã.'", l.length === 1 && l[0].n_corpo === "Hoje é dia de guardar para o nosso amanhã." && l[0].n_url === "./#/dinheiro/caixinha", l);
confere("mais tarde no mesmo dia não repete", doTipo(await preparar("2027-02-28T18:00:00Z"), "deposito").length === 0);
confere("em março, dia 31", doTipo(await preparar("2027-03-31T13:00:00Z"), "deposito", G).length === 1 && doTipo(await preparar("2027-03-30T13:00:00Z"), "deposito").length === 0);
await como(G, "update public.perfis set dia_deposito = null, lembrete_gastos = false where id = $1", [G]);

// ---- Incentivo ----
r = await como(G, "insert into public.incentivos (habito_id, para_usuario) values ($1, $2) returning data, de_usuario", [ler, A]);
confere("Gabriel dá um incentivo à Ana em 'Ler' (data = hoje dele)", r[0]?.de_usuario === G && Array.isArray(r), r);
confere("segundo incentivo no mesmo hábito e dia é recusado", erro(await como(G, "insert into public.incentivos (habito_id, para_usuario) values ($1, $2)", [ler, A])));
confere("incentivo num hábito de que a Ana não participa é recusado", erro(await como(G, "insert into public.incentivos (habito_id, para_usuario) values ($1, $2)", [academia, A])));
confere("incentivo para si mesmo é recusado", erro(await como(G, "insert into public.incentivos (habito_id, para_usuario) values ($1, $2)", [meditar, G])));
confere("não dá para escolher a data", erro(await como(G, "insert into public.incentivos (habito_id, para_usuario, data) values ($1, $2, '2026-01-01')", [meditar, A]), "permission denied"));
confere("não dá para mandar em nome de outra pessoa", erro(await como(G, "insert into public.incentivos (habito_id, para_usuario, de_usuario) values ($1, $2, $2)", [meditar, A]), "permission denied"));
confere("Carla (outro grupo) não manda incentivo", erro(await como(C, "insert into public.incentivos (habito_id, para_usuario) values ($1, $2)", [meditar, A])));
confere("Ana vê o incentivo; Carla não", (await como(A, "select * from public.incentivos")).length === 1 && (await como(C, "select * from public.incentivos")).length === 0);
r = await fila(A, "incentivo");
confere("aviso para a Ana: 'Gabriel mandou um incentivo 💛', validade 2 h", r.length === 1 && r[0].titulo === "Gabriel mandou um incentivo 💛" && r[0].corpo === "“Ler 20 páginas”: você consegue! Estou torcendo por você." && r[0].validade_segundos === 7200, r);

// ---- Hábito "Nosso" concluído ----
r = await como(A, "insert into public.habito_registros (habito_id, data) values ($1, public.hoje_para_mim()) returning id", [ler]);
confere("Ana marca 'Ler' hoje", Array.isArray(r) && r.length === 1, r);
r = await fila(G, "concluiu");
confere("Gabriel recebe 'Ana fez “Ler 20 páginas” ✓' / 'Quando der, é a sua vez. 💪'", r.length === 1 && r[0].titulo === "Ana fez “Ler 20 páginas” ✓" && r[0].corpo === "Quando der, é a sua vez. 💪", r);
await como(G, "insert into public.habito_registros (habito_id, data) values ($1, public.hoje_para_mim())", [ler]);
r = await fila(A, "concluiu");
confere("Gabriel marca depois: a Ana recebe 'Vocês dois fizeram hoje! 🎉'", r.length === 1 && r[0].corpo === "Vocês dois fizeram hoje! 🎉", r);
await como(A, "delete from public.habito_registros where habito_id = $1 and usuario_id = $2", [ler, A]);
await como(A, "insert into public.habito_registros (habito_id, data) values ($1, public.hoje_para_mim())", [ler]);
confere("Ana desmarca e marca de novo: não repete o aviso", (await fila(G, "concluiu")).length === 1);
await como(A, "insert into public.habito_registros (habito_id, data) values ($1, public.hoje_para_mim() - 1)", [meditar]);
confere("'Fiz ontem' num hábito Nosso não avisa", (await fila(G, "concluiu")).length === 1);
await como(G, "insert into public.habito_registros (habito_id, data) values ($1, public.hoje_para_mim())", [academia]);
confere("hábito 'Só meu' não avisa ninguém", (await fila(A, "concluiu")).length === 1);
r = await como(G, "update public.perfis set avisar_habito_nosso = false where id = $1 returning avisar_habito_nosso", [G]);
confere("Gabriel desliga o aviso de hábito Nosso concluído", r[0]?.avisar_habito_nosso === false, r);
await como(A, "insert into public.habito_registros (habito_id, data) values ($1, public.hoje_para_mim())", [meditar]);
confere("…e não recebe mais", (await fila(G, "concluiu")).length === 1);

// ---- Envio: o que sai da fila, validade restante ----
const pendentes = await sql("select tipo, usuario_id from public.notificacoes where enviada_em is null order by criado_em");
confere("na fila: incentivo para a Ana e os dois 'concluiu'", pendentes.length === 3, pendentes);
r = await como("servico", "select * from public.preparar_notificacoes(now() + interval '30 minutes')");
const inc = doTipo(r, "incentivo", A)[0];
confere("30 min depois: sai tudo, e o incentivo vai com a validade que resta (~1h30)", r.length === 3 && inc && Math.abs(inc.n_ttl - 5400) <= 2, r);
confere("depois de pegos, saem marcados como enviados", (await sql("select count(*)::int n from public.notificacoes where enviada_em is null"))[0].n === 0);
confere("chamar de novo não devolve nada", (await como("servico", "select * from public.preparar_notificacoes()")).length === 0);
await como(G, "insert into public.incentivos (habito_id, para_usuario) values ($1, $2)", [meditar, A]);
confere("aviso vencido (3 h depois) não é enviado", (await como("servico", "select * from public.preparar_notificacoes(now() + interval '3 hours')")).length === 0);
r = await como("servico", "select public.registrar_envio($1, '1 de 2 aparelhos')", [inc.n_id]);
confere("a função anota o resultado do envio", (await sql("select resultado from public.notificacoes where id = $1", [inc.n_id]))[0]?.resultado === "1 de 2 aparelhos", r);

// ---- Quem pode o quê ----
confere("logado não lê a fila", erro(await como(G, "select * from public.notificacoes"), "permission denied"));
confere("logado não escreve na fila", erro(await como(G, "insert into public.notificacoes (usuario_id, chave, tipo, titulo, corpo, validade_segundos) values ($1, 'x', 'lembrete', 'x', 'x', 60)", [G]), "permission denied"));
confere("logado não chama preparar_notificacoes", erro(await como(G, "select * from public.preparar_notificacoes()"), "permission denied"));
confere("logado não chama registrar_envio", erro(await como(G, "select public.registrar_envio($1, 'x')", [inc.n_id]), "permission denied"));
confere("anônimo não chama preparar_notificacoes", erro(await como(null, "select * from public.preparar_notificacoes()"), "permission denied"));
confere("logado não chama as funções internas", erro(await como(G, "select public.falta_no_dia(p, current_date) from public.habito_participantes p"), "permission denied"));
await sql("update public.notificacoes set criado_em = now() - interval '31 days'");
await como("servico", "select * from public.preparar_notificacoes()");
confere("a fila apaga o que tem mais de 30 dias", (await sql("select count(*)::int n from public.notificacoes"))[0].n === 0);

fim();
