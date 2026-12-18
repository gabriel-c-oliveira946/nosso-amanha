// Edge Function "push-teste" (Etapa 0).
// Chamada pelo pg_cron a cada minuto: envia um push de teste para TODAS as
// inscrições da tabela inscricoes_push e apaga as que expiraram (404/410).
//
// Biblioteca: npm:web-push 3.6.7, testada no Deno 2.1 e 2.9 (cifra aes128gcm,
// assinatura VAPID, TTL, urgency e erro 410 conferidos).
//
// Segredos necessários (Edge Functions > Secrets):
//   VAPID_PUBLICA, VAPID_PRIVADA, VAPID_CONTATO, SEGREDO_CRON
// Variáveis automáticas do Supabase: SUPABASE_URL, SUPABASE_SECRET_KEYS

import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const FUSO_PADRAO = "America/Bahia";

function variavel(nome: string): string {
  const valor = Deno.env.get(nome);
  if (!valor) throw new Error(`Falta o segredo ${nome} nas Edge Functions.`);
  return valor;
}

// Chave secreta nova (sb_secret_...). A antiga service_role é só um plano B,
// porque as chaves antigas serão desativadas em 2027.
function chaveSecreta(): string {
  const novas = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (novas) {
    const chaves = JSON.parse(novas) as Record<string, string>;
    if (chaves.default) return chaves.default;
  }
  return variavel("SUPABASE_SERVICE_ROLE_KEY");
}

function resposta(status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo, null, 2), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

Deno.serve(async (req) => {
  let segredoCron: string;
  let banco;
  try {
    segredoCron = variavel("SEGREDO_CRON");
    const contato = variavel("VAPID_CONTATO");
    webpush.setVapidDetails(
      contato.startsWith("mailto:") || contato.startsWith("https:") ? contato : `mailto:${contato}`,
      variavel("VAPID_PUBLICA"),
      variavel("VAPID_PRIVADA"),
    );
    banco = createClient(variavel("SUPABASE_URL"), chaveSecreta(), {
      auth: { persistSession: false },
    });
  } catch (e) {
    console.error(e);
    return resposta(500, { erro: (e as Error).message });
  }

  // Só o pg_cron (que conhece o segredo) pode disparar envios.
  if (req.headers.get("x-segredo-cron") !== segredoCron) {
    return resposta(401, { erro: "Não autorizado." });
  }

  const { data: inscricoes, error } = await banco
    .from("inscricoes_push")
    .select("id, endpoint, p256dh, auth, aparelho, ultimo_erro");
  if (error) {
    console.error(error);
    return resposta(500, { erro: error.message });
  }

  const hora = new Intl.DateTimeFormat("pt-BR", {
    timeZone: FUSO_PADRAO,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());

  const mensagem = JSON.stringify({
    titulo: "Teste do servidor",
    corpo: `Chegou! Enviado pelo Supabase às ${hora}.`,
    url: "./",
  });

  const resultados = await Promise.all(
    (inscricoes ?? []).map(async (i) => {
      try {
        const r = await webpush.sendNotification(
          { endpoint: i.endpoint, keys: { p256dh: i.p256dh, auth: i.auth } },
          mensagem,
          { TTL: 30 * 60, urgency: "high" },
        );
        if (i.ultimo_erro) {
          await banco.from("inscricoes_push").update({ ultimo_erro: null }).eq("id", i.id);
        }
        return { aparelho: i.aparelho, status: r.statusCode };
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          // Inscrição expirada: apagar.
          await banco.from("inscricoes_push").delete().eq("id", i.id);
          return { aparelho: i.aparelho, status, acao: "inscrição expirada apagada" };
        }
        const detalhe = `${status ?? "sem status"}: ${(e as { body?: string }).body ?? (e as Error).message}`;
        console.error(`Falha ao enviar para ${i.aparelho}:`, detalhe);
        await banco.from("inscricoes_push").update({ ultimo_erro: detalhe.slice(0, 500) }).eq("id", i.id);
        return { aparelho: i.aparelho, status, erro: detalhe };
      }
    }),
  );

  console.log(`push-teste ${hora}:`, JSON.stringify(resultados));
  return resposta(200, { hora, enviados: resultados.length, resultados });
});
