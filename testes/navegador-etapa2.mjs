// Etapa 2: percorre os hábitos no Chrome headless com o Supabase simulado.
import puppeteer from "puppeteer-core";
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import { proibirJanelasNativas, responderJanelas } from "./_janela.mjs";

const RAIZ = process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url));
const SAIDA = process.argv[3] ?? fileURLToPath(new URL("fotos/navegador-etapa2", import.meta.url));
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

// ---- datas ----
const iso = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bahia", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const HOJE = iso(new Date());
const ONTEM = iso(new Date(Date.now() - 86400000));
const semana = (s) => new Date(s + "T12:00:00Z").getUTCDay();
const W = semana(HOJE);
const DEZ_DIAS_ATRAS = new Date(Date.now() - 10 * 86400000).toISOString();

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

const navegador = await puppeteer.launch({
  executablePath: process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
  args: ["--no-first-run"],
});
const pagina = await navegador.newPage();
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

// ---- login ----
await pagina.goto("http://localhost:8899/", { waitUntil: "networkidle0" });
await pagina.type("#email", "gabriel@teste");
await pagina.type("#senha", "Vq8#mLz2!pTe91");
await pagina.click("#enviar");
await espera(900);

// ---- Hoje vazio ----
let t = await texto();
confere("Hoje sem hábitos convida a criar o primeiro", t.includes("Criar meu primeiro hábito"), t);
confere("Hoje mostra os hábitos da Ana (Caminhada, feita)", t.includes("Hábitos de hoje de Ana") && t.includes("Caminhada") && t.includes("Tudo feito hoje"), t);
confere("sem cartão de convite quando o par já entrou", !t.includes("ainda não entrou"));
await foto("hoje-vazio");

// ---- criar "Só meu" ----
await pagina.click('a[href="#/habitos/novo"]');
await espera(500);
// Etapa 5.1: primeiro aparecem os modelos prontos.
await pagina.$eval('[data-modelo="zero"]', (e) => e.click());
await espera(500);
confere("formulário novo abre com 'Só meu' marcado e todos os dias", await pagina.$eval('input[value="individual"]', (e) => e.checked) && (await pagina.$$('.dia[aria-pressed="true"]')).length === 7);
await pagina.$eval("#salvar-habito", (e) => e.click());
await espera(200);
confere("nome vazio mostra aviso e não envia", (await texto()).includes("Dê um nome ao hábito.") && estado.rpc.length === 0);

await pagina.type("#nome-habito", "Academia");
for (let d = 0; d < 7; d++) await pagina.click(`.dia[data-dia="${d}"]`);
await pagina.$eval("#salvar-habito", (e) => e.click());
await espera(200);
confere("sem dias mostra aviso e não envia", (await texto()).includes("pelo menos um dia") && estado.rpc.length === 0);

const diasAcademia = [(W + 1) % 7, (W + 3) % 7]; // de propósito, sem hoje
for (const d of diasAcademia) await pagina.click(`.dia[data-dia="${d}"]`);
confere("lembrete desligado enquanto não tem horário", await pagina.$eval('[data-campo="lembrete"]', (e) => e.disabled));
await pagina.$eval('[data-campo="horario"]', (e) => { e.value = "07:00"; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); });
await espera(100);
confere("com horário, o lembrete pode ser ligado e aparece 'Tirar'", !(await pagina.$eval('[data-campo="lembrete"]', (e) => e.disabled)) && !(await pagina.$eval("[data-tirar-horario]", (e) => e.hidden)));
await pagina.click('[data-campo="lembrete"]');
await pagina.type('[data-campo="detalhe"]', "Peito e costas");
await foto("form-so-meu");
await pagina.$eval("#salvar-habito", (e) => e.click());
await espera(700);
let [, corpo] = ultimoRpc() ?? [];
confere("salvar_habito recebe nome, tipo e configuração (dias em ordem, 07:00, lembrete, detalhe, sem “Começa em”)",
  corpo?.p_habito === null && corpo.p_nome === "Academia" && corpo.p_tipo === "individual" && corpo.p_participantes.length === 1 &&
  JSON.stringify(corpo.p_participantes[0]) === JSON.stringify({ usuario_id: EU, frequencia: "dias", vezes_semana: null, dias_semana: [...diasAcademia].sort((a, b) => a - b), horarios: ["07:00"], lembrete: true, detalhe: "Peito e costas", comeca_em: null, medida: "sim_nao", meta_dia: null, unidade: null }), corpo);
confere("depois de criar, volta para a lista e mostra aviso", (await pagina.url()).endsWith("#/habitos") && (await aviso()).includes("criado"));

// ---- criar "Nosso" ----
await ir("#/habitos/novo/zero");
await pagina.type("#nome-habito", "Estudar");
await pagina.click('label.opcao-tipo:nth-child(2)');
await espera(150);
confere("'Nosso' mostra um bloco para cada um (Você e Ana)", (await pagina.$$(".participante")).length === 2 && (await texto()).includes("Ana"));
const blocos = await pagina.$$(".participante");
await (await blocos[0].$('[data-campo="detalhe"]')).type("Python — avançado");
await (await blocos[1].$('[data-campo="detalhe"]')).type("Concurso — direito administrativo");
await blocos[1].$eval('.dia[data-dia="0"]', (e) => e.click()); // Ana: sem domingo
await foto("form-nosso");
await pagina.$eval("#salvar-habito", (e) => e.click());
await espera(700);
[, corpo] = ultimoRpc();
confere("'Nosso' envia os dois com detalhes e dias separados",
  corpo.p_tipo === "compartilhado" && corpo.p_participantes.length === 2 &&
  corpo.p_participantes[0].usuario_id === EU && corpo.p_participantes[0].detalhe === "Python — avançado" && corpo.p_participantes[0].dias_semana.length === 7 &&
  corpo.p_participantes[1].usuario_id === ANA && corpo.p_participantes[1].detalhe.startsWith("Concurso") && !corpo.p_participantes[1].dias_semana.includes(0), corpo);
const estudar = estado.habitos.find((h) => h.nome === "Estudar");

t = await texto();
confere("lista separa Nossos, Meus e De Ana", t.indexOf("Nossos") < t.indexOf("Estudar") && t.indexOf("Meus") < t.indexOf("Academia") && t.indexOf("De Ana") < t.indexOf("Caminhada"), t);
confere("lista mostra agenda e sino do lembrete", t.includes("07:00 🔔") && t.includes("Caminhada\nTodos os dias · 06:30 🔔") && t.includes("Ana: Seg, Ter, Qua, Qui, Sex, Sáb"), t);
await foto("lista");

// ---- Hoje com hábitos ----
const anaFezEstudarHoje = semana(HOJE) !== 0;
await ir("#/hoje");
t = await texto();
const listaPrincipal = () => pagina.$eval("#meus-habitos > .lista-hoje", (e) => e.innerText).catch(() => "");
confere("lista de hoje tem só os hábitos do dia (Estudar sim, Academia não)", (await listaPrincipal()).includes("Estudar") && !(await listaPrincipal()).includes("Academia"));
confere("Academia fica em 'Fez algo a mais hoje?', fechado", await pagina.$eval("details.extras", (e) => !e.open && e.innerText.includes("Fez algo a mais hoje?") && e.textContent.includes("Academia")));
confere("'Nosso' mostra como a Ana está hoje", anaFezEstudarHoje ? t.includes("Ana ainda não") : true, t);
confere("aparece 'Ficou algo de ontem?' com Estudar", t.includes("Ficou algo de ontem?") && (await pagina.$(`[data-ontem="${estudar.id}"]`)) !== null, t);
await foto("hoje-antes");

await pagina.click(`[data-marcar="${estudar.id}"]`);
await espera(400);
confere("marcar: registro de hoje gravado", estado.registros.some((r) => r.habito_id === estudar.id && r.usuario_id === EU && r.data === HOJE));
confere("marcar: hábito continua na tela, marcado como feito", await pagina.$eval(`li[data-habito="${estudar.id}"]`, (e) => e.classList.contains("feito")) && (await texto()).includes("Estudar"));
const msg1 = await aviso();
confere("marcar: mostra mensagem de incentivo (" + msg1 + ")", msg1.length > 3);
await foto("hoje-marcado");

await pagina.click(`[data-marcar="${estudar.id}"]`);
await espera(400);
confere("tocar de novo desmarca (segundo toque funciona na linha redesenhada)", !estado.registros.some((r) => r.habito_id === estudar.id && r.usuario_id === EU && r.data === HOJE) &&
  !(await pagina.$eval(`li[data-habito="${estudar.id}"]`, (e) => e.classList.contains("feito"))));

// toque duplo rápido: só um pedido
const antes = estado.chamadas.filter((c) => c.includes("habito_registros") && !c.startsWith("GET")).length;
await pagina.evaluate((id) => { const b = document.querySelector(`[data-marcar="${id}"]`); b.click(); document.querySelector(`[data-marcar="${id}"]`).click(); }, estudar.id);
await espera(500);
const depois = estado.chamadas.filter((c) => c.includes("habito_registros") && !c.startsWith("GET")).length;
confere("dois toques seguidos rápidos viram um pedido só", depois - antes === 1, { antes, depois });
confere("…e o hábito fica marcado", estado.registros.some((r) => r.habito_id === estudar.id && r.usuario_id === EU && r.data === HOJE));

// Ana marca Estudar; ao voltar para o app, Hoje atualiza
estado.registros.push({ habito_id: estudar.id, usuario_id: ANA, data: HOJE });
await pagina.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
await espera(700);
t = await texto();
confere("ao voltar ao app, Hoje recarrega e mostra 'Ana já fez ✓'", !anaFezEstudarHoje || t.includes("Ana já fez ✓"), t);

// servidor recusa
estado.falharProximaMarcacao = true;
await pagina.click(`[data-marcar="${estudar.id}"]`);
await espera(500);
confere("se o servidor recusar, volta ao estado anterior e explica", await pagina.$eval(`li[data-habito="${estudar.id}"]`, (e) => e.classList.contains("feito")) && (await aviso()).includes("Só dá para marcar hoje ou ontem"), await aviso());

await pagina.click(`[data-ontem="${estudar.id}"]`);
await espera(400);
confere("'Fiz ontem' grava o dia de ontem", estado.registros.some((r) => r.habito_id === estudar.id && r.usuario_id === EU && r.data === ONTEM));
confere("'Fiz ontem' vira 'Marcado ✓'", await pagina.$eval(`[data-ontem="${estudar.id}"]`, (e) => e.disabled && e.textContent.includes("Marcado")));
await foto("hoje-depois");

// ---- dia extra ----
const academiaH = estado.habitos.find((h) => h.nome === "Academia");
await pagina.$eval("details.extras", (e) => { e.open = true; });
await pagina.$eval(`details.extras [data-marcar="${academiaH.id}"]`, (e) => e.click());
await espera(500);
confere("dia extra: registro de hoje gravado na Academia", estado.registros.some((r) => r.habito_id === academiaH.id && r.usuario_id === EU && r.data === HOJE));
confere("dia extra: Academia sobe para a lista de hoje, marcada e com etiqueta 'dia extra'",
  await pagina.$eval(`#meus-habitos > .lista-hoje li[data-habito="${academiaH.id}"]`, (e) => e.classList.contains("feito") && e.classList.contains("extra") && e.textContent.includes("dia extra")));
const msgExtra = await aviso();
confere("dia extra: mensagem própria (" + msgExtra + ")", /extra|fora do combinado|Bônus/i.test(msgExtra));
confere("sem outros extras, 'Fez algo a mais hoje?' some", (await pagina.$("details.extras")) === null);
await foto("hoje-dia-extra");

await ir("#/habitos/" + academiaH.id);
confere("calendário: hoje aparece com a cor de dia extra", await pagina.$eval(`.dia-cal[data-dia="${HOJE}"]`, (e) => e.classList.contains("extra") && !e.classList.contains("feito")));
const numsAcad = await pagina.$eval(".pessoa .numeros", (e) => e.innerText.replace(/\n/g, " "));
confere("dia extra não conta na sequência nem na porcentagem (" + numsAcad + ")", numsAcad.startsWith("0 dias seguidos") && /0%|—/.test(numsAcad));
confere("calendário mostra '+ 1 dia extra este mês' e a legenda", (await texto()).includes("+ 1 dia extra este mês") && (await texto()).includes("dia extra"));
const tocaveisAcad = await pagina.$$eval(".dia-cal.tocavel", (els) => els.map((e) => e.dataset.dia).sort());
confere("hoje e ontem são tocáveis mesmo fora dos dias do hábito", JSON.stringify(tocaveisAcad) === JSON.stringify([ONTEM, HOJE].sort()), tocaveisAcad);
await foto("detalhe-dia-extra");
await pagina.click(`.dia-cal.tocavel[data-dia="${HOJE}"]`);
await espera(400);
confere("tocar de novo desmarca o dia extra", !estado.registros.some((r) => r.habito_id === academiaH.id && r.data === HOJE));

// ---- detalhe ----
await ir("#/habitos/" + estudar.id);
t = await texto();
confere("detalhe mostra Você e Ana com detalhes", t.includes("Python — avançado") && t.includes("Concurso — direito administrativo"), t);
const seq = await pagina.$eval('.pessoa[data-usuario="' + EU + '"] .numeros b', (e) => e.textContent);
confere("sequência do Gabriel = 2 (ontem e hoje)", seq === "2", seq);
const pct = await pagina.$eval('.pessoa[data-usuario="' + EU + '"] .numeros div:nth-child(2)', (e) => e.innerText);
confere("porcentagem do mês aparece (" + pct.replace(/\n/g, " ") + ")", /\d+%/.test(pct) && pct.includes("este mês"));
const tocaveis = await pagina.$$eval(".dia-cal.tocavel", (els) => els.map((e) => e.dataset.dia));
confere("só hoje e ontem são tocáveis, e só no meu calendário", tocaveis.every((d) => d === HOJE || d === ONTEM) && tocaveis.length >= 1 &&
  (await pagina.$$eval('.pessoa[data-usuario="' + ANA + '"] .tocavel', (e) => e.length)) === 0, tocaveis);
confere("Editar aparece (hábito nosso)", (await texto()).includes("Editar"));
await foto("detalhe");
await pagina.click(`.dia-cal.tocavel[data-dia="${HOJE}"]`);
await espera(400);
confere("tocar em hoje no calendário desmarca", !estado.registros.some((r) => r.habito_id === estudar.id && r.usuario_id === EU && r.data === HOJE));
confere("sequência cai para 1 sem quebrar (hoje ainda não acabou)", (await pagina.$eval('.pessoa[data-usuario="' + EU + '"] .numeros b', (e) => e.textContent)) === "1");
confere("mês seguinte desligado no mês atual", await pagina.$eval("#mes-seguinte", (e) => e.disabled));
const mesAntes = await pagina.$eval("#mes-nome", (e) => e.textContent);
if (!(await pagina.$eval("#mes-anterior", (e) => e.disabled))) {
  await pagina.click("#mes-anterior");
  confere("mês anterior troca o calendário", (await pagina.$eval("#mes-nome", (e) => e.textContent)) !== mesAntes && (await pagina.$$(".dia-cal.tocavel")).length === 0);
  await pagina.click("#mes-seguinte");
} else console.log("info  hábito começou neste mês: mês anterior desligado (esperado)");

// ---- hábito só da Ana ----
await ir("#/habitos/h-caminhada");
t = await texto();
confere("hábito só da Ana: sem Editar e sem dias tocáveis", !t.includes("Editar") && (await pagina.$$(".tocavel")).length === 0 && t.includes("Só de Ana"), t);
await ir("#/habitos/h-caminhada/editar");
confere("abrir edição do hábito da Ana explica que não dá", (await texto()).includes("só ele(a) pode mudar"));

// ---- editar o 'Nosso' ----
estudar.criado_por = ANA; // como se a Ana tivesse criado
await ir("#/habitos/" + estudar.id + "/editar");
confere("edição: tipo travado quando quem criou foi a Ana", await pagina.$eval("fieldset.tipo", (e) => e.disabled) && (await texto()).includes("Só quem criou"));
confere("edição: bloco da Ana é só leitura (sem dias, horário, lembrete e detalhe editáveis)",
  await pagina.$eval(`.participante[data-usuario="${ANA}"]`, (e) => e.classList.contains("so-leitura") && !e.querySelector("input, button") && e.innerText.includes("Só Ana muda")));
confere("edição: meu bloco continua editável", (await pagina.$$(`.participante[data-usuario="${EU}"] .dia`)).length === 7);
const anaAntes = JSON.stringify(estudar.participantes.find((x) => x.usuario_id === ANA));
confere("edição: campos vêm preenchidos", (await pagina.$eval("#nome-habito", (e) => e.value)) === "Estudar" &&
  (await pagina.$eval(`.participante[data-usuario="${EU}"] [data-campo="detalhe"]`, (e) => e.value)) === "Python — avançado" &&
  (await pagina.$eval(`.participante[data-usuario="${ANA}"]`, (e) => e.innerText)).includes("Concurso — direito administrativo"));
await pagina.$eval(`.participante[data-usuario="${EU}"] .dia[data-dia="0"]`, (e) => e.click());
await pagina.$eval("#nome-habito", (e) => { e.value = ""; });
await pagina.type("#nome-habito", "Estudar 📚");
await pagina.$eval("#salvar-habito", (e) => e.click());
await espera(700);
[, corpo] = ultimoRpc();
confere("edição envia o id do hábito e volta para o detalhe", corpo.p_habito === estudar.id && corpo.p_nome === "Estudar 📚" && (await pagina.url()).endsWith("#/habitos/" + estudar.id), corpo);
const anaEnviada = corpo.p_participantes.find((x) => x.usuario_id === ANA);
const anaOriginal = JSON.parse(anaAntes);
confere("edição manda a configuração da Ana sem mudanças", JSON.stringify(anaEnviada.dias_semana) === JSON.stringify(anaOriginal.dias_semana) && anaEnviada.detalhe === anaOriginal.detalhe, anaEnviada);
confere("edição manda minha mudança (sem domingo)", !corpo.p_participantes.find((x) => x.usuario_id === EU).dias_semana.includes(0));
estudar.criado_por = EU;

// ---- arquivar e reativar ----
const academia = estado.habitos.find((h) => h.nome === "Academia");
await ir("#/habitos/" + academia.id + "/editar");
await foto("editar");
await pagina.$eval("#arquivar", (e) => e.click());
await espera(700);
[, corpo] = ultimoRpc();
confere("arquivar chama definir_habito_ativo(false) e volta para a lista", corpo.p_habito === academia.id && corpo.p_ativo === false && (await pagina.url()).endsWith("#/habitos"));
t = await texto();
confere("lista mostra 'Arquivados (1)' e Academia sai de 'Meus'", t.includes("Arquivados (1)") && !t.includes("Meus"), t);
await ir("#/habitos/" + academia.id);
confere("detalhe do arquivado oferece Reativar", (await texto()).includes("Reativar hábito"));
await foto("arquivado");
await pagina.click("#reativar");
await espera(700);
confere("Reativar devolve o hábito", academia.ativo === true && !(await texto()).includes("Reativar hábito"));

// ---- navegação ----
confere("aba Hábitos fica acesa nas subtelas", await pagina.$eval('a[data-rota="habitos"]', (e) => e.classList.contains("ativo")));
await ir("#/habitos/nao-existe");
confere("hábito inexistente mostra mensagem", (await texto()).includes("Não achamos esse hábito"));

// ---- PC ----
await pagina.setViewport({ width: 1280, height: 900 });
await ir("#/hoje");
await foto("hoje-pc");

console.log(erros.length ? "ERROS NO CONSOLE:\n" + erros.join("\n") : "sem erros no console");
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
await navegador.close();
servidor.close();
process.exitCode = falhas || erros.length ? 1 : 0;
