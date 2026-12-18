// Primeiro acesso de uma conta sem nome (ex.: contas criadas pelo painel na Etapa 0).
import { salvarPerfil } from "../supabase.js";
import { mensagem, comBotaoOcupado } from "../util.js";

export function mostrar(raiz, ctx) {
  raiz.innerHTML = `
    <header class="capa">
      <h1>Que bom ter você aqui!</h1>
      <p>Como você quer ser chamado(a) no app?</p>
    </header>
    <form id="form" class="cartao">
      <label>Seu nome
        <input id="nome" autocomplete="given-name" maxlength="60" required>
      </label>
      <button class="botao" id="salvar" type="submit">Continuar</button>
      <p id="msg" class="msg" role="status"></p>
    </form>`;

  const $ = (id) => raiz.querySelector("#" + id);
  $("nome").focus();

  $("form").onsubmit = (ev) => {
    ev.preventDefault();
    const nome = $("nome").value.trim();
    if (!nome) return mensagem($("msg"), "Escreva um nome, pode ser apelido.", "erro");
    comBotaoOcupado($("salvar"), "Salvando…", async () => {
      try {
        ctx.perfil = await salvarPerfil(ctx.usuario.id, { nome, fuso_horario: ctx.perfil.fuso_horario });
        await ctx.recarregar();
      } catch (e) {
        mensagem($("msg"), e.message, "erro");
      }
    });
  };
}
