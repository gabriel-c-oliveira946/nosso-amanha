// Edge Function "enviar-lembretes" (Etapa 3, seção 6).
// Envia tudo o que está na fila "notificacoes": lembretes de hábito, "Anotou
// seus gastos de hoje?", dia do depósito, incentivos, avisos de hábito "Nosso"
// e marco da caixinha atingido (Etapa 5b).
// As regras (quem recebe, quando, validade) ficam no banco, na função
// preparar_notificacoes. Esta função só envia.
//
// Quem chama:
//   * o pg_cron, a cada minuto, com o header x-segredo-cron;
//   * o app, logo depois de um incentivo, de marcar um hábito "Nosso" ou de um
//     movimento na caixinha que pode bater um marco, com o
//     login da pessoa (para o aviso chegar na hora, sem esperar o minuto).
//     Isso só adianta o envio do que já está na fila: é seguro.
// "Verify JWT" fica DESLIGADO no painel: a função confere sozinha.
//
// Segredos necessários (os mesmos da Etapa 0):
//   VAPID_PUBLICA, VAPID_PRIVADA, VAPID_CONTATO, SEGREDO_CRON
// Variáveis automáticas do Supabase: SUPABASE_URL, SUPABASE_SECRET_KEYS

import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// ---- Lógica de envio (sem rede: recebe as dependências, para os testes) ----

export type Notificacao = {
  n_id: string; n_usuario: string; n_tipo: string; n_titulo: string; n_corpo: string;
  n_url: string; n_tag: string | null; n_ttl: number;
};
export type Inscricao = { id: string; usuario_id: string; endpoint: string; p256dh: string; auth: string; aparelho: string | null; ultimo_erro?: string | null };

export type Dependencias = {
  preparar: () => Promise<Notificacao[]>;
  inscricoesDe: (usuarios: string[]) => Promise<Inscricao[]>;
  enviarPush: (inscricao: Inscricao, mensagem: string, opcoes: { TTL: number; urgency: "high" }) => Promise<unknown>;
  apagarInscricao: (id: string) => Promise<void>;
  anotarErro: (id: string, erro: string | null) => Promise<void>;
  registrar: (notificacaoId: string, resultado: string) => Promise<void>;
};

/** Envia a fila. Uma pessoa pode ter vários aparelhos: envia para todos (seção 6). */
export async function processar(d: Dependencias) {
  const fila = await d.preparar();
  if (!fila.length) return { notificacoes: 0, envios: 0, falhas: 0, expiradas: 0 };

  const inscricoes = await d.inscricoesDe([...new Set(fila.map((n) => n.n_usuario))]);
  const apagadas = new Set<string>();
  let envios = 0, falhas = 0, expiradas = 0;

  await Promise.all(fila.map(async (n) => {
    const destinos = inscricoes.filter((i) => i.usuario_id === n.n_usuario);
    const mensagem = JSON.stringify({ titulo: n.n_titulo, corpo: n.n_corpo, url: n.n_url, tag: n.n_tag ?? undefined });
    let ok = 0;
    await Promise.all(destinos.map(async (i) => {
      if (apagadas.has(i.id)) return;
      try {
        // urgency "high": os lembretes precisam chegar na hora (seção 6).
        await d.enviarPush(i, mensagem, { TTL: n.n_ttl, urgency: "high" });
        ok++; envios++;
        if (i.ultimo_erro) { i.ultimo_erro = null; await d.anotarErro(i.id, null); }
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          // A inscrição expirou: apaga (seção 6).
          if (!apagadas.has(i.id)) { apagadas.add(i.id); expiradas++; await d.apagarInscricao(i.id); }
          return;
        }
        falhas++;
        const detalhe = `${status ?? "sem status"}: ${(e as { body?: string }).body ?? (e as Error).message}`;
        console.error(`Falha ao enviar ${n.n_tipo} para ${i.aparelho}:`, detalhe);
        await d.anotarErro(i.id, detalhe.slice(0, 500));
      }
    }));
    await d.registrar(n.n_id, destinos.length ? `${ok} de ${destinos.length} aparelho(s)` : "sem aparelhos");
  }));

  return { notificacoes: fila.length, envios, falhas, expiradas };
}

// ---- Servidor ----

function variavel(nome: string): string {
  const valor = Deno.env.get(nome);
  if (!valor) throw new Error(`Falta o segredo ${nome} nas Edge Functions.`);
  return valor;
}

function chaveSecreta(): string {
  const novas = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (novas) {
    const chaves = JSON.parse(novas) as Record<string, string>;
    if (chaves.default) return chaves.default;
  }
  return variavel("SUPABASE_SERVICE_ROLE_KEY");
}

function resposta(status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return resposta(405, { erro: "Use POST." });

  let banco;
  let segredoCron: string;
  try {
    segredoCron = variavel("SEGREDO_CRON");
    const contato = variavel("VAPID_CONTATO");
    webpush.setVapidDetails(
      contato.startsWith("mailto:") || contato.startsWith("https:") ? contato : `mailto:${contato}`,
      variavel("VAPID_PUBLICA"),
      variavel("VAPID_PRIVADA"),
    );
    banco = createClient(variavel("SUPABASE_URL"), chaveSecreta(), { auth: { persistSession: false } });
  } catch (e) {
    console.error(e);
    return resposta(500, { erro: (e as Error).message });
  }

  // Quem pode chamar: o cron (segredo) ou alguém logado no app.
  if (req.headers.get("x-segredo-cron") !== segredoCron) {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data, error } = token ? await banco.auth.getUser(token) : { data: null, error: true };
    if (error || !data?.user) return resposta(401, { erro: "Não autorizado." });
  }

  try {
    const resultado = await processar({
      async preparar() {
        const { data, error } = await banco.rpc("preparar_notificacoes");
        if (error) throw error;
        return (data ?? []) as Notificacao[];
      },
      async inscricoesDe(usuarios) {
        const { data, error } = await banco.from("inscricoes_push")
          .select("id, usuario_id, endpoint, p256dh, auth, aparelho, ultimo_erro").in("usuario_id", usuarios);
        if (error) throw error;
        return (data ?? []) as Inscricao[];
      },
      enviarPush: (i, mensagem, opcoes) =>
        webpush.sendNotification({ endpoint: i.endpoint, keys: { p256dh: i.p256dh, auth: i.auth } }, mensagem, opcoes),
      async apagarInscricao(id) {
        await banco.from("inscricoes_push").delete().eq("id", id);
      },
      async anotarErro(id, erro) {
        await banco.from("inscricoes_push").update({ ultimo_erro: erro }).eq("id", id);
      },
      async registrar(id, texto) {
        await banco.rpc("registrar_envio", { p_id: id, p_resultado: texto });
      },
    });
    return resposta(200, resultado);
  } catch (e) {
    console.error(e);
    return resposta(500, { erro: (e as Error).message ?? String(e) });
  }
});
