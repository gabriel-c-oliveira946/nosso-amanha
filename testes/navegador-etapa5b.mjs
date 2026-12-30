// Etapa 5b no Chrome headless com o Supabase simulado: jornada da meta,
// marcos com mensagem secreta (criar, editar, apagar, ler), a comemoração do
// marco atingido, fases que continuam atingidas depois de uma retirada e o
// resumo da caixinha na tela Hoje (barra e próximo marco).
// O simulado imita o banco: ver_marcos esconde a mensagem do parceiro até o
// marco ser atingido, e o movimento que chega ao valor marca o marco.
// Relógio da página fixo: quarta, 10/02/2027, 12h na Bahia.
import puppeteer from "puppeteer-core";
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import { proibirJanelasNativas, responderJanelas } from "./_janela.mjs";

const RAIZ = process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url));
const SAIDA = process.argv[3] ?? fileURLToPath(new URL("fotos/navegador-etapa5b", import.meta.url));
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
  marcos: [
    { id: "mk1", caixinha_id: "cx1", valor: 10000, escrito_por: ANA, atingido_em: "2027-01-05T15:00:00Z", mensagem: "Lembra da planilha? Chegamos nos 10 mil! 💛", criado_em: CRIADO },
    { id: "mk2", caixinha_id: "cx1", valor: 15000, escrito_por: ANA, atingido_em: null, mensagem: "SEGREDO DA ANA: viagem para a praia!", criado_em: CRIADO },
    { id: "mk3", caixinha_id: "cx1", valor: 20000, escrito_por: EU, atingido_em: null, mensagem: "Metade do caminho!", criado_em: CRIADO },
  ],
};
// Igual ao banco: o marco é atingido quando a caixinha chega ao valor, e nunca "desatinge".
const saldoSimulado = () => estado.depositos.reduce((s, d) => s + (d.tipo === "retirada" ? -1 : 1) * d.valor, 0);
const atingirMarcos = () => {
  const s = saldoSimulado();
  for (const m of estado.marcos) if (!m.atingido_em && m.valor <= s) m.atingido_em = "2027-02-10T15:00:00Z";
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
  if (rota === "/rest/v1/rpc/ver_marcos") {
    // A mensagem do parceiro só vem depois do marco atingido (como o banco).
    return estado.marcos.filter((m) => m.caixinha_id === c.p_caixinha).sort((a, b) => a.valor - b.valor)
      .map(({ caixinha_id, ...m }) => ({ ...m, mensagem: m.escrito_por === EU || m.atingido_em ? m.mensagem : null }));
  }
  if (rota === "/rest/v1/rpc/apagar_marco") {
    // Como a função do banco: só quem escreveu apaga (atingido ou não), e o motivo vem no erro.
    if (estado.erroApagar) return { __status: 500, message: estado.erroApagar };
    const m = estado.marcos.find((x) => x.id === c.p_marco);
    if (!m) return { __status: 400, code: "P0001", message: "marco_nao_encontrado" };
    if (m.escrito_por !== EU) return { __status: 400, code: "P0001", message: "marco_de_outra_pessoa" };
    estado.marcos = estado.marcos.filter((x) => x !== m);
    return null;
  }
  if (rota === "/rest/v1/marcos") {
    if (metodo === "DELETE") return { __status: 403, message: "permission denied for table marcos" };
    if (metodo === "GET") return { __status: 403, message: "permission denied for table marcos" };
    if (metodo === "POST") { estado.marcos.push({ id: "mk" + seq++, escrito_por: EU, atingido_em: null, criado_em: CRIADO, ...c }); return null; }
    const id = eq(u, "id");
    // Como o banco: editar só o meu e não atingido; apagar o meu, atingido ou não.
    const m = estado.marcos.find((x) => x.id === id && x.escrito_por === EU && !x.atingido_em);
    if (!m) return [];
    if (metodo === "PATCH") Object.assign(m, c);
    return [{ id }];
  }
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
    if (nome === "depositos") atingirMarcos();
    return null;
  }
  const id = eq(u, "id");
  if (metodo === "PATCH") Object.assign(lista.find((x) => x.id === id), c);
  if (metodo === "DELETE") estado[nome] = lista.filter((x) => x.id !== id);
  if (nome === "depositos") atingirMarcos();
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


const posicaoCasal = () => pagina.$eval("#casal", (e) => ({ left: parseFloat(e.style.left), top: parseFloat(e.style.top) }));
const pontoEsperado = (fracao) => pagina.evaluate(async (f) => {
  const j = await import("./js/jornada-calculo.js");
  const p = j.pontoNaJornada(f);
  return { left: (100 * p.x) / j.LARGURA, top: (100 * p.y) / j.ALTURA };
}, fracao);
const perto = (a, b) => Math.abs(a.left - b.left) < 0.1 && Math.abs(a.top - b.top) < 0.1;
// Cada fase do caminho é um valor (marcos do mesmo valor ficam juntos): data-fase em centavos.
const sel = (id) => {
  const m = estado.marcos.find((x) => x.id === id);
  return m ? `.fase[data-fase="${Math.round(m.valor * 100)}"]` : ".fase[data-fase='nenhuma']";
};
const fase = (id) => pagina.$eval(sel(id), (e) => e.className).catch(() => "");
const dialogoMarco = () => pagina.$eval("#dialogo-marco", (e) => (e.open ? e.innerText : "")).catch(() => "");
const fecharDialogoMarco = async () => { await clicar("#fechar-marco"); await espera(200); };
// Foto só do cartão (a barra de navegação fixa cobre o meio na foto da página inteira).
async function fotoDe(sel, nome) { await espera(300); await (await pagina.$(sel)).screenshot({ path: `${SAIDA}/${String(++n).padStart(2, "0")}-${nome}.png` }); }
const textoDaPagina = () => pagina.evaluate(() => document.body.innerText);

// ======== Hoje: resumo da caixinha ========
let bloco = await doBloco("resumo-caixinha");
confere("Hoje: 'Juntos guardamos R$ 11.770,00', barra e 39% de R$ 30.000,00",
  bloco.includes("Juntos guardamos R$ 11.770,00") && bloco.includes("39% de R$ 30.000,00") && !!(await pagina.$("#resumo-caixinha .barra-meta")), bloco);
confere("Hoje: próximo marco R$ 15.000,00, faltam R$ 3.230,00, e a Ana deixou uma mensagem secreta lá",
  bloco.includes("Próximo marco: R$ 15.000,00 · faltam R$ 3.230,00") && bloco.includes("Ana deixou uma mensagem secreta lá"), bloco);
confere("Hoje: marco de R$ 10.000 atingido e ainda não visto: aviso e botão 'Ler a mensagem'",
  bloco.includes("Vocês chegaram a R$ 10.000,00!") && bloco.includes("Ana deixou uma mensagem para você.") && bloco.includes("Ler a mensagem"), bloco);
confere("Hoje não mostra o texto de nenhuma mensagem", !(await textoDaPagina()).includes("Lembra da planilha") && !(await textoDaPagina()).includes("SEGREDO"));
await foto("hoje");

// ======== Caixinha: comemoração do marco atingido ========
await clicar("#resumo-caixinha a.botao");
await espera(1000);
let d = await dialogoMarco();
confere("ao abrir a caixinha: comemoração 'Vocês chegaram a R$ 10.000,00! 🎉' com a mensagem da Ana",
  d.includes("Vocês chegaram a R$ 10.000,00!") && d.includes("Ana deixou uma mensagem para você") && d.includes("Lembra da planilha? Chegamos nos 10 mil! 💛"), d);
await foto("comemoracao");
await fecharDialogoMarco();
confere("o segredo do marco de R$ 15.000 nunca chega à página", !(await pagina.content()).includes("SEGREDO"));
confere("o app nunca lê a tabela marcos direto (só pela função ver_marcos)", !estado.envios.some((e) => e.rota === "/rest/v1/marcos" && e.metodo === "GET"));

// ======== Jornada ========
bloco = await doBloco("jornada");
confere("jornada: título e próximo marco", bloco.includes("Jornada da meta") && bloco.includes("Próximo marco: R$ 15.000,00 · faltam R$ 3.230,00"), bloco);
confere("fases: R$ 10 mil atingida (colorida), R$ 15 mil e R$ 20 mil em cinza, com o valor",
  (await fase("mk1")).includes("atingida") && (await fase("mk2")).includes("proxima") && (await fase("mk3")).includes("proxima") &&
  bloco.includes("R$ 10 mil") && bloco.includes("R$ 15 mil") && bloco.includes("R$ 20 mil"), bloco);
confere("bandeira da meta (R$ 30 mil) no fim do caminho e o começo em R$ 0", bloco.includes("R$ 30 mil") && bloco.includes("R$ 0"));
await espera(1600); // a animação do casal andando
confere("o casal fica no valor atual (11.770 de 30.000 no caminho)", perto(await posicaoCasal(), await pontoEsperado(11770 / 30000)), [await posicaoCasal(), await pontoEsperado(11770 / 30000)]);
confere("a parte feita da trilha vai até o valor atual", (await pagina.$eval(".trilha-feita", (e) => e.getAttribute("stroke-dasharray"))) === `${(11770 / 30000 * 1000).toFixed(1)} 1000`);
await fotoDe("#jornada", "jornada");

await clicar(sel("mk1"));
bloco = await doBloco("fase-aberta");
confere("tocar na fase atingida: a mensagem da Ana, com a data", bloco.includes("R$ 10.000,00") && bloco.includes("atingido em 05/01/2027") &&
  bloco.includes("Mensagem de Ana:") && bloco.includes("Lembra da planilha? Chegamos nos 10 mil! 💛"), bloco);
await clicar(sel("mk2"));
bloco = await doBloco("fase-aberta");
confere("tocar na fase da Ana ainda não atingida: só o cadeado e quanto falta, sem a mensagem e sem editar",
  bloco.includes("Ana deixou uma mensagem secreta aqui. Ela abre quando a caixinha chegar a R$ 15.000,00 (faltam R$ 3.230,00).") &&
  !(await pagina.$(".editar-marco")) && !(await pagina.$(".apagar-marco")), bloco);
await fotoDe("#jornada", "fase-secreta");
await clicar(sel("mk3"));
bloco = await doBloco("fase-aberta");
confere("tocar no meu marco: vejo a minha mensagem, com Editar e Apagar", bloco.includes("Sua mensagem para Ana:") && bloco.includes("Metade do caminho!") &&
  !!(await pagina.$(".editar-marco")) && !!(await pagina.$(".apagar-marco")), bloco);

// ======== Editar o meu marco ========
await clicar(".editar-marco");
await espera(200);
confere("Editar abre o formulário com o valor e a mensagem", (await pagina.$eval("#marco-valor", (e) => e.value)) === "20.000,00" &&
  (await pagina.$eval("#marco-mensagem", (e) => e.value)) === "Metade do caminho!");
await pagina.$eval("#marco-valor", (e) => { e.value = ""; });
await pagina.type("#marco-valor", "21000");
await pagina.$eval("#marco-mensagem", (e) => { e.value = ""; });
await pagina.type("#marco-mensagem", "Mais da metade! 🎉");
await clicar("#marco-salvar");
await espera(1000);
let env = ultimo("/rest/v1/marcos", "PATCH");
confere("PATCH: só valor e mensagem, no marco certo, pedindo o id de volta (para saber se mudou)",
  JSON.stringify(env?.corpo) === JSON.stringify({ valor: 21000, mensagem: "Mais da metade! 🎉" }) && env.busca.includes("id=eq.mk3") && env.busca.includes("select=id"), env);
confere("aviso 'Marco atualizado ✓' e a fase agora é R$ 21 mil", (await aviso()).includes("Marco atualizado") && (await doBloco("jornada")).includes("R$ 21 mil"));

// ======== Criar marco ========
await clicar("#criar-marco");
await espera(200);
confere("'+ Criar marco' abre o formulário 'Novo marco' para a Ana", (await doBloco("form-marco")).includes("Novo marco") && (await doBloco("form-marco")).includes("Mensagem secreta para Ana"));
const tentar = async (valor, mensagem) => {
  await pagina.$eval("#marco-valor", (e) => { e.value = ""; });
  await pagina.$eval("#marco-mensagem", (e) => { e.value = ""; });
  if (valor) await pagina.type("#marco-valor", valor);
  if (mensagem) await pagina.type("#marco-mensagem", mensagem);
  await clicar("#marco-salvar");
  await espera(150);
  return pagina.$eval("#msg-marco", (e) => e.textContent).catch(() => "");
};
const postsAntes = quantos("/rest/v1/marcos", "POST");
confere("valor que a caixinha já tem: explica", (await tentar("5000", "oi")) === "A caixinha já tem R$ 11.770,00. Escolha um valor maior.");
confere("acima da meta: explica", (await tentar("40000", "oi")) === "O marco precisa ser no máximo a meta total (R$ 30.000,00).");
confere("sem mensagem: pede a mensagem", (await tentar("25000", "")) === "Escreva a mensagem secreta.");
confere("…e nada foi enviado", quantos("/rest/v1/marcos", "POST") === postsAntes);
await tentar("25000", "Quase lá, meu amor!\nFalta pouco.");
await espera(900);
env = ultimo("/rest/v1/marcos", "POST");
confere("POST: caixinha, valor e mensagem (sem 'escrito_por': vem do login) e sem ler nada de volta",
  JSON.stringify(env?.corpo) === JSON.stringify({ caixinha_id: "cx1", valor: 25000, mensagem: "Quase lá, meu amor!\nFalta pouco." }) && !env.busca.includes("select"), env);
const novo = estado.marcos.find((m) => m.valor === 25000);
confere("aviso e a fase nova de R$ 25 mil no caminho", (await aviso()).includes("Marco criado") && (await fase(novo.id)).includes("proxima"));
await fotoDe("#jornada", "marco-criado");

// ======== Apagar o meu marco ========
const selNovo = sel(novo.id);
await clicar(selNovo);
// A janela do próprio app (não a do navegador): título, texto, "Cancelar" e "Apagar" em vermelho.
estado.manual = true;
await clicar(".apagar-marco");
await espera(300);
const janela = await pagina.$eval("#dialogo-confirmar", (d) => ({
  aberta: d.open, titulo: d.querySelector("h2").textContent, texto: d.querySelector(".confirmar-texto")?.textContent,
  botoes: [...d.querySelectorAll("button")].map((b) => b.textContent),
  vermelho: getComputedStyle(d.querySelector("#confirmar-ok")).backgroundColor,
  foco: document.activeElement?.id,
})).catch(() => null);
confere("Apagar abre a janela do app: título, texto, 'Cancelar' e 'Apagar' em vermelho (foco em Cancelar)",
  janela?.aberta && janela.titulo === "Apagar o marco de R$ 25.000,00?" && janela.texto === "A sua mensagem secreta vai junto." &&
  JSON.stringify(janela.botoes) === '["Cancelar","Apagar"]' && janela.vermelho === "rgb(179, 38, 30)" && janela.foco === "confirmar-cancelar", janela);
await pagina.screenshot({ path: `${SAIDA}/${String(++n).padStart(2, "0")}-janela-apagar.png` }); // a janela fica fixa no meio da tela
await clicar("#confirmar-cancelar");
await espera(300);
confere("Cancelar fecha a janela e não apaga", !(await pagina.$("#dialogo-confirmar")) && !ultimo("/rest/v1/rpc/apagar_marco") && !!(await pagina.$(selNovo)));
await clicar(".apagar-marco");
await espera(300);
await pagina.keyboard.press("Escape");
await espera(300);
confere("Esc também cancela", !(await pagina.$("#dialogo-confirmar")) && !ultimo("/rest/v1/rpc/apagar_marco") && !!(await pagina.$(selNovo)));
estado.manual = false;
await clicar(".apagar-marco");
await espera(900);
confere("Apagar (com a janela do app) chama apagar_marco", estado.confirmacoes.at(-1)?.titulo === "Apagar o marco de R$ 25.000,00?" &&
  estado.confirmacoes.at(-1).texto === "A sua mensagem secreta vai junto." && estado.confirmacoes.at(-1).perigo &&
  ultimo("/rest/v1/rpc/apagar_marco")?.corpo.p_marco === novo.id && !(await pagina.$(selNovo)));

// ======== Não mostra a comemoração de novo ========
await recarregarCaixinha();
confere("comemoração já vista não aparece de novo", !(await dialogoMarco()));
await ir("#/hoje");
bloco = await doBloco("resumo-caixinha");
confere("…nem o aviso na tela Hoje", !bloco.includes("deixou uma mensagem para você") && bloco.includes("Ver a caixinha"), bloco);

// ======== Guardar até o marco de R$ 15.000 ========
await ir("#/dinheiro/caixinha");
const funcoesAntes = quantos("/functions/v1/enviar-lembretes", "POST");
const depositosAntes = quantos("/rest/v1/depositos", "POST");
await clicar("#guardar");
await espera(200);
await teclar(["3", "2", "3", "0", "00"]);
estado.recusar = true;
await salvarDialogo();
confere("R$ 3.230 é mais que o dobro da meta mensal (R$ 1.250): pede 'Confirma guardar R$ 3.230,00?'",
  estado.confirmacoes.at(-1)?.titulo === "Confirma guardar R$ 3.230,00?" && estado.confirmacoes.at(-1).botao === "Guardar" && !estado.confirmacoes.at(-1).perigo, estado.confirmacoes.at(-1));
confere("…Cancelar não guarda e deixa o diálogo aberto para corrigir",
  quantos("/rest/v1/depositos", "POST") === depositosAntes && !!(await pagina.$("#dialogo-caixinha[open]")));
await salvarDialogo();
confere("…confirmando, guarda", quantos("/rest/v1/depositos", "POST") === depositosAntes + 1 && estado.confirmacoes.at(-1)?.titulo === "Confirma guardar R$ 3.230,00?");
await espera(400);
d = await dialogoMarco();
confere("o depósito que chega aos R$ 15.000 mostra a comemoração com a mensagem da Ana, agora liberada",
  d.includes("Vocês chegaram a R$ 15.000,00!") && d.includes("SEGREDO DA ANA: viagem para a praia!"), d);
confere("…e pede ao servidor para enviar a notificação na hora", quantos("/functions/v1/enviar-lembretes", "POST") === funcoesAntes + 1);
await foto("marco-atingido");
await fecharDialogoMarco();
confere("a fase de R$ 15 mil fica colorida", (await fase("mk2")).includes("atingida"));
await espera(1600);
confere("o casal andou até R$ 15.000", perto(await posicaoCasal(), await pontoEsperado(15000 / 30000)));

// ======== Retirada: o casal volta, mas a fase continua atingida ========
await clicar("#retirar");
await espera(200);
await teclar(["5", "0", "0", "0", "00"]);
await salvarDialogo();
await espera(1600);
confere("depois de retirar R$ 5.000, o total é R$ 10.000,00", (await total()) === "R$ 10.000,00", await total());
confere("o casal volta para R$ 10.000", perto(await posicaoCasal(), await pontoEsperado(10000 / 30000)));
confere("a fase de R$ 15 mil continua atingida (colorida)", (await fase("mk2")).includes("atingida"));
await clicar(sel("mk2"));
bloco = await doBloco("fase-aberta");
confere("…e a mensagem liberada não some", bloco.includes("SEGREDO DA ANA: viagem para a praia!"), bloco);
confere("marco atingido da Ana: sem Editar e sem Apagar para mim", !(await pagina.$(".editar-marco")) && !(await pagina.$(".apagar-marco")));
confere("sem comemoração repetida", !(await dialogoMarco()));
confere("próximo marco agora é o meu de R$ 21.000 (o de 15 mil já foi)", (await doBloco("proximo-marco")).includes("Próximo marco: R$ 21.000,00 · faltam R$ 11.000,00"));
await fotoDe("#jornada", "depois-da-retirada");

// ======== Guardar pouco não pede confirmação ========
let confirmacoesAntes = estado.confirmacoes.length;
await clicar("#guardar");
await espera(200);
await teclar(["2", "5", "0", "0", "00"]);
await salvarDialogo();
confere("guardar R$ 2.500 (exatamente o dobro da meta mensal) não pede confirmação",
  estado.confirmacoes.length === confirmacoesAntes && (await total()) === "R$ 12.500,00", await total());

// ======== Editar um depósito ========
const meuDeposito = estado.depositos.find((m) => m.usuario_id === EU && m.valor === 2500);
confirmacoesAntes = estado.confirmacoes.length;
await clicar(`[data-movimento="${meuDeposito.id}"]`);
await espera(200);
await pagina.type("#obs-movimento", "bônus");
await salvarDialogo();
confere("editar só a observação de um depósito não pede confirmação", estado.confirmacoes.length === confirmacoesAntes && meuDeposito.obs === "bônus", meuDeposito);
await clicar(`[data-movimento="${meuDeposito.id}"]`);
await espera(200);
await teclar(["0"]); // 2.500 vira 25.000: um zero a mais
estado.recusar = true;
await salvarDialogo();
confere("editar o valor para R$ 25.000 pede 'Confirma guardar R$ 25.000,00?' e, cancelando, não muda",
  estado.confirmacoes.at(-1)?.titulo === "Confirma guardar R$ 25.000,00?" && meuDeposito.valor === 2500, estado.confirmacoes.at(-1));
await clicar("#cancelar-movimento");

// ======== Apagar o meu marco já atingido ========
estado.marcos.find((m) => m.id === "mk3").atingido_em = "2027-02-10T12:00:00Z";
await recarregarCaixinha();
d = await dialogoMarco();
confere("meu marco atingido: comemoração 'Sua mensagem secreta para Ana foi liberada'", d.includes("Sua mensagem secreta para Ana foi liberada"), d);
await fecharDialogoMarco();
const selMk3 = sel("mk3");
await clicar(selMk3);
bloco = await doBloco("fase-aberta");
confere("tocar no meu marco atingido: a mensagem, Apagar, mas sem Editar",
  bloco.includes("Sua mensagem para Ana:") && !!(await pagina.$(".apagar-marco")) && !(await pagina.$(".editar-marco")), bloco);
// Se o banco não apagar, aparece o erro de verdade (não "já foi apagado").
const errosAntesDasFalhas = erros.length;
estado.erroApagar = "canceling statement due to lock timeout";
await clicar(".apagar-marco");
await espera(900);
confere("erro do banco ao apagar: mostra o erro real e o marco continua lá",
  (await pagina.$eval("#msg-fase", (e) => e.textContent).catch(() => "")) === "canceling statement due to lock timeout" && !!(await pagina.$(selMk3)));
estado.erroApagar = null;
// Apagado em outro aparelho: o banco diz que não achou, e o app explica.
const mk3 = estado.marcos.find((m) => m.id === "mk3");
estado.marcos = estado.marcos.filter((m) => m !== mk3);
await clicar(".apagar-marco");
await espera(900);
confere("marco que já não existe: 'Não achamos esse marco…'",
  (await pagina.$eval("#msg-fase", (e) => e.textContent).catch(() => "")) === "Não achamos esse marco. Talvez já tenha sido apagado: atualize a tela.");
estado.marcos.push(mk3);
// As duas respostas de erro simuladas (500 e 400) aparecem no console como "Failed to load resource": esperadas.
erros.splice(errosAntesDasFalhas, erros.length - errosAntesDasFalhas,
  ...erros.slice(errosAntesDasFalhas).filter((e) => !e.includes("Failed to load resource")));
await clicar(".apagar-marco");
await espera(900);
confere("apagar o marco atingido avisa que a mensagem some para a Ana também e chama apagar_marco",
  estado.confirmacoes.at(-1)?.titulo === "Apagar o marco de R$ 21.000,00?" && estado.confirmacoes.at(-1).texto === "A sua mensagem some para Ana também." &&
  ultimo("/rest/v1/rpc/apagar_marco")?.corpo.p_marco === "mk3" && !(await pagina.$(selMk3)), estado.confirmacoes.at(-1));

// ======== Marcos do mesmo valor: uma fase só, com as duas mensagens ========
estado.marcos = [
  { id: "mj1", caixinha_id: "cx1", valor: 14000, escrito_por: ANA, atingido_em: null, mensagem: "DA ANA PARA OS 14", criado_em: "2027-02-01T12:00:00Z" },
  { id: "mj2", caixinha_id: "cx1", valor: 14000, escrito_por: EU, atingido_em: null, mensagem: "Meu recado para os 14", criado_em: "2027-02-02T12:00:00Z" },
];
await recarregarCaixinha();
confere("dois marcos de R$ 14.000 (um de cada): uma fase só no caminho, com o número 2",
  (await pagina.$$eval(".fase[data-fase]", (l) => l.length)) === 1 && (await pagina.$eval('.fase[data-fase="1400000"]', (e) => e.dataset.quantas)) === "2");
bloco = await doBloco("proximo-marco");
confere("próximo marco: R$ 14.000, e a Ana deixou uma mensagem secreta lá",
  bloco.includes("Próximo marco: R$ 14.000,00 · faltam R$ 1.500,00") && bloco.includes("Ana deixou uma mensagem secreta lá"), bloco);
await clicar('.fase[data-fase="1400000"]');
bloco = await doBloco("fase-aberta");
confere("tocar na fase: o cadeado da Ana ('junto com a sua') e a minha mensagem, com Editar e Apagar só na minha",
  bloco.includes("Ana deixou uma mensagem secreta aqui. Ela abre quando a caixinha chegar a R$ 14.000,00, junto com a sua (faltam R$ 1.500,00).") &&
  bloco.includes("Meu recado para os 14") && !bloco.includes("DA ANA") &&
  (await pagina.$$(".editar-marco")).length === 1 && (await pagina.$$(".apagar-marco")).length === 1, bloco);
confere("o segredo da Ana não chega à página", !(await pagina.content()).includes("DA ANA PARA OS 14"));
await fotoDe("#jornada", "fase-dupla");

await clicar("#guardar");
await espera(200);
await teclar(["1", "5", "0", "0", "00"]);
await salvarDialogo();
await espera(400);
d = await dialogoMarco();
confere("guardar até os R$ 14.000: uma comemoração só, com as duas mensagens (a da Ana primeiro)",
  d.split("Vocês chegaram a R$ 14.000,00!").length === 2 && d.includes("Ana deixou uma mensagem para você") && d.includes("DA ANA PARA OS 14") &&
  d.includes("Sua mensagem secreta para Ana foi liberada") && d.includes("Meu recado para os 14") && d.indexOf("DA ANA") < d.indexOf("Meu recado"), d);
await foto("comemoracao-dupla");
await fecharDialogoMarco();
await clicar('.fase[data-fase="1400000"]');
bloco = await doBloco("fase-aberta");
confere("fase atingida: as duas mensagens, Apagar só na minha e nenhum Editar",
  bloco.includes("Mensagem de Ana:") && bloco.includes("DA ANA PARA OS 14") && bloco.includes("Sua mensagem para Ana:") && bloco.includes("Meu recado para os 14") &&
  (await pagina.$$(".apagar-marco")).length === 1 && !(await pagina.$(".editar-marco")), bloco);

// Depois de uma retirada, um marco novo nos R$ 14.000 ficaria trancado numa fase já aberta: não pode.
await clicar("#retirar");
await espera(200);
await teclar(["1", "0", "0", "0", "00"]);
await salvarDialogo();
await clicar("#criar-marco");
await espera(200);
confere("depois da retirada, outro marco de R$ 14.000 é recusado com explicação",
  (await tentar("14000", "de novo")) === "Vocês já chegaram a R$ 14.000,00 antes. Escolha outro valor para o marco.");
await clicar("#marco-cancelar");

// ======== A barra de navegação fica por cima do casal ao rolar ========
const tela = pagina.viewport();
await pagina.setViewport({ ...tela, height: 360 }); // tela baixa: o caminho fica abaixo da dobra
await espera(300);
const sobreposicao = await pagina.evaluate(async () => {
  const casal = document.getElementById("casal");
  const nav = document.querySelector(".navegacao");
  window.scrollTo(0, 0);
  const alvo = nav.getBoundingClientRect().top + 15; // o casal logo abaixo da borda de cima da barra
  const r0 = casal.getBoundingClientRect();
  window.scrollTo(0, r0.top + r0.height / 2 - alvo);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const r = casal.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const n = nav.getBoundingClientRect();
  // O casal não recebe toques (pointer-events: none), e elementFromPoint pula
  // esses elementos: liga só para medir quem está na frente.
  casal.style.pointerEvents = "auto";
  const naFrente = !!document.elementFromPoint(x, y)?.closest(".navegacao");
  casal.style.pointerEvents = "";
  return { sobBarra: y > n.top && y < n.bottom, naFrente, y, topoBarra: n.top };
});
confere("rolando a tela, o casal passa POR BAIXO da barra de navegação", sobreposicao.sobBarra && sobreposicao.naFrente, sobreposicao);
await pagina.screenshot({ path: `${SAIDA}/${String(++n).padStart(2, "0")}-barra-por-cima.png` });
await pagina.setViewport(tela);
await pagina.evaluate(() => window.scrollTo(0, 0));

// ======== Sem marcos ========
estado.marcos = [];
await recarregarCaixinha();
bloco = await doBloco("jornada");
confere("sem marcos: o caminho com a bandeira e o convite para criar o primeiro", bloco.includes("Criem marcos no caminho") && bloco.includes("Faltam R$ 17.000,00 para a meta.") &&
  !(await pagina.$(".fase[data-fase]")), bloco);

confere("sem erros no console", erros.length === 0, erros);
await navegador.close();
servidor.close();
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
