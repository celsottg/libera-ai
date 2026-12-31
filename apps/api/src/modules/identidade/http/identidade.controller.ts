import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { COOKIE_SEGURO, cookieDeContexto } from '../../../http/cookies';
import {
  contextoSessao,
  identificarAtor,
  origemDaRequisicao,
} from '../../../http/guarda-api';
import { PoliticaRota } from '../../../http/politica-rota';
import { CadastroIdentidade } from '../application/cadastro';
import { ConsultasIdentidade } from '../application/consultas';
import { FalhaIdentidade } from '../application/falha';
import { RecuperacaoIdentidade } from '../application/recuperacao';
import { SessoesIdentidade } from '../application/sessoes';

type Corpo = Record<string, unknown>;

@Controller()
export class IdentidadeController {
  constructor(
    private readonly cadastro: CadastroIdentidade,
    private readonly sessoes: SessoesIdentidade,
    private readonly consultas: ConsultasIdentidade,
    private readonly recuperacao: RecuperacaoIdentidade,
    @Inject(COOKIE_SEGURO) private readonly cookieSeguro: boolean,
  ) {}

  @Post('clientes')
  @PoliticaRota({ acesso: 'visitante', cadastro: true })
  @Header('Cache-Control', 'no-store')
  cadastrar(@Body() corpo: Corpo) {
    return this.cadastro.cadastrarCliente(corpo);
  }

  @Post('sessao')
  @HttpCode(200)
  @PoliticaRota({ acesso: 'visitante' })
  @Header('Cache-Control', 'no-store')
  async entrar(
    @Body() corpo: Corpo,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { cookie, usuario, csrfToken, expiraEm } = await this.sessoes.entrar(
      corpo,
      origemDaRequisicao(req),
    );
    const opcoes = cookieDeContexto(this.cookieSeguro);
    res.cookie('sessao', cookie, opcoes);
    res.clearCookie('preSessao', opcoes);
    return { ...usuario, csrfToken, expiraEm };
  }

  @Delete('sessao')
  @HttpCode(204)
  @PoliticaRota({ acesso: 'contexto', tipoCorpo: 'ignorar' })
  @Header('Cache-Control', 'no-store')
  sair(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.sessoes.encerrar(contextoSessao(req), () => {
      res.clearCookie('sessao', cookieDeContexto(this.cookieSeguro));
    });
  }

  @Put('conta/pergunta')
  @HttpCode(204)
  @PoliticaRota({ acesso: 'analista' })
  @Header('Cache-Control', 'no-store')
  configurar(@Body() corpo: Corpo, @Req() req: Request) {
    return this.consultas.configurarPergunta(
      identificarAtor(req, 'ANALISTA'),
      corpo,
    );
  }

  @Post('recuperacao/tentativas')
  @HttpCode(200)
  @PoliticaRota({ acesso: 'visitante' })
  @Header('Cache-Control', 'no-store')
  iniciarRecuperacao(@Body() corpo: Corpo) {
    return this.recuperacao.iniciar(corpo);
  }

  @Post('recuperacao/validacoes')
  @HttpCode(200)
  @PoliticaRota({ acesso: 'visitante', operacao: 'ID10' })
  @Header('Cache-Control', 'no-store')
  validarResposta(@Body() corpo: Corpo, @Req() req: Request) {
    return this.recuperacao.validarResposta(corpo, origemDaRequisicao(req));
  }

  @Post('recuperacao/redefinicoes')
  @HttpCode(204)
  @PoliticaRota({ acesso: 'visitante' })
  @Header('Cache-Control', 'no-store')
  async redefinirSenha(
    @Body() corpo: Corpo,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      await this.recuperacao.redefinir(corpo);
    } catch (erro) {
      if (erro instanceof FalhaIdentidade && erro.opcoes.limparSessao)
        res.clearCookie('sessao', cookieDeContexto(this.cookieSeguro));
      throw erro;
    }
    res.clearCookie('sessao', cookieDeContexto(this.cookieSeguro));
  }

  @Get('analistas/ativos')
  @PoliticaRota({ acesso: 'analista' })
  @Header('Cache-Control', 'no-store')
  analistas(@Req() req: Request) {
    return this.consultas.analistasAtivos(identificarAtor(req, 'ANALISTA'));
  }
}
