import { Body, Controller, Get, Header, HttpCode, Post } from '@nestjs/common';
import { PoliticaRota } from '../../../http/politica-rota';
import { CatalogoVigente } from '../application/catalogo';
import { SimulacaoCredito } from '../application/simulacao';

@Controller()
@PoliticaRota({ acesso: 'cliente' })
export class CreditoController {
  constructor(
    private readonly catalogo: CatalogoVigente,
    private readonly simulacao: SimulacaoCredito,
  ) {}

  @Get('modalidades')
  @Header('Cache-Control', 'no-store')
  listarModalidades() {
    return this.catalogo.listarModalidadesVigentes();
  }

  @Post('simulacoes')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  simular(@Body() entrada: Record<string, unknown>) {
    return this.simulacao.simularCredito(entrada);
  }
}
