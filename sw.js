// Service worker.
// REGRA: toda mensagem push recebida PRECISA mostrar uma notificação.
// Se não mostrar, o iPhone pode cancelar as notificações do app.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let dados = {};
  try {
    dados = event.data ? event.data.json() : {};
  } catch {
    dados = { corpo: event.data ? event.data.text() : "" };
  }

  const titulo = dados.titulo || "Lembrete";
  const opcoes = {
    body: dados.corpo || "Você tem uma novidade.",
    icon: "icones/icone.svg",
    data: { url: dados.url || "./" },
  };
  if (dados.tag) opcoes.tag = dados.tag;

  event.waitUntil(self.registration.showNotification(titulo, opcoes));
});

// Tocar na notificação abre o app (ou foca a janela que já está aberta).
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "./", self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((janelas) => {
      for (const janela of janelas) {
        if (janela.url.startsWith(self.registration.scope) && "focus" in janela) return janela.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
