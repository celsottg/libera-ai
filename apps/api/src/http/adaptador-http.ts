import { ExpressAdapter } from '@nestjs/platform-express';
import type { ErrorRequestHandler } from 'express';
import { ErroApi } from './erro-api';

export class AdaptadorHttp extends ExpressAdapter {
  override setErrorHandler(handler: ErrorRequestHandler, prefixo?: string) {
    const tratar: ErrorRequestHandler = (
      erro: unknown,
      requisicao,
      resposta,
      proximo,
    ) => {
      // O roteador Express decodifica os parâmetros antes de chamar a guarda.
      const parametroIlegivel =
        erro instanceof URIError && 'status' in erro && erro.status === 400;
      return handler(
        parametroIlegivel ? new ErroApi('NAO_ENCONTRADO') : erro,
        requisicao,
        resposta,
        proximo,
      );
    };
    return super.setErrorHandler(tratar, prefixo);
  }
}
