import { Controller, Get, Header, Inject } from '@nestjs/common';
import type { BancoProntidao } from '../application/banco-prontidao';
import { ErroApi } from './erro-api';

export const BANCO_PRONTIDAO = Symbol('banco da sondagem');

@Controller('api/saude')
export class SaudeController {
  constructor(
    @Inject(BANCO_PRONTIDAO) private readonly banco: BancoProntidao,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async obter() {
    try {
      await this.banco.verificar();
      return { pronta: true };
    } catch {
      throw new ErroApi('SERVICO_INDISPONIVEL');
    }
  }
}
