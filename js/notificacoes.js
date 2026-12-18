// Tudo de notificações no navegador: service worker, permissão e inscrição.
import { VAPID_CHAVE_PUBLICA } from "./config.js";
import { salvarInscricao, apagarInscricao } from "./supabase.js";

const ua = navigator.userAgent;

export const ehIphone = /iPhone|iPad|iPod/.test(ua) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const ehAndroid = /Android/.test(ua);
export const ehSamsung = /SamsungBrowser|SM-[A-Z0-9]+|Samsung/i.test(ua);
export const ehXiaomiOuMotorola = /Xiaomi|Redmi|POCO|\bMi\b|moto|Motorola|XT\d{4}/i.test(ua);
export const abertoPeloIcone = window.matchMedia("(display-mode: standalone)").matches ||
  navigator.standalone === true;
export const suportaPush = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** Qual passo a passo de "não está recebendo?" serve para este aparelho. */
export const tipoDeCelular = ehIphone ? "iphone" : ehSamsung ? "samsung" : ehAndroid ? "android" : "pc";

export function nomeDoAparelho() {
  if (/iPhone/.test(ua)) return "iPhone";
  if (ehIphone) return "iPad";
  const android = ua.match(/Android[^;)]*;\s*([^;)]+)/);
  if (android) {
    const modelo = android[1].trim();
    return modelo === "K" ? "Android" : `Android (${modelo})`; // Chrome novo esconde o modelo como "K"
  }
  if (/Windows/.test(ua)) return "PC Windows";
  if (/Mac/.test(ua)) return "Mac";
  return "Outro aparelho";
}

export async function registrarServiceWorker() {
  if (!("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("sw.js");
  } catch (e) {
    console.error("Service worker não registrou:", e);
    return null;
  }
}

async function inscricaoAtual() {
  if (!suportaPush) return null;
  const registro = await navigator.serviceWorker.getRegistration();
  return registro ? registro.pushManager.getSubscription() : null;
}

/** Situação deste aparelho: "sem-suporte" | "precisa-icone" | "bloqueada" | "ativa" | "desativada". */
export async function situacao() {
  if (ehIphone && !abertoPeloIcone) return "precisa-icone";
  if (!suportaPush) return "sem-suporte";
  if (Notification.permission === "denied") return "bloqueada";
  if (Notification.permission === "granted" && (await inscricaoAtual())) return "ativa";
  return "desativada";
}

function base64UrlParaBytes(texto) {
  const b64 = texto.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (texto.length % 4)) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

/** Pede permissão, inscreve este aparelho e salva no servidor. Chamar direto do toque num botão. */
export async function ativar() {
  if (ehIphone && !abertoPeloIcone) {
    throw new Error("No iPhone, abra o app pelo ícone da Tela de Início primeiro.");
  }
  if (!suportaPush) throw new Error("Este navegador não aceita notificações.");

  // No iPhone, o pedido de permissão precisa ser a primeira coisa após o toque.
  const permissao = await Notification.requestPermission();
  if (permissao !== "granted") {
    throw new Error("A permissão não foi dada. Libere as notificações deste app nos ajustes do celular.");
  }

  const registro = await navigator.serviceWorker.ready;
  const chave = base64UrlParaBytes(VAPID_CHAVE_PUBLICA);
  let inscricao = await registro.pushManager.getSubscription();

  // Inscrição antiga feita com outra chave VAPID: refaz.
  if (inscricao) {
    const antiga = new Uint8Array(inscricao.options.applicationServerKey ?? []);
    if (antiga.length && antiga.join() !== chave.join()) {
      await inscricao.unsubscribe();
      inscricao = null;
    }
  }
  inscricao ??= await registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chave });
  await salvarInscricao(inscricao, nomeDoAparelho());
}

/**
 * Ao abrir o app: se este aparelho já está inscrito, confirma a inscrição no
 * servidor (o navegador às vezes troca o endereço sem avisar). Silencioso.
 */
export async function sincronizar() {
  try {
    if (!suportaPush || Notification.permission !== "granted") return;
    const inscricao = await inscricaoAtual();
    if (inscricao) await salvarInscricao(inscricao, nomeDoAparelho());
  } catch (e) {
    console.warn("Não deu para sincronizar a inscrição:", e.message);
  }
}

/** Ao sair da conta: este aparelho para de receber as notificações dela. */
export async function desligarNesteAparelho() {
  try {
    const inscricao = await inscricaoAtual();
    if (!inscricao) return;
    await apagarInscricao(inscricao.endpoint);
    await inscricao.unsubscribe();
  } catch (e) {
    console.warn("Não deu para desligar as notificações deste aparelho:", e.message);
  }
}
