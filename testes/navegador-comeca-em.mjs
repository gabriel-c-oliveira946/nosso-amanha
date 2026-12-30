// "Começa em" no hábito, no Chrome headless com o Supabase simulado:
// * Hoje: o hábito que ainda não começou aparece como "Começa em DD/MM", sem
//   botão de marcar; num hábito "Nosso", "Ana: começa em DD/MM".
// * Hábitos: "começa em DD/MM" na lista; no detalhe, sem marcar, sem incentivo
//   e explicando que não conta.
// * Dias antes do início não entram na porcentagem nem na sequência.
// * Formulário: o campo "Começa em" de cada pessoa vai para o salvar_habito.
// Relógio da página fixo: terça, 22/12/2026, 15h na Bahia.
import puppeteer from "puppeteer-core";
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import { proibirJanelasNativas, responderJanelas } from "./_janela.mjs";

const RAIZ = process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url));
const SAIDA = process.argv[3] ?? fileURLToPath(new URL("fotos/navegador-comeca-em", import.meta.url));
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
const todos = [0, 1, 2, 3, 4, 5, 6];
const part = (u, extra = {}) => ({ usuario_id: u, criado_em: INICIO, frequencia: "dias", vezes_semana: null, dias_semana: todos, horarios: [], lembrete: false, detalhe: null, comeca_em: null, ...extra });
const habito = (id, nome, tipo, dono, participantes) => ({ id, criado_em: INICIO, grupo_id: "g1", criado_por: dono, nome, tipo, ativo: true, participantes });

let seq = 1;
const estado = {
  habitos: [
    habito("h-academia", "Academia", "individual", EU, [part(EU, { horarios: ["07:00:00"], lembrete: true, comeca_em: "2027-01-04" })]),
    habito("h-ler", "Ler", "compartilhado", EU, [part(EU), part(ANA, { comeca_em: "2027-01-10" })]),
    habito("h-agua", "Água", "individual", EU, [part(EU)]),
    // Começou no domingo, 20/12: os dias 18 e 19 (feitos antes) não contam.
    habito("h-yoga", "Yoga", "individual", EU, [part(EU, { comeca_em: "2026-12-20" })]),
  ],
  registros: ["2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21"].map((data) => ({ habito_id: "h-yoga", usuario_id: EU, data })),
  envios: [],
};
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = `${b64({ alg: "HS256" })}.${b64({ sub: EU, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.x`;
const usuario = { id: EU, email: "gabriel@teste", aud: "authenticated", role: "authenticated", identities: [{}] };
const GRUPO = { id: "g1", nome: "Gabriel e Ana", codigo_convite: "K7QM2X", criado_por: EU };
const eq = (u, nome) => { const v = u.searchParams.get(nome); return v?.startsWith("eq.") ? v.slice(3) : null; };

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
    if (metodo === "POST") { estado.registros.push({ habito_id: c.habito_id, usuario_id: EU, data: c.data }); return null; }
    return null;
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
  req.respond({ status, headers: { ...cors, "Content-Type": "application/json" }, body: corpo === null ? "" : JSON.stringify(corpo) });
});

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const texto = () => pagina.$eval("#tela", (e) => e.innerText);
let n = 0, falhas = 0;
async function foto(nome) { await espera(300); await pagina.screenshot({ path: `${SAIDA}/${String(++n).padStart(2, "0")}-${nome}.png`, fullPage: true }); }
function confere(nome, cond, extra) { if (!cond) falhas++; console.log((cond ? "ok   " : "FALHA") + " " + nome + (cond || extra === undefined ? "" : "  -> " + JSON.stringify(extra))); }
const ir = async (hash) => { await pagina.evaluate((h) => { location.hash = h; }, hash); await espera(900); };
const clicar = (sel) => pagina.$eval(sel, (e) => e.click());
const ultimo = (rota) => estado.envios.filter((e) => e.rota === rota).at(-1);
const linha = (sel) => pagina.$eval(sel, (e) => e.innerText).catch(() => "");
const mudarData = (sel, valor) => pagina.$eval(sel, (e, v) => {
  e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true }));
}, valor);

await pagina.goto("http://localhost:8899/", { waitUntil: "networkidle0" });
await pagina.type("#email", "gabriel@teste");
await pagina.type("#senha", "Vq8#mLz2!pTe91");
await pagina.click("#enviar");
await espera(1500);

// ======== Hoje ========
await ir("#/hoje");
confere("Hoje: Academia (começa em 04/01) não tem botão de marcar", !(await pagina.$('[data-marcar="h-academia"]')));
let l = await linha('.em-breve [data-habito="h-academia"]');
confere("…e aparece embaixo como 'Começa em 04/01'", l.includes("Academia") && l.includes("Começa em 04/01"), l);
confere("os outros hábitos continuam com o botão", !!(await pagina.$('[data-marcar="h-agua"]')) && !!(await pagina.$('[data-marcar="h-yoga"]')) && !!(await pagina.$('[data-marcar="h-ler"]')));
l = await linha('.habito-hoje[data-habito="h-ler"]');
confere("hábito Nosso: 'Ana: começa em 10/01' (em vez de 'Ana ainda não')", l.includes("Ana: começa em 10/01") && !l.includes("ainda não"), l);
await foto("hoje");

// ======== Lista de Hábitos ========
await ir("#/habitos");
let t = await texto();
confere("lista: 'começa em 04/01 · Todos os dias · 07:00' na Academia", t.includes("começa em 04/01 · Todos os dias · 07:00"), t);
confere("lista: 'Ana: começa em 10/01 · Todos os dias' no Ler", t.includes("Ana: começa em 10/01 · Todos os dias"), t);
confere("lista: Yoga já começou (sem 'começa em')", !t.includes("começa em 20/12"), t);
await foto("lista");

// ======== Detalhe ========
await ir("#/habitos/h-academia");
t = await texto();
confere("detalhe da Academia: explica a data e que até lá não conta",
  t.includes("Começa em 04/01. Até lá, não manda lembrete e não conta na porcentagem nem na sequência."), t);
confere("…sem botão 'Marcar como feito hoje' e sem dias para tocar no calendário",
  !(await pagina.$("#botao-marcar-hoje")) && !(await pagina.$("#pessoas button[data-dia]")));
confere("…sequência 0 e porcentagem '—'", t.includes("0\ndias seguidos") && t.includes("—"), t);
await foto("detalhe-academia");

await ir("#/habitos/h-yoga");
t = await texto();
confere("Yoga (começou em 20/12): 2 dias seguidos, só 20 e 21 contam", t.includes("2\ndias seguidos"), t);
confere("…100% este mês (2 de 2): os dias 18 e 19, antes do início, não entram", t.includes("100%") && t.includes("(2 de 2)"), t);
confere("…sem a explicação de 'começa em' (já começou)", !t.includes("Começa em"), t);

await ir("#/habitos/h-ler");
t = await texto();
confere("Ler: a Ana ainda não começou, então não aparece incentivo para ela", !(await pagina.$("#incentivo")));
l = await linha('#pessoas [data-usuario="00000000-0000-0000-0000-00000000000b"]');
confere("…e o cartão dela diz 'Começa em 10/01'", l.includes("Começa em 10/01"), l);
confere("…e o meu continua com o botão de marcar", !!(await pagina.$("#botao-marcar-hoje")));

// ======== Formulário ========
await ir("#/habitos/h-academia/editar");
confere("editar: o campo 'Começa em' vem com 04/01/2027",
  (await pagina.$eval('[data-campo="comeca_em"]', (e) => e.value)) === "2027-01-04");
await foto("form-academia");
await mudarData('[data-campo="comeca_em"]', "");
await clicar("#salvar-habito");
await espera(800);
let env = ultimo("/rest/v1/rpc/salvar_habito");
confere("apagar a data envia comeca_em: null (começa já)", env?.corpo.p_participantes[0].comeca_em === null, env?.corpo);

await ir("#/habitos/h-ler/editar");
confere("hábito Nosso: só o meu bloco tem 'Começa em'; o da Ana mostra a data dela",
  (await pagina.$$('[data-campo="comeca_em"]')).length === 1 &&
  (await linha(`.participante[data-usuario="${ANA}"]`)).includes("começa em 10/01"));

await ir("#/habitos/novo/zero");
await pagina.type("#nome-habito", "Correr");
await mudarData('[data-campo="comeca_em"]', "2027-02-01");
await clicar("#salvar-habito");
await espera(800);
env = ultimo("/rest/v1/rpc/salvar_habito");
confere("hábito novo com 'Começa em' 01/02/2027 envia a data", env?.corpo.p_nome === "Correr" && env.corpo.p_participantes[0].comeca_em === "2027-02-01", env?.corpo);

confere("sem erros no console", erros.length === 0, erros);
await navegador.close();
servidor.close();
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
