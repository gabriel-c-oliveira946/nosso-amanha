// Etapa 2: percorre os hábitos no Chrome headless com o Supabase simulado.
import puppeteer from "puppeteer-core";
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import { proibirJanelasNativas, responderJanelas } from "./_janela.mjs";

const RAIZ = process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url));
const SAIDA = process.argv[3] ?? fileURLToPath(new URL("fotos/navegador-etapa2-1", import.meta.url));
mkdirSync(SAIDA, { recursive: true });
const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png" };

const servidor = http.createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const arquivo = path.join(RAIZ, p.endsWith("/") ? p + "index.html" : p);
  try {
    const dados = await readFile(arquivo);
    res.writeHead(200, { "Content-Type": TIPOS[path.extname(arquivo)] ?? "application/octet-stream" });
    res.end(dados);
  } catch { res.writeHead(404); res.end(); }
}).listen(8899);

// ---- datas (fixas: hoje = 17/12/2026) ----
const HOJE = "2026-12-17";
const DEZ_DIAS_ATRAS = "2026-12-07T12:00:00Z";
// ---- Supabase falso ----
const EU = "00000000-0000-0000-0000-00000000000a";
const ANA = "00000000-0000-0000-0000-00000000000b";
const estado = {
  habitos: [
    { id: "h-caminhada", criado_em: DEZ_DIAS_ATRAS, grupo_id: "g1", criado_por: ANA, nome: "Caminhada", tipo: "individual", ativo: true,
      participantes: [{ usuario_id: ANA, criado_em: DEZ_DIAS_ATRAS, dias_semana: [0, 1, 2, 3, 4, 5, 6], horarios: ["06:30:00"], lembrete: true, detalhe: null }] },
  ],
  registros: [{ habito_id: "h-caminhada", usuario_id: ANA, data: HOJE }],
  rpc: [],
  falharProximaMarcacao: false,
  chamadas: [],
};
let proximoId = 1;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = `${b64({ alg: "HS256" })}.${b64({ sub: EU, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.x`;
const usuario = { id: EU, email: "gabriel@teste", aud: "authenticated", role: "authenticated", identities: [{}] };
const GRUPO = { id: "g1", nome: "Gabriel e Ana", codigo_convite: "K7QM2X", criado_por: EU };

function eqParam(u, nome) { const v = u.searchParams.get(nome); return v?.startsWith("eq.") ? v.slice(3) : null; }

function responderSupabase(url, metodo, corpo, aceita) {
  const u = new URL(url);
  const rota = u.pathname;
  estado.chamadas.push(`${metodo} ${rota}${u.search}`);
  const objeto = aceita.includes("vnd.pgrst.object");
  if (rota === "/auth/v1/token") return { access_token: jwt, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: "r", user: usuario };
  if (rota === "/auth/v1/user") return usuario;
  if (rota === "/rest/v1/perfis") { const p = { id: EU, nome: "Gabriel", fuso_horario: "America/Bahia" }; return objeto ? p : [p]; }
  if (rota === "/rest/v1/membros_grupo") {
    if (u.searchParams.get("usuario_id")) return objeto ? { grupo_id: "g1" } : [{ grupo_id: "g1" }];
    return [
      { usuario_id: EU, entrou_em: "2026-12-01", perfil: { nome: "Gabriel", fuso_horario: "America/Bahia" } },
      { usuario_id: ANA, entrou_em: "2026-12-02", perfil: { nome: "Ana", fuso_horario: "America/Bahia" } },
    ];
  }
  if (rota === "/rest/v1/grupos") return objeto ? GRUPO : [GRUPO];
  if (rota === "/rest/v1/inscricoes_push") return [];
  if (rota === "/rest/v1/incentivos") return [];
  if (rota.startsWith("/functions/v1/enviar-lembretes")) return { notificacoes: 0 };
  if (["/rest/v1/planos_mes", "/rest/v1/gastos_fixos", "/rest/v1/gastos", "/rest/v1/entradas", "/rest/v1/depositos", "/rest/v1/caixinhas"].includes(rota)) return [];
  if (rota === "/rest/v1/habitos") {
    const id = eqParam(u, "id");
    const lista = estado.habitos.filter((h) => !id || h.id === id);
    return objeto ? (lista[0] ?? null) : lista;
  }
  if (rota === "/rest/v1/habito_registros") {
    if (metodo === "GET") {
      const ids = (u.searchParams.get("habito_id") ?? "").replace(/^in\.\(|\)$/g, "").split(",").map((s) => s.replace(/"/g, ""));
      const desde = (u.searchParams.get("data") ?? "gte.0000").slice(4);
      return estado.registros.filter((r) => ids.includes(r.habito_id) && r.data >= desde);
    }
    if (estado.falharProximaMarcacao) {
      estado.falharProximaMarcacao = false;
      return { __status: 403, code: "42501", message: 'new row violates row-level security policy for table "habito_registros"' };
    }
    if (metodo === "POST") {
      const c = JSON.parse(corpo);
      if (!estado.registros.some((r) => r.habito_id === c.habito_id && r.usuario_id === EU && r.data === c.data)) {
        estado.registros.push({ habito_id: c.habito_id, usuario_id: EU, data: c.data });
      }
      return null;
    }
    if (metodo === "DELETE") {
      const [h, us, d] = [eqParam(u, "habito_id"), eqParam(u, "usuario_id"), eqParam(u, "data")];
      estado.registros = estado.registros.filter((r) => !(r.habito_id === h && r.usuario_id === us && r.data === d));
      return null;
    }
  }
  if (rota === "/rest/v1/rpc/salvar_habito") {
    const c = JSON.parse(corpo);
    estado.rpc.push(["salvar_habito", c]);
    let h = estado.habitos.find((x) => x.id === c.p_habito);
    if (!h) {
      h = { id: "h-" + proximoId++, criado_em: DEZ_DIAS_ATRAS, grupo_id: "g1", criado_por: EU, ativo: true, participantes: [] };
      estado.habitos.push(h);
    }
    h.nome = c.p_nome; h.tipo = c.p_tipo;
    h.participantes = c.p_participantes.map((p) => ({
      ...p, horarios: (p.horarios ?? []).map((h) => h + ":00"),
      criado_em: h.participantes.find((x) => x.usuario_id === p.usuario_id)?.criado_em ?? DEZ_DIAS_ATRAS,
    }));
    return h.id;
  }
  if (rota === "/rest/v1/rpc/definir_habito_ativo") {
    const c = JSON.parse(corpo);
    estado.rpc.push(["definir_habito_ativo", c]);
    estado.habitos.find((x) => x.id === c.p_habito).ativo = c.p_ativo;
    return null;
  }
  return { __status: 404, message: "rota não simulada " + rota };
}

// ---- Etapa 2.1: "Algumas vezes por semana", com o relógio da página fixo ----
// Hoje = quinta 17/12/2026 (15h na Bahia). Semana atual: segunda 14/12 a domingo 20/12.
const D = (n) => new Date(Date.UTC(2026, 11, 17 + n, 12)).toISOString().slice(0, 10);
const VINTE_DIAS = "2026-11-20T12:00:00Z";
const P = (u, extra) => ({ usuario_id: u, criado_em: VINTE_DIAS, frequencia: "dias", vezes_semana: null, dias_semana: [0, 1, 2, 3, 4, 5, 6], horarios: [], lembrete: false, detalhe: null, ...extra });
estado.habitos = [
  { id: "h-correr", criado_em: VINTE_DIAS, grupo_id: "g1", criado_por: EU, nome: "Correr", tipo: "individual", ativo: true,
    participantes: [P(EU, { frequencia: "semana", vezes_semana: 3, dias_semana: [1, 3, 5], horarios: ["06:00:00"], lembrete: true })] },
  { id: "h-ler", criado_em: VINTE_DIAS, grupo_id: "g1", criado_por: EU, nome: "Ler", tipo: "individual", ativo: true,
    participantes: [P(EU, { frequencia: "semana", vezes_semana: 2, dias_semana: [] })] },
  { id: "h-yoga", criado_em: VINTE_DIAS, grupo_id: "g1", criado_por: ANA, nome: "Yoga", tipo: "compartilhado", ativo: true,
    participantes: [P(EU, {}), P(ANA, { frequencia: "semana", vezes_semana: 2, dias_semana: [2, 4], detalhe: "Online" })] },
  { id: "h-caminhada", criado_em: VINTE_DIAS, grupo_id: "g1", criado_por: ANA, nome: "Caminhada", tipo: "individual", ativo: true,
    participantes: [P(ANA, { frequencia: "semana", vezes_semana: 3, dias_semana: [] })] },
];
const R = (h, u, d) => ({ habito_id: h, usuario_id: u, data: d });
estado.registros = [
  // Correr: semanas 30/11 (01, 02, 04) e 07/12 (07, 09, 12) batidas; 23/11 não (só 24); esta semana: 14.
  R("h-correr", EU, "2026-11-24"),
  R("h-correr", EU, "2026-12-01"), R("h-correr", EU, "2026-12-02"), R("h-correr", EU, "2026-12-04"),
  R("h-correr", EU, "2026-12-07"), R("h-correr", EU, "2026-12-09"), R("h-correr", EU, "2026-12-12"),
  R("h-correr", EU, "2026-12-14"),
  // Ler: meta (2) já batida nesta semana
  R("h-ler", EU, "2026-12-15"), R("h-ler", EU, "2026-12-16"),
  // Yoga: Ana 1 de 2
  R("h-yoga", ANA, "2026-12-15"),
  // Caminhada da Ana: 3 de 3, batida
  R("h-caminhada", ANA, "2026-12-14"), R("h-caminhada", ANA, "2026-12-15"), R("h-caminhada", ANA, "2026-12-16"),
];

const navegador = await puppeteer.launch({
  executablePath: process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
  args: ["--no-first-run"],
});
const pagina = await navegador.newPage();
await pagina.evaluateOnNewDocument((t) => {
  const Real = Date;
  const desloc = t - Real.now();
  class Falso extends Real {
    constructor(...a) { if (a.length === 0) super(Real.now() + desloc); else super(...a); }
    static now() { return Real.now() + desloc; }
  }
  globalThis.Date = Falso;
}, Date.parse("2026-12-17T18:00:00Z"));
await pagina.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const erros = [];
pagina.on("pageerror", (e) => erros.push("pageerror: " + e.message));
pagina.on("console", (m) => { if (m.type() === "error" && !m.text().includes("403")) erros.push("console: " + m.text()); });
proibirJanelasNativas(pagina, erros);
await responderJanelas(pagina, estado);
await pagina.setRequestInterception(true);
pagina.on("request", (req) => {
  const url = req.url();
  if (!url.includes(".supabase.co")) return req.continue();
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*", "Access-Control-Expose-Headers": "*" };
  if (req.method() === "OPTIONS") return req.respond({ status: 200, headers: cors });
  const corpo = responderSupabase(url, req.method(), req.postData() ?? "", req.headers()["accept"] ?? "");
  const status = corpo === null ? 204 : (corpo?.__status ?? 200);
  if (corpo?.__status) delete corpo.__status;
  req.respond({ status, headers: { ...cors, "Content-Type": "application/json" }, body: corpo === null ? "" : JSON.stringify(corpo) });
});

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const texto = () => pagina.$eval("#tela", (e) => e.innerText);
const aviso = () => pagina.$eval("#aviso", (e) => e.classList.contains("visivel") ? e.textContent : "").catch(() => "");
let n = 0, falhas = 0;
async function foto(nome) { await espera(300); await pagina.screenshot({ path: `${SAIDA}/${String(++n).padStart(2, "0")}-${nome}.png`, fullPage: true }); }
function confere(nome, cond, extra) { if (!cond) falhas++; console.log((cond ? "ok   " : "FALHA") + " " + nome + (cond || extra === undefined ? "" : "  -> " + JSON.stringify(extra))); }
const ir = async (hash) => { await pagina.evaluate((h) => { location.hash = h; }, hash); await espera(500); };
const ultimoRpc = () => estado.rpc.at(-1);
const linha = (id) => pagina.$eval(`#meus-habitos li[data-habito="${id}"]`, (e) => ({ texto: e.innerText, classes: e.className, txt: e.textContent })).catch(() => null);
const tem = (h, d) => estado.registros.some((r) => r.habito_id === h && r.usuario_id === EU && r.data === d);
const clicar = (sel) => pagina.$eval(sel, (e) => e.click());

await pagina.goto("http://localhost:8899/", { waitUntil: "networkidle0" });
await pagina.type("#email", "gabriel@teste");
await pagina.type("#senha", "Vq8#mLz2!pTe91");
await pagina.click("#enviar");
await espera(900);

// ---- Hoje ----
confere("relógio da página fixo em quinta, 17/12", (await pagina.$eval(".topo .suave", (e) => e.textContent)) === "Quinta-feira, 17/12");
let l = await linha("h-correr");
confere("Correr (3x/semana) aparece em hoje com '1 de 3 esta semana'", l && l.texto.includes("1 de 3 esta semana") && !l.classes.includes("feito"), l);
l = await linha("h-ler");
confere("Ler (meta 2 batida) aparece como 'Meta da semana feita ✓', sem estar marcado hoje", l && l.texto.includes("Meta da semana feita ✓") && l.classes.includes("meta-feita") && !l.classes.includes(" feito"), l);
confere("Ler: botão de hoje aparece como 'extra' (marcar seria além da meta)", l.classes.includes("extra") && (await pagina.$eval('[data-marcar="h-ler"]', (e) => e.getAttribute("aria-label"))).includes("(extra)"));
l = await linha("h-yoga");
confere("Yoga (Nosso): mostra 'Ana: 1 de 2 na semana'", l && l.texto.includes("Ana: 1 de 2 na semana"), l);
let t = await texto();
confere("'Ficou algo de ontem?' tem Correr (quarta é dia preferido e a meta não foi batida)", t.includes("Ficou algo de ontem?") && (await pagina.$('[data-ontem="h-correr"]')) !== null);
confere("…e não tem Ler (meta já batida)", (await pagina.$('[data-ontem="h-ler"]')) === null);
const par = await pagina.$eval("#habitos-par", (e) => e.innerText);
confere("par: Caminhada com 'Meta da semana feita ✓', contada como em dia", par.includes("Caminhada") && par.includes("Meta da semana feita ✓"), par);
confere("par: Yoga da Ana '1 de 2 esta semana'", par.includes("1 de 2 esta semana"), par);
await foto("hoje-semanal");

await clicar('[data-ontem="h-correr"]');
await espera(500);
confere("'Fiz ontem' no Correr grava 16/12", tem("h-correr", "2026-12-16"));
l = await linha("h-correr");
confere("contador sobe para '2 de 3 esta semana' na hora", l && l.texto.includes("2 de 3 esta semana"), l);

await clicar('[data-marcar="h-correr"]');
await espera(500);
confere("marcar Correr hoje grava 17/12", tem("h-correr", "2026-12-17"));
const msgMeta = await aviso();
confere("bater a meta mostra 'Meta da semana batida! 🎉' (" + msgMeta + ")", msgMeta.includes("Meta da semana batida"));
l = await linha("h-correr");
confere("Correr vira 'Meta da semana feita ✓', marcado hoje", l && l.texto.includes("Meta da semana feita ✓") && l.classes.includes("feito") && !l.classes.includes("extra"), l);

await clicar('[data-marcar="h-ler"]');
await espera(500);
confere("marcar Ler além da meta grava 17/12", tem("h-ler", "2026-12-17"));
const msgExtra = await aviso();
confere("vez além da meta mostra mensagem de extra (" + msgExtra + ")", /extra|fora do combinado|Bônus/i.test(msgExtra));
l = await linha("h-ler");
confere("Ler: etiqueta 'extra' e '(+1 extra)' no contador", l && l.classes.includes("feito") && l.classes.includes("extra") && l.txt.includes("extra") && l.texto.includes("(+1 extra)"), l);
await foto("hoje-semanal-marcado");

// ---- detalhe ----
await ir("#/habitos/h-correr");
t = await texto();
const nums = await pagina.$eval(".pessoa .numeros", (e) => e.innerText.replace(/\n/g, " "));
confere("Correr: 3 semanas seguidas (30/11, 07/12 e esta)", nums.startsWith("3 semanas seguidas"), nums);
confere("Correr: 100% este mês (3 de 3 semanas)", nums.includes("100%") && nums.includes("(3 de 3 semanas)"), nums);
confere("Correr: agenda '3 vezes por semana · de preferência Seg, Qua, Sex · 06:00 · lembrete ligado'", t.includes("3 vezes por semana · de preferência Seg, Qua, Sex · 06:00 · lembrete ligado"), t);
confere("Correr: 'Esta semana: meta feita ✓'", t.includes("Esta semana: meta feita ✓"));
confere("calendário começa na segunda e tem a coluna 'Meta'", (await pagina.$$eval(".calendario .dia-semana", (e) => e.map((x) => x.textContent).join(""))) === "STQQSSDMeta");
const semanas = await pagina.$$eval(".semana-cal", (e) => e.map((x) => x.textContent.trim()));
confere("coluna da meta: ✓ nas semanas batidas, vazio no futuro (" + semanas.join(" | ") + ")", semanas[0] === "✓" && semanas[1] === "✓" && semanas[2] === "✓" && semanas[3] === "" && semanas[4] === "");
confere("dias preferidos não feitos aparecem marcados (ex.: sexta 18/12)", await pagina.$eval('.dia-cal[aria-label^="18 de"]', (e) => e.classList.contains("preferido")));
confere("modo semanal não marca dia 'faltou'", (await pagina.$$(".dia-cal.faltou")).length === 0);
await foto("detalhe-correr");
await pagina.click("#mes-anterior");
const numsNov = await pagina.$eval(".pessoa .numeros", (e) => e.innerText.replace(/\n/g, " "));
confere("novembro: semana de 23/11 (1 de 3) conta; de 16/11 (entrou no meio) fica fora -> 0% (0 de 1 semana)", numsNov.includes("0%") && numsNov.includes("(0 de 1 semana)"), numsNov);
await pagina.click("#mes-seguinte");

await ir("#/habitos/h-ler");
confere("Ler: 17/12 aparece em âmbar (além da meta)", await pagina.$eval('.dia-cal[data-dia="2026-12-17"]', (e) => e.classList.contains("extra")));
confere("Ler: '+ 1 vez extra este mês'", (await texto()).includes("+ 1 vez extra este mês"));
await pagina.click('.dia-cal.tocavel[data-dia="2026-12-17"]');
await espera(400);
confere("desmarcar o extra no calendário", !tem("h-ler", "2026-12-17") && !(await texto()).includes("vez extra"));

// ---- formulário ----
await ir("#/habitos/novo/zero");
await pagina.type("#nome-habito", "Natação");
await clicar('[data-frequencia="semana"]');
await espera(100);
confere("modo semanal mostra o contador (3 vezes) e dias preferidos vazios", (await pagina.$eval(".vezes-valor", (e) => e.textContent)) === "3 vezes" && (await pagina.$$('.dia[data-lista="preferidos"][aria-pressed="true"]')).length === 0);
await clicar('[data-vezes="1"]'); await clicar('[data-vezes="1"]'); await clicar('[data-vezes="-1"]');
confere("+ + − leva a 4 vezes", (await pagina.$eval(".vezes-valor", (e) => e.textContent)) === "4 vezes");
await pagina.$eval('[data-campo="horario"]', (e) => { e.value = "18:30"; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); });
await espera(100);
confere("com horário mas sem dias preferidos, o lembrete fica desligado e explica", await pagina.$eval('[data-campo="lembrete"]', (e) => e.disabled) && (await texto()).includes("Escolha dias preferidos"));
await clicar('.dia[data-lista="preferidos"][data-dia="2"]');
await espera(100);
confere("com um dia preferido, o lembrete pode ser ligado", !(await pagina.$eval('[data-campo="lembrete"]', (e) => e.disabled)));
await clicar('[data-campo="lembrete"]');
for (let i = 0; i < 5; i++) await clicar('[data-vezes="1"]');
confere("não passa de 7 vezes (+ desligado)", (await pagina.$eval(".vezes-valor", (e) => e.textContent)) === "7 vezes" && await pagina.$eval('[data-vezes="1"]', (e) => e.disabled));
for (let i = 0; i < 3; i++) await clicar('[data-vezes="-1"]');
await foto("form-semanal");
await clicar("#salvar-habito");
await espera(700);
let [, corpo] = ultimoRpc();
confere("salvar envia semana, 4 vezes, preferido terça, 18:30, lembrete", JSON.stringify(corpo.p_participantes[0]) === JSON.stringify({
  usuario_id: EU, frequencia: "semana", vezes_semana: 4, dias_semana: [2], horarios: ["18:30"], lembrete: true, detalhe: null, comeca_em: null, medida: "sim_nao", meta_dia: null, unidade: null }), corpo.p_participantes);
t = await texto();
confere("lista mostra '4 vezes por semana · de preferência Ter · 18:30 🔔'", t.includes("4 vezes por semana · de preferência Ter · 18:30 🔔"), t);

await ir("#/habitos/novo/zero");
await pagina.type("#nome-habito", "Meditar");
await pagina.click('label.opcao-tipo:nth-child(2)');
await espera(150);
await pagina.$eval(`.participante[data-usuario="${EU}"] [data-frequencia="semana"]`, (e) => e.click());
await espera(100);
await pagina.$eval(`.participante[data-usuario="${EU}"] [data-vezes="-1"]`, (e) => e.click());
confere("'Nosso': cada bloco tem a própria frequência (eu semanal, Ana em dias certos)",
  (await pagina.$eval(`.participante[data-usuario="${EU}"] .vezes-valor`, (e) => e.textContent)) === "2 vezes" &&
  (await pagina.$(`.participante[data-usuario="${ANA}"] .vezes-valor`)) === null);
await clicar("#salvar-habito");
await espera(700);
[, corpo] = ultimoRpc();
confere("'Nosso' envia modos diferentes para cada um", corpo.p_tipo === "compartilhado" &&
  corpo.p_participantes[0].frequencia === "semana" && corpo.p_participantes[0].vezes_semana === 2 &&
  corpo.p_participantes[1].frequencia === "dias" && corpo.p_participantes[1].vezes_semana === null && corpo.p_participantes[1].dias_semana.length === 7, corpo.p_participantes);

await ir("#/habitos/h-yoga/editar");
confere("editar Yoga: bloco da Ana só leitura mostra '2 vezes por semana · de preferência Ter, Qui'",
  (await pagina.$eval(`.participante[data-usuario="${ANA}"]`, (e) => e.innerText)).includes("2 vezes por semana · de preferência Ter, Qui"));
await pagina.$eval(`.participante[data-usuario="${EU}"] [data-frequencia="semana"]`, (e) => e.click());
await espera(100);
await pagina.$eval(`.participante[data-usuario="${EU}"] [data-frequencia="dias"]`, (e) => e.click());
await espera(100);
confere("trocar de modo e voltar não perde os dias escolhidos", (await pagina.$$(`.participante[data-usuario="${EU}"] .dia[aria-pressed="true"]`)).length === 7);
await pagina.$eval(`.participante[data-usuario="${EU}"] [data-frequencia="semana"]`, (e) => e.click());
await clicar("#salvar-habito");
await espera(700);
[, corpo] = ultimoRpc();
const anaYoga = corpo.p_participantes.find((x) => x.usuario_id === ANA);
confere("editar: muda só o meu modo; o da Ana vai como estava (semana, 2, Ter/Qui)",
  corpo.p_participantes.find((x) => x.usuario_id === EU).frequencia === "semana" &&
  anaYoga.frequencia === "semana" && anaYoga.vezes_semana === 2 && JSON.stringify(anaYoga.dias_semana) === "[2,4]" && anaYoga.detalhe === "Online", corpo.p_participantes);

console.log(erros.length ? "ERROS NO CONSOLE:\n" + erros.join("\n") : "sem erros no console");
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
await navegador.close();
servidor.close();
process.exitCode = falhas || erros.length ? 1 : 0;
