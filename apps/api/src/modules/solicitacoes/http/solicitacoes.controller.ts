import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { identificarAtor } from '../../../http/guarda-api';
import { PoliticaRota } from '../../../http/politica-rota';
import { AcessosPedido } from '../application/acessos';
import { Acompanhamento } from '../application/acompanhamento';
import { Analise } from '../application/analise';
import { EnviarArquivo } from '../application/enviar-arquivo';
import { ConsultarFila } from '../application/fila';
import { RegistroSolicitacao } from '../application/registro';
import { Responsabilidade } from '../application/responsabilidade';
import { extensoesMime, maximoBytes } from '../domain/arquivo';

interface ParteArquivo {
  originalname: string;
  mimetype: string;
  buffer: Uint8Array;
}

function ator(req: Request) {
  const { id, perfil } = identificarAtor(req);
  return { id: String(id), perfil };
}

@Controller()
@PoliticaRota({ acesso: 'sessao' })
export class SolicitacoesController {
  constructor(
    private readonly envio: EnviarArquivo,
    private readonly registro: RegistroSolicitacao,
    private readonly acompanhamento: Acompanhamento,
    private readonly acessos: AcessosPedido,
    private readonly responsabilidade: Responsabilidade,
    private readonly fila: ConsultarFila,
    private readonly analise: Analise,
  ) {}

  @Post('arquivos-temporarios')
  @Header('Cache-Control', 'no-store')
  @PoliticaRota({
    acesso: 'cliente',
    operacao: 'S12',
    tipoCorpo: 'multipart/form-data',
    limitePorCliente: { maximo: 12, janelaMs: 60_000 },
  })
  @UseInterceptors(
    FileInterceptor('arquivo', {
      defParamCharset: 'utf8',
      preservePath: true,
      limits: {
        files: 1,
        fields: 16,
        parts: 17,
        fieldSize: 4096,
        fieldNameSize: 100,
        fileSize: maximoBytes,
      },
    }),
  )
  enviar(
    @Req() req: Request,
    @Body() entrada: Record<string, unknown> | undefined,
    @UploadedFile() arquivo?: ParteArquivo,
  ) {
    return this.envio.executar(
      ator(req).id,
      entrada ?? {},
      arquivo && {
        nome: arquivo.originalname,
        mime: arquivo.mimetype,
        bytes: arquivo.buffer,
      },
    );
  }

  @Post('solicitacoes')
  @Header('Cache-Control', 'no-store')
  @PoliticaRota({ acesso: 'cliente', operacao: 'S01' })
  async registrar(
    @Req() req: Request,
    @Body() entrada: Record<string, unknown>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { criado, recibo } = await this.registro.executar(
      ator(req).id,
      entrada,
    );
    res.status(criado ? 201 : 200);
    return recibo;
  }

  @Get('minhas-solicitacoes')
  @Header('Cache-Control', 'no-store')
  @PoliticaRota({ acesso: 'cliente', operacao: 'S02' })
  listar(@Req() req: Request, @Query() consulta: Record<string, unknown>) {
    return this.acompanhamento.listar(ator(req).id, consulta);
  }

  @Get('solicitacoes')
  @Header('Cache-Control', 'no-store')
  @PoliticaRota({ acesso: 'analista', operacao: 'S04' })
  consultarFila(@Query() consulta: Record<string, unknown>) {
    return this.fila.executar(consulta);
  }

  @Get('solicitacoes/:id')
  @Header('Cache-Control', 'no-store')
  @PoliticaRota({ operacao: 'S03', parametrosId: ['id'] })
  detalhe(@Req() req: Request, @Param('id') id: string) {
    return this.acompanhamento.detalhe(ator(req), id);
  }

  @Post('solicitacoes/:id/atribuicoes')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @PoliticaRota({
    acesso: 'analista',
    operacao: 'S05',
    parametrosId: ['id'],
    validarCorpoNaOperacao: true,
  })
  atribuir(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() entrada: unknown,
  ) {
    return this.responsabilidade.atribuir(ator(req).id, id, entrada);
  }

  @Post('solicitacoes/:id/transferencias')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @PoliticaRota({
    acesso: 'analista',
    operacao: 'S06',
    parametrosId: ['id'],
    validarCorpoNaOperacao: true,
  })
  transferir(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() entrada: unknown,
  ) {
    return this.responsabilidade.transferir(ator(req).id, id, entrada);
  }

  @Post('solicitacoes/:id/analise/inicio')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @PoliticaRota({
    acesso: 'analista',
    operacao: 'S07',
    parametrosId: ['id'],
    validarCorpoNaOperacao: true,
  })
  iniciarAnalise(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() entrada: unknown,
  ) {
    return this.analise.iniciar(ator(req).id, id, entrada);
  }

  @Post('solicitacoes/:id/analise/pausas')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @PoliticaRota({
    acesso: 'analista',
    operacao: 'S08',
    parametrosId: ['id'],
    validarCorpoNaOperacao: true,
  })
  pausarAnalise(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() entrada: unknown,
  ) {
    return this.analise.pausar(ator(req).id, id, entrada);
  }

  @Post('solicitacoes/:id/analise/retomadas')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @PoliticaRota({
    acesso: 'analista',
    operacao: 'S09',
    parametrosId: ['id'],
    validarCorpoNaOperacao: true,
  })
  retomarAnalise(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() entrada: unknown,
  ) {
    return this.analise.retomar(ator(req).id, id, entrada);
  }

  @Put('solicitacoes/:id/risco')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @PoliticaRota({
    acesso: 'analista',
    operacao: 'S10',
    parametrosId: ['id'],
    validarCorpoNaOperacao: true,
  })
  classificarRisco(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() entrada: unknown,
  ) {
    return this.analise.classificarRisco(ator(req).id, id, entrada);
  }

  @Post('solicitacoes/:id/conferencias-renda')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @PoliticaRota({
    acesso: 'analista',
    operacao: 'S11',
    parametrosId: ['id'],
    validarCorpoNaOperacao: true,
  })
  conferirRenda(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() entrada: unknown,
  ) {
    return this.analise.conferirRenda(ator(req).id, id, entrada);
  }

  @Post('solicitacoes/:id/revelacoes')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @PoliticaRota({
    operacao: 'S26',
    parametrosId: ['id'],
    validarCorpoNaOperacao: true,
  })
  revelar(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() entrada: unknown,
  ) {
    const campo =
      entrada &&
      typeof entrada === 'object' &&
      !Array.isArray(entrada) &&
      Object.keys(entrada).length === 1 &&
      Object.hasOwn(entrada, 'campo') &&
      'campo' in entrada
        ? entrada.campo
        : undefined;
    return this.acessos.revelar(ator(req), id, campo);
  }

  @Get('solicitacoes/:id/arquivos/:arquivoId')
  @PoliticaRota({ operacao: 'S27', parametrosId: ['id', 'arquivoId'] })
  async abrir(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('arquivoId') arquivoId: string,
    @Res() res: Response,
  ) {
    const { bytes, tipoMime } = await this.acessos.abrir(
      ator(req),
      id,
      arquivoId,
    );
    res
      .set({
        'Cache-Control': 'no-store',
        'Content-Type': tipoMime,
        'Content-Disposition': `inline; filename="pedido-${id}-arquivo-${arquivoId}.${extensoesMime[tipoMime]}"`,
        'X-Content-Type-Options': 'nosniff',
        'Content-Length': String(bytes.byteLength),
      })
      .end(bytes);
  }
}
