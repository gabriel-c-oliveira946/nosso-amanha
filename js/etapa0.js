// Tela de teste da Etapa 0: login, ativar notificações e salvar a inscrição.
// Na Etapa 1 esta tela é substituída pelas telas de verdade.
import { NOME_APP, VAPID_CHAVE_PUBLICA } from "./config.js";
import { usuarioAtual, entrar, sair, salvarInscricao, minhasInscricoes } from "./supabase.js";

const $ = (id) => document.getElementById(id);

document.title = NOME_APP;
$("nome-app").textContent = NOME_APP;

const ehIphone = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const aberto_pelo_icone = window.matchMedia("(display-mode: standalone)").matches ||
  navigator.standalone === true;
const suportaPush = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

let registro = null;

function nomeDoAparelho() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua) || ehIphone) return "iPad";
  const android = ua.match(/Android[^;)]*;\s*([^;)]+)/);
  if (android) return `Android (${android[1].trim()})`;
  if (/Windows/.test(ua)) return "PC Windows";
  if (/Mac/.test(ua)) return "Mac";
  return "Outro";
}

function mostrarMsg(id, texto, erro = false) {
  $(id).textContent = texto;
  $(id).classList.toggle("erro", erro);
}

// "BOZ...-_" (base64url) -> bytes, formato que o pushManager.subscribe espera
function base64UrlParaBytes(texto) {
  const b64 = texto.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (texto.length % 4)) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

async function atualizarSituacao() {
  $("aparelho").textContent = nomeDoAparelho() + (aberto_pelo_icone ? " · pelo ícone" : " · no navegador");
  $("aviso-iphone").hidden = !(ehIphone && !aberto_pelo_icone);

  if (!suportaPush) {
    $("permissao").textContent = "este navegador não aceita notificações";
    $("inscrito").textContent = "—";
    $("ativar").disabled = true;
    return;
  }
  const permissao = { granted: "permitida", denied: "bloqueada", default: "ainda não pedida" };
  $("permissao").textContent = permissao[Notification.permission];

  const inscricao = registro ? await registro.pushManager.getSubscription() : null;
  $("inscrito").textContent = inscricao ? "sim" : "não";
  $("ativar").textContent = inscricao ? "Salvar inscrição de novo" : "Ativar notificações";

  try {
    const lista = await minhasInscricoes();
    $("lista-inscricoes").innerHTML = "";
    if (lista.length === 0) $("lista-inscricoes").innerHTML = "<li>Nenhuma ainda.</li>";
    for (const i of lista) {
      const li = document.createElement("li");
      const data = new Date(i.criado_em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      li.textContent = `${i.aparelho ?? "?"} — desde ${data}` + (i.ultimo_erro ? ` — último erro: ${i.ultimo_erro}` : "");
      $("lista-inscricoes").append(li);
    }
  } catch (e) {
    $("lista-inscricoes").innerHTML = "";
    const li = document.createElement("li");
    li.textContent = "Erro ao carregar: " + e.message;
    $("lista-inscricoes").append(li);
  }
}

async function ativarNotificacoes() {
  $("ativar").disabled = true;
  mostrarMsg("msg-push", "Ativando…");
  try {
    if (ehIphone && !aberto_pelo_icone) {
      throw new Error("Abra o app pelo ícone da Tela de Início primeiro.");
    }
    // O pedido de permissão precisa vir direto do toque no botão (exigência do iPhone).
    const permissao = await Notification.requestPermission();
    if (permissao !== "granted") {
      throw new Error("A permissão não foi dada. Libere as notificações nos ajustes do celular para este app.");
    }

    registro = await navigator.serviceWorker.ready; // espera o service worker estar ativo
    const chave = base64UrlParaBytes(VAPID_CHAVE_PUBLICA);
    let inscricao = await registro.pushManager.getSubscription();

    // Se a inscrição antiga foi feita com outra chave VAPID, refaz.
    if (inscricao) {
      const chaveAntiga = new Uint8Array(inscricao.options.applicationServerKey ?? []);
      if (chaveAntiga.length && chaveAntiga.join() !== chave.join()) {
        await inscricao.unsubscribe();
        inscricao = null;
      }
    }
    inscricao = inscricao ?? (await registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chave }));

    await salvarInscricao(inscricao, nomeDoAparelho());
    mostrarMsg("msg-push", "Pronto! Agora feche o app e espere até 1 minuto.");
  } catch (e) {
    mostrarMsg("msg-push", e.message, true);
  } finally {
    $("ativar").disabled = false;
    await atualizarSituacao();
  }
}

async function mostrarTela() {
  const usuario = await usuarioAtual();
  $("form-entrar").hidden = !!usuario;
  $("painel").hidden = !usuario;
  if (usuario) {
    $("conta").textContent = usuario.email;
    await atualizarSituacao();
  }
}

$("form-entrar").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  mostrarMsg("msg-entrar", "Entrando…");
  try {
    await entrar($("email").value.trim(), $("senha").value);
    mostrarMsg("msg-entrar", "");
    await mostrarTela();
  } catch (e) {
    mostrarMsg("msg-entrar", e.message, true);
  }
});

$("ativar").addEventListener("click", ativarNotificacoes);

$("sair").addEventListener("click", async () => {
  await sair();
  await mostrarTela();
});

if ("serviceWorker" in navigator) {
  registro = await navigator.serviceWorker.register("sw.js");
}
await mostrarTela();
