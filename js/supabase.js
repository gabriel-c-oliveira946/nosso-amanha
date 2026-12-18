// Módulo único para falar com o Supabase. As telas importam daqui, nunca
// criam outro cliente nem chamam o Supabase direto.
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
  if (error) throw traduzir(error);
}

/** Cria a conta. Devolve true se a pessoa precisa confirmar o e-mail antes de entrar. */
export async function criarConta(nome, email, senha) {
  const { data, error } = await supabase.auth.signUp({
    email,
    password: senha,
    options: {
      data: { nome },
      emailRedirectTo: location.origin + location.pathname,
    },
  });
  if (error) throw traduzir(error);
  // Com "Confirm email" ligado, o Supabase não devolve sessão. Se o e-mail já
  // existir, ele devolve um usuário sem identidades (para não revelar a conta).
  if (data.user && data.user.identities?.length === 0) {
    throw new Error("Já existe uma conta com este e-mail. Tente entrar.");
  }
  return !data.session;
}

export async function sair() {
  await supabase.auth.signOut();
}

// ---- Perfil ----

export async function carregarPerfil(usuarioId) {
  const { data, error } = await supabase
    .from("perfis")
    .select("id, nome, fuso_horario")
    .eq("id", usuarioId)
    .single();
  if (error) throw traduzir(error);
  return data;
}

export async function salvarPerfil(usuarioId, { nome, fuso_horario }) {
  const { data, error } = await supabase
    .from("perfis")
    .update({ nome, fuso_horario })
    .eq("id", usuarioId)
    .select("id, nome, fuso_horario")
    .single();
  if (error) throw traduzir(error);
  return data;
}

// ---- Grupo ----

/** O grupo da pessoa (versão 1: um só) e seus membros, ou null. */
export async function carregarMeuGrupo(usuarioId) {
  const { data: meu, error } = await supabase
    .from("membros_grupo")
    .select("grupo_id")
    .eq("usuario_id", usuarioId)
    .order("entrou_em")
    .limit(1)
    .maybeSingle();
  if (error) throw traduzir(error);
  if (!meu) return null;

  const [grupo, membros] = await Promise.all([
    supabase.from("grupos").select("id, nome, codigo_convite").eq("id", meu.grupo_id).single(),
    supabase
      .from("membros_grupo")
      .select("usuario_id, entrou_em, perfil:perfis(nome)")
      .eq("grupo_id", meu.grupo_id)
      .order("entrou_em"),
  ]);
  if (grupo.error) throw traduzir(grupo.error);
  if (membros.error) throw traduzir(membros.error);

  return {
    ...grupo.data,
    membros: membros.data.map((m) => ({ id: m.usuario_id, nome: m.perfil?.nome || "", entrou_em: m.entrou_em })),
  };
}

export async function criarGrupo(nome) {
  const { data, error } = await supabase.rpc("criar_grupo", { p_nome: nome || null });
  if (error) throw traduzir(error);
  return data;
}

export async function entrarNoGrupo(codigo) {
  const { data, error } = await supabase.rpc("entrar_no_grupo", { p_codigo: codigo });
  if (error) throw traduzir(error);
  return data;
}

export async function renomearGrupo(grupoId, nome) {
  const { error } = await supabase.from("grupos").update({ nome }).eq("id", grupoId);
  if (error) throw traduzir(error);
}

// ---- Inscrições de push ----

/** Salva (ou atualiza) a inscrição deste aparelho para quem está logado. */
export async function salvarInscricao(inscricao, aparelho) {
  const { endpoint, keys } = inscricao.toJSON();
  const { error } = await supabase
    .from("inscricoes_push")
    .upsert(
      { endpoint, p256dh: keys.p256dh, auth: keys.auth, aparelho, ultimo_erro: null },
      { onConflict: "endpoint" },
    );
  if (error) throw traduzir(error);
}

export async function apagarInscricao(endpoint) {
  const { error } = await supabase.from("inscricoes_push").delete().eq("endpoint", endpoint);
  if (error) throw traduzir(error);
}

export async function minhasInscricoes() {
  const { data, error } = await supabase
    .from("inscricoes_push")
    .select("endpoint, aparelho, criado_em, ultimo_erro")
    .order("criado_em");
  if (error) throw traduzir(error);
  return data;
}

/** Pede ao servidor um push de teste para todos os meus aparelhos. */
export async function enviarTeste() {
  const { data, error } = await supabase.functions.invoke("enviar-teste", { body: {} });
  if (error) {
    let detalhe = error.message;
    try {
      detalhe = (await error.context.json()).erro ?? detalhe;
    } catch { /* resposta sem JSON */ }
    throw new Error("O servidor não conseguiu enviar: " + detalhe);
  }
  return data;
}

// ---- Erros em português ----

const ERROS = [
  [/invalid login credentials/i, "E-mail ou senha incorretos."],
  [/email not confirmed/i, "Falta confirmar o e-mail. Abra o link que chegou na sua caixa de entrada."],
  [/password should be at least/i, "A senha precisa ter pelo menos 6 caracteres."],
  [/user already registered/i, "Já existe uma conta com este e-mail. Tente entrar."],
  [/rate limit|too many requests/i, "Muitas tentativas seguidas. Espere alguns minutos e tente de novo."],
  [/unable to validate email|invalid format/i, "Este e-mail não parece válido."],
  [/failed to fetch|network/i, "Sem conexão com o servidor. Confira a internet e tente de novo."],
  [/codigo_invalido/, "Não achamos esse código. Confira as letras e números."],
  [/grupo_cheio/, "Esse espaço já tem duas pessoas."],
  [/ja_tem_grupo/, "Você já participa de um espaço."],
  [/sem_login/, "Faça login de novo."],
  [/row-level security/i, "Este aparelho já está ligado a outra conta. Saia dela primeiro."],
];

function traduzir(erro) {
  const texto = erro?.message ?? String(erro);
  const achado = ERROS.find(([padrao]) => padrao.test(texto));
  return new Error(achado ? achado[1] : texto);
}
