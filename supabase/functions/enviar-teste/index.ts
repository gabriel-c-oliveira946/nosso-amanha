// Edge Function "enviar-teste" (Etapa 1): botão "Enviar teste" dos Ajustes.
// Envia um push só para os aparelhos de quem tocou no botão.
// Quem chama é o navegador, com o login da pessoa (Authorization: Bearer <token>).
// "Verify JWT" fica DESLIGADO no painel: a função confere o login sozinha.
//
// Segredos necessários (já cadastrados na Etapa 0):
//   VAPID_PUBLICA, VAPID_PRIVADA, VAPID_CONTATO
// Variáveis automáticas do Supabase: SUPABASE_URL, SUPABASE_SECRET_KEYS

import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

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
  try {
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

  // Quem está pedindo? (confere o token de login com o Supabase Auth)
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: quem, error: erroLogin } = await banco.auth.getUser(token);
  if (erroLogin || !quem?.user) return resposta(401, { erro: "Faça login de novo." });
  const usuarioId = quem.user.id;

  const [{ data: inscricoes, error }, { data: perfil }] = await Promise.all([
    banco.from("inscricoes_push").select("id, endpoint, p256dh, auth, aparelho, ultimo_erro").eq("usuario_id", usuarioId),
    banco.from("perfis").select("nome, fuso_horario").eq("id", usuarioId).maybeSingle(),
  ]);
  if (error) {
    console.error(error);
    return resposta(500, { erro: error.message });
  }
  if (!inscricoes?.length) {
    return resposta(200, { enviados: 0, resultados: [] });
  }

  let hora: string;
  try {
    hora = new Intl.DateTimeFormat("pt-BR", {
      timeZone: perfil?.fuso_horario || "America/Bahia",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date());
  } catch {
    hora = "";
  }

  const mensagem = JSON.stringify({
    titulo: "Notificações funcionando ✨",
    corpo: `${perfil?.nome ? perfil.nome + ", tudo" : "Tudo"} certo por aqui! Teste enviado ${hora ? "às " + hora : "agora"}.`,
    url: "./#/ajustes",
    tag: "teste",
  });

  const resultados = await Promise.all(
    inscricoes.map(async (i) => {
      try {
        const r = await webpush.sendNotification(
          { endpoint: i.endpoint, keys: { p256dh: i.p256dh, auth: i.auth } },
          mensagem,
          { TTL: 10 * 60, urgency: "high" },
        );
        if (i.ultimo_erro) await banco.from("inscricoes_push").update({ ultimo_erro: null }).eq("id", i.id);
        return { aparelho: i.aparelho, ok: true, status: r.statusCode };
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await banco.from("inscricoes_push").delete().eq("id", i.id);
          return { aparelho: i.aparelho, ok: false, status, expirada: true };
        }
        const detalhe = `${status ?? "sem status"}: ${(e as { body?: string }).body ?? (e as Error).message}`;
        console.error(`Falha ao enviar para ${i.aparelho}:`, detalhe);
        await banco.from("inscricoes_push").update({ ultimo_erro: detalhe.slice(0, 500) }).eq("id", i.id);
        return { aparelho: i.aparelho, ok: false, status, erro: detalhe };
      }
    }),
  );

  return resposta(200, { enviados: resultados.filter((r) => r.ok).length, resultados });
});
