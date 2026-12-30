// Janela de confirmação do app (#dialogo-confirmar) nos testes no navegador.
// O app não usa mais confirm()/alert() do navegador: uma janela nativa vira
// erro do teste (proibirJanelasNativas). A janela do app é respondida
// sozinha (responderJanelas), anotando o que ela mostrou:
//   estado.confirmacoes: [{ titulo, texto, botao, perigo }, ...]
//   estado.recusar = true: a próxima é respondida com "Cancelar"
//   estado.manual = true: ninguém responde; o teste clica nos botões.

export function proibirJanelasNativas(pagina, erros) {
  pagina.on("dialog", (d) => {
    erros.push(`janela nativa do navegador (${d.type()}): ${d.message()}`);
    d.dismiss();
  });
}

export async function responderJanelas(pagina, estado) {
  estado.confirmacoes ??= [];
  await pagina.exposeFunction("__janelaDoApp", (janela) => {
    if (estado.manual) return null;
    estado.confirmacoes.push(janela);
    const confirma = !estado.recusar;
    estado.recusar = false;
    return confirma;
  });
  await pagina.evaluateOnNewDocument(() => {
    setInterval(async () => {
      const d = document.querySelector("#dialogo-confirmar[open]:not([data-respondendo])");
      if (!d) return;
      d.dataset.respondendo = "1";
      const ok = d.querySelector("#confirmar-ok");
      const resposta = await globalThis.__janelaDoApp({
        titulo: d.querySelector("h2").textContent,
        texto: d.querySelector(".confirmar-texto")?.textContent ?? "",
        botao: ok.textContent,
        perigo: ok.classList.contains("perigo"),
      });
      if (resposta === null) return;
      d.querySelector(resposta ? "#confirmar-ok" : "#confirmar-cancelar").click();
    }, 30);
  });
}
