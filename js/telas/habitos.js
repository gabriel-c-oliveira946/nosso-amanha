// Tela "Hábitos" (seção 4.3). Conteúdo chega na Etapa 2.

export function mostrar(raiz) {
  raiz.innerHTML = `
    <header class="topo"><h1>Hábitos</h1></header>
    <section class="cartao vazio">
      <p>Aqui vão ficar os seus hábitos e os do seu par: academia, estudo, o que vocês quiserem cultivar.</p>
      <p class="suave">Estamos preparando essa parte com carinho. 🌱</p>
    </section>`;
}
