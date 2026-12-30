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

const CAMPOS_PERFIL =
  "id, nome, fuso_horario, lembrete_gastos, lembrete_gastos_horario, avisar_habito_nosso, dia_deposito";

export async function carregarPerfil(usuarioId) {
  const { data, error } = await supabase
    .from("perfis")
    .select(CAMPOS_PERFIL)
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
    .select(CAMPOS_PERFIL)
    .single();
  if (error) throw traduzir(error);
  return data;
}

/**
 * Preferências de lembretes e avisos (Etapa 3). Só os campos passados mudam:
 * lembrete_gastos, lembrete_gastos_horario ("21:00"), avisar_habito_nosso,
 * dia_deposito (1 a 31 ou null).
 */
export async function salvarPreferencias(usuarioId, campos) {
  const { data, error } = await supabase
    .from("perfis")
    .update(campos)
    .eq("id", usuarioId)
    .select(CAMPOS_PERFIL)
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
      .select("usuario_id, entrou_em, perfil:perfis(nome, fuso_horario)")
      .eq("grupo_id", meu.grupo_id)
      .order("entrou_em"),
  ]);
  if (grupo.error) throw traduzir(grupo.error);
  if (membros.error) throw traduzir(membros.error);

  return {
    ...grupo.data,
    membros: membros.data.map((m) => ({
      id: m.usuario_id,
      nome: m.perfil?.nome || "",
      fuso_horario: m.perfil?.fuso_horario || "America/Bahia",
      entrou_em: m.entrou_em,
    })),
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

/**
 * Pede ao servidor para enviar agora o que está na fila (incentivo, hábito
 * "Nosso" concluído ou criado). Sem isso, o envio sai no minuto seguinte,
 * pelo cron. Não espera nem mostra erro: é só para adiantar.
 */
export function enviarAvisosAgora() {
  supabase.functions.invoke("enviar-lembretes", { body: {} }).catch(() => {});
}

// ---- Hábitos ----

const CAMPOS_HABITO =
  "id, criado_em, criado_por, nome, tipo, ativo, " +
  "participantes:habito_participantes(usuario_id, criado_em, frequencia, vezes_semana, dias_semana, horarios, lembrete, detalhe, comeca_em, medida, meta_dia, unidade)";

/** Todos os hábitos do grupo (ativos e arquivados), com os participantes. */
export async function carregarHabitos(grupoId) {
  const { data, error } = await supabase
    .from("habitos")
    .select(CAMPOS_HABITO)
    .eq("grupo_id", grupoId)
    .order("criado_em");
  if (error) throw traduzir(error);
  return data;
}

export async function carregarHabito(habitoId) {
  const { data, error } = await supabase
    .from("habitos")
    .select(CAMPOS_HABITO)
    .eq("id", habitoId)
    .maybeSingle();
  if (error) throw traduzir(error);
  return data;
}

/** Registros ("feito") dos hábitos dados, de `desde` (AAAA-MM-DD) em diante. */
export async function carregarRegistros(habitoIds, desde) {
  if (!habitoIds.length) return [];
  const { data, error } = await supabase
    .from("habito_registros")
    .select("habito_id, usuario_id, data, quantidade, meta")
    .in("habito_id", habitoIds)
    .gte("data", desde)
    .order("data", { ascending: false })
    .limit(1000);
  if (error) throw traduzir(error);
  return data;
}

/**
 * Cria (id nulo) ou edita um hábito. participantes: [{ usuario_id,
 * frequencia ("dias" | "semana"), vezes_semana, dias_semana, horarios (até 5),
 * lembrete, detalhe, comeca_em ("AAAA-MM-DD" ou null) }]. Devolve o id.
 */
export async function salvarHabito({ id, nome, tipo, participantes }) {
  const { data, error } = await supabase.rpc("salvar_habito", {
    p_habito: id ?? null,
    p_nome: nome,
    p_tipo: tipo,
    p_participantes: participantes,
  });
  if (error) throw traduzir(error);
  return data;
}

/** Arquiva (ativo = false) ou reativa um hábito. */
export async function definirHabitoAtivo(habitoId, ativo) {
  const { error } = await supabase.rpc("definir_habito_ativo", { p_habito: habitoId, p_ativo: ativo });
  if (error) throw traduzir(error);
}

/** Marca como feito no dia (AAAA-MM-DD). Marcar de novo não dá erro. */
export async function marcarFeito(habitoId, data) {
  const { error } = await supabase
    .from("habito_registros")
    .upsert({ habito_id: habitoId, data }, { onConflict: "habito_id,usuario_id,data", ignoreDuplicates: true });
  if (error) throw traduzirMarcacao(error);
}

/** Incentivos que eu dei desde uma data (para mostrar "Incentivo enviado"). */
export async function carregarMeusIncentivos(usuarioId, desde) {
  const { data, error } = await supabase
    .from("incentivos")
    .select("habito_id, para_usuario, data")
    .eq("de_usuario", usuarioId)
    .gte("data", desde);
  if (error) throw traduzir(error);
  return data;
}

/** "Dar um incentivo": no máximo 1 por hábito por dia (o banco garante). */
export async function darIncentivo(habitoId, paraUsuario) {
  const { error } = await supabase.from("incentivos").insert({ habito_id: habitoId, para_usuario: paraUsuario });
  if (error) {
    if (error.code === "23505") throw new Error("Você já mandou um incentivo neste hábito hoje. 💛");
    throw traduzir(error);
  }
  enviarAvisosAgora();
}

export async function desmarcarFeito(habitoId, usuarioId, data) {
  const { error } = await supabase
    .from("habito_registros")
    .delete()
    .eq("habito_id", habitoId)
    .eq("usuario_id", usuarioId)
    .eq("data", data);
  if (error) throw traduzirMarcacao(error);
}

/**
 * Hábito de quantidade (Etapa 5.1): soma (+1) ou tira (−1) no dia. Devolve
 * a quantidade nova do dia (0 = apagou o registro).
 */
export async function ajustarQuantidade(habitoId, data, delta) {
  const { data: quantidade, error } = await supabase
    .rpc("ajustar_quantidade", { p_habito: habitoId, p_data: data, p_delta: delta });
  if (error) throw traduzir(error);
  return quantidade;
}

/** "Fiz ontem" num hábito de quantidade: completa a meta do dia. */
export async function completarQuantidade(habitoId, data) {
  const { data: quantidade, error } = await supabase
    .rpc("completar_quantidade", { p_habito: habitoId, p_data: data });
  if (error) throw traduzir(error);
  return quantidade;
}

function traduzirMarcacao(erro) {
  if (/row-level security/i.test(erro?.message ?? "")) {
    return new Error("Só dá para marcar hoje ou ontem. Se virou o dia, puxe a tela para atualizar.");
  }
  return traduzir(erro);
}

// ---- Dinheiro: plano do mês, gastos fixos e gastos ----
// Cada pessoa escreve só nos próprios dados (o banco garante); lê os do grupo.

const CAMPOS_PLANO = "id, usuario_id, mes, renda, promessa_tipo, promessa_valor, conferido";

/** Plano mais recente da pessoa até o mês dado ("AAAA-MM-01"), ou null. */
export async function carregarPlanoAte(usuarioId, mes) {
  const { data, error } = await supabase
    .from("planos_mes")
    .select(CAMPOS_PLANO)
    .eq("usuario_id", usuarioId)
    .lte("mes", mes)
    .order("mes", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw traduzir(error);
  return data;
}

/**
 * Meu plano do mês. Se ainda não existe, copia o do mês anterior mais recente
 * (seção 5.1) marcado como "não conferido". Devolve null se nunca fiz plano.
 */
export async function garantirMeuPlano(usuarioId, mes) {
  const ultimo = await carregarPlanoAte(usuarioId, mes);
  if (!ultimo || ultimo.mes === mes) return ultimo;
  const { error } = await supabase.from("planos_mes").upsert(
    { mes, renda: ultimo.renda, promessa_tipo: ultimo.promessa_tipo, promessa_valor: ultimo.promessa_valor, conferido: false },
    { onConflict: "usuario_id,mes", ignoreDuplicates: true },
  );
  if (error) throw traduzir(error);
  return carregarPlanoAte(usuarioId, mes);
}

/** Salva renda e promessa do mês (e marca como conferido). */
export async function salvarPlano(mes, { renda, promessa_tipo, promessa_valor }) {
  const { data, error } = await supabase
    .from("planos_mes")
    .upsert({ mes, renda, promessa_tipo, promessa_valor, conferido: true }, { onConflict: "usuario_id,mes" })
    .select(CAMPOS_PLANO)
    .single();
  if (error) throw traduzir(error);
  return data;
}

export async function carregarFixos(usuarioId) {
  const { data, error } = await supabase
    .from("gastos_fixos")
    .select("id, usuario_id, nome, valor, ativo, criado_em")
    .eq("usuario_id", usuarioId)
    .order("criado_em");
  if (error) throw traduzir(error);
  return data;
}

/** Cria (sem id) ou edita um gasto fixo meu. */
export async function salvarFixo({ id, nome, valor, ativo = true }) {
  const consulta = id
    ? supabase.from("gastos_fixos").update({ nome, valor, ativo }).eq("id", id)
    : supabase.from("gastos_fixos").insert({ nome, valor, ativo });
  const { error } = await consulta;
  if (error) throw traduzir(error);
}

export async function apagarFixo(id) {
  const { error } = await supabase.from("gastos_fixos").delete().eq("id", id);
  if (error) throw traduzir(error);
}

/** Gastos da pessoa entre duas datas (inclusive), mais recentes primeiro. */
export async function carregarGastos(usuarioId, desde, ate) {
  const { data, error } = await supabase
    .from("gastos")
    .select("id, usuario_id, valor, categoria, descricao, data, criado_em")
    .eq("usuario_id", usuarioId)
    .gte("data", desde)
    .lte("data", ate)
    .order("data", { ascending: false })
    .order("criado_em", { ascending: false });
  if (error) throw traduzir(error);
  return data;
}

/** Anota (sem id) ou edita um gasto meu. */
export async function salvarGasto({ id, valor, categoria, descricao, data }) {
  const linha = { valor, categoria: categoria || null, descricao: descricao || null, data };
  const consulta = id
    ? supabase.from("gastos").update(linha).eq("id", id)
    : supabase.from("gastos").insert(linha);
  const { error } = await consulta;
  if (error) throw traduzir(error);
}

export async function apagarGasto(id) {
  const { error } = await supabase.from("gastos").delete().eq("id", id);
  if (error) throw traduzir(error);
}

// ---- Entradas extras do mês (Etapa 4.2) ----

/** Entradas de uma pessoa entre duas datas (inclusive), mais recentes primeiro. */
export async function carregarEntradas(usuarioId, desde, ate) {
  const { data, error } = await supabase
    .from("entradas")
    .select("id, valor, descricao, data, criado_em")
    .eq("usuario_id", usuarioId)
    .gte("data", desde)
    .lte("data", ate)
    .order("data", { ascending: false })
    .order("criado_em", { ascending: false });
  if (error) throw traduzir(error);
  return data;
}

export async function salvarEntrada({ id, valor, descricao, data }) {
  const linha = { valor, descricao: descricao || null, data };
  const { error } = id
    ? await supabase.from("entradas").update(linha).eq("id", id)
    : await supabase.from("entradas").insert(linha);
  if (error) throw traduzir(error);
}

export async function apagarEntrada(id) {
  const { error } = await supabase.from("entradas").delete().eq("id", id);
  if (error) throw traduzir(error);
}

// ---- Caixinha do casal (Etapa 5a) ----
// Uma por grupo. Os dois veem tudo; cada um registra e edita só os próprios
// movimentos (o banco garante). Caixinha e meta mensal mudam pela função
// salvar_caixinha, que guarda o histórico da meta mês a mês.

/** A caixinha do meu grupo, com as metas mensais, ou null se ainda não existe. */
export async function carregarCaixinha() {
  const { data, error } = await supabase
    .from("caixinhas")
    .select("id, nome, meta_total, prazo, inicio, metas:metas_mensais(mes, valor)")
    .limit(1)
    .maybeSingle();
  if (error) throw traduzir(error);
  return data;
}

/** Cria ou edita a caixinha. meta_mensal null = sem meta. Valores em reais. */
export async function salvarCaixinha({ nome, meta_total, prazo, meta_mensal }) {
  const { data, error } = await supabase.rpc("salvar_caixinha", {
    p_nome: nome, p_meta_total: meta_total, p_prazo: prazo || null, p_meta_mensal: meta_mensal ?? null,
  });
  if (error) throw traduzir(error);
  return data;
}

/** Todos os movimentos da caixinha, mais recentes primeiro. */
export async function carregarMovimentos(caixinhaId) {
  const { data, error } = await supabase
    .from("depositos")
    .select("id, usuario_id, valor, tipo, data, obs, inicial, criado_em")
    .eq("caixinha_id", caixinhaId)
    .order("data", { ascending: false })
    .order("criado_em", { ascending: false });
  if (error) throw traduzir(error);
  return data;
}

/**
 * Registra (sem id) ou edita um movimento meu. tipo: "deposito" |
 * "rendimento" | "retirada" (não muda depois de registrado).
 */
export async function salvarMovimento({ id, caixinha_id, valor, tipo, data, obs }) {
  const { error } = id
    ? await supabase.from("depositos").update({ valor, data, obs: obs || null }).eq("id", id)
    : await supabase.from("depositos").insert({ caixinha_id, valor, tipo, data, obs: obs || null });
  if (error) throw traduzir(error);
}

export async function apagarMovimento(id) {
  const { error } = await supabase.from("depositos").delete().eq("id", id);
  if (error) throw traduzir(error);
}

/** Depósitos de uma pessoa entre duas datas que contam como "guardado" (para o "Posso gastar"). */
export async function carregarGuardado(usuarioId, desde, ate) {
  const { data, error } = await supabase
    .from("depositos")
    .select("valor, data")
    .eq("usuario_id", usuarioId)
    .eq("tipo", "deposito")
    .eq("inicial", false)
    .gte("data", desde)
    .lte("data", ate);
  if (error) throw traduzir(error);
  return data;
}

// ---- Marcos com mensagem secreta (Etapa 5b) ----
// A mensagem não pode ser lida direto na tabela: vem da função ver_marcos,
// que a esconde do parceiro até o marco ser atingido (seção 7).

/** Marcos da caixinha, do menor para o maior. mensagem = null se ainda é segredo. */
export async function verMarcos(caixinhaId) {
  const { data, error } = await supabase.rpc("ver_marcos", { p_caixinha: caixinhaId });
  if (error) throw traduzir(error);
  return data ?? [];
}

/** Cria (sem id) ou edita um marco meu ainda não atingido. Valor em reais. */
export async function salvarMarco({ id, caixinha_id, valor, mensagem }) {
  if (!id) {
    // Sem .select(): a coluna mensagem não pode ser lida de volta.
    const { error } = await supabase.from("marcos").insert({ caixinha_id, valor, mensagem });
    if (error) throw traduzir(error);
    return;
  }
  const { data, error } = await supabase.from("marcos").update({ valor, mensagem }).eq("id", id).select("id");
  if (error) throw traduzir(error);
  if (!data?.length) throw new Error(MARCO_FECHADO);
}

/**
 * Apaga um marco meu, atingido ou não. Pela função apagar_marco: se não der,
 * o banco diz o motivo (não achou, ou é de outra pessoa).
 */
export async function apagarMarco(id) {
  const { error } = await supabase.rpc("apagar_marco", { p_marco: id });
  if (error) throw traduzir(error);
}

// O banco não deixa editar um marco já atingido: a mudança não acha a linha.
const MARCO_FECHADO = "Esse marco já foi atingido e não muda mais. Atualize a tela.";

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
  [/nome_vazio/, "Dê um nome ao hábito."],
  [/dias_vazios/, "Escolha pelo menos um dia da semana."],
  [/vezes_invalidas/, "Escolha de 1 a 7 vezes por semana."],
  [/comeca_em_invalida/, "A data de início não é válida. Escolha outra (ou deixe em branco)."],
  [/meta_invalida/, "A meta do dia precisa ser um número inteiro de 1 a 1000."],
  [/unidade_vazia/, "Diga a unidade da meta (ex.: copos, páginas, minutos)."],
  [/medida_invalida/, "Escolha como marcar: “Sim ou não” ou “Quantidade”."],
  [/habito_sem_quantidade/, "Este hábito é de marcar “sim ou não”. Atualize a tela."],
  [/so_hoje_ou_ontem/, "Só dá para marcar hoje ou ontem. Se virou o dia, puxe a tela para atualizar."],
  [/quantidade_invalida/, "Não deu para somar. Tente de novo."],
  [/frequencia_invalida/, "Escolha a frequência do hábito."],
  [/so_o_dono_muda_tipo/, "Só quem criou o hábito pode mudar entre “Só meu” e “Nosso”."],
  [/so_o_dono_edita/, "Esse hábito é só do seu par: só ele(a) pode mudar."],
  [/habito_nao_encontrado/, "Não achamos esse hábito. Ele pode ter sido apagado."],
  [/participantes_invalidos/, "Confira quem participa do hábito e tente de novo."],
  [/sem_grupo/, "Entre num espaço antes de criar hábitos."],
  [/meta_total_invalida/, "Digite a meta total da caixinha."],
  [/meta_mensal_invalida/, "A meta mensal precisa ser maior que zero (ou deixe em branco)."],
  [/marco_nao_encontrado/, "Não achamos esse marco. Talvez já tenha sido apagado: atualize a tela."],
  [/marco_de_outra_pessoa/, "Só quem escreveu o marco pode apagar."],
  [/marco_valor_ja_atingido/, "Vocês já chegaram a esse valor antes. Escolha outro valor para o marco."],
  [/marco_ja_atingido/, "A caixinha já passou desse valor. Escolha um valor maior que o que vocês têm hoje."],
  [/marco_acima_da_meta/, "O marco precisa ser no máximo a meta total. Para ir além, aumente a meta em “Editar meta”."],
  [/marcos_mensagem_check/, "Escreva a mensagem (até 2.000 letras)."],
  [/row-level security policy for table "marcos"/i, "Não deu para salvar o marco. Atualize a tela e tente de novo."],
  [/row-level security policy for table "depositos"/i, "Não deu para registrar na caixinha. Atualize a tela e tente de novo."],
  [/row-level security/i, "Este aparelho já está ligado a outra conta. Saia dela primeiro."],
];

function traduzir(erro) {
  const texto = erro?.message ?? String(erro);
  const achado = ERROS.find(([padrao]) => padrao.test(texto));
  return new Error(achado ? achado[1] : texto);
}
