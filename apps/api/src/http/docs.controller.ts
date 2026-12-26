import { Controller, Get, Param, Res } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Response } from 'express';
import { getAbsoluteFSPath } from 'swagger-ui-dist';
import { ErroApi } from './erro-api';

const diretorioContrato = resolve(__dirname, '../../../..', 'docs/api');
const recursos = new Map([
  ['swagger-ui.css', 'text/css'],
  ['swagger-ui-bundle.js', 'application/javascript'],
]);

const pagina = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Libera Aí · API</title>
  <link rel="stylesheet" href="/api/docs/swagger-ui.css">
  <script defer src="/api/docs/swagger-ui-bundle.js"></script>
  <script defer src="/api/docs/swagger-initializer.js"></script>
</head>
<body><main id="swagger-ui"></main></body>
</html>`;

const inicializador = `'use strict';
SwaggerUIBundle({
  url: '/api/docs/openapi.json',
  dom_id: '#swagger-ui',
  validatorUrl: null,
  supportedSubmitMethods: ['get', 'post', 'put', 'delete'],
  withCredentials: true,
  requestInterceptor: async (requisicao) => {
    const metodo = requisicao.method?.toUpperCase();
    if (!['POST', 'PUT', 'DELETE'].includes(metodo)) return requisicao;

    const destino = new URL(requisicao.url, window.location.origin);
    if (destino.origin !== window.location.origin || !destino.pathname.startsWith('/api/v1/'))
      return requisicao;

    const contexto = await fetch('/api/v1/contexto', {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!contexto.ok) throw new Error('Não foi possível atualizar o contexto do navegador.');
    const { csrfToken } = await contexto.json();
    if (typeof csrfToken !== 'string' || !csrfToken)
      throw new Error('Token CSRF indisponível.');
    requisicao.headers = { ...requisicao.headers, 'X-CSRF-Token': csrfToken };
    return requisicao;
  },
});
`;

@Controller('api/docs')
export class DocsController {
  @Get()
  abrir(@Res() resposta: Response) {
    return resposta.type('text/html').send(pagina);
  }

  @Get('openapi.json')
  async json(@Res() resposta: Response) {
    return resposta
      .type('application/json')
      .send(await readFile(resolve(diretorioContrato, 'openapi.json')));
  }

  @Get('openapi.yaml')
  async yaml(@Res() resposta: Response) {
    return resposta
      .type('application/yaml')
      .send(await readFile(resolve(diretorioContrato, 'openapi.yaml')));
  }

  @Get('swagger-initializer.js')
  iniciar(@Res() resposta: Response) {
    return resposta.type('application/javascript').send(inicializador);
  }

  @Get(':recurso')
  async recurso(@Param('recurso') nome: string, @Res() resposta: Response) {
    const tipo = recursos.get(nome);
    if (!tipo) throw new ErroApi('NAO_ENCONTRADO');
    return resposta
      .type(tipo)
      .send(await readFile(resolve(getAbsoluteFSPath(), nome)));
  }
}
