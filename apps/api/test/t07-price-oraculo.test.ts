import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  calcularPrice,
  type Termos,
} from '../src/modules/credito/domain/price';

const referencia = JSON.parse(
  readFileSync(resolve(__dirname, 'fixtures/t07-price-oraculo.json'), 'utf8'),
) as (Termos & {
  parcelasCentavos: number[];
  totalCentavos: number;
  jurosCentavos: number;
})[];

it.each(referencia)(
  'confere todas as parcelas de $valorCentavos centavos a $taxaMensalBps bps em $meses meses',
  ({ parcelasCentavos, totalCentavos, jurosCentavos, ...termos }) => {
    expect(calcularPrice(termos)).toEqual({
      parcelasCentavos,
      totalCentavos,
      jurosCentavos,
      maiorParcelaCentavos: Math.max(...parcelasCentavos),
    });
  },
);
