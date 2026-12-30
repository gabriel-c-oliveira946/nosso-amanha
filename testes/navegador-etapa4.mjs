// Etapa 4: percorre os gastos no Chrome headless com o Supabase simulado.
// Relógio da página fixo: domingo, 20/12/2026, 15h na Bahia (12 dias até o fim do mês).
import puppeteer from "puppeteer-core";
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import { proibirJanelasNativas, responderJanelas } from "./_janela.mjs";

const RAIZ = process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url));
const SAIDA = process.argv[3] ?? fileURLToPath(new URL("fotos/navegador-etapa4", import.meta.url));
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

const EU = "00000000-0000-0000-0000-00000000000a";
const ANA = "00000000-0000-0000-0000-00000000000b";
let seq = 1;
const estado = {
  planos: [
    { id: "p-nov", usuario_id: EU, mes: "2026-11-01", renda: 3500, promessa_tipo: "valor", promessa_valor: 900, conferido: true },
    { id: "p-ana", usuario_id: ANA, mes: "2026-12-01", renda: 2000, promessa_tipo: "percentual", promessa_valor: 10, conferido: true },
  ],
  fixos: [
    { id: "f-aluguel", usuario_id: EU, nome: "Aluguel", valor: 1200, ativo: true, criado_em: "2026-11-01T10:00:00Z" },
    { id: "f-celular", usuario_id: EU, nome: "Celular", valor: 60.5, ativo: false, criado_em: "2026-11-01T10:01:00Z" },
    { id: "f-ana", usuario_id: ANA, nome: "Aluguel", valor: 800, ativo: true, criado_em: "2026-11-01T10:00:00Z" },
  ],
  gastos: [
    { id: "g-lazer", usuario_id: EU, valor: 200, categoria: "Lazer", descricao: "Cinema", data: "2026-12-05", criado_em: "2026-12-05T20:00:00Z" },
    { id: "g-nov", usuario_id: EU, valor: 999, categoria: null, descricao: null, data: "2026-11-30", criado_em: "2026-11-30T20:00:00Z" },
    { id: "g-ana", usuario_id: ANA, valor: 50, categoria: "Mercado", descricao: null, data: "2026-12-19", criado_em: "2026-12-19T20:00:00Z" },
  ],
  envios: [],
};
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = `${b64({ alg: "HS256" })}.${b64({ sub: EU, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.x`;
const usuario = { id: EU, email: "gabriel@teste", aud: "authenticated", role: "authenticated", identities: [{}] };
const GRUPO = { id: "g1", nome: "Gabriel e Ana", codigo_convite: "K7QM2X", criado_por: EU };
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
  if (rota === "/auth/v1/token") return { access_token: jwt, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: "r", user: usuario };
  if (rota === "/auth/v1/user") return usuario;
  if (rota === "/rest/v1/perfis") return umOuLista([{ id: EU, nome: "Gabriel", fuso_horario: "America/Bahia" }]);
  if (rota === "/rest/v1/membros_grupo") {
    if (u.searchParams.get("usuario_id")) return umOuLista([{ grupo_id: "g1" }]);
    return [
      { usuario_id: EU, entrou_em: "2026-12-01", perfil: { nome: "Gabriel", fuso_horario: "America/Bahia" } },
      { usuario_id: ANA, entrou_em: "2026-12-02", perfil: { nome: "Ana", fuso_horario: "America/Bahia" } },
    ];
  }
  if (rota === "/rest/v1/grupos") return umOuLista([GRUPO]);
  if (["/rest/v1/inscricoes_push", "/rest/v1/habitos", "/rest/v1/habito_registros", "/rest/v1/incentivos", "/rest/v1/entradas", "/rest/v1/depositos", "/rest/v1/caixinhas"].includes(rota)) return umOuLista([]);
  if (rota.startsWith("/functions/v1/enviar-lembretes")) return { notificacoes: 0 };

  const tabelas = { "/rest/v1/planos_mes": "planos", "/rest/v1/gastos_fixos": "fixos", "/rest/v1/gastos": "gastos" };
  const nome = tabelas[rota];
  if (!nome) return { __status: 404, message: "rota não simulada " + rota };
  if (metodo !== "GET") estado.envios.push({ tabela: nome, metodo, busca: u.search, corpo: corpo ? JSON.parse(corpo) : null, prefer });
  const lista = estado[nome];
  if (metodo === "GET") {
    let r = lista.filter((x) => ["usuario_id", "mes", "data", "id"].every((c) => filtro(u, c)(x)));
    const ordem = u.searchParams.get("order") ?? "";
    if (ordem.startsWith("mes.desc")) r.sort((a, b) => b.mes.localeCompare(a.mes));
    if (ordem.startsWith("data.desc")) r.sort((a, b) => b.data.localeCompare(a.data) || b.criado_em.localeCompare(a.criado_em));
    if (u.searchParams.get("limit")) r = r.slice(0, +u.searchParams.get("limit"));
    return umOuLista(r);
  }
  if (metodo === "POST") {
    const c = JSON.parse(corpo);
    if (nome === "planos") {
      const existente = lista.find((p) => p.usuario_id === EU && p.mes === c.mes);
      if (existente) {
        if (prefer.includes("ignore-duplicates")) return null;
        Object.assign(existente, c);
        return umOuLista([existente]);
      }
    }
    const novo = { id: "n" + seq++, usuario_id: EU, criado_em: new Date(Date.UTC(2026, 11, 20, 18, 0, seq)).toISOString(), ativo: true, ...c };
    lista.push(novo);
    return prefer.includes("representation") ? umOuLista([novo]) : null;
  }
  const id = (u.searchParams.get("id") ?? "").slice(3);
  if (metodo === "PATCH") { Object.assign(lista.find((x) => x.id === id), JSON.parse(corpo)); return null; }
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
}, Date.parse("2026-12-20T18:00:00Z"));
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
  const status = corpo === null ? (h["accept"]?.includes("vnd.pgrst.object") && req.method() === "GET" ? 406 : 204) : (corpo?.__status ?? 200);
  if (corpo?.__status) delete corpo.__status;
  req.respond({ status, headers: { ...cors, "Content-Type": "application/json" }, body: corpo === null ? (status === 406 ? JSON.stringify({ code: "PGRST116", message: "0 rows" }) : "") : JSON.stringify(corpo) });
});

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const texto = () => pagina.$eval("#tela", (e) => e.innerText);
const aviso = () => pagina.$eval("#aviso", (e) => e.classList.contains("visivel") ? e.textContent : "").catch(() => "");
let n = 0, falhas = 0;
async function foto(nome) { await espera(300); await pagina.screenshot({ path: `${SAIDA}/${String(++n).padStart(2, "0")}-${nome}.png`, fullPage: true }); }
function confere(nome, cond, extra) { if (!cond) falhas++; console.log((cond ? "ok   " : "FALHA") + " " + nome + (cond || extra === undefined ? "" : "  -> " + JSON.stringify(extra))); }
const ir = async (hash) => { await pagina.evaluate((h) => { location.hash = h; }, hash); await espera(700); };
const clicar = (sel) => pagina.$eval(sel, (e) => e.click());
const cartao = () => pagina.$eval(".posso-gastar", (e) => ({ texto: e.innerText, classe: e.className })).catch(() => null);
const ultimo = (tabela, metodo) => estado.envios.filter((e) => e.tabela === tabela && (!metodo || e.metodo === metodo)).at(-1);
async function teclar(teclas) { for (const t of teclas) await clicar(`#dialogo-gasto [data-tecla="${t}"]`); }
const visor = () => pagina.$eval("#visor", (e) => e.textContent);

await pagina.goto("http://localhost:8899/", { waitUntil: "networkidle0" });
await pagina.type("#email", "gabriel@teste");
await pagina.type("#senha", "Vq8#mLz2!pTe91");
await pagina.click("#enviar");
await espera(1200);

// ---- Hoje ----
let c = await cartao();
confere("Hoje: 'Posso gastar' = 3.500 − 1.200 (celular pausado) − 900 − 200 = R$ 1.200,00", c?.texto.includes("R$ 1.200,00"), c);
confere("Hoje: 'R$ 100,00 por dia até 31/12 · 12 dias'", c?.texto.includes("R$ 100,00 por dia até 31/12 · 12 dias"), c);
confere("Hoje: verde", c?.classe.includes("cor-verde"), c);
const copia = ultimo("planos", "POST");
confere("sem plano de dezembro: copia o de novembro como não conferido", copia?.corpo?.mes === "2026-12-01" && copia.corpo.renda === 3500 && copia.corpo.conferido === false && copia.prefer.includes("ignore-duplicates"), copia);
confere("aviso 'Confira seu plano de dezembro'", c?.texto.includes("Confira seu plano de dezembro"), c);
confere("gasto de novembro (R$ 999) não entra na conta", !c?.texto.includes("999"));
await pagina.$eval(".conta", (e) => { e.open = true; });
confere("'Como chegamos nesse valor' mostra a conta", (await cartao()).texto.includes("Gastos fixos\n− R$ 1.200,00") && (await cartao()).texto.includes("Para a caixinha\n− R$ 900,00"), (await cartao()).texto);
await foto("hoje-verde");

// ---- + Gasto ----
await clicar("#mais-gasto");
await espera(200);
confere("'+ Gasto' abre a janela com R$ 0,00", (await pagina.$eval("#dialogo-gasto", (d) => d.open)) && (await visor()) === "R$ 0,00");
await clicar("#salvar-gasto");
await espera(100);
confere("salvar com zero explica e não envia", (await pagina.$eval("#msg-gasto", (e) => e.textContent)).includes("Digite o valor") && !ultimo("gastos", "POST"));
await teclar(["4", "5", "9", "0"]);
confere("teclado: 4 5 9 0 -> R$ 45,90", (await visor()) === "R$ 45,90");
await clicar('#dialogo-gasto [data-categoria="Mercado"]');
await pagina.type("#descricao-gasto", "Pão");
await foto("dialogo-gasto");
await clicar("#salvar-gasto");
await espera(800);
let env = ultimo("gastos", "POST");
confere("salva valor, categoria, descrição e data de hoje", JSON.stringify(env?.corpo) === JSON.stringify({ valor: 45.9, categoria: "Mercado", descricao: "Pão", data: "2026-12-20" }), env);
confere("janela fecha e aviso 'Anotado: R$ 45,90 ✓'", !(await pagina.$("#dialogo-gasto")) && (await aviso()).includes("Anotado: R$ 45,90"));
confere("cartão atualiza para R$ 1.154,10", (await cartao())?.texto.includes("R$ 1.154,10"));

await clicar("#mais-gasto");
await espera(200);
await pagina.keyboard.type("812");
confere("teclado do computador também digita (8 1 2 -> R$ 8,12)", (await visor()) === "R$ 8,12");
await pagina.keyboard.press("Backspace");
confere("Backspace apaga o último dígito", (await visor()) === "R$ 0,81");
await clicar('#dialogo-gasto [data-tecla="apagar"]'); await clicar('#dialogo-gasto [data-tecla="apagar"]');
await teclar(["8", "00", "00"]);
confere("tecla 00: 8 00 00 -> R$ 800,00", (await visor()) === "R$ 800,00");
await clicar('#dialogo-gasto [data-quando="ontem"]');
await clicar("#salvar-gasto");
await espera(800);
env = ultimo("gastos", "POST");
confere("'Ontem' grava 19/12, sem categoria e sem descrição", env?.corpo.data === "2026-12-19" && env.corpo.categoria === null && env.corpo.descricao === null, env);
c = await cartao();
confere("amarelo quando resta menos de 20% da renda livre (R$ 354,10 < R$ 460,00)", c?.classe.includes("cor-amarelo") && c.texto.includes("R$ 354,10"), c);
await foto("hoje-amarelo");

await clicar("#mais-gasto");
await espera(200);
await teclar(["5", "0", "0", "0", "0"]);
await clicar('#dialogo-gasto [data-categoria="Compras"]');
await clicar("#salvar-gasto");
await espera(800);
c = await cartao();
confere("vermelho quando negativo, com mensagem sem cobrança", c?.classe.includes("cor-vermelho") && c.texto.includes("−R$ 145,90") && c.texto.includes("Passou R$ 145,90 do planejado em dezembro. Tudo bem"), c);
await foto("hoje-vermelho");

await clicar("#mais-gasto");
await espera(200);
await clicar("#cancelar-gasto");
await espera(200);
confere("Cancelar fecha sem salvar", !(await pagina.$("#dialogo-gasto")) && estado.gastos.length === 6);

// ---- Dinheiro: Este mês ----
await ir("#/dinheiro");
let t = await texto();
confere("Este mês: seletor Eu / Ana", t.includes("Eu") && (await pagina.$$eval(".seletor-quem button", (b) => b.map((x) => x.textContent))).join() === "Eu,Ana");
confere("Este mês: 4 gastos de dezembro, total R$ 1.545,90 (sem o de novembro)", t.includes("4 gastos · R$ 1.545,90") && !t.includes("999"), t);
const cats = await pagina.$$eval(".lista-categorias li", (l) => l.map((x) => x.innerText.replace(/\n/g, " ")));
confere("por categoria, do maior para o menor (" + cats.join(" | ") + ")", cats[0].startsWith("Sem categoria R$ 800,00") && cats[1].startsWith("Compras R$ 500,00") && cats[2].startsWith("Lazer R$ 200,00") && cats[3].startsWith("Mercado R$ 45,90"));
await foto("este-mes");

const idPao = estado.gastos.find((g) => g.descricao === "Pão").id;
await clicar(`[data-gasto="${idPao}"]`);
await espera(200);
confere("tocar num gasto abre 'Editar gasto' preenchido", (await pagina.$eval("#dialogo-gasto h2", (e) => e.textContent)) === "Editar gasto" && (await visor()) === "R$ 45,90" &&
  (await pagina.$eval("#descricao-gasto", (e) => e.value)) === "Pão" && (await pagina.$eval('[data-categoria="Mercado"]', (e) => e.getAttribute("aria-pressed"))) === "true");
await teclar(["apagar", "apagar", "apagar", "apagar", "6", "0", "0", "0"]);
await clicar("#salvar-gasto");
await espera(800);
env = ultimo("gastos", "PATCH");
confere("editar envia PATCH só desse gasto com o valor novo", env?.busca.includes("id=eq." + idPao) && env.corpo.valor === 60 && env.corpo.data === "2026-12-20", env);
await clicar(`[data-gasto="${idPao}"]`);
await espera(200);
await clicar("#apagar-gasto");
await espera(800);
env = ultimo("gastos", "DELETE");
confere("apagar gasto (com confirmação)", env?.busca.includes("id=eq." + idPao) && !estado.gastos.some((g) => g.id === idPao), env);

await clicar(`.seletor-quem [data-quem="${ANA}"]`);
await espera(700);
t = await texto();
c = await cartao();
confere("Ana: 'Ana pode gastar' R$ 950,00 (2.000 − 800 − 10% − 50)", c?.texto.includes("Ana pode gastar") && c.texto.includes("R$ 950,00"), c);
confere("Ana: sem '+ Gasto' e gastos só para leitura", !(await pagina.$("#mais-gasto")) && (await pagina.$$("button.gasto")).length === 0 && (await pagina.$$("div.gasto")).length === 1 && t.includes("Só Ana edita os próprios gastos"), t);
await foto("este-mes-ana");

// ---- Meu plano ----
await clicar('[data-aba="plano"]');
await espera(700);
t = await texto();
confere("aba Plano de Ana: só leitura com renda, fixos e caixinha", t.includes("Plano de Ana (dezembro)") && t.includes("R$ 2.000,00") && t.includes("R$ 200,00") && !(await pagina.$("#form-plano")) && !(await pagina.$("#form-fixo")), t);
confere("endereço vira #/dinheiro/plano", (await pagina.url()).endsWith("#/dinheiro/plano"));
await clicar(`.seletor-quem [data-quem="${EU}"]`);
await espera(700);
t = await texto();
confere("Meu plano: aviso da cópia e campos preenchidos (3.500,00 e 900,00)", t.includes("Copiamos seu plano do mês anterior") &&
  (await pagina.$eval("#renda", (e) => e.value)) === "3.500,00" && (await pagina.$eval("#promessa", (e) => e.value)) === "900,00");
confere("resultado: para gastar no mês R$ 1.400,00", (await pagina.$eval("#resultado-plano", (e) => e.innerText)).includes("Para gastar no mês\nR$ 1.400,00"));
await clicar('[data-promessa="percentual"]');
await pagina.type("#promessa", "20");
confere("% da renda: '= R$ 700,00 por mês' e para gastar R$ 1.600,00",
  (await pagina.$eval("#promessa-em-reais", (e) => e.textContent)) === "= R$ 700,00 por mês" && (await pagina.$eval("#resultado-plano", (e) => e.innerText)).includes("R$ 1.600,00"));
await pagina.$eval("#renda", (e) => { e.value = "abc"; e.dispatchEvent(new Event("input")); });
await clicar("#salvar-plano");
await espera(100);
confere("renda inválida explica e não envia", (await pagina.$eval("#msg-plano", (e) => e.textContent)).includes("Digite a renda"));
await pagina.$eval("#renda", (e) => { e.value = ""; });
await pagina.type("#renda", "3800");
await pagina.$eval("#renda", (e) => e.blur());
confere("renda formatada ao sair do campo (3800 -> 3.800,00)", (await pagina.$eval("#renda", (e) => e.value)) === "3.800,00");
await foto("meu-plano");
await clicar("#salvar-plano");
await espera(900);
env = ultimo("planos", "POST");
confere("salvar plano: upsert com renda, % e conferido", JSON.stringify(env?.corpo) === JSON.stringify({ mes: "2026-12-01", renda: 3800, promessa_tipo: "percentual", promessa_valor: 20, conferido: true }) && env.prefer.includes("merge-duplicates"), env);
confere("depois de salvar, o aviso da cópia some", !(await texto()).includes("Copiamos seu plano"));

// ---- Gastos fixos ----
await pagina.type("#fixo-nome", "Internet");
await pagina.type("#fixo-valor", "99,90");
await clicar("#salvar-fixo");
await espera(800);
env = ultimo("fixos", "POST");
confere("adicionar fixo 'Internet' R$ 99,90", JSON.stringify(env?.corpo) === JSON.stringify({ nome: "Internet", valor: 99.9, ativo: true }), env);
await clicar('[data-fixo="f-aluguel"] [data-acao="pausar"]');
await espera(800);
env = ultimo("fixos", "PATCH");
confere("pausar Aluguel envia ativo = false", env?.busca.includes("id=eq.f-aluguel") && env.corpo.ativo === false && env.corpo.valor === 1200, env);
confere("Aluguel aparece pausado", await pagina.$eval('[data-fixo="f-aluguel"]', (e) => e.classList.contains("pausado")));
await clicar('[data-fixo="f-celular"] [data-acao="editar"]');
confere("editar preenche o formulário", (await pagina.$eval("#fixo-nome", (e) => e.value)) === "Celular" && (await pagina.$eval("#fixo-valor", (e) => e.value)) === "60,50" && (await pagina.$eval("#salvar-fixo", (e) => e.textContent)) === "Salvar alteração");
await pagina.$eval("#fixo-valor", (e) => { e.value = "70"; });
await clicar("#salvar-fixo");
await espera(800);
env = ultimo("fixos", "PATCH");
confere("salvar alteração do Celular (continua pausado)", env?.busca.includes("id=eq.f-celular") && env.corpo.valor === 70 && env.corpo.ativo === false, env);
await clicar('[data-fixo="f-celular"] [data-acao="apagar"]');
await espera(800);
confere("apagar fixo", ultimo("fixos", "DELETE")?.busca.includes("id=eq.f-celular") && !estado.fixos.some((f) => f.id === "f-celular"));
await foto("fixos");

// conta final: 3.800 − (internet 99,90) − 20% (760) − gastos (200 + 800 + 500) = 1.440,10
await ir("#/hoje");
c = await cartao();
confere("Hoje recalcula com plano e fixos novos: R$ 1.440,10, verde e sem aviso", c?.texto.includes("R$ 1.440,10") && c.classe.includes("cor-verde") && !c.texto.includes("Confira"), c);

// ---- Caixinha ----
await ir("#/dinheiro/caixinha");
confere("aba Caixinha sem caixinha ainda: formulário para criar, sem seletor", (await texto()).includes("Criar a caixinha de vocês") && await pagina.$eval(".seletor-quem", (e) => e.hidden));

// ---- sem plano nenhum ----
estado.planos = estado.planos.filter((p) => p.usuario_id !== EU);
await ir("#/hoje");
c = await cartao();
confere("sem nenhum plano: convida a preencher, sem cálculo", c?.texto.includes("Preencher meu plano") && !c.texto.includes("R$"), c);
await foto("sem-plano");

await pagina.setViewport({ width: 1280, height: 900 });
await ir("#/dinheiro");
await clicar("#mais-gasto");
await espera(300);
await foto("dialogo-pc");

console.log(erros.length ? "ERROS NO CONSOLE:\n" + erros.join("\n") : "sem erros no console");
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
await navegador.close();
servidor.close();
process.exitCode = falhas || erros.length ? 1 : 0;
