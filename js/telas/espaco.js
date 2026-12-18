// Depois do primeiro login: "Criar nosso espaço" ou "Entrar com código" (seção 4.1).
import { criarGrupo, entrarNoGrupo } from "../supabase.js";
import { escapar, mensagem, comBotaoOcupado } from "../util.js";
import { blocoConvite, ligarBlocoConvite } from "./convite.js";

export function mostrar(raiz, ctx) {
  raiz.innerHTML = `
    <header class="capa">
      <h1>Oi, ${escapar(ctx.perfil.nome)}!</h1>
      <p>Agora é hora de juntar vocês dois num espaço só.</p>
    </header>

    <form id="form-criar" class="cartao">
      <h2>Criar nosso espaço</h2>
      <p class="suave">Você cria e recebe um código para mandar para o seu par.</p>
      <label>Nome do espaço <span class="suave">(opcional)</span>
        <input id="nome-espaco" maxlength="60" placeholder="Ex.: Gabriel e Ana">
      </label>
      <button class="botao" id="criar" type="submit">Criar nosso espaço</button>
      <p id="msg-criar" class="msg" role="status"></p>
    </form>

    <form id="form-entrar" class="cartao">
      <h2>Entrar com código</h2>
      <p class="suave">Seu par já criou? Digite o código de 6 letras e números.</p>
      <label>Código
        <input id="codigo" class="campo-codigo" maxlength="8" autocomplete="off" autocapitalize="characters"
               spellcheck="false" placeholder="ABC234">
      </label>
      <button class="botao" id="entrar" type="submit">Entrar no espaço</button>
      <p id="msg-entrar" class="msg" role="status"></p>
    </form>

    <button class="botao secundario" id="sair">Sair da conta</button>`;

  const $ = (id) => raiz.querySelector("#" + id);

  $("codigo").oninput = () => {
    $("codigo").value = $("codigo").value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  };

  $("form-criar").onsubmit = (ev) => {
    ev.preventDefault();
    comBotaoOcupado($("criar"), "Criando…", async () => {
      try {
        const grupo = await criarGrupo($("nome-espaco").value.trim());
        mostrarCodigoCriado(raiz, ctx, grupo);
      } catch (e) {
        mensagem($("msg-criar"), e.message, "erro");
      }
    });
  };

  $("form-entrar").onsubmit = (ev) => {
    ev.preventDefault();
    const codigo = $("codigo").value;
    if (codigo.length !== 6) return mensagem($("msg-entrar"), "O código tem 6 letras e números.", "erro");
    comBotaoOcupado($("entrar"), "Entrando…", async () => {
      try {
        await entrarNoGrupo(codigo);
        await ctx.recarregar();
      } catch (e) {
        mensagem($("msg-entrar"), e.message, "erro");
      }
    });
  };

  $("sair").onclick = () => ctx.sair();
}

function mostrarCodigoCriado(raiz, ctx, grupo) {
  raiz.innerHTML = `
    <header class="capa">
      <h1>Espaço criado! 🎉</h1>
      <p>Mande este código para o seu par. É só digitar em “Entrar com código”.</p>
    </header>
    ${blocoConvite(grupo.codigo_convite)}
    <button class="botao" id="continuar">Continuar</button>`;
  ligarBlocoConvite(raiz, grupo.codigo_convite);
  raiz.querySelector("#continuar").onclick = () => ctx.recarregar();
}
