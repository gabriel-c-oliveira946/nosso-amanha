"""Gera os ícones PNG do app (o iPhone não aceita SVG como ícone).

Uso:  python ferramentas/gerar-icones.py
Saída: icones/icone-180.png (iPhone), icone-192.png, icone-512.png,
       icone-maskable-512.png (Android recorta em círculo/gota) e
       icone-badge-96.png (silhueta branca da barra de status do Android).
"""
import math
from pathlib import Path

from PIL import Image, ImageDraw

COR = (224, 112, 90, 255)      # #e0705a, igual ao theme_color do manifest
FUNDO = (255, 248, 243, 255)   # #fff8f3
SAIDA = Path(__file__).resolve().parent.parent / "icones"
ESCALA = 4  # desenha 4x maior e reduz, para bordas suaves


def coracao(tamanho_px: float, centro: tuple[float, float]) -> list[tuple[float, float]]:
    """Pontos da curva clássica do coração, com largura ~= tamanho_px."""
    pontos = []
    for i in range(720):
        t = 2 * math.pi * i / 720
        x = 16 * math.sin(t) ** 3
        y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        k = tamanho_px / 34
        pontos.append((centro[0] + x * k, centro[1] - y * k + 1.0 * k))
    return pontos


def icone(lado: int, *, cantos: bool, proporcao_coracao: float, fundo=COR, cor_coracao=FUNDO) -> Image.Image:
    g = lado * ESCALA
    img = Image.new("RGBA", (g, g), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if fundo is not None:
        if cantos:
            d.rounded_rectangle((0, 0, g - 1, g - 1), radius=int(g * 0.22), fill=fundo)
        else:
            d.rectangle((0, 0, g, g), fill=fundo)
    d.polygon(coracao(g * proporcao_coracao, (g / 2, g / 2)), fill=cor_coracao)
    return img.resize((lado, lado), Image.LANCZOS)


def main() -> None:
    SAIDA.mkdir(exist_ok=True)
    # iPhone: o sistema arredonda os cantos sozinho, então o fundo é quadrado e opaco.
    icone(180, cantos=False, proporcao_coracao=0.58).convert("RGB").save(SAIDA / "icone-180.png")
    icone(192, cantos=True, proporcao_coracao=0.58).save(SAIDA / "icone-192.png")
    icone(512, cantos=True, proporcao_coracao=0.58).save(SAIDA / "icone-512.png")
    # Maskable: fundo inteiro e desenho dentro da "zona segura" (círculo de 80%).
    icone(512, cantos=False, proporcao_coracao=0.46).save(SAIDA / "icone-maskable-512.png")
    # Badge: só a silhueta branca em fundo transparente.
    icone(96, cantos=False, proporcao_coracao=0.8, fundo=None, cor_coracao=(255, 255, 255, 255)).save(
        SAIDA / "icone-badge-96.png"
    )
    print("Ícones gerados em", SAIDA)


if __name__ == "__main__":
    main()
