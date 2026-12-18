// Tela "Dinheiro" (seção 4.4) com as três abas. Conteúdo chega nas Etapas 4 e 5.

const ABAS = [
  ["mes", "Este mês", "Seus gastos do mês e quanto ainda dá para gastar."],
  ["plano", "Meu plano", "Sua renda, os gastos fixos e quanto você promete para a caixinha."],
  ["caixinha", "Caixinha", "A meta de vocês, quanto já guardaram e as mensagens secretas dos marcos."],
];

export function mostrar(raiz) {
  raiz.innerHTML = `
    <header class="topo"><h1>Dinheiro</h1></header>
    <div class="abas" role="tablist">
      ${ABAS.map(([id, nome], i) => `
        <button role="tab" data-aba="${id}" aria-selected="${i === 0}">${nome}</button>`).join("")}
    </div>
    <section class="cartao vazio" id="conteudo-aba"></section>`;

  const conteudo = raiz.querySelector("#conteudo-aba");
  function abrir(id) {
    const [, nome, texto] = ABAS.find((a) => a[0] === id);
    for (const b of raiz.querySelectorAll("[data-aba]")) b.setAttribute("aria-selected", b.dataset.aba === id);
    conteudo.innerHTML = `<h2>${nome}</h2><p class="suave">Em breve: ${texto[0].toLowerCase() + texto.slice(1)}</p>`;
  }
  for (const b of raiz.querySelectorAll("[data-aba]")) b.onclick = () => abrir(b.dataset.aba);
  abrir("mes");
}
