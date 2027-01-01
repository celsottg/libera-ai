# Oráculo Price independente

A tabela `t07-price-oraculo.json` foi gerada com Python 3 e `fractions.Fraction`, sem usar o código da aplicação. Todos os montantes são centavos. A prestação é arredondada uma vez ao centavo, meio para cima; o saldo permanece racional e a última prestação arredonda o saldo atualizado. A soma e os juros são derivados das parcelas. Para reproduzir, execute o código abaixo e compare o JSON produzido com a tabela fixa.

```python
from fractions import Fraction
import json

def arredonda(x):
    return (2*x.numerator+x.denominator)//(2*x.denominator)

def price(valor, bps, meses):
    taxa=Fraction(bps,10000)
    fator=(1+taxa)**meses
    prestacao=arredonda(Fraction(valor,meses) if not bps else valor*taxa*fator/(fator-1))
    saldo=Fraction(valor)
    parcelas=[]
    for i in range(meses):
        saldo *= 1+taxa
        pago=arredonda(saldo) if i==meses-1 else prestacao
        parcelas.append(pago)
        saldo -= pago
    return {'valorCentavos':valor,'taxaMensalBps':bps,'meses':meses,'parcelasCentavos':parcelas,'totalCentavos':sum(parcelas),'jurosCentavos':sum(parcelas)-valor}
casos=[(3000000,100,24),(2400000,100,24),(10000,0,3),(1000000,200,12),(2549207,100,24),(100000,0,6),(5000000,1000,48),(100000,1000,48),(5000000,0,6),(1234567,80,17),(178901,7,11),(4200000,333,36),(1,0,1),(999999,1,48),(100005,0,6)]
print(json.dumps([price(*c) for c in casos],ensure_ascii=False,indent=2))
```
