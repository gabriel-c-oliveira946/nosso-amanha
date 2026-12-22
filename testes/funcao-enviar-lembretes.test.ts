// Testa a lógica de envio da Edge Function enviar-lembretes no Deno, sem rede:
// o banco e o envio de push são falsos. Rodar: npm run funcao (veja o README).

// A função chama Deno.serve ao ser importada; aqui ele não sobe servidor.
Object.defineProperty(Deno, "serve", { value: () => ({}), configurable: true, writable: true });
const { processar } = await import("../supabase/functions/enviar-lembretes/index.ts");
type Notificacao = Parameters<typeof processar>[0] extends { preparar: () => Promise<(infer N)[]> } ? N : never;

function igual(a: unknown, b: unknown, nome: string) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${nome}: veio ${JSON.stringify(a)}, esperado ${JSON.stringify(b)}`);
}

const G = "gabriel", A = "ana", C = "carla";
const notif = (id: string, usuario: string, extra: Partial<Notificacao> = {}): Notificacao => ({
  n_id: id, n_usuario: usuario, n_tipo: "lembrete", n_titulo: "⏰ Academia", n_corpo: "Está na hora.",
  n_url: "./#/hoje", n_tag: "lembrete-1", n_ttl: 1800, ...extra,
});
const INSCRICOES = [
  { id: "g-celular", usuario_id: G, endpoint: "https://push/g1", p256dh: "p", auth: "a", aparelho: "Android", ultimo_erro: "500: antigo" },
  { id: "g-pc", usuario_id: G, endpoint: "https://push/g2", p256dh: "p", auth: "a", aparelho: "PC Windows", ultimo_erro: null },
  { id: "a-iphone", usuario_id: A, endpoint: "https://push/a1", p256dh: "p", auth: "a", aparelho: "iPhone", ultimo_erro: null },
];

/** Banco e push falsos; `falhar` diz o que cada endpoint responde. */
function falso(fila: Notificacao[], falhar: Record<string, number> = {}) {
  const log = { pedidas: [] as string[][], envios: [] as { endpoint: string; msg: Record<string, string>; opcoes: unknown }[],
    apagadas: [] as string[], erros: [] as [string, string | null][], registros: {} as Record<string, string> };
  const dep = {
    preparar: async () => fila,
    inscricoesDe: async (u: string[]) => { log.pedidas.push(u); return INSCRICOES.filter((i) => u.includes(i.usuario_id)).map((i) => ({ ...i })); },
    enviarPush: async (i: { endpoint: string }, mensagem: string, opcoes: unknown) => {
      const status = falhar[i.endpoint];
      if (status) throw Object.assign(new Error("falhou"), { statusCode: status, body: "corpo do erro" });
      log.envios.push({ endpoint: i.endpoint, msg: JSON.parse(mensagem), opcoes });
    },
    apagarInscricao: async (id: string) => { log.apagadas.push(id); },
    anotarErro: async (id: string, erro: string | null) => { log.erros.push([id, erro]); },
    registrar: async (id: string, texto: string) => { log.registros[id] = texto; },
  };
  return { dep, log };
}

Deno.test("fila vazia: não procura aparelhos", async () => {
  const { dep, log } = falso([]);
  igual(await processar(dep), { notificacoes: 0, envios: 0, falhas: 0, expiradas: 0 }, "resultado");
  igual(log.pedidas.length, 0, "aparelhos pedidos");
});

Deno.test("envia para todos os aparelhos de cada pessoa, com TTL e urgency high", async () => {
  const { dep, log } = falso([notif("n1", G), notif("n2", A, { n_tipo: "incentivo", n_titulo: "Gabriel mandou um incentivo 💛", n_ttl: 5400, n_tag: null })]);
  igual(await processar(dep), { notificacoes: 2, envios: 3, falhas: 0, expiradas: 0 }, "resultado");
  igual(log.pedidas, [[G, A]], "busca os aparelhos das duas pessoas de uma vez");
  igual(log.envios.map((e) => e.endpoint).sort(), ["https://push/a1", "https://push/g1", "https://push/g2"], "aparelhos");
  const ana = log.envios.find((e) => e.endpoint === "https://push/a1")!;
  igual(ana.msg, { titulo: "Gabriel mandou um incentivo 💛", corpo: "Está na hora.", url: "./#/hoje" }, "mensagem (sem tag quando não tem)");
  igual(ana.opcoes, { TTL: 5400, urgency: "high" }, "TTL é a validade que resta");
  igual(log.envios.find((e) => e.endpoint === "https://push/g1")!.msg.tag, "lembrete-1", "tag");
  igual(Object.entries(log.registros).sort(), [["n1", "2 de 2 aparelho(s)"], ["n2", "1 de 1 aparelho(s)"]], "resultado anotado");
  igual(log.erros, [["g-celular", null]], "envio que deu certo limpa o erro antigo do aparelho");
});

Deno.test("404/410: apaga a inscrição uma vez só, mesmo com duas notificações", async () => {
  const { dep, log } = falso([notif("n1", G), notif("n2", G, { n_titulo: "⏰ Ler" })], { "https://push/g2": 410 });
  igual(await processar(dep), { notificacoes: 2, envios: 2, falhas: 0, expiradas: 1 }, "resultado");
  igual(log.apagadas, ["g-pc"], "inscrição expirada apagada");
  igual(Object.values(log.registros), ["1 de 2 aparelho(s)", "1 de 2 aparelho(s)"], "resultado anotado");
});

Deno.test("outro erro: anota no aparelho e segue para os outros", async () => {
  const { dep, log } = falso([notif("n1", G)], { "https://push/g2": 500 });
  igual(await processar(dep), { notificacoes: 1, envios: 1, falhas: 1, expiradas: 0 }, "resultado");
  igual(log.apagadas, [], "não apaga");
  igual(log.erros.find(([id]) => id === "g-pc"), ["g-pc", "500: corpo do erro"], "erro anotado");
});

Deno.test("pessoa sem aparelho: anota 'sem aparelhos'", async () => {
  const { dep, log } = falso([notif("n1", C)]);
  igual(await processar(dep), { notificacoes: 1, envios: 0, falhas: 0, expiradas: 0 }, "resultado");
  igual(log.registros, { n1: "sem aparelhos" }, "resultado anotado");
});
