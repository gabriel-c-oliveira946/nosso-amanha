// Etapa 3 no Chrome headless com o Supabase simulado: "Dar um incentivo",
// aviso ao marcar hábito "Nosso", #/hoje/gasto, "Salvar e anotar outro",
// cartão "Lembretes" dos Ajustes e "Dia de guardar" do Meu plano.
// Relógio da página fixo: terça, 22/12/2026, 15h na Bahia.
import puppeteer from "puppeteer-core";
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import { proibirJanelasNativas, responderJanelas } from "./_janela.mjs";

const RAIZ = process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url));
const SAIDA = process.argv[3] ?? fileURLToPath(new URL("fotos/navegador-etapa3", import.meta.url));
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

const HOJE = "2026-12-22", ONTEM = "2026-12-21", INICIO = "2026-12-01T12:00:00Z";
const EU = "00000000-0000-0000-0000-00000000000a";
const ANA = "00000000-0000-0000-0000-00000000000b";
const todos = [0, 1, 2, 3, 4, 5, 6];
const part = (u, extra = {}) => ({ usuario_id: u, criado_em: INICIO, frequencia: "dias", vezes_semana: null, dias_semana: todos, horarios: [], lembrete: false, detalhe: null, ...extra });
const habito = (id, nome, tipo, dono, participantes) => ({ id, criado_em: INICIO, grupo_id: "g1", criado_por: dono, nome, tipo, ativo: true, participantes });

const estado = {
  perfil: { id: EU, nome: "Gabriel", fuso_horario: "America/Bahia", lembrete_gastos: false, lembrete_gastos_horario: "21:00:00", avisar_habito_nosso: true, dia_deposito: null },
  habitos: [
    habito("h-ler", "Ler", "compartilhado", EU, [part(EU), part(ANA)]),
    habito("h-academia", "Academia", "individual", EU, [part(EU, { horarios: ["07:00:00"], lembrete: true })]),
    habito("h-yoga", "Yoga", "individual", ANA, [part(ANA)]),
    habito("h-correr", "Correr", "individual", ANA, [part(ANA)]),
  ],
  registros: [{ habito_id: "h-yoga", usuario_id: ANA, data: HOJE }],
  incentivos: [{ habito_id: "h-correr", de_usuario: EU, para_usuario: ANA, data: HOJE }],
  gastos: [],
  envios: [],     // POST/PATCH/DELETE recebidos
  funcao: 0,      // chamadas a enviar-lembretes
  falharPerfil: false,
};
let seq = 1;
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
  if (rota.startsWith("/functions/v1/enviar-lembretes")) { estado.funcao++; return { notificacoes: 1, envios: 1 }; }
  if (rota === "/rest/v1/perfis") {
    if (metodo === "PATCH") {
      if (estado.falharPerfil) { estado.falharPerfil = false; return { __status: 500, message: "falha simulada" }; }
      Object.assign(estado.perfil, c);
      if (c.lembrete_gastos_horario) estado.perfil.lembrete_gastos_horario = c.lembrete_gastos_horario + ":00";
    }
    return umOuLista([{ ...estado.perfil }]);
  }
  if (rota === "/rest/v1/membros_grupo") {
    if (u.searchParams.get("usuario_id")) return umOuLista([{ grupo_id: "g1" }]);
    return [
      { usuario_id: EU, entrou_em: "2026-12-01", perfil: { nome: "Gabriel", fuso_horario: "America/Bahia" } },
      { usuario_id: ANA, entrou_em: "2026-12-02", perfil: { nome: "Ana", fuso_horario: "America/Bahia" } },
    ];
  }
  if (rota === "/rest/v1/grupos") return umOuLista([GRUPO]);
  if (rota === "/rest/v1/inscricoes_push" || rota === "/rest/v1/planos_mes" || rota === "/rest/v1/gastos_fixos" || rota === "/rest/v1/entradas" || rota === "/rest/v1/depositos" || rota === "/rest/v1/caixinhas") return umOuLista([]);
  if (rota === "/rest/v1/habitos") {
    const id = eq(u, "id");
    return umOuLista(estado.habitos.filter((h) => !id || h.id === id));
  }
  if (rota === "/rest/v1/habito_registros") {
    if (metodo === "GET") {
      // Como o Supabase: só os hábitos pedidos (habito_id=in.(...)) e desde a data (data=gte.).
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
  if (rota === "/rest/v1/incentivos") {
    if (metodo === "GET") return estado.incentivos.filter((i) => i.de_usuario === eq(u, "de_usuario"));
    if (estado.incentivos.some((i) => i.habito_id === c.habito_id && i.data === HOJE)) {
      return { __status: 409, code: "23505", message: 'duplicate key value violates unique constraint "incentivos_habito_id_de_usuario_data_key"' };
    }
    estado.incentivos.push({ ...c, de_usuario: EU, data: HOJE });
    return null;
  }
  if (rota === "/rest/v1/gastos") {
    if (metodo === "GET") return estado.gastos;
    if (metodo === "POST") { const g = { id: "g" + seq++, usuario_id: EU, criado_em: new Date().toISOString(), ...c }; estado.gastos.push(g); return null; }
  }
  if (rota === "/rest/v1/rpc/salvar_habito") {
    const h = habito("h-novo" + seq++, c.p_nome, c.p_tipo, EU, c.p_participantes.map((p) => part(p.usuario_id, p)));
    estado.habitos.push(h);
    return h.id;
  }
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
pagina.on("console", (m) => { if (m.type() === "error" && !m.text().includes("status of 409") && !m.text().includes("status of 500")) erros.push("console: " + m.text()); });
proibirJanelasNativas(pagina, erros);
await responderJanelas(pagina, estado);
await pagina.setRequestInterception(true);
pagina.on("request", (req) => {
  const url = req.url();
  if (!url.includes(".supabase.co")) return req.continue();
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*", "Access-Control-Expose-Headers": "*" };
  if (req.method() === "OPTIONS") return req.respond({ status: 200, headers: cors });
  const h = req.headers();
  const corpo = responder(url, req.method(), req.postData() ?? "", h["accept"] ?? "");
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
const visor = () => pagina.$eval("#visor", (e) => e.textContent);
async function teclar(teclas) { for (const t of teclas) await clicar(`#dialogo-gasto [data-tecla="${t}"]`); }
const linhaDoPar = (nome) => pagina.$$eval("#habitos-par li", (lis, nome) => {
  const li = lis.find((l) => l.querySelector(".habito-nome")?.textContent.includes(nome));
  return li ? { texto: li.innerText, botao: !!li.querySelector("[data-incentivo]"), enviado: !!li.querySelector(".incentivo-enviado") } : null;
}, nome);

await pagina.goto("http://localhost:8899/", { waitUntil: "networkidle0" });
await pagina.type("#email", "gabriel@teste");
await pagina.type("#senha", "Vq8#mLz2!pTe91");
await pagina.click("#enviar");
await espera(1300);

// ---- Dar um incentivo ----
let ler = await linhaDoPar("Ler"), yoga = await linhaDoPar("Yoga"), correr = await linhaDoPar("Correr");
confere("hábito pendente da Ana ('Ler') tem 'Dar um incentivo'", ler?.botao && !ler.enviado, ler);
confere("hábito feito ('Yoga') não tem botão", yoga && !yoga.botao && !yoga.enviado, yoga);
confere("incentivo já dado hoje ('Correr') aparece como 'Incentivo enviado 💛'", correr?.enviado && !correr.botao, correr);
await foto("hoje-incentivo");
await clicar('[data-incentivo="h-ler"]');
await espera(700);
let env = ultimo("/rest/v1/incentivos", "POST");
confere("tocar envia { habito_id, para_usuario } (sem data: o banco põe hoje)", JSON.stringify(env?.corpo) === JSON.stringify({ habito_id: "h-ler", para_usuario: ANA }), env);
confere("…e pede o envio na hora (enviar-lembretes)", estado.funcao === 1, estado.funcao);
ler = await linhaDoPar("Ler");
confere("botão vira 'Incentivo enviado 💛' e aparece o aviso", ler?.enviado && !ler.botao && (await aviso()).includes("Incentivo enviado para Ana 💛"), { ler, aviso: await aviso() });
await foto("incentivo-enviado");

// Repetido no mesmo dia (outro aparelho já tinha mandado): o banco recusa e a tela explica.
estado.incentivos = estado.incentivos.filter((i) => i.habito_id !== "h-ler");
await ir("#/habitos");
estado.incentivos.push({ habito_id: "h-ler", de_usuario: EU, para_usuario: ANA, data: ONTEM });
await ir("#/hoje");
ler = await linhaDoPar("Ler");
confere("incentivo de ontem não conta: hoje pode mandar de novo", ler?.botao, ler);
estado.incentivos.push({ habito_id: "h-ler", de_usuario: "outro-aparelho", para_usuario: ANA, data: HOJE });
await clicar('[data-incentivo="h-ler"]');
await espera(700);
ler = await linhaDoPar("Ler");
confere("se o banco disser que já foi hoje: 'Você já mandou um incentivo…' e mostra como enviado", ler?.enviado && (await aviso()).includes("já mandou um incentivo"), { ler, aviso: await aviso() });

// ---- Marcar hábito "Nosso" avisa o par na hora ----
const antes = estado.funcao;
await clicar('[data-marcar="h-academia"]');
await espera(600);
confere("marcar hábito 'Só meu' não chama enviar-lembretes", estado.funcao === antes, estado.funcao);
await clicar('[data-marcar="h-ler"]');
await espera(600);
confere("marcar hábito 'Nosso' chama enviar-lembretes (aviso para a Ana)", estado.funcao === antes + 1 && ultimo("/rest/v1/habito_registros", "POST")?.corpo.habito_id === "h-ler", estado.funcao);
await clicar('[data-marcar="h-ler"]');
await espera(600);
confere("desmarcar não chama", estado.funcao === antes + 1);

// ---- #/hoje/gasto (toque no lembrete de gastos) ----
await ir("#/hoje/gasto");
confere("#/hoje/gasto abre o '+ Gasto' e o endereço volta a ser #/hoje",
  (await pagina.$eval("#dialogo-gasto", (d) => d.open).catch(() => false)) && (await pagina.url()).endsWith("#/hoje"), await pagina.url());

// ---- Salvar e anotar outro ----
confere("gasto novo tem 'Salvar e anotar outro' ao lado de 'Salvar'", (await pagina.$$eval("#dialogo-gasto .linha-botoes button", (b) => b.map((x) => x.textContent))).join("|") === "Salvar e anotar outro|Salvar");
await clicar('#dialogo-gasto [data-quando="ontem"]');
await teclar(["1", "5", "0", "0"]);
await clicar('#dialogo-gasto [data-categoria="Mercado"]');
await pagina.type("#descricao-gasto", "Feira");
await clicar("#salvar-outro");
await espera(700);
env = ultimo("/rest/v1/gastos", "POST");
confere("salva o primeiro (R$ 15,00, Mercado, Feira, ontem)", JSON.stringify(env?.corpo) === JSON.stringify({ valor: 15, categoria: "Mercado", descricao: "Feira", data: ONTEM }), env);
const estadoDialogo = () => pagina.$eval("#dialogo-gasto", (d) => ({
  aberto: d.open, visor: d.querySelector("#visor").textContent, desc: d.querySelector("#descricao-gasto").value,
  cat: d.querySelector('[data-categoria][aria-pressed="true"]')?.dataset.categoria ?? null,
  quando: d.querySelector('[data-quando][aria-pressed="true"]')?.dataset.quando, msg: d.querySelector("#msg-gasto").textContent,
})).catch(() => null);
let dlg = await estadoDialogo();
confere("janela continua aberta, valor zerado, descrição e categoria limpas, data 'Ontem' mantida",
  dlg?.aberto && dlg.visor === "R$ 0,00" && dlg.desc === "" && dlg.cat === null && dlg.quando === "ontem", dlg);
confere("mensagem 'Anotado: R$ 15,00 ✓ Pode digitar o próximo.'", dlg?.msg === "Anotado: R$ 15,00 ✓ Pode digitar o próximo.", dlg);
await foto("anotar-outro");
await teclar(["8", "9", "0"]);
dlg = await estadoDialogo();
confere("digitar o próximo apaga a mensagem", dlg?.msg === "" && dlg.visor === "R$ 8,90", dlg);
await clicar("#salvar-outro");
await espera(700);
dlg = await estadoDialogo();
confere("segundo: '(2 até agora)', ainda ontem", dlg?.msg.includes("(2 até agora)") && ultimo("/rest/v1/gastos", "POST")?.corpo.data === ONTEM, dlg);
await clicar("#salvar-outro");
await espera(200);
confere("valor zero não salva", (await estadoDialogo())?.msg === "Digite o valor do gasto." && estado.gastos.length === 2);
await teclar(["3", "0", "0"]);
await clicar("#salvar-gasto");
await espera(700);
confere("'Salvar' salva o terceiro e fecha", !(await pagina.$("#dialogo-gasto")) && estado.gastos.length === 3 && (await aviso()).includes("Anotado: R$ 3,00"));
await ir("#/dinheiro");
await clicar(`[data-gasto="${estado.gastos[0].id}"]`);
await espera(300);
confere("editar gasto não tem 'Salvar e anotar outro'", !(await pagina.$("#salvar-outro")) && !!(await pagina.$("#apagar-gasto")));
await clicar("#cancelar-gasto");

// ---- Ajustes: Lembretes ----
await ir("#/ajustes");
let t = await texto();
confere("cartão 'Lembretes' com o lembrete de gastos e o aviso de hábito Nosso", t.includes("Lembretes") && t.includes("“Anotou seus gastos de hoje?”") && t.includes("Avisar quando Ana concluir um hábito “Nosso”"), t);
confere("sem notificações ativas neste aparelho: avisa para ativar", await pagina.$eval("#lembretes-sem-push", (e) => !e.hidden));
confere("gastos desligado por padrão, horário escondido; aviso Nosso ligado",
  !(await pagina.$eval("#lembrete-gastos", (e) => e.checked)) && await pagina.$eval("#bloco-horario-gastos", (e) => e.hidden) && await pagina.$eval("#avisar-nosso", (e) => e.checked));
await clicar("#lembrete-gastos");
await espera(600);
env = ultimo("/rest/v1/perfis", "PATCH");
confere("ligar salva sozinho: lembrete_gastos e horário 21:00", JSON.stringify(env?.corpo) === JSON.stringify({ lembrete_gastos: true, lembrete_gastos_horario: "21:00" }) && env.busca.includes(`id=eq.${EU}`), env);
confere("mostra o horário e 'Ligado: todo dia às 21:00…'", !(await pagina.$eval("#bloco-horario-gastos", (e) => e.hidden)) && (await pagina.$eval("#msg-lembretes", (e) => e.textContent)).startsWith("Ligado: todo dia às 21:00"));
await pagina.$eval("#horario-gastos", (e) => { e.value = "20:30"; e.dispatchEvent(new Event("change")); });
await espera(600);
confere("mudar o horário salva 20:30", JSON.stringify(ultimo("/rest/v1/perfis", "PATCH")?.corpo) === JSON.stringify({ lembrete_gastos_horario: "20:30" }));
await foto("ajustes-lembretes");
estado.falharPerfil = true;
await clicar("#avisar-nosso");
await espera(600);
confere("se o servidor falhar, o interruptor volta e mostra o erro", await pagina.$eval("#avisar-nosso", (e) => e.checked) && (await pagina.$eval("#msg-lembretes", (e) => e.className)).includes("erro"));
await clicar("#avisar-nosso");
await espera(600);
confere("desligar o aviso de hábito Nosso", JSON.stringify(ultimo("/rest/v1/perfis", "PATCH")?.corpo) === JSON.stringify({ avisar_habito_nosso: false }) && estado.perfil.avisar_habito_nosso === false);
await ir("#/hoje");
await ir("#/ajustes");
confere("ao voltar, as escolhas continuam (20:30 ligado, aviso Nosso desligado)",
  (await pagina.$eval("#lembrete-gastos", (e) => e.checked)) && (await pagina.$eval("#horario-gastos", (e) => e.value)) === "20:30" && !(await pagina.$eval("#avisar-nosso", (e) => e.checked)));

// ---- Meu plano: Dia de guardar ----
await ir("#/dinheiro/plano");
t = await texto();
confere("Meu plano tem 'Dia de guardar' (sem lembrete por padrão)", t.includes("Dia de guardar") && (await pagina.$eval("#dia-deposito", (e) => e.value)) === "", t);
await pagina.select("#dia-deposito", "25");
await espera(600);
confere("escolher dia 25 salva sozinho", JSON.stringify(ultimo("/rest/v1/perfis", "PATCH")?.corpo) === JSON.stringify({ dia_deposito: 25 }) && (await pagina.$eval("#msg-deposito", (e) => e.textContent)).includes("todo dia 25"));
await foto("dia-de-guardar");
await pagina.select("#dia-deposito", "");
await espera(600);
confere("'Não quero lembrete' salva null", JSON.stringify(ultimo("/rest/v1/perfis", "PATCH")?.corpo) === JSON.stringify({ dia_deposito: null }));

// ---- Formulário do hábito: lembrete sem "numa próxima atualização" ----
await ir("#/habitos/h-academia/editar");
t = await texto();
confere("texto do lembrete no hábito já não fala em 'próxima atualização'", t.includes("O lembrete toca no horário, só se ainda não tiver feito.") && !t.includes("próxima atualização"), t);

// ---- Criar hábito "Nosso" avisa a Ana na hora ----
const antesNosso = estado.funcao;
await ir("#/habitos/novo/zero");
await pagina.type("#nome-habito", "Meditar");
await pagina.click("label.opcao-tipo:nth-child(2)");
await espera(150);
await clicar("#salvar-habito");
await espera(800);
confere("criar hábito 'Nosso' chama enviar-lembretes", estado.funcao === antesNosso + 1, estado.funcao - antesNosso);
await ir("#/habitos/novo/zero");
await pagina.type("#nome-habito", "Alongar");
await clicar("#salvar-habito");
await espera(800);
confere("criar hábito 'Só meu' não chama", estado.funcao === antesNosso + 1);

// ---- Incentivo na lista de Hábitos (coração) e no detalhe ----
estado.incentivos = [];
estado.registros = [{ habito_id: "h-yoga", usuario_id: ANA, data: HOJE }, { habito_id: "h-natacao", usuario_id: ANA, data: ONTEM }, { habito_id: "h-pilates", usuario_id: ANA, data: ONTEM }];
estado.habitos.push(
  habito("h-natacao", "Natação", "individual", ANA, [part(ANA, { frequencia: "semana", vezes_semana: 1, dias_semana: [] })]), // meta da semana já batida
  habito("h-pilates", "Pilates", "individual", ANA, [part(ANA, { frequencia: "semana", vezes_semana: 3, dias_semana: [] })]), // 1 de 3
);
const postsIncentivo = () => estado.envios.filter((e) => e.rota === "/rest/v1/incentivos" && e.metodo === "POST").length;
const coracoes = () => pagina.$$eval(".lista-habitos li", (lis) => Object.fromEntries(lis.map((li) => [
  li.querySelector(".habito-nome").textContent.trim().split(" ")[0],
  li.querySelector("button.coracao") ? "botao" : li.querySelector(".coracao.enviado") ? "enviado" : "-",
])));
await ir("#/hoje");
await ir("#/habitos");
let c = await coracoes();
confere("lista: coração nos pendentes da Ana (Ler e Meditar, que são Nossos; Correr; Pilates, 1 de 3)", c.Ler === "botao" && c.Meditar === "botao" && c.Correr === "botao" && c.Pilates === "botao", c);
confere("lista: sem coração no feito (Yoga), na meta batida (Natação) e nos só meus (Academia, Alongar)", c.Yoga === "-" && c["Natação"] === "-" && c.Academia === "-" && c.Alongar === "-", c);
await foto("lista-coracoes");
await ir("#/hoje"); await ir("#/habitos"); await ir("#/dinheiro"); await ir("#/habitos"); // volta à lista várias vezes
let antesPost = postsIncentivo();
await clicar('.lista-habitos button.coracao[data-incentivo="h-ler"]');
await espera(700);
confere("tocar no coração envia um incentivo só (mesmo depois de voltar à lista várias vezes)", postsIncentivo() === antesPost + 1, postsIncentivo() - antesPost);
confere("…para a Ana, no hábito certo", JSON.stringify(ultimo("/rest/v1/incentivos", "POST")?.corpo) === JSON.stringify({ habito_id: "h-ler", para_usuario: ANA }));
c = await coracoes();
confere("coração fica cheio ('Incentivo enviado') e aparece o aviso", c.Ler === "enviado" && (await aviso()).includes("Incentivo enviado para Ana 💛"), c);
confere("tocar no coração não abre o hábito", (await pagina.url()).endsWith("#/habitos"));
await foto("lista-coracao-enviado");
await ir("#/hoje");
await ir("#/habitos");
confere("ao voltar, 'Ler' continua como enviado", (await coracoes()).Ler === "enviado");

// Detalhe
await ir("#/habitos/h-pilates");
let topo = await pagina.$eval("#incentivo", (e) => ({ texto: e.innerText, antesDoMes: !!(e.compareDocumentPosition(document.querySelector("nav.mes")) & Node.DOCUMENT_POSITION_FOLLOWING) })).catch(() => null);
confere("detalhe de 'Pilates' (Ana, 1 de 3): 'Ana ainda não fez hoje.' + 'Dar um incentivo', acima do calendário", topo?.texto.includes("Ana ainda não fez hoje.") && topo.texto.includes("Dar um incentivo") && topo.antesDoMes, topo);
await foto("detalhe-incentivo");
antesPost = postsIncentivo();
await clicar("#incentivo [data-incentivo]");
await espera(700);
confere("tocar envia e vira 'Incentivo enviado 💛'", postsIncentivo() === antesPost + 1 && (await pagina.$eval("#incentivo", (e) => e.innerText)).includes("Incentivo enviado 💛"));
await ir("#/habitos/h-ler");
confere("detalhe de 'Ler' (Nosso), já incentivado hoje: mostra 'Incentivo enviado 💛'", (await pagina.$eval("#incentivo", (e) => e.innerText).catch(() => "")).includes("Incentivo enviado 💛"));
for (const [id, nome] of [["h-yoga", "feito hoje"], ["h-natacao", "meta da semana batida"], ["h-academia", "hábito só meu"]]) {
  await ir("#/habitos/" + id);
  confere(`detalhe sem incentivo: ${nome}`, !(await pagina.$("#incentivo")) && (await texto()).length > 0);
}

console.log(erros.length ? "ERROS NO CONSOLE:\n" + erros.join("\n") : "sem erros no console");
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
await navegador.close();
servidor.close();
process.exitCode = falhas || erros.length ? 1 : 0;
