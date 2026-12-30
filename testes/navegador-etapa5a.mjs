// Etapa 5a no Chrome headless com o Supabase simulado: aba Caixinha
// ("Juntos guardamos", "Ver detalhes", bloco "Este mês" com "Sugerir
// divisão", histórico mês a mês, movimentos), "Guardar", "Retirar",
// "Atualizar saldo", editar metas, criar a caixinha, o desconto no "Posso
// gastar" e o aviso "Faltam R$ X para a meta do mês" no Meu plano.
// Relógio da página fixo: quarta, 10/02/2027, 12h na Bahia.
import puppeteer from "puppeteer-core";
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import { proibirJanelasNativas, responderJanelas } from "./_janela.mjs";

const RAIZ = process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url));
const SAIDA = process.argv[3] ?? fileURLToPath(new URL("fotos/navegador-etapa5a", import.meta.url));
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

const HOJE = "2027-02-10";
const EU = "00000000-0000-0000-0000-00000000000a";
const ANA = "00000000-0000-0000-0000-00000000000b";
const CRIADO = "2026-12-26T12:00:00Z";
let seq = 1;
const mov = (usuario_id, valor, tipo, data, extra = {}) => ({ id: "m" + seq++, caixinha_id: "cx1", usuario_id, valor, tipo, data, obs: null, inicial: false, criado_em: `${data}T12:00:00Z`, ...extra });
const CAIXINHA = { id: "cx1", grupo_id: "g1", nome: "Nossa caixinha", meta_total: 30000, prazo: "2027-12-25", inicio: "2026-12-01", criado_em: CRIADO };
const estado = {
  caixinha: { ...CAIXINHA },
  metas: [{ caixinha_id: "cx1", mes: "2026-12-01", valor: 1250 }],
  depositos: [
    mov(EU, 8000, "deposito", "2026-12-26", { inicial: true, obs: "saldo da planilha" }),
    mov(ANA, 1500, "deposito", "2026-12-26", { inicial: true, obs: "saldo da planilha" }),
    mov(EU, 1100, "deposito", "2026-12-28"), mov(ANA, 20, "deposito", "2026-12-29"),
    mov(EU, 1100, "deposito", "2027-01-05"), mov(ANA, 150, "deposito", "2027-01-25"),
    mov(ANA, 100, "retirada", "2027-02-03", { obs: "imprevisto" }),
  ],
  // Renda livre: Gabriel 6.000 − 1.500 = 4.500; Ana 2.500 − 1.000 = 1.500.
  planos: [
    { id: "p-eu", usuario_id: EU, mes: "2027-02-01", renda: 6000, promessa_tipo: "valor", promessa_valor: 1100, conferido: true },
    { id: "p-ana", usuario_id: ANA, mes: "2027-02-01", renda: 2500, promessa_tipo: "valor", promessa_valor: 20, conferido: true },
  ],
  fixos: [
    { id: "f1", usuario_id: EU, nome: "Aluguel", valor: 1500, ativo: true, criado_em: CRIADO },
    { id: "f2", usuario_id: ANA, nome: "Aluguel", valor: 1000, ativo: true, criado_em: CRIADO },
  ],
  gastos: [],
  entradas: [],
  envios: [],
  confirmacoes: [],
  recusar: false, // próxima confirmação: Cancelar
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
  if (rota.startsWith("/functions/v1/")) return { notificacoes: 0 };
  if (rota === "/rest/v1/perfis") return umOuLista([{ id: EU, nome: "Gabriel", fuso_horario: "America/Bahia", lembrete_gastos: false, lembrete_gastos_horario: "21:00:00", avisar_habito_nosso: true, dia_deposito: 5 }]);
  if (rota === "/rest/v1/membros_grupo") {
    if (u.searchParams.get("usuario_id")) return umOuLista([{ grupo_id: "g1" }]);
    return [
      { usuario_id: EU, entrou_em: "2026-12-01", perfil: { nome: "Gabriel", fuso_horario: "America/Bahia" } },
      { usuario_id: ANA, entrou_em: "2026-12-02", perfil: { nome: "Ana", fuso_horario: "America/Bahia" } },
    ];
  }
  if (rota === "/rest/v1/grupos") return umOuLista([GRUPO]);
  if (["/rest/v1/inscricoes_push", "/rest/v1/incentivos", "/rest/v1/habitos", "/rest/v1/habito_registros"].includes(rota)) return umOuLista([]);
  if (rota === "/rest/v1/caixinhas") {
    return umOuLista(estado.caixinha ? [{ ...estado.caixinha, metas: estado.metas.map(({ mes, valor }) => ({ mes, valor })) }] : []);
  }
  if (rota === "/rest/v1/rpc/ver_marcos") return []; // marcos: Etapa 5b
  if (rota === "/rest/v1/rpc/salvar_caixinha") {
    const mes = HOJE.slice(0, 8) + "01";
    if (!estado.caixinha) estado.caixinha = { ...CAIXINHA, inicio: mes };
    Object.assign(estado.caixinha, { nome: c.p_nome || "Nossa caixinha", meta_total: c.p_meta_total, prazo: c.p_prazo });
    const vigente = estado.metas.filter((x) => x.mes <= mes).sort((a, b) => b.mes.localeCompare(a.mes))[0];
    if ((vigente?.valor ?? null) !== c.p_meta_mensal) {
      estado.metas = estado.metas.filter((x) => x.mes !== mes);
      estado.metas.push({ caixinha_id: "cx1", mes, valor: c.p_meta_mensal });
    }
    return "cx1";
  }

  const tabelas = { "/rest/v1/planos_mes": "planos", "/rest/v1/gastos_fixos": "fixos", "/rest/v1/gastos": "gastos", "/rest/v1/entradas": "entradas", "/rest/v1/depositos": "depositos" };
  const nome = tabelas[rota];
  if (!nome) return { __status: 404, message: "rota não simulada " + rota };
  const lista = estado[nome];
  if (metodo === "GET") {
    let r = lista.filter((x) => ["usuario_id", "mes", "data", "id", "caixinha_id", "tipo", "inicial"].every((campo) => filtro(u, campo)(x)));
    const ordem = u.searchParams.get("order") ?? "";
    if (ordem.startsWith("mes.desc")) r.sort((a, b) => b.mes.localeCompare(a.mes));
    if (ordem.startsWith("data.desc")) r.sort((a, b) => b.data.localeCompare(a.data) || b.criado_em.localeCompare(a.criado_em));
    if (u.searchParams.get("limit")) r = r.slice(0, +u.searchParams.get("limit"));
    return umOuLista(r);
  }
  if (metodo === "POST") {
    if (nome === "planos" && prefer.includes("ignore-duplicates")) return null;
    lista.push({ id: "n" + seq++, usuario_id: EU, inicial: false, criado_em: new Date(Date.UTC(2027, 1, 10, 15, 0, seq)).toISOString(), ...c });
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
}, Date.parse("2027-02-10T15:00:00Z"));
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
const doBloco = (id) => pagina.$eval("#" + id, (e) => e.innerText).catch(() => "");
const aviso = () => pagina.$eval("#aviso", (e) => e.classList.contains("visivel") ? e.textContent : "").catch(() => "");
let n = 0, falhas = 0;
async function foto(nome) { await espera(300); await pagina.screenshot({ path: `${SAIDA}/${String(++n).padStart(2, "0")}-${nome}.png`, fullPage: true }); }
function confere(nome, cond, extra) { if (!cond) falhas++; console.log((cond ? "ok   " : "FALHA") + " " + nome + (cond || extra === undefined ? "" : "  -> " + JSON.stringify(extra))); }
const ir = async (hash) => { await pagina.evaluate((h) => { location.hash = h; }, hash); await espera(900); };
const clicar = (sel) => pagina.$eval(sel, (e) => e.click());
const ultimo = (rota, metodo) => estado.envios.filter((e) => e.rota === rota && (!metodo || e.metodo === metodo)).at(-1);
const quantos = (rota, metodo) => estado.envios.filter((e) => e.rota === rota && e.metodo === metodo).length;
const total = () => pagina.$eval("#total-caixinha", (e) => e.textContent);
const visor = () => pagina.$eval("#dialogo-caixinha #visor", (e) => e.textContent);
async function teclar(teclas) { for (const t of teclas) await clicar(`#dialogo-caixinha [data-tecla="${t}"]`); }
async function apagarVisor() { for (let i = 0; i < 10; i++) await clicar('#dialogo-caixinha [data-tecla="apagar"]'); }
const salvarDialogo = async () => { await clicar("#salvar-movimento"); await espera(1000); };
const recarregarCaixinha = async () => { await ir("#/hoje"); await ir("#/dinheiro/caixinha"); };

await pagina.goto("http://localhost:8899/", { waitUntil: "networkidle0" });
await pagina.type("#email", "gabriel@teste");
await pagina.type("#senha", "Vq8#mLz2!pTe91");
await pagina.click("#enviar");
await espera(1300);

// ======== Visão geral ========
await ir("#/dinheiro/caixinha");
let t = await texto();
confere("'Juntos guardamos R$ 11.770,00' (saldo inicial + depósitos − retirada)", t.includes("Juntos guardamos") && (await total()) === "R$ 11.770,00", await total());
confere("barra: 39% de R$ 30.000,00 até 25/12/2027 e quanto falta",
  t.includes("39% de R$ 30.000,00 · até 25/12/2027") && t.includes("Faltam R$ 18.230,00") && (await pagina.$eval(".barra-meta", (e) => e.getAttribute("aria-valuenow"))) === "39", t);
confere("sem o seletor Eu / Ana na caixinha", await pagina.$eval(".seletor-quem", (e) => e.hidden));
confere("a explicação do 'Atualizar saldo' não fica na tela (só dentro da janela)", !t.includes("Rendeu?"));
confere("'Editar meta' fechado: só o botão, sem o formulário", (await pagina.$eval("#editar-metas", (e) => e.textContent)) === "Editar meta" && !(await pagina.$("#form-caixinha")));
const detalhesFechado = await pagina.$eval("#ver-detalhes", (e) => e.open);
await pagina.$eval("#ver-detalhes", (e) => { e.open = true; });
const detalhes = await doBloco("ver-detalhes");
confere("quanto cada um guardou só em 'Ver detalhes', sem porcentagem",
  !detalhesFechado && /Você\s+R\$ 10\.200,00/.test(detalhes) && /Ana\s+R\$ 1\.570,00/.test(detalhes) && !detalhes.includes("%"), detalhes);

let bloco = await doBloco("este-mes");
confere("Este mês: meta do casal, promessa de cada um e a soma",
  /Meta do casal\s+R\$ 1\.250,00/.test(bloco) && /Sua promessa\s+R\$ 1\.100,00/.test(bloco) && /Promessa de Ana\s+R\$ 20,00/.test(bloco) && /Soma das promessas\s+R\$ 1\.120,00/.test(bloco), bloco);
confere("soma menor que a meta: 'Faltam R$ 130,00 por mês para a meta' e 'Sugerir divisão'",
  bloco.includes("Faltam R$ 130,00 por mês para a meta.") && !!(await pagina.$("#sugerir")) && bloco.includes("Guardado este mês: R$ 0,00 de R$ 1.250,00"), bloco);
await clicar("#sugerir");
await espera(100);
const sugestao = await doBloco("sugestao");
confere("Sugerir divisão: na proporção da renda livre (4.500 e 1.500): R$ 938,00 e R$ 312,00, só como sugestão",
  /Você\s+R\$ 938,00/.test(sugestao) && /Ana\s+R\$ 312,00/.test(sugestao) && sugestao.includes("É só uma sugestão") && !sugestao.includes("%"), sugestao);

bloco = await doBloco("historico");
const meses = await pagina.$$eval(".lista-historico li", (l) => l.map((e) => e.innerText.replace(/\s+/g, " ")));
confere("histórico: fevereiro e janeiro; dezembro (mês da criação da caixinha) fica fora",
  meses.length === 2 && meses[0].startsWith("Fevereiro de 2027") && meses[1].startsWith("Janeiro de 2027") && !bloco.includes("Dezembro"), meses);
confere("janeiro: guardado R$ 1.250,00 de R$ 1.250,00, no esperado", meses[1].includes("Guardado R$ 1.250,00 de R$ 1.250,00") && meses[1].includes("no esperado"), meses[1]);
confere("fevereiro: em andamento, com a retirada à parte", meses[0].includes("em andamento") && meses[0].includes("retirada de R$ 100,00"), meses[0]);
confere("diferença acumulada sem dezembro: R$ 1.250,00 abaixo (1.250 − 2.500)", bloco.includes("R$ 1.250,00 abaixo do esperado"), bloco);

bloco = await doBloco("movimentos");
confere("retirada sem culpa: 'Retirada para imprevisto' e 'Tudo bem, vocês estavam preparados para isso'",
  bloco.includes("Retirada para imprevisto\nTudo bem, vocês estavam preparados para isso · Ana"), bloco);
confere("movimentos: os 5 últimos e 'Ver todos (7)'",
  (await pagina.$$eval(".lista-movimentos li", (l) => l.filter((e) => !e.hidden).length)) === 5 && (await pagina.$eval("#ver-todos", (e) => e.textContent)) === "Ver todos (7)");
await clicar("#ver-todos");
confere("'Ver todos' mostra os 7 e some", (await pagina.$$eval(".lista-movimentos li", (l) => l.filter((e) => !e.hidden).length)) === 7 && !(await pagina.$("#ver-todos")));
bloco = await doBloco("movimentos");
confere("saldo inicial aparece como 'Saldo inicial' com 'saldo da planilha'", bloco.includes("Saldo inicial\nsaldo da planilha · Você"), bloco);
confere("só os meus movimentos são tocáveis (3 meus, 4 da Ana só leitura)",
  (await pagina.$$("button[data-movimento]")).length === 3 && (await pagina.$$("div.movimento")).length === 4);
await foto("caixinha");

// ======== Guardar ========
await clicar("#guardar");
await espera(200);
confere("'Guardar' abre 'Guardar na caixinha'", (await pagina.$eval("#dialogo-caixinha h2", (e) => e.textContent)) === "Guardar na caixinha");
await clicar("#salvar-movimento");
await espera(100);
confere("sem valor: explica e não envia", (await pagina.$eval("#msg-movimento", (e) => e.textContent)) === "Digite o valor." && !ultimo("/rest/v1/depositos", "POST"));
await teclar(["1", "5", "0", "0", "00"]);
await pagina.type("#obs-movimento", "salário");
await foto("guardar");
await salvarDialogo();
let env = ultimo("/rest/v1/depositos", "POST");
confere("POST: depósito de 1.500 hoje, com a observação (o dono vem do login)",
  JSON.stringify(env?.corpo) === JSON.stringify({ caixinha_id: "cx1", valor: 1500, tipo: "deposito", data: HOJE, obs: "salário" }), env);
confere("aviso 'Guardado: R$ 1.500,00 💛' e o total sobe para R$ 13.270,00", (await aviso()).includes("Guardado: R$ 1.500,00") && (await total()) === "R$ 13.270,00", await total());
bloco = await doBloco("este-mes");
confere("Este mês: 'Guardado este mês: R$ 1.500,00 de R$ 1.250,00'", bloco.includes("Guardado este mês: R$ 1.500,00 de R$ 1.250,00"), bloco);
confere("fevereiro passa a 'acima do esperado' (acumulado 2.750 − 2.500 = +250)", (await pagina.$eval(".lista-historico li", (e) => e.innerText)).includes("acima do esperado") &&
  (await doBloco("historico")).includes("R$ 250,00 acima do esperado"));

// ======== "Posso gastar" desconta o que passou da promessa ========
await ir("#/dinheiro");
await pagina.$eval(".conta", (e) => { e.open = true; });
const conta = await pagina.$eval(".posso-gastar", (e) => e.innerText);
confere("Posso gastar: 6.000 − 1.500 − 1.100 − 400 guardados além da promessa = R$ 3.000,00",
  conta.includes("R$ 3.000,00") && /Guardado além da promessa\s+− R\$ 400,00/.test(conta), conta);
await foto("posso-gastar");
await ir("#/dinheiro/caixinha");

// ======== Retirar ========
await clicar("#retirar");
await espera(200);
t = await pagina.$eval("#dialogo-caixinha", (e) => e.innerText);
confere("'Retirar' explica sem culpa e oferece motivos", t.includes("Retirar da caixinha") && t.includes("Tudo bem usar") && t.includes("Imprevisto") && t.includes("Conserto"), t);
await teclar(["9", "9", "9", "9", "9", "00"]);
await salvarDialogo();
confere("mais do que a caixinha tem: avisa e não envia",
  (await pagina.$eval("#msg-movimento", (e) => e.textContent)) === "A caixinha tem R$ 13.270,00." && quantos("/rest/v1/depositos", "POST") === 1);
await apagarVisor();
await teclar(["5", "0", "00"]);
await clicar('[data-motivo="conserto"]');
estado.recusar = true;
await salvarDialogo();
confere("pede confirmação; cancelar não envia", estado.confirmacoes.at(-1)?.titulo === "Retirar R$ 50,00 da caixinha?" && quantos("/rest/v1/depositos", "POST") === 1, estado.confirmacoes);
await salvarDialogo();
env = ultimo("/rest/v1/depositos", "POST");
confere("confirmando: retirada de 50 para conserto",
  JSON.stringify(env?.corpo) === JSON.stringify({ caixinha_id: "cx1", valor: 50, tipo: "retirada", data: HOJE, obs: "conserto" }), env);
confere("aviso sem culpa e total R$ 13.220,00", (await aviso()).includes("Tudo bem") && (await total()) === "R$ 13.220,00");

// ======== Atualizar saldo ========
// Gabriel, pelo app: 8.000 + 1.100 + 1.100 + 1.500 − 50 = 11.650,00
await clicar("#atualizar-saldo");
await espera(200);
t = await pagina.$eval("#dialogo-caixinha", (e) => e.innerText);
confere("'Atualizar saldo' explica dentro da janela e mostra quanto o app conta para mim (R$ 11.650,00)",
  t.includes("Rendeu? Digite quanto você tem guardado hoje no banco") && t.includes("O app conta R$ 11.650,00 guardados por você"), t);
await teclar(["1", "1", "7", "0", "0", "00"]);
confere("digitando 11.700,00: '+ R$ 50,00 · vai entrar como rendimento'",
  (await pagina.$eval("#diferenca", (e) => e.textContent)) === "+ R$ 50,00 · vai entrar como rendimento");
await foto("atualizar-saldo");
await salvarDialogo();
env = ultimo("/rest/v1/depositos", "POST");
confere("registra a diferença como rendimento",
  JSON.stringify(env?.corpo) === JSON.stringify({ caixinha_id: "cx1", valor: 50, tipo: "rendimento", data: HOJE, obs: "atualização de saldo" }) && (await aviso()).includes("Rendeu R$ 50,00"), env);
await clicar("#atualizar-saldo");
await espera(200);
await teclar(["1", "1", "6", "0", "0", "00"]);
confere("saldo menor: '− R$ 100,00 · vai entrar como retirada'", (await pagina.$eval("#diferenca", (e) => e.textContent)) === "− R$ 100,00 · vai entrar como retirada");
const antes = quantos("/rest/v1/depositos", "POST");
await salvarDialogo();
env = ultimo("/rest/v1/depositos", "POST");
confere("saldo menor pede confirmação e registra retirada",
  estado.confirmacoes.at(-1)?.titulo === "Registrar R$ 100,00 como retirada?" && estado.confirmacoes.at(-1).texto.includes("R$ 100,00 menor") && quantos("/rest/v1/depositos", "POST") === antes + 1 &&
  JSON.stringify(env?.corpo) === JSON.stringify({ caixinha_id: "cx1", valor: 100, tipo: "retirada", data: HOJE, obs: "atualização de saldo" }), env);
await clicar("#atualizar-saldo");
await espera(200);
await teclar(["1", "1", "6", "0", "0", "00"]);
await salvarDialogo();
confere("saldo igual: não registra nada", quantos("/rest/v1/depositos", "POST") === antes + 1 && (await aviso()).includes("o saldo é o mesmo"));
confere("total agora R$ 13.170,00", (await total()) === "R$ 13.170,00", await total());
bloco = await doBloco("movimentos");
confere("a diferença do 'Atualizar saldo' aparece como ajuste, sem a frase de consolo",
  bloco.includes("Ajuste de saldo\no saldo no banco estava menor · Você") && bloco.includes("Rendimento\natualização de saldo · Você") && !bloco.includes("Retirada para atualização"), bloco);

// ======== Editar e apagar um movimento meu ========
const salario = estado.depositos.find((d) => d.obs === "salário");
await clicar(`[data-movimento="${salario.id}"]`);
await espera(200);
confere("tocar no meu depósito: 'Editar depósito' com valor e observação",
  (await pagina.$eval("#dialogo-caixinha h2", (e) => e.textContent)) === "Editar depósito" && (await visor()) === "R$ 1.500,00" && (await pagina.$eval("#obs-movimento", (e) => e.value)) === "salário");
await apagarVisor();
await teclar(["1", "2", "0", "0", "00"]);
await salvarDialogo();
env = ultimo("/rest/v1/depositos", "PATCH");
confere("PATCH só nesse movimento, sem mudar o tipo", env?.busca.includes(`id=eq.${salario.id}`) && JSON.stringify(env.corpo) === JSON.stringify({ valor: 1200, data: HOJE, obs: "salário" }), env);
const inicial = estado.depositos.find((d) => d.inicial && d.usuario_id === EU);
await clicar("#ver-todos");
await clicar(`[data-movimento="${inicial.id}"]`);
await espera(200);
confere("o saldo inicial também pode ser corrigido", (await pagina.$eval("#dialogo-caixinha h2", (e) => e.textContent)) === "Editar saldo inicial");
await clicar("#cancelar-movimento");
await clicar(`[data-movimento="${salario.id}"]`);
await espera(200);
await clicar("#apagar-movimento");
await espera(1000);
env = ultimo("/rest/v1/depositos", "DELETE");
confere("apagar (com confirmação, botão vermelho)", estado.confirmacoes.at(-1)?.titulo === "Apagar o depósito de R$ 1.200,00?" && estado.confirmacoes.at(-1).perigo && env?.busca.includes(`id=eq.${salario.id}`) && (await aviso()).includes("apagado"), env);

// ======== Editar metas ========
await clicar("#editar-metas");
await espera(200);
confere("'Editar meta' abre o formulário, com os campos preenchidos", JSON.stringify(await pagina.$$eval("#form-caixinha input", (l) => l.map((e) => e.value))) === JSON.stringify(["Nossa caixinha", "30.000,00", "2027-12-25", "1.250,00"]));
await pagina.$eval("#cx-mensal", (e) => { e.value = "1.400,00"; });
await clicar("#cx-salvar");
await espera(1000);
env = ultimo("/rest/v1/rpc/salvar_caixinha", "POST");
confere("salvar_caixinha com a meta mensal nova", JSON.stringify(env?.corpo) === JSON.stringify({ p_nome: "Nossa caixinha", p_meta_total: 30000, p_prazo: "2027-12-25", p_meta_mensal: 1400 }), env);
bloco = await doBloco("este-mes");
const jan = await pagina.$eval('.lista-historico li[data-mes="2027-01-01"]', (e) => e.innerText);
confere("meta nova vale a partir deste mês; janeiro continua com R$ 1.250,00", /Meta do casal\s+R\$ 1\.400,00/.test(bloco) && jan.includes("de R$ 1.250,00") && !(await pagina.$("#form-caixinha")), [bloco, jan]);
await foto("caixinha-depois");

// ======== Meu plano: "Faltam R$ X para a meta do mês" ========
await ir("#/dinheiro/plano");
await espera(300);
confere("Meu plano: 'Faltam R$ 1.380,00 para a meta do mês' (1.400 − promessa da Ana), sem porcentagem",
  (await pagina.$eval("#aviso-meta", (e) => (e.hidden ? "" : e.textContent))) === "Faltam R$ 1.380,00 para a meta do mês.");
estado.planos.find((p) => p.usuario_id === ANA).promessa_valor = 1500;
await ir("#/dinheiro");
await ir("#/dinheiro/plano");
await espera(300);
confere("se a promessa da Ana já cobre a meta, não mostra o aviso", await pagina.$eval("#aviso-meta", (e) => e.hidden));
await ir("#/dinheiro/caixinha");
confere("caixinha: 'Vocês estão no caminho 💛' quando as promessas cobrem a meta", (await doBloco("este-mes")).includes("Vocês estão no caminho") && !(await pagina.$("#sugerir")));

// ======== Criar a caixinha ========
estado.caixinha = null;
estado.metas = [];
await recarregarCaixinha();
t = await texto();
confere("sem caixinha: formulário 'Criar a caixinha de vocês'", t.includes("Criar a caixinha de vocês") && !!(await pagina.$("#cx-salvar")));
await clicar("#cx-salvar");
await espera(100);
confere("sem meta total: explica e não envia", (await pagina.$eval("#msg-caixinha", (e) => e.textContent)).startsWith("Digite a meta total") &&
  quantos("/rest/v1/rpc/salvar_caixinha", "POST") === 1);
await pagina.type("#cx-meta", "30000");
await pagina.$eval("#cx-prazo", (e) => { e.value = "2027-12-25"; });
await pagina.type("#cx-mensal", "1250");
await foto("criar-caixinha");
await clicar("#cx-salvar");
await espera(1200);
env = ultimo("/rest/v1/rpc/salvar_caixinha", "POST");
confere("criar envia meta 30.000, prazo e meta mensal 1.250 (nome vazio = padrão do banco)",
  JSON.stringify(env?.corpo) === JSON.stringify({ p_nome: "", p_meta_total: 30000, p_prazo: "2027-12-25", p_meta_mensal: 1250 }), env);
confere("depois de criar, mostra a caixinha", (await aviso()).includes("Caixinha criada") && !!(await pagina.$("#total-caixinha")));
confere("no mês da criação, o 'Mês a mês' explica que começa no mês seguinte",
  (await doBloco("historico")).includes("Começa em março de 2027") && !(await pagina.$(".lista-historico")));
await foto("caixinha-nova");

confere("sem erros no console", erros.length === 0, erros);
await navegador.close();
servidor.close();
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
