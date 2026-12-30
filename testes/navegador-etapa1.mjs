// Percorre o app no Chrome headless com o Supabase simulado.
import puppeteer from "puppeteer-core";
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import { proibirJanelasNativas, responderJanelas } from "./_janela.mjs";

const RAIZ = process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url));
const SAIDA = process.argv[3] ?? fileURLToPath(new URL("fotos/navegador-etapa1", import.meta.url));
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

// ---- Supabase falso ----
const EU = "00000000-0000-0000-0000-00000000000a";
const estado = { nome: "", fuso: "America/Bahia", grupo: null, chamadas: [] };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = `${b64({ alg: "HS256" })}.${b64({ sub: EU, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.x`;
const usuario = { id: EU, email: "gabriel@teste", aud: "authenticated", role: "authenticated", identities: [{}] };

function responderSupabase(url, metodo, corpo, aceita) {
  const u = new URL(url);
  const rota = u.pathname;
  estado.chamadas.push(`${metodo} ${rota}`);
  const objeto = aceita.includes("vnd.pgrst.object");
  if (rota === "/auth/v1/token") return { access_token: jwt, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: "r", user: usuario };
  if (rota === "/auth/v1/logout") return null;
  if (rota === "/auth/v1/user") return usuario;
  if (rota === "/rest/v1/perfis") {
    if (metodo === "PATCH") { const c = JSON.parse(corpo); estado.nome = c.nome; estado.fuso = c.fuso_horario; }
    const p = { id: EU, nome: estado.nome, fuso_horario: estado.fuso };
    return objeto ? p : [p];
  }
  if (rota === "/rest/v1/rpc/criar_grupo") {
    estado.grupo = { id: "g1", nome: JSON.parse(corpo).p_nome || "Nosso espaço", codigo_convite: "K7QM2X", criado_por: EU };
    return estado.grupo;
  }
  if (rota === "/rest/v1/membros_grupo") {
    if (!estado.grupo) return [];
    if (u.searchParams.get("usuario_id")) return [{ grupo_id: "g1" }];
    return [{ usuario_id: EU, entrou_em: "2026-12-18", perfil: { nome: estado.nome } }];
  }
  if (rota === "/rest/v1/grupos") return objeto ? estado.grupo : [estado.grupo];
  if (rota === "/rest/v1/inscricoes_push") return [];
  if (rota === "/rest/v1/caixinhas") return objeto ? null : [];
  return { erro: "rota não simulada " + rota };
}

const navegador = await puppeteer.launch({
  executablePath: process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
  args: ["--no-first-run"],
});
const pagina = await navegador.newPage();
await pagina.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const erros = [];
pagina.on("pageerror", (e) => erros.push("pageerror: " + e.message));
proibirJanelasNativas(pagina, erros);
await responderJanelas(pagina, estado);
pagina.on("console", (m) => { if (m.type() === "error") erros.push("console: " + m.text()); });

await pagina.setRequestInterception(true);
pagina.on("request", (req) => {
  const url = req.url();
  if (!url.includes(".supabase.co")) return req.continue();
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*", "Access-Control-Expose-Headers": "*" };
  if (req.method() === "OPTIONS") return req.respond({ status: 200, headers: cors });
  const corpo = responderSupabase(url, req.method(), req.postData() ?? "", req.headers()["accept"] ?? "");
  req.respond({ status: corpo === null ? 204 : 200, headers: { ...cors, "Content-Type": "application/json" }, body: corpo === null ? "" : JSON.stringify(corpo) });
});

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const texto = () => pagina.$eval("#tela", (e) => e.innerText);
let n = 0;
async function foto(nome) { await espera(250); await pagina.screenshot({ path: `${SAIDA}/${String(++n).padStart(2, "0")}-${nome}.png`, fullPage: true }); }
let falhas = 0;
function confere(nome, cond) { if (!cond) falhas++; console.log((cond ? "ok   " : "FALHA") + " " + nome); }

await pagina.goto("http://localhost:8899/", { waitUntil: "networkidle0" });
confere("título vem do config.js", (await pagina.title()) === "Nosso Amanhã");
confere("abre na tela Entrar, sem navegação", (await texto()).includes("Criar conta") && await pagina.$eval("#navegacao", (e) => e.hidden));
confere("modo Entrar não mostra o campo de nome", await pagina.$eval("#campo-nome", (e) => getComputedStyle(e).display === "none"));
await pagina.click("#aba-criar");
confere("modo Criar conta mostra o campo de nome", await pagina.$eval("#campo-nome", (e) => getComputedStyle(e).display !== "none"));
await pagina.click("#aba-entrar");
await foto("entrar");

await pagina.type("#email", "gabriel@teste");
await pagina.type("#senha", "Vq8#mLz2!pTe91");
await pagina.click("#enviar");
await espera(600);
confere("conta sem nome pede o nome", (await texto()).includes("Como você quer ser chamado"));
await pagina.type("#nome", "Gabriel");
await pagina.click("#salvar");
await espera(600);
confere("depois do nome, tela Criar espaço / Entrar com código", (await texto()).includes("Entrar com código"));
await pagina.type("#codigo", "k7q-m2");
{ const v = await pagina.$eval("#codigo", (e) => e.value); confere("campo do código vira maiúsculo e tira símbolos (" + v + ")", v === "K7QM2"); }
await foto("espaco");
await pagina.type("#nome-espaco", "Gabriel e Ana");
await pagina.click("#criar");
await espera(600);
confere("mostra o código criado", (await texto()).includes("K7QM2X")); if (!(await texto()).includes("K7QM2X")) { console.log("TELA:", await texto()); console.log("CHAMADAS:", estado.chamadas.slice(-6)); console.log(erros); process.exit(1); }
await foto("codigo-criado");
await pagina.click("#continuar");
await espera(600);
confere("vai para Hoje com a navegação", (await pagina.url()).endsWith("#/hoje") && !(await pagina.$eval("#navegacao", (e) => e.hidden)));
confere("Hoje saúda pelo nome e mostra o código para o par", (await texto()).includes("Gabriel!") && (await texto()).includes("K7QM2X"));
confere("data no formato 'Sexta-feira, 18/12'", /^[A-ZÁÉÍÓÚ][a-zçáéíóú]+(-feira)?, \d{2}\/\d{2}$/.test(await pagina.$eval(".topo .suave", (e) => e.textContent)));
await foto("hoje");

await pagina.click('a[data-rota="dinheiro"]');
await espera(400);
confere("navega para Dinheiro com 3 abas", (await pagina.$$("[data-aba]")).length === 3);
await pagina.click('[data-aba="caixinha"]');
await espera(400);
confere("aba Caixinha abre (sem caixinha ainda: formulário para criar)", (await texto()).includes("Criar a caixinha de vocês"));
await pagina.click('a[data-rota="habitos"]');
await espera(400);
confere("navega para Hábitos", (await texto()).includes("Hábitos"));

await pagina.click('a[data-rota="ajustes"]');
await espera(800);
const aj = await texto();
confere("Ajustes: nome, fuso Bahia, notificações, ajuda, convite, sair",
  aj.includes("Fuso horário") && (await pagina.$eval("#fuso", (e) => e.value)) === "America/Bahia" &&
  aj.includes("Enviar teste") && aj.includes("Não está recebendo") && aj.includes("K7QM2X") && aj.includes("Sair da conta"));
confere("Enviar teste desligado sem aparelhos", await pagina.$eval("#testar", (e) => e.disabled));
await pagina.select("#fuso", "America/Manaus");
await pagina.click("#salvar-perfil");
await espera(500);
confere("salva o fuso", estado.fuso === "America/Manaus" && (await texto()).includes("Salvo!"));
await pagina.$eval("#ajuda", (e) => { e.open = true; e.querySelectorAll("details").forEach((d) => (d.open = true)); });
await foto("ajustes");
await pagina.$eval("#dialogo-bateria", (d) => d.showModal());
await foto("dialogo-bateria");
await pagina.$eval("#dialogo-bateria", (d) => d.close());

const swAtivo = await pagina.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.active);
confere("service worker registrado e ativo", swAtivo);
const manifesto = await pagina.evaluate(async () => (await fetch("manifest.json")).json());
confere("manifest com ícones 192/512/maskable", manifesto.icons.length === 3);

await pagina.reload({ waitUntil: "networkidle0" });
await espera(500);
confere("recarregar mantém o login e a tela", (await pagina.url()).endsWith("#/ajustes") && (await texto()).includes("Ajustes"));

await pagina.click("#sair");
await espera(800);
confere("sair volta para Entrar e esconde a navegação", (await texto()).includes("Criar conta") && await pagina.$eval("#navegacao", (e) => e.hidden));

await pagina.goto("http://localhost:8899/#/inexistente", { waitUntil: "networkidle0" });
confere("sem login, rota qualquer cai em Entrar", (await texto()).includes("Criar conta"));

console.log(erros.length ? "\nERROS NO NAVEGADOR:\n" + erros.join("\n") : "\nNenhum erro no console.");
await navegador.close();
servidor.close();
process.exitCode = falhas || erros.length ? 1 : 0;
