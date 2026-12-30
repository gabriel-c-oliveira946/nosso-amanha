// Hábitos com quantidade e modelos prontos (Etapa 5.1), no Chrome headless
// com o Supabase simulado:
// * Hoje: "+1" soma, "−" desfaz, "3 de 8 copos" e copinhos enchendo (barra
//   para outras unidades). Só fica feito na meta, e dá para passar dela.
//   Toques rápidos vão em ordem; se o servidor recusar, a tela volta.
// * Hábito "Nosso": "Ana: 5 de 8 copos"; na lista do par, "5 de 8 copos".
// * "Fiz ontem" completa a meta de ontem. Modo semanal: só dia completo conta.
// * Detalhe: contador de hoje e de ontem; no calendário, o dia começado e sem
//   a meta fica "pela metade".
// * Formulário: "Como marcar" (sim ou não / quantidade, meta e unidade).
// * "+ Novo hábito" mostra os modelos; o modelo só preenche o formulário.
// Relógio da página fixo: terça, 22/12/2026, 15h na Bahia.
import puppeteer from "puppeteer-core";
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import { proibirJanelasNativas, responderJanelas } from "./_janela.mjs";

const RAIZ = process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url));
const SAIDA = process.argv[3] ?? fileURLToPath(new URL("fotos/navegador-quantidade", import.meta.url));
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

const INICIO = "2026-12-01T12:00:00Z";
const EU = "00000000-0000-0000-0000-00000000000a";
const ANA = "00000000-0000-0000-0000-00000000000b";
const HOJE = "2026-12-22";
const ONTEM = "2026-12-21";
const todos = [0, 1, 2, 3, 4, 5, 6];
const part = (u, extra = {}) => ({
  usuario_id: u, criado_em: INICIO, frequencia: "dias", vezes_semana: null, dias_semana: todos, horarios: [],
  lembrete: false, detalhe: null, comeca_em: null, medida: "sim_nao", meta_dia: null, unidade: null, ...extra,
});
const qtd = (meta, unidade) => ({ medida: "quantidade", meta_dia: meta, unidade });
const habito = (id, nome, tipo, dono, participantes) => ({ id, criado_em: INICIO, grupo_id: "g1", criado_por: dono, nome, tipo, ativo: true, participantes });

let seq = 1;
const estado = {
  habitos: [
    habito("h-agua", "Beber água", "compartilhado", EU, [part(EU, qtd(8, "copos")), part(ANA, qtd(8, "copos"))]),
    habito("h-ler", "Ler", "individual", EU, [part(EU, qtd(10, "páginas"))]),
    // 2 vezes por semana, 20 flexões por dia. Segunda (21/12) completa: 1 de 2.
    habito("h-flex", "Flexões", "individual", EU, [part(EU, { ...qtd(20, "flexões"), frequencia: "semana", vezes_semana: 2, dias_semana: [] })]),
    habito("h-correr", "Correr", "individual", EU, [part(EU)]),
    // Era "Sim ou não" e virou 10 minutos: os dias antigos guardam a meta 1.
    habito("h-meditar", "Meditar", "individual", EU, [part(EU, qtd(10, "minutos"))]),
  ],
  registros: [
    { habito_id: "h-agua", usuario_id: EU, data: HOJE, quantidade: 3 },
    { habito_id: "h-agua", usuario_id: EU, data: ONTEM, quantidade: 5 },
    { habito_id: "h-agua", usuario_id: ANA, data: HOJE, quantidade: 5 },
    { habito_id: "h-flex", usuario_id: EU, data: ONTEM, quantidade: 20 },
    ...["2026-12-19", "2026-12-20", ONTEM].map((data) => ({ habito_id: "h-meditar", usuario_id: EU, data, quantidade: 1, meta: 1 })),
    { habito_id: "h-meditar", usuario_id: EU, data: "2026-12-18", quantidade: 4, meta: 10 },
  ],
  envios: [],
  atraso: 0, // ms de espera nas respostas do ajustar_quantidade
  erroAjustar: false,
};
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = `${b64({ alg: "HS256" })}.${b64({ sub: EU, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.x`;
const usuario = { id: EU, email: "gabriel@teste", aud: "authenticated", role: "authenticated", identities: [{}] };
const GRUPO = { id: "g1", nome: "Gabriel e Ana", codigo_convite: "K7QM2X", criado_por: EU };
const eq = (u, nome) => { const v = u.searchParams.get(nome); return v?.startsWith("eq.") ? v.slice(3) : null; };
const registroDe = (h, data) => estado.registros.find((r) => r.habito_id === h && r.usuario_id === EU && r.data === data);
const metaDe = (h) => estado.habitos.find((x) => x.id === h).participantes.find((p) => p.usuario_id === EU).meta_dia;

function responder(url, metodo, corpo, aceita) {
  const u = new URL(url);
  const rota = u.pathname;
  const objeto = aceita.includes("vnd.pgrst.object");
  const umOuLista = (lista) => (objeto ? (lista[0] ?? null) : lista);
  const c = corpo ? JSON.parse(corpo) : null;
  if (metodo !== "GET") estado.envios.push({ rota, metodo, busca: u.search, corpo: c });
  if (rota === "/auth/v1/token") return { access_token: jwt, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: "r", user: usuario };
  if (rota === "/auth/v1/user") return usuario;
  if (rota.startsWith("/functions/v1/enviar-lembretes")) return { notificacoes: 0 };
  if (rota === "/rest/v1/perfis") return umOuLista([{ id: EU, nome: "Gabriel", fuso_horario: "America/Bahia", lembrete_gastos: false, lembrete_gastos_horario: "21:00:00", avisar_habito_nosso: true, dia_deposito: null }]);
  if (rota === "/rest/v1/membros_grupo") {
    if (u.searchParams.get("usuario_id")) return umOuLista([{ grupo_id: "g1" }]);
    return [
      { usuario_id: EU, entrou_em: "2026-12-01", perfil: { nome: "Gabriel", fuso_horario: "America/Bahia" } },
      { usuario_id: ANA, entrou_em: "2026-12-02", perfil: { nome: "Ana", fuso_horario: "America/Bahia" } },
    ];
  }
  if (rota === "/rest/v1/grupos") return umOuLista([GRUPO]);
  if (rota === "/rest/v1/habitos") {
    const id = eq(u, "id");
    return umOuLista(estado.habitos.filter((h) => !id || h.id === id));
  }
  if (rota === "/rest/v1/habito_registros") {
    if (metodo === "GET") {
      const ids = (u.searchParams.get("habito_id") ?? "").replace(/^in\.\(|\)$/g, "").split(",").map((x) => x.replace(/"/g, ""));
      const desde = (u.searchParams.get("data") ?? "gte.0000").slice(4);
      return estado.registros.filter((r) => ids.includes(r.habito_id) && r.data >= desde);
    }
    if (metodo === "POST") { estado.registros.push({ habito_id: c.habito_id, usuario_id: EU, data: c.data, quantidade: 1 }); return null; }
    if (metodo === "DELETE") {
      const h = eq(u, "habito_id"), d = eq(u, "data");
      estado.registros = estado.registros.filter((r) => !(r.habito_id === h && r.usuario_id === EU && r.data === d));
    }
    return null;
  }
  // Como no banco: soma, apaga ao chegar a 0 e devolve a quantidade nova.
  if (rota === "/rest/v1/rpc/ajustar_quantidade") {
    if (estado.erroAjustar) return { __status: 400, code: "P0001", message: "so_hoje_ou_ontem" };
    const r = registroDe(c.p_habito, c.p_data);
    const novo = Math.max(0, (r?.quantidade ?? 0) + c.p_delta);
    if (!novo) estado.registros = estado.registros.filter((x) => x !== r);
    else if (r) Object.assign(r, { quantidade: novo, meta: metaDe(c.p_habito) });
    else estado.registros.push({ habito_id: c.p_habito, usuario_id: EU, data: c.p_data, quantidade: novo, meta: metaDe(c.p_habito) });
    return novo;
  }
  if (rota === "/rest/v1/rpc/completar_quantidade") {
    const r = registroDe(c.p_habito, c.p_data);
    const meta = metaDe(c.p_habito);
    if (r) r.quantidade = Math.max(r.quantidade, meta);
    else estado.registros.push({ habito_id: c.p_habito, usuario_id: EU, data: c.p_data, quantidade: meta });
    return registroDe(c.p_habito, c.p_data).quantidade;
  }
  if (rota === "/rest/v1/rpc/salvar_habito") return "h-salvo" + seq++;
  if (rota === "/rest/v1/rpc/ver_marcos") return [];
  // O resto da tela Hoje (dinheiro, caixinha, incentivos): vazio.
  if (rota.startsWith("/rest/v1/")) return metodo === "GET" ? umOuLista([]) : null;
  return { __status: 404, message: "rota não simulada " + rota };
}

const navegador = await puppeteer.launch({ executablePath: process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--no-first-run"] });
const pagina = await navegador.newPage();
await pagina.evaluateOnNewDocument((t) => {
  const Real = Date;
  const desloc = t - Real.now();
  class Falso extends Real {
    constructor(...a) { if (a.length === 0) super(Real.now() + desloc); else super(...a); }
    static now() { return Real.now() + desloc; }
  }
  globalThis.Date = Falso;
}, Date.parse("2026-12-22T18:00:00Z"));
await pagina.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const erros = [];
pagina.on("pageerror", (e) => erros.push("pageerror: " + e.message));
pagina.on("console", (m) => { if (m.type() === "error") erros.push("console: " + m.text()); });
proibirJanelasNativas(pagina, erros);
await responderJanelas(pagina, estado);
await pagina.setRequestInterception(true);
pagina.on("request", (req) => {
  const url = req.url();
  if (!url.includes(".supabase.co")) return req.continue();
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*", "Access-Control-Expose-Headers": "*" };
  if (req.method() === "OPTIONS") return req.respond({ status: 200, headers: cors });
  const corpo = responder(url, req.method(), req.postData() ?? "", req.headers()["accept"] ?? "");
  const status = corpo === null ? 204 : (corpo?.__status ?? 200);
  if (corpo?.__status) delete corpo.__status;
  const enviar = () => req.respond({ status, headers: { ...cors, "Content-Type": "application/json" }, body: corpo === null ? "" : JSON.stringify(corpo) });
  if (url.includes("ajustar_quantidade") && estado.atraso) setTimeout(enviar, estado.atraso);
  else enviar();
});

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const texto = () => pagina.$eval("#tela", (e) => e.innerText);
let n = 0, falhas = 0;
async function foto(nome) { await espera(300); await pagina.screenshot({ path: `${SAIDA}/${String(++n).padStart(2, "0")}-${nome}.png`, fullPage: true }); }
function confere(nome, cond, extra) { if (!cond) falhas++; console.log((cond ? "ok   " : "FALHA") + " " + nome + (cond || extra === undefined ? "" : "  -> " + JSON.stringify(extra))); }
const ir = async (hash) => { await pagina.evaluate((h) => { location.hash = h; }, hash); await espera(900); };
// Já estando em #/hoje, mudar para o mesmo endereço não redesenha: passa por outra tela.
const recarregarHoje = async () => { await ir("#/ajustes"); await ir("#/hoje"); };
const clicar = (sel) => pagina.$eval(sel, (e) => e.click());
const envios = (rota) => estado.envios.filter((e) => e.rota === rota);
const ultimo = (rota) => envios(rota).at(-1);
const linha = (sel) => pagina.$eval(sel, (e) => e.innerText).catch(() => "");
const aviso = () => pagina.$eval("#aviso", (e) => ({ texto: e.textContent, erro: e.classList.contains("erro") })).catch(() => ({ texto: "" }));
const copos = (sel) => pagina.$eval(sel, (e) => ({
  total: e.querySelectorAll(".copinho").length, cheios: e.querySelectorAll(".copinho.cheio").length,
  novo: e.querySelectorAll(".copinho.novo").length, alem: e.querySelector(".copinhos-alem")?.textContent ?? "",
})).catch(() => null);
const AGUA = '.habito-hoje[data-habito="h-agua"]';
const escrever = (sel, valor) => pagina.$eval(sel, (e, v) => {
  e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true }));
}, valor);

await pagina.goto("http://localhost:8899/", { waitUntil: "networkidle0" });
await pagina.type("#email", "gabriel@teste");
await pagina.type("#senha", "Vq8#mLz2!pTe91");
await pagina.click("#enviar");
await espera(1500);

// ======== Hoje ========
await ir("#/hoje");
let l = await linha(AGUA);
confere("Hoje: Beber água tem '+1' (não o ✓) e '−'",
  !!(await pagina.$('[data-somar="h-agua"]')) && !(await pagina.$('[data-marcar="h-agua"]')) && !!(await pagina.$('[data-tirar="h-agua"]:not([disabled])')));
confere("…'3 de 8 copos · Faltam 5 copos'", l.includes("3 de 8 copos · Faltam 5 copos"), l);
confere("…8 copinhos, 3 cheios", JSON.stringify(await copos(AGUA)) === JSON.stringify({ total: 8, cheios: 3, novo: 0, alem: "" }), await copos(AGUA));
confere("…ainda não feito", !(await pagina.$(`${AGUA}.feito`)));
confere("…e a Ana: 'Ana: 5 de 8 copos'", l.includes("Ana: 5 de 8 copos"), l);
await foto("hoje");

await clicar('[data-somar="h-agua"]');
await espera(400);
let env = ultimo("/rest/v1/rpc/ajustar_quantidade");
confere("+1: chama ajustar_quantidade(h-agua, 22/12, +1)", JSON.stringify(env?.corpo) === JSON.stringify({ p_habito: "h-agua", p_data: HOJE, p_delta: 1 }), env?.corpo);
confere("…4 de 8 copos, 4 copinhos cheios (o novo enchendo)", (await linha(AGUA)).includes("4 de 8 copos") && (await copos(AGUA)).cheios === 4 && (await copos(AGUA)).novo === 1);
confere("…o foco fica no '+1' (dá para tocar de novo)", await pagina.evaluate(() => document.activeElement?.dataset.somar === "h-agua"));
await clicar('[data-tirar="h-agua"]');
await espera(400);
confere("−: volta para 3 (p_delta −1)", (await linha(AGUA)).includes("3 de 8 copos") && ultimo("/rest/v1/rpc/ajustar_quantidade").corpo.p_delta === -1);

// Toques rápidos com o servidor lento: a tela anda na hora e os pedidos vão em ordem.
estado.atraso = 120;
const antes = envios("/rest/v1/rpc/ajustar_quantidade").length;
for (let i = 0; i < 5; i++) await clicar('[data-somar="h-agua"]');
await espera(50);
l = await linha(AGUA);
confere("5 toques rápidos: a tela já mostra 8 de 8 copos ✓ (antes de o servidor responder)", l.includes("8 de 8 copos ✓") && !!(await pagina.$(`${AGUA}.feito`)), l);
confere("…com a mensagem de incentivo ao bater a meta", (await aviso()).texto.length > 0 && !(await aviso()).erro, await aviso());
await espera(1200);
confere("…5 pedidos de +1, um de cada vez", envios("/rest/v1/rpc/ajustar_quantidade").length - antes === 5
  && envios("/rest/v1/rpc/ajustar_quantidade").slice(-5).every((e) => e.corpo.p_delta === 1));
confere("…e o servidor ficou com 8", registroDe("h-agua", HOJE).quantidade === 8 && (await linha(AGUA)).includes("8 de 8 copos ✓"));
confere("…hábito Nosso: adianta o aviso ao par (enviar-lembretes)", envios("/functions/v1/enviar-lembretes").length >= 1);
estado.atraso = 0;
await foto("hoje-meta-batida");

await clicar('[data-somar="h-agua"]');
await espera(400);
l = await linha(AGUA);
confere("passar da meta: 9 de 8 copos ✓, com '+1' além dos 8 copinhos", l.includes("9 de 8 copos ✓") && (await copos(AGUA)).alem === "+1", l);

estado.erroAjustar = true;
await clicar('[data-somar="h-agua"]');
await espera(600);
confere("servidor recusa: a tela volta para 9 e mostra o erro",
  (await linha(AGUA)).includes("9 de 8 copos") && (await aviso()).erro && (await aviso()).texto.includes("Só dá para marcar hoje ou ontem"), await aviso());
estado.erroAjustar = false;

const LER = '.habito-hoje[data-habito="h-ler"]';
l = await linha(LER);
confere("Ler (páginas): '0 de 10 páginas', barra em vez de copinhos, '−' desligado",
  l.includes("0 de 10 páginas") && (await copos(LER)).total === 0 && !!(await pagina.$(`${LER} .barra-quantidade`)) && !!(await pagina.$('[data-tirar="h-ler"][disabled]')), l);

// Semanal: segunda completa (1 de 2). Hoje, só na 20ª flexão conta.
const FLEX = '.habito-hoje[data-habito="h-flex"]';
confere("Flexões (2x por semana, 20 por dia): '1 de 2 esta semana'", (await linha(FLEX)).includes("1 de 2 esta semana"), await linha(FLEX));
estado.registros.push({ habito_id: "h-flex", usuario_id: EU, data: HOJE, quantidade: 19 });
await recarregarHoje();
confere("…com 19 hoje: ainda '1 de 2 esta semana'", (await linha(FLEX)).includes("19 de 20 flexões") && (await linha(FLEX)).includes("1 de 2 esta semana"), await linha(FLEX));
await clicar('[data-somar="h-flex"]');
await espera(300);
confere("…a 20ª: 'Meta da semana batida! 🎉' e 'Meta da semana feita ✓'",
  (await aviso()).texto === "Meta da semana batida! 🎉" && (await linha(FLEX)).includes("Meta da semana feita ✓"), [await aviso(), await linha(FLEX)]);

confere("sim ou não continua igual: Correr tem o ✓", !!(await pagina.$('[data-marcar="h-correr"]')));

// "Fiz ontem": ontem ficou em 5 de 8 copos.
l = await linha("#ontem");
confere("Ficou de ontem: 'Beber água (5 de 8 copos)'", l.includes("Beber água (5 de 8 copos)"), l);
confere("…e Flexões não aparece (ontem foi completo)", !l.includes("Flexões"), l);
await clicar('[data-ontem="h-agua"]');
await espera(500);
env = ultimo("/rest/v1/rpc/completar_quantidade");
confere("Fiz ontem: completar_quantidade(h-agua, 21/12)", JSON.stringify(env?.corpo) === JSON.stringify({ p_habito: "h-agua", p_data: ONTEM }), env?.corpo);
l = await linha("#ontem");
confere("…'Marcado ✓' e '(8 de 8 copos)'", l.includes("Marcado ✓") && l.includes("(8 de 8 copos)"), l);

// Lista do par: a Ana está em 5 de 8.
l = await linha('#habitos-par li:has(a[href="#/habitos/h-agua"])');
confere("Hábitos de hoje de Ana: '5 de 8 copos' e o incentivo", l.includes("5 de 8 copos") && l.includes("Dar um incentivo"), l);
estado.registros.find((r) => r.usuario_id === ANA).quantidade = 8;
await recarregarHoje();
l = await linha('#habitos-par li:has(a[href="#/habitos/h-agua"])');
confere("…com a Ana em 8: 'Feito · 8 de 8 copos', sem incentivo", l.includes("Feito · 8 de 8 copos") && !l.includes("incentivo"), l);
confere("…e na minha linha: 'Ana: 8 de 8 copos ✓'", (await linha(AGUA)).includes("Ana: 8 de 8 copos ✓"), await linha(AGUA));
await foto("hoje-fim");

// ======== Detalhe ========
await ir("#/habitos/h-agua");
let t = await texto();
const contador = async (dia) => (await linha(`.contar-dia:has([data-somar-dia="${dia}"])`)).replace(/\u00a0/g, " ");
confere("detalhe: contador de hoje '9 de 8 copos ✓'", (await contador(HOJE)).includes("9 de 8 copos ✓"), await contador(HOJE));
confere("…e de ontem '8 de 8 copos ✓'", (await contador(ONTEM)).includes("8 de 8 copos ✓"), await contador(ONTEM));
confere("…sem o botão 'Marcar como feito hoje' e sem dias para tocar no calendário",
  !(await pagina.$("#botao-marcar-hoje")) && !(await pagina.$("#pessoas button[data-dia]")));
confere("…agenda '8 copos por dia · Todos os dias'", t.includes("8 copos por dia · Todos os dias"), t);
await clicar(`[data-tirar-dia="${ONTEM}"]`);
await espera(400);
confere("ontem −1: 7 de 8 copos e o dia 21 fica 'pela metade' no calendário",
  (await contador(ONTEM)).includes("7 de 8 copos") && ultimo("/rest/v1/rpc/ajustar_quantidade").corpo.p_data === ONTEM
  && await pagina.$eval(`#pessoas [data-usuario="${EU}"] .dia-cal[aria-label^="21 de dezembro"]`, (e) => e.classList.contains("parcial") && e.getAttribute("aria-label").includes("7 de 8 copos")));
await clicar(`[data-somar-dia="${ONTEM}"]`);
await espera(400);
confere("ontem +1: volta para 8 e o dia 21 fica feito",
  await pagina.$eval(`#pessoas [data-usuario="${EU}"] .dia-cal[aria-label^="21 de dezembro"]`, (e) => e.classList.contains("feito")));
await foto("detalhe-agua");

await ir("#/habitos/h-ler");
confere("Ler: '0 de 10 páginas', '−' desligado", (await contador(HOJE)).includes("0 de 10 páginas") && !!(await pagina.$(`[data-tirar-dia="${HOJE}"][disabled]`)));
await clicar(`[data-somar-dia="${HOJE}"]`);
await espera(400);
confere("…+1: 1 de 10 páginas", (await contador(HOJE)).includes("1 de 10 páginas"));
t = await texto();
confere("…0% e 0 dias seguidos (um dia começado não conta)", t.includes("0\ndias seguidos"), t);

// Meditar: era "Sim ou não" (19, 20 e 21 marcados) e virou 10 minutos.
await ir("#/habitos/h-meditar");
t = await texto();
const celula = (dia) => pagina.$eval(`#pessoas .dia-cal[aria-label^="${dia} de dezembro"]`, (e) => ({ classe: e.className, rotulo: e.getAttribute("aria-label") }));
confere("Meditar (virou quantidade): os 'sim' antigos continuam feitos: 3 dias seguidos", t.includes("3\ndias seguidos"), t);
let cel = await celula(20);
confere("…o dia 20 fica feito, sem '1 de 10 minutos' no rótulo", cel.classe.includes("feito") && cel.rotulo === "20 de dezembro, feito", cel);
cel = await celula(18);
confere("…e o dia 18, começado com a meta de 10, fica pela metade: '4 de 10 minutos'", cel.classe.includes("parcial") && cel.rotulo.includes("4 de 10 minutos"), cel);
await ir("#/hoje");
confere("…e na tela Hoje, 'Fiz ontem' não aparece para Meditar (ontem foi feito)", !(await linha("#ontem")).includes("Meditar"), await linha("#ontem"));

// ======== Lista ========
await ir("#/habitos");
t = await texto();
confere("lista: '10 páginas por dia · Todos os dias'", t.includes("10 páginas por dia · Todos os dias"), t);
confere("lista: 'Ana: 8 copos por dia · Todos os dias'", t.includes("Ana: 8 copos por dia · Todos os dias"), t);

// ======== Formulário ========
await ir("#/habitos/h-ler/editar");
confere("editar Ler: 'Quantidade' marcado, meta 10 e unidade páginas",
  await pagina.$eval('[data-medida="quantidade"]', (e) => e.getAttribute("aria-pressed")) === "true"
  && await pagina.$eval('[data-campo="meta"]', (e) => e.value) === "10"
  && await pagina.$eval('[data-campo="unidade"]', (e) => e.value) === "páginas");
await foto("form-ler");
await escrever('[data-campo="meta"]', "0");
await clicar("#salvar-habito");
await espera(300);
confere("meta 0: 'A meta do dia precisa ser um número inteiro de 1 a 1000.'",
  (await linha("#msg-habito")) === "A meta do dia precisa ser um número inteiro de 1 a 1000.", await linha("#msg-habito"));
await escrever('[data-campo="meta"]', "12");
await escrever('[data-campo="unidade"]', "  ");
await clicar("#salvar-habito");
await espera(300);
confere("unidade vazia: 'Diga a unidade da meta: copos, páginas, minutos…'",
  (await linha("#msg-habito")) === "Diga a unidade da meta: copos, páginas, minutos…", await linha("#msg-habito"));
await escrever('[data-campo="unidade"]', " capítulos ");
await clicar("#salvar-habito");
await espera(800);
env = ultimo("/rest/v1/rpc/salvar_habito");
let p = env?.corpo.p_participantes[0];
confere("salvar: medida quantidade, meta_dia 12, unidade 'capítulos'", p?.medida === "quantidade" && p.meta_dia === 12 && p.unidade === "capítulos", p);

await ir("#/habitos/h-ler/editar");
await clicar('[data-medida="sim_nao"]');
confere("trocar para 'Sim ou não' esconde meta e unidade", !(await pagina.$('[data-campo="meta"]')));
await clicar("#salvar-habito");
await espera(800);
p = ultimo("/rest/v1/rpc/salvar_habito")?.corpo.p_participantes[0];
confere("…e salva medida sim_nao, sem meta nem unidade", p?.medida === "sim_nao" && p.meta_dia === null && p.unidade === null, p);

await ir("#/habitos/h-agua/editar");
confere("hábito Nosso: só o meu bloco tem 'Como marcar'; o da Ana mostra '8 copos por dia'",
  (await pagina.$$('[data-medida="quantidade"]')).length === 1 && (await linha(`.participante[data-usuario="${ANA}"]`)).includes("8 copos por dia"));

// ======== Modelos ========
await ir("#/habitos");
await clicar('a[href="#/habitos/novo"]');
await espera(800);
t = await texto();
const nomes = await pagina.$$eval(".lista-modelos .habito-nome", (es) => es.map((e) => e.textContent));
confere("+ Novo hábito: primeiro a lista de modelos",
  JSON.stringify(nomes) === JSON.stringify(["Beber água", "Academia", "Ler", "Estudar", "Caminhar", "Tomar suplemento", "Criar do zero"]), nomes);
confere("…'Beber água: 8 copos por dia · lembretes às 10h, 13h, 16h e 19h'", t.includes("8 copos por dia · lembretes às 10h, 13h, 16h e 19h"), t);
await foto("modelos");

await clicar('[data-modelo="agua"]');
await espera(800);
const horarios = () => pagina.$$eval('[data-campo="horario"]', (es) => es.map((e) => e.value));
confere("Beber água: nome, Quantidade, 8 copos, 4 horários e lembrete ligado",
  await pagina.$eval("#nome-habito", (e) => e.value) === "Beber água"
  && await pagina.$eval('[data-medida="quantidade"]', (e) => e.getAttribute("aria-pressed")) === "true"
  && await pagina.$eval('[data-campo="meta"]', (e) => e.value) === "8"
  && await pagina.$eval('[data-campo="unidade"]', (e) => e.value) === "copos"
  && JSON.stringify(await horarios()) === JSON.stringify(["10:00", "13:00", "16:00", "19:00"])
  && await pagina.$eval('[data-campo="lembrete"]', (e) => e.checked));
confere("…o 'Voltar' leva de volta aos modelos", await pagina.$eval(".voltar", (e) => e.getAttribute("href")) === "#/habitos/novo");
await foto("form-modelo-agua");
// O modelo só preenche: mudo a meta e o nome antes de salvar.
await escrever('[data-campo="meta"]', "6");
await pagina.$eval("#nome-habito", (e) => { e.value = "Água da tarde"; });
await clicar("#salvar-habito");
await espera(800);
env = ultimo("/rest/v1/rpc/salvar_habito");
p = env?.corpo.p_participantes[0];
confere("salvar o modelo mudado: 'Água da tarde', 6 copos, 4 horários, lembrete",
  env?.corpo.p_nome === "Água da tarde" && env.corpo.p_habito === null && p.medida === "quantidade" && p.meta_dia === 6 && p.unidade === "copos"
  && JSON.stringify(p.horarios) === JSON.stringify(["10:00", "13:00", "16:00", "19:00"]) && p.lembrete === true && p.frequencia === "dias", env?.corpo);

await ir("#/habitos/novo/academia");
confere("Academia: 'Algumas vezes por semana', 3 vezes, Sim ou não",
  await pagina.$eval('[data-frequencia="semana"]', (e) => e.getAttribute("aria-pressed")) === "true"
  && (await linha(".vezes-valor")) === "3 vezes"
  && await pagina.$eval('[data-medida="sim_nao"]', (e) => e.getAttribute("aria-pressed")) === "true");
await ir("#/habitos/novo/ler");
confere("Ler: 10 páginas", await pagina.$eval('[data-campo="meta"]', (e) => e.value) === "10" && await pagina.$eval('[data-campo="unidade"]', (e) => e.value) === "páginas");
await ir("#/habitos/novo/estudar");
const ligados = () => pagina.$$eval('[data-lista="dias"][aria-pressed="true"]', (es) => es.map((e) => e.getAttribute("aria-label")));
confere("Estudar: de segunda a sexta", JSON.stringify(await ligados()) === JSON.stringify(["Segunda", "Terça", "Quarta", "Quinta", "Sexta"]), await ligados());
await ir("#/habitos/novo/caminhar");
confere("Caminhar: todos os dias", (await ligados()).length === 7);
await ir("#/habitos/novo/suplemento");
confere("Tomar suplemento: 09:00, 14:00 e 20:00 com lembrete",
  JSON.stringify(await horarios()) === JSON.stringify(["09:00", "14:00", "20:00"]) && await pagina.$eval('[data-campo="lembrete"]', (e) => e.checked));
// Num hábito "Nosso", o modelo preenche a Ana também (e um não muda o outro).
await clicar('input[name="tipo"][value="compartilhado"]');
await espera(200);
await clicar(`.participante[data-usuario="${EU}"] [data-tirar-horario="2"]`);
await espera(200);
await clicar("#salvar-habito");
await espera(800);
env = ultimo("/rest/v1/rpc/salvar_habito");
const [meu, daAna] = env?.corpo.p_participantes ?? [];
confere("…Nosso: os dois com o modelo, e tirar o meu 20:00 não tira o da Ana",
  JSON.stringify(meu?.horarios) === JSON.stringify(["09:00", "14:00"]) && JSON.stringify(daAna?.horarios) === JSON.stringify(["09:00", "14:00", "20:00"]), env?.corpo);

await ir("#/habitos/novo");
await clicar('[data-modelo="zero"]');
await espera(800);
confere("Criar do zero: nome em branco, Sim ou não, todos os dias, sem horário",
  await pagina.$eval("#nome-habito", (e) => e.value) === ""
  && await pagina.$eval('[data-medida="sim_nao"]', (e) => e.getAttribute("aria-pressed")) === "true"
  && (await ligados()).length === 7 && JSON.stringify(await horarios()) === JSON.stringify([""]));
await ir("#/habitos/novo/nao-existe");
confere("modelo desconhecido: formulário em branco", await pagina.$eval("#nome-habito", (e) => e.value) === "");

confere("sem erros no console", erros.filter((e) => !e.includes("400")).length === 0, erros);
await navegador.close();
servidor.close();
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
