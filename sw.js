// Service worker.
// REGRA: toda mensagem push recebida PRECISA mostrar uma notificação.
// Se não mostrar, o iPhone pode cancelar as notificações do app.

const CACHE = "app-v1";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const nome of await caches.keys()) if (nome !== CACHE) await caches.delete(nome);
    await self.clients.claim();
  })());
});

// Arquivos do app: sempre tenta a rede primeiro (para nunca ficar com versão
// velha depois de publicar) e usa a cópia guardada só quando está sem internet.
// Chamadas ao Supabase não passam por aqui.
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const doApp = url.origin === self.location.origin;
  const daBiblioteca = url.hostname === "cdn.jsdelivr.net";
  if (!doApp && !daBiblioteca) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      // "no-cache" = confere com o servidor se o arquivo mudou. (Pedidos de
      // navegação não aceitam opções extras, por isso o Request novo.)
      const resposta = await fetch(doApp ? new Request(req.url, { cache: "no-cache", credentials: "same-origin" }) : req);
      if (resposta.ok) cache.put(req, resposta.clone());
      return resposta;
    } catch (erro) {
      const guardada = await cache.match(req, { ignoreSearch: req.mode === "navigate" });
      if (guardada) return guardada;
      if (req.mode === "navigate") {
        const inicio = await cache.match("./") ?? await cache.match("index.html");
        if (inicio) return inicio;
      }
      throw erro;
    }
  })());
});

self.addEventListener("push", (event) => {
  let dados = {};
  try {
    dados = event.data ? event.data.json() : {};
  } catch {
    dados = { corpo: event.data ? event.data.text() : "" };
  }

  const opcoes = {
    body: dados.corpo || "Você tem uma novidade.",
    icon: "icones/icone-192.png",
    badge: "icones/icone-badge-96.png",
    data: { url: dados.url || "./" },
  };
  if (dados.tag) {
    opcoes.tag = dados.tag;
    opcoes.renotify = true; // mesmo substituindo uma anterior, avisa de novo
  }

  event.waitUntil(self.registration.showNotification(dados.titulo || "Lembrete", opcoes));
});

// Tocar na notificação abre o app na tela certa (ou foca a janela aberta).
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "./", self.registration.scope).href;
  event.waitUntil((async () => {
    const janelas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const janela of janelas) {
      if (janela.url.startsWith(self.registration.scope) && "focus" in janela) {
        // Já está nesse endereço (ex.: o mesmo hábito aberto desde ontem):
        // navegar não muda nada, então pede para a página desenhar de novo.
        if (janela.url === url) janela.postMessage({ tipo: "redesenhar" });
        else if ("navigate" in janela) await janela.navigate(url).catch(() => {});
        return janela.focus();
      }
    }
    return self.clients.openWindow(url);
  })());
});
