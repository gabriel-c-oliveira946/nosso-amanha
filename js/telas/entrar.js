// Tela "Entrar / criar conta" (seção 4.1).
import { NOME_APP } from "../config.js";
import { entrar, criarConta } from "../supabase.js";
import { escapar, mensagem, comBotaoOcupado } from "../util.js";

export function mostrar(raiz, ctx) {
  raiz.innerHTML = `
    <header class="capa">
      <img src="icones/icone-192.png" alt="" width="72" height="72">
      <h1>${escapar(NOME_APP)}</h1>
      <p>Hábitos e sonhos, juntinhos.</p>
    </header>

    <div class="abas" role="tablist">
      <button role="tab" id="aba-entrar" aria-selected="true">Entrar</button>
      <button role="tab" id="aba-criar" aria-selected="false">Criar conta</button>
    </div>

    <form id="form" class="cartao" novalidate>
      <label id="campo-nome" hidden>Seu nome
        <input id="nome" autocomplete="given-name" maxlength="60" placeholder="Como quer ser chamado(a)">
      </label>
      <label>E-mail
        <input id="email" type="email" autocomplete="username" inputmode="email" required>
      </label>
      <label>Senha
        <input id="senha" type="password" autocomplete="current-password" minlength="6" required>
      </label>
      <button class="botao" id="enviar" type="submit">Entrar</button>
      <p id="msg" class="msg" role="status"></p>
    </form>`;

  const $ = (id) => raiz.querySelector("#" + id);
  let modo = "entrar";

  function trocarModo(novo) {
    modo = novo;
    $("aba-entrar").setAttribute("aria-selected", modo === "entrar");
    $("aba-criar").setAttribute("aria-selected", modo === "criar");
    $("campo-nome").hidden = modo !== "criar";
    $("senha").autocomplete = modo === "criar" ? "new-password" : "current-password";
    $("enviar").textContent = modo === "criar" ? "Criar conta" : "Entrar";
    mensagem($("msg"), "");
  }
  $("aba-entrar").onclick = () => trocarModo("entrar");
  $("aba-criar").onclick = () => trocarModo("criar");

  $("form").onsubmit = (ev) => {
    ev.preventDefault();
    const nome = $("nome").value.trim();
    const email = $("email").value.trim();
    const senha = $("senha").value;

    if (!email || !senha) return mensagem($("msg"), "Preencha e-mail e senha.", "erro");
    if (modo === "criar" && !nome) return mensagem($("msg"), "Conta pra gente como quer ser chamado(a).", "erro");
    if (modo === "criar" && senha.length < 6) return mensagem($("msg"), "A senha precisa ter pelo menos 6 caracteres.", "erro");

    comBotaoOcupado($("enviar"), modo === "criar" ? "Criando…" : "Entrando…", async () => {
      try {
        if (modo === "entrar") {
          await entrar(email, senha);
          await ctx.recarregar();
        } else {
          const precisaConfirmar = await criarConta(nome, email, senha);
          if (precisaConfirmar) {
            trocarModo("entrar");
            mensagem($("msg"), "Conta criada! Abra o link que enviamos para o seu e-mail e depois volte aqui para entrar.", "ok");
          } else {
            await ctx.recarregar();
          }
        }
      } catch (e) {
        mensagem($("msg"), e.message, "erro");
      }
    });
  };
}
