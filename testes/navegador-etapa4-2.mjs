// Etapa 4.2 no Chrome headless com o Supabase simulado: "+ Entrada" e a
// lista verde de entradas extras (e o cartão "Posso gastar" com elas), até 5
// horários por hábito no formulário, e o botão grande "Marcar como feito
// hoje" no detalhe do hábito, que é onde o lembrete abre.
// Relógio da página fixo: terça, 22/12/2026, 15h na Bahia.
import puppeteer from "puppeteer-core";
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import { proibirJanelasNativas, responderJanelas } from "./_janela.mjs";

const RAIZ = process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url));
const SAIDA = process.argv[3] ?? fileURLToPath(new URL("fotos/navegador-etapa4-2", import.meta.url));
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

const HOJE = "2026-12-22", INICIO = "2026-12-01T12:00:00Z";
const EU = "00000000-0000-0000-0000-00000000000a";
const ANA = "00000000-0000-0000-0000-00000000000b";
const todos = [0, 1, 2, 3, 4, 5, 6];
const part = (u, extra = {}) => ({ usuario_id: u, criado_em: INICIO, frequencia: "dias", vezes_semana: null, dias_semana: todos, horarios: [], lembrete: false, detalhe: null, ...extra });
const habito = (id, nome, tipo, dono, participantes) => ({ id, criado_em: INICIO, grupo_id: "g1", criado_por: dono, nome, tipo, ativo: true, participantes });

let seq = 1;
const estado = {
  habitos: [
    habito("h-academia", "Academia", "individual", EU, [part(EU, { horarios: ["07:00:00", "19:00:00"], lembrete: true })]),
    habito("h-ler", "Ler", "compartilhado", EU, [part(EU), part(ANA, { horarios: ["06:00:00", "18:00:00"], lembrete: true })]),
    habito("h-yoga", "Yoga", "individual", ANA, [part(ANA)]),
    // Terça (2) não é dia deste hábito: marcar hoje vira dia extra.
    habito("h-natacao", "Natação", "individual", EU, [part(EU, { dias_semana: [1, 3, 5] })]),
  ],
  registros: [],
  // Renda 3.000 − fixos 1.000 − caixinha 500 − gastos 1.200 = 300 (amarelo: menos de 20% de 2.000)
  planos: [
    { id: "p-eu", usuario_id: EU, mes: "2026-12-01", renda: 3000, promessa_tipo: "valor", promessa_valor: 500, conferido: true },
    { id: "p-ana", usuario_id: ANA, mes: "2026-12-01", renda: 2000, promessa_tipo: "valor", promessa_valor: 0, conferido: true },
  ],
  fixos: [{ id: "f1", usuario_id: EU, nome: "Aluguel", valor: 1000, ativo: true, criado_em: INICIO }],
  gastos: [{ id: "g1", usuario_id: EU, valor: 1200, categoria: "Mercado", descricao: null, data: "2026-12-05", criado_em: INICIO }],
  entradas: [
    { id: "e-nov", usuario_id: EU, valor: 999, descricao: "Novembro", data: "2026-11-30", criado_em: INICIO },
    { id: "e-ana", usuario_id: ANA, valor: 150, descricao: "Venda da bicicleta", data: "2026-12-12", criado_em: INICIO },
  ],
  envios: [],
  funcao: 0,
};
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = `${b64({ alg: "HS256" })}.${b64({ sub: EU, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.x`;
const usuario = { id: EU, email: "gabriel@teste", aud: "authenticated", role: "authenticated", identities: [{}] };
const GRUPO = { id: "g1", nome: "Gabriel e Ana", codigo_convite: "K7QM2X", criado_por: EU };
const eq = (u, nome) => { const v = u.searchParams.get(nome); return v?.startsWith("eq.") ? v.slice(3) : null; };
const filtro = (u, campo) => {
  const v = u.searchParams.getAll(campo);
  return (x) => v.every((f) => {
    const [op, ...resto] = f.split(".");
    const valor = resto.join(".");
    if (op === "eq") return String(x[campo]) === valor;
    if (op === "lte") return String(x[campo]) <= valor;
    if (op === "gte") return String(x[campo]) >= valor;
    return true;
  });
};

function responder(url, metodo, corpo, aceita, prefer) {
  const u = new URL(url);
  const rota = u.pathname;
  const objeto = aceita.includes("vnd.pgrst.object");
  const umOuLista = (lista) => (objeto ? (lista[0] ?? null) : lista);
  const c = corpo ? JSON.parse(corpo) : null;
  if (metodo !== "GET") estado.envios.push({ rota, metodo, busca: u.search, corpo: c });
  if (rota === "/auth/v1/token") return { access_token: jwt, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: "r", user: usuario };
  if (rota === "/auth/v1/user") return usuario;
  if (rota.startsWith("/functions/v1/enviar-lembretes")) { estado.funcao++; return { notificacoes: 0 }; }
  if (rota === "/rest/v1/perfis") return umOuLista([{ id: EU, nome: "Gabriel", fuso_horario: "America/Bahia", lembrete_gastos: false, lembrete_gastos_horario: "21:00:00", avisar_habito_nosso: true, dia_deposito: null }]);
  if (rota === "/rest/v1/membros_grupo") {
    if (u.searchParams.get("usuario_id")) return umOuLista([{ grupo_id: "g1" }]);
    return [
      { usuario_id: EU, entrou_em: "2026-12-01", perfil: { nome: "Gabriel", fuso_horario: "America/Bahia" } },
      { usuario_id: ANA, entrou_em: "2026-12-02", perfil: { nome: "Ana", fuso_horario: "America/Bahia" } },
    ];
  }
  if (rota === "/rest/v1/grupos") return umOuLista([GRUPO]);
  if (rota === "/rest/v1/inscricoes_push" || rota === "/rest/v1/incentivos" || rota === "/rest/v1/depositos" || rota === "/rest/v1/caixinhas") return umOuLista([]);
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
    if (metodo === "POST") { estado.registros.push({ habito_id: c.habito_id, usuario_id: EU, data: c.data }); return null; }
    if (metodo === "DELETE") {
      estado.registros = estado.registros.filter((r) => !(r.habito_id === eq(u, "habito_id") && r.usuario_id === EU && r.data === eq(u, "data")));
      return null;
    }
  }
  if (rota === "/rest/v1/rpc/salvar_habito") {
    const h = habito("h-novo" + seq++, c.p_nome, c.p_tipo, EU, c.p_participantes.map((p) => part(p.usuario_id, { ...p, horarios: p.horarios.map((x) => x + ":00") })));
    estado.habitos.push(h);
    return h.id;
  }

  // Dinheiro: planos, fixos, gastos e entradas com os filtros do PostgREST.
  const tabelas = { "/rest/v1/planos_mes": "planos", "/rest/v1/gastos_fixos": "fixos", "/rest/v1/gastos": "gastos", "/rest/v1/entradas": "entradas" };
  const nome = tabelas[rota];
  if (!nome) return { __status: 404, message: "rota não simulada " + rota };
  const lista = estado[nome];
  if (metodo === "GET") {
    let r = lista.filter((x) => ["usuario_id", "mes", "data", "id"].every((campo) => filtro(u, campo)(x)));
    const ordem = u.searchParams.get("order") ?? "";
    if (ordem.startsWith("mes.desc")) r.sort((a, b) => b.mes.localeCompare(a.mes));
    if (ordem.startsWith("data.desc")) r.sort((a, b) => b.data.localeCompare(a.data) || b.criado_em.localeCompare(a.criado_em));
    if (u.searchParams.get("limit")) r = r.slice(0, +u.searchParams.get("limit"));
    return umOuLista(r);
  }
  if (metodo === "POST") {
    if (nome === "planos" && prefer.includes("ignore-duplicates")) return null;
    lista.push({ id: "n" + seq++, usuario_id: EU, criado_em: new Date().toISOString(), ...c });
    return null;
  }
  const id = eq(u, "id");
  if (metodo === "PATCH") { Object.assign(lista.find((x) => x.id === id), c); return null; }
  if (metodo === "DELETE") { estado[nome] = lista.filter((x) => x.id !== id); return null; }
  return null;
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
  const h = req.headers();
  const corpo = responder(url, req.method(), req.postData() ?? "", h["accept"] ?? "", h["prefer"] ?? "");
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
const ir = async (hash) => { await pagina.evaluate((h) => { location.hash = h; }, hash); await espera(800); };
const clicar = (sel) => pagina.$eval(sel, (e) => e.click());
const ultimo = (rota, metodo) => estado.envios.filter((e) => e.rota === rota && (!metodo || e.metodo === metodo)).at(-1);
const valorCartao = () => pagina.$eval(".posso-gastar .valor-grande", (e) => e.textContent);
const corCartao = () => pagina.$eval(".posso-gastar", (e) => [...e.classList].find((c) => c.startsWith("cor-")));
async function teclar(teclas) { for (const t of teclas) await clicar(`#dialogo-gasto [data-tecla="${t}"]`); }
const horario = async (indice, valor) => {
  await pagina.$eval(`[data-campo="horario"][data-indice="${indice}"]`, (e, v) => {
    e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true }));
  }, valor);
  await espera(80);
};
const camposHorario = () => pagina.$$eval('[data-campo="horario"]', (l) => l.map((e) => e.value));

await pagina.goto("http://localhost:8899/", { waitUntil: "networkidle0" });
await pagina.type("#email", "gabriel@teste");
await pagina.type("#senha", "Vq8#mLz2!pTe91");
await pagina.click("#enviar");
await espera(1300);

// ======== Entradas extras ========
await ir("#/dinheiro");
let t = await texto();
confere("Este mês: '+ Gasto' e '+ Entrada'", !!(await pagina.$("#mais-gasto")) && (await pagina.$eval("#mais-entrada", (e) => e.textContent)) === "+ Entrada");
confere("sem entradas: R$ 300,00 em amarelo e nenhuma lista de entradas (a de novembro não conta)",
  (await valorCartao()) === "R$ 300,00" && (await corCartao()) === "cor-amarelo" && !t.includes("Entradas extras"), [await valorCartao(), t]);

await clicar("#mais-entrada");
await espera(200);
confere("janela 'Nova entrada': sem categoria e sem 'Salvar e anotar outro'",
  (await pagina.$eval("#dialogo-gasto h2", (e) => e.textContent)) === "Nova entrada" && !(await pagina.$("#dialogo-gasto #categorias")) && !(await pagina.$("#salvar-outro")));
await clicar("#salvar-gasto");
await espera(100);
confere("salvar com zero explica e não envia", (await pagina.$eval("#msg-gasto", (e) => e.textContent)) === "Digite o valor da entrada." && !ultimo("/rest/v1/entradas", "POST"));
await teclar(["5", "0", "0", "00"]);
await pagina.type("#descricao-gasto", "Freela");
await clicar('[data-quando="outro"]');
await pagina.$eval("#data-gasto", (e) => { e.value = "2026-12-10"; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); });
await foto("nova-entrada");
await clicar("#salvar-gasto");
await espera(900);
let env = ultimo("/rest/v1/entradas", "POST");
confere("POST em entradas com valor, descrição e data (o dono vem do login)",
  JSON.stringify(env?.corpo) === JSON.stringify({ valor: 500, descricao: "Freela", data: "2026-12-10" }), env);
confere("aviso 'Entrada anotada: R$ 500,00 ✓' e janela fechada", (await aviso()).includes("Entrada anotada: R$ 500,00") && !(await pagina.$("#dialogo-gasto")));
t = await texto();
confere("com a entrada: R$ 800,00 em verde e R$ 80,00 por dia (10 dias)",
  (await valorCartao()) === "R$ 800,00" && (await corCartao()) === "cor-verde" && t.includes("R$ 80,00 por dia"), [await valorCartao(), await corCartao()]);
confere("lista 'Entradas extras em dezembro' com + R$ 500,00, separada dos gastos",
  t.includes("Entradas extras em dezembro") && t.includes("Freela") && t.includes("+ R$ 500,00") && (await pagina.$$("button.entrada")).length === 1, t);
const verde = await pagina.$eval(".gasto.entrada .gasto-valor", (e) => getComputedStyle(e).color);
confere("valor da entrada em verde", verde === "rgb(46, 125, 79)", verde);
await pagina.$eval(".conta", (e) => { e.open = true; });
const conta = await pagina.$eval(".conta", (e) => e.innerText);
confere("'Como chegamos nesse valor' mostra 'Entradas extras + R$ 500,00'", /Entradas extras\s+\+ R\$ 500,00/.test(conta), conta);
await foto("mes-com-entrada");

await clicar('[data-entrada]');
await espera(200);
confere("tocar na entrada abre 'Editar entrada' com os valores", (await pagina.$eval("#dialogo-gasto h2", (e) => e.textContent)) === "Editar entrada" &&
  (await pagina.$eval("#visor", (e) => e.textContent)) === "R$ 500,00" && (await pagina.$eval("#descricao-gasto", (e) => e.value)) === "Freela");
await teclar(["apagar", "apagar", "apagar", "apagar", "apagar", "6", "0", "0", "00"]);
await clicar("#salvar-gasto");
await espera(900);
env = ultimo("/rest/v1/entradas", "PATCH");
confere("editar envia PATCH só nessa entrada (R$ 600,00)", env?.busca.includes("id=eq.") && env.corpo.valor === 600, env);
confere("cartão sobe para R$ 900,00", (await valorCartao()) === "R$ 900,00");

await ir("#/hoje");
confere("cartão da tela Hoje também conta a entrada (R$ 900,00)", (await valorCartao()) === "R$ 900,00");

await ir("#/dinheiro");
await clicar(`.seletor-quem [data-quem="${ANA}"]`);
await espera(800);
t = await texto();
confere("Ana: entradas dela só para leitura, sem '+ Entrada'",
  !(await pagina.$("#mais-entrada")) && t.includes("Entradas extras de Ana") && t.includes("Venda da bicicleta") && (await pagina.$$("button.entrada")).length === 0 &&
  (await pagina.$$("div.entrada")).length === 1 && t.includes("Só Ana edita as próprias entradas"), t);
confere("cartão da Ana conta a entrada dela: 2.000 + 150 = R$ 2.150,00", (await valorCartao()) === "R$ 2.150,00", await valorCartao());
await foto("entradas-da-ana");
await clicar(`.seletor-quem [data-quem="${EU}"]`);
await espera(800);

await clicar('[data-entrada]');
await espera(200);
await clicar("#apagar-gasto");
await espera(900);
env = ultimo("/rest/v1/entradas", "DELETE");
confere("apagar a entrada (com confirmação) e voltar ao amarelo", env?.busca.includes("id=eq.") && (await valorCartao()) === "R$ 300,00" && (await corCartao()) === "cor-amarelo" &&
  (await aviso()).includes("Entrada apagada") && !(await texto()).includes("Entradas extras"), env);

// ======== Até 5 horários por hábito ========
await ir("#/habitos/novo/zero");
await pagina.type("#nome-habito", "Creatina");
confere("começa com um campo de horário, sem '+ Outro horário' e lembrete desligado",
  JSON.stringify(await camposHorario()) === '[""]' && !(await pagina.$("[data-mais-horario]")) && await pagina.$eval('[data-campo="lembrete"]', (e) => e.disabled));
await horario(0, "09:00");
confere("com um horário: aparece '+ Outro horário' e o lembrete liga", !!(await pagina.$("[data-mais-horario]")) && !(await pagina.$eval('[data-campo="lembrete"]', (e) => e.disabled)));
await clicar("[data-mais-horario]");
await espera(80);
confere("'+ Outro horário' cria um campo vazio, já com foco", JSON.stringify(await camposHorario()) === '["09:00",""]' &&
  await pagina.$eval('[data-indice="1"]', (e) => e === document.activeElement) && !(await pagina.$("[data-mais-horario]")));
await horario(1, "20:00");
await clicar("[data-mais-horario]"); await espera(80); await horario(2, "14:00");
await clicar("[data-mais-horario]"); await espera(80); await horario(3, "16:00");
await clicar("[data-mais-horario]"); await espera(80); await horario(4, "18:00");
t = await texto();
confere("com 5 horários: sem '+ Outro horário' e explica o limite", (await camposHorario()).length === 5 && !(await pagina.$("[data-mais-horario]")) && t.includes("Até 5 horários por hábito"), t);
await foto("cinco-horarios");
await clicar('[data-tirar-horario="4"]'); await espera(80);
await clicar('[data-tirar-horario="3"]'); await espera(80);
confere("'Tirar' remove o horário certo", JSON.stringify(await camposHorario()) === '["09:00","20:00","14:00"]', await camposHorario());
await clicar('[data-campo="lembrete"]');
t = await texto();
confere("rótulo 'Lembrete nos horários' e explica que, marcando, os próximos não chegam", t.includes("Lembrete nos horários") && t.includes("os próximos do dia não chegam"), t);
await foto("tres-horarios");
await clicar("#salvar-habito");
await espera(900);
env = ultimo("/rest/v1/rpc/salvar_habito");
confere("salvar_habito recebe horarios em ordem: 09:00, 14:00, 20:00 (e lembrete)",
  JSON.stringify(env?.corpo.p_participantes[0].horarios) === '["09:00","14:00","20:00"]' && env.corpo.p_participantes[0].lembrete === true && !("horario" in env.corpo.p_participantes[0]), env?.corpo);

await ir("#/habitos/h-academia/editar");
confere("editar mostra os 2 horários salvos", JSON.stringify(await camposHorario()) === '["07:00","19:00"]', await camposHorario());
await clicar('[data-tirar-horario="0"]'); await espera(80);
await clicar('[data-tirar-horario="0"]'); await espera(80);
confere("tirar todos volta a um campo vazio e desliga o lembrete",
  JSON.stringify(await camposHorario()) === '[""]' && await pagina.$eval('[data-campo="lembrete"]', (e) => e.disabled && !e.checked));
await ir("#/habitos/h-ler/editar");
t = await texto();
confere("hábito Nosso: horários da Ana só para leitura ('06:00 e 18:00 · lembrete ligado')", t.includes("06:00 e 18:00 · lembrete ligado"), t);

// ======== "Marcar como feito hoje" (onde o lembrete abre) ========
await ir("#/hoje");
t = await texto();
confere("tela Hoje mostra os horários '07:00 e 19:00'", t.includes("07:00 e 19:00"), t);
await ir("#/habitos/h-academia");
t = await texto();
confere("detalhe: agenda '… · 07:00 e 19:00 · lembrete ligado'", t.includes("07:00 e 19:00 · lembrete ligado"), t);
const caixa = await pagina.$eval("#botao-marcar-hoje", (e) => { const r = e.getBoundingClientRect(); return { texto: e.textContent.trim(), baixo: r.bottom, pressionado: e.getAttribute("aria-pressed") }; });
confere("botão 'Marcar como feito hoje' logo no topo, sem rolar a tela", caixa.texto === "Marcar como feito hoje" && caixa.pressionado === "false" && caixa.baixo < 844 - 80, caixa);
await foto("detalhe-marcar");
await clicar("#botao-marcar-hoje");
await espera(700);
env = ultimo("/rest/v1/habito_registros", "POST");
confere("um toque marca hoje", JSON.stringify(env?.corpo) === JSON.stringify({ habito_id: "h-academia", data: HOJE }), env);
confere("botão vira 'Feito hoje ✓' e o calendário marca hoje",
  (await pagina.$eval("#botao-marcar-hoje", (e) => e.textContent.trim() + "|" + e.getAttribute("aria-pressed"))) === "Feito hoje ✓|true" &&
  (await pagina.$eval(`#pessoas [data-dia="${HOJE}"]`, (e) => e.getAttribute("aria-pressed"))) === "true");
confere("hábito só meu: não chama a função de avisos", estado.funcao === 0);
await foto("detalhe-feito");
await clicar("#botao-marcar-hoje");
await espera(700);
env = ultimo("/rest/v1/habito_registros", "DELETE");
confere("tocar de novo desmarca", env?.busca.includes("habito_id=eq.h-academia") && env.busca.includes(`data=eq.${HOJE}`) &&
  (await pagina.$eval("#botao-marcar-hoje", (e) => e.textContent.trim())) === "Marcar como feito hoje", env);
await clicar(`#pessoas [data-dia="${HOJE}"]`);
await espera(700);
confere("marcar pelo calendário também atualiza o botão do topo", (await pagina.$eval("#botao-marcar-hoje", (e) => e.textContent.trim())) === "Feito hoje ✓");

// Notificação tocada com o mesmo hábito já aberto: o sw.js manda "redesenhar".
estado.registros = estado.registros.filter((r) => r.habito_id !== "h-academia");
await pagina.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { tipo: "redesenhar" } })));
await espera(900);
confere("mensagem 'redesenhar' do service worker busca de novo (desmarcado em outro aparelho)",
  (await pagina.$eval("#botao-marcar-hoje", (e) => e.textContent.trim())) === "Marcar como feito hoje");

await ir("#/habitos/h-ler");
const antes = estado.funcao;
confere("hábito Nosso: botão para mim e incentivo para a Ana", !!(await pagina.$("#botao-marcar-hoje")) && !!(await pagina.$("#incentivo")));
await clicar("#botao-marcar-hoje");
await espera(700);
confere("marcar hábito Nosso adianta o aviso para a Ana", estado.funcao === antes + 1 && ultimo("/rest/v1/habito_registros", "POST")?.corpo.habito_id === "h-ler");
await foto("detalhe-nosso");

await ir("#/habitos/h-natacao");
t = await texto();
confere("hoje fora dos dias do hábito: explica que conta como dia extra", t.includes("Hoje não é dia deste hábito: conta como dia extra"), t);
await ir("#/habitos/h-yoga");
confere("hábito só da Ana: sem botão de marcar", !(await pagina.$("#botao-marcar-hoje")) && !!(await pagina.$("#incentivo")));

confere("sem erros no console", erros.length === 0, erros);
await navegador.close();
servidor.close();
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
