// Bloco do código de convite com botões de copiar e compartilhar.
// Usado na criação do espaço e nos Ajustes.
import { NOME_APP } from "../config.js";
import { escapar, mensagem } from "../util.js";

export function blocoConvite(codigo) {
  return `
    <section class="cartao convite">
      <p class="suave">Código de convite</p>
      <p class="codigo" aria-label="Código ${escapar(codigo.split("").join(" "))}">${escapar(codigo)}</p>
      <div class="linha-botoes">
        <button class="botao secundario" id="copiar-codigo" type="button">Copiar</button>
        <button class="botao secundario" id="compartilhar-codigo" type="button" hidden>Compartilhar</button>
      </div>
      <p id="msg-convite" class="msg" role="status"></p>
    </section>`;
}

export function ligarBlocoConvite(raiz, codigo) {
  const endereco = location.origin + location.pathname;
  const texto = `Vem para o ${NOME_APP} comigo! 💛\nAbra ${endereco}, crie sua conta e toque em “Entrar com código”: ${codigo}`;
  const msg = raiz.querySelector("#msg-convite");

  raiz.querySelector("#copiar-codigo").onclick = async () => {
    try {
      await navigator.clipboard.writeText(codigo);
      mensagem(msg, "Código copiado!", "ok");
    } catch {
      mensagem(msg, "Não deu para copiar. Segure o dedo no código para copiar.", "erro");
    }
  };

  const compartilhar = raiz.querySelector("#compartilhar-codigo");
  if (navigator.share) {
    compartilhar.hidden = false;
    compartilhar.onclick = () => navigator.share({ text: texto }).catch(() => {});
  }
}
