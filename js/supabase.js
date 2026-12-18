// Módulo único para falar com o Supabase. As telas importam daqui, nunca
// criam outro cliente.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_CHAVE_PUBLICA } from "./config.js";

export const supabase = createClient(SUPABASE_URL, SUPABASE_CHAVE_PUBLICA);

// ---- Login ----

export async function usuarioAtual() {
  const { data } = await supabase.auth.getSession();
  return data.session?.user ?? null;
}

export async function entrar(email, senha) {
  const { error } = await supabase.auth.signInWithPassword({ email, password: senha });
  if (error) throw new Error(traduzirErro(error.message));
}

export async function sair() {
  await supabase.auth.signOut();
}

// ---- Inscrições de push ----

/** Salva (ou atualiza) a inscrição deste aparelho para o usuário logado. */
export async function salvarInscricao(inscricao, aparelho) {
  const { endpoint, keys } = inscricao.toJSON();
  const { error } = await supabase
    .from("inscricoes_push")
    .upsert(
      { endpoint, p256dh: keys.p256dh, auth: keys.auth, aparelho, ultimo_erro: null },
      { onConflict: "endpoint" },
    );
  if (error) throw new Error(traduzirErro(error.message));
}

export async function minhasInscricoes() {
  const { data, error } = await supabase
    .from("inscricoes_push")
    .select("aparelho, criado_em, ultimo_erro")
    .order("criado_em");
  if (error) throw new Error(traduzirErro(error.message));
  return data;
}

function traduzirErro(msg) {
  if (/invalid login credentials/i.test(msg)) return "E-mail ou senha incorretos.";
  if (/row-level security/i.test(msg))
    return "Este aparelho já está ligado a outra conta. Saia dela ou desative as notificações lá primeiro.";
  return msg;
}
