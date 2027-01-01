import {
  Catch,
  HttpException,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { codigoSeguro } from '../infra/diagnostico';
import { CampoInvalido } from '../modules/identidade/domain/validacao';
import { FalhaIdentidade } from '../modules/identidade/application/falha';
import { FalhaCredito } from '../modules/credito/application/falha';
import { FalhaSolicitacoes } from '../modules/solicitacoes/application/falha';
import { ErroApi } from './erro-api';

@Catch()
export class FiltroErros implements ExceptionFilter {
  catch(erro: unknown, contexto: ArgumentsHost) {
    const http = contexto.switchToHttp();
    const resposta = http.getResponse<Response>();
    const requisicao = http.getRequest<Request>();
    const publico = requisicao.aborted
      ? new ErroApi('REQUISICAO_INVALIDA')
      : erro instanceof ErroApi
        ? erro
        : classificarErro(erro);
    if (erro instanceof FalhaIdentidade && erro.opcoes.retryAfter)
      resposta.set('Retry-After', String(erro.opcoes.retryAfter));
    if (publico.status === 500) registrarFalha(requisicao, erro);
    if (resposta.destroyed) return;
    if (resposta.headersSent) return resposta.end();

    return resposta
      .set('Cache-Control', 'no-store')
      .status(publico.status)
      .json(publico.corpo());
  }
}

function registrarFalha(requisicao: Request, erro: unknown) {
  const rota: unknown = requisicao.route?.path;
  const nome =
    erro instanceof Error && /^[A-Za-z][A-Za-z0-9]{0,31}$/.test(erro.name)
      ? erro.name
      : 'Erro';
  console.error('Falha HTTP 500', {
    metodo: requisicao.method,
    rota: typeof rota === 'string' ? rota : '(sem rota)',
    erro: codigoSeguro(erro) ?? nome,
  });
}

function classificarErro(erro: unknown): ErroApi {
  if (erro instanceof FalhaIdentidade) return new ErroApi(erro.codigo);
  if (erro instanceof FalhaCredito) return new ErroApi(erro.codigo, erro.erros);
  if (erro instanceof FalhaSolicitacoes)
    return new ErroApi(erro.codigo, erro.erros, erro.novaSimulacao);
  if (erro instanceof CampoInvalido)
    return new ErroApi(
      'CAMPO_INVALIDO',
      erro.campo
        ? [
            {
              campo: erro.campo,
              codigo: erro.codigo,
              mensagem:
                erro.codigo === 'SENHA_EXCEDE_BYTES'
                  ? 'Use até 72 bytes. Acentos e emojis podem ocupar mais de um byte.'
                  : 'Verifique o valor informado.',
            },
          ]
        : undefined,
    );
  if (erro && typeof erro === 'object' && 'type' in erro) {
    switch (erro.type) {
      case 'entity.too.large':
      case 'entity.parse.failed':
      case 'request.aborted':
      case 'request.size.invalid':
        return new ErroApi('REQUISICAO_INVALIDA');
      case 'encoding.unsupported':
      case 'charset.unsupported':
        return new ErroApi('TIPO_NAO_ACEITO');
    }
  }
  if (erro instanceof HttpException) {
    switch (erro.getStatus()) {
      case 400:
        return new ErroApi('REQUISICAO_INVALIDA');
      case 401:
        return new ErroApi('SESSAO_INVALIDA');
      case 403:
        return new ErroApi('ACESSO_NEGADO');
      case 404:
        return new ErroApi('NAO_ENCONTRADO');
      case 413:
        return new ErroApi('ARQUIVO_GRANDE');
      case 415:
        return new ErroApi('TIPO_NAO_ACEITO');
      case 422:
        return new ErroApi('CAMPO_INVALIDO');
      case 503:
        return new ErroApi('SERVICO_INDISPONIVEL');
    }
  }
  return new ErroApi('ERRO_INTERNO');
}
